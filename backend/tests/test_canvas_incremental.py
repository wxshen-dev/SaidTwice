"""Synthetic Canvas only. Each request reads the persisted state in a new session."""
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import select

from app.api.canvas import get_canvas
from app.integrations.canvas_client import CanvasClient, CanvasError
from app.main import app
from app.persistence.models import AssessmentEvent, CanvasLink, CanvasResource, Course, Material, SourcePassage
from app.services import canvas_import, materials
from app.services.canvas_images import image_path
from app.services.canvas_work import course_work, progress
from test_phase1 import client, database  # noqa: F401


@pytest.fixture
def remote(database, tmp_path, monkeypatch):
    for module in (materials, canvas_import):
        monkeypatch.setattr(module, "DATA_ROOT", tmp_path)
    with database[1].begin() as db:
        course = Course(name="A course")
        db.add(course)
        db.flush()
        db.add(CanvasLink(course_id=course.id, external_course_id=628))
        cid = course.id
    state = SimpleNamespace(
        cid=cid, path=f"/canvas/courses/{cid}/sync", reads=[], failures={}, clock="v1",
        data=b"draft", image=b"\x89PNG\r\n\x1a\n1", page="Early class", due=3, rubric="First",
        description="<p>Old instructions</p>",
    )

    def respond(request):
        assert request.method == "GET"
        path = request.url.path.removeprefix("/api/v1/courses/628")
        state.reads.append(path)
        if path in state.failures:
            return httpx.Response(state.failures[path])
        if request.url.host == "download.test":
            assert "authorization" not in request.headers
            return httpx.Response(200, content=state.data if path == "/41" else state.image)
        if path in ("/files", "/pages"):
            return httpx.Response(403)
        if path == "/modules":
            item = dict(id=1, type="Page", page_url="early", title="Early",
                        url="https://canvas.test/api/v1/courses/628/pages/early",
                        content_details=dict(locked_for_user=False))
            return httpx.Response(200, json=[dict(id=1, items=[item])])
        if path == "/pages/early":
            body = f'<p>{state.page}</p><a href="/courses/628/files/41">Notes</a><img src="/courses/628/files/42">'
            return httpx.Response(200, json=dict(url="early", body=body, title="Early"))
        if path == "/assignments":
            item = dict(id=2, name="Essay", due_at=f"2026-01-0{state.due}T10:00:00Z",
                        rubric=[dict(description=state.rubric)], description=state.description)
            if state.description is ...:
                del item["description"]
            return httpx.Response(200, json=[item])
        if path in ("/files/41", "/files/42"):
            fid = int(path.split("/")[-1])
            info = dict(id=fid, display_name="notes.txt" if fid == 41 else "picture.png",
                        size=len(state.data if fid == 41 else state.image), locked_for_user=False,
                        url=f"https://download.test/{fid}", hidden_for_user=True)
            if state.clock:
                info.update(updated_at="old", modified_at=state.clock)
            return httpx.Response(200, json=info)
        return httpx.Response(200, json={} if path == "" else [])

    def fixture():
        with CanvasClient("https://canvas.test", "fixture", transport=httpx.MockTransport(respond)) as canvas:
            yield canvas

    monkeypatch.setitem(app.dependency_overrides, get_canvas, fixture)
    return state


def saved_file(database, remote):
    with database[1]() as db:
        return db.execute(select(Material.id, Material.storage_path, CanvasResource.file_version)
                          .join(CanvasResource, CanvasResource.material_id == Material.id)
                          .where(CanvasResource.course_id == remote.cid, CanvasResource.resource_type == "files",
                                 CanvasResource.external_id == "41")).one()


