"""A course-wide view, independent of the concepts on the map."""

from typing import Literal
from uuid import UUID

from pydantic import Field

from app.contracts.study_ai import Strict, StudyText

Role = Literal[
    "class", "assignment", "reading", "syllabus", "assessment", "sample", "other"
]


class Selection(Strict):
    ticket: UUID
    materials: dict[int, Role] = Field(min_length=1, max_length=50)
    permitted: Literal[True]
    provider: Literal["codex_cli"]


class Finding(Strict):
    summary: StudyText
    refs: list[int]


class Action(Strict):
    """One performance in one setting. The first reference anchors its scope."""

    basis: Literal[
        "stated", "classroom", "historical", "inferred", "practice", "uncertain"
    ]
    context: StudyText
    scope_quote: str = Field(max_length=180)
    demonstrate: StudyText
    boundary: StudyText
    refs: list[int] = Field(min_length=1)


class Standard(Strict):
    skill: StudyText
    actions: list[Action] = Field(min_length=1)


class SourceUse(Strict):
    role: Literal["supports", "qualifies", "background", "unresolved"]
    reason: StudyText
    refs: list[int] = Field(min_length=1)


class Profile(Strict):
    source_use: list[SourceUse]
    priority: Finding
    depth: Finding
    standards: list[Standard]
    reasoning: Finding
    assessment: Finding
    grading: Finding
