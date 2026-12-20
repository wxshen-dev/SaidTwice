"""Read-only calendar over local, isolated PostgreSQL records."""
from datetime import date, datetime, time, timedelta

import pytest
from sqlalchemy import event

from app.persistence.models import AssessmentEvent, Course
from app.services.class_schedule import meetings, online_notice
from test_phase1 import client, database


def test_agenda_does_not_guess_dates_or_merge_titles(client, database):
    assert client.get("/agenda").json() == {
        "courses": [], "deadlines": [], "days_off": [], "slots": [], "next_after": None, "truncated": False}
    assert client.get("/agenda?after=-1").status_code == 422
    _, sessions = database
    stamp = datetime(2031, 1, 6, 10).astimezone()
    with sessions() as db:
        a, b = Course(name="Methods"), Course(name="Studio")
        db.add_all([a, b])
        db.flush()
        a.class_plan = [dict(day="2031-01-06", start="10:00", end=None, number=7, source_id=1)]

        def add(cid, external, *, due=stamp, origin="canvas_assignment", **fields):
            db.add(AssessmentEvent(title="Review", course_id=cid, origin=origin,
                                   external_id=external, due_at=due, **fields))

        add(a.id, 1, activity_kind="class", submission_types=["none"])
        add(a.id, 2, activity_kind="class", submission_types=["online_upload"])
        add(a.id, 3, activity_kind="quiz", related_canvas_id=5)
        add(a.id, 4, activity_kind="discussion", related_canvas_id=5)
        add(a.id, 5, origin="canvas_quiz", kind="exam")
        add(a.id, 6, activity_kind="quiz", related_canvas_id=5, due=stamp + timedelta(days=1))
        add(a.id, 7, due=None)
        add(b.id, 3, activity_kind="quiz", related_canvas_id=5)
        add(b.id, 1, activity_kind="class")
        add(b.id, None, origin="manual", kind="exam")
        db.commit()
    data = client.get("/agenda").json()
    assert len(data["slots"]) == 1 and data["slots"][0]["source"] == "reviewed"
    items = data["deadlines"]
    assert [d["activity_kind"] for d in items if d["course_id"] == a.id] == ["class", "discussion", None, "quiz"]
    assert [d["activity_kind"] for d in items if d["course_id"] == b.id] == ["quiz", "class", None]
    assert all("prompt_text" not in d and "submission_types" not in d for d in items)


def test_delivery_mode_only_from_the_matched_notice():
    notices = [("Lecture moved", 12, "Wednesday January 8, 10:00-11:00, online."),
               ("Lecture moved", 12, "January 9, 10:00-11:00. Submit online.")]
    assert online_notice(notices, 12, date(2031, 1, 8), time(10), time(11))
    assert not online_notice(notices, 13, date(2031, 1, 8), time(10), time(11))
    assert not online_notice(notices, 12, date(2031, 1, 9), time(10), time(11))


def test_break_requires_dated_timetable_row():
    days = set()
    rows = list(meetings("""Class Mon 10:00-11:00
1 Jan 6
Winter break
Jan 13 No class
Jan 20 2 Workshop
Jan 27 3 Coffee break
Break without date""", "2031", days_off=days))
    assert [r[0].day for r in rows] == [20]
    assert sorted(d.day for d in days) == [6, 13]


@pytest.mark.parametrize("count", [10, 100, 101])
def test_agenda_batches(client, database, count):
    engine, sessions = database
    with sessions() as db:
        courses = [Course(name=f"C{i}") for i in range(count)]
        db.add_all(courses)
        db.flush()
        db.add_all(AssessmentEvent(title="A", course_id=c.id, due_at=datetime.now().astimezone()) for c in courses)
        db.commit()
    statements = []

    def record(*args):
        statements.append(args[2])

    event.listen(engine, "before_cursor_execute", record)
    try:
        page = client.get("/agenda").json()
        assert len(page["courses"]) == len(page["deadlines"]) == min(count, 100)
        assert len(statements) == 6
        if count > 100:
            last = client.get("/agenda", params={"after": page["next_after"]}).json()
            assert [c["id"] for c in last["courses"]] == [courses[-1].id]
            assert len(last["deadlines"]) == 1 and last["next_after"] is None
        else:
            assert page["next_after"] is None
    finally:
        event.remove(engine, "before_cursor_execute", record)
