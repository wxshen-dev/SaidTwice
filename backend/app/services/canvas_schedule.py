"""Local student permission, course windows and successful sync checkpoints."""

from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from hashlib import sha256

from sqlalchemy import func, select, update

from app.core.config import settings
from app.core.errors import UseCaseError
from app.persistence.models import AssessmentEvent, CanvasChange, Course, LocalSetting
from app.persistence.models import CanvasLink as Link
from app.services.class_schedule import schedule_pages, timetable
from app.services.courses import load_local_settings, visible_courses


def credentials():
    if settings.canvas_base_url and settings.canvas_token:
        # A token or institution change needs fresh permission. Never expose the token or this binding.
        return sha256(
            (settings.canvas_base_url.rstrip("/") + "\n" + settings.canvas_token).encode()
        ).hexdigest()
    return None


def permission(db):
    consent = db.scalar(select(LocalSetting.canvas_consent))
    if not consent:
        return "off"
    return "enabled" if consent == credentials() else "paused"


def records_allowed():
    """Same grant predicate before the first read and on the final course update."""
    return (
        Link.record_consent.is_not(None)
        & (Link.record_consent == credentials())
        & (Link.record_consent == select(LocalSetting.canvas_consent).scalar_subquery())
        & (Link.sync_policy != "off")
    )


def canvas_dates(course):
    for source in (course, course.get("term") or {}):
        if not isinstance(source, dict):
            continue
        try:
            starts, ends = [date.fromisoformat(source[field][:10]) for field in ("start_at", "end_at")]
        except (KeyError, ValueError, TypeError):
            continue
        if starts <= ends:
            return {"starts": starts, "ends": ends}
    return {}


def course_windows(db, ids):
    if not ids:
        return {}
    slots, _, _ = timetable(ids, schedule_pages(ids, db), db)
    dates = defaultdict(set)
    for slot in slots:
        dates[slot["course_id"]].add(slot["start"].date())
    # Dated meetings are a fallback. Allow for finals after the last lecture.
    return {cid: (min(days), max(days) + timedelta(days=14)) for cid, days in dates.items() if len(days) >= 2}


def period(link, today, fallback=None):
    starts, ends = fallback or (link.starts, link.ends)
    if not starts or not ends:
        return "unknown"
    if today < starts:
        return "upcoming" if starts - today <= timedelta(days=30) else "future"
    if today <= ends:
        return "current"
    return "recent" if today - ends <= timedelta(days=30) else "past"


def due(link, now):
    if link.sync_policy == "off" or link.retry_at and now < link.retry_at:
        return None
    stage = "current" if link.sync_policy == "always" else period(link, now.astimezone().date())
    if stage not in ("current", "recent", "upcoming"):
        return None
    light_due = stage == "current" and (not link.light_at or now - link.light_at >= timedelta(minutes=30))
    # On retry a broader overdue scan includes the light checks too. A failing announcement
    # endpoint must not prevent us revisiting old documents in the same course.
    if light_due and not link.retry_at:
        return "light"
    if not link.full_at or now - link.full_at >= timedelta(days=7):
        return "full"
    interval = timedelta(hours=6 if stage == "current" else 24)
    if not link.daily_at or now - link.daily_at >= interval:
        return "daily"
    return "light" if light_due else None


def checkpoint(db, batch, success):
    now = datetime.now(UTC)
    values = dict(refreshed_at=now, **batch.dates)
    if success and batch.mode not in ("submissions", "retry"):
        values.update(light_at=now, failures=0, retry_at=None)
        if batch.mode != "light":
            values["daily_at"] = now
        if batch.mode == "full":
            values["full_at"] = now
    # A course linked after opt-in can acquire a dated timetable on its first library import.
    initial = not batch.baseline and batch.mode in ("daily", "full")
    if initial and not batch.dates and batch.infer_dates:
        window = course_windows(db, [batch.course_id]).get(batch.course_id)
        if window:
            values["starts"], values["ends"] = window
    statement = update(Link).where(Link.course_id == batch.course_id)
    if batch.records:
        statement = statement.where(Link.external_course_id == batch.external_id, records_allowed())
        values["record_status"] = batch.records.status
    result = db.execute(statement.values(values).execution_options(synchronize_session=False))
    if batch.records and not result.rowcount:
        raise UseCaseError("conflict", "Personal assessment sync stopped.")


