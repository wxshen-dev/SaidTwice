"""Review before merge. Existing concepts, manual edits and assessed progress win."""
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import load_only, undefer

from app.contracts.study_ai import MapDraft
from app.core.errors import UseCaseError
from app.integrations.study_ai import build_map
from app.persistence.models import (
    ConceptGroup,
    ConceptReference,
    Course,
    EvidenceRecord,
    KnowledgePoint,
    KnowledgeRelation,
    Material,
    ProfessorSignal,
    ReasoningRoute,
    RouteStep,
    SourcePassage,
)
from app.persistence.study_sources import course_context_query, map_query
from app.services import class_evidence, insights
from app.services.courses import require_course
from app.services.graph import review_scope, save
from app.services.study_sources import redact


def labels(course_id, graph, db):
    # A single PK lookup. Details are loaded only with the selected concept.
    col = Course.map_labels
    row = db.execute(select(col if graph else col["labels"]).where(Course.id == course_id)).one_or_none()
    if row is None:
        raise UseCaseError("not_found", "Course not found")
    data = row[0] or {}
    return {**data.get("labels", {}), **data.get("summaries", {})} if graph else data


def translated(record, *fields):
    return {getattr(record, field): {"zh": getattr(record, field + "_zh")} for field in fields
            if getattr(record, field) and getattr(record, field + "_zh")}


def study_text(node):
    texts = translated(node, "meaning", "question", "contrast", "check", "answer")
    for part in node.parts:
        texts.update(translated(part, "title", "meaning", "example"))
    if node.check:
        texts["Self-check"] = {"zh": "自测"}
    return texts


def course_row(db, course_id, lock=False):
    stmt = select(Course).where(Course.id == course_id).options(undefer(Course.map_review))
    row = db.scalar(stmt.with_for_update() if lock else stmt)
    if row is None:
        raise UseCaseError("not_found", "Course not found")
    return row


def review(course_id, db):
    return course_row(db, course_id).map_review or {}


def validate(draft, permitted):
    nodes = {n.id for n in draft.nodes}
    themes = {g.id for g in draft.groups}
    links = {(e.source, e.target) for e in draft.edges}
    if (len(nodes) != len(draft.nodes) or len(themes) != len(draft.groups)
            or len({n.title.casefold() for n in draft.nodes}) != len(nodes)
            or any(n.group not in themes or not set(n.refs) <= permitted for n in draft.nodes)
            or len(links) != len(draft.edges)
            or any(a not in nodes or b not in nodes or a == b for a, b in links)
            or any(not set(r.steps) <= nodes for r in draft.routes)):
        raise UseCaseError("invalid", "Unresolved sources or links in the generated map. Existing map unchanged.")


def map_inputs(db, course_id, ids):
    require_course(db, course_id)
    passages = {}
    lectures = set()
    kinds, rubrics, versions = {}, {}, {}
    for mid, kind, resource, rubric, version in db.execute(course_context_query(course_id, ids)):
        kinds[mid] = resource or kind
        versions[mid] = version
        if kind == "lecture_transcript":
            lectures.add(mid)
        if rubric:
            text = " ".join(str(c.get(k) or "") for c in rubric for k in ("description", "long_description"))
            rubrics[mid] = redact(text)[:1500]
    if set(kinds) != set(ids):
        raise UseCaseError("invalid", "A selected source is unavailable in this course.")
    size = count = 0
    seen = set()
    for mid, name, pid, text in db.execute(map_query(course_id, ids, lectures)):
        seen.add(mid)
        if mid in lectures:
            count += 1
            size += len(text)
            if count > 2000 or size > 300000:
                raise UseCaseError("invalid", "Select fewer classes to keep full transcripts together in one request.")
        if mid not in kinds:
            raise UseCaseError("conflict", "A selected source changed. Review the selection again.")
        passages[pid] = {"title": redact(name), "excerpt": redact(text), "kind": kinds[mid], "source": mid}
        if mid in rubrics:
            passages[pid]["criterion"] = rubrics.pop(mid)
    if seen != set(ids):
        raise UseCaseError("invalid", "A selected source is unavailable in this course.")
    return passages, versions


