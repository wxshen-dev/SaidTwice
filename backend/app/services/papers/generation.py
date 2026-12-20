"""Validate a paper before publishing anything to an attempt."""

import re
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation

from app.contracts.exam_paper import Paper
from app.core.config import settings
from app.core.errors import UseCaseError
from app.integrations import exam_paper as provider
from app.integrations import llm
from app.persistence.exam_paper import Call, Run
from app.services.professor_sources import excerpt
from sqlalchemy import update
from sqlalchemy.dialects.postgresql import insert

from .context import prepare, prompts


def claim(db, exam_id, ticket, purpose):
    if not settings.study_enabled:
        raise UseCaseError("forbidden", "Study AI is off.")
    now = datetime.now(UTC)
    db.execute(
        update(Call)
        .where(
            Call.assessment_id == exam_id,
            Call.finished.is_(None),
            Call.started < now - timedelta(minutes=25),
        )
        .values(finished=now)
    )
    stmt = (
        insert(Call)
        .values(ticket=ticket, assessment_id=exam_id, purpose=purpose)
        .on_conflict_do_nothing()
    )
    if not db.scalar(stmt.returning(Call.ticket)):
        raise UseCaseError(
            "conflict", "A request is in progress or this permission was already used."
        )
    db.commit()


def complete(db, ticket, usage):
    db.execute(
        update(Call)
        .where(Call.ticket == ticket)
        .values(finished=datetime.now(UTC), usage=usage)
    )
    db.commit()


def failed(db, ticket, usage, error):
    db.rollback()
    complete(db, ticket, usage)
    if isinstance(error, UseCaseError):
        raise error
    raise UseCaseError(
        "unavailable",
        "Could not verify the AI response. Nothing was retried or replaced.",
    ) from error


def entries(body):
    for i, q in enumerate(body["questions"], 1):
        for j, p in enumerate(q["parts"], 1):
            yield f"{i}.{j}", q, p


def points(part):
    return sum(c["points"] for c in part["criteria"])


def number(value):
    text = value.strip().replace("−", "-")
    if re.fullmatch(r"[+-]?(?:\d+\.?\d*|\.\d+)", text):
        try:
            return Decimal(text)
        except InvalidOperation:
            return None
    return None


def check(condition, message):
    if not condition:
        raise UseCaseError("invalid", message)


def signature(strings):
    return re.sub(r"\W+", "", " ".join(strings).casefold())


def validate(paper: Paper, packet, anchors):
    body = paper.model_dump()
    rules = packet["target"]
    for key, value in (("minutes", paper.minutes), ("count", len(paper.questions))):
        check(
            not rules[key] or value == rules[key],
            f"Generated {key} conflicts with practice settings.",
        )
    refs = set(paper.rule_refs)
    check(
        all(anchors.get(i, {}).get("kind") in ("assessment", "syllabus") for i in refs),
        "The format cites unsupported instructions.",
    )
    previous = {signature(s) for s in packet["prior_prompts"]}
    for q, question in zip(paper.questions, prompts(body), strict=True):
        mark = signature(question)
        check(
            mark and mark not in previous,
            "Repeated question. No duplicate paper was added.",
        )
        previous.add(mark)
        check(
            q.concept_id == 0 or q.concept_id in packet["graph"]["nodes"],
            "Unknown or excluded concept.",
        )
        if packet["retest"]:
            check(
                q.concept_id == packet["retest"]["concept_id"] and len(q.parts) == 1,
                "The retest changed the targeted skill.",
            )
        refs.update(q.refs)
        for part in q.parts:
            if part.kind == "choice":
                check(
                    part.key.isdecimal()
                    and 1 <= int(part.key) <= len(q.choices)
                    and len(q.choices) > 1,
                    "A choice has no valid key.",
                )
            if part.kind == "number":
                check(
                    number(part.key) is not None, "A numeric solution has no valid key."
                )
    check(
        all(i in anchors and excerpt(anchors[i]) for i in refs),
        "An excerpt could not be verified.",
    )
    check(sum(len(q.parts) for q in paper.questions) <= 500, "Paper too large.")
    total = sum(points(p) for _, _, p in entries(body))
    check(
        not rules["points"] or total == rules["points"],
        "Part weights do not match the requested total.",
    )
    return body, total, refs


def generate(db, course, exam_id, request, *, example=False):
    data, anchors, versions = prepare(db, course, exam_id, request, example)
    claim(db, exam_id, request.ticket, "retest" if request.gap_id else "generate")
    usage = {}
    try:
        paper = provider.infer(data, usage)
        body, total, refs = validate(paper, data, anchors)
        current, current_anchors, hashes = prepare(
            db, course, exam_id, request, example
        )
        if current != data or hashes != versions or current_anchors != anchors:
            raise UseCaseError(
                "conflict", "Exam sources or prior papers changed during generation."
            )
        evidence = {
            "refs": {str(k): anchors[k] for k in refs},
            "versions": versions,
            "teacher": data["professor"],
            "roles": request.materials,
            "concepts": {
                str(q.concept_id): data["graph"]["nodes"][q.concept_id]
                for q in paper.questions
                if q.concept_id
            },
            "graph_size": len(data["graph"]["nodes"]),
            "edge_count": len(data["graph"]["relations"]),
        }
        run = Run(
            assessment_id=exam_id,
            ticket=request.ticket,
            example=example,
            gap_id=request.gap_id,
            minutes=paper.minutes,
            count=len(paper.questions),
            remaining_ms=paper.minutes * 60000,
            total=total,
            body=body,
            evidence=evidence,
        )
        db.add(run)
        db.flush()
        complete(db, request.ticket, usage)
        return run
    except (llm.ProviderError, ValueError, UseCaseError) as error:
        failed(db, request.ticket, usage, error)
