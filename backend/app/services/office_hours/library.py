"""Build the private, bounded search index after releasing the SQL transaction."""

import hashlib
import html
import json
import re
import threading
import zipfile
from collections import Counter, defaultdict
from xml.etree import ElementTree as ET

from app.core.config import ROOT
from app.integrations.office_codex import Problem
from app.persistence.office_hours import batches, revision
from app.services.materials import DATA_ROOT

LOCAL = ROOT / "data" / "office-hours"
MONTHS = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def safe_body(s, secret):
    if secret:
        return "[Access information omitted]"
    s = re.sub(
        r"(?im)^.*(?:access code|passcode|password|meeting id|join zoom|zoom\.us/|[?&]token=|[?&]verifier=).*$",
        "[Access information omitted]",
        s,
    )
    s = re.sub(
        r"[\w.+%-]+@[\w.-]+|\b(?:\d{1,3}\.){3}\d{1,3}\b|(?:\+?1[. -]?)?\(?\d{3}\)?[. -]\d{3}[. -]\d{4}",
        "[contact omitted]",
        s,
    )
    return s.strip()


def office_pages(path):
    # Only bounded XML text. Never run macros, open relationships, or unpack files.
    with zipfile.ZipFile(path) as z:
        is_slides = path.suffix.lower() == ".pptx"
        if is_slides:
            names = sorted(
                (
                    n
                    for n in z.namelist()
                    if re.fullmatch(r"ppt/slides/slide[0-9]+\.xml", n)
                ),
                key=lambda n: int(re.search(r"([0-9]+)\.xml", n)[1]),
            )
        else:
            names = ["word/document.xml"]
        if len(names) > 500 or sum(z.getinfo(n).file_size for n in names) > 16_000_000:
            return []
        pages = []
        for n in names:
            body = ET.fromstring(z.read(n))
            lines = [
                "".join(s.text or "" for s in p.iter() if s.tag.endswith("}t")).strip()
                for p in body.iter()
                if p.tag.endswith("}p")
            ]
            pages.extend(["\n".join(lines)] if is_slides else lines)
        return [(num, s, None) for num, s in enumerate(pages, 1) if s]


def blocks(s):
    # Keep page boundaries, cut at complete sentences, no synthesized source text.
    if len(s) < 1140:
        return [s]
    out = []
    while len(s) > 1100:
        options = [
            m.end()
            for m in re.finditer(r'[.!?]["”)]?\s+|\n\n', s[:1080])
            if m.end() > 540
        ]
        cut = (
            options[-1]
            if options
            else max(s.rfind(" ", 500, 1040), s.rfind("\n", 500, 1040))
        )
        if cut < 0:
            cut = 1024
        out.append(s[:cut].strip())
        s = s[cut:].strip()
    if s:
        out.append(s)
    return out


def flatten(x):
    if isinstance(x, (tuple, list)):
        return " ".join(map(flatten, x))
    if isinstance(x, dict):
        return " ".join(flatten([k, v]) for k, v in x.items())
    return str(x or "")


def tidy(x):
    return " ".join(re.sub(r"(?<=\w)-\s*\n(?=\w)", "", x).split())


def lesson_parts(txt):
    first, _, rest = txt.partition("\n")
    match = re.search(
        r"\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})\b",
        first,
        re.IGNORECASE,
    )
    stamp = re.search(r"\b\d{1,2}:\d\d:\d\d\b", first)
    if not match or not stamp or not rest.strip():
        return
    part = re.search(r"(?:[Cc]lass )?[Pp]art\s+(\w+)", first)
    return {
        "day": f"{MONTHS.index(match[1][:3].title()) + 1:02d}-{int(match[2]):02d}",
        "part": part[0] if part else "Class",
        "time": stamp[0],
        "text": rest.strip(),
    }


