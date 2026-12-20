"""Student-facing summaries, one visible question, and atomic lesson updates."""

from datetime import date

from sqlalchemy import update
from sqlalchemy.dialects.postgresql import insert

from app.core.errors import UseCaseError
from app.persistence.checks import LessonCheck
from app.services.office_hours.tutor import source

from . import refill, session
from .bank import load
from .questions import bi


def progress(lesson, today):
    levels = {i: dict(row) for i, row in lesson.state.get("levels", {}).items()}
    for root in session.due(lesson.state, today):
        gap = lesson.state["gaps"][root]
        for node in gap["nodes"]:
            levels[node][gap["level"]] = "due"
    return levels


def summary(lesson, today):
    state = lesson.state
    levels = progress(lesson, today)
    notes = sorted(lesson.notes, key=lambda n: -n.priority)
    covered = {i for q in lesson.main for i in q["targets"]}
    extras = {
        q["node"]
        for q in lesson.spare
        if q["kind"] == "choice" and q["id"] not in state.get("gaps", {})
    }
    return {
        "version": lesson.version,
        "step": lesson.step,
        "day": lesson.day,
        "topics": [
            {
                "id": n.id,
                "name": n.name,
                "depth": n.depth,
                "levels": levels.get(str(n.id), {}),
                "refs": n.refs[:3],
                "groups": sorted(n.groups),
                "tested": n.id in covered,
                "extra": n.id in extras,
                "seen": state.get("interest", {}).get(str(n.id), 0),
            }
            for n in notes
        ],
        "total": len(lesson.main),
        "covered": len(covered),
        "added": sum(q["source"] == "gpt" for q in lesson.main),
        "backups": sum(q["source"] == "gpt" for q in lesson.spare),
        "missing": len(lesson.missing),
        "done": len(state.get("done", [])),
        "pending": len(session.pending(lesson, today)),
        "due": len(session.due(state, today)),
        "gaps": len(state.get("gaps", {})),
        "seconds": state.get("seconds", 0) if state.get("day") == today else 0,
        "active": bool(session.current(state, today)),
    }


def card(lesson, today):
    run = session.current(lesson.state, today)
    if not run:
        return None
    task = run["queue"][run["pos"]]
    q = session.question(lesson, task)
    left, right = session.layout(run, q)
    options = q["options"]
    labels = (
        [bi("True", "正确"), bi("False", "错误")]
        if q["kind"] == "tf"
        else [options[i]["term"] for i in left]
    )
    return {
        "mode": task["mode"],
        "position": run["pos"] + 1,
        "size": len(run["queue"]),
        "level": q["level"],
        "kind": q["kind"],
        "source": q["source"],
        "question": q["question"],
        "choices": labels,
        "clues": [options[i]["meaning"] for i in right],
        "references": len(q["refs"]),
        "help": run["help"],
        "feedback": run.get("feedback"),
    }


def overview(db, course):
    bank = load(db, course)
    today = date.today().isoformat()
    return {
        "today": today,
        "lessons": [summary(l, today) for l in bank.lessons.values()],
        "batch": refill.preview(bank),
    }


def levels(db, course):
    """Show progress for the same lesson versions used by Practice."""
    today = date.today().isoformat()
    result = {}
    for lesson in load(db, course).lessons.values():
        for node, values in progress(lesson, today).items():
            result.setdefault(node, {}).update(values)
    return result


def move(db, course, version, action):
    bank = load(db, course)
    lesson = bank.lessons.get(version)
    conflict = UseCaseError("conflict", "The set changed. Reload to continue.")
    if not lesson or action.step != lesson.step:
        raise conflict
    day = date.today()
    session.apply(lesson, action, day)
    current = card(lesson, day.isoformat())
    refs = []
    if current and action.action == "sources":
        run = lesson.state["run"]
        q = session.question(lesson, run["queue"][run["pos"]])
        refs = [source(bank.index, k) for k in q["refs"]]

    # Two tabs can read the same turn. Only the first response updates it.
    lesson.step += 1
    if action.step == 0:
        statement = (
            insert(LessonCheck)
            .values(
                course_id=course, version=version, step=lesson.step, state=lesson.state
            )
            .on_conflict_do_nothing()
        )
    else:
        statement = (
            update(LessonCheck)
            .where(
                LessonCheck.course_id == course,
                LessonCheck.version == version,
                LessonCheck.step == action.step,
            )
            .values(step=lesson.step, state=lesson.state)
        )
    if db.scalar(statement.returning(LessonCheck.step)) is None:
        raise conflict
    db.commit()
    return {"lesson": summary(lesson, day.isoformat()), "card": current, "refs": refs}
