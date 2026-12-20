"""The server owns the clock. Submitting and authorizing a grading call are distinct."""

from datetime import UTC, datetime, timedelta

from app.core.errors import UseCaseError
from app.integrations import exam_paper as provider
from app.integrations import llm
from app.persistence.exam_paper import Gap, Run
from app.persistence.models import AssessmentEvent
from sqlalchemy import select, update
from sqlalchemy.orm import undefer

from .context import target
from .generation import check, claim, complete, entries, failed, number, points


def now():
    return datetime.now(UTC)


def remaining(run):
    if run.deadline is not None:
        return max(0, round((run.deadline - now()).total_seconds() * 1000))
    return run.remaining_ms


def load(db, course, exam_id, key, *, lock=False):
    query = (
        select(Run)
        .join(AssessmentEvent, AssessmentEvent.id == Run.assessment_id)
        .where(
            AssessmentEvent.course_id == course,
            AssessmentEvent.kind == "exam",
            Run.assessment_id == exam_id,
            Run.id == key,
        )
        .options(undefer(Run.body), undefer(Run.report), undefer(Run.evidence))
        .execution_options(populate_existing=True)
    )
    run = db.scalar(query.with_for_update(of=Run) if lock else query)
    if not run:
        raise UseCaseError("not_found", "Paper not found in this exam.")
    return run


def expire(run):
    if run.state == "running" and remaining(run) == 0:
        run.state = "submitted"
        run.deadline = None
        run.remaining_ms = 0
        run.version += 1
        return True
    return False


def get(db, course, exam_id, key):
    run = load(db, course, exam_id, key, lock=True)
    if expire(run):
        db.commit()
    return run


def edit(db, course, exam_id, key, request, *, test=False):
    run = load(db, course, exam_id, key, lock=True)
    if expire(run):
        db.commit()
        return run
    if run.version != request.version:
        raise UseCaseError(
            "conflict", "A newer version exists. Reload this paper before continuing."
        )
    action = request.action
    allowed = {
        "ready": {"start"},
        "paused": {"resume"},
        "running": {"pause", "save", "submit"},
    }
    check(
        action in allowed.get(run.state, set()),
        "This paper cannot be changed in its current state.",
    )
    if action in ("start", "resume"):
        if action == "start" and not test:
            run.example = False
        run.deadline = now() + timedelta(milliseconds=run.remaining_ms)
        run.state = "running"
    else:
        check(
            request.position < run.count
            and all(0 <= i < run.count for i in request.flags),
            "Unknown question.",
        )
        parts = {name: (q, p) for name, q, p in entries(run.body)}
        check(request.answers.keys() <= parts.keys(), "Unknown subpart.")
        for name, value in request.answers.items():
            q, p = parts[name]
            check(len(value) <= 24000, "An answer is longer than 24,000 characters.")
            if p["kind"] == "choice" and value:
                check(
                    value in {str(i + 1) for i in range(len(q["choices"]))},
                    "Unknown option.",
                )
        run.draft = request.model_dump(include={"answers", "flags", "position"})
        if action in ("pause", "submit"):
            run.remaining_ms = remaining(run)
            run.deadline = None
            run.state = (
                "submitted" if action == "submit" or not run.remaining_ms else "paused"
            )
    run.version += 1
    db.commit()
    return run


def summary(run):
    return {
        "id": run.id,
        "created": run.created,
        "state": run.state,
        "example": run.example,
        "gap_id": run.gap_id,
        "count": run.count,
        "total": run.total,
        "score": run.score,
        "minutes": run.minutes,
    }


def read(run):
    body = run.body
    evidence = run.evidence
    reviewed = run.state == "graded"
    refs = set(body["rule_refs"])
    questions = []
    for q in body["questions"]:
        public = {k: q[k] for k in ("title", "case", "choices")}
        public["parts"] = [
            {"kind": p["kind"], "ask": p["ask"], "max": points(p)} for p in q["parts"]
        ]
        if reviewed:
            refs.update(q["refs"])
            public.update(
                concept_id=q["concept_id"], refs=q["refs"], extension=q["extension"]
            )
            for part, raw in zip(public["parts"], q["parts"], strict=True):
                part.update(
                    guide=raw["guide"], criteria=raw["criteria"], key=raw["key"]
                )
        questions.append(public)
    return {
        **summary(run),
        "questions": questions,
        "aids": body["aids"],
        "format_note": body["format_note"],
        "remaining_ms": remaining(run),
        "version": run.version,
        "draft": run.draft,
        "report": run.report,
        "sources": {str(i): evidence["refs"][str(i)] for i in refs},
        "rule_refs": body["rule_refs"],
        "roles": evidence["roles"],
        "profile": bool(evidence["teacher"]),
        "graph_size": evidence["graph_size"],
        "edge_count": evidence["edge_count"],
    }


