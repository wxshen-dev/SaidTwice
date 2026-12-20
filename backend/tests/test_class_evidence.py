"""One map request, one independent synthesis. Only the remote CLI is simulated."""

import json
from uuid import uuid4

import pytest
import test_phase1
from app.core.config import settings
from app.integrations import llm
from app.persistence.insights import ClassEvidence
from app.persistence.models import Material, SourcePassage
from app.services import class_evidence, professor_sources
from sqlalchemy import event, select
from test_professor_model import answer
from test_study_ai import consent, fixture_response

client = test_phase1.client
database = test_phase1.database


def trace(question, **extra):
    return {
        "explanation": [],
        "question": [question],
        "feedback": [],
        "emphasis": [],
        "assessment": [],
        "qualification": [],
        "unresolved": [],
        **extra,
    }


def setup(client, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "study_cli_enabled", True)
    monkeypatch.setattr("app.services.materials.DATA_ROOT", tmp_path)
    cid = client.post("/courses", json={"name": "Orchestration"}).json()["id"]
    root = f"/courses/{cid}"

    def add(title, text):
        return client.post(
            root + "/materials/text", json={"title": title, "text": text}
        ).json()["id"]

    task = add("Assignment", "Describe the change of tempo.")
    lesson = add(
        "Class",
        "Unrelated preamble.\n\nWhy did the tempo change?\n\nExplain the contrast.",
    )
    return cid, root, task, lesson


def test_confirm_remap_and_invalidate(client, database, tmp_path, monkeypatch):
    cid, root, task, lesson = setup(client, tmp_path, monkeypatch)
    url = root + "/professor-model"
    calls = []

    def draft(prompt, schema, *args, **kwargs):
        calls.append("map")
        assert "teaching" in schema["required"]
        data = json.loads(fixture_response(prompt, schema, *args, **kwargs))
        ids = list(map(int, json.loads(prompt.split("\n", 1)[1])))
        data["teaching"] = [trace(ids[1], emphasis=[ids[2]])]
        return json.dumps(data)

    def inspect(prompt, schema):
        calls.append("profile")
        task_doc, lesson_doc = json.loads(prompt.rsplit("\n", 1)[1])
        assert "teaching" not in task_doc
        assert lesson_doc["teaching"] == [{"question": [2], "emphasis": [3]}]
        assert "Unrelated preamble" not in prompt
        assert "Why did the tempo change?" in prompt
        assert "Explain the contrast." in prompt
        data = json.loads(answer(2))
        data["source_use"].append({**data["source_use"][0], "refs": [1]})
        return json.dumps(data)

    monkeypatch.setattr(llm, "_run_cli_json", draft)
    monkeypatch.setattr(llm, "check_batch_json", inspect)
    preview = client.post(
        root + "/map-review", json=dict(**consent, materials=[lesson])
    ).json()
    assert not any(
        row["has_teaching"] for row in client.get(url + "/materials").json()["items"]
    )
    assert client.get(root + "/map-review").json()["token"] == preview["token"]
    applied = client.post(root + "/map-review/apply", json={"token": preview["token"]})
    assert applied.is_success, applied.text
    assert [
        row["id"]
        for row in client.get(url + "/materials").json()["items"]
        if row["has_teaching"]
    ] == [lesson]
    assert client.get(url).json() is None
    request = dict(
        **consent, ticket=str(uuid4()), materials={task: "assignment", lesson: "class"}
    )
    response = client.post(url, json=request)
    assert response.is_success, response.text
    assert response.json()["reused"] == 1 and not response.json()["stale"]
    database[0].dispose()
    assert client.get(url).json() == response.json()
    assert calls == ["map", "profile"]
    evidence = client.get(url + "/" + request["ticket"] + "/sources").json()
    assert evidence["2"]["material"] == lesson and evidence["1"]["material"] == task
    assert evidence["2"]["teaching_roles"] == ["question"]
    with database[1]() as db:
        for role in ("reading", "other"):
            _, docs, _ = professor_sources.prepare(db, cid, {lesson: role})
            assert "teaching" not in docs[0] and len(docs[0]["parts"]) == 3
        _, docs, _ = professor_sources.prepare(
            db, cid, {lesson: "class"}, positions={lesson: {3}}
        )
        assert docs[0]["teaching"] == [{"unresolved": [1]}]
        assert docs[0]["parts"][0][2] == ""
        assert not db.in_transaction()
        db.get(ClassEvidence, lesson).rules += 1
        db.commit()
        assert client.get(url).json()["stale"]
        _, docs, _ = professor_sources.prepare(db, cid, {lesson: "class"})
        assert "teaching" not in docs[0] and len(docs[0]["parts"]) == 3
        db.get(ClassEvidence, lesson).rules = class_evidence.RULES
        db.get(Material, lesson).content_sha256 = "0" * 64
        db.commit()
        assert not any(
            row["has_teaching"]
            for row in client.get(url + "/materials").json()["items"]
        )
        assert client.get(url).json()["stale"]
    assert calls == ["map", "profile"]


