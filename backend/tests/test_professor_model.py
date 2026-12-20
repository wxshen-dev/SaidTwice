"""Real PostgreSQL and HTTP. Fake only the external model."""

import hashlib
import json
from uuid import uuid4
from zipfile import ZipFile

import pytest
import test_phase1
from app.contracts.professor import Profile
from app.core.config import settings
from app.integrations import llm
from app.persistence.models import Material, SourcePassage
from app.services import professor_model as model
from app.services import professor_sources as sources
from sqlalchemy import event

database = test_phase1.database
client = test_phase1.client


def answer(ref=1):
    text = {"en": "Compare two performances", "zh": "对照两种演奏"}
    item = {"summary": text, "refs": [ref]}
    report = dict.fromkeys(
        ("priority", "depth", "assessment", "grading", "reasoning"), item
    )
    report["source_use"] = [{"role": "supports", "reason": text, "refs": [ref]}]
    report["standards"] = [
        {
            "skill": text,
            "actions": [
                {
                    "context": text,
                    "demonstrate": text,
                    "boundary": text,
                    "basis": "inferred",
                    "scope_quote": "",
                    "refs": [ref],
                }
            ],
        }
    ]
    return json.dumps(report)


def test_fresh_course_no_graph_consent_replay_and_failure(
    client, database, tmp_path, monkeypatch
):
    monkeypatch.setattr("app.services.materials.DATA_ROOT", tmp_path)
    monkeypatch.setattr(settings, "study_cli_enabled", True)
    cid, other = (
        client.post("/courses", json={"name": name}).json()["id"]
        for name in ["Music", "Cooking"]
    )
    url = f"/courses/{cid}/professor-model"
    another = f"/courses/{other}/professor-model"
    mid = client.post(
        f"/courses/{cid}/materials/text",
        json={"title": "Performance", "text": "Listen to both performances."},
    ).json()["id"]
    calls = []

    def fake(prompt, schema):
        calls.append(prompt)
        assert "Listen to both performances" in prompt
        assert "Compare two performances" not in prompt
        return answer() if len(calls) == 1 else answer(9999)

    monkeypatch.setattr(llm, "check_batch_json", fake)
    payload = {
        "ticket": str(uuid4()),
        "materials": {str(mid): "class"},
        "permitted": True,
        "provider": "codex_cli",
    }
    assert client.get(url).json() is None
    assert client.post(url, json={**payload, "permitted": False}).status_code == 422
    assert not client.post(another, json=payload).is_success
    assert not calls
    result = client.post(url, json=payload)
    assert result.is_success, result.text
    assert result.json()["coverage"] == {"class": 1}
    assert "Listen to both" not in result.text
    assert client.post(url, json=payload).status_code == 409
    assert len(calls) == 1
    path = f"/{payload['ticket']}/sources"
    assert client.get(another + path).status_code == 404
    assert client.get(url + path).json()["1"]["quote"] == "Listen to both performances."
    assert not client.post(url, json={**payload, "ticket": str(uuid4())}).is_success
    assert len(calls) == 2
    assert client.get(url).json() == result.json()
    with database[1]() as db:
        db.get(Material, mid).is_current = False
        db.commit()
    assert client.get(url).json()["stale"]
    assert not client.get(url + path).json()["1"]["current"]


def test_actions_have_independent_task_scopes(client, database, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "study_cli_enabled", True)
    monkeypatch.setattr("app.services.materials.DATA_ROOT", tmp_path)
    cid = client.post("/courses", json={"name": "Studio"}).json()["id"]
    root = f"/courses/{cid}"
    selected = {}
    for role, title, body in [
        ("syllabus", "Course guide", "For the first critique present one sketch."),
        ("assignment", "Final portfolio", "Justify your choices."),
        ("class", "Lecture", "Try an alternative material."),
        ("sample", "Prior task", "Compare two techniques."),
        ("reading", "Article", "A technique can change the result."),
    ]:
        mid = client.post(
            root + "/materials/text", json={"title": title, "text": body}
        ).json()["id"]
        selected[mid] = role

    report = json.loads(answer())
    review = report["source_use"][0]
    report["source_use"] = [dict(review, refs=[i]) for i in range(1, 6)]
    standard = report["standards"][0]
    base = standard["actions"][0]

    def action(basis, context, refs, quote=""):
        return dict(
            base,
            basis=basis,
            context={"en": context, "zh": context},
            scope_quote=quote,
            refs=refs,
        )

    actions = [
        action("stated", "First critique", [1], "first critique"),
        action("stated", "Final portfolio", [2], "Final portfolio"),
        action("classroom", "Studio demo", [3]),
        action("historical", "Earlier comparison", [4], "Compare two techniques"),
        action("inferred", "Evaluate materials", [2, 3, 5]),
        action("practice", "New exercise", [3]),
        action("uncertain", "Extent unknown", [5]),
    ]
    standard["actions"] = actions

    def fake(prompt, schema):
        assert schema["$defs"]["Standard"]["required"] == ["skill", "actions"]
        assert "narrowest" in prompt
        return json.dumps(report)

    monkeypatch.setattr(llm, "check_batch_json", fake)
    url = root + "/professor-model"

    def generate():
        return client.post(
            url,
            json={
                "ticket": str(uuid4()),
                "materials": selected,
                "provider": "codex_cli",
                "permitted": True,
            },
        )

    saved = generate().json()
    assert saved["profile"]["standards"][0]["actions"] == actions
    for invalid in [
        action("stated", "Whole course", [1], "Course guide"),
        action("stated", "All submissions", [1], "all submissions"),
        action("stated", "Misapplied rule", [1, 2], "first critique"),
        action("stated", "Past to current", [4], "Compare two techniques"),
        action("stated", "Paper to requirement", [5], "Article"),
        action("stated", "Demo to requirement", [3], "Lecture"),
        action("historical", "Wrong task", [2], "Final portfolio"),
        action("classroom", "Wrong class", [4]),
        action("inferred", "Unverified", [999]),
        action("stated", "No source", []),
    ]:
        standard["actions"] = [invalid]
        assert not generate().is_success
    database[0].dispose()
    assert client.get(url).json() == saved


