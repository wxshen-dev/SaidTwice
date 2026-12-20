"""Extract course identifiers from local headers, independently of any teaching model."""
import re

_ROLE = re.compile(
    r"^(?:(?:course|class|lead|primary|faculty)\s+)?(?:instructors?|professors?|lecturers?|"
    r"course director|taught by|teacher|任课教师|授课教师|授课老师|任课老师|主讲教师|主讲人|教授)"
    r"(?:['’]s)?(?:\s+name)?(?:\s*[:：|–—-]\s*|\s+|$)", re.I)
_TITLE = re.compile(r"^(?:(?:dr|prof(?:essor)?|mr|mrs|ms)\.?\s+)+", re.I)
_FACULTY = re.compile(r"^(?:(?:associate|assistant|adjunct|visiting|full)\s+)*(?:professor|lecturer)(?:\s+(?:of|in)\b|,|$)", re.I)
_CONTACT = re.compile(r"\s+(?:e-?mail|office|room|phone|tel|hours|location|contact|pronouns|邮箱|电话|办公)\b|"
                      r"\s+[^\s]*@|[|;；(（<]|\s{2,}|,\s*(?:ph\.?d|m\.?d|mba|ed\.?d|professor)\b", re.I)
_NOT_NAME = re.compile(r"\b(?:university|college|department|hours?|assistant|polic\w*|contact|teaching|"
                       r"schedule|information|feedback|available|students?|will|must|should|email|office|staff|"
                       r"announced|assigned|name|the|and other|none|tba|tbd|tbc|location|instructor|lecturer|professor)\b|"
                       r"助教|待定|未定|办公室|另行通知", re.I)
_TERM_LABEL = re.compile(r"^(?:academic term|term|semester|quarter|trimester|学期|学年学期)\s*[:：|]\s*(.+)", re.I)
_SEASON = r"spring|summer|fall|autumn|winter"
_TERM = re.compile(rf"\b(?:{_SEASON})(?:\s+(?:semester|term|quarter|session))?[\s,/-]+20\d\d\b|"
                   rf"\b20\d\d[\s,/-]+(?:{_SEASON}|Q[1-4])\b|"
                   r"\bQ[1-4][ /-]+20\d\d\b|20\d\d(?:\s*[-–至]\s*20\d\d)?\s*(?:学年|年)?\s*"
                   r"(?:春|夏|秋|冬|第[一二三四1234])(?:季)?学期", re.I)
_CODE = re.compile(r"(?<![A-Za-z0-9])(?:(FA|SP|SU|WI|Q[1-4])[ _-]?(20\d\d)|(20\d\d)[ _-]?(FA|SP|SU|WI|Q[1-4]))(?![A-Za-z0-9])", re.I)
_SEASONS = {"FA": "Fall", "SP": "Spring", "SU": "Summer", "WI": "Winter", "AUTUMN": "Fall"}


def _name(text):
    value = _TITLE.sub("", _CONTACT.split(text.strip(), 1)[0]).strip(" \t.,:：")
    if not value or len(value) > 160 or _NOT_NAME.search(value) or re.match(r"of\b", value, re.I):
        return None
    if not all(c.isalpha() or c in " .’'·-,&、" for c in value):
        return None
    words = value.split()
    if re.search(r"[\u3400-\u9fff]", value):
        return value if re.fullmatch(r"[\u3400-\u9fff·]{2,8}(?:[、, ]+[\u3400-\u9fff·]{2,8})*", value) else None
    if 2 <= len(words) <= 8 and sum(w[0].isupper() for w in words) >= 2:
        return value
    return None


def _instructors(lines):
    for index, line in enumerate(lines):
        role = _ROLE.match(line)
        if role:
            rest = line[role.end():].strip()
            candidate = rest or (lines[index + 1] if index + 1 < len(lines) else "")
            if name := _name(candidate):
                yield name
        # Some cover sheets print a name directly above the academic position.
        if index and _FACULTY.match(line) and (name := _name(lines[index - 1])):
            yield name


def _normalize(label):
    parts = label.split()
    if len(parts) == 2:
        season, year = (parts[1], parts[0]) if parts[0].isdigit() else parts
        if year.isdigit() and re.fullmatch(_SEASON, season, re.I):
            return _SEASONS.get(season.upper(), season.title()) + " " + year
    return label


def term_labels(lines, *, identifier=False):
    for line in lines:
        if label := _TERM_LABEL.match(line):
            text = re.split(r"[|;；]|\s{2,}", label[1])[0].strip()
            if text and len(text) <= 80 and "@" not in text:
                yield _normalize(text)
        else:
            for match in _TERM.finditer(line):
                # Do not promote a semester mentioned in the middle of prose.
                before = line[:match.start()].strip()
                after = line[match.end():].strip()
                if not identifier and before and after and not (
                        before.endswith(("|", "–", "—", "(", ":")) or after.startswith(("|", "–", "—", ")"))):
                    continue
                if re.search(r"\b(?:prior to|before|until|since|in|during|from|by|after|for)\s*$", before, re.I):
                    continue
                yield _normalize(match[0])


def _resolve(saved, candidates):
    if saved and saved.strip():
        return saved.strip(), {"kind": "record"}
    if len(candidates) > 1:
        return None, {"kind": "conflict"}
    return next(iter(candidates.values()), (None, None))


def page_source(page):
    return dict(kind="syllabus" if page.is_syllabus else "course_material",
                material_id=page.document, passage_id=page.passage_id,
                locator_kind=page.locator_kind, locator_index=page.locator_index)


def identity(course, pages):
    names, terms = {}, {}
    for page in pages:
        if not page.is_syllabus and not page.is_outline:
            continue
        lines = [line.strip() for line in page.body.splitlines() if line.strip()]
        source = page_source(page)
        for name in _instructors(lines):
            names.setdefault(name.casefold(), (name, source))
        if page.locator_index == 1:
            for term in term_labels(lines):
                terms.setdefault(term.casefold(), (term, source))
    if not terms:
        for value, kind in [(course.code, "code"), (course.name, "name")]:
            for term in term_labels([value or ""], identifier=True):
                terms.setdefault(term.casefold(), (term, {"kind": kind}))
            for a, year, other_year, b in _CODE.findall(value or ""):
                key = (a or b).upper()
                term = _SEASONS.get(key, key) + " " + (year or other_year)
                terms.setdefault(term.casefold(), (term, {"kind": kind}))
    teacher, instructor_source = _resolve(course.instructor, names)
    term, term_source = _resolve(course.term, terms)
    return dict(instructor=teacher, instructor_source=instructor_source, term=term, term_source=term_source)
