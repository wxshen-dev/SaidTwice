"""Bounded lookups for local classroom preparation."""
from sqlalchemy import Integer, String, cast, func, or_, select
from app.persistence.models import (
    AssessmentEvent as Event, CanvasLink, CanvasResource as Resource, Course, CourseModule as Module,
    Material, ModuleItem as Item, SourcePassage as Passage,
)


def schedule_query(course_ids):
    # Inspect timetable pages only, never load every reading or return raw text to the client.
    syllabus = select(Resource.course_id, Resource.material_id).where(
        Resource.course_id.in_(course_ids), Resource.resource_type == "syllabus",
        Resource.status == "ready").distinct().subquery()
    is_syllabus = or_(syllabus.c.material_id.is_not(None), Material.title.bool_op("~*")(r"syllab(us|i)|教学大纲|课程大纲"))
    outline = Material.title.bool_op("~*")(r"\m(course (outline|info(rmation)?|guide)|timetable|schedule|orientation)\M|课表|课程安排|课程信息")
    ranked = select(
        is_syllabus.label("is_syllabus"), outline.label("is_outline"), Course.id.label("course_id"),
        Course.code, Course.term, Material.id.label("document"), Passage.id.label("passage_id"),
        Passage.locator_kind, Passage.locator_index,
        func.left(Passage.text, 8000).label("body"),
        func.row_number().over(partition_by=Course.id, order_by=(
            is_syllabus.desc(), Material.id.desc(), Passage.locator_index, Passage.id)).label("position"),
    ).join(Material, Material.course_id == Course.id).outerjoin(
        syllabus, (syllabus.c.course_id == Course.id) & (syllabus.c.material_id == Material.id)).join(
        Passage, Passage.material_id == Material.id).where(
        Course.id.in_(course_ids), Material.status == "ready", Material.is_current,
        Material.source_kind.in_(["pdf", "canvas_html", "uploaded_text", "manual_text"]),
        or_(is_syllabus, outline, Material.title.bool_op("~*")(r"\m(calendar|class times|meeting times)\M")),
        or_(Passage.locator_index == 1, Passage.text.bool_op("~*")(r"[0-9]:[0-9]{2}|[0-9]/[0-9]|20[0-9]{2}-[0-9]|[0-9]\s*[ap]\.?m|"
                                   r"\m(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\M|"
                                   r"^\s*(session|week|module|lecture|class|lesson|unit|wk\.?)\s*#?\s*[0-9]|"
                                   r"(instructor|lecturer|professor)\s*[:：]|任课教师|授课教师|主讲教师")),
    ).subquery()
    return select(ranked).where(ranked.c.position <= 40).order_by(
        ranked.c.course_id, ranked.c.position)


def plans_query(course_ids):
    return select(Course.id, Course.class_plan, CanvasLink.external_course_id).outerjoin(
        CanvasLink, CanvasLink.course_id == Course.id).where(Course.id.in_(course_ids))


def timetable_sources_query(cid):
    # Prefer official planning documents. Do not auto-select transcripts or personal work.
    return select(Material.id, Material.title).join(Resource, (Resource.material_id == Material.id)
        & (Resource.course_id == Material.course_id)).where(
        Material.course_id == cid, Material.status == "ready", Material.is_current, Resource.status == "ready",
        Resource.resource_type.in_(["syllabus", "announcements", "files", "pages"]),
        or_(Resource.resource_type == "syllabus",
            Material.title.bool_op("~*")(r"\m(syllabus|orientation|timetable|calendar|schedule|rescheduled|meeting times|course information)\M|课表|课程安排"),
            (Resource.resource_type.in_(["pages", "announcements"]) &
             Material.title.bool_op("~*")(r"\m(class|lecture|session|meeting|cancelled|canceled|postponed)\M"))),
        ~Material.title.bool_op("~*")(r"\m(exam|quiz|submission|recording|feedback|grade|guide|check[- ]?in|office hours?|slides|class materials)\M")
    ).order_by(Material.title.ilike("%syllabus%").desc(), Material.id.desc()).limit(50)


def timetable_excerpts_query(course_id, ids):
    # Budget against actual text lengths. Prefer dated pages, keeping short tables intact.
    budget = 128000 // max(1, len(ids))
    dated = Passage.text.bool_op("~*")(
        r"[0-9]:[0-9]{2}|[0-9]/[0-9]|\m(mon|tue|wed|thu|fri|sat|sun)[a-z]*day\M|星期|周[一二三四五六日]")
    used = func.sum(func.least(func.length(Passage.text), 8000) + 60).over(
        partition_by=Material.id, order_by=(dated.desc(), Passage.locator_index, Passage.id),
        rows=(None, -1))
    pages = select(Material.id.label("doc"), Material.title, Passage.id, Passage.locator_index,
                   (budget - func.coalesce(used, 0)).label("remaining")).join(
        Passage, Passage.material_id == Material.id).where(
        Material.course_id == course_id, Material.is_current, Material.status == "ready",
        Material.id.in_(ids)).subquery()
    return select(pages.c.doc, pages.c.title, pages.c.id, func.left(
        Passage.text, cast(func.least(8000, pages.c.remaining), Integer))).join(
        Passage, Passage.id == pages.c.id).where(pages.c.remaining > 0).order_by(
        pages.c.doc, pages.c.locator_index, pages.c.id)


