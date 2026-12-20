"""Synthetic Canvas data, isolated PostgreSQL and local file storage only."""
from datetime import datetime, timezone
from io import BytesIO
from zipfile import ZipFile

import httpx
import pytest
from sqlalchemy import event

from app.api.canvas import get_canvas
from app.core.config import settings
from app.core.errors import UseCaseError
from app.integrations.canvas_client import CanvasClient
from app.main import app
from app.persistence.models import CanvasLink, Course
from app.services import canvas_import, learning_materials, materials
from app.services.canvas_submissions import submission_snapshot
from app.services.file_formats import validate_original
from test_phase1 import client, database  # noqa: F401


@pytest.mark.parametrize("method,state,extra,expected", [
    ("none", "graded", {}, "no_online"), ("not_graded", "unsubmitted", {}, "no_online"),
    ("online_upload", "graded", {}, "graded_only"), ("online_text_entry", None, {}, "check"),
    ("online_upload", "unsubmitted", {"excused": True}, "excused"),
    ("online_upload", "graded", {"missing": True}, "missing"),
    ("online_upload", "graded", {"submitted_at": "2026-01-01T00:00:00Z"}, "graded"),
    ("online_quiz", "pending_review", {}, "submitted"),
    ("on_paper", "unsubmitted", {}, "check"), ("external_tool", "unsubmitted", {}, "check"),
])
def test_submission_evidence(method, state, extra, expected):
    item = {"submission_types": [method], "submission": {"workflow_state": state, **extra}}
    assert submission_snapshot(item, datetime.now(timezone.utc))["submission_state"] == expected