def test_reject_mixed_sources_stale_preview_missing_or_duplicate_reviews(
    client, database, tmp_path, monkeypatch
):
    _, root, task, lesson = setup(client, tmp_path, monkeypatch)
    bad = True

    def draft(prompt, schema, *args, **kwargs):
        data = json.loads(fixture_response(prompt, schema, *args, **kwargs))
        ids = list(map(int, json.loads(prompt.split("\n", 1)[1])))
        data["teaching"] = [trace(ids[-1], explanation=[ids[0] if bad else ids[-2]])]
        return json.dumps(data)

    monkeypatch.setattr(llm, "_run_cli_json", draft)
    url = root + "/map-review"
    payload = dict(**consent, materials=[task, lesson])
    assert not client.post(url, json=payload).is_success
    bad = False
    preview = client.post(url, json=payload).json()
    with database[1]() as db:
        db.get(Material, lesson).content_sha256 = "1" * 64
        db.commit()
    assert (
        client.post(url + "/apply", json={"token": preview["token"]}).status_code == 409
    )
    with database[1]() as db:
        assert not db.scalar(select(ClassEvidence))
    url = root + "/professor-model"
    for refs in ([], [1], [1, 2], [999]):
        data = json.loads(answer())
        if refs:
            data["source_use"].append({**data["source_use"][0], "refs": refs})
        monkeypatch.setattr(
            llm, "check_batch_json", lambda *_, output=data: json.dumps(output)
        )
        response = client.post(
            url,
            json=dict(
                **consent,
                ticket=str(uuid4()),
                materials={task: "assignment", lesson: "class"},
            ),
        )
        assert not response.is_success
        assert client.get(url).json() is None


def test_unresolved_remarks_stay_local_and_cannot_be_published(
    client, database, tmp_path, monkeypatch
):
    _, root, _, lesson = setup(client, tmp_path, monkeypatch)
    url = root + "/professor-model"
    observed = []

    def draft(prompt, schema, *args, **kw):
        assert "unresolved" in schema["$defs"]["TeachingTrace"]["required"]
        data = json.loads(fixture_response(prompt, schema, *args, **kw))
        a, b, c = map(int, json.loads(prompt.split("\n", 1)[1]))
        data["teaching"] = [
            trace(a, assessment=[a], unresolved=[a]),
            trace(b, qualification=[c]),
        ]
        data["cues"][0].update(
            kind="exam_mention", passage=a, quote="Unrelated preamble."
        )
        return json.dumps(data)

    def analyze(prompt, schema):
        observed.append(prompt)
        (doc,) = json.loads(prompt.rsplit("\n", 1)[1])
        assert "Unrelated preamble" not in prompt
        assert doc["parts"][0][2] == ""
        assert doc["teaching"] == [
            {"question": [2], "qualification": [3]},
            {"unresolved": [1]},
        ]
        report = json.loads(answer(2))
        if len(observed) == 2:
            report["assessment"]["refs"].append(1)
        if len(observed) == 3:
            report["standards"][0]["actions"][0]["refs"] = [1]
        if len(observed) == 4:
            report["source_use"][0]["refs"] = [1]
        return json.dumps(report)

    monkeypatch.setattr(llm, "_run_cli_json", draft)
    monkeypatch.setattr(llm, "check_batch_json", analyze)
    preview = client.post(
        root + "/map-review", json=dict(**consent, materials=[lesson])
    ).json()
    assert not preview["draft"]["cues"] and not preview["draft"]["priorities"]
    assert client.post(
        root + "/map-review/apply", json={"token": preview["token"]}
    ).is_success

    def generate():
        return client.post(
            url, json=dict(**consent, ticket=str(uuid4()), materials={lesson: "class"})
        )

    report = generate().json()
    assert report["unresolved"] == [1]
    assert "Unrelated preamble" not in json.dumps(report)
    original = client.get(f"{url}/{report['ticket']}/sources").json()["1"]
    assert original["quote"] == "Unrelated preamble."
    assert "unresolved" in original["teaching_roles"]
    for _ in range(3):
        assert not generate().is_success
    assert len(observed) == 4
    database[0].dispose()
    assert client.get(url).json() == report
    with database[1]() as db:
        index = db.get(ClassEvidence, lesson)
        index.traces = [
            {"unresolved": sorted(class_evidence.passage_ids(index.traces))}
        ]
        index.revision = uuid4()
        db.commit()
    assert not generate().is_success
    assert len(observed) == 4
    assert client.get(url).json()["stale"]


