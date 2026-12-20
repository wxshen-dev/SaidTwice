"""Exercise real scheduler, HTTP serialization and PostgreSQL with synthetic student records."""

# ruff: noqa: F811
from types import SimpleNamespace

import httpx
import pytest
from app.api.canvas import get_canvas
from app.core.config import settings
from app.integrations.canvas_client import CanvasClient
from app.main import app
from app.persistence.models import CanvasLink, Course
from app.persistence.models import CanvasRecord as R
from app.services import canvas_records
from sqlalchemy import event, select
from test_canvas_auto import worker  # noqa: F401
from test_canvas_incremental import remote  # noqa: F401
from test_phase1 import client, database  # noqa: F401


@pytest.fixture
def school(client, database, remote, worker, tmp_path, monkeypatch):
    monkeypatch.setattr(canvas_records, "PRIVATE", tmp_path / "private")
    s = SimpleNamespace(
        cid=remote.cid,
        path=remote.path,
        seen=[],
        user=7,
        tasks=1,
        hidden=None,
        posted="2026-01-03",
        note="First feedback",
        grade=9,
        broken=0,
        broken_questions=False,
        discussion=False,
        data=b"hello",
        comment="Well done",
        paper=True,
        on_read=None,
    )

    def handler(req):
        assert req.method == "GET"
        path = req.url.path.removeprefix("/api/v1/courses/628")
        s.seen.append(path)
        if path == "/assignments":
            return httpx.Response(
                200,
                json=[
                    {
                        "id": i,
                        "name": f"Activity {i}",
                        "course_id": 628,
                        "quiz_id": 20 if s.paper and i == 1 else None,
                        "submission": {
                            "user_id": 7,
                            "workflow_state": "graded",
                            "score": 5,
                            "body": "must not import",
                        },
                    }
                    for i in range(1, s.tasks + 1)
                ],
            )
        if path == "/quizzes":
            return httpx.Response(200, json=[{"id": 20, "assignment_id": 1, "hide_results": s.hidden}])
        if path == "/students/submissions":
            assert "student_ids[]" not in req.url.params
            if s.on_read:
                s.on_read()
            if s.broken:
                return httpx.Response(s.broken)
            rows = []
            for i in range(1, s.tasks + 1):
                quiz = s.paper and i == 1
                answers = [
                    {"question_id": 21, "points": 3, "answer_11": 51},
                    {"question_id": 11, "points": s.grade - 3, "text": "Essay", "more_comments": s.note},
                ]
                history = [
                    {
                        "assignment_id": i,
                        "user_id": s.user,
                        "attempt": n,
                        "body": "Response " + str(n),
                        "submission_data": answers if quiz else [],
                        "submission_type": "online_quiz" if quiz else "online_text_entry",
                    }
                    for n in (1, 2)
                ]
                if s.discussion:
                    for entry in history:
                        entry.update(
                            submission_type="discussion_topic",
                            body=None,
                            discussion_entries=[
                                {
                                    "id": 1,
                                    "user_id": 7,
                                    "message": "My work",
                                    "recent_replies": [{"message": "private"}],
                                },
                                {"id": 2, "user_id": 18, "message": "peer"},
                            ],
                        )
                rows.append(
                    {
                        "id": 45 + i,
                        "assignment_id": i,
                        "user_id": s.user,
                        "workflow_state": "graded",
                        "posted_at": s.posted,
                        "attempt": 2,
                        "score": s.grade,
                        "grader_id": 99,
                        "submission_history": history,
                        "rubric_assessment": {"x": {"points": 3, "comments": s.comment}},
                        "submission_comments": [
                            {
                                "id": 5,
                                "author_id": 99,
                                "comment": s.comment,
                                "attachments": [
                                    {
                                        "id": 431,
                                        "updated_at": "stable",
                                        "size": 5,
                                        "display_name": "note.txt",
                                        "url": "https://download.test/file?verifier=secret",
                                    }
                                ],
                            }
                        ],
                    }
                )
            return httpx.Response(200, json=rows)
        if path == "/quizzes/20/submission":
            return httpx.Response(
                200,
                json={
                    "quiz_submissions": [
                        {
                            "id": 10,
                            "user_id": 7,
                            "submission_id": 46,
                            "quiz_id": 20,
                            "workflow_state": "complete",
                            "attempt": 2,
                            "finished_at": "yesterday",
                            "validation_token": "secret",
                        }
                    ]
                },
            )
        if path == "/quizzes/20/questions":
            if s.broken_questions:
                return httpx.Response(503)
            assert req.url.params["quiz_submission_id"] == "10"
            number = req.url.params["quiz_submission_attempt"]
            return httpx.Response(
                200,
                json=[
                    {
                        "id": 11,
                        "quiz_id": 20,
                        "question_text": "Prompt " + number,
                        "position": 1,
                        "question_type": "essay_question",
                    },
                    {
                        "id": 21,
                        "quiz_id": 20,
                        "question_text": "Match",
                        "position": 2,
                        "question_type": "matching_question",
                        "answers": [{"id": 11, "text": "thing", "weight": 100}],
                        "matches": [{"match_id": 51, "text": "choice"}],
                    },
                ],
            )
        if path == "/file":
            assert "authorization" not in req.headers
            return httpx.Response(200, content=s.data)
        return httpx.Response(200, json={} if path == "" else [])

    def connect():
        return CanvasClient("https://canvas.test", "test-only", transport=httpx.MockTransport(handler))

    worker.connect = connect

    def override():
        with connect() as canvas:
            yield canvas

    monkeypatch.setitem(app.dependency_overrides, get_canvas, override)
    s.worker = worker
    return s


