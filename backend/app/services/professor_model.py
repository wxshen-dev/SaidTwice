"""Publish course-level analysis separately from map observations and student mastery."""

from collections import Counter

from sqlalchemy import String, cast, select, update
from sqlalchemy.dialects.postgresql import insert

from app.core.config import settings
from app.core.errors import UseCaseError
from app.integrations import llm, professor
from app.persistence.insights import CourseReport as Report
from app.persistence.models import CanvasChange
from app.services.courses import require_course
from app.services.professor_sources import excerpt, materials, prepare


def report_query(course):
    return (
        select(Report)
        .where(Report.course_id == course, Report.report.is_not(None))
        .order_by(Report.created_at.desc())
        .limit(1)
    )


def latest(db, course):
    require_course(db, course)
    # Rubric and image revisions can leave the HTML bytes and material ID unchanged.
    revisions = select(1).where(
        CanvasChange.course_id == course, CanvasChange.created_at > Report.created_at,
        Report.report["versions"].has_key(cast(CanvasChange.prior_id, String)),
    ).correlate(Report).exists()
    result = db.execute(report_query(course).add_columns(revisions)).first()
    if not result:
        return None
    row, revised = result
    report = row.report
    hashes = report["versions"]
    current = materials(db, course, [int(i) for i in hashes])
    reused = report.get("reused", {})
    return {
        "ticket": row.ticket,
        "created_at": row.created_at,
        "profile": report["profile"],
        "coverage": report["coverage"],
        "reused": len(reused),
        "unresolved": report.get("unresolved", []),
        "stale": revised or changed(current, hashes, reused),
        "review": report.get("review"),
    }


def versions(docs):
    return {str(mid): doc.content_sha256 for mid, doc in docs.items()}


def revisions(docs, keys):
    return {
        str(mid): str(doc.revision)
        for mid, doc in docs.items()
        if str(mid) in keys and doc.revision
    }


def changed(current, hashes, reused):
    return hashes != versions(current) or reused != revisions(current, reused)


def evidence(db, course, ticket):
    data = db.scalar(
        select(Report.sources).where(
            Report.course_id == course, Report.ticket == ticket
        )
    )
    if not data:
        raise UseCaseError("not_found", "Report sources unavailable.")
    current = materials(db, course, {ref["material"] for ref in data.values()})
    return {
        key: {
            **src,
            "current": src["material"] in current
            and current[src["material"]].content_sha256 == src["version"],
        }
        for key, src in data.items()
    }


def claim(db, course, ticket):
    stmt = (
        insert(Report).values(ticket=ticket, course_id=course).on_conflict_do_nothing()
    )
    if db.scalar(stmt.returning(Report.ticket)) is None:
        raise UseCaseError("conflict", "This authorization was already used.")
    db.commit()


# Only these bases can present a requirement, a past task or a classroom move.
SOURCE_KINDS = {
    "stated": {"assignment", "rubric", "assessment", "syllabus"},
    "historical": {"sample"},
    "classroom": {"class"},
}


def check_action(action, anchors):
    sources = [anchors[i] for i in action.refs]
    allowed = SOURCE_KINDS.get(action.basis)
    if allowed and (
        len({s["material"] for s in sources}) != 1
        or any(s["kind"] not in allowed for s in sources)
    ):
        raise UseCaseError("invalid", "The evidence does not match the action's scope.")
    if action.basis in ("stated", "historical"):
        primary = sources[0]
        scope = " ".join(action.scope_quote.split())
        original = " ".join(primary["quote"].split())
        if scope == " ".join(primary["title"].split()):
            matched = primary["kind"] != "syllabus"
        else:
            matched = scope in original
        if not scope or not matched:
            raise UseCaseError("invalid", "The task scope needs an exact source.")
    elif action.scope_quote:
        raise UseCaseError("invalid", "Only a task may carry a quoted requirement.")


def report_refs(profile, selected, anchors):
    actions = [action for skill in profile.standards for action in skill.actions]
    findings = (
        profile.priority,
        profile.depth,
        profile.reasoning,
        profile.assessment,
        profile.grading,
        *actions,
    )
    cited = {ref for finding in findings for ref in finding.refs}
    unresolved = [i for i, anchor in anchors.items() if not excerpt(anchor)]
    if not cited or not cited.issubset(anchors) or cited.intersection(unresolved):
        raise UseCaseError("invalid", "A finding cites missing or unresolved evidence.")
    for action in actions:
        check_action(action, anchors)

    checked = set()
    for item in profile.source_use:
        refs = set(item.refs)
        owners = {anchors[i]["material"] for i in refs if i in anchors}
        if (
            len(owners) != 1
            or not refs.issubset(anchors)
            or owners & checked
            or (item.role != "unresolved" and refs.intersection(unresolved))
        ):
            raise UseCaseError(
                "invalid", "A material review has inconsistent references."
            )
        checked.update(owners)
        cited.update(refs)
    if checked != selected.keys():
        raise UseCaseError(
            "invalid", "Some materials were not reviewed. Previous analysis retained."
        )
    return cited.union(unresolved), unresolved


def publish(db, course, ticket, profile, selected, docs, anchors):
    hashes = versions(docs)
    used = {str(a["material"]) for a in anchors.values() if a.get("teaching_roles")}
    reused = revisions(docs, used)
    current = materials(db, course, selected)
    if changed(current, hashes, reused):
        raise UseCaseError("conflict", "The selected course materials have changed.")
    cited, unresolved = report_refs(profile, selected, anchors)
    snapshots = {
        str(i): {**anchors[i], "version": hashes[str(anchors[i]["material"])]}
        for i in cited
    }
    saved = {
        "roles": {str(mid): role for mid, role in selected.items()},
        "profile": profile.model_dump(),
        "versions": hashes,
        "reused": reused,
        "unresolved": unresolved,
        "coverage": dict(Counter(selected.values())),
    }
    stmt = update(Report).where(
        Report.course_id == course, Report.ticket == ticket, Report.report.is_(None)
    )
    if not db.scalar(
        stmt.values(report=saved, sources=snapshots).returning(Report.ticket)
    ):
        raise UseCaseError("conflict", "This report was already completed.")
    db.commit()


def generate(db, course, payload):
    if not settings.study_enabled:
        raise UseCaseError("forbidden", "Study AI is off.")
    selected = payload.materials
    docs, documents, anchors = prepare(db, course, selected)
    if not any(map(excerpt, anchors.values())):
        raise UseCaseError(
            "invalid", "Select material with enough context for analysis."
        )
    claim(db, course, payload.ticket)
    try:
        profile = professor.analyze(documents)
    except (ValueError, llm.ProviderError) as error:
        raise UseCaseError(
            "unavailable", "Analysis unavailable. Previous report retained."
        ) from error
    publish(db, course, payload.ticket, profile, selected, docs, anchors)
    return latest(db, course)
