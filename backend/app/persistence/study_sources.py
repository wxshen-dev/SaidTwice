"""Bounded projections shared by pre-class preparation and graph generation."""
from sqlalchemy import String, cast, select, func
from app.persistence.models import AssessmentEvent as Event, CanvasResource as Resource, Material as M, SourcePassage as P


def library_query(course_id):
    return select(M.id, M.title, M.source_kind).where(
        M.course_id == course_id, M.status == "ready", M.is_current,
        select(P.id).where(P.material_id == M.id).exists()
    ).order_by(M.created_at.desc(), M.id.desc())


def sample_query(course_id, ids):
    # Spread the budget over documents, then across pages of each document.
    pages = max(1, min(100, 280 // max(1, len(ids))))
    size = min(2000, 128000 // (pages * max(1, len(ids))))
    partition = dict(partition_by=P.material_id, order_by=(P.locator_index, P.id))
    ranked = select(P.id, P.material_id, func.ntile(pages).over(**partition).label("bucket")).join(
        M, M.id == P.material_id).where(M.course_id == course_id, M.id.in_(ids),
                                      M.is_current, M.status == "ready").subquery()
    chosen = select(func.min(ranked.c.id)).group_by(ranked.c.material_id, ranked.c.bucket)
    return select(M.id, M.title, P.id, func.left(P.text, size)).join(P, P.material_id == M.id).where(
        P.id.in_(chosen)).order_by(M.id, P.locator_index, P.id)


def map_query(course_id, ids, lectures):
    """Keep authorized class sources intact. Only ordinary documents use the excerpt budget."""
    docs = set(ids) - lectures
    if not lectures:
        return sample_query(course_id, ids)
    turns = (select(M.id, M.title, P.id, P.text).join(P, P.material_id == M.id)
             .where(M.course_id == course_id, M.id.in_(lectures), M.source_kind == "lecture_transcript",
                    M.is_current, M.status == "ready").order_by(M.id, P.locator_index, P.id).limit(2001))
    return sample_query(course_id, docs).union_all(turns) if docs else turns


def course_context_query(course_id, ids):
    # One row per selected material. Only the instructor's criteria, never submission data.
    rank = func.row_number().over(partition_by=M.id, order_by=(Event.id.nulls_last(), Resource.id))
    rows = (select(M.id, M.source_kind, Resource.resource_type, Event.canvas_rubric, M.content_sha256, rank.label("n"))
            .outerjoin(Resource, (Resource.course_id == course_id) & (Resource.material_id == M.id))
            .outerjoin(Event, (Event.course_id == course_id) & (Event.origin == "canvas_assignment") &
                       (Resource.resource_type == "assignments") &
                       (cast(Event.external_id, String) == Resource.external_id))
            .where(M.course_id == course_id, M.id.in_(ids), M.is_current, M.status == "ready")
            .subquery())
    return select(rows.c.id, rows.c.source_kind, rows.c.resource_type, rows.c.canvas_rubric,
                  rows.c.content_sha256).where(rows.c.n == 1)
