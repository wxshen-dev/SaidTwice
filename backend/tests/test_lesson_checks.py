"""Short checks in an isolated PostgreSQL database. No CLI or network access."""

import json
from datetime import date, timedelta
from uuid import uuid4

import test_phase1
from app.core.config import settings
from app.integrations import llm
from app.persistence.models import Course, KnowledgePoint, Material, SourcePassage
from app.services.checks import desk
from sqlalchemy import event

database = test_phase1.database
client = test_phase1.client


def seed(database, number=3):
    with database[1]() as db:
        course = Course(name="Synthetic · field notes")
        db.add(course)
        db.flush()
        material = Material(
            course_id=course.id,
            title="Notes",
            source_kind="manual_text",
            status="ready",
            content_sha256="0" * 64,
            storage_path=str(uuid4()),
            byte_size=50,
        )
        db.add(material)
        db.flush()
        source = SourcePassage(
            material_id=material.id,
            locator_kind="paragraph",
            locator_index=1,
            text="An observation differs from a proposed explanation.",
        )
        db.add(source)
        db.flush()
        notes = [
            KnowledgePoint(
                course_id=course.id,
                source_passage_id=source.id,
                title=f"Idea {i}",
                summary=f"Evidence for clue {i}.",
                reference_key=f"review:2026-10-01:{i}",
            )
            for i in range(number)
        ]
        db.add_all(notes)
        db.commit()
    return f"/courses/{course.id}/checks", notes


def begin(client, base, **kwargs):
    lesson = client.get(base).json()["lessons"][0]
    path = base + "/" + lesson["version"]
    step = lesson["step"]

    def send(action, **data):
        nonlocal step
        res = client.post(path, json=dict(action=action, step=step, **data))
        assert res.status_code == 200, res.text
        step += 1
        return res.json()

    return send, send("start", **kwargs)


def choose(card, term):
    return next(i for i, opt in enumerate(card["choices"]) if opt["en"] == term)


def test_wrong_choice_reorders_then_reviews(client, database, monkeypatch):
    base, notes = seed(database)
    other, _ = seed(database)
    send, first = begin(client, base)
    assert first["card"]["feedback"] is None
    assert "meaning" not in json.dumps(first["card"])
    key = first["lesson"]["version"]
    assert (
        client.post(base + "/" + key, json={"action": "next", "step": 0}).status_code
        == 409
    )
    assert (
        client.post(other + "/" + key, json={"action": "start", "step": 0}).status_code
        == 409
    )
    wrong = send("answer", answer=choose(first["card"], notes[2].title))
    assert wrong["card"]["feedback"]["next"] == "promoted"
    assert wrong["lesson"]["gaps"] == 1
    assert wrong["lesson"]["topics"][0]["levels"] == {"definition": "retry"}
    assert send("start")["card"] == wrong["card"]
    contrast = send("next")["card"]
    assert "clue 2" in contrast["question"]["en"] and contrast["size"] == 3
    send("answer", answer=choose(contrast, notes[2].title))
    assert client.get(base + "/levels").json()[str(notes[0].id)] == {
        "definition": "corrected"
    }
    assert client.get(other + "/levels").json() == {}

    class Tomorrow(date):
        @classmethod
        def today(cls):
            return date.today() + timedelta(days=1)

    monkeypatch.setattr(desk, "date", Tomorrow)
    assert client.get(base).json()["lessons"][0]["due"] == 1
    review = send("start")["card"]
    assert review["mode"] == "review" and review["kind"] == "match"
    match = [
        next(
            i for i, c in enumerate(review["clues"]) if "clue " + o["en"][-1] in c["en"]
        )
        for o in review["choices"]
    ]
    done = send("answer", answer=match)
    assert done["lesson"]["gaps"] == 0
    assert done["lesson"]["topics"][0]["levels"] == {"definition": "reviewed"}


def test_interest_and_skipping_and_hints(client, database):
    base, notes = seed(database)
    send, first = begin(client, base, interests={str(notes[2].id): 3})
    assert "clue 2" in first["card"]["question"]["en"]
    assert not client.get(base + "/levels").json()
    assert send("skip")["lesson"]["done"] == 0
    assert not client.get(base + "/levels").json()
    hint = send("sources")
    assert hint["refs"][0]["text"].startswith("An observation")
    assert hint["card"]["help"]
    answer = choose(hint["card"], notes[0].title)
    assert (
        send("answer", answer=answer)["lesson"]["topics"][0]["levels"]["definition"]
        == "help"
    )
    assert send("next", seconds=1800)["card"] is None
    assert send("start")["card"] is None


