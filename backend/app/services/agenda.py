"""Read the local calendar in course batches, independent of the selected workspace."""
from sqlalchemy import select
from sqlalchemy.orm import aliased

from app.persistence.models import AssessmentEvent as Event
from app.services.class_schedule import schedule
from app.services.courses import course_batch

DEADLINE_LIMIT = 10000


def deadlines_query(ids):
    # Canvas can publish the same quiz in two feeds. Keep both if their dates disagree.
    quiz = aliased(Event)
    duplicate = select(quiz.id).where(
        Event.origin == "canvas_assignment", Event.activity_kind == "quiz",
        quiz.course_id == Event.course_id, quiz.origin == "canvas_quiz",
        quiz.external_id == Event.related_canvas_id, quiz.due_at == Event.due_at,
    ).exists()
    return select(Event.id, Event.course_id, Event.title, Event.due_at, Event.origin,
                  Event.kind, Event.activity_kind, Event.submission_rule, Event.submission_types).where(
        Event.course_id.in_(ids), Event.due_at.is_not(None), ~duplicate,
    ).order_by(Event.due_at, Event.id).limit(DEADLINE_LIMIT + 1)


def agenda(after, db):
    courses, ids, next_after = course_batch(db, after)
    classes = schedule(ids, db) if ids else {"slots": [], "days_off": []}
    deadlines = db.execute(deadlines_query(ids)).mappings().all() if ids else []
    # Class times are local wall times. A matching attendance marker adds no deadline.
    times = {(slot["course_id"], stamp) for slot in classes["slots"]
             for stamp in (slot["start"], slot["end"]) if stamp}

    def attendance(item):
        return (item.origin == "canvas_assignment" and item.activity_kind == "class"
                and item.submission_rule not in ("required", "review")
                and not set(item.submission_types or ()) - {"none", "not_graded"}
                and (item.course_id, item.due_at.astimezone().replace(tzinfo=None)) in times)

    return dict(**classes, courses=courses,
                deadlines=[item for item in deadlines[:DEADLINE_LIMIT] if not attendance(item)],
                next_after=next_after,
                truncated=len(deadlines) > DEADLINE_LIMIT)
