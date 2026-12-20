"""Time, permission, interruption and history invariants. All Canvas replies are synthetic."""

# ruff: noqa: F811 -- shared pytest fixtures are requested by name
from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta
from threading import Event
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from app.api.canvas import get_canvas
from app.core.config import settings
from app.integrations.canvas_client import CanvasClient
from app.main import app
from app.persistence import database as persistence
from app.persistence.insights import CourseReport
from app.persistence.models import (
    AssessmentEvent,
    CanvasLink,
    CanvasResource,
    Course,
    KnowledgePoint,
    LocalSetting,
    SourcePassage,
)
from app.services import canvas_auto, professor_model
from app.services import canvas_schedule as schedule
from app.services.canvas_auto import AutoSync
from app.services.canvas_work import course_work
from fastapi.testclient import TestClient
from sqlalchemy import event, select
from test_canvas_incremental import remote, saved_file  # noqa: F401
from test_phase1 import client, database  # noqa: F401


@pytest.fixture
def worker(client, database, remote, monkeypatch):
    monkeypatch.setattr(settings, "canvas_base_url", "https://canvas.test")
    monkeypatch.setattr(settings, "canvas_token", "test-only")
    with database[1].begin() as db:
        pref = db.get(LocalSetting, 1)
        if pref:
            pref.canvas_consent = None
    yield AutoSync(database[1], contextmanager(app.dependency_overrides[get_canvas]))
    with database[1].begin() as db:
        pref = db.get(LocalSetting, 1)
        if pref:
            pref.canvas_consent = None


def toggle(client, cid, enabled=True, policy="always"):
    return client.put("/canvas/auto-sync", json={"enabled": enabled, "policies": {str(cid): policy}})


def test_background_restart_without_browser(client, database, remote, worker, monkeypatch):
    # Run the actual app lifespan against the isolated database and mock transport.
    client.post(remote.path + "?full=true").raise_for_status()
    toggle(client, remote.cid)
    with database[1].begin() as db:
        db.get(CanvasLink, remote.cid).light_at -= timedelta(hours=1)
    remote.reads.clear()
    remote.rubric = "New criteria"
    monkeypatch.setattr(persistence, "SessionLocal", database[1])
    monkeypatch.setattr(canvas_auto, "AutoSync", lambda: AutoSync(database[1], worker.connect))
    monkeypatch.delitem(app.dependency_overrides, persistence.get_db)
    saved = Event()

    def notify(_session):
        saved.set()

    event.listen(database[1], "after_commit", notify)
    try:
        with TestClient(app) as local:
            assert saved.wait(timeout=5)  # No wake request or browser polling.
            assert local.get("/canvas/activity").json()["unread"] == 1
            assert len(remote.reads) == 3
        assert app.state.auto_sync is None
        with TestClient(app) as local:
            assert local.get("/canvas/activity").json()["state"] == "enabled"
            toggle(local, remote.cid, False).raise_for_status()
        assert len(remote.reads) == 3
    finally:
        event.remove(database[1], "after_commit", notify)


def test_opt_in_resume_reopen_and_separate_clocks(client, database, remote, worker, monkeypatch):
    cid = remote.cid
    assert worker.tick() is None and not remote.reads
    assert toggle(client, cid + 9).status_code == 404
    assert toggle(client, cid, policy="term").json()["items"][0]["period"] == "unknown"
    assert worker.tick() is None and not remote.reads
    assert toggle(client, cid).json()["state"] == "enabled"
    with course_work(cid):
        assert worker.tick() is None and not remote.reads
    assert worker.tick() == (cid, "light")
    assert set(remote.reads) == {"/assignments", "/discussion_topics", "/quizzes"}
    assert worker.tick() == (cid, "full")
    assert "/41" in remote.reads and client.get("/canvas/activity").json()["unread"] == 0
    fresh = AutoSync(database[1], worker.connect)
    remote.reads.clear()
    fresh.wake(cid)
    fresh.wake(cid)
    assert fresh.tick() is None and not remote.reads
    with database[1].begin() as db:
        link = db.get(CanvasLink, cid)
        assert link.light_at == link.daily_at == link.full_at
        link.daily_at -= timedelta(hours=7)
    assert fresh.tick() == (cid, "daily")
    assert "/files/41" in remote.reads and "/41" not in remote.reads
    remote.reads.clear()
    monkeypatch.setattr(settings, "canvas_token", "another-account")
    assert fresh.tick() is None and not remote.reads
    assert client.get("/canvas/activity").json()["state"] == "paused"
    assert toggle(client, cid, False).json()["state"] == "off"
    assert worker.tick() is None and not remote.reads


