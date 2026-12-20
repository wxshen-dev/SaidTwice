"""No account access. Directory queries and corrections use isolated PostgreSQL."""
from datetime import datetime, timezone

import pytest
from sqlalchemy import event

from app.persistence.models import CanvasLink, Course, Material, SourcePassage, SyncRun
from test_phase1 import client, database


def add_source(db, course, text, *, title="Syllabus", current=True):
    doc = Material(course_id=course.id, title=title, source_kind="pdf", status="ready",
                   is_current=current, storage_path=f"fixture/{course.id}/{title}", byte_size=len(text),
                   content_sha256="a" * 64)
    db.add(doc)
    db.flush()
    db.add(SourcePassage(material_id=doc.id, locator_kind="pdf_page", locator_index=1, text=text))
    return doc


def test_source_precedence_provenance_and_corrections(client, database):
    _, sessions = database
    with sessions() as db:
        a, b, c = Course(name="Studio"), Course(name="Studio", code="DES 120 SP2032"), Course(
            name="Studio", term="Block B", instructor="Saved name")
        db.add_all([a, b, c])
        db.flush()
        doc = add_source(db, a, """Instructor: Prof. Stella D’Arcy, Ph.D.
Fall 2031
Teaching Assistant: Joe Smith
Office hours: Tuesdays 10:00–11:00 am
Classes Monday & Wednesday 14:00–16:00""")
        add_source(db, a, "Instructor: Not Current", title="Old syllabus", current=False)
        add_source(db, a, "Instructor: Another Course", title="Unrelated article")
        add_source(db, b, "Class Instructor\nUNIVERSITY OF ARTS\nMaya Chen\nAssociate Professor of Design")
        add_source(db, c, "Instructor: New Person\nWinter 2035")
        db.add(CanvasLink(course_id=b.id, external_course_id=991))
        stamp = datetime(2030, 1, 1, tzinfo=timezone.utc)
        db.add_all([SyncRun(course_id=b.id, status="completed", created_at=stamp),
                    SyncRun(course_id=b.id, status="partial", created_at=stamp, attention_count=2,
                            error="pages: Canvas returned HTTP 403")])
        db.commit()

    def folders():
        response = client.get("/course-directory")
        assert response.status_code == 200
        return response.json()["items"]

    first, second, third = folders()
    assert first["instructor"] == "Stella D’Arcy" and first["term"] == "Fall 2031"
    assert first["instructor_source"]["material_id"] == doc.id
    assert first["term_source"]["locator_index"] == 1
    assert not first["linked"] and not first["sync"] and not first["slots"]
    assert {s["day"] for s in first["weekly"]} == {"mon", "wed"}
    assert second["instructor"] == "Maya Chen" and second["term"] == "Spring 2032"
    assert second["term_source"]["kind"] == "code" and second["linked"]
    assert second["sync"]["status"] == "partial" and second["sync"]["lists"] == ["pages"]
    assert third["instructor"] == "Saved name" and third["term"] == "Block B"
    assert third["instructor_source"]["kind"] == "record"
    assert client.get(f"/courses/{a.id}").json()["term"] is None
    assert client.patch(f"/courses/{a.id}", json={"instructor": " Alex Reed "}).status_code == 200
    assert folders()[0]["instructor"] == "Alex Reed"
    assert client.patch(f"/courses/{a.id}", json={"instructor": None}).status_code == 200
    assert folders()[0]["instructor"] == "Stella D’Arcy"
    assert client.patch(f"/courses/{a.id}", json={"id": b.id}).status_code == 422
    assert client.patch("/courses/9999999", json={"term": "Spring"}).status_code == 404


def test_multilingual_uncertain_and_reviewed(client, database):
    _, sessions = database
    with sessions() as db:
        a, b, c = Course(name="语言"), Course(name="Lab"), Course(name="Methods")
        db.add_all([a, b, c])
        db.flush()
        add_source(db, a, "授课教师：张三\n学期：2032年秋季学期\n上课时间：周二 09:30至11:00\n答疑时间：周三 09:30至11:00",
                   title="课程大纲")
        add_source(db, b, "Instructor: Prof. Ana Ruiz\nInstructor: Dr. Kim Park\nTerm: Trimester 2")
        add_source(db, c, "Contact your instructor.\nTeaching assistant: Kim Smith\nOffice hours Friday 11:00-12:00")
        c.class_plan = [dict(number=2, day="2032-01-06", start="15:00", end="16:20", source_id=12)]
        db.commit()
    first, second, third = client.get("/course-directory").json()["items"]
    assert (first["instructor"], first["term"]) == ("张三", "2032年秋季学期")
    assert [s["day"] for s in first["weekly"]] == ["tue"]
    assert second["instructor"] is None and second["instructor_source"]["kind"] == "conflict"
    assert second["term"] == "Trimester 2"
    assert not third["instructor"] and not third["term"]
    assert third["slots"][0]["source"] == "reviewed" and not third["weekly"]


def test_schedule_uses_header_year_without_turning_office_hours_into_classes(client, database):
    _, sessions = database
    with sessions() as db:
        a, b = Course(name="History"), Course(name="Design")
        db.add_all([a, b])
        db.flush()
        add_source(db, a, """Spring 2031
Professor of Design Studies
Class meetings: Monday 11–1 pm
Office hours: Tuesday 2–4 pm
1 Jan 6 Introduction
2 Jan 13 Examples""")
        add_source(db, b, """Required for students who enrolled in Spring 2030
Teaching assistant: Sam Green
Time: Fridays 09:30–10:45 am
Consultation time: Friday 2–4 pm""", title="Course Outline")
        db.commit()
    history, design = client.get("/course-directory").json()["items"]
    assert history["instructor"] is None
    assert [s["start"] for s in history["slots"]] == ["2031-01-06T11:00:00", "2031-01-13T11:00:00"]
    assert history["slots"][0]["end"].endswith("13:00:00")
    assert not design["term"] and not design["instructor"]
    assert len(design["weekly"]) == 1 and design["weekly"][0]["start"] == "09:30:00"


@pytest.mark.parametrize("count", [0, 10, 100, 101])
def test_directory_batch(client, database, count):
    engine, sessions = database
    with sessions() as db:
        db.add(Course(name="TEST FIXTURE ignored", term="Verification only"))
        for i in range(count):
            course = Course(name=f"Section {i}")
            db.add(course)
            db.flush()
            add_source(db, course, "Instructor: Jo Lee\nSemester: Fall 2030\nLecture 1: 2030-10-02 11:00-12:00")
        db.commit()
    statements = []

    def record(*args):
        statements.append(args[2])

    event.listen(engine, "before_cursor_execute", record)
    try:
        res = client.get("/course-directory")
        assert res.status_code == 200
        page = res.json()
        assert len(statements) == (5 if count else 1)
        assert len(page["items"]) == min(count, 100)
        assert all(len(item["slots"]) == 1 and item["instructor"] == "Jo Lee" for item in page["items"])
        assert "Lecture 1:" not in res.text and "class_plan" not in res.text
        if count > 100:
            last = client.get("/course-directory", params={"after": page["next_after"]}).json()
            assert len(last["items"]) == 1 and last["items"][0]["id"] > page["next_after"]
            assert len(statements) == 10
    finally:
        event.remove(engine, "before_cursor_execute", record)