def test_ai_summary_is_not_original_speech():
    head = "AI review • lecture 7 • priority 3/3\n"
    assert class_evidence.original(head + "AI-read screenshot #1\nSynthetic") == ""
    assert (
        class_evidence.original(head + "Unverified transcript #4: Why?\nAI inference")
        == "Unverified transcript #4: Why?"
    )


def test_document_order_after_ranking(client, database, tmp_path, monkeypatch):
    cid, _, task, lesson = setup(client, tmp_path, monkeypatch)
    with database[1]() as db:
        docs = professor_sources.materials(db, cid, [lesson, task], with_traces=True)

        def part(pid, s):
            return {
                "id": pid,
                "quote": s,
                "locator_kind": "pdf_page",
                "locator_index": 1,
            }

        chunks = {
            task: [part(1, "Compare tempo")],
            lesson: [part(2, "Preamble"), part(2, "Compare tempo across scores")],
        }
        _, ordered, _ = professor_sources.assemble(
            docs, {task: "assignment", lesson: "reading"}, chunks
        )
        assert [p[2] for p in ordered[1]["parts"]] == [
            "Preamble",
            "Compare tempo across scores",
        ]


@pytest.mark.parametrize("count", [10, 100])
def test_reuse_query_budget(count, database, client, monkeypatch):
    engine, sessions = database
    monkeypatch.setattr(settings, "study_cli_enabled", True)
    cid = client.post("/courses", json={"name": "Ceramics"}).json()["id"]
    url = f"/courses/{cid}/professor-model"
    with sessions() as db:
        m = Material(
            course_id=cid,
            title="Demonstration",
            source_kind="lecture_transcript",
            status="ready",
            storage_path="example",
            byte_size=90,
            content_sha256="1" * 64,
        )
        db.add(m)
        db.flush()
        passages = [
            SourcePassage(
                material_id=m.id,
                locator_kind="paragraph",
                locator_index=i + 1,
                text=f"Discuss shape {i}",
            )
            for i in range(count)
        ]
        db.add_all(passages)
        db.flush()
        mid = m.id
        db.commit()

    def draft(prompt, schema, *args, **kw):
        data = json.loads(fixture_response(prompt, schema, *args, **kw))
        data["teaching"] = [trace(row.id) for row in passages]
        return json.dumps(data)

    monkeypatch.setattr(llm, "_run_cli_json", draft)
    monkeypatch.setattr(llm, "check_batch_json", lambda *_: answer())
    logs = []

    def collect(*args):
        logs.append(args[2])

    event.listen(engine, "before_cursor_execute", collect)
    sizes = []

    def call(path, body=None):
        logs.clear()
        r = client.post(path, json=body) if body else client.get(path)
        assert r.is_success, r.text
        sizes.append(len(logs))
        return r.json()

    try:
        review = call(f"/courses/{cid}/map-review", dict(**consent, materials=[mid]))
        call(f"/courses/{cid}/map-review/apply", {"token": review["token"]})
        assert call(url + "/materials")["items"][0]["has_teaching"]
        ticket = str(uuid4())
        assert (
            call(url, dict(**consent, ticket=ticket, materials={mid: "class"}))[
                "reused"
            ]
            == 1
        )
        call(url)
        call(url + "/" + ticket + "/sources")
        print("preview/apply/list/generate/overview/proof", count, sizes)
        assert sizes == [5, 18, 2, 9, 3, 2]
    finally:
        event.remove(engine, "before_cursor_execute", collect)
    with engine.connect() as conn:
        conn.exec_driver_sql("ANALYZE material, source_passage, class_evidence")
        for stmt in (
            professor_sources.material_query(cid, [mid], True),
            professor_sources.passage_query(cid, [mid]),
        ):
            q = stmt.compile(engine, compile_kwargs={"render_postcompile": True})
            print(
                *conn.exec_driver_sql(
                    "EXPLAIN (ANALYZE, BUFFERS) " + str(q), q.params
                ).scalars(),
                sep="\n",
            )