def test_early_material_revision_deadline_rubric_and_ack(client, database, remote, worker):
    r = remote
    client.post(r.path + "?full=true").raise_for_status()
    toggle(client, r.cid)
    before = saved_file(database, r)
    with database[1].begin() as db:
        passage = db.scalar(select(SourcePassage.id).where(SourcePassage.material_id == before.id))
        db.add(
            KnowledgePoint(course_id=r.cid, source_passage_id=passage, title="Topic", summary="Keep my work")
        )
        link = db.get(CanvasLink, r.cid)
        link.light_at -= timedelta(hours=1)
        task = db.scalar(
            select(CanvasResource).where(
                CanvasResource.course_id == r.cid, CanvasResource.resource_type == "assignments"
            )
        )
        db.add(
            CourseReport(
                course_id=r.cid,
                ticket=uuid4(),
                report={
                    "versions": {str(task.material_id): task.content_hash},
                    "profile": {},
                    "coverage": {},
                },
            )
        )
    remote.reads.clear()
    r.due, r.rubric, r.page, r.data, r.image = 8, "Edited", "Clarification", b"final", r.image[:-1] + b"2"
    assert worker.tick() == (r.cid, "light")
    assert not any(path.startswith("/files") for path in r.reads)
    light = client.get("/canvas/updates").json()["items"]
    assert len(light) == 1 and set(light[0]["changes"]) == {"deadline", "rubric"}
    assert "01-03" in light[0]["old_due"] and "01-08" in light[0]["new_due"]
    with database[1].begin() as db:
        assert professor_model.latest(db, r.cid)["stale"] is True
        db.get(CanvasLink, r.cid).full_at -= timedelta(days=8)
    assert worker.tick() == (r.cid, "full")
    assert saved_file(database, r).id != before.id
    rows = client.get("/canvas/updates").json()["items"]
    assert len(rows) == 3 and any("image" in row["changes"] for row in rows)
    api = "/canvas/updates?course_id=" + str(r.cid)
    assert len(client.get(api).json()["items"]) == 2
    assert client.post("/canvas/updates/read", json={"ids": [light[0]["id"]]}).status_code == 204
    assert client.get("/canvas/activity").json()["unread"] == 2
    assert len(client.get(api).json()["items"]) == 2
    assert client.get(api + "9").json()["items"] == []
    ids = [row["id"] for row in rows]
    client.post("/canvas/updates/read", json={"course_id": r.cid, "ids": ids}).raise_for_status()
    assert not client.get(api).json()["items"]
    assert client.get("/canvas/activity").json()["unread"] == 2
    client.post(r.path).raise_for_status()
    assert client.get("/canvas/activity").json()["unread"] == 2


@pytest.mark.parametrize("status", [401, 429, 503])
def test_failure_does_not_mark_success(client, database, remote, worker, status):
    toggle(client, remote.cid)
    remote.failures["/assignments"] = status
    assert worker.tick() == (remote.cid, "light")
    reads = len(remote.reads)
    assert worker.tick() is None and len(remote.reads) == reads
    with database[1]() as db:
        row = db.get(CanvasLink, remote.cid)
        assert not row.light_at and not row.daily_at and not row.full_at
        if status == 401:
            assert schedule.permission(db) == "paused"
        else:
            assert row.failures == 1 and row.retry_at > datetime.now(UTC)


def test_dates_and_cadence():
    now = datetime.now(UTC)
    today = now.astimezone().date()
    link = SimpleNamespace(
        sync_policy="term", starts=today, ends=today, retry_at=None, light_at=now, daily_at=now, full_at=now
    )
    assert schedule.due(link, now) is None
    link.light_at = now - timedelta(minutes=30)
    assert schedule.due(link, now) == "light"
    link.ends = today - timedelta(days=7)
    assert schedule.due(link, now) is None
    link.daily_at = now - timedelta(days=1)
    assert schedule.due(link, now) == "daily"
    link.ends = today - timedelta(days=31)
    assert schedule.due(link, now) is None
    link.starts = today + timedelta(days=3)
    link.ends = today + timedelta(days=90)
    assert schedule.due(link, now) == "daily"
    link.sync_policy = "off"
    assert schedule.due(link, now) is None
    assert schedule.canvas_dates(
        {"term": {"start_at": "2025-07-01T08:00Z", "end_at": "2026-01-03T23:59Z"}}
    ) == {"starts": date(2025, 7, 1), "ends": date(2026, 1, 3)}


def test_retry_still_revisits_documents(client, database, remote, worker):
    client.post(remote.path).raise_for_status()
    original = saved_file(database, remote)
    toggle(client, remote.cid)
    remote.data = b"final"
    remote.failures["/discussion_topics"] = 503
    now = datetime.now(UTC)
    assert worker.tick(now + timedelta(hours=1)) == (remote.cid, "light")
    assert worker.tick(now + timedelta(hours=2)) == (remote.cid, "full")
    assert saved_file(database, remote).id != original.id
    with database[1]() as db:
        link = db.get(CanvasLink, remote.cid)
        assert link.failures == 2 and not link.full_at


