"""Course-private snapshots. Sync never publishes materials or authorizes model inputs."""

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import func, insert, select, tuple_

from app.core.config import ROOT
from app.integrations.canvas_client import CanvasError
from app.persistence.models import CanvasRecord
from app.services.canvas_attempts import assessment, fields, quiz_attempts
from app.services.canvas_submissions import ONLINE
from app.services.file_formats import ORIGINALS, document_name
from app.services.materials import MAX_BYTES

PRIVATE = ROOT / "data" / "assessments"


@dataclass
class RecordBatch:
    rows: list[dict]
    staged: Path
    status: dict
    changed: set

    def save(self, db):
        # The course checkpoint has verified permission and locked the grant in this transaction.
        for path in self.staged.iterdir():
            path.replace(self.staged.parent / path.name)
        if self.rows:
            db.execute(insert(CanvasRecord.__table__), self.rows)


def latest(course, student):
    r = CanvasRecord
    scope = (r.course_id == course) & (r.student_id == student)
    revisions = select(r.assignment_id, func.max(r.revision)).where(scope).group_by(r.assignment_id)
    return select(r.assignment_id, r.revision, r.digest, r.payload["files"].label("files")).where(
        scope, tuple_(r.assignment_id, r.revision).in_(revisions)
    )


def _documents(canvas, work, staged, sources, previous):
    """File IDs and timestamps accelerate routine checks. Full checks compare original bytes."""
    saved = {f["id"]: f for row in previous.values() for f in row.files if f.get("sha256")}
    result, downloads = {}, {}
    for fid, file in sources.items():
        info = fields(file, "id display_name filename content-type size modified_at updated_at")
        result[fid] = info
        if file.get("locked_for_user") or file.get("hidden_for_user"):
            info["unavailable"] = "restricted"
        elif (
            (file.get("size") or 0) > MAX_BYTES
            or file.get("media_entry_id")
            or Path(document_name(file)).suffix.lower() not in ORIGINALS | {".pdf", ".txt", ".md", ".zip"}
        ):
            info["unavailable"] = "unsupported"
        else:
            old = saved.get(fid)
            if (
                not work.full
                and old
                and (info.get("updated_at") or info.get("modified_at"))
                and old == dict(info, sha256=old["sha256"])
                and (staged.parent / old["sha256"]).is_file()
            ):
                info["sha256"] = old["sha256"]
            else:
                downloads[fid] = file

    def fetch(fid):
        raw = canvas.download_file(downloads[fid])
        if result[fid].get("size") not in (None, len(raw)):
            raise CanvasError(None, "Incomplete attachment")
        return raw

    for fid, raw, error in work.read("downloads", sorted(downloads), fetch):
        if error:
            restricted = getattr(error, "status_code", None) in (403, 404, 410, 413)
            result[fid]["unavailable"] = "restricted" if restricted else "retry"
            continue
        digest = sha256(raw).hexdigest()
        (staged / digest).write_bytes(raw)
        result[fid]["sha256"] = digest
    return result


def _collect(canvas, batch, sources, work, previous, staged):
    tasks = {a["id"]: a for a in sources["assignments"] if isinstance(a.get("id"), int)}
    quizzes = {q["id"]: q for q in sources.get("quizzes", []) if isinstance(q.get("id"), int)}
    files, payloads, exams, limited = {}, {}, {}, set()

    def attachments(entry):
        ids = []
        for f in entry.get("attachments") or []:
            fid = f.get("id")
            if not isinstance(fid, int):
                raise CanvasError(None, "Invalid attachment")
            files[fid] = f
            ids.append(fid)
        return ids

    seen, retry = set(), set()
    for sub in canvas.own_submissions(batch.external_id):
        aid = sub.get("assignment_id")
        item = tasks.get(aid)
        if not item:
            continue
        if (
            not item.get("_student_id")
            or sub.get("user_id") != item["_student_id"]
            or aid in seen
            or item.get("course_id", batch.external_id) != batch.external_id
        ):
            raise CanvasError(None, "Invalid Canvas submission owner")
        seen.add(aid)
        if not sub.get("posted_at") or sub.get("workflow_state") != "graded":
            continue
        if not isinstance(sub.get("submission_comments"), list) or not sub.get("submission_history"):
            retry.add(aid)
            continue
        payload, attempts = assessment(item, sub, attachments)
        payloads[aid] = payload
        if item.get("quiz_id") or sub.get("submission_type") == "online_quiz":
            quiz = quizzes.get(item.get("quiz_id"))
            if quiz and attempts:
                exams[aid] = (quiz, sub, attempts)
            else:
                limited.add(aid)
        elif sub.get("submission_type") in ONLINE | {"external_tool"} and not any(
            a.get("body") or a["files"] or a.get("entries") or a.get("url") for a in attempts.values()
        ):
            limited.add(aid)

    def questions(aid):
        return quiz_attempts(canvas, batch.external_id, *exams[aid])

    for aid, complete, error in work.read("catalog", sorted(exams), questions):
        if error and getattr(error, "status_code", None) not in (403, 404, 410):
            retry.add(aid)
        if not complete:
            limited.add(aid)

    documents = _documents(canvas, work, staged, files, previous)
    for aid, payload in payloads.items():
        refs = {fid for part in payload["attempts"] + payload["comments"] for fid in part["files"]}
        payload["files"] = [documents[fid] for fid in sorted(refs)]
        if any(f.get("unavailable") == "retry" for f in payload["files"]):
            retry.add(aid)
        elif any("unavailable" in f for f in payload["files"]):
            limited.add(aid)
        payload["partial"] = aid in limited
    # An omitted listing or a withdrawn grade never deletes earlier observations.
    missing = {
        aid for aid, item in tasks.items() if item["submission"].get("workflow_state") == "graded"
    } - seen
    if retry or missing:
        batch.errors.append("records: Incomplete Canvas assessment check")
        for aid in retry:
            payloads.pop(aid, None)
        referenced = {f.get("sha256") for p in payloads.values() for f in p["files"]}
        for path in staged.iterdir():
            if path.name not in referenced:
                path.unlink()
    return payloads, len(limited - retry)


def prepare_records(canvas, db, batch, link, sources, work, stack):
    students = {a["_student_id"] for a in sources["assignments"] if a.get("_student_id")}
    if not sources["assignments"]:
        return
    if len(students) != 1 or not all(isinstance(uid, int) and uid > 0 for uid in students):
        batch.errors.append("records: Unable to verify student")
        return
    student = students.pop()
    previous = {row.assignment_id: row for row in db.execute(latest(batch.course_id, student))}
    db.rollback()
    folder = PRIVATE / str(batch.course_id) / str(student)
    folder.mkdir(parents=True, exist_ok=True)
    staged = Path(stack.enter_context(TemporaryDirectory(dir=folder)))
    try:
        payloads, partial = _collect(canvas, batch, sources, work, previous, staged)
    except CanvasError as exc:
        if exc.status_code in (401, 429):
            raise
        batch.errors.append("records: Could not verify personal assessments")
        return
    rows = []
    for aid, payload in payloads.items():
        digest = sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        old = previous.get(aid)
        if old and old.digest == digest:
            continue
        rows.append(
            {
                "course_id": batch.course_id,
                "student_id": student,
                "assignment_id": aid,
                "revision": old.revision + 1 if old else 1,
                "digest": digest,
                "payload": payload,
            }
        )
    status = {"checked": datetime.now(UTC).isoformat(), "count": len(payloads), "limited": partial}
    changed = {("assignments", str(r["assignment_id"])) for r in rows} if link.prior_records else set()
    return RecordBatch(rows, staged, status, changed)