def opt(client, s, records=True):
    return (
        client.put(
            "/canvas/auto-sync",
            json={"enabled": True, "policies": {str(s.cid): "always"}, "records": {str(s.cid): records}},
        )
        .raise_for_status()
        .json()["items"][0]
    )


def history(database, s):
    with database[1]() as db:
        return db.scalars(select(R.payload).where(R.course_id == s.cid).order_by(R.revision)).all()


def test_versions_and_privacy(client, school, database, monkeypatch):
    s = school
    assert opt(client, s, False)["records"] is False
    client.post(s.path).raise_for_status()
    assert "/students/submissions" not in s.seen and not history(database, s)
    assert opt(client, s)["records"]
    assert s.worker.tick() == (s.cid, "light")
    (v1,) = history(database, s)
    a, b = v1["attempts"]
    assert a["questions"][0]["question_text"] == "Prompt 1"
    assert b["questions"][0]["question_text"] == "Prompt 2"
    assert b["questions"][0]["response"]["more_comments"] == s.note
    assert b["questions"][1]["response"]["answer_11"] == 51
    assert v1["comments"][0]["source"] == "grader"
    assert "secret" not in str(v1) and "weight" not in str(v1)
    assert (canvas_records.PRIVATE / str(s.cid) / "7" / v1["files"][0]["sha256"]).read_bytes() == s.data
    s.seen.clear()
    client.post(s.path).raise_for_status()
    assert history(database, s) == [v1] and "/file" not in s.seen
    s.note = "An edit with the same score and timestamps"
    client.post(s.path).raise_for_status()
    s.note = ""
    client.post(s.path).raise_for_status()
    s.grade = 10
    client.post(s.path).raise_for_status()
    s.comment = "Revised rubric"
    client.post(s.path).raise_for_status()
    s.data = b"other"
    client.post(s.path + "?full=true").raise_for_status()
    rows = history(database, s)
    assert [r["score"] for r in rows] == [9, 9, 9, 10, 10, 10]
    assert rows[1]["attempts"][0]["questions"][0]["response"]["more_comments"].startswith("An edit")
    assert rows[2]["attempts"][0]["questions"][0]["response"]["more_comments"] == ""
    assert rows[-1]["rubric"]["x"]["comments"] == s.comment
    assert rows[-1]["files"][0]["sha256"] != v1["files"][0]["sha256"]
    feed = client.get("/canvas/updates").json()
    assert any("assessment" in r["changes"] for r in feed["items"])
    assert s.comment not in str(feed)
    s.seen.clear()
    client.post(f"/canvas/courses/{s.cid}/submissions/refresh").raise_for_status()
    assert s.seen == ["/assignments"]
    monkeypatch.setattr(settings, "canvas_token", "different")
    client.post(s.path).raise_for_status()
    assert "/students/submissions" not in s.seen
    assert not client.get("/canvas/auto-sync").json()["items"][0]["records"]


