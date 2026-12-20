"""One conversation window, one explicit send per inference. No model call for lookup."""

import asyncio
import json
import logging
import shutil
import subprocess
import threading
import time
from pathlib import Path

from app.contracts.office_hours import Ask, Context, Prior
from app.core.config import settings
from app.integrations.office_codex import Problem

from .library import LOCAL, library
from .session import answer_text, package, window

logger = logging.getLogger(__name__)
used = set()
jobs = {}
gate = threading.Lock()


def status(db, course):
    index = library(db, course)
    # Offer varied starting points from the course. This ordering does not score importance.
    topics, labels, days, fallback = [], set(), set(), []
    for node in sorted(index["nodes"].values(), key=lambda n: not n["example"]):
        en, zh = node["name"][:2]
        if not 2 <= len(en) <= 65 or en in labels or zh in labels:
            continue
        names = [en, zh if 0 < len(zh) <= 48 else en]
        labels.update(names)
        day = next(
            (index["refs"][k]["day"] for k in node["refs"] if k in index["refs"]), None
        )
        if day and day not in days:
            days.add(day)
            topics.append(names)
        else:
            fallback.append(names)
        if len(topics) == 3:
            break
    topics.extend(fallback[: 3 - len(topics)])
    return {
        "enabled": settings.study_enabled,
        "cli": bool(shutil.which("codex.exe")),
        "search": bool(shutil.which("node")),
        "documents": len(index["docs"]),
        "available": sum(
            any(not index["spans"][k]["local"] for k in d["keys"])
            for d in index["docs"].values()
        ),
        "lessons": len(index["refs"]),
        "topics": topics,
    }


def source(index, key):
    excerpt = index["refs"].get(key)
    span = index["spans"][excerpt["origin"] if excerpt else key]
    doc = index["docs"][str(span["doc"])]
    if span["local"]:
        raise Problem("invalid")
    return {
        "id": key,
        "title": doc["title"],
        "name": doc["name"],
        "material": doc["id"],
        "kind": "class" if excerpt else doc["type"],
        "location": span["page"],
        "pdf": bool(doc.get("pdf")),
        "slides": doc["slides"],
        "ocr": bool(doc.get("ocr")),
        "day": excerpt and excerpt["day"],
        "time": excerpt and excerpt["time"],
        "part": excerpt and excerpt["part"],
        "text": (excerpt or span)["text"],
    }


def lookup(index, query, offset):
    # Only the requested, small page of matches leaves the retrieval service.
    words = query.lower().split()
    hits = []
    for key, span in index["spans"].items():
        if span["local"]:
            continue
        doc = index["docs"][str(span["doc"])]
        if words:
            haystack = (doc["title"] + " " + span["text"]).lower()
            if not all(w in haystack for w in words):
                continue
        hits.append(span.get("lesson", key))
    return {
        "total": len(hits),
        "items": [source(index, k) for k in hits[offset : offset + 12]],
    }


def search(index, req):
    data = {
        "lib": index,
        "q": req.question,
        "focus": req.focus,
        "pin": req.pinned,
        "selected": req.focus_refs,
        "prior": [
            {
                "question": h.question,
                "refs": h.refs,
                "cited": h.cited,
                "topics": h.topics,
            }
            for h in req.history
        ],
    }
    node = shutil.which("node")
    if not node:
        raise Problem("search")
    try:
        proc = subprocess.run(
            [
                node,
                str(Path(__file__).with_name("search.cjs")),
                str(LOCAL / "lexicon.json"),
            ],
            input=json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(),
            capture_output=True,
            timeout=15,
            check=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        return json.loads(proc.stdout)
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        raise Problem("search") from exc


def prepare(index, req: Ask):
    course = index["course"]
    catalog = {
        "refs": index["refs"] | index["spans"],
        "nodes": index["nodes"],
        "docs": index["docs"],
    }
    for prev in req.history:
        if prev.course != course or not set(prev.cited) <= set(prev.refs):
            raise Problem("invalid")
    if any(
        k not in catalog["refs"] or catalog["refs"][k].get("local")
        for k in req.focus_refs + ([req.pinned] if req.pinned else [])
    ):
        raise Problem("invalid")
    result = search(index, req)
    if not result["keys"]:
        raise Problem("no_match")
    prior = req.history if result["mode"] in ("same", "pinned") else []
    ctx = Context(
        question=req.question,
        language=req.language,
        excerpts=result["keys"],
        topics=result["topics"],
        pinned=req.pinned,
        focus=req.focus,
        learning=[v.note for v in prior[-3:]],
        history=[Prior(question=h.question, response=h.response) for h in prior],
    )
    prompt, ids = package(ctx.model_copy(update={"history": []}), catalog)
    ids.continuation = (ctx, course, req.key if prior else None, catalog)
    return prompt, ids, result["mode"]


def reserve(course, req):
    if not settings.study_enabled:
        raise Problem("disabled")
    with gate:
        if req.ticket in used:
            raise Problem("expired")
        if jobs:
            raise Problem("busy")
        used.add(req.ticket)
        jobs[(course, req.ticket)] = threading.Event()
        return jobs[(course, req.ticket)]


def cancel(course, ticket):
    with gate:
        flag = jobs.get((course, ticket))
        if flag:
            flag.set()
        return bool(flag)


async def events(index, req, flag):
    queue = asyncio.Queue()
    loop = asyncio.get_running_loop()
    start = time.perf_counter()

    def emit(event):
        if not flag.is_set() and not loop.is_closed():
            loop.call_soon_threadsafe(queue.put_nowait, event)

    def worker():
        try:
            prompt, ids, mode = prepare(index, req)
            if flag.is_set():
                return
            ids.clock = start
            emit(
                {
                    "type": "sources",
                    "items": [source(index, k) for k in ids.values()],
                    "topics": ids.continuation[0].topics,
                    "mode": mode,
                }
            )

            def forward(event):
                if event["type"] == "done":
                    event["historyText"] = answer_text(event["answer"])
                emit(event)

            window.run(prompt, ids, flag, forward)
        except Problem as exc:
            emit({"type": "error", "code": str(exc)})
        except Exception as exc:  # noqa: BLE001 - map worker failures to a terminal stream event
            logger.error("Office Hours failed (%s)", type(exc).__name__)
            emit({"type": "error", "code": "provider"})
        finally:
            with gate:
                jobs.pop((index["course"], req.ticket), None)

    try:
        threading.Thread(target=worker, daemon=True).start()
        yield {"type": "ready"}
        while True:
            try:
                event = await asyncio.wait_for(queue.get(), 0.5)
            except TimeoutError:
                if flag.is_set():
                    event = {"type": "error", "code": "cancel"}
                elif time.perf_counter() - start > 165:
                    event = {"type": "error", "code": "timeout"}
                else:
                    continue
            yield event
            if event["type"] in ("done", "error"):
                break
    finally:
        flag.set()
