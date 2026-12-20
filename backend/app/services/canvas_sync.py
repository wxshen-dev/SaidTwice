"""Read-only Canvas metadata import, with set-based PostgreSQL upserts."""

from datetime import UTC, datetime

from sqlalchemy import case, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.integrations.canvas_client import CanvasClient
from app.persistence.models import (
    AssessmentEvent,
    CanvasResource,
    CourseModule,
    Material,
    ModuleItem,
    SyncRun,
)
from app.services.canvas_changes import record_changes
from app.services.canvas_schedule import canvas_dates, checkpoint
from app.services.canvas_submissions import submission_snapshot
from app.services.canvas_sync_issues import sync_issues
from app.services.materials import add_prepared_batch

SOURCE_ENDPOINTS = {
    "files": "files",
    "pages": "pages",
    "assignments": "assignments",
    "announcements": "discussion_topics",
    "quizzes": "quizzes",
}
ITEM_RESOURCE_TYPES = {"File": "files", "Page": "pages", "Assignment": "assignments", "Quiz": "quizzes"}


def _assignment_rubric(item: dict) -> list[dict] | None:
    """Retain only student-visible Canvas rubric criteria and ratings."""
    raw = item.get("rubric")
    if not isinstance(raw, list):
        return None
    criteria = []
    for criterion in raw:
        if not isinstance(criterion, dict):
            continue
        ratings = criterion.get("ratings")
        criteria.append({
            "description": str(criterion.get("description") or ""),
            "long_description": str(criterion.get("long_description") or ""),
            "points": criterion.get("points") if isinstance(criterion.get("points"), (int, float)) else None,
            "ratings": [{"description": str(rating.get("description") or ""),
                         **({"long_description": str(rating["long_description"])} if rating.get("long_description") else {}),
                         "points": rating.get("points") if isinstance(rating.get("points"), (int, float)) else None}
                        for rating in ratings if isinstance(rating, dict)] if isinstance(ratings, list) else [],
        })
    return criteria or None


def collect_metadata(canvas: CanvasClient, external_course_id: int, work, existing, *, only=None):
    errors = []
    sources = {}
    prefix = f"/api/v1/courses/{external_course_id}"
    saved = {kind for kind, _ in existing}

    def directory(name):
        if name == "modules":
            return canvas.preview_modules(external_course_id)
        if name == "assignments":
            return canvas.assignments(external_course_id)
        if name == "syllabus":
            detail = canvas.course_detail(external_course_id)
            work.dates = canvas_dates(detail)
            if "syllabus_body" not in detail or (not detail["syllabus_body"] and "syllabus" not in saved):
                return []
            return [{"id": "syllabus", "title": "Syllabus", "body": detail["syllabus_body"], "html_url": detail.get("html_url")}]
        params = {"per_page": 100}
        if name == "pages":
            params["include[]"] = ["body"]
        if name == "announcements":
            params["only_announcements"] = "true"
        path = f"{prefix}/{SOURCE_ENDPOINTS[name]}"

        def read_list():
            return list(canvas.pages(path, **params))

        if name in ("pages", "files", "quizzes"):
            return work.optional_list((canvas.origin, path), read_list, saved=only is not None or not existing or name in saved)
        return read_list()

    names = ["modules", *SOURCE_ENDPOINTS, "syllabus"]
    if only is not None:
        names = [name for name in names if name in only]
    for name, rows, error in work.read("catalog", names, directory):
        if error:
            errors.append(f"{name}: {error}")
        else:
            sources[name] = rows
    modules = sources.pop("modules", [])
    # Canvas can omit a removed rubric from a list. Confirm on the individual assignment
    # before clearing a previously saved rubric, leaving the old one intact on a failed read.
    missing = {}
    for item in sources.get("assignments", []):
        previous = existing.get(resource_key("assignments", item))
        if previous and previous.canvas_rubric and "rubric" not in item:
            missing[item["id"]] = item
    for aid, detail, error in work.read("catalog", missing, lambda aid: canvas.get(f"{prefix}/assignments/{aid}")):
        if error:
            errors.append(f"assignment {aid}: {error}")
        elif isinstance(detail, dict) and detail.get("id") == aid and not detail.get("locked_for_user"):
            missing[aid]["rubric"] = detail.get("rubric")
        else:
            errors.append(f"assignment {aid}: Could not verify rubric")
    # Some courses publish pages only through Modules. Only follow explicit, unlocked links.
    pages = {p["url"]: p for p in sources.get("pages", []) if p.get("url")}

    def page_url(slug):
        if not isinstance(slug, str) or not slug or slug in (".", "..") or any(c in slug for c in "/?#"):
            return None
        return f"{canvas.origin}{prefix}/pages/{slug}"

    pending = {}
    for slug, page in pages.items():
        if "body" not in page and page.get("locked_for_user") is False and (url := page_url(slug)):
            pending[slug] = url
    for module in modules:
        for item in module.get("items", []):
            slug = item.get("page_url")
            url = page_url(slug)
            if (item.get("type") == "Page" and url and item.get("url") == url
                    and (item.get("content_details") or {}).get("locked_for_user") is False
                    and "body" not in pages.get(slug, {}) and not pages.get(slug, {}).get("locked_for_user")):
                pending[slug] = url
    for slug, page, error in work.read("pages", pending, lambda slug: canvas.get(pending[slug])):
        if error:
            errors.append(f"module page: {error}")
        elif isinstance(page, dict) and page.get("url") == slug and not page.get("locked_for_user"):
            pages[slug] = page
    if pages:
        sources["pages"] = list(pages.values())
    return modules, sources, errors


