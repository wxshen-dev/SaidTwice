"""Bind selected sources, graph and expectations to one assessment before asking for a mock."""

from app.core.errors import UseCaseError
from app.persistence.exam_paper import Gap, Run
from app.persistence.insights import CourseReport
from app.persistence.models import (
    AssessmentEvent,
    CanvasResource,
    ExamTopic,
    Material,
    SourcePassage,
)
from app.persistence.models import KnowledgePoint as K
from app.persistence.models import KnowledgeRelation as Edge
from app.services import professor_model, professor_sources
from sqlalchemy import and_, select


def target(db, course, exam_id):
    exam = db.scalar(
        select(AssessmentEvent).where(
            AssessmentEvent.course_id == course,
            AssessmentEvent.kind == "exam",
            AssessmentEvent.id == exam_id,
        )
    )
    if exam is None:
        raise UseCaseError("not_found", "Choose an exam in this course.")
    return exam


def profile(db, course, *, source_roles=False):
    current = professor_model.latest(db, course)
    if not current:
        return {}, None
    teacher = {"profile": current["profile"], "possibly_stale": current["stale"]}
    if not source_roles:
        return {}, teacher
    report, sources = db.execute(
        select(CourseReport.report, CourseReport.sources).where(
            CourseReport.ticket == current["ticket"], CourseReport.course_id == course
        )
    ).one()
    roles = {int(k): v for k, v in report.get("roles", {}).items()}
    for ref in sources.values():
        roles.setdefault(
            ref["material"], "assignment" if ref["kind"] == "rubric" else ref["kind"]
        )
    for key in report["versions"]:
        roles.setdefault(int(key), "other")
    return roles, teacher


def defaults(db, exam):
    roles, teacher = profile(db, exam.course_id, source_roles=True)
    # Never silently transfer the instructions for a different exam.
    roles = {mid: r for mid, r in roles.items() if r != "assessment"}
    rule = (
        db.scalar(
            select(CanvasResource.material_id)
            .join(Material, Material.id == CanvasResource.material_id)
            .where(
                CanvasResource.resource_type == "quizzes",
                CanvasResource.course_id == exam.course_id,
                CanvasResource.external_id == str(exam.external_id),
                Material.course_id == exam.course_id,
                Material.status == "ready",
                Material.is_current,
            )
        )
        if exam.origin == "canvas_quiz"
        else None
    )
    if rule:
        roles[rule] = "assessment"
    # Fill missing roles in earlier professor reports only from this exam's published selection.
    if "other" in roles.values():
        prior = (
            db.scalar(
                select(Run.evidence["roles"])
                .where(Run.assessment_id == exam.id, Run.gap_id.is_(None))
                .order_by(Run.id.desc())
                .limit(1)
            )
            or {}
        )
        roles = {
            k: prior.get(str(k), v) if v == "other" else v for k, v in roles.items()
        }
    docs = professor_sources.materials(db, exam.course_id, list(roles)) if roles else {}
    return {
        "sources": [
            {"id": i, "title": doc.title, "role": roles[i]} for i, doc in docs.items()
        ],
        "unavailable": len(roles) - len(docs),
        "profile": "missing"
        if not teacher
        else "review"
        if teacher["possibly_stale"]
        else "current",
        "points": exam.points_possible,
        "policy": exam.ai_policy,
    }


