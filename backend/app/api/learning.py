"""HTTP contracts for learning and materials."""

from typing import Literal

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.persistence.database import get_db
from app.contracts.agenda import AgendaPage
from app.services.agenda import agenda
from app.contracts.schemas import (
    AttemptCreate, AttemptPage, AttemptRead, KnowledgeCreate, KnowledgePage,
    KnowledgeRead, KnowledgeUpdate, MaterialDetail, MaterialPage, MaterialRead,
    MaterialTextCreate, PassagePage, PassageRead, TodayRead,
)
from app.contracts.library import LibraryPage, LibraryQuery
from app.services import learning_materials, learning_concepts, learning_practice, library
from app.services.materials import MAX_BYTES


router = APIRouter()


@router.get("/courses/{course_id}/library")
def browse_library(course_id: int, query: LibraryQuery = Query(), db: Session = Depends(get_db)) -> LibraryPage:
    return library.browse_library(db, course_id, query)


@router.post("/courses/{course_id}/materials/text", response_model=MaterialRead, status_code=201)
def create_text_material(course_id: int, payload: MaterialTextCreate, db: Session = Depends(get_db)) -> MaterialRead:
    return learning_materials.create_text_material(course_id, payload, db)


@router.post("/courses/{course_id}/materials", response_model=MaterialRead, status_code=201)
def upload_material(course_id: int, file: UploadFile = File(...), db: Session = Depends(get_db)) -> MaterialRead:
    return learning_materials.upload_material(course_id, file.filename or "upload", file.file.read(MAX_BYTES + 1), db)


@router.get("/courses/{course_id}/materials", response_model=MaterialPage)
def list_materials(
    course_id: int,
    search: str | None = Query(None, max_length=200),
    status: Literal["ready", "needs_ocr", "failed", "saved"] | None = None,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
) -> MaterialPage:
    return learning_materials.list_materials(course_id, search, status, limit, offset, db)


@router.get("/courses/{course_id}/materials/{material_id}", response_model=MaterialDetail)
def get_material(course_id: int, material_id: int, db: Session = Depends(get_db)) -> MaterialDetail:
    return learning_materials.get_material(course_id, material_id, db)


@router.get("/courses/{course_id}/materials/{material_id}/original")
def get_original(course_id: int, material_id: int, db: Session = Depends(get_db)) -> FileResponse:
    source, media_type, disposition, filename = learning_materials.get_original(course_id, material_id, db)
    return FileResponse(source, media_type=media_type, filename=filename, content_disposition_type=disposition,
                        headers={"X-Content-Type-Options": "nosniff"})


@router.get("/courses/{course_id}/materials/{material_id}/passages", response_model=PassagePage)
def list_passages(
    course_id: int,
    material_id: int,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    anchor_id: int | None = Query(None, ge=1),
    db: Session = Depends(get_db),
) -> PassagePage:
    return learning_materials.list_passages(course_id, material_id, limit, offset, db, anchor_id)


@router.get("/courses/{course_id}/passages/{passage_id}", response_model=PassageRead)
def get_passage(course_id: int, passage_id: int, db: Session = Depends(get_db)) -> object:
    return learning_materials.get_passage(course_id, passage_id, db)


@router.post("/courses/{course_id}/concepts", response_model=KnowledgeRead, status_code=201)
def create_concept(course_id: int, payload: KnowledgeCreate, db: Session = Depends(get_db)) -> KnowledgeRead:
    return learning_concepts.create_concept(course_id, payload, db)


@router.patch("/courses/{course_id}/concepts/{concept_id}", response_model=KnowledgeRead)
def update_concept(course_id: int, concept_id: int, payload: KnowledgeUpdate, db: Session = Depends(get_db)) -> KnowledgeRead:
    return learning_concepts.update_concept(course_id, concept_id, payload, db)


@router.get("/courses/{course_id}/concepts", response_model=KnowledgePage)
def list_concepts(
    course_id: int,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
) -> KnowledgePage:
    return learning_concepts.list_concepts(course_id, limit, offset, db)


@router.get("/courses/{course_id}/concepts/{concept_id}", response_model=KnowledgeRead)
def get_concept(course_id: int, concept_id: int, db: Session = Depends(get_db)) -> KnowledgeRead:
    return learning_concepts.get_concept(course_id, concept_id, db)


@router.post("/courses/{course_id}/attempts", response_model=AttemptRead, status_code=201)
def create_attempt(course_id: int, payload: AttemptCreate, db: Session = Depends(get_db)) -> object:
    return learning_practice.create_attempt(course_id, payload, db)


@router.get("/courses/{course_id}/attempts", response_model=AttemptPage)
def list_attempts(
    course_id: int,
    concept_id: int,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
) -> AttemptPage:
    return learning_practice.list_attempts(course_id, concept_id, limit, offset, db)


@router.get("/agenda")
def read_agenda(after: int = Query(0, ge=0), db: Session = Depends(get_db)) -> AgendaPage:
    return agenda(after, db)


@router.get("/today", response_model=TodayRead)
def today(course_id: int | None = Query(None, ge=1), limit: int = Query(50, ge=1, le=100), db: Session = Depends(get_db)) -> TodayRead:
    return learning_practice.today(course_id, limit, db)
