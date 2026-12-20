"""Read only local, released work. Never expose Canvas IDs or file paths to inference."""

import re
from hashlib import sha256
from io import BytesIO

from bs4 import BeautifulSoup
from pypdf import PdfReader
from pypdf.errors import PyPdfError
from sqlalchemy import and_, func, select

from app.core.errors import UseCaseError
from app.persistence.checks import LessonCheck
from app.persistence.exam_paper import Run
from app.persistence.models import AssessmentEvent as Event
from app.persistence.models import CanvasLink, CanvasResource, Material, SourcePassage
from app.persistence.models import CanvasRecord as Record
from app.services.canvas_records import PRIVATE
from app.services.canvas_schedule import records_allowed
from app.services.papers.generation import entries, points


def released(course, ids=None):
    # A connection can be reassigned. Do not mix records if ownership is ambiguous.
    owners = (
        select(func.count(func.distinct(Record.student_id)))
        .where(Record.course_id == course)
        .scalar_subquery()
        .correlate(None)
    )
    recent = (
        select(Record.assignment_id, func.max(Record.revision).label("rev"))
        .where(Record.course_id == course)
        .group_by(Record.assignment_id)
        .subquery()
    )
    p = Record.payload
    columns = [
        Event.id,
        Event.title,
        Record.revision,
        p["score"].as_float().label("score"),
        p["points_possible"].as_float().label("total"),
        p["graded_at"].as_string().label("date"),
    ]
    if ids:
        columns += [Record.student_id, p, Event.external_id]
    stmt = (
        select(*columns)
        .select_from(Record)
        .join(
            recent,
            and_(
                Record.assignment_id == recent.c.assignment_id,
                Record.revision == recent.c.rev,
            ),
        )
        .join(
            Event,
            and_(
                Event.course_id == Record.course_id,
                Event.external_id == Record.assignment_id,
                Event.origin == "canvas_assignment",
            ),
        )
        .where(
            Record.course_id == course,
            owners == 1,
            select(1).where(CanvasLink.course_id == course, records_allowed()).exists(),
            Event.ai_policy != "prohibited",
            p["workflow_state"].as_string() == "graded",
            p["posted_at"].as_string().is_not(None),
            p["excused"].as_boolean().is_not(True),
            func.jsonb_array_length(p["attempts"]) > 0,
        )
        .order_by(Record.observed_at.desc(), Event.id.desc())
        .limit(100)
    )
    return stmt.where(Event.id.in_(ids)) if ids else stmt


def mocks(course, ids=None):
    columns = [Run.id, Event.title, Run.score, Run.total, Run.created, Run.gap_id]
    if ids:
        columns += [Run.body, Run.draft, Run.report]
    stmt = (
        select(*columns)
        .join(Event, Event.id == Run.assessment_id)
        .where(
            Event.course_id == course,
            Event.ai_policy != "prohibited",
            Run.state == "graded",
            ~Run.example,
        )
        .order_by(Run.id.desc())
        .limit(50)
    )
    return stmt.where(Run.id.in_(ids)) if ids else stmt


def practice(course):
    log = LessonCheck.state["log"]
    return (
        select(LessonCheck.version, log.label("log"))
        .where(LessonCheck.course_id == course, func.jsonb_array_length(log) > 0)
        .order_by(LessonCheck.version)
        .limit(100)
    )


def inventory(db, course):
    rows = [
        {
            "key": f"work-{w.id}",
            "title": w.title,
            "score": w.score,
            "total": w.total,
            "date": w.date,
            "revision": w.revision,
        }
        for w in db.execute(released(course))
    ]
    rows.extend(
        {
            "key": f"mock-{m.id}",
            "title": m.title,
            "score": m.score,
            "total": m.total,
            "date": m.created.isoformat(),
            "revision": 1,
        }
        for m in db.execute(mocks(course))
    )
    practice_rows = practice(course).subquery()
    count = db.scalar(select(func.sum(func.jsonb_array_length(practice_rows.c.log))))
    if count:
        rows.insert(0, {"key": "practice", "title": "Practice", "revision": count})
    return rows


def plain(value):
    return BeautifulSoup(value or "", "html.parser").get_text(" ", strip=True)


def feedback_text(value):
    # Preserve breaks between distinct comments without splitting inline emphasis.
    html = BeautifulSoup(value or "", "html.parser")
    for element in html.find_all(["br", "p", "li", "div"]):
        element.insert_after("\n")
    return html.get_text().strip()


def pdf_text(course, student, file):
    digest = file.get("sha256", "")
    if (
        not re.fullmatch("[0-9a-f]{64}", digest)
        or file.get("content-type") != "application/pdf"
    ):
        return ""
    path = PRIVATE / str(course) / str(student) / digest
    try:
        raw = path.read_bytes()
        if sha256(raw).hexdigest() != digest:
            raise UseCaseError(
                "conflict",
                "A submitted file changed. Sync the course and review it again.",
            )
        return "\n".join(
            f"[p.{i}] {page.extract_text()}"
            for i, page in enumerate(PdfReader(BytesIO(raw)).pages, 1)
        )
    except (OSError, PyPdfError, ValueError) as e:
        raise UseCaseError(
            "invalid",
            "A selected PDF could not be read. Omit this submission or sync it again.",
        ) from e


