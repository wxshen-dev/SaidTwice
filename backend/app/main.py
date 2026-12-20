from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.candidates import router as candidate_router
from app.api.canvas import router as canvas_router
from app.api.categories import router as category_router
from app.api.checks import router as checks_router
from app.api.courses import router as course_router
from app.api.errors import canvas_error_response, use_case_error_response
from app.api.exam import router as exam_router
from app.api.exam_paper import router as exam_paper_router
from app.api.student import router as student_router
from app.api.graph import router as graph_router
from app.api.learning import router as learning_router
from app.api.lens import router as lens_router
from app.api.live import router as live_router
from app.api.live_audio import router as live_audio_router
from app.api.mock_exam import router as mock_exam_router
from app.api.office_hours import router as office_hours_router
from app.api.practice import router as practice_router
from app.api.references import router as reference_router
from app.api.study import router as study_router
from app.api.study_ai import router as study_ai_router
from app.core.errors import UseCaseError
from app.integrations.canvas_client import CanvasError
from app.persistence.database import get_db
from app.services.canvas_auto import lifespan

app = FastAPI(
    lifespan=lifespan,
    title="SaidTwice",
    description="AI study assistant for organizing course materials, tracking weekly work and reviewing course evidence.",
    version="0.1.0",
)
app.add_exception_handler(UseCaseError, use_case_error_response)
app.add_exception_handler(CanvasError, canvas_error_response)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST", "PUT", "PATCH"],
    allow_headers=["Content-Type"],
)
app.include_router(course_router)
app.include_router(category_router)
app.include_router(learning_router)
app.include_router(reference_router)
app.include_router(exam_router)
app.include_router(exam_paper_router)
app.include_router(student_router)
app.include_router(practice_router)
app.include_router(checks_router)
app.include_router(study_router)
app.include_router(mock_exam_router)
app.include_router(canvas_router)
app.include_router(graph_router)
app.include_router(study_ai_router)
app.include_router(lens_router)
app.include_router(office_hours_router)
app.include_router(candidate_router)
app.include_router(live_router)
app.include_router(live_audio_router)


@app.get("/health")
def health(db: Session = Depends(get_db)) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok"}
