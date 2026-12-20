"""Read-only Canvas HTTP routes and provider error translation."""

from collections.abc import Generator
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy.orm import Session

from app.contracts.schemas import CanvasFile
from app.core.config import settings
from app.integrations.canvas_client import CanvasClient
from app.persistence.database import get_db
from app.services import (
    canvas_access,
    canvas_attachments,
    canvas_catalog,
    canvas_changes,
    canvas_images,
    canvas_import,
    canvas_schedule,
)
from app.services.canvas_work import progress

router = APIRouter(prefix="/canvas", tags=["canvas"])


@router.get("/courses/{course_id}/images/{file_id}")
def inline_image(course_id: int, file_id: int) -> FileResponse:
    path, mime = canvas_images.local_image(course_id, file_id)
    return FileResponse(path, media_type=mime, headers={"X-Content-Type-Options": "nosniff"})


@router.get("/status")
def status() -> dict[str, object]:
    return canvas_access.status()


def get_canvas() -> Generator[CanvasClient, None, None]:
    if not settings.canvas_base_url or not settings.canvas_token:
        raise HTTPException(503, "Canvas is not configured on this local device")
    try:
        with CanvasClient(settings.canvas_base_url, settings.canvas_token) as canvas:
            yield canvas
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


Canvas = Annotated[CanvasClient, Depends(get_canvas)]
Database = Annotated[Session, Depends(get_db)]


@router.post("/test")
def test_connection(canvas: Canvas) -> dict[str, object]:
    return canvas_access.test_connection(canvas)


@router.get("/courses")
def courses(canvas: Canvas) -> dict[str, object]:
    return canvas_access.courses(canvas)


@router.get("/courses/{external_id}/preview")
def preview(external_id: int, canvas: Canvas) -> dict[str, object]:
    return canvas_access.preview(external_id, canvas)


@router.post("/courses/{external_id}/import")
def import_course(external_id: int, canvas: Canvas, db: Database) -> dict[str, object]:
    return canvas_import.import_course(external_id, canvas, db)


@router.post("/courses/{course_id}/materials/{material_id}/pdfs/{file_id}")
def save_pdf(course_id: int, material_id: int, file_id: int, canvas: Canvas, db: Database) -> CanvasFile:
    return canvas_attachments.save_pdf(db, canvas, course_id, material_id, file_id)


@router.post("/courses/{course_id}/submissions/refresh")
def refresh_submissions(course_id: int, canvas: Canvas, db: Database) -> dict[str, int]:
    return canvas_import.refresh_submissions(course_id, canvas, db)


@router.get("/courses/{course_id}/sync-progress")
def sync_progress(course_id: int) -> dict | None:
    return progress(course_id)


@router.post("/courses/{course_id}/sync")
def sync_course(course_id: int, canvas: Canvas, db: Database, full: bool = False) -> dict[str, object]:
    return canvas_import.sync_course(course_id, canvas, db, mode="full" if full else "daily")


@router.get("/courses/{course_id}/sync/{run_id}")
def read_sync(course_id: int, run_id: int, db: Database) -> dict[str, object]:
    return canvas_import.read_sync(course_id, run_id, db)


@router.post("/courses/{course_id}/sync/{run_id}/retry")
def retry_sync(course_id: int, run_id: int, canvas: Canvas, db: Database) -> dict[str, object]:
    return canvas_import.sync_course(course_id, canvas, db, retry_id=run_id)


@router.get("/courses/{course_id}/resources")
def list_resources(
    course_id: int, db: Database, limit: int = 50, offset: int = 0, metadata_only: bool = False
) -> dict[str, object]:
    return canvas_catalog.list_resources(course_id, limit, offset, db, metadata_only=metadata_only)


@router.get("/courses/{course_id}/summary")
def course_canvas_summary(course_id: int, db: Database) -> dict[str, object]:
    return canvas_catalog.course_canvas_summary(course_id, db)


@router.get("/courses/{course_id}/modules")
def list_modules(course_id: int, db: Database, limit: int = 50, offset: int = 0) -> dict[str, object]:
    return canvas_catalog.list_modules(course_id, limit, offset, db)


@router.get("/courses/{course_id}/modules/{module_id}/items")
def list_module_items(
    course_id: int, module_id: int, db: Database, limit: int = 100, offset: int = 0
) -> dict[str, object]:
    return canvas_catalog.list_module_items(course_id, module_id, limit, offset, db)


class AutoPreferences(BaseModel):
    enabled: StrictBool
    policies: dict[int, Literal["term", "always", "off"]] = Field(default_factory=dict)
    records: dict[int, StrictBool] = Field(default_factory=dict)


class ReadChanges(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=30)
    course_id: int | None = None


@router.get("/auto-sync")
def preferences(db: Database):
    return canvas_schedule.preferences(db)


@router.put("/auto-sync")
def set_preferences(body: AutoPreferences, request: Request, db: Database):
    canvas_schedule.configure(db, body.enabled, body.policies, body.records)
    if worker := getattr(request.app.state, "auto_sync", None):
        worker.wake(reconfigured=True)
    return canvas_schedule.preferences(db)


@router.post("/auto-sync/wake", status_code=204)
def wake(request: Request, course_id: int | None = None):
    if worker := getattr(request.app.state, "auto_sync", None):
        worker.wake(course_id)


@router.get("/activity")
def activity(db: Database):
    return canvas_schedule.activity(db)


@router.get("/updates")
def updates(db: Database, course_id: int | None = None, before: int | None = None):
    return canvas_changes.updates(db, course_id, before)


@router.post("/updates/read", status_code=204)
def mark_read(body: ReadChanges, db: Database):
    canvas_changes.acknowledge(db, body.ids, body.course_id)
