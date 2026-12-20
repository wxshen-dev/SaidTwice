"""Course lookup, creation, and local settings use cases."""

import shutil

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import UseCaseError
from app.persistence.models import Course, LocalSetting


def require_course(db: Session, course_id: int) -> None:
    if db.get(Course, course_id) is None:
        raise UseCaseError("not_found", "Course not found")


def visible_courses():
    # The original local smoke course carries both markers. Never hide a real course by code alone.
    return Course.term.is_distinct_from("Verification only") | ~Course.name.startswith("TEST FIXTURE")


COURSE_BATCH = 100


def courses_query(after):
    return select(Course.id, Course.code, Course.name, Course.term).where(
        visible_courses(), Course.id > after).order_by(Course.id).limit(COURSE_BATCH + 1)


def course_batch(db: Session, after: int, *columns):
    """Today and Courses use the same stable order for labels, colors and pagination."""
    query = courses_query(after).add_columns(*columns)
    rows = db.execute(query).mappings().all()
    courses = rows[:COURSE_BATCH]
    ids = [course.id for course in courses]
    return courses, ids, ids[-1] if len(rows) > COURSE_BATCH else None


def list_courses(db: Session, limit: int, offset: int) -> tuple[list[Course], int]:
    visible = visible_courses()
    total = db.scalar(select(func.count(Course.id)).where(visible)) or 0
    rows = db.scalars(
        select(Course).where(visible).order_by(Course.created_at.desc(), Course.id.desc()).limit(limit).offset(offset)
    ).all()
    return list(rows), total


def create_course(db: Session, values: dict[str, str | None]) -> Course:
    if not values["name"] or not values["name"].strip():
        raise ValueError("Course name must not be blank")
    values = values.copy()
    values["name"] = values["name"].strip()
    for field in ("code", "instructor", "term"):
        if values[field] is not None:
            values[field] = values[field].strip() or None
    course = Course(**values)
    db.add(course)
    db.commit()
    db.refresh(course)
    return course


def get_course(db: Session, course_id: int) -> Course | None:
    return db.get(Course, course_id)


def correct_course(db: Session, course_id: int, fields: dict[str, str | None]) -> Course:
    course = db.scalar(select(Course).where(Course.id == course_id, visible_courses()))
    if course is None:
        raise UseCaseError("not_found", "Course not found")
    for field, value in fields.items():
        setattr(course, field, (value or "").strip() or None)
    db.commit()
    return course


def load_local_settings(db: Session) -> LocalSetting:
    row = db.get(LocalSetting, 1)
    if row is None:
        row = LocalSetting(id=1)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def update_local_settings(db: Session, values: dict[str, object]) -> LocalSetting:
    row = load_local_settings(db)
    for key, value in values.items():
        setattr(row, key, value)
    db.commit()
    db.refresh(row)
    return row


def inference_status() -> dict[str, object]:
    return {"cloud_llm_enabled": settings.cloud_llm_enabled, "study_cli_enabled": settings.study_enabled,
            "codex_cli_found": shutil.which("codex") is not None,
            "claude_cli_found": shutil.which("claude") is not None,
            "inference_verified": False}


def check_provider(provider: str) -> tuple[bool, str]:
    if provider == "openai_compatible_api":
        return False, "API connection is not configured; no request was sent."
    executable = "codex" if provider == "codex_cli" else "claude"
    found = shutil.which(executable) is not None
    detail = (f"{executable} executable found; authentication and inference were not tested."
              if found else f"{executable} executable was not found on PATH.")
    return found, detail
