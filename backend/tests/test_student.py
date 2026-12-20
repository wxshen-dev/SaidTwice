"""HTTP integration against isolated PostgreSQL. No Canvas or AI network calls."""

from uuid import uuid4

import pytest
from app.contracts.student import FeedbackCheck, Review
from app.core.errors import UseCaseError
from app.integrations import student
from app.persistence.checks import LessonCheck
from app.persistence.exam_paper import Run
from app.persistence.models import (
    AssessmentEvent,
    CanvasLink,
    CanvasRecord,
    LocalSetting,
)
from app.services import canvas_schedule, student_sources
from app.services.student import validate
from sqlalchemy import event, text

pytest_plugins = ("test_phase1",)


def record(cid, n, revision=1):
    return CanvasRecord(
        course_id=cid,
        student_id=17,
        assignment_id=n,
        revision=revision,
        digest=str(revision),
        payload={
            "workflow_state": "graded",
            "posted_at": "2026-09-01",
            "graded_at": "2026-09-01",
            "score": revision,
            "points_possible": 2,
            "attempts": [
                {"attempt": 1, "body": "My argument. learner@example.org", "files": []}
            ],
            "comments": [
                {"source": "grader", "comment": f"Evidence {revision}"},
                {"source": "other", "comment": "Private name"},
            ],
            "files": [],
            "rubric": {},
        },
    )


def add_work(db, cid, start, end):
    for n in range(start, end):
        db.add(
            AssessmentEvent(
                course_id=cid,
                title=f"Work {n}",
                origin="canvas_assignment",
                external_id=n,
                kind="assignment",
            )
        )
        db.add(record(cid, n))
    db.commit()


@pytest.fixture
def course(client, database, monkeypatch):
    cid = client.post("/courses", json={"name": "Music"}).json()["id"]
    monkeypatch.setattr(canvas_schedule, "credentials", lambda: "consent")
    with database[1]() as db:
        db.merge(LocalSetting(id=1, canvas_consent="consent"))
        db.add(
            CanvasLink(course_id=cid, external_course_id=9, record_consent="consent")
        )
        db.commit()
    return cid, f"/courses/{cid}/student-model"


def review(ref=1, feedback=None):
    pair = {"en": "Compare two performances", "zh": "比较两段演奏"}
    return Review.model_validate(
        {
            "feedback": feedback
            if feedback is not None
            else [{"ref": 1, "quote": "Evidence 1", "kind": "unclear", "gaps": []}],
            "skills": [
                {
                    "skill": pair,
                    "status": "developing",
                    "target": 4,
                    "shown": 2,
                    "expectation": pair,
                    "observation": pair,
                    "next_step": pair,
                    "concept": 0,
                    "refs": [ref],
                }
            ],
        }
    )


def request_for(client, url):
    item = client.get(url).json()["items"][0]["key"]
    selected = {"items": [item]}
    result = client.post(url + "/preview", json=selected)
    assert result.status_code == 200, result.text
    assert (
        "Private name" not in result.text and "learner@example.org" not in result.text
    )
    return {
        **selected,
        "permitted": True,
        "provider": "codex_cli",
        "digest": result.json()["digest"],
        "ticket": str(uuid4()),
    }


def test_read_preview_review_and_revisions(client, database, course, monkeypatch):
    cid, url = course
    engine, sessions = database
    other = client.post("/courses", json={"name": "Italian"}).json()["id"]
    second = f"/courses/{other}/student-model"
    assert client.get(url).json()["items"] == []
    with sessions() as db:
        add_work(db, cid, 1, 2)
    calls = []

    def infer(packet, usage):
        assert not engine.pool.checkedout()
        calls.append(packet)
        return review()

    monkeypatch.setattr(student, "infer", infer)
    body = request_for(client, url)
    assert (
        client.post(second + "/preview", json={"items": body["items"]}).status_code
        == 409
    )
    assert client.post(url, json={**body, "permitted": False}).status_code == 422
    assert client.post(url, json={**body, "digest": "x" * 64}).status_code == 409
    assert len(calls) == 0
    saved = client.post(url, json=body).json()["review"]
    assert saved["changed"] is False and len(calls) == 1
    assert client.post(url, json=body).status_code == 409 and len(calls) == 1
    path = f"/{body['ticket']}/sources"
    assert client.get(second + path).status_code == 404
    assert client.get(url + path).json()["1"]["feedback"] == "Evidence 1"
    with sessions() as db:
        db.add(record(cid, 1, 2))
        db.commit()
    desk = client.get(url).json()
    assert len(desk["items"]) == 1 and desk["items"][0]["score"] == 2
    assert (
        desk["review"]["changed"]
        and client.get(url + path).json()["1"]["feedback"] == "Evidence 1"
    )
    assert client.post(url, json={**body, "ticket": str(uuid4())}).status_code == 409
    monkeypatch.setattr(student, "infer", lambda *_: review(777))
    assert client.post(url, json=request_for(client, url)).status_code == 422
    assert client.get(url).json()["review"]["ticket"] == body["ticket"]


