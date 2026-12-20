"""Persist accepted teaching sequences as local pointers, never as new sources."""

from collections import defaultdict
from uuid import uuid4

from sqlalchemy import and_, select
from sqlalchemy.dialects.postgresql import insert

from app.core.errors import UseCaseError
from app.persistence.insights import ClassEvidence as Evidence
from app.persistence.models import Material, SourcePassage

RULES = 2


def matching_version():
    return and_(
        Evidence.material_id == Material.id,
        Evidence.content_sha256 == Material.content_sha256,
        Evidence.rules == RULES,
    )


def original(text):
    """Unwrap the transcript line in the saved class_recap format, excluding AI text."""
    body = text.partition("\nOther references ·")[0]
    if not body.startswith("AI review • lecture "):
        return body
    for line in body.splitlines():
        if line.startswith("Unverified transcript #"):
            return line
    return ""


def grouped(traces, owners):
    result = defaultdict(list)
    for trace in traces:
        moves = {k: list(dict.fromkeys(v)) for k, v in trace.model_dump().items() if v}
        sources = {owners.get(pid) for pid in passage_ids([moves])}
        if len(sources) != 1 or None in sources:
            raise UseCaseError(
                "invalid", "Classroom evidence must belong to one selected source."
            )
        result[sources.pop()].append(moves)
    return result


def preview(draft, inputs, versions):
    owners = {
        pid: row["source"]
        for pid, row in inputs.items()
        if original(row["excerpt"]).strip()
    }
    return {str(mid): versions[mid] for mid in grouped(draft.teaching, owners)}


def passage_ids(traces):
    return {pid for trace in traces for ids in trace.values() for pid in ids}


def indexed_parts(traces, parts):
    """Retain linked excerpts and flag any sequence narrowed by the selection."""
    selected = {part["id"] for part in parts}
    roles = defaultdict(list)
    for trace in traces:
        ids = passage_ids([trace])
        for role, passages in trace.items():
            for pid in passages:
                roles[pid].append(role)
        if not ids <= selected:
            for pid in ids & selected:
                roles[pid].append("unresolved")
    return [
        {**part, "teaching_roles": list(dict.fromkeys(roles[part["id"]]))}
        for part in parts
        if part["id"] in roles
    ]


def rebind(traces, parts, anchors):
    """Only link visible excerpts. Keep unresolved refs apart from all topics."""
    keys = defaultdict(list)
    hidden = []
    for ref, _, text in parts:
        if text:
            keys[anchors[ref]["id"]].append(ref)
        else:
            hidden.append(ref)
    linked = []
    for trace in traces:
        moves = {}
        for role, ids in trace.items():
            refs = [ref for pid in ids for ref in keys.get(pid, ())]
            if refs:
                moves[role] = refs
        if moves:
            linked.append(moves)
    if hidden:
        linked.append({"unresolved": hidden})
    return linked


def publish(db, course, draft, versions):
    if not draft.teaching:
        return
    ids = passage_ids(item.model_dump() for item in draft.teaching)
    rows = db.execute(
        select(SourcePassage.id, Material.id, Material.content_sha256)
        .join(Material)
        .where(
            Material.course_id == course,
            Material.is_current,
            SourcePassage.id.in_(ids),
            Material.status == "ready",
        )
    ).all()
    if {str(mid): version for _, mid, version in rows} != versions:
        raise UseCaseError(
            "conflict", "Class materials changed. Generate a new preview."
        )
    groups = grouped(draft.teaching, {pid: mid for pid, mid, _ in rows})
    stmt = insert(Evidence).values(
        [
            {
                "material_id": mid,
                "content_sha256": versions[str(mid)],
                "rules": RULES,
                "revision": uuid4(),
                "traces": traces,
            }
            for mid, traces in groups.items()
        ]
    )
    db.execute(
        stmt.on_conflict_do_update(
            index_elements=[Evidence.material_id],
            set_={
                key: stmt.excluded[key]
                for key in ("content_sha256", "rules", "revision", "traces")
            },
            where=(Evidence.traces != stmt.excluded.traces)
            | (Evidence.content_sha256 != stmt.excluded.content_sha256)
            | (Evidence.rules != RULES),
        )
    )