def graph(db, exam, ids):
    rows = db.execute(
        select(
            K.id,
            K.title,
            K.summary,
            K.traps_text,
            K.assessment_scope,
            ExamTopic.scope,
            ExamTopic.importance,
            SourcePassage.material_id,
        )
        .join(SourcePassage, K.source_passage_id == SourcePassage.id)
        .join(Material, Material.id == SourcePassage.material_id)
        .outerjoin(
            ExamTopic,
            and_(ExamTopic.concept_id == K.id, ExamTopic.assessment_id == exam.id),
        )
        .where(
            K.course_id == exam.course_id,
            Material.course_id == exam.course_id,
            Material.is_current,
            Material.id.in_(ids),
        )
        .order_by(K.id)
        .limit(2001)
    ).all()
    if len(rows) > 2000:
        raise UseCaseError("too_large", "Select fewer graph sources.")
    nodes, excluded = {}, []
    for key, title, summary, traps, base, scope, priority, material in rows:
        if (scope or base) == "out":
            excluded.append(title)
            continue
        nodes[key] = {
            "title": title,
            "summary": summary,
            "traps": traps,
            "scope": scope or base,
            "priority": priority,
            "document": material,
        }
    edges = (
        db.execute(
            select(Edge.source_id, Edge.target_id, Edge.relation_type, Edge.label)
            .where(
                Edge.course_id == exam.course_id,
                Edge.source_id.in_(nodes),
                Edge.target_id.in_(nodes),
            )
            .order_by(Edge.id)
            .limit(5001)
        ).all()
        if nodes
        else []
    )
    if len(edges) > 5000:
        raise UseCaseError("too_large", "Select fewer graph sources.")
    return {
        "nodes": nodes,
        "relations": [list(row) for row in edges],
        "excluded": excluded,
    }


def gap_target(db, exam_id, key, example):
    row = db.execute(
        select(Gap.part, Run.body, Run.report)
        .join(Run, Run.id == Gap.run_id)
        .where(
            Gap.id == key,
            Gap.assessment_id == exam_id,
            Run.assessment_id == exam_id,
            Run.example == example,
            Gap.resolved_by.is_(None),
        )
    ).first()
    if not row:
        raise UseCaseError("not_found", "This item is not open for retesting.")
    i, j = map(int, row.part.split("."))
    q = row.body["questions"][i - 1]
    p = q["parts"][j - 1]
    scores = row.report[row.part]["scores"]
    return {
        "case": q["case"],
        "concept_id": q["concept_id"],
        "ask": p["ask"],
        "missed": [
            c for c, s in zip(p["criteria"], scores, strict=True) if s < c["points"]
        ],
        "points": sum(c["points"] for c in p["criteria"]),
    }


def prompts(body):
    return [
        [q["case"]["en"], *[part["ask"]["en"] for part in q["parts"]]]
        for q in body["questions"]
    ]


def prepare(db, course, exam_id, settings, example=False):
    exam = target(db, course, exam_id)
    if exam.ai_policy == "prohibited":
        raise UseCaseError("forbidden", "AI use is prohibited for this assessment.")
    materials = settings.materials
    teacher = profile(db, course)[1] if settings.use_profile else None
    atlas = graph(db, exam, materials)
    gap = gap_target(db, exam_id, settings.gap_id, example) if settings.gap_id else None
    if gap and gap["concept_id"] and gap["concept_id"] not in atlas["nodes"]:
        raise UseCaseError(
            "invalid", "Include the current source for the missed concept."
        )
    history = db.scalars(
        select(Run.body)
        .where(Run.assessment_id == exam_id)
        .order_by(Run.id.desc())
        .limit(12)
    )
    prior = [question for paper in history for question in prompts(paper)]
    rules = {
        "title": exam.title,
        "format": exam.format_note,
        "scope": exam.scope_note,
        "aids": exam.allowed_aids,
        "origin": exam.rules_source,
    }
    points = settings.points or exam.points_possible
    rules.update(
        minutes=settings.minutes,
        count=settings.count,
        points=int(points) if points and int(points) == points else None,
    )
    if gap:
        rules.update(minutes=None, count=1, points=gap["points"])
    # Reuse the map's classroom evidence index and current rubric rows. Keep room for full tasks and readings.
    docs, documents, anchors = professor_sources.prepare(
        db, course, materials, budget=350_000
    )
    for item in documents:
        item["material"] = anchors[item["parts"][0][0]]["material"]
    packet = {
        "target": rules,
        "professor": teacher,
        "graph": atlas,
        "documents": documents,
        "prior_prompts": prior,
        "retest": gap,
    }
    return packet, anchors, professor_model.versions(docs)