def classify(title, kind):
    if re.search(
        r"\b(passcode|password|access code|test quiz|zoom link|meeting link)\b|^code$|口令|访问码",
        title,
        re.IGNORECASE,
    ):
        return "restricted"
    if kind in ("attachment", "pdf") and re.search(
        r"\b(?:final|exam|midterm)\b", title.replace("_", " "), re.IGNORECASE
    ):
        return "practice"
    if kind == "lecture_transcript" or (
        kind == "manual_text"
        and re.search(
            r"\b(?:class|lecture) (?:excerpts?|transcripts?)\b|课堂(?:摘录|实录)",
            title,
            re.IGNORECASE,
        )
    ):
        return "class"
    if kind == "pdf" and not re.search(
        r"syllabus|course outline|大纲|slides?|lecture notes|课件|lecture\s*\d",
        title,
        re.IGNORECASE,
    ):
        return "reading"
    if re.search(r"\breadings?\b|阅读清单", title, re.IGNORECASE):
        return "list"
    return "course"


def extract_terms(docs, spans):
    """Cold start: extract recurring phrases, keeping exact occurrences, no inferred claims."""
    exclude = {
        "a",
        "about",
        "access",
        "according",
        "across",
        "after",
        "al",
        "all",
        "also",
        "am",
        "among",
        "an",
        "and",
        "any",
        "are",
        "around",
        "article",
        "as",
        "at",
        "authors",
        "available",
        "based",
        "be",
        "been",
        "before",
        "between",
        "both",
        "but",
        "by",
        "can",
        "cannot",
        "co",
        "copyright",
        "could",
        "data",
        "different",
        "do",
        "does",
        "doi",
        "down",
        "download",
        "during",
        "et",
        "etc",
        "every",
        "example",
        "figure",
        "first",
        "following",
        "for",
        "form",
        "from",
        "full",
        "further",
        "get",
        "has",
        "have",
        "he",
        "here",
        "his",
        "how",
        "https",
        "if",
        "in",
        "including",
        "information",
        "instead",
        "into",
        "is",
        "it",
        "its",
        "itself",
        "journal",
        "just",
        "last",
        "left",
        "let",
        "like",
        "make",
        "many",
        "may",
        "me",
        "more",
        "most",
        "must",
        "new",
        "next",
        "no",
        "non",
        "none",
        "not",
        "of",
        "on",
        "one",
        "only",
        "or",
        "other",
        "others",
        "our",
        "ourselves",
        "out",
        "over",
        "page",
        "paper",
        "pdf",
        "report",
        "research",
        "reserved",
        "rights",
        "same",
        "second",
        "she",
        "should",
        "since",
        "so",
        "some",
        "study",
        "such",
        "table",
        "than",
        "that",
        "the",
        "their",
        "them",
        "then",
        "there",
        "these",
        "they",
        "this",
        "those",
        "through",
        "throughout",
        "to",
        "two",
        "under",
        "university",
        "us",
        "use",
        "used",
        "using",
        "very",
        "via",
        "vol",
        "volume",
        "was",
        "we",
        "web",
        "well",
        "were",
        "what",
        "when",
        "where",
        "whether",
        "which",
        "while",
        "will",
        "with",
        "without",
        "would",
        "www",
        "you",
        "your",
    }
    tally = defaultdict(Counter)
    mentions = defaultdict(lambda: defaultdict(set))
    df = Counter()
    for d in docs.values():
        if d["type"] != "reading":
            continue
        doc = d["id"]
        for k in d["keys"]:
            if spans[k]["local"]:
                continue
            raw = tidy(spans[k]["text"]).lower()
            for sentence in re.split(r"[^a-z \-]+", raw):
                seq = sentence.replace("-", " ").split()
                for i, word in enumerate(seq):
                    if len(word) < 2 or word in exclude:
                        continue
                    for n in (2, 3):
                        part = seq[i : i + n]
                        if len(part) != n:
                            break
                        if part[-1] in exclude or len(part[-1]) < 2:
                            if n == 2 and part[-1] == "of":
                                continue
                            break
                        term = " ".join(part)
                        if len(term) > 45:
                            continue
                        tally[doc][term] += 1
                        mentions[doc][term].add(k)
        df.update(tally[doc].keys())
    nodes = {}
    for doc, counts in tally.items():
        if len(nodes) >= 1000:
            break
        title = docs[doc]["title"].lower()
        candidates = [
            t for t, n in counts.items() if n >= 2 and len(mentions[doc][t]) >= 2
        ]
        candidates.sort(
            key=lambda t: (
                -(counts[t] ** 0.5)
                * (4 if t in title else 1)
                * (1.15 if t.count(" ") == 2 else 1)
                / df[t]
            )
        )
        kept = []
        for term in candidates:
            if any(term in t or t in term for t in kept):
                continue
            kept.append(term)
            k = "auto" + str(len(nodes))
            nodes[k] = {
                "id": k,
                "name": [term, term],
                "example": "",
                "note": "",
                "parts": "",
                "pairs": [],
                "origin": "phrase",
                "refs": sorted(mentions[doc][term])[:18],
            }
            if len(kept) >= 6:
                break
    return nodes


