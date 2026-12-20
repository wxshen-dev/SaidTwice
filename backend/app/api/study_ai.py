"""Explicit one-shot actions. A read or a lecture ending never starts a provider."""
from uuid import UUID
from fastapi import APIRouter, Depends, File, Query, UploadFile
from sqlalchemy.orm import Session
from app.persistence.database import get_db
from app.contracts.study_ai import ProposedSchedule, AcceptMap, AcceptRecap, Ask, ReviewInputs, Prepare, Selection
from app.contracts.study_ai import InsightReview
from app.contracts.professor import Selection as ReportSelection
from app.services import professor_model, professor_sources
from app.services import class_plan, class_assistant, class_recap, insights, map_generation, study_sources

router = APIRouter()


@router.get("/courses/{course_id}/professor-model")
def overview(course_id: int, db: Session = Depends(get_db)):
    return professor_model.latest(db, course_id)


@router.get("/courses/{course_id}/professor-model/materials")
def report_materials(course_id: int, offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    return professor_sources.catalog(db, course_id, offset)


@router.get("/courses/{course_id}/professor-model/{ticket}/sources")
def report_sources(course_id: int, ticket: UUID, db: Session = Depends(get_db)):
    return professor_model.evidence(db, course_id, ticket)


@router.post("/courses/{course_id}/professor-model")
def analyze_course(course_id: int, payload: ReportSelection, db: Session = Depends(get_db)):
    return professor_model.generate(db, course_id, payload)


@router.get("/courses/{course_id}/insights")
def teaching(course_id: int, concept: int | None = None, facet: str | None = None,
             search: str = Query("", max_length=240), offset: int = Query(0, ge=0),
             db: Session = Depends(get_db)):
    return insights.index(db, course_id, concept=concept, facet=facet, search=search.strip(), offset=offset)


@router.get("/courses/{course_id}/insights/{item_id}")
def insight(course_id: int, item_id: int, db: Session = Depends(get_db)):
    return insights.read(db, course_id, item_id)


@router.put("/courses/{course_id}/insights/{item_id}/review")
def review_insight(course_id: int, item_id: int, payload: InsightReview, db: Session = Depends(get_db)):
    return insights.annotate(db, course_id, item_id, payload)


@router.get("/courses/{course_id}/study-sources")
def sources(course_id: int, offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    return study_sources.sources(course_id, offset, db)


@router.get("/courses/{course_id}/map-labels")
def labels(course_id: int, graph: bool = False, db: Session = Depends(get_db)) -> dict[str, dict[str, str]]:
    return map_generation.labels(course_id, graph, db)


@router.get("/courses/{course_id}/map-review")
def review(course_id: int, db: Session = Depends(get_db)):
    return map_generation.review(course_id, db)


@router.post("/courses/{course_id}/map-review")
def generate(course_id: int, payload: Selection, db: Session = Depends(get_db)):
    return map_generation.generate(course_id, payload, db)


@router.post("/courses/{course_id}/map-review/apply")
def apply(course_id: int, payload: AcceptMap, db: Session = Depends(get_db)):
    return map_generation.apply(course_id, payload, db)


@router.get("/courses/{course_id}/concepts/{concept_id}/references")
def references(course_id: int, concept_id: int, db: Session = Depends(get_db)):
    return map_generation.references(course_id, concept_id, db)


@router.post("/handouts")
def handout(file: UploadFile = File(...)):
    return study_sources.read_handout(file.filename or "", file.file.read(study_sources.MAX_BYTES + 1))


@router.post("/courses/{course_id}/class-brief")
def prepare(course_id: int, payload: Prepare, lecture_id: int | None = Query(None, ge=1),
            db: Session = Depends(get_db)):
    return class_assistant.prepare(course_id, payload, db, lecture_id)


@router.get("/lectures/{lecture_id}/notes")
def notes(lecture_id: int, db: Session = Depends(get_db)):
    return class_assistant.notes(lecture_id, db)


@router.post("/lectures/{lecture_id}/discuss")
def ask(lecture_id: int, payload: Ask, db: Session = Depends(get_db)):
    return class_assistant.ask(lecture_id, payload, db)


@router.post("/lectures/{lecture_id}/recap")
def recap(lecture_id: int, payload: ReviewInputs, db: Session = Depends(get_db)):
    return class_recap.generate(lecture_id, payload, db)


@router.post("/lectures/{lecture_id}/recap/accept")
def accept(lecture_id: int, payload: AcceptRecap, db: Session = Depends(get_db)):
    return class_recap.accept(lecture_id, payload, db)


@router.get("/courses/{course_id}/class-plan/sources")
def timetable_inputs(course_id: int, db: Session = Depends(get_db)) -> list[dict]:
    return class_plan.suggestions(course_id, db)


@router.post("/courses/{course_id}/class-plan/preview")
def timetable_preview(course_id: int, payload: Selection, db: Session = Depends(get_db)) -> ProposedSchedule:
    return class_plan.preview(course_id, payload, db)


@router.put("/courses/{course_id}/class-plan")
def save_timetable(course_id: int, payload: ProposedSchedule, db: Session = Depends(get_db)) -> dict[str, int]:
    return class_plan.accept(course_id, payload, db)
