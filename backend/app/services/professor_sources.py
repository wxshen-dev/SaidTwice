"""Select cited passages from the requested course before any external work."""

import json
import re
from collections import Counter, defaultdict
from math import log
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile

from sqlalchemy import select

from app.core.errors import UseCaseError
from app.persistence.insights import ClassEvidence
from app.persistence.models import Material as M
from app.persistence.models import SourcePassage as P
from app.persistence.study_sources import course_context_query
from app.services import class_evidence
from app.services.courses import require_course
from app.services.materials import DATA_ROOT
from app.services.office_hours.library import blocks, digest, office_pages, safe_body

BUDGET = 130_000
READABLE = (M.status == "ready") & select(P.id).where(P.material_id == M.id).exists()
WORD = (M.source_kind == "attachment") & M.storage_path.ilike("%.docx")


def catalog(db, course, offset):
    require_course(db, course)
    stmt = (
        select(
            M.id,
            M.title,
            M.source_kind,
            ClassEvidence.material_id.is_not(None).label("has_teaching"),
        )
        .outerjoin(ClassEvidence, class_evidence.matching_version())
        .where(M.course_id == course, M.is_current, READABLE | WORD)
        .order_by(M.created_at.desc(), M.id.desc())
        .offset(offset)
        .limit(101)
    )
    rows = db.execute(stmt).mappings().all()
    return {"items": [dict(m) for m in rows[:100]], "more": len(rows) > 100}


def material_query(course, selected, with_traces=False):
    fields = [
        M.id,
        M.title,
        M.storage_path,
        M.content_sha256,
        M.source_kind,
        ClassEvidence.revision,
    ]
    if with_traces:
        fields.append(ClassEvidence.traces)
    return (
        select(*fields)
        .outerjoin(ClassEvidence, class_evidence.matching_version())
        .where(M.course_id == course, M.is_current, M.id.in_(selected), READABLE | WORD)
        .order_by(M.id)
    )


def materials(db, course, selected, *, with_traces=False):
    return {r.id: r for r in db.execute(material_query(course, selected, with_traces))}


def word_text(course, meta):
    root = DATA_ROOT.resolve()
    path = (root / meta.storage_path).resolve()
    if path.is_relative_to(root / str(course)) and path.suffix.lower() == ".docx":
        try:
            if digest(path) == meta.content_sha256:
                return [(None, "paragraph", i, s) for i, s, _ in office_pages(path)]
        except (OSError, ParseError, BadZipFile, KeyError, RuntimeError):
            pass
    raise UseCaseError("invalid", "Check the selected Word document.")


def passage_query(course, selected):
    return (
        select(M.id, P.id, P.locator_kind, P.locator_index, P.text)
        .join(P)
        .where(M.course_id == course, M.id.in_(selected), M.is_current)
        .order_by(M.id, P.locator_index, P.id)
        .limit(25001)
    )


def parts(db, course, selected):
    docs = materials(db, course, selected, with_traces=True)
    if docs.keys() != selected.keys():
        raise UseCaseError(
            "invalid", "A selected source is unavailable in this course."
        )
    rows = db.execute(passage_query(course, selected)).all()
    if len(rows) > 25000 or sum(len(row.text) for row in rows) > 24_000_000:
        raise UseCaseError("too_large", "Choose a smaller set of materials.")
    rubrics = {
        mid: rubric
        for mid, _, _, rubric, _ in db.execute(
            course_context_query(course, list(selected))
        )
        if rubric and selected[mid] == "assignment"
    }
    db.rollback()
    pages = defaultdict(list)
    for mid, pid, kind, location, body in rows:
        pages[mid].append((pid, kind, location, body))
    for mid, meta in docs.items():
        if meta.source_kind == "attachment" and not pages[mid]:
            pages[mid] = word_text(course, meta)
    return docs, pages, rubrics


def terms(s):
    return set(re.findall(r"[^\W\d_]{3,}", s.casefold()))


def reading_order(reading, context):
    # Rank reading excerpts by shared vocabulary. This only bounds input, never assigns importance.
    tokens = [terms(p["quote"]) for p in reading]
    freq = Counter(word for words in tokens for word in words)

    def score(i):
        return (
            sum(log((len(tokens) + 1) / freq[t]) for t in tokens[i] & context)
            / max(1, len(tokens[i])) ** 0.5
        )

    return sorted(range(len(tokens)), key=score, reverse=True)


