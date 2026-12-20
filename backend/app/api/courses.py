"""HTTP routes for courses and local settings."""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.persistence.database import get_db
from app.services import course_directory, courses as course_service
from app.contracts.course_directory import CourseCorrection, DirectoryPage
from app.contracts.schemas import (
    CourseCreate,
    CoursePage,
    CourseRead,
    LocalSettingRead,
    DisplayPreference,
    ProviderCheckRequest,
    ProviderCheckResult,
)


router = APIRouter()


@router.get("/course-directory", response_model=DirectoryPage)
def directory(after: int = Query(0, ge=0), db: Session = Depends(get_db)) -> object:
    return course_directory.directory(after, db)


@router.patch("/courses/{course_id}", response_model=CourseRead)
def correct_course(course_id: int, payload: CourseCorrection, db: Session = Depends(get_db)) -> object:
    return course_service.correct_course(db, course_id, payload.model_dump(exclude_unset=True))


@router.get("/courses", response_model=CoursePage)
def list_courses(
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
) -> CoursePage:
    rows, total = course_service.list_courses(db, limit, offset)
    return CoursePage(items=[CourseRead.model_validate(row) for row in rows], total=total, limit=limit, offset=offset)


@router.post("/courses", response_model=CourseRead, status_code=201)
def create_course(payload: CourseCreate, db: Session = Depends(get_db)) -> object:
    try:
        return course_service.create_course(db, payload.model_dump())
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@router.get("/courses/{course_id}", response_model=CourseRead)
def get_course(course_id: int, db: Session = Depends(get_db)) -> object:
    course = course_service.get_course(db, course_id)
    if course is None:
        raise HTTPException(404, "Course not found")
    return course


@router.get("/settings", response_model=LocalSettingRead)
def read_settings(db: Session = Depends(get_db)) -> object:
    return course_service.load_local_settings(db)


@router.get("/settings/inference")
def inference_status() -> dict[str, object]:
    return course_service.inference_status()


@router.patch("/settings", response_model=LocalSettingRead)
def update_display(payload: DisplayPreference, db: Session = Depends(get_db)) -> object:
    return course_service.update_local_settings(db, payload.model_dump())


@router.put("/settings", response_model=LocalSettingRead)
def update_settings(payload: LocalSettingRead, db: Session = Depends(get_db)) -> object:
    return course_service.update_local_settings(db, payload.model_dump(exclude_unset=True))


@router.post("/settings/providers/test", response_model=ProviderCheckResult)
def check_provider(payload: ProviderCheckRequest) -> ProviderCheckResult:
    found, detail = course_service.check_provider(payload.provider)
    return ProviderCheckResult(provider=payload.provider, executable_found=found, detail=detail)
