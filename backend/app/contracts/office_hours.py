from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Prior(Strict):
    question: str = Field(min_length=1, max_length=1600)
    response: str = Field(min_length=1, max_length=1500)


class Learning(Strict):
    focus: str
    approach: str
    open: str


class Context(Strict):
    question: str = Field(min_length=1, max_length=1600)
    language: Literal["zh", "en", "bi"]
    excerpts: list[str] = Field(max_length=10)
    topics: list[str] = Field(max_length=4)
    history: list[Prior] = Field(max_length=5)
    pinned: str | None
    focus: str = Field(default="", max_length=600)
    learning: list[Learning] = Field(default_factory=list, max_length=3)


class Paragraph(Strict):
    kind: Literal[
        "class", "reading", "material", "explain", "example", "method", "limits"
    ]
    sources: list[str]
    heading: str
    text: str


class Answer(Strict):
    paragraphs: list[Paragraph]
    title: str
    learning: Learning
    suggestions: list[str]


class HistoryItem(Prior):
    refs: list[str] = Field(max_length=10)
    topics: list[str] = Field(max_length=4)
    cited: list[str] = Field(max_length=10)
    note: Learning
    course: int


class Ticket(Strict):
    ticket: str = Field(pattern="^[a-f0-9]{32}$")


class Ask(Ticket):
    authorization: Literal["OpenAI via Codex CLI · one request"]
    question: str = Field(min_length=1, max_length=1600)
    language: Literal["zh", "en", "bi"]
    history: list[HistoryItem] = Field(default_factory=list, max_length=5)
    key: str | None = Field(default=None, pattern="^[0-9a-f]{48}$")
    focus: str = Field(default="", max_length=600)
    focus_refs: list[str] = Field(default_factory=list, max_length=10)
    pinned: str | None = None

    @model_validator(mode="after")
    def bounded(self):
        if not self.question.strip() or any(
            len(t) > 180 for h in self.history for t in h.note.model_dump().values()
        ):
            raise ValueError("Check question and notes")
        if self.key and not self.history:
            raise ValueError("Missing prior exchange")
        if any(len(k) > 64 for h in self.history for k in h.refs + h.topics + h.cited):
            raise ValueError("Invalid reference")
        if any(
            len(v) > 64
            for v in self.focus_refs + ([self.pinned] if self.pinned else [])
        ):
            raise ValueError("Invalid selected reference")
        if self.focus_refs and not self.focus:
            raise ValueError("Missing focus")
        return self