def test_batch_explicit_and_pinned(client, database, monkeypatch):
    base, _notes = seed(database)
    monkeypatch.setattr(settings, "study_cli_enabled", True)
    calls = []

    def generate(prompt, schema):
        data = json.loads(prompt.splitlines()[-1])
        calls.append(data)
        assert "Evidence for clue" in prompt and len(data["targets"]) == 3
        assert "interests" not in prompt and "answer_text" not in prompt
        assert database[0].pool.checkedout() == 0
        items = [
            {
                "node": x["node"],
                "level": "definition",
                "kind": "tf",
                "question": {"en": "Evidence?", "zh": "证据？"},
                "options": [],
                "truth": True,
                "feedback": {"en": "An observation.", "zh": "观察。"},
                "refs": [x["evidence"][0][0]],
            }
            for x in data["targets"]
        ]
        items[1]["refs"] = ["foreign"]
        return json.dumps({"items": items})

    monkeypatch.setattr(llm, "check_batch_json", generate)
    send, first = begin(client, base)
    payload = {
        "key": client.get(base).json()["batch"]["key"],
        "ticket": str(uuid4()),
        "provider": "codex_cli",
    }
    assert client.post(base + "/refill", json=payload).status_code == 422
    assert not calls
    payload["permitted"] = True
    assert client.post(base + "/refill", json=payload).json() == {"added": 2}
    assert send("start")["card"] == first["card"]
    assert client.get(base).json()["lessons"][0]["backups"] == 2
    assert client.post(base + "/refill", json=payload).status_code == 409
    assert len(calls) == 1


def test_no_retry_and_local_still_works(client, database, monkeypatch):
    base, _ = seed(database)
    calls = []

    def fail(*args):
        calls.append(1)
        raise llm.ProviderError("test")

    monkeypatch.setattr(settings, "study_cli_enabled", True)
    monkeypatch.setattr(llm, "check_batch_json", fail)
    payload = {
        "key": client.get(base).json()["batch"]["key"],
        "ticket": str(uuid4()),
        "provider": "codex_cli",
        "permitted": True,
    }
    assert client.post(base + "/refill", json=payload).status_code == 503
    assert client.post(base + "/refill", json=payload).status_code == 409
    assert calls == [1]
    send, _ = begin(client, base)
    result = send("answer", answer=None)
    assert result["card"]["feedback"]["next"] == "repair"
    assert send("next")["card"]["mode"] == "repair"


def test_empty_and_non_dated(client, database):
    course = client.post("/courses", json={"name": "New"}).json()["id"]
    assert not client.get(f"/courses/{course}/checks").json()["lessons"]
    base, notes = seed(database)
    with database[1]() as db:
        db.query(KnowledgePoint).filter_by(course_id=notes[0].course_id).update(
            {"reference_key": None}
        )
        db.commit()
    assert client.get(base).json()["lessons"][0]["day"] == "course"


def test_fixed_queries_and_plans(client, database):
    engine = database[0]
    counts = []
    for size in (10, 100):
        base, _notes = seed(database, size)
        statements = []

        def count(
            conn, cursor, statement, parameters, context, executemany, log=statements
        ):
            log.append((statement, parameters))

        event.listen(engine, "before_cursor_execute", count)
        try:
            lesson = client.get(base).json()["lessons"][0]
            initial = len(statements)
            assert len(lesson["topics"]) == size and lesson["total"] <= 14
            statements.clear()
            path = base + "/" + lesson["version"]
            assert (
                client.post(path, json={"action": "start", "step": 0}).status_code
                == 200
            )
            move = len(statements)
            statements.clear()
            assert client.get(base).json()["lessons"][0]["active"]
            counts.append((initial, move, len(statements)))
        finally:
            event.remove(engine, "before_cursor_execute", count)
        if size == 100:
            with engine.connect() as db:
                for sql, args in statements:
                    plan = (
                        db.exec_driver_sql("EXPLAIN (ANALYZE,BUFFERS) " + sql, args)
                        .scalars()
                        .all()
                    )
                    print(plan[0], plan[1].strip(), plan[-1])
    print("cold, move, warm", counts)
    assert counts[0] == counts[1] and max(counts[0]) <= 8