def test_changed_during_call(client, database, course, monkeypatch):
    cid, url = course
    with database[1]() as db:
        add_work(db, cid, 1, 2)

    def change(*_):
        with database[1]() as db:
            db.add(record(cid, 1, 2))
            db.commit()
        return review()

    monkeypatch.setattr(student, "infer", change)
    assert client.post(url, json=request_for(client, url)).status_code == 409
    assert client.get(url).json()["review"] is None


def gap(label):
    return {
        "skill": {"en": label, "zh": "演奏细节"},
        "observation": {"en": "Check " + label, "zh": "请检查这一点"},
        "next_step": {"en": "Try a new recording.", "zh": "听一段新的录音。"},
        "concept": 0,
    }


def test_separate_corrections_with_overall_and_item_feedback(
    client, database, course, monkeypatch
):
    cid, url = course
    with database[1]() as db:
        db.add(
            AssessmentEvent(
                course_id=cid,
                title="Recital",
                origin="canvas_assignment",
                external_id=3,
                kind="exam",
            )
        )
        work = record(cid, 3)
        work.payload["attempts"][0]["questions"] = [
            {
                "position": 7,
                "question_text": "Listen.",
                "response": {
                    "text": "My interpretation.",
                    "points": 5,
                    "more_comments": "<p>Good start.</p><p>Check <b>tempo</b> and key.</p>",
                },
                "points_possible": 5,
            },
            {
                "position": 8,
                "response": {
                    "text": "Different",
                    "more_comments": "See attached file.",
                },
            },
        ]
        work.payload["comments"].append(
            {"source": "grader", "attempt": 2, "comment": "Wrong attempt"}
        )
        work.payload["rubric"] = {"r": {"comments": "Revisit the ending."}}
        db.add(work)
        db.commit()
    feedback = [
        {"ref": 1, "quote": "Good start.", "kind": "praise", "gaps": []},
        {
            "ref": 1,
            "quote": "Check tempo and key.",
            "kind": "correction",
            "gaps": [gap("Tempo"), gap("Key")],
        },
        {"ref": 2, "quote": "See attached file.", "kind": "administrative", "gaps": []},
        {"ref": 3, "quote": "Evidence 1", "kind": "unclear", "gaps": []},
        {
            "ref": 3,
            "quote": "Revisit the ending.",
            "kind": "correction",
            "gaps": [gap("Ending")],
        },
    ]
    monkeypatch.setattr(student, "infer", lambda *_: review(feedback=feedback))
    saved = client.post(url, json=request_for(client, url)).json()["review"]
    assert len(saved["skills"]) == 1
    assert [
        (g["skill"]["en"], g["part"], g["refs"], g["paragraph"])
        for g in saved["corrections"]
    ] == [("Tempo", "7", [1], 1), ("Key", "7", [1], 1), ("Ending", "", [3], 1)]
    assert "Revisit the ending." not in str(saved)
    sources = client.get(url + f"/{saved['ticket']}/sources").json()
    assert len(sources) == 3 and "Wrong attempt" not in str(sources)
    assert sources["3"]["feedback"] == "Evidence 1\nRevisit the ending."
    assert client.get(url).json()["review"] == saved
    feedback.pop()
    assert client.post(url, json=request_for(client, url)).status_code == 422
    assert client.get(url).json()["review"] == saved


def test_feedback_cannot_borrow_another_source_or_disappear():
    packet = {
        "concepts": {},
        "records": {
            "1": {
                "kind": "canvas",
                "response": "My performance",
                "part": "2",
                "feedback": "Listen again.\r\n\r\nCheck intonation.",
            },
            "2": {"kind": "mock", "feedback": "AI only."},
            "3": {"kind": "practice"},
            "4": {"kind": "canvas", "part": "", "feedback": "  "},
        },
    }
    first = FeedbackCheck(ref=1, quote="Listen again.", kind="unclear", gaps=[])
    second = FeedbackCheck(
        ref=1, quote="Check intonation.", kind="correction", gaps=[gap("Intonation")]
    )
    for unexpected in [
        [],
        [first],
        [first, second, second],
        [first, second.model_copy(update={"gaps": []})],
        [first, second.model_copy(update={"kind": "praise"})],
        [first, second.model_copy(update={"quote": "My performance"})],
        [first, second.model_copy(update={"quote": "Invented"})],
        [
            first,
            second,
            FeedbackCheck(ref=2, quote="AI only.", kind="correction", gaps=[gap("AI")]),
        ],
        [
            first,
            second,
            FeedbackCheck(ref=3, quote="Listen again.", kind="unclear", gaps=[]),
        ],
        [
            first,
            second,
            FeedbackCheck(ref=99, quote="Listen again.", kind="unclear", gaps=[]),
        ],
    ]:
        with pytest.raises(UseCaseError):
            validate(review(feedback=unexpected), packet)
    valid = review(feedback=[first, second])
    assert validate(valid, packet)["corrections"][0]["paragraph"] == 2
    valid.feedback[1].gaps[0].concept = 403
    with pytest.raises(UseCaseError):
        validate(valid, packet)


