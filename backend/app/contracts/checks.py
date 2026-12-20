"""One local action or one separately authorized batch."""

from typing import Literal
from uuid import UUID

from pydantic import Field

from app.contracts.study_ai import Strict


class Refill(Strict):
    ticket: UUID
    key: str
    permitted: Literal[True]
    provider: Literal["codex_cli"]


class Action(Strict):
    action: Literal["start", "answer", "next", "skip", "sources", "pause"]
    step: int
    first: int | None = None
    interests: dict[int, int] = Field(default_factory=dict, max_length=500)
    answer: int | list[int] | None = None
    seconds: int = Field(default=0, ge=0, le=1800)


class Text(Strict):
    en: str
    zh: str


class Option(Strict):
    term: Text
    meaning: Text


class Question(Strict):
    node: int
    level: Literal["definition", "distinction"]
    kind: Literal["choice", "tf"]
    question: Text
    options: list[Option]
    truth: bool
    feedback: Text
    refs: list[str]


class Generated(Strict):
    items: list[Question]
