"""Course-specific learning evidence. Only explicit confirmations may publish a review."""

import json
import re
from hashlib import sha256

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert

from app.core.config import settings
from app.core.errors import UseCaseError
from app.integrations import llm, student
from app.persistence.models import (
    KnowledgePoint,
    KnowledgeRelation,
    Material,
    SourcePassage,
)
from app.persistence.student import StudentReport as Report
from app.services import professor_model, student_sources


def fingerprint(value):
    return sha256(
        json.dumps(value, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()


def context(db, course):
    teacher = professor_model.latest(db, course)
    items = student_sources.inventory(db, course)
    nodes = dict(
        db.execute(
            select(KnowledgePoint.id, KnowledgePoint.title)
            .join(SourcePassage, KnowledgePoint.source_passage_id == SourcePassage.id)
            .join(Material, Material.id == SourcePassage.material_id)
            .where(
                KnowledgePoint.course_id == course,
                Material.course_id == course,
                Material.is_current,
            )
            .order_by(KnowledgePoint.id)
            .limit(2001)
        ).all()
    )
    links = (
        [
            list(row)
            for row in db.execute(
                select(
                    KnowledgeRelation.source_id,
                    KnowledgeRelation.target_id,
                    KnowledgeRelation.relation_type,
                )
                .where(
                    KnowledgeRelation.course_id == course,
                    KnowledgeRelation.source_id.in_(nodes),
                    KnowledgeRelation.target_id.in_(nodes),
                )
                .order_by(KnowledgeRelation.id)
                .limit(5001)
            )
        ]
        if nodes
        else []
    )
    if len(nodes) > 2000 or len(links) > 5000:
        raise UseCaseError(
            "too_large", "This map is too large for a single student review."
        )
    standards = teacher["profile"]["standards"] if teacher else []
    info = {
        "items": items,
        "teacher": "missing"
        if not teacher
        else "review"
        if teacher["stale"]
        else "current",
        "concepts": len(nodes),
        "enabled": settings.study_enabled,
    }
    course_data = {
        "standards": standards,
        "teacher_status": info["teacher"],
        "concepts": {str(k): v for k, v in nodes.items()},
        "links": links,
    }
    return info, course_data, fingerprint([items, course_data])


def overview(db, course):
    info, _, version = context(db, course)
    saved = db.scalar(
        select(Report)
        .where(Report.course_id == course, Report.result.is_not(None))
        .order_by(Report.created_at.desc(), Report.ticket.desc())
        .limit(1)
    )
    info["review"] = None
    if saved:
        info["review"] = dict(
            **saved.result,
            ticket=saved.ticket,
            created_at=saved.created_at,
            changed=saved.result["version"] != version,
        )
    return info


def sources(db, course, ticket):
    value = db.scalar(
        select(Report.sources).where(
            Report.course_id == course, Report.ticket == ticket
        )
    )
    if not value:
        raise UseCaseError("not_found", "Review sources not found.")
    return value


def prepare(db, course, selection):
    info, data, version = context(db, course)
    keys = set(selection.items)
    if not keys.issubset({row["key"] for row in info["items"]}):
        raise UseCaseError(
            "conflict", "This selection is no longer available. Refresh your records."
        )
    work = student_sources.collect(db, course, keys, data["concepts"])
    data["records"] = {str(i): row for i, row in enumerate(work, 1)}
    raw = json.dumps(data, ensure_ascii=False)
    if len(raw) > 350_000:
        raise UseCaseError("too_large", "Select fewer records for one review.")
    # Provider gets the same allowlisted text as the local preview, without contact details.
    data = json.loads(re.sub(r"[\w.+-]+@[\w.-]+\.\w+", "[email]", raw))
    return {
        "packet": data,
        "digest": fingerprint([version, sorted(keys), data]),
        "version": version,
    }


def corrections(checks, records):
    """Account for each grader paragraph. Save its location, not the model's quotation."""
    paragraphs = {}
    for key, row in records.items():
        if row["kind"] == "canvas" and row.get("feedback"):
            lines = re.split(r"\r\n?|\n", row["feedback"])
            paragraphs[int(key)] = {
                s.strip(): i for i, s in enumerate(lines) if s.strip()
            }

    findings = []
    checked = set()
    for check in checks:
        if (check.kind == "correction") != bool(check.gaps):
            raise UseCaseError(
                "invalid",
                "The identified issues do not match the feedback classification.",
            )
        lines = paragraphs.get(check.ref, {})
        matches = (
            [lines[check.quote]]
            if check.quote in lines
            else [i for line, i in lines.items() if check.quote in line]
        )
        if len(matches) != 1 or (check.ref, matches[0]) in checked:
            raise UseCaseError("invalid", "Cannot verify a unique grader comment.")
        paragraph = matches[0]
        checked.add((check.ref, paragraph))
        row = records[str(check.ref)]
        for gap in check.gaps:
            findings.append(
                dict(
                    **gap.model_dump(),
                    refs=[check.ref],
                    part=row["part"],
                    paragraph=paragraph,
                )
            )
    if len(checked) != sum(map(len, paragraphs.values())):
        raise UseCaseError(
            "invalid", "Some grader feedback was not reviewed. Previous review kept."
        )
    return findings


def validate(review, packet):
    findings = corrections(review.feedback, packet["records"])
    concepts = [s.concept for s in review.skills] + [f["concept"] for f in findings]
    if any(c and str(c) not in packet["concepts"] for c in concepts):
        raise UseCaseError("invalid", "Unknown concept in the student review.")
    for row in review.skills:
        refs = [packet["records"].get(str(k)) for k in row.refs]
        if not all(refs):
            raise UseCaseError("invalid", "A student evidence reference is missing.")
        direct = any(x.get("response") or x["kind"] == "practice" for x in refs)
        if row.status != "unknown" and not direct:
            raise UseCaseError("invalid", "Grades alone cannot establish performance.")
        if row.status == "unknown" and row.shown:
            raise UseCaseError(
                "invalid", "An unverified skill cannot have a demonstrated level."
            )
        if row.status == "mixed" and len(set(row.refs)) < 2:
            raise UseCaseError("invalid", "Contrasting results need distinct evidence.")
        if row.shown > 2 and all(x["kind"] == "practice" for x in refs):
            raise UseCaseError(
                "invalid", "Recognition checks alone do not show transfer."
            )
        if row.status == "meets" and (not row.target or row.shown < row.target):
            raise UseCaseError(
                "invalid", "The reported performance does not meet its target."
            )
    return {"skills": [s.model_dump() for s in review.skills], "corrections": findings}


def analyze(db, course, request):
    if not settings.study_enabled:
        raise UseCaseError("forbidden", "Study AI is disabled.")
    ready = prepare(db, course, request)
    if request.digest != ready["digest"]:
        raise UseCaseError(
            "conflict", "Sources changed. Review the new selection before sending."
        )
    stmt = (
        insert(Report)
        .values(ticket=request.ticket, course_id=course)
        .on_conflict_do_nothing()
    )
    if not db.scalar(stmt.returning(Report.ticket)):
        raise UseCaseError("conflict", "This permission has already been used.")
    db.commit()
    usage = {}
    try:
        review = student.infer(ready["packet"], usage)
    except (ValueError, llm.ProviderError) as exc:
        raise UseCaseError(
            "unavailable",
            "Review failed. No retry was made. Your previous review is saved.",
        ) from exc
    validated = validate(review, ready["packet"])
    if prepare(db, course, request)["digest"] != request.digest:
        raise UseCaseError(
            "conflict",
            "Your records changed during the review. The old report is unchanged.",
        )
    result = dict(
        **validated,
        origin="codex_cli",
        version=ready["version"],
        items=request.items,
        usage=usage,
    )
    db.execute(
        update(Report)
        .where(Report.course_id == course, Report.ticket == request.ticket)
        .values(result=result, sources=ready["packet"]["records"])
    )
    db.commit()
    return overview(db, course)