def links_query():
    return (
        select(Link, Course.name, Course.code)
        .join(Course, Course.id == Link.course_id)
        .where(visible_courses())
        .order_by(Link.course_id)
    )


def preferences(db):
    rows = db.execute(links_query()).all()
    state = permission(db)
    key = credentials() if state == "enabled" else None
    fallback = course_windows(db, [row[0].course_id for row in rows if not row[0].starts])
    items = []
    for link, name, code in rows:
        stage = period(link, date.today(), fallback.get(link.course_id))
        records = bool(key and link.record_consent == key)
        items.append(
            {
                "id": link.course_id,
                "name": name,
                "code": code,
                "policy": link.sync_policy,
                "records": records,
                "record_status": link.record_status if records else None,
                "period": stage,
                "checked": link.light_at,
                "retry_at": link.retry_at,
            }
        )
    return {"state": state, "items": items}


def configure(db, enabled, policies, records=None):
    records = records or {}
    key = credentials()
    if enabled and not key:
        raise UseCaseError("invalid", "Connect Canvas before enabling auto-sync.")
    rows = db.execute(links_query()).all()
    links = {row[0].course_id: row[0] for row in rows}
    if (policies.keys() | records.keys()) - links.keys():
        raise UseCaseError("not_found", "Only linked Canvas courses can be included.")
    fallback = course_windows(db, [cid for cid, link in links.items() if enabled and not link.starts])
    row = load_local_settings(db)
    for cid, link in links.items():
        if cid in fallback:
            link.starts, link.ends = fallback[cid]
        if enabled and cid in policies:
            link.sync_policy = policies[cid]
        keep = link.record_consent == key and row.canvas_consent == key
        allow = enabled and link.sync_policy != "off" and records.get(cid, keep)
        if allow and not keep:
            # Trigger the first check in the applicable term window, including recent terms.
            link.light_at = None
            if link.sync_policy == "term" and period(link, date.today()) != "current":
                link.daily_at = None
            link.record_status = None
        link.record_consent = key if allow else None
    row.canvas_consent = key if enabled else None
    db.commit()


def queue_query(now):
    upcoming = (
        select(AssessmentEvent.course_id, func.min(AssessmentEvent.due_at).label("due"))
        .where(AssessmentEvent.due_at >= now, AssessmentEvent.due_at <= now + timedelta(days=7))
        .group_by(AssessmentEvent.course_id)
        .subquery()
    )
    return (
        select(Link, upcoming.c.due)
        .join(Course, Course.id == Link.course_id)
        .outerjoin(upcoming, upcoming.c.course_id == Link.course_id)
        .where(visible_courses(), Link.sync_policy != "off")
        .order_by(upcoming.c.due.asc().nulls_last(), Link.course_id)
    )


def activity(db):
    state = permission(db)
    revision, failed, checked, courses = db.execute(
        select(
            func.max(Link.refreshed_at),
            func.count().filter((Link.failures > 0) & (Link.sync_policy != "off")),
            func.max(Link.light_at),
            func.jsonb_object_agg(Link.course_id, Link.refreshed_at).filter(Link.refreshed_at.is_not(None)),
        )
    ).one()
    unread = db.scalar(select(func.count()).select_from(CanvasChange).where(~CanvasChange.seen))
    return {
        "state": state,
        "revision": revision,
        "courses": courses or {},
        "unread": unread,
        "checked": checked,
        "failed": failed if state == "enabled" else 0,
    }