def resource_key(kind: str, source: dict) -> tuple[str, str] | None:
    external = source.get("url") if kind == "pages" else source.get("id")
    if external is None:
        return None
    return kind, str(external)


def _save_resources(db, resources, superseded_ids):
    if not resources:
        return {}
    statement = insert(CanvasResource).values(list(resources.values()))
    incoming = statement.excluded
    current = CanvasResource
    # Keep the previous evidence when a read failed or only the directory was visible.
    keep = incoming.material_id.is_(None) & current.material_id.is_not(None)
    if superseded_ids:
        keep &= current.material_id.not_in(superseded_ids)
    updates = {
        "file_version": func.coalesce(incoming.file_version, current.file_version),
        "file_ids": func.coalesce(incoming.file_ids, current.file_ids),
        "title": incoming.title,
        "html_url": func.coalesce(incoming.html_url, current.html_url),
        "error": incoming.error,
    }
    for field in ("material_id", "content_hash", "status"):
        updates[field] = case((keep, getattr(current, field)), else_=incoming[field])
    rows = db.execute(statement.on_conflict_do_update(
        constraint="uq_canvas_resource_identity", set_=updates,
    ).returning(current.id, current.resource_type, current.external_id))
    return {(kind, external): local for local, kind, external in rows}


def _item_key(item):
    kind = str(item.get("type") or "unknown")
    external = item.get("content_id") or item.get("page_url") or item.get("id")
    return (ITEM_RESOURCE_TYPES.get(kind, kind), str(external)) if external is not None else None


def sync_metadata(
    db: Session, course_id: int, modules: list[dict], sources: dict[str, list[dict]], errors: list[str],
    *, batch=None, status_overrides=None,
) -> SyncRun | None:
    prepared = batch.prepared if batch else {}
    superseded_ids = []
    if batch:
        changed = prepared.keys() | batch.cleared
        superseded_ids = [batch.existing[k].material_id for k in changed
                          if k in batch.existing and batch.existing[k].material_id]
    status_overrides = status_overrides or {}
    if superseded_ids:
        db.execute(update(Material).where(Material.id.in_(superseded_ids), Material.course_id == course_id).values(is_current=False))
    materials = add_prepared_batch(db, course_id, prepared) if prepared else {}
    module_values = [
        {"course_id": course_id, "external_id": module["id"], "title": str(module["name"])[:240], "position": int(module["position"])}
        for module in modules if isinstance(module.get("id"), int)
    ]
    module_ids: dict[int, int] = {}
    if module_values:
        statement = insert(CourseModule).values(module_values)
        rows = db.execute(statement.on_conflict_do_update(constraint="uq_module_course_external", set_={"title": statement.excluded.title, "position": statement.excluded.position}).returning(CourseModule.id, CourseModule.external_id)).all()
        module_ids = {external: local for local, external in rows}

    resource_values: dict[tuple[str, str], dict] = {}
    for kind, items in sources.items():
        for source in items:
            key = resource_key(kind, source)
            if not key:
                continue
            title = source.get("display_name") or source.get("title") or source.get("name") or "Untitled source"
            resource_values[key] = {
                "course_id": course_id, "resource_type": key[0], "external_id": key[1], "title": str(title)[:240],
                "file_version": source.get("_version"), "file_ids": source.get("_file_ids"),
                "html_url": source.get("html_url"), "status": "discovered", "material_id": None, "content_hash": None, "error": None,
            }
    for module in modules:
        for item in module.get("items", []):
            key = _item_key(item)
            if not key:
                continue
            locked = (item.get("content_details") or {}).get("locked_for_user")
            if key not in resource_values:
                resource_values[key] = {
                    "course_id": course_id, "resource_type": key[0], "external_id": key[1],
                    "title": str(item.get("title") or "Untitled item")[:240], "html_url": item.get("html_url"),
                    "file_version": None, "file_ids": None, "status": "discovered", "material_id": None, "content_hash": None, "error": None,
                }
            if locked or item.get("type") in ("ExternalTool", "ExternalUrl"):
                resource_values[key]["status"] = "needs_access"

    for key, material in materials.items():
        if key in resource_values:
            resource_values[key].update({"material_id": material.id, "content_hash": prepared[key].content_hash, "status": material.status})
    for key, (status, error) in status_overrides.items():
        if key in resource_values and key not in materials:
            resource_values[key].update({"status": status, "error": error})

    resource_ids = _save_resources(db, resource_values, superseded_ids)
    item_values = []
    for module in modules:
        local_module = module_ids.get(module.get("id"))
        if local_module is None:
            continue
        for item in module.get("items", []):
            if not isinstance(item.get("id"), int):
                continue
            item_values.append({
                "module_id": local_module, "external_id": item["id"], "canvas_resource_id": resource_ids.get(_item_key(item)),
                "position": int(item.get("position") or 0), "title": str(item.get("title") or "Untitled item")[:240],
                "item_type": str(item.get("type") or "unknown")[:32], "html_url": item.get("html_url"),
                "locked": bool((item.get("content_details") or {}).get("locked_for_user")),
            })
    if item_values:
        statement = insert(ModuleItem).values(item_values)
        fields = ("canvas_resource_id", "position", "title", "item_type", "html_url", "locked")
        db.execute(statement.on_conflict_do_update(
            constraint="uq_module_item_identity", set_={field: statement.excluded[field] for field in fields},
        ))

    assessments = sync_assessments(db, course_id, sources, batch.existing if batch else {})
    if batch:
        changed = record_changes(db, batch, resource_values, resource_ids, assessments)
        if batch.mode != "submissions" or changed:
            checkpoint(db, batch, not sync_issues("; ".join(errors)).sync_failed)
        if batch.records:
            batch.records.save(db)
        if batch.mode in ("light", "submissions"):
            db.commit()
            return None
    counts = dict(db.execute(select(CanvasResource.status, func.count(CanvasResource.id)).where(CanvasResource.course_id == course_id).group_by(CanvasResource.status)).all())
    attention = sum(counts.get(status, 0) for status in ("needs_access", "needs_ocr", "failed"))
    # Reused linked files are in the same course inventory as ready_count.
    status = "metadata_only" if counts.get("discovered") else "completed"
    run = SyncRun(
        course_id=course_id,
        status="partial" if errors or attention else status,
        resource_count=sum(counts.values()),
        ready_count=counts.get("ready", 0),
        attention_count=attention,
        error="; ".join(errors) or None,
        finished_at=datetime.now(UTC),
    )
    db.add(run)
    db.commit()
    return run


