"""Canvas import use cases."""

import re
from contextlib import ExitStack
from dataclasses import dataclass, field
from hashlib import sha256
from time import monotonic

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.errors import UseCaseError
from app.persistence.models import CanvasLink, Course, SyncRun
from app.services.canvas_attachments import FileLink, file_links
from app.services.canvas_changes import snapshot
from app.services.canvas_files import FilePlan, collect_files
from app.services.canvas_images import image_refs
from app.services.canvas_links import BODY_FIELDS, collect_linked_content
from app.services.canvas_records import RecordBatch, prepare_records
from app.services.canvas_schedule import canvas_dates
from app.services.canvas_sync import (
    SOURCE_ENDPOINTS,
    collect_metadata,
    resource_key,
    sync_metadata,
)
from app.services.canvas_sync_issues import sync_issues
from app.services.canvas_work import course_work
from app.services.materials import DATA_ROOT, prepare_material


def import_course(external_id, canvas, db):
    matches = [item for item in canvas.courses() if item.get("id") == external_id]
    if not matches:
        raise UseCaseError("not_found", "Canvas course is not accessible to this student")
    existing = db.scalar(select(CanvasLink).where(CanvasLink.external_course_id == external_id))
    if existing:
        return {"course_id": existing.course_id, "created": False}
    source = matches[0]
    term = source.get("term")
    course = Course(name=str(source.get("name") or "Canvas course")[:200],
                    code=str(source.get("course_code") or "")[:40] or None,
                    term=(str(term.get("name") or "").strip()[:80] or None) if isinstance(term, dict) else None)
    try:
        db.add(course)
        db.flush()
        db.add(CanvasLink(course_id=course.id, external_course_id=external_id, **canvas_dates(source)))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise UseCaseError("conflict", "Canvas course is already linked") from exc
    return {"course_id": course.id, "created": True}


@dataclass
class SyncBatch:
    course_id: int
    external_id: int
    existing: dict
    errors: list[str]
    mode: str
    baseline: bool
    dates: dict
    infer_dates: bool
    image_changes: set = field(default_factory=set)
    prepared: dict = field(default_factory=dict)
    cleared: set = field(default_factory=set)
    records: RecordBatch | None = None


def _prepare_pages(batch, origin, modules, sources, plan):
    external_id = batch.external_id
    linked = plan.linked
    for module in modules:
        for item in module.get("items", []):
            fid = item.get("content_id")
            if (item.get("type") == "File" and isinstance(fid, int)
                    and not (item.get("content_details") or {}).get("locked_for_user")):
                linked[fid] = FileLink(fid, item.get("title") or "File", False, 0)
    for kind, body_field in BODY_FIELDS.items():
        for source in sources.get(kind, []):
            body = source.get(body_field)
            key = resource_key(kind, source)
            if not key:
                continue
            prior = batch.existing.get(key)
            if source.get("locked_for_user") or source.get("published") is False:
                continue
            # Only course content attachments, never a student's submission attachments.
            ids = set()
            for entry in source.get("attachments") or []:
                fid = entry.get("id")
                if isinstance(fid, int) and not entry.get("locked_for_user"):
                    ids.add(fid)
                    linked.setdefault(fid, FileLink(fid, entry.get("display_name") or "File", False, 0))
            if body_field not in source or (body is not None and not isinstance(body, str)):
                # A missing field is not evidence that the previous content was cleared.
                if ids:
                    source["_file_ids"] = sorted(ids | set(prior.file_ids or [])) if prior else sorted(ids)
                continue
            if not body or not body.strip():
                source["_file_ids"] = sorted(ids)
                if prior and prior.material_id:
                    batch.cleared.add(key)
                continue
            raw = body.encode("utf-8")
            for ref in image_refs(raw, external_id, origin):
                plan.images.setdefault(ref.file_id, set()).add(key)
            # Unchanged pages may predate attachment support or a previous download may have failed.
            for link in file_links(raw, external_id, origin):
                ids.add(link.file_id)
                if link.file_id not in linked or link.pdf_hint:
                    linked[link.file_id] = link
            source["_file_ids"] = sorted(ids)
            if prior and prior.material_id and prior.content_hash == sha256(raw).hexdigest():
                continue
            try:
                title = str(source.get("title") or source.get("name") or "Canvas content")[:240]
                batch.prepared[key] = prepare_material(
                    batch.course_id, title, raw, "canvas_html", f"canvas_{kind}_{key[1]}.html"[:255])
            except UseCaseError as exc:
                batch.errors.append(f"{kind} {key[1]}: {exc.detail}")


