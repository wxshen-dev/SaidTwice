from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.persistence.database import Base


class Course(Base):
    __tablename__ = "course"
    __table_args__ = (
        CheckConstraint("char_length(trim(name)) > 0", name="course_name_nonempty"),
        Index("ix_course_created_id", "created_at", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    class_plan: Mapped[list[dict] | None] = mapped_column(JSONB, deferred=True)
    map_labels: Mapped[dict | None] = mapped_column(JSONB, deferred=True)
    map_review: Mapped[dict | None] = mapped_column(JSONB, deferred=True)
    code: Mapped[str | None] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(200))
    instructor: Mapped[str | None] = mapped_column(String(160))
    term: Mapped[str | None] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class LocalSetting(Base):
    __tablename__ = "local_setting"
    canvas_consent: Mapped[str | None] = mapped_column(String(64))
    __table_args__ = (CheckConstraint("id = 1", name="local_setting_single_row"),
                      CheckConstraint("display_language IN ('en','bilingual','zh')", name="display_language_valid"))

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    tutor_language: Mapped[str] = mapped_column(String(20), default="zh", server_default="zh")
    display_language: Mapped[str] = mapped_column(String(12), default="en", server_default="en")
    practice_language: Mapped[str] = mapped_column(String(20), default="en", server_default="en")
    daily_budget_minutes: Mapped[int] = mapped_column(Integer, default=120, server_default="120")
    classroom_mode: Mapped[str] = mapped_column(String(24), default="off", server_default="off")


class Material(Base):
    __tablename__ = "material"
    __table_args__ = (
        CheckConstraint("status IN ('ready', 'needs_ocr', 'failed', 'saved')", name="material_status_valid"),
        CheckConstraint("source_kind IN ('manual_text', 'uploaded_text', 'pdf', 'canvas_html', 'lecture_transcript', 'attachment')", name="material_source_kind_valid"),
        Index("ix_material_course_created", "course_id", "created_at", "id"),
        Index("ix_material_course_status", "course_id", "status"),
        Index("uq_material_storage_path", "storage_path", unique=True),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    original_name: Mapped[str | None] = mapped_column(String(255))
    source_kind: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    is_current: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    storage_path: Mapped[str] = mapped_column(String(400), nullable=False)
    content_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    byte_size: Mapped[int] = mapped_column(Integer, nullable=False)
    processing_error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ProcessingRun(Base):
    __tablename__ = "processing_run"
    __table_args__ = (Index("ix_processing_material_created", "material_id", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    material_id: Mapped[int] = mapped_column(ForeignKey("material.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ReferencePack(Base):
    """One bounded, replaceable retrieval result for this exact assignment material."""
    __tablename__ = "reference_pack"

    material_id: Mapped[int] = mapped_column(ForeignKey("material.id", ondelete="CASCADE"), primary_key=True)
    result: Mapped[dict] = mapped_column(JSONB, nullable=False)


class SourcePassage(Base):
    __tablename__ = "source_passage"
    __table_args__ = (
        UniqueConstraint("material_id", "locator_kind", "locator_index", name="uq_passage_material_locator"),
        CheckConstraint("locator_index > 0", name="passage_locator_positive"),
        Index("ix_passage_material_id", "material_id", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    material_id: Mapped[int] = mapped_column(ForeignKey("material.id"), nullable=False)
    locator_kind: Mapped[str] = mapped_column(String(24), nullable=False)
    locator_index: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)


class KnowledgePoint(Base):
    __tablename__ = "knowledge_point"
    __table_args__ = (
        CheckConstraint("char_length(trim(title)) > 0", name="knowledge_title_nonempty"),
        CheckConstraint("evidence_level IN ('E0','E1','E2','E3')", name="knowledge_evidence_level_valid"),
        CheckConstraint("assessment_scope IN ('unknown','in','out')", name="knowledge_scope_valid"),
        CheckConstraint("provenance IN ('student','reference_fixture','accepted_candidate')", name="knowledge_provenance_valid"),
        Index("ix_knowledge_course_created", "course_id", "created_at", "id"),
        Index("ix_knowledge_source_passage", "source_passage_id"),
        UniqueConstraint("course_id", "reference_key", name="uq_knowledge_course_reference_key"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    source_passage_id: Mapped[int] = mapped_column(ForeignKey("source_passage.id"), nullable=False)
    group_id: Mapped[int | None] = mapped_column(ForeignKey("concept_group.id"))
    map_order: Mapped[int | None] = mapped_column(Integer)
    reference_key: Mapped[str | None] = mapped_column(String(80))
    evidence_level: Mapped[str] = mapped_column(String(3), default="E0", server_default="E0", nullable=False)
    assessment_scope: Mapped[str] = mapped_column(String(12), default="unknown", server_default="unknown", nullable=False)
    provenance: Mapped[str] = mapped_column(String(24), default="student", server_default="student", nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    what_text: Mapped[str | None] = mapped_column(Text)
    why_text: Mapped[str | None] = mapped_column(Text)
    example_text: Mapped[str | None] = mapped_column(Text)
    english_text: Mapped[str | None] = mapped_column(Text)
    traps_text: Mapped[str | None] = mapped_column(Text)
    why_matters: Mapped[str | None] = mapped_column(Text)
    study_translations: Mapped[dict | None] = mapped_column(JSONB, deferred=True)
    study_guide: Mapped[dict | None] = mapped_column(JSONB, deferred=True)
    explanation_parts: Mapped[list[dict] | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ConceptReference(Base):
    __tablename__ = "concept_reference"
    concept_id: Mapped[int] = mapped_column(ForeignKey("knowledge_point.id", ondelete="CASCADE"), primary_key=True)
    passage_id: Mapped[int] = mapped_column(ForeignKey("source_passage.id"), primary_key=True)


class ConceptGroup(Base):
    __tablename__ = "concept_group"
    __table_args__ = (UniqueConstraint("course_id", "position", name="uq_group_course_position"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    subtitle: Mapped[str | None] = mapped_column(String(240))


class KnowledgeRelation(Base):
    __tablename__ = "knowledge_relation"
    __table_args__ = (
        UniqueConstraint("course_id", "source_id", "target_id", "relation_type", name="uq_relation_course_pair_type"),
        CheckConstraint("source_id <> target_id", name="relation_distinct_nodes"),
        Index("ix_relation_course_source", "course_id", "source_id"),
        Index("ix_relation_course_target", "course_id", "target_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    source_id: Mapped[int] = mapped_column(ForeignKey("knowledge_point.id"), nullable=False)
    target_id: Mapped[int] = mapped_column(ForeignKey("knowledge_point.id"), nullable=False)
    relation_type: Mapped[str] = mapped_column(String(32), nullable=False)
    label: Mapped[str] = mapped_column(String(160), default="", server_default="", nullable=False)
    provenance: Mapped[str] = mapped_column(String(24), default="student", server_default="student", nullable=False)


class ReasoningRoute(Base):
    __tablename__ = "reasoning_route"
    __table_args__ = (Index("ix_route_course_position", "course_id", "position", "id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    question: Mapped[str | None] = mapped_column(Text)
    provenance: Mapped[str] = mapped_column(String(24), default="student", server_default="student", nullable=False)


class RouteStep(Base):
    __tablename__ = "route_step"
    __table_args__ = (UniqueConstraint("route_id", "position", name="uq_route_step_position"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    route_id: Mapped[int] = mapped_column(ForeignKey("reasoning_route.id"), nullable=False)
    concept_id: Mapped[int] = mapped_column(ForeignKey("knowledge_point.id"), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    guidance: Mapped[str] = mapped_column(Text, default="", server_default="", nullable=False)


class EvidenceRecord(Base):
    __tablename__ = "evidence_record"
    __table_args__ = (
        CheckConstraint("claim_kind IN ('rubric','instructor_statement','source_excerpt','reference_analysis','student_note')", name="evidence_kind_valid"),
        CheckConstraint("verification IN ('unverified','verified','conflicted')", name="evidence_verification_valid"),
        CheckConstraint("char_length(trim(claim_text)) > 0", name="evidence_claim_nonempty"),
        Index("ix_evidence_course_created", "course_id", "created_at", "id"),
        Index("ix_evidence_passage", "passage_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    passage_id: Mapped[int] = mapped_column(ForeignKey("source_passage.id"), nullable=False)
    claim_text: Mapped[str] = mapped_column(Text, nullable=False)
    claim_kind: Mapped[str] = mapped_column(String(32), nullable=False)
    speaker: Mapped[str | None] = mapped_column(String(160))
    verification: Mapped[str] = mapped_column(String(24), default="unverified", server_default="unverified", nullable=False)
    source_note: Mapped[str | None] = mapped_column(String(400))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ProfessorSignal(Base):
    __tablename__ = "professor_signal"
    __table_args__ = (
        CheckConstraint("signal_type IN ('exam_related','lecture_emphasis','reading_based','reasoning_pattern','answer_expectation')", name="signal_type_valid"),
        CheckConstraint("evidence_level IN ('E0','E1','E2','E3')", name="signal_level_valid"),
        CheckConstraint("char_length(trim(title)) > 0", name="signal_title_nonempty"),
        Index("ix_signal_course_level", "course_id", "evidence_level", "id"),
        Index("ix_signal_evidence", "evidence_id"),
        Index("ix_signal_concept", "concept_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    concept_id: Mapped[int] = mapped_column(ForeignKey("knowledge_point.id"), nullable=False)
    evidence_id: Mapped[int] = mapped_column(ForeignKey("evidence_record.id"), nullable=False)
    signal_type: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_level: Mapped[str] = mapped_column(String(3), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CandidateChange(Base):
    __tablename__ = "candidate_change"
    __table_args__ = (
        CheckConstraint("kind IN ('concept','relation','signal')", name="candidate_kind_valid"),
        CheckConstraint("status IN ('pending','accepted','rejected')", name="candidate_status_valid"),
        Index("ix_candidate_course_status_created", "course_id", "status", "created_at", "id"),
        Index("ix_candidate_passage", "passage_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    passage_id: Mapped[int] = mapped_column(ForeignKey("source_passage.id"), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", server_default="pending", nullable=False)
    proposal: Mapped[dict] = mapped_column(JSONB, nullable=False)
    accepted_id: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RelationEvidence(Base):
    __tablename__ = "relation_evidence"
    __table_args__ = (
        Index("ix_relation_evidence_course_relation", "course_id", "relation_id"),
        Index("ix_relation_evidence_evidence", "evidence_id"),
    )

    relation_id: Mapped[int] = mapped_column(ForeignKey("knowledge_relation.id"), primary_key=True)
    evidence_id: Mapped[int] = mapped_column(ForeignKey("evidence_record.id"), primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PracticeAttempt(Base):
    __tablename__ = "practice_attempt"
    __table_args__ = (
        CheckConstraint("self_rating IN ('unsure', 'partial', 'confident')", name="attempt_self_rating_valid"),
        CheckConstraint("char_length(trim(answer_text)) > 0", name="attempt_answer_nonempty"),
        Index("ix_attempt_course_concept_created", "course_id", "concept_id", "created_at", "id"),
        Index("ix_practice_attempt_question_created", "question_id", "created_at", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    concept_id: Mapped[int] = mapped_column(ForeignKey("knowledge_point.id"), nullable=False)
    answer_text: Mapped[str] = mapped_column(Text, nullable=False)
    self_rating: Mapped[str] = mapped_column(String(16), nullable=False)
    question_id: Mapped[int | None] = mapped_column(ForeignKey("practice_question.id"))
    rubric_snapshot: Mapped[list[dict] | None] = mapped_column(JSONB)
    checked_steps: Mapped[list[int] | None] = mapped_column(JSONB)
    mistake_note: Mapped[str | None] = mapped_column(Text)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PracticeQuestion(Base):
    __tablename__ = "practice_question"
    __table_args__ = (
        UniqueConstraint("course_id", "route_id", name="uq_question_course_route"),
        CheckConstraint("question_type IN ('recall','comparison','case','route')", name="practice_question_type_valid"),
        Index("ix_practice_question_course_created", "course_id", "created_at", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    route_id: Mapped[int | None] = mapped_column(ForeignKey("reasoning_route.id"))
    question_type: Mapped[str] = mapped_column(String(16), nullable=False, server_default="route")
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    rubric: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    provenance: Mapped[str] = mapped_column(String(24), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class StudyTask(Base):
    __tablename__ = "study_task"
    __table_args__ = (
        UniqueConstraint("concept_id", name="uq_task_concept"),
        CheckConstraint("status IN ('pending', 'completed')", name="task_status_valid"),
        Index("ix_task_course_status_created", "course_id", "status", "created_at", "id"),
        Index("ix_task_status_completed", "status", "completed_at", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    concept_id: Mapped[int] = mapped_column(ForeignKey("knowledge_point.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CanvasLink(Base):
    __tablename__ = "canvas_link"
    __table_args__ = (CheckConstraint("sync_policy IN ('term','always','off')", name="ck_sync_policy"),)
    sync_policy: Mapped[str] = mapped_column(String(8), server_default="term")
    record_consent: Mapped[str | None] = mapped_column(String(64))
    record_status: Mapped[dict | None] = mapped_column(JSONB)
    starts: Mapped[date | None]
    ends: Mapped[date | None]
    light_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    daily_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    full_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    refreshed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    failures: Mapped[int] = mapped_column(server_default="0")
    retry_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), primary_key=True)
    external_course_id: Mapped[int] = mapped_column(BigInteger, unique=True, nullable=False)
    linked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CanvasRecord(Base):
    """One immutable observation of an assignment, including all visible attempts."""
    __tablename__ = "canvas_record"

    course_id: Mapped[int] = mapped_column(ForeignKey("canvas_link.course_id", ondelete="CASCADE"), primary_key=True)
    student_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    assignment_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    revision: Mapped[int] = mapped_column(primary_key=True)
    digest: Mapped[str] = mapped_column(String(64))
    payload: Mapped[dict] = mapped_column(JSONB, deferred=True)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CourseModule(Base):
    __tablename__ = "course_module"
    __table_args__ = (
        UniqueConstraint("course_id", "external_id", name="uq_module_course_external"),
        Index("ix_module_course_position", "course_id", "position", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    external_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)


class CanvasResource(Base):
    __tablename__ = "canvas_resource"
    __table_args__ = (
        UniqueConstraint("course_id", "resource_type", "external_id", name="uq_canvas_resource_identity"),
        Index("ix_canvas_resource_course_status", "course_id", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    file_version: Mapped[str | None] = mapped_column(Text)
    file_ids: Mapped[list[int] | None] = mapped_column(ARRAY(BigInteger))
    resource_type: Mapped[str] = mapped_column(String(32), nullable=False)
    external_id: Mapped[str] = mapped_column(String(240), nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    html_url: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    material_id: Mapped[int | None] = mapped_column(ForeignKey("material.id"))
    content_hash: Mapped[str | None] = mapped_column(String(64))
    error: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class CanvasChange(Base):
    __tablename__ = "canvas_change"
    __table_args__ = (
        Index("ix_change_course", "course_id", "id"),
        Index("ix_change_unseen", "id", postgresql_where=text("NOT seen")),
    )
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("canvas_link.course_id", ondelete="CASCADE"))
    resource_id: Mapped[int] = mapped_column(ForeignKey("canvas_resource.id", ondelete="CASCADE"))
    prior_id: Mapped[int | None] = mapped_column(ForeignKey("material.id", ondelete="SET NULL"))
    changes: Mapped[list[str]] = mapped_column(ARRAY(String(18)))
    title: Mapped[str] = mapped_column(String(240))
    old_due: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    new_due: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    seen: Mapped[bool] = mapped_column(server_default="false")
    reviewed: Mapped[bool] = mapped_column(server_default="false")


class ModuleItem(Base):
    __tablename__ = "module_item"
    __table_args__ = (
        UniqueConstraint("module_id", "external_id", name="uq_module_item_identity"),
        Index("ix_module_item_module_position", "module_id", "position", "id"),
        Index("ix_module_item_canvas_resource", "canvas_resource_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    module_id: Mapped[int] = mapped_column(ForeignKey("course_module.id"), nullable=False)
    external_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    canvas_resource_id: Mapped[int | None] = mapped_column(ForeignKey("canvas_resource.id"))
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    item_type: Mapped[str] = mapped_column(String(32), nullable=False)
    html_url: Mapped[str | None] = mapped_column(Text)
    locked: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)


class SyncRun(Base):
    __tablename__ = "sync_run"
    __table_args__ = (Index("ix_sync_run_course_created", "course_id", "created_at", "id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    resource_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    ready_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    attention_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AssessmentEvent(Base):
    __tablename__ = "assessment_event"
    __table_args__ = (
        UniqueConstraint("course_id", "origin", "external_id", name="uq_assessment_course_origin_external"),
        CheckConstraint("kind IN ('exam','assignment')", name="assessment_kind_valid"),
        CheckConstraint("origin IN ('manual','canvas_assignment','canvas_quiz')", name="assessment_origin_valid"),
        CheckConstraint("ai_policy IN ('unknown','allowed','limited','prohibited')", name="assessment_ai_policy_valid"),
        Index("ix_assessment_course_due", "course_id", "due_at", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    external_id: Mapped[int | None] = mapped_column(BigInteger)
    origin: Mapped[str] = mapped_column(String(24), nullable=False, server_default="manual")
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    html_url: Mapped[str | None] = mapped_column(Text)
    points_possible: Mapped[float | None] = mapped_column()
    kind: Mapped[str] = mapped_column(String(20), nullable=False, server_default="assignment")
    format_note: Mapped[str | None] = mapped_column(Text)
    allowed_aids: Mapped[str | None] = mapped_column(Text)
    scope_note: Mapped[str | None] = mapped_column(Text)
    rules_source: Mapped[str | None] = mapped_column(Text)
    prompt_text: Mapped[str | None] = mapped_column(Text)
    rubric_text: Mapped[str | None] = mapped_column(Text)
    activity_kind: Mapped[str | None] = mapped_column(String(24))
    submission_rule: Mapped[str | None] = mapped_column(String(24))
    grading_type: Mapped[str | None] = mapped_column(String(32))
    grade_recorded: Mapped[bool | None] = mapped_column(Boolean)
    grading_note: Mapped[str | None] = mapped_column(String(24))
    instruction_excerpt: Mapped[str | None] = mapped_column(String(240))
    related_canvas_id: Mapped[int | None] = mapped_column(BigInteger)
    submission_types: Mapped[list[str] | None] = mapped_column(ARRAY(Text))
    submission_state: Mapped[str | None] = mapped_column(String(24))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    submission_late: Mapped[bool | None] = mapped_column(Boolean)
    submission_locked: Mapped[bool | None] = mapped_column(Boolean)
    canvas_rubric: Mapped[list[dict] | None] = mapped_column(JSONB)
    ai_policy: Mapped[str] = mapped_column(String(16), nullable=False, server_default="unknown")
    ai_policy_note: Mapped[str | None] = mapped_column(Text)


class AssignmentRequirement(Base):
    __tablename__ = "assignment_requirement"
    __table_args__ = (UniqueConstraint("assignment_id", "position", name="uq_assignment_requirement_position"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("assessment_event.id"), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)


class AssignmentSource(Base):
    __tablename__ = "assignment_source"
    __table_args__ = (Index("ix_assignment_source_passage", "passage_id"),)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("assessment_event.id"), primary_key=True)
    passage_id: Mapped[int] = mapped_column(ForeignKey("source_passage.id"), primary_key=True)


class AssignmentDraftVersion(Base):
    __tablename__ = "assignment_draft_version"
    __table_args__ = (
        UniqueConstraint("assignment_id", "version", name="uq_assignment_draft_version"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("assessment_event.id"), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    origin: Mapped[str] = mapped_column(String(16), nullable=False, server_default="student")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class MockExamRun(Base):
    __tablename__ = "mock_exam_run"
    __table_args__ = (
        CheckConstraint("status IN ('in_progress','submitted')", name="mock_exam_status_valid"),
        Index("ix_mock_exam_assessment_created", "assessment_id", "created_at", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    assessment_id: Mapped[int] = mapped_column(ForeignKey("assessment_event.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="in_progress")
    rules_note: Mapped[str] = mapped_column(Text, nullable=False)
    questions: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    answers: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default="{}")
    question_count: Mapped[int] = mapped_column(Integer, nullable=False)
    answered_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ExamTopic(Base):
    __tablename__ = "exam_topic"
    __table_args__ = (
        UniqueConstraint("assessment_id", "concept_id", name="uq_exam_topic_assessment_concept"),
        CheckConstraint("scope IN ('unknown','in','out')", name="exam_topic_scope_valid"),
        CheckConstraint("importance IN ('unknown','low','medium','high')", name="exam_topic_importance_valid"),
        Index("ix_exam_topic_assessment_scope", "assessment_id", "scope", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    assessment_id: Mapped[int] = mapped_column(ForeignKey("assessment_event.id"), nullable=False)
    concept_id: Mapped[int] = mapped_column(ForeignKey("knowledge_point.id"), nullable=False)
    scope: Mapped[str] = mapped_column(String(12), nullable=False, server_default="unknown")
    importance: Mapped[str] = mapped_column(String(12), nullable=False, server_default="unknown")
    rationale: Mapped[str | None] = mapped_column(Text)
    source_passage_id: Mapped[int | None] = mapped_column(ForeignKey("source_passage.id"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class ExamTopicRevision(Base):
    __tablename__ = "exam_topic_revision"
    __table_args__ = (Index("ix_exam_topic_revision_topic_created", "topic_id", "created_at", "id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    topic_id: Mapped[int] = mapped_column(ForeignKey("exam_topic.id"), nullable=False)
    old_scope: Mapped[str] = mapped_column(String(12), nullable=False)
    new_scope: Mapped[str] = mapped_column(String(12), nullable=False)
    old_importance: Mapped[str] = mapped_column(String(12), nullable=False)
    new_importance: Mapped[str] = mapped_column(String(12), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    source_passage_id: Mapped[int | None] = mapped_column(ForeignKey("source_passage.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class StudyPlan(Base):
    __tablename__ = "study_plan"
    __table_args__ = (
        CheckConstraint("budget_minutes BETWEEN 15 AND 1440", name="study_plan_budget_valid"),
        Index("uq_study_plan_active_assessment", "assessment_id", unique=True, postgresql_where=text("active")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    assessment_id: Mapped[int] = mapped_column(ForeignKey("assessment_event.id"), nullable=False)
    budget_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class StudyPlanItem(Base):
    __tablename__ = "study_plan_item"
    __table_args__ = (
        CheckConstraint("task_kind IN ('confirm_scope','diagnostic','review')", name="study_plan_item_kind_valid"),
        CheckConstraint("status IN ('pending','completed','skipped')", name="study_plan_item_status_valid"),
        CheckConstraint("estimated_minutes BETWEEN 1 AND 1440", name="study_plan_item_minutes_valid"),
        UniqueConstraint("plan_id", "position", name="uq_study_plan_item_position"),
        Index("ix_study_plan_item_plan_status", "plan_id", "status", "position"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("study_plan.id"), nullable=False)
    concept_id: Mapped[int] = mapped_column(ForeignKey("knowledge_point.id"), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    task_kind: Mapped[str] = mapped_column(String(20), nullable=False)
    estimated_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(12), nullable=False, server_default="pending")
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LectureSession(Base):
    __tablename__ = "lecture_session"
    __table_args__ = (
        CheckConstraint("status IN ('running','paused','ended')", name="lecture_status_valid"),
        CheckConstraint("mode IN ('captions_only','discussion_support')", name="lecture_mode_valid"),
        CheckConstraint("origin IN ('microphone','fixture','manual')", name="lecture_origin_valid"),
        Index("ix_lecture_course_started", "course_id", "started_at", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("course.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(12), nullable=False)
    mode: Mapped[str] = mapped_column(String(24), nullable=False)
    provider: Mapped[str | None] = mapped_column(String(20))
    origin: Mapped[str] = mapped_column(String(20), nullable=False)
    permission_confirmed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    paused_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    paused_total_ms: Mapped[int] = mapped_column(Integer, server_default="0", default=0, nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    brief: Mapped[dict | None] = mapped_column(JSONB, deferred=True)
    recap: Mapped[dict | None] = mapped_column(JSONB, deferred=True)
    speaker_profiles: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]", nullable=False, deferred=True)


class TranscriptSegment(Base):
    __tablename__ = "transcript_segment"
    __table_args__ = (
        UniqueConstraint("lecture_id", "sequence", name="uq_transcript_lecture_sequence"),
        CheckConstraint("start_ms >= 0 AND end_ms > start_ms", name="transcript_time_valid"),
        Index("ix_transcript_lecture_start", "lecture_id", "start_ms", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    lecture_id: Mapped[int] = mapped_column(ForeignKey("lecture_session.id"), nullable=False)
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    start_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    end_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    speaker: Mapped[str | None] = mapped_column(String(160))
    source_kind: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class DiscussionQuestion(Base):
    __tablename__ = "discussion_question"
    __table_args__ = (UniqueConstraint("segment_id", name="uq_question_segment"),
                      Index("ix_question_lecture_created", "lecture_id", "created_at", "id"))

    id: Mapped[int] = mapped_column(primary_key=True)
    lecture_id: Mapped[int] = mapped_column(ForeignKey("lecture_session.id"), nullable=False)
    segment_id: Mapped[int | None] = mapped_column(ForeignKey("transcript_segment.id"))
    question_text: Mapped[str] = mapped_column(Text, nullable=False)
    slide_text: Mapped[str | None] = mapped_column(Text, deferred=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    answer_en: Mapped[str | None] = mapped_column(Text)
    answer_zh: Mapped[str | None] = mapped_column(Text)
    explanation_en: Mapped[str | None] = mapped_column(Text)
    explanation_zh: Mapped[str | None] = mapped_column(Text)
    evidence_status: Mapped[str | None] = mapped_column(String(40))
    error: Mapped[str | None] = mapped_column(Text)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

