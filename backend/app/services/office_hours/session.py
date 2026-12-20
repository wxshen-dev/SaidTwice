"""An active topic owns one temporary Codex process. No turn or idle cutoff."""

import atexit
import hashlib
import json
import secrets
import tempfile
import threading
import time

from app.contracts.office_hours import Context
from app.integrations import office_codex as provider
from app.integrations.office_codex import Problem, Sources

from .teaching import RULES

LANG = {
    "zh": "Chinese, with necessary English terminology in parentheses",
    "bi": "English followed by a short Chinese gloss in each paragraph, English title and followup",
    "en": "English unless the student's question is in Chinese, in which case answer in Chinese",
}


def package(inp: Context, catalog: dict):
    refs, nodes = catalog["refs"], catalog["nodes"]
    keys = inp.excerpts
    if (
        not inp.question.strip()
        or not set(keys) <= refs.keys()
        or not set(inp.topics) <= nodes.keys()
        or len(set(keys)) != len(keys)
        or len(set(inp.topics)) != len(inp.topics)
        or (inp.pinned is not None and inp.pinned not in keys)
        or not keys
        or any(not set(nodes[n]["refs"]).intersection(keys) for n in inp.topics)
    ):
        raise Problem("invalid")
    ids = Sources()
    evidence = []
    for k in keys:
        r = refs[k]
        if r.get("local"):
            raise Problem("invalid")
        tag = f"S{k}"  # Stable across reordering, including when the conversation continues.
        if "doc" in r:
            d = catalog["docs"][str(r["doc"])]
            category = d["type"]
            locator = (
                "PDF page "
                if d.get("pdf")
                else "slide "
                if d.get("slides")
                else "passage "
            ) + str(r["page"])
            if d.get("ocr"):
                locator += ", OCR may contain errors"
            label = d["name"]
        else:
            category = "course" if "Exercise" in r["part"] else "class"
            label = (
                "Exercise instructions"
                if category == "course"
                else "Class " + r["day"] + " (month-day)"
            )
            locator = str(r["part"]) + " " + str(r["time"] or "")
        ids[tag] = k
        ids.types[tag] = category
        evidence.append(
            {
                "id": tag,
                "kind": category,
                "source": label,
                "at": locator,
                "selected": k == inp.pinned,
                "excerpt": r["text"],
            }
        )
    data = {
        "language": LANG[inp.language],
        "question": inp.question,
        "index": [nodes[n]["name"] for n in inp.topics],
        "excerpts": evidence,
    }
    if inp.focus:
        data["focus"] = inp.focus
    if inp.learning:
        data["learning"] = [
            {k: v[:180] for k, v in item.model_dump().items()} for item in inp.learning
        ]
    ids.payload = data
    if inp.history:
        data["earlier_turns"] = [p.model_dump() for p in inp.history]
    prompt = (
        RULES + "\n\n" + json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    )
    if len(prompt) > 32000:
        raise Problem("long")
    return prompt, ids


def evidence_delta(ids, known):
    """Keep eligibility order separate from the passage bodies sent to this thread."""
    data = ids.payload
    entries = []
    fresh = []
    carried = []
    pending = known.copy()
    for item in data["excerpts"]:
        tag = item["id"]
        shape = {k: v for k, v in item.items() if k != "selected"}
        digest = hashlib.sha256(
            json.dumps(shape, ensure_ascii=False, sort_keys=True).encode()
        ).digest()
        if known.get(tag) == digest:
            compact = {"id": tag, "reuse": True}
            if item["selected"]:
                compact["selected"] = True
            entries.append(compact)
            carried.append(ids[tag])
        else:
            entries.append(item)
            fresh.append(ids[tag])
        pending[tag] = digest
    txt = (
        RULES
        + "\n\n"
        + json.dumps(
            dict(data, excerpts=entries), ensure_ascii=False, separators=(",", ":")
        )
    )
    return txt, pending, fresh, carried


def fingerprint(course, turns):
    # Bound recovery to the first exchange and the last four, even after the sixth turn.
    window = turns if len(turns) <= 5 else [turns[0], *turns[-4:]]
    return hashlib.sha256(
        json.dumps([course, window], ensure_ascii=False, sort_keys=True).encode()
    ).digest()


def answer_text(answer):
    text = "\n".join(
        "["
        + p["kind"]
        + "] "
        + (p["heading"] + " " if p["heading"] else "")
        + p["text"]
        for p in answer["paragraphs"]
    )
    return text.encode("utf-16-le")[:3000].decode("utf-16-le", "ignore")


class Window:
    def __init__(self):
        self.guard = threading.Lock()
        self.slot = None

    @staticmethod
    def dispose(slot):
        if slot:
            try:
                slot["client"].close()
            finally:
                slot["tmp"].cleanup()

    def take(self, key=None):
        with self.guard:
            if key and (
                not self.slot or not secrets.compare_digest(self.slot["key"], key)
            ):
                return
            state, self.slot = self.slot, None
            return state

    def discard(self, key=None):
        self.dispose(self.take(key))

    def save(self, client, tmp, digest, depth, known):
        key = secrets.token_hex(24)
        with self.guard:
            self.slot = {
                "key": key,
                "client": client,
                "tmp": tmp,
                "digest": digest,
                "depth": depth,
                "known": known,
            }
        return key

    def run(self, short, ids, cancel, emit):
        ctx, course, key, cat = ids.continuation
        prior = [v.model_dump() for v in ctx.history]
        state = self.take()
        ok = bool(
            state
            and key
            and prior
            and secrets.compare_digest(key, state["key"])
            and state["digest"] == fingerprint(course, prior)
            and state["client"].proc.poll() is None
        )
        if not ok:
            self.dispose(state)
        depth = state["depth"] + 1 if ok else 1
        profile = {
            "dispatch": round((time.perf_counter() - ids.clock) * 1000, 2),
            "reuse": ok,
            "depth": depth,
            "restored": bool(prior and not ok),
        }
        tmp = c = None
        try:
            if ok:
                tmp, c = state["tmp"], state["client"]
                c.cancel = cancel
                c.deadline = time.monotonic() + 145
                prompt = short
            else:
                # The fallback is built only before submission. Never replay a failed turn.
                prompt = package(ctx, cat)[0] if prior else short
                tmp = tempfile.TemporaryDirectory(prefix="oh-reuse-")
                c = provider.Client(cancel, tmp.name)
            known = state["known"] if ok else {}
            encoded, pending, fresh, carried = evidence_delta(ids, known)
            if ok:
                prompt = encoded
            if len(prompt) > 32000:
                raise Problem("long")
            profile.update(sentSources=fresh, reusedSources=carried)
            c.t0 = ids.clock
            c.profile = profile
            if not ok:
                c.stamp("spawn")
                c.start()
            c.check()
            emit({"type": "connected", "model": c.model})
            result = c.run(prompt, ids, emit)
            c.check()
            c.stamp("complete")
            history = prior + [
                {"question": ctx.question, "response": answer_text(result)}
            ]
            nxt = self.save(
                c,
                tmp,
                fingerprint(course, history),
                depth,
                {} if profile.get("compacted") else pending,
            )
            effort = c.effort
            c = tmp = None
            try:
                emit(
                    {
                        "type": "done",
                        "answer": result,
                        "profile": profile,
                        "effort": effort,
                        "size": len(prompt),
                        "nextKey": nxt,
                    }
                )
            except Exception:
                self.discard(nxt)
                raise
        finally:
            if c:
                c.close()
            if tmp:
                tmp.cleanup()


window = Window()
atexit.register(window.discard)
