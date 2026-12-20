"""Compare Canvas observations before publishing course updates in the same transaction."""

from sqlalchemy import String, and_, case, cast, insert, select, union, update

from app.core.errors import UseCaseError
from app.persistence.insights import CourseReport
from app.persistence.models import AssessmentEvent as A
from app.persistence.models import CanvasChange as Change
from app.persistence.models import (
    CanvasLink,
    ConceptReference,
    EvidenceRecord,
    KnowledgePoint,
    LocalSetting,
    ProfessorSignal,
    SourcePassage,
    SyncRun,
)
from app.persistence.models import CanvasResource as R
from app.services.canvas_schedule import records_allowed


def snapshot_query(course_id, kinds=None):
    origin = case({"assignments": "canvas_assignment", "quizzes": "canvas_quiz"}, value=R.resource_type)
    baseline = select(SyncRun.id).where(SyncRun.course_id == course_id).exists()
    join = R.course_id == CanvasLink.course_id
    if kinds:
        join &= R.resource_type.in_(kinds)
    opted_in = select(LocalSetting.id).where(LocalSetting.canvas_consent.is_not(None)).exists()
    infer = CanvasLink.starts.is_(None) & opted_in
    return (
        select(
            CanvasLink.external_course_id,
            records_allowed().label("records_allowed"),
            CanvasLink.record_status["checked"].astext.is_not(None).label("prior_records"),
            baseline.label("baseline"),
            infer.label("infer_dates"),
            R.resource_type,
            R.external_id,
            R.content_hash,
            R.material_id,
            R.title,
            R.file_version,
            R.file_ids,
            A.id.label("assessment"),
            A.due_at,
            A.canvas_rubric,
            A.points_possible,
            A.submission_types,
        )
        .select_from(CanvasLink)
        .outerjoin(R, join)
        .outerjoin(
            A,
            and_(
                A.course_id == R.course_id, A.origin == origin, cast(A.external_id, String) == R.external_id
            ),
        )
        .where(CanvasLink.course_id == course_id)
    )


def snapshot(db, course_id, kinds=None):
    rows = db.execute(snapshot_query(course_id, kinds)).all()
    if not rows:
        raise UseCaseError("not_found", "Course has no Canvas link")
    return (rows[0], {(row.resource_type, row.external_id): row for row in rows if row.resource_type})


def record_changes(db, batch, values, resource_ids, assessments) -> bool:
    # Importing the initial library should not produce a notification for every file.
    if not batch.baseline:
        return False
    changes = []
    revised = batch.records.changed if batch.records else set()
    for key, value in values.items():
        if key[0] not in (
            "pages",
            "files",
            "assignments",
            "announcements",
            "quizzes",
            "syllabus",
            "Discussion",
        ):
            continue
        old = batch.existing.get(key)
        task = assessments.get(key)
        flags = []
        if key in revised:
            flags.append("assessment")
        if not old:
            flags.append("added")
        else:
            if key in batch.cleared:
                flags.append("cleared")
            elif key in batch.prepared and old.content_hash != value["content_hash"]:
                flags.append("content")
            if old.title != value["title"]:
                flags.append("renamed")
            if value["file_ids"] is not None and set(old.file_ids or ()) != set(value["file_ids"]):
                flags.append("attachments")
            if key in batch.image_changes:
                flags.append("image")
            if task and old.assessment:
                if old.due_at != task["due_at"]:
                    flags.append("deadline")
                if old.canvas_rubric != task.get("canvas_rubric"):
                    flags.append("rubric")
                if old.points_possible != task["points_possible"] or set(old.submission_types or ()) != set(
                    task.get("submission_types") or ()
                ):
                    flags.append("requirements")
        if flags:
            changes.append(
                {
                    "course_id": batch.course_id,
                    "resource_id": resource_ids[key],
                    "prior_id": old.material_id if old else None,
                    "title": value["title"],
                    "changes": flags,
                    "old_due": old.due_at if old else None,
                    "new_due": task["due_at"] if task else None,
                }
            )
    if changes:
        db.execute(insert(Change.__table__), changes)
    return bool(changes)


def affected_sources(course):
    """Follow primary citations, additional passages, instructor evidence and the last saved report."""
    primary = select(KnowledgePoint.source_passage_id).where(KnowledgePoint.course_id == course)
    extras = (
        select(ConceptReference.passage_id).join(KnowledgePoint).where(KnowledgePoint.course_id == course)
    )
    signals = (
        select(EvidenceRecord.passage_id)
        .join(ProfessorSignal)
        .where(EvidenceRecord.course_id == course, ProfessorSignal.course_id == course)
    )
    cited = select(SourcePassage.material_id).where(SourcePassage.id.in_(union(primary, extras, signals)))
    report = (
        select(CourseReport.report["versions"].label("versions"), CourseReport.created_at)
        .where(CourseReport.course_id == course, CourseReport.report.is_not(None))
        .order_by(CourseReport.created_at.desc())
        .limit(1)
        .subquery()
    )
    used = (
        select(1)
        .select_from(report)
        .where(
            report.c.created_at <= Change.created_at, report.c.versions.has_key(cast(Change.prior_id, String))
        )
        .exists()
    )
    return (Change.course_id == course) & ~Change.reviewed & (Change.prior_id.in_(cited) | used)


def updates_query(course=None):
    scope = affected_sources(course) if course is not None else ~Change.seen
    return (
        select(
            Change.id,
            Change.course_id,
            Change.title,
            Change.changes,
            Change.old_due,
            Change.new_due,
            Change.created_at,
            R.material_id,
            R.resource_type,
        )
        .join(R, (Change.resource_id == R.id) & (Change.course_id == R.course_id))
        .where(scope)
    )


def updates(db, course, before):
    stmt = updates_query(course)
    if before is not None:
        stmt = stmt.where(Change.id < before)
    rows = db.execute(stmt.order_by(Change.id.desc()).limit(31)).mappings().all()
    return {"items": rows[:30], "more": len(rows) > 30}


def acknowledge(db, ids, course):
    # A concurrent sync can publish another change while the student reads the list.
    visible = updates_query(course).with_only_columns(Change.id).where(Change.id.in_(ids))
    db.execute(
        update(Change)
        .where(Change.id.in_(visible))
        .values({"reviewed": True} if course is not None else {"seen": True})
        .execution_options(synchronize_session=False)
    )
    db.commit()
