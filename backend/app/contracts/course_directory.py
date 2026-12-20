"""A course folder contains provenance and meeting times, never the document text."""
from datetime import datetime, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.contracts.schemas import CourseRead


class CourseCorrection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    instructor: str | None = Field(default=None, max_length=160)
    term: str | None = Field(default=None, max_length=80)


class FieldSource(BaseModel):
    kind: Literal["record", "syllabus", "course_material", "name", "code", "conflict"]
    material_id: int | None = None
    passage_id: int | None = None
    locator_kind: str | None = None
    locator_index: int | None = None


class ClassDate(BaseModel):
    start: datetime
    end: datetime | None
    previous_start: datetime | None
    source: Literal["announcement", "syllabus", "reviewed", "course_material"]
    source_id: int


class WeeklyTime(BaseModel):
    day: str
    start: time
    end: time
    source: FieldSource


class SyncState(BaseModel):
    status: str
    time: datetime
    attention: int
    lists: list[str]
    failed: bool


class CourseFolder(CourseRead):
    instructor_source: FieldSource | None
    term_source: FieldSource | None
    linked: bool
    sync: SyncState | None
    slots: list[ClassDate]
    weekly: list[WeeklyTime]


class DirectoryPage(BaseModel):
    items: list[CourseFolder]
    next_after: int | None
