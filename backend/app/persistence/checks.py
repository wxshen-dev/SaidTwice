"""Bounded Knowledge input and independent practice history."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, String, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.persistence.database import Base
from app.persistence.models import KnowledgePoint as Point
from app.persistence.models import KnowledgeRelation as Relation


class LessonCheck(Base):
    __tablename__ = "lesson_check"
    course_id: Mapped[int] = mapped_column(
        ForeignKey("course.id", ondelete="CASCADE"), primary_key=True
    )
    version: Mapped[str] = mapped_column(String(20), primary_key=True)
    step: Mapped[int]
    state: Mapped[dict] = mapped_column(JSONB)


class Variant(Base):
    __tablename__ = "check_variant"
    course_id: Mapped[int] = mapped_column(
        ForeignKey("course.id", ondelete="CASCADE"), primary_key=True
    )
    concept_id: Mapped[int] = mapped_column(
        ForeignKey("knowledge_point.id", ondelete="CASCADE"), primary_key=True
    )
    signature: Mapped[str] = mapped_column(String(20), primary_key=True)
    question: Mapped[dict] = mapped_column(JSONB)


class Batch(Base):
    __tablename__ = "check_batch"
    course_id: Mapped[int] = mapped_column(
        ForeignKey("course.id", ondelete="CASCADE"), primary_key=True
    )
    ticket: Mapped[UUID] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    count: Mapped[int | None]


def concepts(course):
    return (
        select(
            Point.id,
            Point.reference_key,
            Point.title,
            Point.summary,
            Point.study_guide["depth"].astext.label("depth"),
            Point.study_translations,
            Point.example_text,
            Point.traps_text,
            Point.explanation_parts,
            Point.group_id,
        )
        .where(
            Point.course_id == course,
            Point.assessment_scope != "out",
            Point.provenance != "reference_fixture",
        )
        .order_by(Point.id)
        .limit(4001)
    )


def relations(course):
    return (
        select(Relation.source_id, Relation.target_id, Relation.relation_type)
        .where(Relation.course_id == course)
        .order_by(Relation.id)
        .limit(16001)
    )
