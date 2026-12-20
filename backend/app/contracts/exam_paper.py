"""Transport and private inference contracts for original practice papers."""

from typing import Literal
from uuid import UUID

from pydantic import Field

from app.contracts.professor import Selection
from app.contracts.study_ai import Strict


class Permission(Strict):
    ticket: UUID
    permitted: Literal[True]
    provider: Literal["codex_cli"]


class Generate(Selection):
    gap_id: int | None = Field(default=None, gt=0)
    minutes: int | None = Field(default=None, ge=1, le=1440)
    count: int | None = Field(default=None, ge=1, le=100)
    points: int | None = Field(default=None, ge=1, le=10000)
    use_profile: bool = True


class Edit(Strict):
    version: int = Field(ge=0)
    action: Literal["start", "save", "pause", "resume", "submit"]
    answers: dict[str, str] = Field(default_factory=dict, max_length=500)
    flags: list[int] = Field(default_factory=list, max_length=100)
    position: int = Field(default=0, ge=0)


class Text(Strict):
    en: str = Field(min_length=1)
    zh: str = Field(min_length=1)


class Criterion(Strict):
    label: Text
    points: int = Field(ge=1, le=10000)


class Part(Strict):
    kind: Literal["write", "number", "choice"]
    ask: Text
    criteria: list[Criterion] = Field(min_length=1, max_length=15)
    key: str
    guide: Text


class Question(Strict):
    title: Text
    case: Text
    choices: list[Text]
    parts: list[Part] = Field(min_length=1, max_length=50)
    concept_id: int
    refs: list[int] = Field(min_length=1)
    extension: Text


class Paper(Strict):
    minutes: int = Field(ge=1, le=1440)
    aids: Text
    format_note: Text
    rule_refs: list[int]
    questions: list[Question] = Field(min_length=1, max_length=100)


class Mark(Strict):
    part: str
    scores: list[int]
    comment: Text


class Assessment(Strict):
    marks: list[Mark]