def test_restrictions_and_interruptions(client, school, database):
    s = school
    opt(client, s)
    s.posted = None
    client.post(s.path).raise_for_status()
    assert "/quizzes/20/submission" not in s.seen and "/file" not in s.seen and not history(database, s)
    s.posted = "posted"
    s.hidden = "always"
    client.post(s.path).raise_for_status()
    (row,) = history(database, s)
    assert row["partial"] and "questions" not in row["attempts"][0]
    assert "/quizzes/20/submission" not in s.seen
    s.hidden = None
    client.post(s.path).raise_for_status()
    v = history(database, s)
    assert len(v) == 2 and not v[-1]["partial"]
    s.user = 8
    assert client.post(s.path).json()["sync_failed"]
    s.user = 7
    s.broken = 503
    assert client.post(s.path).json()["sync_failed"]
    assert history(database, s) == v
    s.broken = 0
    s.broken_questions = True
    failure = client.post(s.path).json()
    assert failure["sync_failed"] and history(database, s) == v
    s.broken_questions = False
    s.note = "Updated while offline"
    retry = client.post(s.path + f"/{failure['run_id']}/retry").raise_for_status().json()
    assert not retry["sync_failed"]
    v = history(database, s)
    assert v[-1]["attempts"][0]["questions"][0]["response"]["more_comments"] == s.note
    s.grade = 5
    s.on_read = lambda: opt(client, s, False)
    assert client.post(s.path).status_code == 409
    assert history(database, s) == v
    s.seen.clear()
    client.post(s.path).raise_for_status()
    assert "/students/submissions" not in s.seen


def test_only_own_entries_and_new_course_off(client, school, database):
    s = school
    s.paper = False
    s.discussion = True
    opt(client, s)
    client.post(s.path).raise_for_status()
    (row,) = history(database, s)
    assert row["attempts"][0]["entries"] == [{"id": 1, "message": "My work"}]
    assert "private" not in str(row) and "peer" not in str(row)
    with database[1].begin() as db:
        other = Course(name="New course")
        db.add(other)
        db.flush()
        db.add(CanvasLink(course_id=other.id, external_course_id=1244))
    assert [item["records"] for item in client.get("/canvas/auto-sync").json()["items"]] == [True, False]
    assert (
        client.put("/canvas/auto-sync", json={"enabled": True, "records": {"-1": True}}).status_code == 404
    )
    client.put("/canvas/auto-sync", json={"enabled": False}).raise_for_status()
    client.put("/canvas/auto-sync", json={"enabled": True}).raise_for_status()
    assert not any(item["records"] for item in client.get("/canvas/auto-sync").json()["items"])
    assert history(database, s) == [row]


def test_failed_quiz_keeps_prior_version_while_other_scores_refresh(client, school, database):
    s = school
    s.tasks = 2
    opt(client, s)
    client.post(s.path).raise_for_status()
    s.grade = 0
    s.broken_questions = True
    assert client.post(s.path).json()["sync_failed"]
    rows = history(database, s)
    assert sorted((r["id"], r["score"]) for r in rows) == [(46, 9), (47, 0), (47, 9)]


@pytest.mark.parametrize("size", [10, 100])
def test_record_batches(client, school, database, size):
    s = school
    s.paper = False
    s.tasks = size
    opt(client, s)
    queries = []

    def count(_conn, _cursor, statement, *args):
        queries.append(statement)

    event.listen(database[0], "before_cursor_execute", count)
    try:
        result = client.post(s.path).raise_for_status().json()
        assert not result["sync_failed"]
        write = len(queries)
        queries.clear()
        assert client.get("/canvas/auto-sync").json()["items"][0]["record_status"]["count"] == size
        read = len(queries)
        queries.clear()
        client.post(s.path).raise_for_status()
        repeat = len(queries)
        print("record SQL", size, write, read, repeat)
        assert (write, read, repeat) == (13, 5, 9)
        assert s.seen.count("/students/submissions") == 2 and s.seen.count("/file") == 1
    finally:
        event.remove(database[0], "before_cursor_execute", count)
    assert len(history(database, s)) == size