def package(part):
    data = BytesIO()
    with ZipFile(data, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr(part, "<test/>")
    return data.getvalue()


@pytest.mark.parametrize("count", [10, 100])
def test_monitor_and_module_files(client, database, tmp_path, monkeypatch, count):
    monkeypatch.setattr(settings, "canvas_base_url", "https://canvas.test")
    for module in (materials, learning_materials, canvas_import):
        monkeypatch.setattr(module, "DATA_ROOT", tmp_path)
    with database[1].begin() as db:
        course = Course(name="Monitor fixture")
        db.add(course)
        db.flush()
        db.add(CanvasLink(course_id=course.id, external_course_id=7))
        cid = course.id
    files = {10: ("Slides.pptx", package("ppt/presentation.xml")),
             11: ("Numbers.xlsx", package("xl/workbook.xml")),
             12: ("data.csv", b"example,value\\na,42")}
    downloads = []
    assignment = {"name": "Test task", "submission_types": ["online_upload", "online_text_entry"],
                  "submission": {"workflow_state": "unsubmitted", "body": "PRIVATE", "attachments": [{"id": 99}]}}
    base = "/api/v1/courses/7"
    page_link = "https://canvas.test" + base + "/pages/unit"

    def respond(request):
        assert request.method == "GET"
        path = request.url.path
        if request.url.host == "download.test":
            assert "authorization" not in request.headers
            fid = int(path[1:])
            downloads.append(fid)
            return httpx.Response(200, content=files[fid][1])
        if path == base:
            return httpx.Response(200, json={})
        if path == base + "/assignments":
            assert request.url.params["include[]"] == "submission"
            return httpx.Response(200, json=[{"id": i, **assignment} for i in range(1, count+1)])
        if path == base + "/modules":
            return httpx.Response(200, json=[{"id": 7, "items": [
                {"type": "Page", "page_url": "unit", "url": page_link, "content_details": {"locked_for_user": False}},
                {"type": "File", "content_id": 12, "id": 900},
            ]}])
        if path == base + "/pages":
            return httpx.Response(404)
        if path == base + "/pages/unit":
            return httpx.Response(200, json={"url": "unit", "body": '<p><a href="/courses/7/files/10">Deck</a></p>'})
        if path == base + "/discussion_topics":
            return httpx.Response(200, json=[{"id": 21, "message": "<p>Notice</p>", "attachments": [{"id": 11}]}])
        if path.startswith(base + "/files/"):
            fid = int(path.rsplit("/", 1)[1])
            return httpx.Response(200, json={"id": fid, "display_name": files[fid][0], "updated_at": "v1",
                                             "url": f"https://download.test/{fid}"})
        return httpx.Response(200, json=[])

    def fixture():
        with CanvasClient("https://canvas.test", "FIXTURE", transport=httpx.MockTransport(respond)) as c:
            yield c

    app.dependency_overrides[get_canvas] = fixture
    sync = f"/canvas/courses/{cid}/sync"
    library = f"/courses/{cid}/library"
    counts = []
    def record(*args):
        counts.append(args[2])
    event.listen(database[0], "before_cursor_execute", record)
    try:
        assert client.post(sync).status_code == 200
        print("monitor sync", count, len(counts))
        assert len(counts) <= 16
        counts.clear()
        response = client.get(library + "?view=work&method=online_upload&deadline=undated&limit=100&sort=due")
        print("monitor list", count, len(counts))
        assert len(counts) == 3
    finally:
        event.remove(database[0], "before_cursor_execute", record)
    work = response.json()
    assert len(work["items"]) == work["matched"] == count
    assert "PRIVATE" not in response.text
    assert work["active"] == "Unsubmitted"
    assert work["items"][0]["submission_types"] == assignment["submission_types"]
    assert client.get(library + "?view=work&deadline=week").json()["matched"] == 0
    assert client.get(library + "?view=work&method=online_quiz").json()["matched"] == 0
    assert sorted(downloads) == [10, 11, 12]
    assert client.get(library + "?status=files").json()["matched"] == 3
    for group, fid in (("Slides", 10), ("Spreadsheets", 11)):
        rows = client.get(library, params={"group": group}).json()["items"]
        item = next(r for r in rows if r["title"] == files[fid][0])
        assert item["status"] == "saved"
        original = client.get(f"/courses/{cid}/materials/{item['material_id']}/original")
        assert original.content == files[fid][1]
    linked = client.get(library + "?status=linked&view=all").json()["items"]
    assert len(linked) == 2
    for row in linked:
        data = client.get(f"/courses/{cid}/materials/{row['material_id']}/passages").json()
        assert (data["attachments"] or data["items"][0]["files"])[0]["material_id"]
    categories = f"/courses/{cid}/categories"
    target = client.post(categories, json={"name": "Custom folder", "definition": "Workshop"}).json()["id"]
    choice = {"source_key": work["items"][0]["source_key"], "category_id": target}
    assert client.put(categories + "/assignment", json=choice).status_code == 204
    assignment["submission"] = {"workflow_state": "submitted", "submitted_at": "2026-01-01T00:00:00Z"}
    counts.clear()
    event.listen(database[0], "before_cursor_execute", record)
    try:
        response = client.post(f"/canvas/courses/{cid}/submissions/refresh")
        assert response.json() == {"checked": count}
        print("refresh", count, len(counts))
        assert len(counts) == 4
    finally:
        event.remove(database[0], "before_cursor_execute", record)
    assert sorted(downloads) == [10, 11, 12]
    work = client.get(library + "?view=work").json()
    assert work["active"] == "Submitted"
    assert work["work_checked_at"] == work["items"][0]["checked_at"]
    assert client.post(sync).status_code == 200
    assert sorted(downloads) == [10, 11, 12]
    assert client.get(library + "?view=work").json()["active"] == "Submitted"
    assignment["description"] = "<p>New version of the assignment.</p>"
    assert client.post(sync).status_code == 200
    revised = client.get(library, params={"view": "category", "purpose": target}).json()
    assert revised["matched"] == 1
    row = revised["items"][0]
    assert row["source_key"] == choice["source_key"] and row["purpose_locked"]
    assert row["material_id"] and row["submission_state"] == "submitted"
    by_source = client.get(library, params={"view": "source", "purpose": target}).json()
    assert by_source["active"] == "Assignments"


def test_format_mismatch():
    for raw in (b"<html>sign in</html>", package("xl/workbook.xml")):
        with pytest.raises(UseCaseError):
            validate_original("slides.pptx", raw)


def test_course_instructions_and_canvas_settings_are_separate():
    def snapshot(method, title, body, **detail):
        return submission_snapshot({"name": title, "description": body, "submission_types": [method],
                                    "submission": {"workflow_state": "unsubmitted"}, **detail},
                                   datetime.now(timezone.utc))

    reading = snapshot("not_graded", "Topic 8 Readings", "Read the book.", grading_type="not_graded")
    assert (reading["activity_kind"], reading["submission_state"]) == ("reading", "no_online")
    meeting = snapshot("online_upload", "Oral review",
                       "<p>You don't need to submit anything. Make an appointment.</p>")
    assert meeting["activity_kind"] == "appointment" and meeting["submission_state"] == "no_online"
    assert "appointment" in meeting["instruction_excerpt"]
    for body in ("If you completed the form, you don't need to submit anything.",
                 "No submission required. Submission is mandatory."):
        assert snapshot("online_upload", "Review", body)["submission_state"] == "check"
    for body in ("If selected, submission is mandatory.", "This assignment is optional unless you missed class."):
        result = snapshot("online_upload", "Review", body)
        assert result["submission_state"] == "check"
        assert result["instruction_excerpt"] == body
    assert snapshot("online_text_entry", "Essay", "No upload required.")["submission_state"] == "check"
    assert snapshot("online_upload", "Essay", "It is not graded yet.")["grading_note"] is None
    mandatory = snapshot("online_upload", "Report", "This report is not graded. Submission is mandatory.",
                         points_possible=0)
    assert mandatory["grading_note"] == "not_scored"
    assert mandatory["submission_rule"] == "required" and mandatory["submission_state"] == "unsubmitted"
    assert snapshot("online_upload", "Essay", "Optional background reading.", points_possible=0)["submission_state"] == "unsubmitted"
    assert snapshot("online_upload", "Survey", "This survey is optional.")["submission_state"] == "optional"
    assert snapshot("none", "Seminar", "", submission={"workflow_state": "graded"})["grade_recorded"]
    assert snapshot("online_upload", "Report", "It is not graded.",
                    submission={"workflow_state": "graded"})["submission_state"] == "check"
    conflict = snapshot("online_upload", "Essay", "", submission={
        "workflow_state": "graded", "missing": True, "submitted_at": "2026-01-01T00:00:00Z"})
    assert conflict["submission_state"] == "check" and conflict["submitted_at"]


def test_course_activity_inventory(client, database):
    from app.services.canvas_sync import sync_metadata

    with database[1].begin() as db:
        c = Course(name="Course activities")
        db.add(c)
        db.flush()
        cid = c.id
    def task(i, name, mode, **extra):
        return {"id": i, "name": name, "submission_types": [mode],
                "html_url": f"https://canvas.test/courses/3/assignments/{i}", **extra}
    assignments = [
        task(1, "Week 8 Readings", "not_graded", grading_type="not_graded"),
        task(2, "Class discussion", "none", points_possible=8, submission={"workflow_state": "graded"}),
        task(3, "Review", "online_upload", description="No submission required. Schedule an appointment."),
        task(4, "Midterm", "online_quiz", quiz_id=10, submission={"workflow_state": "submitted"}),
        task(5, "Forum","online_text_entry",description='<a href="/courses/3/discussion_topics/22">Forum</a>',
             submission={"workflow_state": "graded"}),
        task(6, "Other course", "online_upload",description='<a href="/courses/7/discussion_topics/23">Forum</a>',
             submission={"workflow_state": "unsubmitted", "missing": True}),
    ]
    modules = [{"id":1, "position":1, "name":"Week", "items":[
        {"id":101,"type":"Quiz","title":"Exam alias","content_id":10},
        {"id":102,"type":"Discussion","title":"Discussion alias","content_id":22,
         "content_details":{"locked_for_user":True},"html_url":"https://canvas.test/courses/3/discussion_topics/22"},
        {"id":103,"type":"Discussion","title":"Forum","content_id":23}]}]
    with database[1]() as db:
        sync_metadata(db,cid,modules,{"assignments":assignments,"quizzes":[{"id":10,"title":"Midterm"}]},[])
    def library(**query):
        response=client.get(f"/courses/{cid}/library",params=query)
        assert response.status_code==200
        return response.json()
    work=library(view="work")
    assert work["work_count"]==work["matched"]==6
    assert {g["key"]:g["count"] for g in work["groups"]} == {
        "Missing":1, "Submitted":1, "Grade recorded":1, "No online submission":3, "All online work":3
    }
    assert library(view="source",canvas_type="assignments")["groups"][0]["count"] == 6
    assert library(view="source",submission="online")["matched"] == 3
    assert library(view="work",submission="activities")["matched"] == 3
    assert library(view="source",submission="submitted",activity="quiz")["matched"] == 1
    assert library(view="module",submission="graded_only",activity="discussion")["matched"] == 1
    assert library(view="all",submission="missing")["matched"] == 1
    assert library(view="work",requirement="no_upload")["matched"] == 1
    assert work["total"]==7
    assert work["active"]=="Missing"
    assert set(work["methods"])=={"online_quiz","online_text_entry","online_upload"}
    assert library(view="work", method="online_upload")["matched"]==1
    restricted = library(status="needs_access")
    assert restricted["matched"] == 1 and restricted["items"][0]["related_locked"]
    assert restricted["items"][0]["submission_state"] == "graded_only"
    types=library(status="activities")
    assert {g["key"]:g["count"] for g in types["groups"]}=={"Readings":1,"Class activities":2}
    module=library(view="module")["items"]
    assert {r["title"]:r["submission_state"] for r in module}=={
        "Exam alias":"submitted","Discussion alias":"graded_only","Forum":None}

    # A readable assignment may point at a restricted discussion. An existing
    # title-only suggestion is reviewable, but not eligible for a new model run.
    from app.persistence import categories as store
    from app.persistence.models import CanvasResource
    from app.persistence.category_models import Suggestion
    from app.services.categories import previous
    from sqlalchemy import update

    key = restricted["items"][0]["source_key"]
    with database[1].begin() as db:
        db.execute(update(CanvasResource).where(
            CanvasResource.course_id == cid, CanvasResource.resource_type == "assignments",
            CanvasResource.external_id == "5").values(status="ready"))
        source = store.targets(db, cid, [key])[key]
        assert source.reviewable and not source.eligible
        db.add(Suggestion(course_id=cid, **previous(source), proposed_name="News",
                          definition="Weekly news.", provider="codex_cli", state="pending",
                          reason="Synthetic title-only suggestion"))
    root = f"/courses/{cid}/categories"
    assert client.get(root).json()["pending"] == library(view="category")["review_count"] == 1
    pending = client.get(root + "/review").json()["items"]
    assert len(pending) == 1 and pending[0]["source_key"] == key
    assert client.post(root + "/review", json={"ids":[pending[0]["id"]], "action":"accept"}).status_code == 200
    reviewed = library(view="category", activity="discussion")
    assert reviewed["review_count"] == 0 and reviewed["items"][0]["purpose"] == "News"
    assert reviewed["items"][0]["related_locked"]
