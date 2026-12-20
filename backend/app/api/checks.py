"""Course-scoped short checks."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.contracts.checks import Action, Refill
from app.persistence.database import get_db
from app.services.checks import desk, refill

database = Depends(get_db)
router = APIRouter(prefix="/courses/{course_id}/checks")


@router.get("")
def overview(course_id: int, db: Session = database):
    return desk.overview(db, course_id)


@router.get("/levels")
def levels(course_id: int, db: Session = database):
    return desk.levels(db, course_id)


@router.post("/refill")
def supplement(course_id: int, payload: Refill, db: Session = database):
    return refill.refill(db, course_id, payload)


@router.post("/{version}")
def move(course_id: int, version: str, payload: Action, db: Session = database):
    return desk.move(db, course_id, version, payload)
