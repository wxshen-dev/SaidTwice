from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.contracts.student import Analyze, Selection
from app.persistence.database import get_db
from app.services import student

router = APIRouter(prefix="/courses/{course}/student-model")
database = Depends(get_db)


@router.get("")
def read(course: int, db: Session = database):
    return student.overview(db, course)


@router.post("/preview")
def preview(course: int, selection: Selection, db: Session = database):
    return student.prepare(db, course, selection)


@router.post("")
def generate(course: int, request: Analyze, db: Session = database):
    return student.analyze(db, course, request)


@router.get("/{ticket}/sources")
def sources(course: int, ticket: UUID, db: Session = database):
    return student.sources(db, course, ticket)