def supported_cues(draft, inputs):
    # Reject only unsupported highlights. Keep the rest of the map usable.
    refs = {n.id: n.refs for n in draft.nodes}
    found = {}
    for cue in draft.cues:
        if cue.node not in refs or cue.passage not in inputs or cue.node in found:
            continue
        row = inputs[cue.passage]
        if any(" ".join(cue.quote.split()) in " ".join(text.split()) for text in (row["excerpt"], row.get("criterion", ""))):
            # A valid quotation may be from a selected passage just beyond a full refs list.
            if cue.passage not in refs[cue.node]:
                if len(refs[cue.node]) >= 16:
                    continue
                refs[cue.node].append(cue.passage)
            found[cue.node] = cue
    return list(found.values())


def prepare_guides(draft):
    # The model interprets the lesson. A study recommendation never updates scope or E-levels.
    exam = {c.node for c in draft.cues if c.kind == "exam_mention"}
    for node in draft.nodes:
        guide = node.guide
        if not guide:
            continue
        if guide.depth == "exam" and node.id not in exam:
            # Keep useful teaching material without displaying an unsupported exam claim.
            guide.depth, guide.basis = "core", "foundation"
            guide.reason.en, guide.reason.zh = node.meaning, node.meaning_zh or node.meaning
        activity = guide.exercise
        if activity and activity.mode == "choice" and (
                activity.correct is None or not 0 <= activity.correct < len(activity.options)):
            guide.exercise = None


def generate(course_id, payload, db):
    if not payload.materials:
        raise UseCaseError("invalid", "Select course sources first.")
    inputs, versions = map_inputs(db, course_id, payload.materials)
    db.rollback()
    draft = build_map(payload, inputs)
    validate(draft, inputs.keys())
    trace_versions = class_evidence.preview(draft, inputs, versions)
    # Keep the pointer for local review but never promote it to an attributed topic.
    unresolved = {pid for trace in draft.teaching for pid in trace.unresolved}
    for pid in unresolved:
        del inputs[pid]
    draft.priorities = [item for item in draft.priorities if item.passage not in unresolved]
    draft.cues = supported_cues(draft, inputs)
    draft.insights = insights.supported(draft, inputs)
    prepare_guides(draft)
    if len(draft.goals) != len(draft.goals_zh) or len(draft.gaps) != len(draft.gaps_zh):
        raise UseCaseError("invalid", "Map translations are incomplete. Existing map unchanged.")
    course = course_row(db, course_id, True)
    current = course.map_review or {}
    citations = [ref for item in draft.insights for ref in item.citations]
    course.map_review = {**current, "token": uuid4().hex, "draft": draft.model_dump(),
                         "trace_versions": trace_versions,
                         "sources": {str(c.passage): inputs[c.passage]["title"] for c in [*draft.cues, *citations]},
                         "provider": payload.provider}
    db.commit()
    return course.map_review


def apply(course_id, payload, db):
    course = course_row(db, course_id, True)
    current = course.map_review or {}
    if not payload.token or payload.token != current.get("token"):
        raise UseCaseError("conflict", "The preview changed. Reopen it to review.")
    data = current["draft"]
    # Existing single-language previews can still be reviewed and applied without a new request.
    if "goals_zh" not in data:
        data = dict(data, goals_zh=[], gaps_zh=[])
        for key, fields in (("groups", ("name", "question")), ("routes", ("question",)),
                            ("edges", ("label",)), ("nodes", ("title", "meaning", "question", "contrast", "check", "answer"))):
            for item in data[key]:
                item.update({name + "_zh": "" for name in fields})
                for part in item.get("parts", []):
                    part.update(title_zh="", meaning_zh="", example_zh="")
    draft = MapDraft.model_validate({"cues": [], **data})
    class_evidence.publish(db, course_id, draft, current.get("trace_versions", {}))
    return merge(db, course, draft)