def test_private_and_incomplete_work(client, database, course):
    cid, url = course
    with database[1]() as db:
        ex = AssessmentEvent(course_id=cid, title="Quiz", kind="exam")
        db.add(ex)
        db.flush()
        for demo, state in ((True, "graded"), (False, "paused"), (False, "graded")):
            db.add(
                Run(
                    ticket=uuid4(),
                    assessment_id=ex.id,
                    minutes=30,
                    count=1,
                    total=10,
                    state=state,
                    example=demo,
                    remaining_ms=0,
                    score=9 if state == "graded" else None,
                    body={},
                    evidence={},
                )
            )
        db.add(
            LessonCheck(
                course_id=cid, version="a", step=1, state={"run": {"help": True}}
            )
        )
        add_work(db, cid, 1, 2)
        db.get(CanvasLink, cid).record_consent = None
        db.commit()
    items = client.get(url).json()["items"]
    assert len(items) == 1 and items[0]["key"].startswith("mock-")


def test_counts(client, database, course):
    cid, url = course
    engine, sessions = database
    counts = []

    def count(*_):
        counts[-1] += 1

    for n in [10, 100]:
        with sessions() as db:
            add_work(db, cid, 1 if n == 10 else 11, n + 1)
        counts.append(0)
        event.listen(engine, "before_cursor_execute", count)
        try:
            rows = client.get(url).json()["items"]
            assert len(rows) == n
        finally:
            event.remove(engine, "before_cursor_execute", count)
    print("overview", counts)
    assert counts[0] == counts[1] <= 9
    with sessions() as db:
        db.execute(text("ANALYZE canvas_record, assessment_event"))
        # Do not print literal connection bindings. Plan the identical query with a test grant.
        sql = student_sources.released(cid).compile(
            engine, compile_kwargs={"literal_binds": True}
        )
        print(*db.scalars(text("EXPLAIN (ANALYZE,BUFFERS) " + str(sql))), sep="\n")


def test_actual_daily_check_evidence(client, database, monkeypatch):
    from test_lesson_checks import begin, choose, seed

    base, notes = seed(database)
    url = base.removesuffix("/checks") + "/student-model"
    send, first = begin(client, base)
    assert not client.get(url).json()["items"]
    send("answer", answer=choose(first["card"], notes[2].title))
    work = client.post(url + "/preview", json={"items": ["practice"]}).json()["packet"][
        "records"
    ]
    assert work["1"]["task"] == "definition" and not work["1"]["correct"]
    assert work["1"]["helped"] is False
    invalid = review(feedback=[])
    invalid.skills[0].shown = 4
    monkeypatch.setattr(student, "infer", lambda *_: invalid)
    assert client.post(url, json=request_for(client, url)).status_code == 422


def test_link_mock_results(client, database, course):
    from test_exam_papers import paper

    cid, url = course
    with database[1]() as db:
        exam = AssessmentEvent(course_id=cid, title="Recital", kind="exam")
        db.add(exam)
        db.flush()
        db.add(
            Run(
                assessment_id=exam.id,
                ticket=uuid4(),
                minutes=20,
                count=1,
                total=3,
                score=2,
                state="graded",
                remaining_ms=0,
                body=paper().model_dump(),
                evidence={},
                draft={"answers": {"1.1": "A student observation."}},
                report={
                    "1.1": {"scores": [2], "comment": {"en": "AI comment", "zh": "AI"}}
                },
            )
        )
        db.commit()
    identity = client.get(url).json()["items"][0]["key"]
    row = client.post(url + "/preview", json={"items": [identity]}).json()["packet"][
        "records"
    ]["1"]
    assert (row["kind"], row["score"], row["total"], row["feedback"]) == (
        "mock",
        2,
        3,
        "AI comment",
    )
    assert row["response"] == "A student observation."
