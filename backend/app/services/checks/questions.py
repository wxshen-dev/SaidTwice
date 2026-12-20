"""Make recognition questions from concepts and the distinctions already in Knowledge."""

import hashlib
import json
import re
from dataclasses import dataclass

Text = dict[str, str]
MAX_MAIN = 14


def digest(value) -> str:
    data = json.dumps(value, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(data.encode()).hexdigest()[:20]


def bi(en, zh):
    return {"en": en, "zh": zh}


def sentence(text):
    return bi(
        re.split(r"(?<=\.)\s+", text["en"])[0], re.split(r"(?<=。)", text["zh"])[0]
    )


def blank(text, label):
    return {
        lang: re.sub(re.escape(label[lang]), "____", line, flags=re.IGNORECASE)
        if len(label[lang]) > 1
        else line
        for lang, line in text.items()
    }


@dataclass
class Note:
    id: int
    name: Text
    depth: str
    summary: str
    definition: Text | None
    example: Text | None
    trap: Text | None
    parts: list[dict]
    related: set[int]
    groups: set[int]
    refs: list[str]

    @property
    def priority(self):
        return {"exam": 4, "core": 3, "unknown": 2, "brief": 1}.get(self.depth, 1)

    @property
    def clue(self):
        return sentence(self.definition) if self.definition else self.example

    def proximity(self, other):
        return (
            other.id in self.related,
            len(self.groups & other.groups),
            len(set(self.refs).intersection(other.refs)),
        )

    def neighbors(self, pool):
        return sorted(
            (n for n in pool if n.id != self.id), key=self.proximity, reverse=True
        )

    def option(self):
        return {"term": self.name, "meaning": self.clue, "target": self.id}


def families(notes):
    """A named set of parts can already contain distinct clues for several notes."""
    names = {title.casefold(): n.id for n in notes for title in n.name.values()}
    result = {}
    for note in notes:
        parts = {}
        for part in note.parts:
            for title in part["term"].values():
                if target := names.get(title.casefold()):
                    parts[target] = dict(part, target=target)
                    break
        if len(parts) > 1:
            for target in parts:
                result[target] = (note, parts)
    return result


def make(
    note,
    kind,
    question,
    options,
    feedback,
    *,
    method,
    level="definition",
    refs=None,
    truth=False,
    targets=None,
):
    item = {
        "node": note.id,
        "kind": kind,
        "question": question,
        "options": options,
        "feedback": feedback,
        "truth": truth,
        "refs": note.refs[:3] if refs is None else refs,
        "source": "knowledge",
        "method": method,
        "level": level,
        "targets": targets or [note.id],
    }
    return dict(item, id=digest(item))


def choose(note, options, clue, method, level="definition", refs=None):
    question = bi(
        clue["en"] + " Which concept best fits?", clue["zh"] + " 最符合哪个概念？"
    )
    feedback = options[0]["meaning"]
    if method == "summary" and note.trap:
        feedback = sentence(note.trap)
    if method == "example" and note.definition:
        feedback = note.definition
    return make(
        note,
        "choice",
        question,
        options,
        feedback,
        method=method,
        level=level,
        refs=refs,
    )


def check_pair(note):
    first, second = note.parts[:2]
    same = int(digest(note.name)[-1], 16) % 2 == 0
    shown = first if same else second
    prompt = bi("Is this pairing correct?", "这组对应关系正确吗？")
    question = {
        k: f"{note.name[k]} · {prompt[k]}\n{shown['term'][k]} — {first['meaning'][k]}"
        for k in prompt
    }
    feedback = {
        k: "\n".join(p["term"][k] + " — " + p["meaning"][k] for p in (first, second))
        for k in prompt
    }
    return make(
        note,
        "tf",
        question,
        [],
        feedback,
        method="verify",
        level="distinction",
        truth=same,
    )


def from_note(note, pool, groups):
    """Return a primary question, then any alternate cues for later review."""
    others = note.neighbors(pool)
    if note.id in groups:
        source, parts = groups[note.id]
        terms = [
            dict(parts[n.id], term=n.name) for n in [note, *others] if n.id in parts
        ]
        refs = list(dict.fromkeys(note.refs[:3] + source.refs[:3]))
        comparison = choose(
            note, terms, parts[note.id]["meaning"], "contrast", "distinction", refs
        )
        if note.id != source.id:
            if note.parts:
                return [
                    choose(
                        note,
                        terms,
                        note.parts[0]["meaning"],
                        "contrast",
                        "distinction",
                        refs,
                    ),
                    comparison,
                ]
            if note.example and blank(note.example, note.name) == note.example:
                return [
                    choose(note, terms, note.example, "example", "distinction", refs),
                    comparison,
                ]
        return [comparison]

    options = [n.option() for n in [note, *others[:2]]]
    primary = choose(
        note,
        options,
        blank(note.clue, note.name),
        "summary" if note.definition else "example",
    )
    if len(note.parts) < 2:
        return [primary]
    pairs = [dict(p, meaning=blank(p["meaning"], p["term"])) for p in note.parts[:3]]
    question = bi(
        note.name["en"] + " · Match each idea with its clue.",
        note.name["zh"] + " · 把每个要点与线索配对。",
    )
    match = make(
        note,
        "match",
        question,
        pairs,
        bi("Compare the clues in each pair.", "对照每个要点的关键线索。"),
        level="distinction",
        method="parts",
    )
    if not note.definition:
        return [match if len(pairs) == 3 else check_pair(note), primary]
    return [primary, match]


def cluster(notes):
    """Keep a separate assessment target for each matched concept."""
    pool = notes.copy()
    while pool:
        first = pool.pop(0)
        group = [first, *first.neighbors(pool)[:2]]
        for note in group[1:]:
            pool.remove(note)
        options = [dict(n.option(), meaning=blank(n.clue, n.name)) for n in group]
        refs = list(dict.fromkeys(k for n in group for k in n.refs[:2]))
        yield make(
            first,
            "match",
            bi("Match each concept with its clue.", "把每个概念与线索配对。"),
            options,
            bi(
                "Compare each idea with the clue beside it.", "对照每个概念对应的线索。"
            ),
            method="group",
            refs=refs,
            targets=[n.id for n in group],
        )


def local(notes: list[Note]):
    pool = [n for n in notes if n.clue]
    groups = families(pool)
    singles = {}
    reserve = []
    for note in notes:
        if not note.clue:
            if len(note.parts) >= 2:
                singles[note.id] = check_pair(note)
            continue
        playable = [
            q
            for q in from_note(note, pool, groups)
            if q["kind"] == "tf" or len(q["options"]) > 1
        ]
        if playable:
            singles[note.id] = playable[0]
            reserve.extend(playable[1:])

    # Matching three concepts in one question saves two slots.
    excess = max(0, len(singles) - MAX_MAIN)
    grouped = sorted(pool, key=lambda n: (n.priority, len(n.parts)))[
        : excess + (excess + 1) // 2
    ]
    if len(grouped) % 3 == 1:
        grouped.pop()
    for note in grouped:
        reserve.append(singles.pop(note.id))

    # Leave room to bring a related contrast forward if the student picks it.
    ordered = []
    avoid = set()
    while singles:
        target = next((i for i in singles if i not in avoid), next(iter(singles)))
        item = singles.pop(target)
        ordered.append(item)
        avoid = {o.get("target") for o in item["options"]}
    index = {n.id: n for n in notes}
    eligible = [
        i
        for i, q in enumerate(ordered)
        if q["method"] == "summary" and len(index[q["node"]].parts) >= 2
    ]
    for pos in eligible[::2]:
        reserve.append(ordered[pos])
        ordered[pos] = check_pair(index[ordered[pos]["node"]])
    for pos, question in enumerate(cluster(grouped)):
        ordered.insert(1 + pos * 3, question)
    return ordered[:MAX_MAIN], reserve + ordered[MAX_MAIN:]