def save_cues(db, cid, cues, ids, names):
    # Reuse Professor Lens. Review acceptance does not verify a claim or set exam scope.
    if not cues:
        return
    kind = {"exam_mention": "exam_related", "class_question": "lecture_emphasis", "explanation": "lecture_emphasis",
            "discussion": "reasoning_pattern", "rubric": "answer_expectation", "reading": "reading_based"}
    saved = set(db.execute(select(ProfessorSignal.concept_id, EvidenceRecord.passage_id, ProfessorSignal.signal_type)
                .join(EvidenceRecord, EvidenceRecord.id == ProfessorSignal.evidence_id)
                .where(ProfessorSignal.course_id == cid, EvidenceRecord.course_id == cid,
                       ProfessorSignal.concept_id.in_(ids.values()),
                       EvidenceRecord.passage_id.in_([c.passage for c in cues]))))
    new = [c for c in cues if (ids[c.node], c.passage, kind[c.kind]) not in saved]
    records = [EvidenceRecord(course_id=cid, passage_id=c.passage, claim_text=c.quote,
               claim_kind="rubric" if c.kind == "rubric" else "source_excerpt", verification="unverified", source_note="AI map · " + c.kind)
               for c in new]
    db.add_all(records)
    db.flush()
    for cue, record in zip(new, records):
        names.update(translated(cue, "question", "expectation"))
        db.add(ProfessorSignal(course_id=cid, concept_id=ids[cue.node], evidence_id=record.id,
               title=cue.question, rationale=cue.expectation, evidence_level="E0", signal_type=kind[cue.kind]))