def answer(q, r):
    if r.get("text"):
        return plain(r["text"])
    options = {
        str(x["id"]): plain(x.get("text") or x.get("html") or x.get("left"))
        for x in q.get("answers", [])
    }
    matches = {str(x["match_id"]): plain(x.get("text")) for x in q.get("matches", [])}
    if r.get("answer_id"):
        return options.get(str(r["answer_id"]), "")
    return "\n".join(
        f"{label} → {matches.get(str(selected), options.get(str(selected), ''))}"
        for k, label in options.items()
        if (selected := r.get(f"answer_{k}"))
    )


def submission(course, w, task):
    payload = w.payload
    a = payload["attempts"][-1]
    comments = [
        feedback_text(x.get("comment"))
        for x in payload["comments"]
        if x["source"] == "grader" and x.get("attempt") in (None, a["attempt"])
    ]
    comments.extend(
        feedback_text(x.get("comments")) for x in payload["rubric"].values()
    )
    feedback = "\n".join(dict.fromkeys(filter(None, comments)))
    item = {
        "title": w.title,
        "date": w.date,
        "kind": "canvas",
        "attempt": a["attempt"],
        "partial": payload.get("partial", False),
    }
    for q in a.get("questions", []):
        r = q.get("response", {})
        yield dict(
            **item,
            part=str(q["position"]),
            prompt=plain(q.get("question_text")),
            response=answer(q, r),
            score=r.get("points"),
            total=q.get("points_possible"),
            feedback=feedback_text(r.get("more_comments")),
        )
    if a.get("questions"):
        # Whole-submission feedback has no question number. Never repeat it on each item.
        if feedback:
            yield dict(**item, part="", prompt=task, feedback=feedback)
        return
    content = [
        plain(a.get("body")),
        *(plain(x.get("message")) for x in a.get("entries", [])),
    ]
    for f in payload["files"]:
        if f["id"] in a.get("files", []):
            content.append(pdf_text(course, w.student_id, f))
    yield dict(
        **item,
        part="",
        prompt=task,
        response="\n".join(filter(None, content)),
        score=w.score,
        total=w.total,
        feedback=feedback,
    )


def collect(db, course, keys, concepts):
    work = [int(s[5:]) for s in keys if s.startswith("work-")]
    papers = [int(s[5:]) for s in keys if s.startswith("mock-")]
    rows = db.execute(released(course, work)).all() if work else []
    tasks = {}
    if rows:
        prompts = db.execute(
            select(CanvasResource.external_id, SourcePassage.text)
            .join(Material, CanvasResource.material_id == Material.id)
            .join(SourcePassage, SourcePassage.material_id == Material.id)
            .where(
                CanvasResource.course_id == course,
                Material.course_id == course,
                Material.is_current,
                CanvasResource.resource_type == "assignments",
                CanvasResource.external_id.in_([str(w.external_id) for w in rows]),
            )
            .order_by(
                CanvasResource.external_id,
                SourcePassage.locator_index,
                SourcePassage.id,
            )
            .limit(2501)
        ).all()
        if len(prompts) > 2500:
            raise UseCaseError("too_large", "Select fewer assignments.")
        for k, s in prompts:
            tasks.setdefault(k, []).append(s)
    items = []
    if papers:
        for m in db.execute(mocks(course, papers)):
            for part, q, p in entries(m.body):
                mark = m.report[part]
                response = m.draft.get("answers", {}).get(part, "")
                if response and p["kind"] == "choice":
                    response = q["choices"][int(response) - 1]["en"]
                items.append(
                    {
                        "kind": "retest" if m.gap_id else "mock",
                        "title": f"{m.title} #{m.id}",
                        "part": part,
                        "date": m.created.isoformat(),
                        "prompt": q["case"]["en"] + " " + p["ask"]["en"],
                        "response": response,
                        "score": sum(mark["scores"]),
                        "total": points(p),
                        "feedback": mark["comment"]["en"],
                    }
                )
    if "practice" in keys:
        for _, log in db.execute(practice(course)):
            for index, event in enumerate(log, 1):
                for node, ok in event["tested"].items():
                    if node in concepts:
                        items.append(
                            {
                                "kind": "practice",
                                "title": concepts[node],
                                "part": str(index),
                                "date": event["day"],
                                "mode": event["mode"],
                                "task": event["level"],
                                "helped": event["help"],
                                "correct": ok,
                                "unsure": event.get("answer") is None,
                            }
                        )
    db.rollback()  # release the connection before parsing local files
    for w in rows:
        items.extend(
            submission(course, w, "\n".join(tasks.get(str(w.external_id), [])))
        )
    if not items:
        raise UseCaseError("invalid", "No usable responses found for this selection.")
    return items
