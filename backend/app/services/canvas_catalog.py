"""Canvas catalog use cases."""

from sqlalchemy import func, select

from app.core.errors import UseCaseError
from app.services.canvas_sync_issues import sync_issues
from app.services.canvas_work import progress
from app.persistence.models import CanvasLink, CanvasResource, Course, CourseModule, ModuleItem, SyncRun


def list_resources(course_id, limit, offset, db, *, metadata_only=False):
    if limit < 1 or limit > 100 or offset < 0:
        raise UseCaseError("invalid", "limit must be 1–100 and offset must be nonnegative")
    if db.get(Course, course_id) is None:
        raise UseCaseError("not_found", "Course not found")
    conditions = [CanvasResource.course_id == course_id]
    if metadata_only:
        conditions.append(CanvasResource.material_id.is_(None))
    total = db.scalar(select(func.count(CanvasResource.id)).where(*conditions)) or 0
    rows = db.execute(
        select(CanvasResource.id, CanvasResource.resource_type, CanvasResource.title,
               CanvasResource.status, CanvasResource.html_url, CanvasResource.error, CanvasResource.material_id)
        .where(*conditions)
        .order_by(CanvasResource.id.desc())
        .limit(limit).offset(offset)
    ).all()
    modules_by_resource: dict[int, set[str]] = {row.id: set() for row in rows}
    if rows:
        for resource_id, title in db.execute(
            select(ModuleItem.canvas_resource_id, CourseModule.title)
            .join(CourseModule, CourseModule.id == ModuleItem.module_id)
            .where(CourseModule.course_id == course_id, ModuleItem.canvas_resource_id.in_(modules_by_resource))
        ):
            modules_by_resource[resource_id].add(title)
    return {"items": [{"id": row.id, "resource_type": row.resource_type, "title": row.title,
                       "status": row.status, "html_url": row.html_url, "error": row.error,
                       "material_id": row.material_id, "modules": sorted(modules_by_resource[row.id])}
                      for row in rows], "total": total, "limit": limit, "offset": offset}



def course_canvas_summary(course_id, db):
    if db.get(Course, course_id) is None:
        raise UseCaseError("not_found", "Course not found")
    external_id = db.scalar(select(CanvasLink.external_course_id).where(CanvasLink.course_id == course_id))
    recent = db.scalar(select(SyncRun).where(SyncRun.course_id == course_id).order_by(SyncRun.created_at.desc(), SyncRun.id.desc()).limit(1))
    issues = sync_issues(recent.error if recent else None)
    return {"linked": external_id is not None, "external_course_id": external_id, "progress": progress(course_id), "last_sync": {
        "run_id": recent.id,
        "status": recent.status, "created_at": recent.created_at, "resource_count": recent.resource_count,
        "attention_count": recent.attention_count, "error": recent.error,
        "unavailable_lists": issues.unavailable_lists, "failed_reads": dict(issues.failed_reads),
        "sync_failed": issues.sync_failed,
    } if recent else None}



def list_modules(course_id, limit, offset, db):
    if limit < 1 or limit > 100 or offset < 0:
        raise UseCaseError("invalid", "limit must be 1–100 and offset must be nonnegative")
    if db.get(Course, course_id) is None:
        raise UseCaseError("not_found", "Course not found")
    total = db.scalar(select(func.count(CourseModule.id)).where(CourseModule.course_id == course_id)) or 0
    rows = db.execute(select(CourseModule.id, CourseModule.title, CourseModule.position).where(CourseModule.course_id == course_id).order_by(CourseModule.position, CourseModule.id).limit(limit).offset(offset)).all()
    return {"items": [{"id": id, "title": title, "position": position} for id, title, position in rows], "total": total, "limit": limit, "offset": offset}



def list_module_items(course_id, module_id, limit, offset, db):
    if limit < 1 or limit > 100 or offset < 0:
        raise UseCaseError("invalid", "limit must be 1–100 and offset must be nonnegative")
    if db.scalar(select(CourseModule.id).where(CourseModule.id == module_id, CourseModule.course_id == course_id)) is None:
        raise UseCaseError("not_found", "Module not found in this course")
    total = db.scalar(select(func.count(ModuleItem.id)).where(ModuleItem.module_id == module_id)) or 0
    rows = db.execute(
        select(ModuleItem.id, ModuleItem.title, ModuleItem.item_type, ModuleItem.position, ModuleItem.html_url, ModuleItem.locked, CanvasResource.status, CanvasResource.material_id)
        .outerjoin(CanvasResource, CanvasResource.id == ModuleItem.canvas_resource_id)
        .where(ModuleItem.module_id == module_id)
        .order_by(ModuleItem.position, ModuleItem.id).limit(limit).offset(offset)
    ).all()
    return {"items": [{"id": id, "title": title, "item_type": kind, "position": position, "html_url": url, "locked": locked, "status": status or "discovered", "material_id": material_id} for id, title, kind, position, url, locked, status, material_id in rows], "total": total, "limit": limit, "offset": offset}
