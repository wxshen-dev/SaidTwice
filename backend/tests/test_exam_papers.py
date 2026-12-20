"""Production endpoints on isolated PostgreSQL. No calls to a provider."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from app.contracts.exam_paper import Assessment, Paper
from app.integrations import exam_paper
from app.persistence.exam_paper import Call, Gap, Run
from app.persistence.models import AssessmentEvent
from sqlalchemy import event, select, text

pytest_plugins = ("test_phase1",)


def pair(s):
    return {"en": s, "zh": s}


def allow():
    return {"permitted": True, "ticket": str(uuid4()), "provider": "codex_cli"}


def setup(client):
    course = client.post("/courses", json={"name": "Design"}).json()["id"]
    mid = client.post(
        f"/courses/{course}/materials/text",
        json={"title": "Class", "text": "One example and its limitations."},
    ).json()["id"]
    exam = client.post(
        f"/courses/{course}/assessments", json={"title": "Final"}
    ).json()["id"]
    return f"/courses/{course}/assessments/{exam}/papers", mid, exam


def paper(case="First", kind="write", key="", concept=0, ref=1):
    return Paper.model_validate(
        {
            "minutes": 7,
            "aids": pair("Notes"),
            "format_note": pair("Practice"),
            "rule_refs": [],
            "questions": [
                {
                    "title": pair("Analyze"),
                    "case": pair(case),
                    "choices": [pair("A"), pair("B")] if kind == "choice" else [],
                    "concept_id": concept,
                    "refs": [ref],
                    "extension": pair("Optional"),
                    "parts": [
                        {
                            "kind": kind,
                            "ask": pair("Explain"),
                            "key": key,
                            "guide": pair("Private answer"),
                            "criteria": [{"label": pair("Evidence"), "points": 3}],
                        }
                    ],
                }
            ],
        }
    )


def model(monkeypatch, outputs):
    def infer(data, usage, grading=False):
        assert outputs
        usage["input_tokens"] = 10
        result = outputs.pop(0)
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(exam_paper, "infer", infer)


def mark(n):
    return Assessment.model_validate(
        {"marks": [{"part": "1.1", "scores": [n], "comment": pair("Feedback")}]}
    )


def step(client, url, r, action, answer=""):
    response = client.put(
        f"{url}/{r['id']}",
        json={
            "action": action,
            "version": r["version"],
            "answers": {"1.1": answer},
            "flags": [0],
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_flow(client, database, monkeypatch):
    base, mid, _ = setup(client)
    other, foreign, _ = setup(client)
    output = [paper(), mark(1), paper("New situation"), mark(3)]
    model(monkeypatch, output)
    payload = {**allow(), "materials": {mid: "class"}}
    assert client.post(base, json={**payload, "permitted": False}).status_code == 422
    assert (
        client.post(base, json={**payload, "materials": {foreign: "class"}}).status_code
        == 422
    )
    r = client.post(base, json=payload).json()
    assert "Private answer" not in str(r)
    key = r["id"]
    assert client.post(base, json=payload).status_code == 409
    assert client.get(f"{other}/{key}").status_code == 404
    r = step(client, base, r, "start")
    previous = r["version"]
    r = step(client, base, r, "pause", "answer")
    assert (
        client.put(
            f"{base}/{key}", json={"action": "submit", "version": previous}
        ).status_code
        == 409
    )
    assert r["state"] == "paused" and "Private answer" not in str(r)
    resumed = client.get(f"{base}/{key}").json()
    assert (
        resumed["draft"]["answers"]["1.1"] == "answer"
        and resumed["remaining_ms"] == r["remaining_ms"]
    )
    r = step(client, base, r, "resume")
    r = step(client, base, r, "submit", "answer")
    assert (
        client.put(
            f"{base}/{key}", json={"action": "save", "version": r["version"]}
        ).status_code
        == 422
    )
    assert client.post(f"{base}/{key}/grade").status_code == 403
    result = client.post(f"{base}/{key}/grade", json=allow()).json()
    assert result["score"] == 1 and "Private answer" in str(result)
    gap = client.get(base).json()["mistakes"]["items"][0]
    assert (
        client.post(
            other,
            json={**allow(), "gap_id": gap["id"], "materials": {foreign: "class"}},
        ).status_code
        == 404
    )
    retest = client.post(
        base, json={**allow(), "materials": {mid: "class"}, "gap_id": gap["id"]}
    ).json()
    retest = step(client, base, retest, "start")
    retest = step(client, base, retest, "submit", "improved")
    assert (
        client.post(f"{base}/{retest['id']}/grade", json=allow()).json()["score"] == 3
    )
    assert not client.get(base).json()["mistakes"]["items"]
    assert (
        client.get(base + "/mistakes?resolved=true").json()["items"][0]["resolved_by"]
        == retest["id"]
    )
    assert not output


def test_malformed_generation_expiry_and_local_scoring(client, database, monkeypatch):
    base, mid, _ = setup(client)
    model(
        monkeypatch,
        [
            paper(ref=99999),
            paper(concept=99999),
            paper(kind="number", key="-3"),
            paper(),
            paper("New", "choice", "2"),
        ],
    )

    def generate():
        return client.post(base, json={**allow(), "materials": {mid: "class"}})

    assert generate().status_code == 422
    assert generate().status_code == 422
    r = step(client, base, generate().json(), "start")
    r = step(client, base, r, "save", "−3.0")
    with database[1]() as db:
        db.get(Run, r["id"]).deadline = datetime.now(UTC) - timedelta(seconds=10)
        db.commit()
    expired = step(client, base, r, "submit", "2")
    assert expired["state"] == "submitted" and expired["remaining_ms"] == 0
    assert client.post(f"{base}/{r['id']}/grade").json()["score"] == 3
    assert generate().status_code == 422
    r = step(client, base, generate().json(), "start")
    r = step(client, base, r, "submit", "1")
    assert client.post(f"{base}/{r['id']}/grade").json()["score"] == 0


def test_invalid_grade_does_not_overwrite_answer(client, monkeypatch, database):
    base, mid, _ = setup(client)
    model(monkeypatch, [paper(), mark(8), ValueError("broken"), mark(2)])
    r = client.post(base, json={**allow(), "materials": {mid: "reading"}}).json()
    r = step(client, base, r, "start")
    r = step(client, base, r, "submit", "my response")
    url = f"{base}/{r['id']}/grade"
    ticket = allow()
    assert client.post(url, json=ticket).status_code == 422
    assert client.post(url, json=ticket).status_code == 409
    assert client.post(url, json=allow()).status_code == 503
    assert client.get(url[:-6]).json()["draft"]["answers"] == {"1.1": "my response"}
    assert client.post(url, json=allow()).json()["score"] == 2


def test_recheck_scope_after_generation(client, database, monkeypatch):
    base, mid, exam = setup(client)
    engine, sessions = database
    payload = {**allow(), "materials": {mid: "class"}}

    def change_scope(data, usage):
        # A concurrent edit must be possible while the provider is working.
        assert not engine.pool.checkedout()
        with sessions() as db:
            db.get(AssessmentEvent, exam).scope_note = "Updated practice scope"
            db.commit()
        usage["input_tokens"] = 42
        return paper()

    monkeypatch.setattr(exam_paper, "infer", change_scope)
    assert client.post(base, json=payload).status_code == 409
    assert client.get(base).json()["history"]["items"] == []
    with sessions() as db:
        call = db.scalar(select(Call).where(Call.assessment_id == exam))
        assert call.finished and call.usage["input_tokens"] == 42
    assert client.post(base, json=payload).status_code == 409


def test_bounded_history(client, database):
    base, _, exam = setup(client)
    engine, sessions = database
    counts = []

    def count(*_):
        counts[-1] += 1

    for n in (10, 100):
        with sessions() as db:
            for _ in range(10 if n == 10 else 90):
                rec = Run(
                    assessment_id=exam,
                    ticket=uuid4(),
                    minutes=5,
                    remaining_ms=0,
                    count=1,
                    body={},
                    evidence={},
                    score=1,
                    total=2,
                    state="graded",
                )
                db.add(rec)
            db.flush()
            ids = db.scalars(
                select(Run.id)
                .where(Run.assessment_id == exam)
                .order_by(Run.id.desc())
                .limit(10 if n == 10 else 90)
            )
            db.add_all(
                Gap(
                    assessment_id=exam,
                    run_id=i,
                    part="1.1",
                    title=pair("Test"),
                    score=1,
                    total=2,
                )
                for i in ids
            )
            db.commit()
        counts.append(0)
        event.listen(engine, "before_cursor_execute", count)
        try:
            out = client.get(base).json()
            assert len(out["mistakes"]["items"]) == min(n, 50)
            assert len(out["history"]["items"]) == min(n, 50)
        finally:
            event.remove(engine, "before_cursor_execute", count)
    print("desk counts", counts)
    assert counts[0] == counts[1]
    with sessions() as db:
        db.execute(text("ANALYZE exam_paper, exam_gap"))
        for stmt in (
            "select id,score from exam_paper where assessment_id=:exam order by id desc limit 51",
            "select g.* from exam_gap g join exam_paper p on p.id=g.run_id where g.assessment_id=:exam and p.assessment_id=:exam and not p.example and g.resolved_by is null order by g.id desc limit 51",
        ):
            print(
                *db.scalars(text("explain (analyze,buffers) " + stmt), {"exam": exam}),
                sep="\n",
            )