def test_word_sample_and_local_paragraph_filter(
    client, database, monkeypatch, tmp_path
):
    monkeypatch.setattr(sources, "DATA_ROOT", tmp_path)
    cid = client.post("/courses", json={"name": "Music"}).json()["id"]
    path = tmp_path / str(cid) / "sample.docx"
    path.parent.mkdir()
    with ZipFile(path, "w") as z:
        z.writestr(
            "word/document.xml",
            '<w:body xmlns:w="urn:test"><w:p><w:t>Cover</w:t></w:p><w:p><w:t>Compare both performances.</w:t></w:p></w:body>',
        )
    with database[1]() as db:
        row = Material(
            course_id=cid,
            source_kind="attachment",
            title="Earlier assignment",
            status="saved",
            storage_path=path.relative_to(tmp_path).as_posix(),
            byte_size=path.stat().st_size,
            content_sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
        )
        db.add(row)
        db.commit()
        mid = row.id
        assert sources.catalog(db, cid, 0)["items"][0]["id"] == mid
        _, docs, anchors = sources.prepare(
            db, cid, {mid: "sample"}, positions={mid: {2}}
        )
        assert not db.in_transaction()
        assert docs[0]["parts"] == [[1, "paragraph 2", "Compare both performances."]]
        assert anchors[1]["kind"] == "sample" and anchors[1]["id"] is None


@pytest.mark.parametrize("count", [10, 100])
def test_batched_source_and_summary_budget(client, database, count):
    cid = client.post("/courses", json={"name": "Music"}).json()["id"]
    engine, sessions = database
    ticket = uuid4()
    with sessions() as db:
        m = Material(
            course_id=cid,
            source_kind="manual_text",
            title="Rhythm",
            status="ready",
            storage_path="test.txt",
            byte_size=70,
            content_sha256="1" * 64,
        )
        db.add(m)
        db.flush()
        db.add_all(
            [
                SourcePassage(
                    material_id=m.id,
                    locator_kind="paragraph",
                    locator_index=i + 1,
                    text="Accent " + str(i),
                )
                for i in range(count)
            ]
        )
        db.commit()
        selected = {m.id: "class"}
        logs = []

        def collect(*args):
            logs.append(args[2])

        event.listen(engine, "before_cursor_execute", collect)
        try:
            materials, inputs, anchors = sources.prepare(db, cid, selected)
            assert len(logs) == 3 and len(anchors) == count
            assert len(json.dumps(inputs, ensure_ascii=False)) <= sources.BUDGET
            logs.clear()
            model.claim(db, cid, ticket)
            profile = Profile.model_validate_json(answer())
            profile.depth.refs = list(anchors)
            model.publish(db, cid, ticket, profile, selected, materials, anchors)
            assert len(logs) == 3
            logs.clear()
            assert model.latest(db, cid)["ticket"] == ticket and len(logs) == 3
            logs.clear()
            assert len(model.evidence(db, cid, ticket)) == count and len(logs) == 2
        finally:
            event.remove(engine, "before_cursor_execute", collect)
        db.connection().exec_driver_sql("ANALYZE material, source_passage")
        for stmt in (model.report_query(cid), sources.passage_query(cid, selected)):
            query = stmt.compile(engine, compile_kwargs={"render_postcompile": True})
            print(
                *db.connection()
                .exec_driver_sql(
                    "EXPLAIN (ANALYZE,BUFFERS) " + str(query), query.params
                )
                .scalars(),
                sep="\n",
            )
