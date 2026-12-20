"""Synthetic PostgreSQL courses and a provider double. No account, network or model."""

import json
from uuid import uuid4

import pytest
import test_phase1
from app.contracts.office_hours import Paragraph
from app.core.config import settings
from app.integrations import office_codex as provider
from app.persistence.models import Course, KnowledgePoint, Material, SourcePassage
from app.persistence.office_hours import CONCEPTS, MATERIALS, VERSION
from app.services.office_hours.session import window
from sqlalchemy import event, text

client = test_phase1.client
database = test_phase1.database


@pytest.fixture(autouse=True)
def calls(monkeypatch):
    prompts = []

    class Stub:
        effort = model = "stub"

        def __init__(self, cancel, root):
            self.proc = self
            self.cancel = cancel

        def poll(self):
            return None

        def start(self):
            pass

        def stamp(self, name):
            pass

        def close(self):
            pass

        def check(self):
            if self.cancel.is_set():
                raise provider.Problem("cancel")

        def run(self, prompt, ids, emit):
            data = json.loads(prompt.rsplit("\n\n", 1)[-1])
            prompts.append(data)
            tag = "missing" if data["question"] == "wrong" else next(iter(ids))
            body = json.dumps(
                {
                    "paragraphs": [
                        {
                            "kind": "class",
                            "heading": "",
                            "text": "Try changing one condition.",
                            "sources": [tag],
                        }
                    ],
                    "suggestions": ["What changes?"],
                    "title": "Testing an explanation",
                    "learning": {
                        "focus": "comparison",
                        "approach": "contrast",
                        "open": "which condition?",
                    },
                }
            )
            paragraphs = provider.draft_parts(body, ids)
            if paragraphs:
                emit({"type": "parts", "paragraphs": paragraphs})
            return provider.parse(body, ids)

    window.discard()
    monkeypatch.setattr(provider, "Client", Stub)
    monkeypatch.setattr(settings, "study_cli_enabled", True)
    yield prompts
    window.discard()


def create(database, n=1, *, graph=False):
    with database[1]() as db:
        course = Course(name="Synthetic reading group")
        db.add(course)
        db.flush()
        docs = [
            Material(
                course_id=course.id,
                source_kind="manual_text",
                status="ready",
                title=f"Reading notes {i}",
                storage_path=f"{course.id}/synthetic-{i}.txt",
                content_sha256="a" * 64,
                byte_size=120,
            )
            for i in range(n)
        ]
        db.add_all(docs)
        db.flush()
        passages = [
            SourcePassage(
                material_id=m.id,
                locator_kind="paragraph",
                locator_index=1,
                text=f"Sample {m.id}. A controlled comparison changes one condition at a time to distinguish competing explanations.",
            )
            for m in docs
        ]
        db.add_all(passages)
        db.flush()
        if graph:
            db.add_all(
                [
                    KnowledgePoint(
                        course_id=course.id,
                        source_passage_id=p.id,
                        title=f"Controlled comparison {p.id}",
                        summary="Changing one condition.",
                    )
                    for p in passages
                ]
            )
        db.commit()
        return course.id, f"/courses/{course.id}/office-hours"


def payload(**kwargs):
    return {
        "authorization": "OpenAI via Codex CLI · one request",
        "ticket": uuid4().hex,
        "language": "en",
        "question": "How does a controlled comparison work?",
        **kwargs,
    }


def stream(client, url, body):
    response = client.post(url + "/ask", json=body)
    assert response.status_code == 200, response.text
    return [json.loads(line) for line in response.iter_lines()]


def test_incremental_selection_restore_and_scope(database, client, calls):
    cid, url = create(database)
    _, other = create(database)
    sid = client.get(url + "/sources").json()["items"][0]["id"]
    body = payload(pinned=sid)
    first = stream(client, url, body)
    assert [e["type"] for e in first] == [
        "ready",
        "sources",
        "connected",
        "parts",
        "done",
    ], first
    done = first[-1]
    # Notes are not evidence of classroom speech.
    assert done["answer"]["paragraphs"][0]["kind"] == "explain"
    assert done["profile"]["sentSources"] == [sid]
    assert client.post(url + "/ask", json=body).status_code == 409
    history = [
        {
            "question": body["question"],
            "response": done["historyText"],
            "refs": [sid],
            "topics": first[1]["topics"],
            "note": done["answer"]["learning"],
            "cited": [sid],
            "course": cid,
        }
    ]
    follow = payload(
        question="Why just one?",
        history=history,
        key=done["nextKey"],
        focus="one condition",
        focus_refs=[sid],
    )
    assert (
        stream(client, other, {**follow, "ticket": uuid4().hex})[-1]["code"]
        == "invalid"
    )
    assert stream(client, other, payload(pinned=sid))[-1]["code"] == "invalid"
    second = stream(client, url, follow)[-1]
    assert second["type"] == "done", second
    assert second["profile"]["reuse"] and second["profile"]["reusedSources"] == [sid]
    assert calls[1]["learning"] == [history[0]["note"]]
    assert calls[1]["focus"] == "one condition" and "earlier_turns" not in calls[1]
    assert calls[1]["excerpts"] == [{"id": "S" + sid, "reuse": True}]
    window.discard()
    restored = stream(client, url, {**follow, "ticket": uuid4().hex})[-1]
    assert (
        restored["profile"]["restored"]
        and calls[-1]["earlier_turns"][0]["response"] == done["historyText"]
    )
    assert "excerpt" in calls[-1]["excerpts"][0]
    assert len(calls) == 3


