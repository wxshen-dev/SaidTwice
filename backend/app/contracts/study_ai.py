"""Structured outputs are suggestions. Only local identifiers resolve sources."""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Provider = Literal["codex_cli", "claude_cli"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Consent(Strict):
    provider: Provider
    permitted: Literal[True]


class Selection(Consent):
    materials: list[int] = Field(max_length=150)


class Prepare(Selection):
    notes: str = Field(max_length=24000)
    previous: str = Field(max_length=5000)


class Ask(Consent):
    question: str = Field(max_length=5000)
    previous_ids: list[int] = Field(max_length=6)
    share_brief: bool
    image: str | None = Field(default=None, max_length=5_600_000)


class Brief(Strict):
    background: str = Field(min_length=1, max_length=5000)


class HighlightText(Strict):
    stars: int = Field(ge=1, le=3)
    title: str = Field(min_length=1, max_length=180)
    title_zh: str = Field(min_length=1, max_length=180)
    takeaway: str = Field(min_length=1, max_length=1200)
    takeaway_zh: str = Field(min_length=1, max_length=1200)
    reason: str = Field(min_length=1, max_length=500)
    reason_zh: str = Field(min_length=1, max_length=500)


class Highlight(HighlightText):
    segment_id: int


class Recap(Strict):
    highlights: list[Highlight] = Field(max_length=50)


class ReviewInputs(Consent):
    slide_ids: list[int] = Field(default_factory=list, max_length=50)


class SlideHighlight(HighlightText):
    segment_id: int | None
    slide_id: int | None


class SlideRecap(Strict):
    highlights: list[SlideHighlight] = Field(max_length=50)


class AcceptRecap(Strict):
    include_transcript: bool = False
    token: str
    selected: list[int] = Field(min_length=1, max_length=50)


class Theme(Strict):
    id: str
    name: str = Field(min_length=1, max_length=240)
    name_zh: str
    question: str = Field(max_length=240)
    question_zh: str


class Part(Strict):
    title: str = Field(min_length=1, max_length=240)
    title_zh: str
    meaning: str = Field(min_length=1, max_length=3000)
    meaning_zh: str
    example: str = Field(max_length=3000)
    example_zh: str


class StudyText(Strict):
    en: str = Field(min_length=1, max_length=800)
    zh: str = Field(min_length=1, max_length=800)


class Outcome(Strict):
    label: StudyText
    feedback: StudyText


class Interaction(Strict):
    mode: Literal["choice", "explore"]
    prompt: StudyText
    options: list[Outcome] = Field(min_length=2, max_length=6)
    correct: int | None


class LearningDifficulty(Strict):
    level: Literal["straightforward", "moderate", "challenging"]
    reason: StudyText


class StudyGuide(Strict):
    depth: Literal["exam", "core", "brief"]
    basis: Literal["assessment", "teaching", "foundation", "background"]
    reason: StudyText
    difficulty: LearningDifficulty | None = None
    class_case: StudyText | None = None
    scenario: StudyText | None
    reasoning: StudyText | None
    exercise: Interaction | None


class SavedGuide(StudyGuide):
    supplement: list[Part] = Field(default_factory=list, max_length=10)


class Topic(Strict):
    guide: StudyGuide | None = None
    id: str
    group: str
    title: str = Field(min_length=1, max_length=240)
    title_zh: str
    meaning: str = Field(min_length=1, max_length=4000)
    meaning_zh: str
    refs: list[int] = Field(min_length=1, max_length=16)
    question: str
    question_zh: str
    parts: list[Part] = Field(min_length=1, max_length=10)
    contrast: str
    contrast_zh: str
    check: str
    check_zh: str
    answer: str
    answer_zh: str


class Link(Strict):
    source: str
    target: str
    label: str = Field(min_length=1, max_length=160)
    label_zh: str


class Pathway(Strict):
    question: str = Field(min_length=1, max_length=240)
    question_zh: str
    steps: list[str] = Field(min_length=2, max_length=30)


class CourseCue(Strict):
    node: str
    passage: int
    kind: Literal["exam_mention", "class_question", "discussion", "rubric", "reading", "explanation"]
    quote: str = Field(min_length=4, max_length=280)
    question: str = Field(min_length=1, max_length=200)
    question_zh: str = Field(min_length=1, max_length=240)
    expectation: str = Field(min_length=1, max_length=500)
    expectation_zh: str = Field(min_length=1, max_length=500)


class LessonPriority(Strict):
    node: str
    concept: StudyText
    depth: Literal["exam", "core", "brief"]
    passage: int


class InsightCitation(Strict):
    passage: int
    kind: Literal["class", "reading", "assignment", "rubric", "syllabus", "assessment", "sample", "other"]
    quote: str = Field(min_length=1, max_length=360)


class TeachingInsight(Strict):
    node: str
    facet: Literal["priority", "depth", "reasoning", "assessment", "grading"]
    scope: Literal["course", "class", "assignment", "exam", "historical"]
    title: StudyText
    expectation: StudyText
    check: StudyText
    limit: StudyText
    citations: list[InsightCitation] = Field(min_length=1, max_length=6)


class InsightReview(Strict):
    decision: Literal["open", "useful", "disputed"]
    note: str = Field(max_length=1500)


class TeachingTrace(Strict):
    """One teaching sequence. Only passage IDs, never generated answers or quotes."""
    explanation: list[int]
    question: list[int]
    feedback: list[int]
    emphasis: list[int]
    assessment: list[int]
    qualification: list[int]
    unresolved: list[int]


class MapDraft(Strict):
    priorities: list[LessonPriority] = Field(default_factory=list, max_length=100)
    teaching: list[TeachingTrace] = Field(default_factory=list)
    insights: list[TeachingInsight] = Field(default_factory=list, max_length=25)
    cues: list[CourseCue] = Field(max_length=60)
    groups: list[Theme] = Field(min_length=1, max_length=15)
    nodes: list[Topic] = Field(min_length=1, max_length=100)
    edges: list[Link] = Field(max_length=300)
    routes: list[Pathway] = Field(max_length=20)
    goals: list[str] = Field(max_length=15)
    gaps: list[str] = Field(max_length=20)
    goals_zh: list[str] = Field(max_length=15)
    gaps_zh: list[str] = Field(max_length=20)


class AcceptMap(Strict):
    token: str


class ProposedClass(Strict):
    number: int = Field(ge=1, le=999)
    day: str = Field(pattern=r"^\d{4}-\d\d-\d\d$")
    start: str = Field(pattern=r"^\d\d:\d\d$")
    end: str | None = Field(pattern=r"^\d\d:\d\d$")
    passage: int
    quote: str = Field(min_length=5, max_length=300)


class ProposedSchedule(Strict):
    classes: list[ProposedClass] = Field(max_length=100)
