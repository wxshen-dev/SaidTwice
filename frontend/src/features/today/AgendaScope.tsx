import { PaperPopover } from "../../shared/ui/design/PaperPopover";
import { Feedback } from "../../shared/ui/design/Information";
import { SearchField } from "../../shared/ui/design/Fields";
import { FieldEdge } from "../../shared/ui/design/FieldEdge";
import { usePicker } from "../../shared/ui/usePicker";
import { useState } from "react";
import { Check, Layers, ListFilter } from "lucide-react";
import { useLanguage } from "../../shared/ui/Language";
import { CourseMark } from "./AgendaViews";
import type { CourseLabel } from "./calendar";

export function AgendaScope({
  courses,
  selected,
  choose,
  heading,
}: {
  courses: CourseLabel[];
  selected?: CourseLabel;
  choose: (id: number | null) => void;
  heading: string;
}) {
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const picker = usePicker("agenda-scope-menu", () => setQuery(""));
  const filter = t("Filter schedule", "筛选日程");
  const all = t("All courses", "全部课程");
  const search = t("Find a course", "搜索课程");
  const term = query.trim().toLocaleLowerCase();
  const list = term
    ? courses.filter((c) =>
        [c.label, c.name, c.code, c.term]
          .join(" ")
          .toLocaleLowerCase()
          .includes(term),
      )
    : courses;

  function apply(id: number | null) {
    picker.close(() => choose(id));
  }

  return (
    <div className="calendar-picker">
      <button
        {...picker.trigger}
        disabled={!courses.length}
        aria-label={filter + " · " + (selected?.label ?? all)}
        className="field-trigger pick-scope"
      >
        {selected ? (
          <CourseMark course={selected} />
        ) : (
          <ListFilter aria-hidden className="icon-tool" />
        )}
        <span>{selected?.label ?? all}</span>
        <FieldEdge shape="select" />
      </button>
      <PaperPopover {...picker.panel} aria-label={filter}>
        <div className="scope-label">
          <span>{t("Show in Today", "日程范围")}</span>
          <span title={heading}>{heading}</span>
        </div>
        {courses.length > 6 && (
          <SearchField
            aria-label={search}
            placeholder={search}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        )}
        <button
          className="scope-option list-row"
          aria-pressed={!selected}
          onClick={() => apply(null)}
        >
          <Layers className="icon-tool" />
          <span>{all}</span>
          {!selected && <Check className="icon-tool" />}
        </button>
        <div className="scope-list">
          {list.map((course) => (
            <button
              key={course.id}
              className="scope-option list-row"
              aria-pressed={selected === course}
              onClick={() => apply(course.id)}
              aria-label={course.label + " · " + course.name}
            >
              <CourseMark course={course} />
              <span>
                <strong>{course.label}</strong>
                {course.name !== course.label && (
                  <small>{course.name.split(/[:|]/)[0]}</small>
                )}
              </span>
              {selected === course && <Check className="icon-tool" />}
            </button>
          ))}
          {!list.length && (
            <Feedback as="p">{t("No matching courses", "未找到课程")}</Feedback>
          )}
        </div>
      </PaperPopover>
    </div>
  );
}