def prepare(db, course, selected, *, positions=None, budget=BUDGET):
    """Optional local position filters narrow an explicitly authorized selection."""
    docs, pages, rubrics = parts(db, course, selected)
    chunks = defaultdict(list)
    for mid in docs:
        kind = selected[mid]
        allowed = (positions or {}).get(mid)
        for pid, loc, n, raw in pages[mid]:
            if allowed is not None and n not in allowed:
                continue
            if kind == "class":
                raw = class_evidence.original(raw)
            for part in blocks(safe_body(raw, False)):
                if part:
                    chunks[mid].append(
                        {
                            "id": pid,
                            "locator_kind": loc,
                            "locator_index": n,
                            "quote": part,
                        }
                    )
        for i, criterion in enumerate(rubrics.get(mid, []), 1):
            text = " ".join(
                str(criterion.get(k) or "") for k in ("description", "long_description")
            )
            if text.strip():
                chunks[mid].append(
                    {
                        "id": None,
                        "locator_kind": "rubric",
                        "locator_index": i,
                        "quote": safe_body(text, False),
                    }
                )
        if not chunks[mid]:
            raise UseCaseError(
                "invalid", "A selected document has no readable passages."
            )

    return assemble(docs, selected, chunks, budget=budget)


def excerpt(part):
    if "unresolved" in part.get("teaching_roles", ()):
        return ""
    return part["quote"]


def excerpt_cost(part):
    return len(json.dumps(excerpt(part), ensure_ascii=False)) + 44


def assemble(docs, selected, chunks, *, budget=BUDGET):
    """Resolve the map index only against the current, authorized chunks."""
    chunks = dict(chunks)
    traces = {}
    for mid, meta in docs.items():
        if selected[mid] != "class" or not meta.traces:
            continue
        evidence = class_evidence.indexed_parts(meta.traces, chunks[mid])
        if evidence:
            traces[mid] = meta.traces
            chunks[mid] = evidence

    context = set()
    documents, anchors = [], {}
    # Let class and assessed tasks speak first. Share the remainder across the readings.
    # Reserve the linked original passages before allocating the remaining excerpts.
    reserved = {mid: sum(map(excerpt_cost, chunks[mid])) for mid in docs}
    remaining = budget - sum(len(json.dumps(group)) + 14 for group in traces.values())
    order = sorted(docs, key=lambda m: selected[m] == "reading")
    for index, mid in enumerate(order):
        role, meta = selected[mid], docs[mid]
        name = safe_body(meta.title, False)
        parts = chunks[mid]
        indices = range(len(parts))
        # Reserve room for subsequent documents and their metadata.
        allowance = remaining // (len(order) - index)
        if role == "reading":
            indices = reading_order(parts, context)
        else:
            allowance = remaining - sum(
                (reserved[m] if m in traces else min(1400, reserved[m])) + 340
                for m in order[index + 1 :]
            )
        doc = {"kind": role, "title": name, "parts": []}
        left = allowance - len(json.dumps(doc, ensure_ascii=False)) - 4
        chosen = []
        for i in indices:
            cost = excerpt_cost(parts[i])
            if cost <= left:
                chosen.append(i)
                left -= cost
        if not chosen or (mid in traces and len(chosen) != len(parts)):
            raise UseCaseError(
                "too_large", "Select fewer sources so each has room for evidence."
            )
        # Relevance controls inclusion, never the order within a source.
        for i in sorted(chosen):
            part = parts[i]
            key = len(anchors) + 1
            kind = "rubric" if part["locator_kind"] == "rubric" else role
            anchors[key] = {**part, "title": name, "material": mid, "kind": kind}
            doc["parts"].append(
                [key, f"{part['locator_kind']} {part['locator_index']}", excerpt(part)]
            )
        if mid in traces:
            doc["teaching"] = class_evidence.rebind(traces[mid], doc["parts"], anchors)
        if role != "reading":
            for _, _, text in doc["parts"]:
                context.update(terms(text))
        documents.append(doc)
        remaining -= allowance - left
    if len(json.dumps(documents, ensure_ascii=False, separators=(",", ":"))) > budget:
        raise UseCaseError(
            "too_large", "Choose fewer sources to retain classroom evidence."
        )
    return docs, documents, anchors
