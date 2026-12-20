"""Read one course, build lesson sets and mix in relevant saved alternatives."""

from collections import defaultdict
from dataclasses import dataclass, field

from sqlalchemy import select

from app.core.errors import UseCaseError
from app.integrations.office_codex import Problem
from app.persistence import checks
from app.services.graph import review_scope, review_weeks
from app.services.office_hours.library import library
from app.services.office_hours.tutor import source

from .questions import MAX_MAIN, Note, bi, digest, local


def note_from(row, node):
    translations = row.study_translations or {}

    def pair(text):
        if text:
            zh = (translations.get(text) or {}).get("zh")
            return bi(" ".join(text.split()), " ".join((zh or text).split()))

    # Prefer a translated classroom clue over an untranslated short description.
    parts = [
        {"term": pair(p["title"]), "meaning": pair(p["what"])}
        for p in row.explanation_parts or []
        if p.get("title") and p.get("what")
    ]
    definition = pair(row.summary)
    if translations and row.summary not in translations and row.example_text:
        definition = None
    return Note(
        row.id,
        bi(*node["name"]),
        row.depth or "unknown",
        row.summary,
        definition,
        pair(row.example_text),
        pair(row.traps_text),
        parts,
        set(),
        set(),
        node["refs"],
    )


def lesson_groups(course, db, rows):
    scopes = {n.id: review_scope(n.reference_key) for n in rows}
    saved = defaultdict(list)
    for i, day in scopes.items():
        if day and day != "overview":
            saved[day].append(i)
    if saved:
        return dict(sorted(saved.items()))
    inferred = review_weeks(course, scopes, db)
    return {w["day"]: w["ids"] for w in inferred} or {"course": list(scopes)}


def linked_notes(db, course, index):
    rows = db.execute(checks.concepts(course)).all()
    groups = lesson_groups(course, db, rows)
    selected = {i for ids in groups.values() for i in ids}
    notes = {
        r.id: note_from(r, index["nodes"][f"k{r.id}"])
        for r in rows
        if r.id in selected and f"k{r.id}" in index["nodes"]
    }
    edges = db.execute(checks.relations(course)).all()
    if len(edges) > 16000:
        raise UseCaseError("too_large", "Too many links for a local check.")
    for a, b, kind in edges:
        for i, j in ((a, b), (b, a)):
            if i not in notes:
                continue
            if kind == "review_link":
                notes[i].groups.add(j)
            elif j in notes:
                notes[i].related.add(j)
    return groups, notes


def contrasts(items):
    links = {
        (q["node"], o.get("target"), q["level"])
        for q in items
        if q["kind"] == "choice"
        for o in q["options"][1:]
    }
    return {a for a, b, level in links if (b, a, level) in links}


@dataclass
class Lesson:
    day: str
    version: str
    notes: list[Note]
    main: list[dict]
    spare: list[dict]
    missing: list[Note]
    state: dict = field(default_factory=dict)
    step: int = 0

    @property
    def questions(self):
        return {q["id"]: q for q in self.main + self.spare}

    def mix(self, extras):
        """Keep mutually useful contrasts and never replace a question mid-session."""
        paired = contrasts(self.main)
        for i, q in enumerate(self.main):
            other = extras.get(q["node"])
            if not other or len(q["targets"]) > 1:
                continue
            if q["node"] in paired:
                self.spare.append(other)
            else:
                self.spare.append(q)
                self.main[i] = other
        covered = {i for q in self.main for i in q["targets"]}
        for n in self.notes:
            if n.id not in covered and n.id in extras:
                (self.main if len(self.main) < MAX_MAIN else self.spare).append(
                    extras[n.id]
                )
        self.missing = [n for n in self.missing if n.id not in extras]
        if form := self.state.get("form"):
            all_items = self.questions
            self.main = [all_items.pop(key) for key in form]
            self.spare = list(all_items.values())


@dataclass
class Bank:
    course: int
    index: dict
    lessons: dict[str, Lesson]
    signatures: dict[int, str]


def assemble(day, notes, signatures):
    main, spare = local(notes)
    version = digest(
        [day, [signatures[n.id] for n in notes], [q["id"] for q in main + spare]]
    )
    tested = {i: q for q in main for i in q["targets"]}
    alternatives = {q["node"] for q in spare}
    missing = [
        n
        for n in notes
        if n.id not in tested
        or (
            tested[n.id]["method"] in ("summary", "example")
            and n.id not in alternatives
        )
    ]
    missing.sort(
        key=lambda n: (
            n.id not in tested,
            n.priority,
            sum(any(n.proximity(other)) for other in n.neighbors(notes)[:2]),
        ),
        reverse=True,
    )
    return Lesson(day, version, notes, main, spare, missing)


def load(db, course):
    try:
        index = library(db, course)
    except Problem as exc:
        if str(exc) == "missing":
            raise UseCaseError("not_found", "Course not found.") from exc
        raise UseCaseError(
            "unavailable", "Could not read the course source index."
        ) from exc
    groups, notes = linked_notes(db, course, index)
    signatures = {
        i: digest(
            [
                i,
                n.name,
                n.summary,
                n.parts,
                n.example,
                n.trap,
                sorted(n.related),
                [(k, source(index, k)["text"]) for k in n.refs],
            ]
        )
        for i, n in notes.items()
    }
    lessons = {}
    for day, ids in groups.items():
        group = [notes[i] for i in ids if i in notes]
        if group:
            lesson = assemble(day, group, signatures)
            lessons[lesson.version] = lesson
    if lessons:
        for row in db.scalars(
            select(checks.LessonCheck).where(
                checks.LessonCheck.course_id == course,
                checks.LessonCheck.version.in_(lessons.keys()),
            )
        ):
            lesson = lessons[row.version]
            lesson.state = row.state
            lesson.step = row.step
        v = checks.Variant
        extras = {
            row.concept_id: row.question
            for row in db.scalars(
                select(v).where(
                    v.course_id == course, v.signature.in_(signatures.values())
                )
            )
        }
        for lesson in lessons.values():
            lesson.mix(extras)
    return Bank(course, index, lessons, signatures)
