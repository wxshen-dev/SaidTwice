"""Combine dated local source records and reviewed schedules before applying notices."""
import re
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta

from app.core.config import settings
from app.services.class_context import match_module
from app.services.course_identity import term_labels
from app.persistence.class_context import schedule_query, notices_query, plans_query, modules_query

_MONTH = r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
_CLOCK = r"(\d{1,2}(?::\d{2})?)\s*(?:([ap])\.?m\.?)?"
_CLOCKS = re.compile(rf"(?<![\d:/-]){_CLOCK}\s*(?:[-–—]|to)\s*{_CLOCK}(?![\d:/-])", re.I)
_WEEKDAY = re.compile(r"\b(Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)s?\b", re.I)
_DATE = re.compile(rf"\b(?:(20\d\d)-(\d{{1,2}})-(\d{{1,2}})|({_MONTH})\.?\s+(\d{{1,2}})(?:,?\s+(20\d\d))?|(\d{{1,2}})/(\d{{1,2}})(?:/(20\d\d))?)\b", re.I)
_HEADING = re.compile(r"^(?:session|week|module|lecture|class|lesson|unit|wk\.?)\s*#?\s*(\d{1,3})\b", re.I)
_SKIP = re.compile(r"\b(?:no class|holidays?|break|exam(?:ination)?|midterm|quiz|office hours?|cancell?ed|due|deadline)\b", re.I)
_OFF = re.compile(r"^(?:no class(?:es)?|class cancell?ed|holidays?|"
                  r"(?:fall|autumn|winter|spring|summer|thanksgiving|semester|midterm|reading) break)\b", re.I)


def _time_range(line):
    intervals = []
    for a, am, b, bm in _CLOCKS.findall(line):
        # A trailing meridiem may apply to both ends, e.g. 2–4 pm or 11–1 pm.
        if bm and not am:
            start_hour, end_hour = (int(item.split(":")[0]) % 12 for item in (a, b))
            if start_hour < end_hour:
                am = bm
            elif start_hour > end_hour and bm.lower() == "p":
                am = "a"
        if bool(am) != bool(bm) or (not am and (":" not in a or ":" not in b)):
            continue
        try:
            start, end = [datetime.strptime(value + suffix + "m", "%I:%M%p" if ":" in value else "%I%p").time()
                          if suffix else datetime.strptime(value, "%H:%M").time()
                          for value, suffix in ((a, am), (b, bm))]
        except ValueError:
            continue
        if start < end:
            intervals.append((start, end))
    return intervals[0] if len(intervals) == 1 and not _SKIP.search(line) else None


def _month(name):
    return datetime.strptime(name[:3], "%b").month


def _calendar_date(match, year):
    iso, month, day, name, named_day, named_year, mm, dd, numeric_year = match.groups()
    year = iso or named_year or numeric_year or year
    if not year:
        return None
    try:
        return date(int(year), _month(name) if name else int(month or mm), int(day or named_day or dd))
    except ValueError:
        return None


def _date_row(text, year):
    text = text.lstrip(" :|–—-")
    weekday = _WEEKDAY.match(text)
    if weekday:
        text = text[weekday.end():].lstrip(" .,")
    match = _DATE.match(text)
    if not match or not (when := _calendar_date(match, year)):
        return None
    if weekday and weekday[1][:3].lower() != when.strftime("%a").lower():
        return None
    return when, text[match.end():]


_DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_MEETING = re.compile(r"\b(?:class(?:es)?|meetings?|meets|course|lectures?|schedule|labs?|seminars?)\b|"
                      r"^time\s*[:：]|上课时间|授课时间|课程时间", re.I)
_NOT_WEEKLY = re.compile(r"办公时间|答疑|考试|截止|停课|辅导|\b(?:tutoring|consultation|advising)\b|"
                         rf"\b{_MONTH}\.?\s+\d|\d/\d|20\d\d-\d|\d+月\d+日", re.I)