def test_timetable_from_course_linked_after_opt_in(client, database, remote, worker, monkeypatch):
    toggle(client, remote.cid, policy="term")
    assert not worker.tick()
    today = date.today()
    window = (today, today + timedelta(days=14))
    monkeypatch.setattr(schedule, "course_windows", lambda db, ids: {remote.cid: window})
    client.post(remote.path).raise_for_status()
    with database[1]() as db:
        link = db.get(CanvasLink, remote.cid)
        assert (link.starts, link.ends) == window
    assert worker.tick() == (remote.cid, "full")


def test_explicit_removal_vs_interrupted_read(client, database, remote, worker):
    client.post(remote.path + "?full=true").raise_for_status()
    toggle(client, remote.cid)
    assignment = {"id": 2, "name": "Essay"}
    detail = httpx.Response(503)

    def respond(request):
        if request.url.path.endswith("/assignments/2"):
            return detail
        return httpx.Response(200, json=[assignment] if request.url.path.endswith("/assignments") else [])

    worker.connect = lambda: CanvasClient(
        "https://canvas.test", "fixture", transport=httpx.MockTransport(respond)
    )
    now = datetime.now(UTC)
    assert worker.tick(now + timedelta(hours=1)) == (remote.cid, "light")
    assert not client.get("/canvas/updates").json()["items"]
    with database[1]() as db:
        old = db.scalar(select(AssessmentEvent).where(AssessmentEvent.course_id == remote.cid))
        assert old.due_at.day == 3 and old.canvas_rubric[0]["description"] == "First"
    detail = httpx.Response(200, json=assignment)
    assignment["due_at"] = None
    assert worker.tick(now + timedelta(hours=2)) == (remote.cid, "light")
    (row,) = client.get("/canvas/updates").json()["items"]
    assert set(row["changes"]) == {"rubric", "deadline"} and not row["new_due"]


def test_isolate_broken_course_and_stop_during_pagination(client, database, remote, worker):
    with database[1].begin() as db:
        other = Course(name="Another")
        db.add(other)
        db.flush()
        db.add(CanvasLink(course_id=other.id, external_course_id=909, sync_policy="always"))
    toggle(client, remote.cid)
    worker.wake(other.id)
    reads = []

    def respond(request):
        path = request.url.path
        reads.append(path)
        if "/909/" in path and path.endswith("/assignments"):
            return httpx.Response(200, json=[{"id": 1, "due_at": "corrupt"}])
        if "/628/" in path and path.endswith("/assignments"):
            worker.wake(reconfigured=True)
            return httpx.Response(
                200, json=[], headers={"link": '<https://canvas.test/api/v1/next>; rel="next"'}
            )
        return httpx.Response(200, json=[])

    worker.connect = lambda: CanvasClient(
        "https://canvas.test", "fixture", transport=httpx.MockTransport(respond)
    )
    assert worker.tick() == (other.id, "light")
    assert worker.tick() is None
    assert any("/628/" in path for path in reads) and "/api/v1/next" not in reads
    with database[1]() as db:
        assert db.get(CanvasLink, other.id).retry_at
        link = db.get(CanvasLink, remote.cid)
        assert not link.light_at and not link.retry_at


@pytest.mark.parametrize("size", [10, 100])
def test_sync_and_feed_query_bounds(client, database, remote, worker, size):
    client.post(remote.path).raise_for_status()
    toggle(client, remote.cid)
    items = [{"id": 100 + i, "name": f"Task {i}", "points_possible": 1} for i in range(size)]

    def respond(request):
        return httpx.Response(200, json=items if request.url.path.endswith("/assignments") else [])

    worker.connect = lambda: CanvasClient(
        "https://canvas.test", "fixture", transport=httpx.MockTransport(respond)
    )
    statements = []

    def record(_conn, _cursor, statement, *args):
        statements.append(statement)

    event.listen(database[0], "before_cursor_execute", record)
    try:
        assert worker.tick(datetime.now(UTC) + timedelta(hours=1)) == (remote.cid, "light")
        sync_sql = len(statements)
        statements.clear()
        assert client.get("/canvas/activity").json()["unread"] == size
        assert len(statements) == 3
        statements.clear()
        page = client.get("/canvas/updates").json()
        assert len(page["items"]) == min(size, 30) and page["more"] == (size > 30)
        assert len(statements) == 1
        statements.clear()
        ids = [item["id"] for item in page["items"]]
        client.post("/canvas/updates/read", json={"ids": ids}).raise_for_status()
        assert len(statements) == 1
        print("light, activity, list, acknowledge", size, sync_sql, 3, 1, 1)
        assert sync_sql == 8
    finally:
        event.remove(database[0], "before_cursor_execute", record)
    assert client.get("/canvas/activity").json()["unread"] == size - len(ids)