def history(db, exam, after):
    fields = [
        Run.id,
        Run.created,
        Run.state,
        Run.example,
        Run.gap_id,
        Run.count,
        Run.total,
        Run.score,
        Run.minutes,
        Run.deadline,
    ]
    query = select(*fields).where(Run.assessment_id == exam)
    if after:
        query = query.where(Run.id < after)
    items = db.execute(query.order_by(Run.id.desc()).limit(51)).all()
    at = now()
    return {
        "items": [
            {
                **summary(row),
                "state": "submitted"
                if row.deadline and row.deadline <= at
                else row.state,
            }
            for row in items[:50]
        ],
        "more": len(items) > 50,
    }


def mistakes(db, exam, after, resolved=False):
    query = (
        select(Gap)
        .join(Run, Gap.run_id == Run.id)
        .where(
            Gap.assessment_id == exam,
            Run.assessment_id == exam,
            Run.example.is_(False),
            Gap.resolved_by.is_not(None) if resolved else Gap.resolved_by.is_(None),
        )
    )
    if after:
        query = query.where(Gap.id < after)
    rows = db.scalars(query.order_by(Gap.id.desc()).limit(51)).all()
    return {
        "items": [
            {
                "id": g.id,
                "run_id": g.run_id,
                "part": g.part,
                "title": g.title,
                "score": g.score,
                "total": g.total,
                "resolved_by": g.resolved_by,
            }
            for g in rows[:50]
        ],
        "more": len(rows) > 50,
    }


def grading_input(run):
    written = {}
    report = {}
    answers = run.draft.get("answers", {})
    for name, q, p in entries(run.body):
        answer = answers.get(name, "").strip()
        if p["kind"] == "write" and answer:
            written[name] = {
                "response": answer,
                "question": q["case"],
                "part": p,
                "refs": q["refs"],
            }
            continue
        correct = False
        if answer:
            if p["kind"] == "choice":
                correct = answer == p["key"]
            elif p["kind"] == "number":
                correct = number(answer) == number(p["key"])
        comment = (
            {"en": "No answer.", "zh": "未作答。"}
            if not answer
            else {"en": "Correct.", "zh": "回答正确。"}
            if correct
            else {"en": "Check the reasoning below.", "zh": "请核对下方解题依据。"}
        )
        report[name] = {
            "scores": [c["points"] if correct else 0 for c in p["criteria"]],
            "comment": comment,
        }
    return report, {
        "to_mark": written,
        "evidence": run.evidence["refs"],
        "concepts": run.evidence["concepts"],
        "professor": run.evidence["teacher"],
    }


def publish(db, run, report):
    score = 0
    for name, q, p in entries(run.body):
        result = report[name]
        scores = result["scores"]
        check(
            len(scores) == len(p["criteria"])
            and all(0 <= s <= c["points"] for s, c in zip(scores, p["criteria"])),
            "The marks do not match the rubric.",
        )
        got = sum(scores)
        score += got
        if got < points(p) and not run.gap_id:
            missed = next(
                c["label"] for s, c in zip(scores, p["criteria"]) if s < c["points"]
            )
            db.add(
                Gap(
                    assessment_id=run.assessment_id,
                    run_id=run.id,
                    part=name,
                    title=missed,
                    score=got,
                    total=points(p),
                )
            )
    if run.gap_id and score == run.total:
        db.execute(
            update(Gap)
            .where(
                Gap.id == run.gap_id,
                Gap.assessment_id == run.assessment_id,
                Gap.resolved_by.is_(None),
            )
            .values(resolved_by=run.id)
        )
    run.report = report
    run.score = score
    run.state = "graded"
    run.version += 1


def grade(db, course, exam_id, key, permission):
    run = get(db, course, exam_id, key)
    check(run.state == "submitted", "Submit this paper before grading.")
    report, data = grading_input(run)
    written = data["to_mark"]
    if not written:
        publish(db, run, report)
        db.commit()
        return run
    if not permission or target(db, course, exam_id).ai_policy == "prohibited":
        raise UseCaseError(
            "forbidden", "Written responses need a new permission for grading."
        )
    claim(db, exam_id, permission.ticket, "grade")
    usage = {}
    try:
        result = provider.infer(data, usage, grading=True)
        check(
            len(result.marks) == len(written)
            and {m.part for m in result.marks} == written.keys(),
            "The grade omitted or duplicated a written response.",
        )
        report.update({m.part: m.model_dump(exclude={"part"}) for m in result.marks})
        run = load(db, course, exam_id, key, lock=True)
        check(run.state == "submitted", "The submission changed during grading.")
        publish(db, run, report)
        complete(db, permission.ticket, usage)
        return run
    except (llm.ProviderError, ValueError, UseCaseError) as error:
        failed(db, permission.ticket, usage, error)