def weekly_times(lines):
    """Read advertised meeting patterns without inventing dates for the calendar."""
    weekly = defaultdict(set)
    for line in lines:
        line = line.strip()
        if _HEADING.match(line) or not _MEETING.search(line) or _NOT_WEEKLY.search(line):
            continue
        interval = _time_range(line.replace("至", "-").replace("：", ":"))
        if interval:
            for day in _WEEKDAY.findall(line):
                weekly[day[:3].lower()].add(interval)
            for day in re.findall(r"(?:周|星期)([一二三四五六日天])", line):
                weekly[_DAYS["一二三四五六日".index(day.replace("天", "日"))]].add(interval)
    return weekly


def meetings(text, term, *, days_off=None):
    # PDF extraction can wrap a schedule cell across a newline.
    text = re.sub(rf"({_MONTH})[ \t]*\n\s*(\d{{1,2}})\b", r"\1 \2", text, flags=re.I)
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    years = set(re.findall(r"20\d{2}", term))
    if not years:
        years = set(re.findall(r"20\d{2}", " ".join(term_labels(lines))))
    year = next(iter(years)) if len(years) == 1 else None
    weekly = weekly_times(lines)
    session = None
    for index, line in enumerate(lines):
        heading = _HEADING.match(line)
        if heading:
            session = int(heading[1])
            line = line[heading.end():]
        first = re.match(r"^(\d{1,3})\s+", line)
        parsed = _date_row(line[first.end():] if first else line, year)
        if not parsed:
            if not heading or _SKIP.search(line):
                session = None
            continue
        when, tail = parsed
        following = lines[index + 1] if index + 1 < len(lines) else ""
        label = tail.strip(" .:|–—-") or following
        if _OFF.match(label):
            if days_off is not None:
                days_off.add(when)
            session = None
            continue
        last = re.match(r"^\s+(\d{1,3})\b(?!:|\s*[ap]\.?m)", tail, re.I)
        number = int(first[1]) if first else session or (int(last[1]) if last else None)
        session = None
        if not number or _SKIP.search(line) or re.match(r"^(?:midterm exam|final exam)", following, re.I):
            continue
        interval = _time_range(tail)
        if not interval:
            times = weekly.get(when.strftime("%a").lower(), set())
            if len(times) != 1 or _CLOCKS.search(tail):
                continue
            interval = next(iter(times))
        yield when, interval[0], interval[1], number


def resolve_notice(slot, notices, *, unique_number=True, cancellations=None):
    cid, day, start, end, number = slot

    def cancel(source):
        if cancellations is not None:
            cancellations[cid, day] = (source, "announcement")

    changes = set()
    for title, source, body in notices:
        # Relative cancellations need a date anchor. Suppress an uncertain class instead of
        # assigning an invented end time or predicting a replacement from deadlines.
        cancelled = re.search(r"\b(?:no class|cancell?ed)\b", title, re.I)
        dates = [_calendar_date(m, day.year) for m in _DATE.finditer(title)]
        if cancelled and dates:
            if dates == [day]:
                return cancel(source)
            continue
        anchor = _DATE.search(body)
        if not anchor or not (target := _calendar_date(anchor, day.year)):
            continue
        if re.search("no class next week", title, re.I):
            if (day - timedelta(days=day.weekday())) == (target - timedelta(days=target.weekday()) + timedelta(days=7)):
                return cancel(source)
        if not re.search(rf"\b(?:session|lecture|week|class|lesson|unit|module)\s*#?\s*0*{number}\b", title, re.I):
            continue
        # A week number alone cannot identify one of several class meetings.
        if cancelled:
            if target == day:
                return cancel(source)
            continue
        if not unique_number:
            continue
        interval = _time_range(body)
        if interval and dates == [target] and abs((day - target).days) <= 14:
            changes.add((cid, target, *interval, number, source, "announcement"))
    if len(changes) > 1:
        return None
    return next(iter(changes), slot + (None, "syllabus"))


