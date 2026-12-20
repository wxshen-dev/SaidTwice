"""Course-bound paper endpoints. No read endpoint can start inference."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.contracts.exam_paper import Edit, Generate, Permission
from app.persistence.database import get_db
from app.services.papers import attempts, context, generation

database = Depends(get_db)
router = APIRouter(prefix="/courses/{course}/assessments/{exam}/papers")


@router.get("")
def desk(course: int, exam: int, db: Session = database):
    event = context.target(db, course, exam)
    return {
        **context.defaults(db, event),
        "history": attempts.history(db, exam, None),
        "mistakes": attempts.mistakes(db, exam, None),
    }


@router.get("/history")
def history(course: int, exam: int, after: int = Query(gt=0), db: Session = database):
    context.target(db, course, exam)
    return attempts.history(db, exam, after)


@router.get("/mistakes")
def mistakes(
    course: int,
    exam: int,
    after: int | None = Query(default=None, gt=0),
    resolved: bool = False,
    db: Session = database,
):
    context.target(db, course, exam)
    return attempts.mistakes(db, exam, after, resolved)


@router.post("", status_code=201)
def generate(course: int, exam: int, request: Generate, db: Session = database):
    return attempts.read(generation.generate(db, course, exam, request))


@router.get("/{key}")
def get(course: int, exam: int, key: int, db: Session = database):
    return attempts.read(attempts.get(db, course, exam, key))


@router.put("/{key}")
def edit(course: int, exam: int, key: int, request: Edit, db: Session = database):
    return attempts.read(attempts.edit(db, course, exam, key, request))


@router.post("/{key}/grade")
def grade(
    course: int,
    exam: int,
    key: int,
    permission: Permission | None = None,
    db: Session = database,
):
    return attempts.read(attempts.grade(db, course, exam, key, permission))