def test_prior_pages_files_and_assessments(client, database, remote, tmp_path):
    r = remote
    assert client.post(r.path).json()["changed"] == 3
    original = saved_file(database, r)
    r.reads.clear()
    assert client.post(r.path).json()["changed"] == 0
    assert "/files/41" in r.reads and "/41" not in r.reads
    assert "/pages/early" in r.reads and "/42" in r.reads
    r.page, r.data, r.clock, r.due, r.rubric = "Correction", b"final", "v2", 8, "Revised"
    r.image = r.image[:-1] + b"2"
    assert client.post(r.path).json()["changed"] == 2
    assert image_path(r.cid, 42).read_bytes() == r.image
    assert (tmp_path / original.storage_path).read_bytes() == b"draft"
    with database[1]() as db:
        assert not db.get(Material, original.id).is_current
        texts = db.scalars(select(SourcePassage.text).join(Material).where(
            Material.course_id == r.cid, Material.is_current)).all()
        assert "Correction" in texts and "final" in texts and "draft" not in texts
        event = db.scalar(select(AssessmentEvent).where(AssessmentEvent.course_id == r.cid))
        assert event.due_at.day == 8 and event.canvas_rubric[0]["description"] == "Revised"
    r.data = b"other"
    assert client.post(r.path + "?full=true").json()["changed"] == 1
    new = saved_file(database, r)
    assert (tmp_path / new.storage_path).read_bytes() == r.data
    (tmp_path / new.storage_path).unlink()
    assert client.post(r.path).json()["changed"] == 1
    r.clock = None
    r.data = b"third"
    assert client.post(r.path).json()["changed"] == 1
    r.reads.clear()
    assert client.post(r.path).json()["changed"] == 0
    assert "/41" in r.reads


def test_cleared_description_is_different_from_missing_field(client, database, remote):
    r = remote
    client.post(r.path).raise_for_status()
    key = select(CanvasResource.material_id).where(
        CanvasResource.course_id == r.cid, CanvasResource.resource_type == "assignments")
    with database[1]() as db:
        original = db.scalar(key)
        assert original
    r.description = ...
    assert client.post(r.path).json()["changed"] == 0
    with database[1]() as db:
        assert db.scalar(key) == original
    r.description = ""
    assert client.post(r.path).json()["changed"] == 1
    with database[1]() as db:
        assert db.execute(key).scalar_one() is None
        assert not db.get(Material, original).is_current
    r.description = "<p>New details</p>"
    assert client.post(r.path).json()["changed"] == 1


def test_failed_transfer_and_selective_retry(client, database, remote):
    r = remote
    client.post(r.path).raise_for_status()
    original = saved_file(database, r)
    r.data, r.clock = b"final", "v2"
    r.failures["/41"] = 503
    failure = client.post(r.path).json()
    assert failure["sync_failed"] and saved_file(database, r) == original
    r.failures.clear()
    r.reads.clear()
    retry = r.path + f"/{failure['run_id']}/retry"
    result = client.post(retry).json()
    assert not result["sync_failed"] and result["changed"] == 1
    assert r.reads == ["/files/41", "/41"]
    assert saved_file(database, r).id != original.id
    assert client.post(retry).status_code == 404
    r.failures["/assignments"] = 503
    failure = client.post(r.path).json()
    with database[1]() as db:
        assert db.scalar(select(AssessmentEvent.checked_at).where(AssessmentEvent.course_id == r.cid))
    r.failures.clear()
    r.reads.clear()
    assert not client.post(r.path + f"/{failure['run_id']}/retry").json()["sync_failed"]
    assert r.reads == ["/assignments"]


def test_course_lock_progress_and_interrupt(client, remote):
    r = remote
    with course_work(r.cid) as work:
        work.stage("pages", 42)
        assert client.get(r.path + "-progress").json() == dict(stage="pages", done=0, total=42)
        assert client.post(r.path).status_code == 409
        assert not r.reads
    assert progress(r.cid) is None
    r.failures["/modules"] = 429
    assert client.post(r.path).status_code != 200
    assert progress(r.cid) is None and "/41" not in r.reads


def test_only_cache_optional_denials_without_prior_items(monkeypatch):
    clock = [10]
    monkeypatch.setattr("app.services.canvas_work.monotonic", lambda: clock[0])
    calls = []

    def denied():
        calls.append(1)
        raise CanvasError(403, "Canvas returned HTTP 403")

    with course_work(1) as work:
        for saved in [False, False, True]:
            with pytest.raises(CanvasError):
                work.optional_list("fixture", denied, saved=saved)
        assert len(calls) == 2
        clock[0] += 181
        with pytest.raises(CanvasError):
            work.optional_list("fixture", denied, saved=False)
        assert len(calls) == 3
    with course_work(1, full=True) as work:
        assert work.optional_list("fixture", lambda: [1], saved=False) == [1]
