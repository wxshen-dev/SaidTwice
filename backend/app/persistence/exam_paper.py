"""Private immutable exam content, mutable attempt state and subpart corrections."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.persistence.database import Base


class Call(Base):
    __tablename__ = "paper_call"
    __table_args__ = (
        Index(
            "uq_paper_busy",
            "assessment_id",
            unique=True,
            postgresql_where=text("finished IS NULL"),
        ),
        CheckConstraint("purpose in ('generate','grade','retest')"),
    )
    ticket: Mapped[UUID] = mapped_column(primary_key=True)
    assessment_id: Mapped[int] = mapped_column(
        ForeignKey("assessment_event.id", ondelete="CASCADE")
    )
    purpose: Mapped[str] = mapped_column(String(12))
    started: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    finished: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    usage: Mapped[dict | None] = mapped_column(JSONB)


class Run(Base):
    __tablename__ = "exam_paper"
    __table_args__ = (
        Index("ix_paper_history", "assessment_id", "id"),
        CheckConstraint("state in ('ready','running','paused','submitted','graded')"),
        CheckConstraint("remaining_ms >= 0 AND total > 0 AND version >= 0"),
        CheckConstraint("(state = 'running') = (deadline IS NOT NULL)"),
        CheckConstraint("(state = 'graded') = (score IS NOT NULL)"),
        CheckConstraint("score >= 0 AND score <= total"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    assessment_id: Mapped[int] = mapped_column(
        ForeignKey("assessment_event.id", ondelete="CASCADE")
    )
    ticket: Mapped[UUID] = mapped_column(unique=True)
    created: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    state: Mapped[str] = mapped_column(String(12), default="ready")
    version: Mapped[int] = mapped_column(default=0)
    example: Mapped[bool] = mapped_column(default=False)
    gap_id: Mapped[int | None] = mapped_column(
        ForeignKey(
            "exam_gap.id", name="fk_paper_gap", use_alter=True, ondelete="SET NULL"
        )
    )
    minutes: Mapped[int]
    remaining_ms: Mapped[int]
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    total: Mapped[int]
    score: Mapped[int | None]
    count: Mapped[int]
    draft: Mapped[dict] = mapped_column(JSONB, default=dict)
    body: Mapped[dict] = mapped_column(JSONB, deferred=True)
    evidence: Mapped[dict] = mapped_column(JSONB, deferred=True)
    report: Mapped[dict | None] = mapped_column(JSONB, deferred=True)


class Gap(Base):
    __tablename__ = "exam_gap"
    __table_args__ = (
        UniqueConstraint("run_id", "part"),
        Index(
            "ix_gap_open",
            "assessment_id",
            "id",
            postgresql_where=text("resolved_by IS NULL"),
        ),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    assessment_id: Mapped[int] = mapped_column(
        ForeignKey("assessment_event.id", ondelete="CASCADE")
    )
    run_id: Mapped[int] = mapped_column(ForeignKey("exam_paper.id", ondelete="CASCADE"))
    part: Mapped[str] = mapped_column(String(12))
    title: Mapped[dict] = mapped_column(JSONB)
    score: Mapped[int]
    total: Mapped[int]
    resolved_by: Mapped[int | None] = mapped_column(
        ForeignKey("exam_paper.id", ondelete="SET NULL")
    )
