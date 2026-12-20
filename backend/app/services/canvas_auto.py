"""One worker per local API. Browser tabs only signal interest in already-due work."""

import logging
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from threading import Event, Thread
from time import monotonic

from sqlalchemy import select, update

from app.core.config import settings
from app.core.errors import UseCaseError
from app.integrations.canvas_client import CanvasClient, CanvasError
from app.persistence.database import SessionLocal, get_db
from app.persistence.models import CanvasLink, LocalSetting
from app.services.canvas_import import sync_course
from app.services.canvas_schedule import due, permission, queue_query
from app.services.canvas_work import progress

log = logging.getLogger(__name__)


def client():
    return CanvasClient(settings.canvas_base_url, settings.canvas_token)


def failure(db, course, now, status):
    if status == 401:
        db.execute(
            update(LocalSetting)
            .where(LocalSetting.id == 1, LocalSetting.canvas_consent.is_not(None))
            .values(canvas_consent="paused")
        )
    else:
        count = db.scalar(select(CanvasLink.failures).where(CanvasLink.course_id == course))
        delay = max(15 if status == 429 else 1, min(120, 2 ** min(count, 7)))
        retry = now + timedelta(minutes=delay)
        if status == 429:
            # Canvas rate limits apply to the connection, including the other courses.
            db.execute(
                update(CanvasLink)
                .where((CanvasLink.retry_at.is_(None)) | (CanvasLink.retry_at < retry))
                .values(retry_at=retry)
            )
        db.execute(
            update(CanvasLink)
            .where(CanvasLink.course_id == course)
            .values(failures=count + 1, retry_at=retry)
        )
    db.commit()


class AutoSync:
    def __init__(self, sessions=SessionLocal, connect=client):
        self.sessions = sessions
        self.connect = connect
        self.signal = Event()
        self.closed = Event()
        self.priority = None
        self.quiet_until = 0
        self.generation = 0

    def wake(self, course=None, *, reconfigured=False):
        if reconfigured:
            self.generation += 1
        self.priority = course
        self.quiet_until = monotonic() + 30
        self.signal.set()

    def next_job(self, db, now):
        if permission(db) != "enabled":
            return None
        candidates = []
        for link, _ in db.execute(queue_query(now)):
            mode = due(link, now)
            cid = link.course_id
            if not mode or progress(cid) or (mode == "full" and monotonic() < self.quiet_until):
                continue
            # Ties keep the database order, nearest upcoming deadline first.
            candidates.append((cid, mode))
        return min(
            candidates,
            key=lambda job: (("light", "daily", "full").index(job[1]), job[0] != self.priority),
            default=None,
        )

    def tick(self, now=None):
        now = now or datetime.now(UTC)
        generation = self.generation

        def cancelled():
            return self.closed.is_set() or self.generation != generation

        with self.sessions() as db:
            job = self.next_job(db, now)
            db.rollback()
            if not job or cancelled():
                return None
            course, mode = job
            try:
                with self.connect() as canvas:
                    result = sync_course(course, canvas, db, mode=mode, cancelled=cancelled)
            except Exception as error:  # noqa: BLE001 - isolate each course, including malformed provider data
                db.rollback()
                if cancelled() or (isinstance(error, UseCaseError) and error.kind == "conflict"):
                    return None
                # A malformed response from one course must not starve the rest of the queue.
                log.warning("Canvas auto-sync deferred (%s)", type(error).__name__)
                failure(db, course, now, error.status_code if isinstance(error, CanvasError) else None)
            else:
                if result["sync_failed"] and not cancelled():
                    failure(db, course, now, None)
            return job

    def run(self):
        while not self.closed.is_set():
            self.signal.clear()
            delay = 60
            try:
                if self.tick():
                    delay = 1
            except Exception as exc:  # noqa: BLE001 - keep the long-lived local worker running
                # Keep the scheduler alive during local database restarts, without logging private payloads.
                log.warning("Canvas auto-sync interrupted (%s)", type(exc).__name__)
            if not self.closed.is_set():
                self.signal.wait(delay)


@asynccontextmanager
async def lifespan(app):
    # Test clients and custom dependency scopes must never start the production account worker.
    if get_db in app.dependency_overrides or not settings.canvas_base_url or not settings.canvas_token:
        yield
        return
    worker = AutoSync()
    app.state.auto_sync = worker
    thread = Thread(target=worker.run, name="canvas-auto")
    thread.start()
    try:
        yield
    finally:
        worker.closed.set()
        worker.signal.set()
        thread.join()
        app.state.auto_sync = None
