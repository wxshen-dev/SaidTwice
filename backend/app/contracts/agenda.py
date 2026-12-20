"""Local dates and source references for the cross-course calendar."""
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

from app.contracts.live import ClassSlot


class AgendaCourse(BaseModel):
    id: int
    code: str | None
    name: str
    term: str | None


class Meeting(ClassSlot):
    previous_start: datetime | None
    online: bool


class DayOff(BaseModel):
    course_id: int
    day: date
    source_id: int
    source: Literal["announcement", "syllabus", "course_material"]


class Deadline(BaseModel):
    id: int
    course_id: int
    title: str
    due_at: datetime
    origin: Literal["manual", "canvas_assignment", "canvas_quiz"]
    kind: Literal["assignment", "exam"]
    activity_kind: str | None


class AgendaPage(BaseModel):
    courses: list[AgendaCourse]
    slots: list[Meeting]
    days_off: list[DayOff]
    deadlines: list[Deadline]
    next_after: int | None
    truncated: bool
