"""A fresh read of the current local course sources, in the same order as Today."""
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import distinct_on

from app.persistence.models import CanvasLink, Course, SyncRun
from app.services.courses import course_batch
from app.services.canvas_sync_issues import sync_issues
from app.services.class_schedule import schedule_pages, timetable, weekly_times
from app.services.course_identity import identity, page_source


def latest_syncs(ids):
    return select(SyncRun.course_id, SyncRun.status, SyncRun.finished_at, SyncRun.created_at,
                  SyncRun.attention_count, SyncRun.error, CanvasLink.light_at).outerjoin(
        CanvasLink, CanvasLink.course_id == SyncRun.course_id).where(
        SyncRun.course_id.in_(ids)).ext(distinct_on(SyncRun.course_id)).order_by(
        SyncRun.course_id, SyncRun.created_at.desc(), SyncRun.id.desc())


def _sync(row):
    issues = sync_issues(row.error)
    when = row.finished_at or row.created_at
    if row.light_at and not issues.sync_failed:
        when = max(when, row.light_at)
    return dict(status=row.status, time=when,
                attention=row.attention_count, lists=issues.unavailable_lists, failed=issues.sync_failed)


def _weekly(pages):
    # A recurring time is useful even when no dated class can be established.
    by_time = {}
    for page in pages:
        for day, intervals in weekly_times(page.body.splitlines()).items():
            for start, end in sorted(intervals):
                by_time.setdefault((day, start, end), dict(day=day, start=start, end=end, source=page_source(page)))
    return list(by_time.values())


def directory(after, db):
    courses, ids, next_after = course_batch(db, after, Course.instructor, Course.created_at)
    if not courses:
        return dict(items=[], next_after=None)
    pages = schedule_pages(ids, db)
    slots, _, links = timetable(ids, pages, db)
    dates = defaultdict(list)
    for slot in slots:
        dates[slot["course_id"]].append(slot)
    syncs = {row.course_id: _sync(row) for row in db.execute(latest_syncs(ids))}
    items = []
    for course in courses:
        cid = course.id
        info = identity(course, pages[cid])
        items.append({**course, **info, "slots": dates[cid], "linked": cid in links,
                      "weekly": [] if dates[cid] else _weekly(pages[cid]), "sync": syncs.get(cid)})
    return dict(items=items, next_after=next_after)
