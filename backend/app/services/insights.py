"""Course teaching memory. Only a confirmed map publishes expectations."""

from sqlalchemy import cast, func, select, update
from sqlalchemy.dialects.postgresql import JSONPATH, insert

from app.core.errors import UseCaseError
from app.persistence.insights import Insight
from app.persistence.models import KnowledgePoint, Material, SourcePassage
from app.services.courses import require_course


def supported(draft, inputs):
    """Check provenance against this call's selected text, never score the wording."""
    nodes = {node.id for node in draft.nodes}

    def quoted(citation):
        row = inputs.get(citation.passage, {})
        field = "criterion" if citation.kind == "rubric" else "excerpt"
        quote = " ".join(citation.quote.split())
        return bool(quote) and quote in " ".join((row.get(field) or "").split())

    return [
        item
        for item in draft.insights
        if item.node in nodes and all(quoted(ref) for ref in item.citations)
    ]


def anchors(db, course, items):
    ids = {ref.passage for item in items for ref in item.citations}
    rows = db.execute(
        select(
            SourcePassage.id,
            Material.id.label("material"),
            Material.title,
            SourcePassage.locator_kind,
            SourcePassage.locator_index,
        )
        .join(Material)
        .where(
            Material.course_id == course, Material.is_current, SourcePassage.id.in_(ids)
        )
    )
    found = {row.id: dict(row._mapping) for row in rows}
    if found.keys() != ids:
        raise UseCaseError(
            "conflict",
            "A cited source has changed. Review the selected materials again.",
        )
    return found


def publish(db, course, items, concepts):
    if not items:
        return
    sources = anchors(db, course, items)
    records = {}
    for item in items:
        body = item.model_dump(exclude={"node", "scope", "facet", "citations"})
        body["citations"] = [
            dict(sources[ref.passage], kind=ref.kind, quote=ref.quote)
            for ref in item.citations
        ]
        task = (
            0 if item.scope in ("course", "class") else body["citations"][0]["material"]
        )
        concept = concepts[item.node]
        key = (concept, item.facet, item.scope, task)
        records[key] = {
            "course_id": course,
            "concept_id": concept,
            "facet": item.facet,
            "scope": item.scope,
            "task": task,
            "content": body,
        }
    save_snapshots(db, list(records.values()))


def save_snapshots(db, rows):
    # The student's note survives both re-import and a change to the interpretation.
    stmt = insert(Insight).values(rows)
    db.execute(
        stmt.on_conflict_do_update(
            constraint="uq_insight_context",
            set_={
                "previous": Insight.content,
                "content": stmt.excluded.content,
                "updated_at": func.now(),
            },
            where=Insight.content != stmt.excluded.content,
        )
    )


PAGE = 100


def listing(course, concept=None, facet=None, search="", offset=0):
    stmt = (
        select(
            Insight.id,
            Insight.concept_id,
            Insight.facet,
            Insight.scope,
            Insight.content["title"].label("title"),
            Insight.updated_at,
            Insight.decision,
            Insight.previous.is_not(None).label("changed"),
            KnowledgePoint.title.label("concept"),
        )
        .join(KnowledgePoint, Insight.concept_id == KnowledgePoint.id)
        .where(Insight.course_id == course, KnowledgePoint.course_id == course)
    )
    if concept:
        stmt = stmt.where(Insight.concept_id == concept)
    if facet:
        stmt = stmt.where(Insight.facet == facet)
    if search:
        words = func.concat_ws(
            " ",
            KnowledgePoint.title,
            Insight.note,
            *(
                Insight.content[key].astext
                for key in ("title", "expectation", "check", "limit")
            ),
            func.jsonb_path_query_array(
                Insight.content, cast("$.citations[*].quote", JSONPATH)
            ),
            func.jsonb_path_query_array(
                Insight.content, cast("$.citations[*].title", JSONPATH)
            ),
        )
        stmt = stmt.where(words.icontains(search, autoescape=True))
    return (
        stmt.order_by(
            (Insight.scope == "course").desc(),
            Insight.updated_at.desc(),
            Insight.id.desc(),
        )
        .offset(offset)
        .limit(PAGE + 1)
    )


def index(db, course, **filters):
    require_course(db, course)
    rows = db.execute(listing(course, **filters)).mappings().all()
    return {"items": [dict(row) for row in rows[:PAGE]], "more": len(rows) > PAGE}


def read(db, course, item_id):
    row = db.scalar(
        select(Insight).where(Insight.course_id == course, Insight.id == item_id)
    )
    if not row:
        raise UseCaseError("not_found", "Teaching insight not found.")
    sources = row.content["citations"]
    current = set(
        db.scalars(
            select(Material.id).where(
                Material.course_id == course,
                Material.is_current,
                Material.id.in_({s["material"] for s in sources}),
            )
        )
    )
    return {
        **row.content,
        "citations": [dict(s, current=s["material"] in current) for s in sources],
        "previous": row.previous,
        "decision": row.decision,
        "note": row.note,
    }


def annotate(db, course, item_id, review):
    result = db.execute(
        update(Insight)
        .where(Insight.course_id == course, Insight.id == item_id)
        .values(**review.model_dump())
        .returning(Insight.id)
    )
    if result.scalar_one_or_none() is None:
        raise UseCaseError("not_found", "Teaching insight not found.")
    db.commit()
    return review