def build(course, rows, graph):
    store = DATA_ROOT.resolve()
    material = defaultdict(list)
    for r in rows:
        material[r["id"]].append(r)
    docs = {}
    spans = {}
    byfile = {}
    refs = {}
    positions = defaultdict(list)
    notes = {}
    scanned = locations = 0
    for mid, group in material.items():
        r = group[0]
        kind = r["source_kind"]
        title = r["title"]
        path = (store / r["storage_path"]).resolve()
        valid = path.is_relative_to(store / str(course)) and path.is_file()
        category = classify(title, kind)
        short = re.sub(
            r"\.(pdf|docx)$", "", title.replace("_", " "), flags=re.IGNORECASE
        )
        meta = {
            "id": mid,
            "course": course,
            "name": short if len(short) <= 48 else short[:45] + "…",
            "title": title,
            "type": category,
            "keys": [],
        }
        week = re.search(r"\b(?:wk|week|module)\s*0*(\d+)", title, re.IGNORECASE)
        if week:
            meta["week"] = int(week[1])
        pages = [(a["locator_index"], a["text"], a["pid"]) for a in group if a["text"]]
        if kind == "canvas_html" and valid and digest(path) == r["content_sha256"]:
            for url, label in re.findall(
                r"<a\s+([^>]+)>(.*?)</a>",
                path.read_text("utf8"),
                re.IGNORECASE | re.DOTALL,
            ):
                link = re.search(r"/files/(\d+)\b", url)
                if link:
                    notes.setdefault(mid, []).append(
                        (link[1], tidy(html.unescape(re.sub("<.*?>", "", label))))
                    )
        if r["file_id"]:
            byfile[r["file_id"]] = mid
        if kind == "pdf":
            meta["pdf"] = True
            cache = LOCAL / f"ocr-{course}-{mid}.json"
            if cache.is_file():
                try:
                    ocr = json.loads(cache.read_text("utf8"))
                    if (
                        isinstance(ocr, dict)
                        and str(ocr.get("sha256")).lower() == r["content_sha256"]
                        and isinstance(ocr.get("pages"), list)
                        and any(ocr["pages"])
                        and all(isinstance(page, str) for page in ocr["pages"])
                    ):
                        pages = [
                            (num, x, None) for num, x in enumerate(ocr["pages"], 1) if x
                        ]
                        meta["ocr"] = True
                        scanned += len(pages)
                except (OSError, KeyError, ValueError):
                    pass
        elif (
            kind == "attachment"
            and valid
            and path.suffix.lower() in (".docx", ".pptx")
            and digest(path) == r["content_sha256"]
        ):
            try:
                pages = office_pages(path)
            except (OSError, zipfile.BadZipFile, KeyError, ET.ParseError, RuntimeError):
                pages = []
        meta["sha"] = r["content_sha256"]
        meta["kind"] = kind
        meta["slides"] = path.suffix.lower() == ".pptx"
        for number, raw, pid in pages:
            if len(spans) > 35000:
                raise Problem("large")
            locations += 1
            raw = safe_body(raw, title.lower().strip() == "code")
            detail = lesson_parts(raw) if category == "class" else None
            if len(raw) > 1140:
                detail = None
            for i, txt in enumerate(blocks(raw)):
                key = f"m{mid}p{number}x{i}"
                if not txt.strip():
                    continue
                span = {
                    "k": key,
                    "doc": mid,
                    "page": number,
                    "slot": i,
                    "text": txt,
                    "pid": pid,
                }
                span["local"] = (
                    category in ("restricted", "practice")
                    or "[Access information omitted]" in txt
                )
                spans[key] = span
                meta["keys"].append(key)
                if not span["local"] and pid:
                    if detail and i == 0:
                        tkey = "t" + str(pid)
                        refs[tkey] = dict(
                            **detail, k=tkey, origin=key, file=title, sort=number
                        )
                        span["lesson"] = tkey
                        positions[pid].append(tkey)
                    else:
                        positions[pid].append(key)
        if not meta["keys"]:
            meta["partial"] = True
        docs[mid] = meta
    # Use actual module links. Date proximity alone is never evidence of an assigned text.
    for mid, targets in notes.items():
        host = docs[mid]
        if host["type"] != "list" and "week" not in host:
            continue
        for fileid, label in targets:
            if fileid not in byfile:
                continue
            paper = docs[byfile[fileid]]
            ref = next(
                (
                    k
                    for k in host["keys"]
                    if label
                    and label.casefold() in spans[k]["text"].casefold()
                    and not spans[k]["local"]
                ),
                None,
            )
            if ref:
                paper.setdefault("lists", []).append(ref)
            if host.get("week"):
                paper["week"] = host["week"]
            if paper["type"] == "reading" and 4 <= len(label) <= 55:
                paper["name"] = re.sub(
                    r"\.pdf$", "", label.replace("_", " "), flags=re.IGNORECASE
                ).replace(", ", " ")
    nodes = {}
    for a in graph:
        nid = "k" + str(a["id"])
        title = a["title"]
        summary = a["summary"] or ""
        short = summary.split("\n")[0]
        if not re.search(r"[\u3400-\u9fff]", short) or len(short) > 24:
            short = ""
        pairs = [
            [s, " ".join(x.values()) if isinstance(x, dict) else flatten(x)]
            for s, x in (a["study_translations"] or {}).items()
            if s and x
        ]
        if nid not in nodes:
            nodes[nid] = {
                "id": nid,
                "name": [title, a["localized"] or short or title],
                "note": summary
                + " "
                + (a["explanation"] or "")
                + " "
                + flatten((a["study_guide"] or {}).get("reason")),
                "example": a["example_text"] or "",
                "parts": flatten(a["explanation_parts"]),
                "pairs": pairs,
                "refs": [],
            }
        for pid in [a["source_passage_id"], *(a["passages"] or [])]:
            for key in positions.get(pid, []):
                if key not in nodes[nid]["refs"]:
                    nodes[nid]["refs"].append(key)
    nodes = {k: n for k, n in nodes.items() if n["refs"]}
    if not nodes:
        nodes = extract_terms(docs, spans)
    return {
        "course": course,
        "code": rows[0]["code"] if rows else "",
        "docs": {str(k): v for k, v in docs.items()},
        "spans": spans,
        "refs": refs,
        "nodes": nodes,
        "locations": locations,
        "ocr": scanned,
    }


_lock = threading.Lock()
_index = None


def library(db, course):
    global _index
    # Keep exactly one index. The cache cannot cross databases or courses.
    with _lock:
        version = revision(db, course)
        if version is None:
            db.rollback()
            raise Problem("missing")
        key = (db.get_bind(), course, version)
        if _index and _index[0] == key:
            db.rollback()
            return _index[1]
        rows, graph = batches(db, course)
        db.rollback()
        if (
            len(rows) > 25000
            or len(graph) > 4000
            or sum(len(x["text"] or "") for x in rows) > 24000000
        ):
            raise Problem("large")
        data = build(course, rows, graph)
        _index = (key, data)
        return data