def test_no_generation_without_permission_or_relevant_material(
    database, client, calls, monkeypatch
):
    _, empty = create(database, 0)
    assert client.get(empty).json()["available"] == 0
    assert stream(client, empty, payload())[-1]["code"] == "no_match"
    _, url = create(database)
    assert client.post(url + "/ask", json=payload(authorization="")).status_code == 422
    assert (
        client.post(
            url + "/ask", json=payload(), headers={"sec-fetch-site": "cross-site"}
        ).status_code
        == 403
    )
    assert client.get("/courses/2147483647/office-hours").status_code == 404
    monkeypatch.setattr(settings, "study_cli_enabled", False)
    assert client.post(url + "/ask", json=payload()).status_code == 403
    assert not calls


def test_wrong_id_never_displayed_and_no_retry(database, client, calls):
    _, url = create(database)
    sid = client.get(url + "/sources").json()["items"][0]["id"]
    answer = stream(client, url, payload(question="wrong", pinned=sid))
    assert answer[-1] == {"type": "error", "code": "citation"}
    assert not any(v["type"] == "parts" for v in answer)
    assert len(calls) == 1 and window.slot is None


@pytest.mark.parametrize("size", [10, 100])
def test_bounded_reads_and_edited_passages(database, client, size):
    cid, url = create(database, size, graph=True)
    engine, sessions = database
    sql = []

    def track(conn, cursor, statement, params, context, many):
        sql.append(statement)

    event.listen(engine, "before_cursor_execute", track)
    try:
        listing = client.get(url + "/sources").json()
        assert listing["total"] == size and len(listing["items"]) == min(12, size)
        assert len(sql) == 3
        sql.clear()
        assert client.get(url).json()["available"] == size
        assert len(sql) == 1
        sql.clear()
        assert (
            stream(client, url, payload(pinned=listing["items"][0]["id"]))[-1]["type"]
            == "done"
        )
        assert len(sql) == 1
    finally:
        event.remove(engine, "before_cursor_execute", track)
    with sessions() as db:
        for stmt in [VERSION, MATERIALS, CONCEPTS]:
            plan = db.execute(
                text("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) " + stmt.text), {"cid": cid}
            ).scalar()[0]
            root = plan["Plan"]
            print(
                size,
                root["Node Type"],
                root["Actual Rows"],
                root["Actual Loops"],
                root["Shared Hit Blocks"],
                root["Shared Read Blocks"],
                plan["Execution Time"],
            )
        db.query(SourcePassage).update(
            {"text": "A different passage about frost and weather patterns."}
        )
        db.commit()
    assert client.get(url + "/sources?q=comparison").json()["total"] == 0
    assert client.get(url + "/sources?q=weather").json()["total"] == size


def test_long_conversation_and_changed_source(database, client, calls):
    cid, url = create(database)
    history = []
    key = None
    pinned = client.get(url + "/sources").json()["items"][0]["id"]
    for i in range(8):
        if i == 6:
            with database[1]() as db:
                db.query(SourcePassage).update(
                    {
                        "text": "Revised source. Compare two otherwise similar conditions."
                    }
                )
                db.commit()
        previous = history if len(history) <= 5 else [history[0], *history[-4:]]
        body = payload(
            question="What happens next? " + str(i),
            history=previous,
            key=key,
            pinned=pinned,
        )
        result = stream(client, url, body)[-1]
        assert result["type"] == "done", result
        assert result["profile"]["depth"] == i + 1
        assert ("excerpt" in calls[-1]["excerpts"][0]) == (i in (0, 6))
        assert len(calls[-1].get("learning", [])) == min(3, i)
        key = result["nextKey"]
        history.append(
            {
                "course": cid,
                "refs": [pinned],
                "topics": [],
                "cited": [pinned],
                "question": body["question"],
                "response": result["historyText"],
                "note": result["answer"]["learning"],
            }
        )
    assert len(calls) == 8
    new_topic = stream(client, url, payload(pinned=pinned))[-1]
    assert new_topic["profile"]["depth"] == 1 and "learning" not in calls[-1]


def test_source_category_mismatch_and_uncited_example():
    ids = provider.Sources()
    ids["Sa"] = "a"
    ids.types["Sa"] = "reading"
    for kind, expected in (
        ("reading", "reading"),
        ("class", "explain"),
        ("method", "method"),
        ("example", "example"),
    ):
        p = Paragraph(kind=kind, text="Synthetic claim.", heading="", sources=["Sa"])
        provider.check_kind(p, ids)
        assert p.kind == expected
        assert p.sources == ([] if kind in ("example", "method") else ["Sa"])