def _retry_scope(db, course_id, run_id, existing):
    """Only replay independent failed reads. Rediscover dependencies if their origin is uncertain."""
    run = db.execute(select(SyncRun.id, SyncRun.error).where(SyncRun.course_id == course_id)
                     .order_by(SyncRun.created_at.desc(), SyncRun.id.desc()).limit(1)).first()
    if not run or run.id != run_id:
        raise UseCaseError("not_found", "The current sync run was not found in this course")
    lists, retained, files = set(), [], set()
    linked = {fid for row in existing.values() for fid in row.file_ids or ()}
    for message in run.error.split("; ") if run.error else ():
        name = message.partition(": ")[0]
        if not sync_issues(message).sync_failed:
            retained.append(message)
        elif name in SOURCE_ENDPOINTS or name == "syllabus":
            lists.add(name)
        elif name == "records":
            lists.update(("assignments", "quizzes"))
        elif match := re.fullmatch(r"(?:linked )?file ([1-9]\d{0,17})", name):
            fid = int(match[1])
            if fid not in linked and ("files", str(fid)) not in existing:
                return None, [], {}
            files.add(fid)
        else:
            return None, [], {}
    if not (lists or files):
        return None, [], {}
    return lists, retained, {fid: fid in linked for fid in files}


LIGHT_SOURCES = {"assignments", "announcements", "quizzes"}


def refresh_submissions(course_id, canvas, db):
    return sync_course(course_id, canvas, db, mode="submissions")


def sync_course(course_id, canvas, db, *, mode="daily", retry_id=None, cancelled=None):
    started = monotonic()
    if retry_id is not None:
        mode = "retry"
    with course_work(course_id, full=mode == "full", cancelled=cancelled) as work, ExitStack() as stack:
        if cancelled:
            canvas.before_read(work.check)
        only = {"submissions": {"assignments"}, "light": LIGHT_SOURCES}.get(mode)
        link, existing = snapshot(db, course_id, only)
        external_id = link.external_course_id
        retained, retry_files = [], {}
        if retry_id is not None:
            only, retained, retry_files = _retry_scope(db, course_id, retry_id, existing)
        db.rollback()  # No database transaction while waiting for Canvas.
        modules, sources, errors = collect_metadata(canvas, external_id, work, existing, only=only)
        errors.extend(retained)
        batch = SyncBatch(
            course_id, external_id, existing, errors, mode, link.baseline, work.dates, link.infer_dates
        )
        if mode == "submissions" and errors:
            raise UseCaseError("unavailable", "Unable to check Canvas submissions.")
        try:
            if link.records_allowed and mode != "submissions" and "assignments" in sources:
                batch.records = prepare_records(canvas, db, batch, link, sources, work, stack)
            overrides = {}
            if mode != "submissions":
                include_files = mode != "light"
                if include_files:
                    collect_linked_content(canvas, external_id, modules, sources, errors, work)
                files = {f["id"]: f for f in sources.get("files", []) if isinstance(f.get("id"), int)}
                plan = FilePlan(files, retry_files)
                _prepare_pages(batch, canvas.origin, modules, sources, plan)
                if include_files:
                    overrides = collect_files(plan, canvas, db, batch, work)
                    sources["files"] = list(files.values())
            work.check()
            work.stage("saving")
            run = sync_metadata(db, course_id, modules, sources, errors, batch=batch, status_overrides=overrides)
        except Exception:
            db.rollback()
            for item in batch.prepared.values():
                (DATA_ROOT / item.relative).unlink(missing_ok=True)
            raise
    if mode == "submissions":
        return {"checked": len(sources["assignments"])}
    if mode == "light":
        return {"sync_failed": sync_issues("; ".join(errors)).sync_failed}
    return {
        "run_id": run.id,
        "status": run.status,
        "resource_count": run.resource_count,
        "ready_count": run.ready_count,
        "attention_count": run.attention_count,
        "errors": errors,
        "scope": "authorized_sources",
        "sync_failed": sync_issues(run.error).sync_failed,
        "changed": len(batch.prepared) + len(batch.cleared),
        "elapsed_seconds": round(monotonic() - started, 3),
    }


def read_sync(course_id, run_id, db):
    run = db.scalar(select(SyncRun).where(SyncRun.id == run_id, SyncRun.course_id == course_id))
    if run is None:
        raise UseCaseError("not_found", "Sync run not found in this course")
    return {
        "run_id": run.id,
        "status": run.status,
        "resource_count": run.resource_count,
        "ready_count": run.ready_count,
        "attention_count": run.attention_count,
        "error": run.error,
        "created_at": run.created_at,
        "finished_at": run.finished_at,
    }