def notices_query(course_ids):
    # Only dated changes and cancellations. Preserve a locator for the original announcement.
    return select(Resource.course_id, Resource.title, Material.id, func.left(Passage.text, 1000)).join(
        Material, (Resource.material_id == Material.id) & (Resource.course_id == Material.course_id)
    ).join(Passage, Passage.material_id == Material.id).where(
        Resource.course_id.in_(course_ids), Resource.resource_type == "announcements",
        Resource.status == "ready", Material.is_current, Material.status == "ready",
        Resource.title.bool_op("~*")(r"\m(moved|rescheduled|postponed|no class|cancelled|canceled|schedule change|time change)\M"),
        Passage.locator_index <= 6
    ).order_by(Material.id.desc(), Passage.locator_index, Passage.id).limit(300)


def modules_query(course_ids):
    # Deadlines can match a module to a known class date, never define a meeting.
    return select(Module.course_id, Module.id, Module.title, func.array_agg(Event.due_at).label("dates")).outerjoin(
        Item, (Item.module_id == Module.id) & ~Item.locked).outerjoin(
        Resource, (Item.canvas_resource_id == Resource.id) & (Resource.course_id == Module.course_id)
        & (Resource.resource_type == "assignments")).outerjoin(
        Event, (Event.course_id == Module.course_id) & (Event.origin == "canvas_assignment")
        & (cast(Event.external_id, String) == Resource.external_id)
        & Event.activity_kind.in_(["reading", "class", "preparation", "assignment"])
    ).where(Module.course_id.in_(course_ids)).group_by(Module.id).order_by(
        Module.course_id, Module.position, Module.id).limit(100 * len(course_ids))


def sample_text_query(course_id, ids):
    ranked = select(Passage.id, Passage.material_id, func.row_number().over(
        partition_by=Passage.material_id, order_by=(Passage.locator_index, Passage.id)
    ).label("n")).join(Material, Material.id == Passage.material_id).where(
        Material.course_id == course_id, Material.id.in_(ids), Material.is_current,
        Material.status == "ready").subquery()
    return select(ranked.c.material_id, func.left(Passage.text, 1500)).join(
        Passage, ranked.c.id == Passage.id).where(ranked.c.n <= 4).order_by(
        ranked.c.material_id, ranked.c.n)


def sources_query(course_id, module_id, number=None):
    allowed = ~select(Event.id).where(Event.course_id == course_id, Event.origin == "canvas_assignment",
             Resource.resource_type == "assignments", cast(Event.external_id, String) == Resource.external_id,
             or_(Event.ai_policy == "prohibited", Event.kind == "exam", Event.activity_kind == "quiz")).exists()
    syllabus = (Resource.resource_type == "syllabus") | (
        (Resource.resource_type == "files") & Material.title.ilike("%syllabus%"))
    match = syllabus
    if module_id is not None or number:
        linked = select(Item.canvas_resource_id).where(Item.module_id == module_id, ~Item.locked)
        parent = Resource.id.in_(linked) if module_id is not None else False
        if number:
            notice = (Resource.resource_type == "announcements") & ~Resource.title.bool_op("~*")(
                r"\m(moved|rescheduled|postponed|no class|cancelled|canceled|schedule change)\M"
            ) & Resource.title.bool_op("~*")(
                rf"\m(session|module|week|lecture|unit|lesson|class|wk\.?)\s*#?\s*0*{number}\M|第\s*0*{number}\s*(周|课|讲|单元)")
            parent = or_(parent, notice)
        direct = select(func.unnest(Resource.file_ids).label("file_id")).where(
            Resource.course_id == course_id, parent,
            Resource.status == "ready", allowed,
            ~Resource.title.bool_op("~*")(r"\m(exam|quiz|midterm|final examination)\M"),
            Resource.resource_type.in_(["pages", "assignments", "announcements"])
        ).subquery()
        match = or_(parent, (Resource.resource_type == "files") &
                    Resource.external_id.in_(select(cast(direct.c.file_id, String))))
        if module_id is None:
            match = or_(syllabus, match)
    # A single, reviewable set of excerpts from locally readable Canvas sources.
    return select(Material.id, Material.title, Material.source_kind).join(
        Resource, Resource.material_id == Material.id).where(
        Resource.course_id == course_id, Material.course_id == course_id, match,
        Resource.status == "ready", Material.status == "ready", Material.is_current,
        Resource.resource_type.in_(["pages", "files", "assignments", "announcements", "syllabus"]),
        ~Material.title.bool_op("~*")(r"\m(exam|quiz|midterm|final examination)\M"), allowed,
        select(Passage.id).where(Passage.material_id == Material.id).exists()
    ).order_by((Resource.resource_type == "files").desc(), Material.id).limit(13)
