"""A selected course has its own teaching expectations and student annotations."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.persistence.database import Base


class ClassEvidence(Base):
    """Accepted map's index of classroom passages, scoped through Material."""

    __tablename__ = "class_evidence"

    material_id: Mapped[int] = mapped_column(
        ForeignKey("material.id", ondelete="CASCADE"), primary_key=True
    )
    content_sha256: Mapped[str] = mapped_column(String(64))
    rules: Mapped[int]
    revision: Mapped[UUID]
    traces: Mapped[list] = mapped_column(JSONB)


class CourseReport(Base):
    """Each authorization is spent once. A failed attempt never replaces a report."""

    __tablename__ = "professor_report"
    __table_args__ = (Index("ix_report_course_created", "course_id", "created_at"),)
    ticket: Mapped[UUID] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    report: Mapped[dict | None] = mapped_column(JSONB)
    sources: Mapped[dict | None] = mapped_column(JSONB, deferred=True)


class Insight(Base):
    __tablename__ = "professor_insight"
    __table_args__ = (
        UniqueConstraint(
            "course_id",
            "concept_id",
            "facet",
            "scope",
            "task",
            name="uq_insight_context",
        ),
        Index("ix_insight_course_updated", "course_id", "updated_at", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id", ondelete="CASCADE"))
    concept_id: Mapped[int] = mapped_column(
        ForeignKey("knowledge_point.id", ondelete="CASCADE")
    )
    facet: Mapped[str] = mapped_column(String(24))
    scope: Mapped[str] = mapped_column(String(24))
    task: Mapped[int]
    content: Mapped[dict] = mapped_column(JSONB)
    previous: Mapped[dict | None] = mapped_column(JSONB)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    decision: Mapped[str] = mapped_column(String(16), server_default="open")
    note: Mapped[str] = mapped_column(Text, server_default="")
