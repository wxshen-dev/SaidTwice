import { usePicker } from "../../shared/ui/usePicker";
import { useState } from "react";
import { Check, ChevronDown, Layers, ListFilter } from "lucide-react";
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
    choose(id);
    picker.close();
  }

  return (
    <div className="calendar-picker">
      <button
        {...picker.trigger}
        disabled={!courses.length}
        aria-label={filter + " · " + (selected?.label ?? all)}
        className="pick-scope"
      >
        {selected ? (
          <CourseMark course={selected} />
        ) : (
          <ListFilter aria-hidden size={17} />
        )}
        <span>{selected?.label ?? all}</span>
        <ChevronDown aria-hidden size={15} />
      </button>
      <div {...picker.panel} aria-label={filter}>
        <div className="scope-label">
          <span>{t("Show in Today", "日程范围")}</span>
          <span title={heading}>{heading}</span>
        </div>
        {courses.length > 6 && (
          <input
            aria-label={search}
            placeholder={search}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        )}
        <button
          className="scope-option"
          aria-pressed={!selected}
          onClick={() => apply(null)}
        >
          <Layers size={16} />
          <span>{all}</span>
          {!selected && <Check size={16} />}
        </button>
        <div className="scope-list">
          {list.map((course) => (
            <button
              key={course.id}
              className="scope-option"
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
              {selected === course && <Check size={16} />}
            </button>
          ))}
          {!list.length && (
            <p role="status">{t("No matching courses", "未找到课程")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
