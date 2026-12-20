"""Selections identify local records. The browser cannot supply grades or citations."""

from typing import Literal

from pydantic import Field

from app.contracts.exam_paper import Permission
from app.contracts.study_ai import Strict, StudyText


class Selection(Strict):
    items: list[str] = Field(min_length=1, max_length=20)


class Analyze(Selection, Permission):
    digest: str = Field(min_length=64, max_length=64)


class Finding(Strict):
    skill: StudyText
    observation: StudyText
    next_step: StudyText
    concept: int = Field(ge=0)


class FeedbackCheck(Strict):
    ref: int = Field(ge=1)
    quote: str = Field(min_length=1)
    kind: Literal["correction", "praise", "administrative", "unclear"]
    gaps: list[Finding]


class Skill(Finding):
    status: Literal["meets", "developing", "mixed", "unknown"]
    target: int = Field(ge=0, le=5)
    shown: int = Field(ge=0, le=5)
    expectation: StudyText
    refs: list[int] = Field(min_length=1)


class Review(Strict):
    feedback: list[FeedbackCheck]
    skills: list[Skill] = Field(min_length=1, max_length=24)