def online_notice(notices, source, day, start, end):
    # Only a delivery mode stated in the same dated interval, never a link or an upload instruction.
    for _, doc, body in notices:
        if doc != source or not (stamp := _DATE.search(body)):
            continue
        if _calendar_date(stamp, day.year) == day and _time_range(body) == (start, end):
            if re.search(r"(?:,\s*|\(\s*|\b(?:held|meet)\s+)online\s*\)?[.!]?\s*$", body, re.I):
                return True
    return False


def schedule_pages(course_ids, db):
    pages = defaultdict(list)
    for row in db.execute(schedule_query(course_ids)):
        pages[row.course_id].append(row)
    return pages


def timetable(course_ids, pages, db):
    """Shared class dates with reviewed plans, rescheduling and cancellations applied."""
    documents = defaultdict(list)
    links = {}
    plans = {}
    for cid, plan, external in db.execute(plans_query(course_ids)):
        if external:
            links[cid] = external
        if plan:
            plans[cid] = plan
    for cid, rows in pages.items():
        for row in rows:
            term = row.term if re.search(r"20\d{2}", row.term or "") else row.code or ""
            documents[(cid, row.document, term, row.is_syllabus)].append(row.body)
    notices = defaultdict(list)
    for course_id, title, source, text in db.execute(notices_query(course_ids)):
        notices[course_id].append((title, source, text))
    planned = {}
    cancellations = {}
    for cid, plan in plans.items():
        for row in plan:
            key = (cid, date.fromisoformat(row["day"]), time.fromisoformat(row["start"]),
                   time.fromisoformat(row["end"]) if row["end"] else None, row["number"])
            planned[key] = (row["source_id"], "reviewed")
    for (cid, doc, term, syllabus), pages in documents.items():
        if cid in plans:
            continue
        source = (doc, "syllabus" if syllabus else "course_material")
        days_off = set()
        for day, start, end, number in meetings("\n".join(pages), term, days_off=days_off):
            planned.setdefault((cid, day, start, end, number), source)
        for day in days_off:
            cancellations.setdefault((cid, day), source)
    counts = Counter((key[0], key[4]) for key in planned)
    slots = {}
    for key, (doc, origin) in planned.items():
        changed = resolve_notice(key, notices[key[0]], unique_number=counts[key[0], key[4]] == 1,
                                 cancellations=cancellations)
        if changed:
            previous = datetime.combine(key[1], key[2]) if changed[1:3] != key[1:3] else None
            slots.setdefault(changed[:5], (changed[5] or doc, "announcement" if changed[5] else origin, previous))
    result = []
    for key, (doc, source, previous) in sorted(slots.items(), key=lambda pair: pair[0][:3]):
        cid, day, start, end, number = key
        cancellations.pop((cid, day), None)
        remote = source == "announcement" and online_notice(notices[cid], doc, day, start, end)
        result.append(dict(course_id=cid, start=datetime.combine(day, start),
                           end=datetime.combine(day, end) if end else None, number=number,
                           source_id=doc, source=source, previous_start=previous, online=remote))
    days_off = [
        dict(course_id=cid, day=day, source_id=doc, source=source)
        for (cid, day), (doc, source) in sorted(cancellations.items())
    ]
    return result, days_off, links


def schedule(course_ids, db):
    slots, days_off, links = timetable(course_ids, schedule_pages(course_ids, db), db)
    modules = defaultdict(list)
    names = {}
    for row in db.execute(modules_query(course_ids)):
        modules[row.course_id].append(row)
        names[row.id] = row.title
    base = (settings.canvas_base_url or "").rstrip("/")
    for slot in slots:
        cid = slot["course_id"]
        midnight = datetime.combine(slot["start"].date(), time.min).astimezone()
        module = match_module(modules[cid], midnight, slot["number"])
        url = f"{base}/courses/{links[cid]}" if cid in links and base.startswith("https://") else None
        slot.update(module_id=module, module_title=names.get(module), canvas_url=url)
    return {"slots": slots, "days_off": days_off}
