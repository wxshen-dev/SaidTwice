"""Internal course-local index construction only. Never serialize a corpus as a page."""

from sqlalchemy import text
from sqlalchemy.orm import Session

# Content, membership and labels can change without changing the course id.
# xmin is used only as an in-process cache invalidator, not a durable identifier.
VERSION = text("""
SELECT c.xmin::text,
 (SELECT md5(string_agg(concat_ws('/',m.id,m.xmin,p.id,p.xmin),',' ORDER BY m.id,p.id))
    FROM material m LEFT JOIN source_passage p ON m.id=p.material_id
    WHERE m.course_id=c.id AND m.is_current),
 (SELECT md5(string_agg(concat_ws('/',k.id,k.xmin,r.passage_id,r.xmin),',' ORDER BY k.id,r.passage_id))
    FROM knowledge_point k LEFT JOIN concept_reference r ON r.concept_id=k.id WHERE k.course_id=c.id),
 (SELECT md5(string_agg(concat_ws('/',f.id,f.xmin),',' ORDER BY f.id)) FROM canvas_resource f
    WHERE f.course_id=c.id AND f.resource_type='files')
 FROM course c WHERE c.id=:cid
""")
MATERIALS = text("""SELECT c.code,m.id,m.title,m.source_kind,m.storage_path,m.content_sha256,
                p.locator_kind,p.id AS pid,p.locator_index,p.text,f.file_id
             FROM course c JOIN material m ON m.course_id=c.id
             LEFT JOIN (SELECT DISTINCT ON (material_id) material_id, external_id AS file_id
                        FROM canvas_resource WHERE course_id=:cid AND resource_type='files'
                        ORDER BY material_id,id) f ON f.material_id=m.id
             LEFT JOIN source_passage p ON p.material_id=m.id
             WHERE c.id=:cid AND m.is_current AND m.status IN ('saved','ready','needs_ocr') ORDER BY m.id,p.locator_index,p.id LIMIT 25001""")
CONCEPTS = text("""SELECT k.id,k.title,k.summary,k.study_guide,
                    c.map_labels->'labels'->k.title->>'zh' AS localized,
                    c.map_labels->'summaries'->k.summary->>'zh' AS explanation,
                    k.study_translations,k.example_text,k.explanation_parts,k.source_passage_id,cr.passages
              FROM knowledge_point k JOIN course c ON c.id=k.course_id
              LEFT JOIN (
                SELECT ref.concept_id, array_agg(ref.passage_id ORDER BY ref.passage_id) AS passages
                FROM concept_reference ref JOIN knowledge_point parent ON parent.id=ref.concept_id
                WHERE parent.course_id=:cid AND parent.provenance<>'reference_fixture'
                GROUP BY ref.concept_id
              ) cr ON cr.concept_id=k.id
              WHERE k.course_id=:cid AND k.provenance<>'reference_fixture' ORDER BY k.id LIMIT 4001""")


def revision(db: Session, course: int):
    row = db.execute(VERSION, {"cid": course}).first()
    return tuple(row) if row else None


def batches(db: Session, course: int):
    return tuple(
        db.execute(q, {"cid": course}).mappings().all() for q in (MATERIALS, CONCEPTS)
    )
