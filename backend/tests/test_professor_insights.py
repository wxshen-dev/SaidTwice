"""Exercise the same Knowledge preview and confirmation used by the browser."""

import json

import pytest
import test_phase1
from app.contracts.study_ai import TeachingInsight
from app.core.config import settings
from app.integrations import llm
from app.persistence.models import KnowledgePoint, Material, SourcePassage
from app.services import insights
from sqlalchemy import event, select
from test_study_ai import consent, fixture_response

database = test_phase1.database
client = test_phase1.client


def topic(pid, name, quote="Sample selection."):
    pair = {"en": name, "zh": "解释选择"}
    return {
        "node": name,
        "title": pair,
        "facet": "depth",
        "scope": "class",
        "expectation": pair,
        "check": pair,
        "limit": pair,
        "citations": [{"passage": pid, "kind": "class", "quote": quote}],
    }


def setup(client):
    cid = client.post("/courses", json={"name": "Design"}).json()["id"]
    base = f"/courses/{cid}"
    mid = client.post(
        base + "/materials/text", json={"title": "Notes", "text": "Sample selection."}
    ).json()["id"]
    return base, cid, mid


def test_knowledge_publishes_only_after_confirmation_and_preserves_corrections(
    client, database, monkeypatch, tmp_path
):
    monkeypatch.setattr("app.services.materials.DATA_ROOT", tmp_path)
    monkeypatch.setattr(settings, "study_cli_enabled", True)
    base, _, mid = setup(client)
    other, _, _ = setup(client)
    url = base + "/insights"
    generation = []

    def answer(*args, **kwargs):
        data = json.loads(fixture_response(*args, **kwargs))
        pid = data["nodes"][0]["refs"][0]
        generation.append(pid)
        data["insights"] = [
            topic(pid, "Sampling")
            | {"check": {"en": str(len(generation)), "zh": "核对"}},
            topic(pid, "External validity", "Fabricated cue"),
            topic(pid, "Unknown"),
        ]
        return json.dumps(data)

    monkeypatch.setattr(llm, "_run_cli_json", answer)

    def preview():
        response = client.post(
            base + "/map-review", json=dict(**consent, materials=[mid])
        )
        assert response.status_code == 200, response.text
        data = response.json()
        assert len(data["draft"]["insights"]) == 1
        return {"token": data["token"]}

    token = preview()
    assert client.get(url).json()["items"] == []
    assert client.post(base + "/map-review/apply", json=token).is_success
    item = client.get(url + "?search=解释").json()["items"][0]
    assert client.get(url, params={"search": "sample Selection"}).json()["items"] == [
        item
    ]
    assert not client.get(url, params={"search": "%"}).json()["items"]
    assert not item["changed"]
    assert not client.get(url + "?facet=priority").json()["items"]
    path = f"/insights/{item['id']}"
    note = {"decision": "disputed", "note": "Check the original lecture."}
    assert client.put(base + path + "/review", json=note).is_success
    assert client.get(other + path).status_code == 404
    assert client.put(other + path + "/review", json=note).status_code == 404
    assert client.post(base + "/map-review/apply", json=preview()).is_success
    detail = client.get(base + path).json()
    assert detail["note"] == note["note"] and detail["decision"] == "disputed"
    assert detail["previous"]["check"]["en"] == "1" and detail["check"]["en"] == "2"
    assert len(generation) == 2
    with database[1]() as db:
        point = db.get(KnowledgePoint, item["concept_id"])
        assert (point.assessment_scope, point.evidence_level) == ("unknown", "E0")
        db.get(Material, mid).is_current = False
        db.commit()
    assert not client.get(base + path).json()["citations"][0]["current"]


def test_course_pattern_and_two_tasks_stay_distinct(
    client, database, tmp_path, monkeypatch
):
    monkeypatch.setattr("app.services.materials.DATA_ROOT", tmp_path)
    base, cid, mid = setup(client)
    second = client.post(
        base + "/materials/text",
        json={"title": "Another task", "text": "Sample selection."},
    ).json()["id"]
    with database[1]() as db:
        passages = list(
            db.scalars(
                select(SourcePassage.id).where(
                    SourcePassage.material_id.in_([mid, second])
                )
            )
        )
        point = KnowledgePoint(
            title="Sample",
            summary="Recruitment",
            course_id=cid,
            source_passage_id=passages[0],
        )
        db.add(point)
        db.flush()
        drafts = [
            TeachingInsight.model_validate(
                topic(pid, "Sample") | {"scope": "assignment"}
            )
            for pid in passages
        ]
        drafts.append(drafts[0].model_copy(update={"scope": "course"}))
        ids = {point.title: point.id}
        insights.publish(db, cid, drafts, ids)
        insights.publish(db, cid, drafts, ids)
        db.commit()
    items = client.get(base + "/insights", params={"concept": ids["Sample"]}).json()[
        "items"
    ]
    assert [item["scope"] for item in items] == ["course", "assignment", "assignment"]
    assert not any(item["changed"] for item in items)


@pytest.mark.parametrize("count", [10, 100])
def test_insight_query_budget(client, database, count, tmp_path, monkeypatch):
    monkeypatch.setattr("app.services.materials.DATA_ROOT", tmp_path)
    base, cid, mid = setup(client)
    engine, sessions = database
    with sessions() as db:
        pid = db.scalar(
            select(SourcePassage.id).where(SourcePassage.material_id == mid)
        )
        points = [
            KnowledgePoint(
                title=f"Item {i}", summary="A", course_id=cid, source_passage_id=pid
            )
            for i in range(count)
        ]
        db.add_all(points)
        db.flush()
        drafts = [TeachingInsight.model_validate(topic(pid, p.title)) for p in points]
        insights.publish(db, cid, drafts, {p.title: p.id for p in points})
        db.commit()
        db.connection().exec_driver_sql("ANALYZE professor_insight, knowledge_point")
        for term in ("", "Selection"):
            query = insights.listing(cid, search=term).compile(engine)
            plan = db.connection().exec_driver_sql(
                "EXPLAIN (ANALYZE,BUFFERS) " + str(query), query.params
            )
            print(*plan.scalars(), sep="\n")
    statements = []

    def log(*args):
        statements.append(args[2])

    event.listen(engine, "before_cursor_execute", log)
    try:
        items = client.get(base + "/insights").json()["items"]
        assert len(items) == count and len(statements) == 2
        statements.clear()
        assert client.get(base + "/insights?search=Selection").json()["items"] == items
        assert len(statements) == 2
        statements.clear()
        detail = base + "/insights/" + str(items[0]["id"])
        assert (
            client.get(detail).json()["citations"][0]["material"] == mid
            and len(statements) == 2
        )
        statements.clear()
        assert client.put(
            detail + "/review", json={"decision": "useful", "note": ""}
        ).is_success
        assert len(statements) == 1
    finally:
        event.remove(engine, "before_cursor_execute", log)