def _assessment(course_id, kind, item, old, checked):
    assignment = kind == "assignments"
    title = item.get("name" if assignment else "title")
    # Missing fields in a partial listing are distinct from explicit nulls.
    due = old.due_at if old else None
    if "due_at" in item:
        due = datetime.fromisoformat(item["due_at"]) if item["due_at"] else None
    row = {
        "course_id": course_id,
        "external_id": item["id"],
        "due_at": due,
        "html_url": item.get("html_url"),
        "title": str(title or ("Untitled assignment" if assignment else "Untitled Canvas quiz"))[:240],
        "points_possible": item.get("points_possible", old.points_possible if old else None),
    }
    if assignment:
        rubric = old.canvas_rubric if old and "rubric" not in item else _assignment_rubric(item)
        if old and "submission_types" not in item:
            item = dict(item, submission_types=old.submission_types)
        row.update(
            origin="canvas_assignment",
            kind="assignment",
            canvas_rubric=rubric,
            **submission_snapshot(item, checked),
        )
    else:
        row.update(
            origin="canvas_quiz",
            kind="exam",
            rules_source="Canvas quiz metadata; format, aids and scope still need verification",
        )
    return row


def sync_assessments(db, course_id, sources, existing):
    checked = datetime.now(UTC)
    assessments = {}
    for kind in ("assignments", "quizzes"):
        rows = {}
        for item in sources.get(kind, []):
            if isinstance(item.get("id"), int):
                key = resource_key(kind, item)
                rows[key] = _assessment(course_id, kind, item, existing.get(key), checked)
        if not rows:
            continue
        assessments.update(rows)
        statement = insert(AssessmentEvent).values(list(rows.values()))
        # Only update Canvas fields, preserving student-entered rules and writing workspaces.
        fixed = {"course_id", "external_id", "origin", "kind", "rules_source"}
        fields = next(iter(rows.values())).keys() - fixed
        db.execute(
            statement.on_conflict_do_update(
                constraint="uq_assessment_course_origin_external",
                set_={name: statement.excluded[name] for name in fields},
            )
        )

    # Retain old writing workspaces, but retire absent assignments from the monitor.
    if "assignments" in sources:
        db.execute(
            update(AssessmentEvent)
            .where(
                AssessmentEvent.course_id == course_id,
                AssessmentEvent.origin == "canvas_assignment",
                AssessmentEvent.checked_at < checked,
            )
            .values(checked_at=None)
        )
    return assessments