def merge(db, course, draft):
    cid = course.id
    refs = {pid for n in draft.nodes for pid in n.refs}
    actual = set(db.scalars(select(SourcePassage.id).join(Material).where(
        SourcePassage.id.in_(refs), Material.course_id == cid, Material.is_current)))
    validate(draft, actual)
    existing = db.scalars(select(KnowledgePoint).options(load_only(
        KnowledgePoint.id, KnowledgePoint.title, KnowledgePoint.reference_key, KnowledgePoint.study_guide, KnowledgePoint.explanation_parts, raiseload=True))
        .where(KnowledgePoint.course_id == cid).order_by(KnowledgePoint.id).limit(251)).all()
    by_name = {p.title.casefold(): p.id for p in existing if not review_scope(p.reference_key)}
    new = [n for n in draft.nodes if n.title.casefold() not in by_name]
    if len(existing) + len(new) > 250:
        raise UseCaseError("conflict", "The combined map exceeds the 250 concept view.")
    groups = db.scalars(select(ConceptGroup).where(ConceptGroup.course_id == cid)).all()
    group_names = {g.title.casefold(): g for g in groups}
    position = max((g.position for g in groups), default=0)
    mapped = {}
    for theme in draft.groups:
        if not any(n.group == theme.id for n in new):
            continue
        name = theme.name.casefold()
        if name not in group_names:
            position += 1
            group_names[name] = ConceptGroup(course_id=cid, position=position, title=theme.name, subtitle=theme.question)
            db.add(group_names[name])
        mapped[theme.id] = group_names[name]
    db.flush()
    points = [KnowledgePoint(course_id=cid, group_id=mapped[n.group].id, map_order=i,
              source_passage_id=n.refs[0], title=n.title, summary=n.meaning, why_matters=n.question,
              traps_text=n.contrast, study_translations=study_text(n), provenance="accepted_candidate",
              explanation_parts=[{"title": p.title, "what": p.meaning, "example": p.example, "why": "", "english": ""}
                                 for p in n.parts] + ([{"title": "Self-check", "what": n.check,
                                  "why": n.answer, "example": "", "english": ""}] if n.check and len(n.parts)<10 and not (n.guide and n.guide.exercise) else []))
              for i, n in enumerate(new, 1)]
    db.add_all(points)
    db.flush()
    by_name.update({p.title.casefold(): p.id for p in points})
    ids = {n.id: by_name[n.title.casefold()] for n in draft.nodes}
    rank = {"brief": 1, "core": 2, "exam": 3}
    targets = {point.id: point for point in existing + points}
    existing_ids = {point.id for point in existing}
    for node in draft.nodes:
        if not node.guide:
            continue
        point = targets[ids[node.id]]
        previous = point.study_guide if point.id in existing_ids else None
        if previous and rank[previous["depth"]] > rank[node.guide.depth]:
            continue
        # Existing editable fields, including manual breakdowns, are never overwritten.
        guide = node.guide.model_dump()
        if point.id in existing_ids:
            present = {(p["title"], p.get("what"), p.get("example")) for p in point.explanation_parts or []}
            guide["supplement"] = [p.model_dump() for p in node.parts
                                   if (p.title, p.meaning, p.example) not in present]
        point.study_guide = guide
    old_refs = set(db.execute(select(ConceptReference.concept_id, ConceptReference.passage_id)
                              .where(ConceptReference.concept_id.in_(ids.values()))))
    db.add_all(ConceptReference(concept_id=ids[n.id], passage_id=pid) for n in draft.nodes
               for pid in set(n.refs) if (ids[n.id], pid) not in old_refs)
    pairs = set(db.execute(select(KnowledgeRelation.source_id, KnowledgeRelation.target_id)
                           .where(KnowledgeRelation.course_id == cid)))
    links = [e for e in draft.edges if (ids[e.source], ids[e.target]) not in pairs]
    if len(pairs) + len(links) > 1000:
        raise UseCaseError("conflict", "This would exceed the map relationship limit.")
    db.add_all(KnowledgeRelation(course_id=cid, source_id=ids[e.source], target_id=ids[e.target],
               relation_type="reference_relation", label=e.label, provenance="accepted_candidate")
               for e in links)
    previous = db.execute(select(ReasoningRoute.position, ReasoningRoute.title)
                          .where(ReasoningRoute.course_id == cid)).all()
    start = max((row.position for row in previous), default=0)
    routes = {r.question: r.steps for r in draft.routes if r.question not in {row.title for row in previous}}
    if len(previous) + len(routes) > 100:
        raise UseCaseError("conflict", "This would exceed the map route limit.")
    saved = [ReasoningRoute(course_id=cid, title=q, position=i, question=q, provenance="accepted_candidate")
             for i, q in enumerate(routes, start + 1)]
    db.add_all(saved)
    db.flush()
    db.add_all(RouteStep(route_id=row.id, concept_id=ids[key], position=i)
               for row in saved for i, key in enumerate(routes[row.title], 1))
    old = course.map_labels or {}
    names, summaries = dict(old.get("labels", {})), dict(old.get("summaries", {}))
    for theme in draft.groups:
        if theme.id in mapped:
            names.update(translated(theme, "name", "question"))
    for node in new:
        names.update(translated(node, "title"))
        summaries.update(translated(node, "meaning"))
    for link in links:
        names.update(translated(link, "label"))
    for route in draft.routes:
        if route.question in routes:
            names.update(translated(route, "question"))
    save_cues(db, cid, draft.cues, ids, names)
    insights.publish(db, cid, draft.insights, ids)
    course.map_labels = {"labels": names, "summaries": summaries}
    course.map_review = draft.model_dump(include={"goals", "gaps", "goals_zh", "gaps_zh"})
    save(db)
    return {"added": len(points)}


def references(course_id, concept_id, db):
    stmt = (select(SourcePassage.id, Material.id.label("material_id"), Material.title, SourcePassage.locator_kind, SourcePassage.locator_index)
            .join(Material).join(ConceptReference, ConceptReference.passage_id == SourcePassage.id)
            .join(KnowledgePoint, KnowledgePoint.id == ConceptReference.concept_id)
            .where(Material.course_id == course_id, KnowledgePoint.course_id == course_id,
                   KnowledgePoint.id == concept_id, SourcePassage.id != KnowledgePoint.source_passage_id)
            .order_by(SourcePassage.id).limit(100))
    return [dict(row._mapping) for row in db.execute(stmt)]
