import { usePicker } from "../../shared/ui/usePicker";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useLocation, useNavigate } from "react-router";
import {
  ArrowRight,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronDown,
  Info,
  Plus,
  RefreshCw,
  Search,
  UserRound,
} from "lucide-react";
import type { CourseFolder } from "../../shared/api";
import { useLanguage } from "../../shared/ui/Language";
import { PageHeading } from "../../shared/ui/PageHeading";
import {
  catalog,
  meeting,
  short,
  syncText,
  type OpenCourse,
} from "./directory";
import { CourseDialog } from "./CourseDialog";
import "./courses.css";

type Term = string | null;
function TermPicker({
  terms,
  value,
  choose,
}: {
  terms: string[];
  value: Term;
  choose: (term: Term) => void;
}) {
  const { t } = useLanguage();
  const picker = usePicker("shelf-terms-menu");
  const label = (term: Term) =>
    term === null
      ? t("All terms", "全部学期")
      : term || t("Unassigned", "未归类");
  const display = (term: Term) =>
    short(label(term), /[\u3000-\u9fff]/.test(label(term)) ? 12 : 20);
  return (
    <>
      <button
        className="button large term-button"
        {...picker.trigger}
        title={label(value)}
        aria-label={t("Term", "学期") + " · " + label(value)}
      >
        <CalendarRange size={17} />
        <span>{display(value)}</span>
        <ChevronDown size={15} />
      </button>
      <div {...picker.panel} aria-label={t("Term", "学期")}>
        {[...terms, null].map((term) => (
          <button
            key={term === null ? "all" : "term-" + term}
            aria-pressed={term === value}
            title={label(term)}
            aria-label={label(term)}
            onClick={() => {
              choose(term);
              picker.close();
            }}
          >
            <span>{display(term)}</span>
            {term === value && <Check size={17} />}
          </button>
        ))}
      </div>
    </>
  );
}

type Folder = ReturnType<typeof catalog>["folders"][number];
function FolderCard({
  folder,
  selected,
  open,
  details,
}: {
  folder: Folder;
  selected: boolean;
  open: OpenCourse;
  details: () => void;
}) {
  const { course, label, color, title } = folder;
  const { t } = useLanguage(),
    locale = t("en-US", "zh-CN");
  const style = {
    "--tab-tone": "var(--wash-" + color + ")",
    "--tab-ink": "var(--lane-" + color + ")",
  } as CSSProperties;
  return (
    <section
      data-course={course.id}
      className={"file-folder" + (selected ? " picked" : "")}
      style={style}
    >
      <button
        className="course-card"
        aria-current={selected ? "true" : undefined}
        aria-label={
          t("Open materials", "进入课程资料") +
          " · " +
          label +
          " · " +
          course.name
        }
        onClick={() => open(course)}
      >
        <span className="file-tab">
          <i />
          <b>{label}</b>
        </span>
        <span className="file-edge" aria-hidden />
        <span className="file-page">
          <strong
            className="file-title"
            lang={/[\u3000-\u9fff]/.test(title) ? "zh-CN" : "en"}
          >
            {title}
          </strong>
          <span className="file-meta">
            <UserRound aria-hidden size={17} />
            <span>
              {course.instructor ||
                (course.instructor_source?.kind === "conflict"
                  ? t("Review instructors", "教师信息待核对")
                  : t("Instructor not listed", "暂无教师信息"))}
            </span>
          </span>
          <span className="file-meta">
            <CalendarDays aria-hidden size={17} />
            <span>{meeting(course, locale, t)}</span>
          </span>
          <span className="file-links">
            <span>
              <RefreshCw size={14} />
              {syncText(course, t, locale)}
            </span>
            <ArrowRight className="file-arrow" size={20} />
          </span>
        </span>
      </button>
      {selected && (
        <span className="file-current">
          <i />
          {t("Current", "当前课程")}
        </span>
      )}
      <button
        className="button icon-only quiet file-info"
        aria-label={t("Course details", "课程信息") + " · " + label}
        title={t("Course details", "课程信息")}
        onClick={details}
      >
        <Info size={17} />
      </button>
    </section>
  );
}

export function Courses({
  courses,
  failed,
  selected,
  onSelected,
  onRefresh,
}: {
  courses?: CourseFolder[];
  failed: boolean;
  selected: number | null;
  onSelected: OpenCourse;
  onRefresh: () => void;
}) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const restore = useRef(
    useLocation().state as {
      term: Term;
      search: string;
      y: number;
      id: number;
    } | null,
  );
  const [filter, setFilter] = useState<Term | undefined>(restore.current?.term);
  const [search, setSearch] = useState(restore.current?.search ?? "");
  const [modal, setModal] = useState<CourseFolder | "add" | null>(null);
  const { terms, folders, initial } = useMemo(
    () => catalog(courses ?? [], selected),
    [courses, selected],
  );
  const term =
    filter === null || (filter !== undefined && terms.includes(filter))
      ? filter
      : initial;
  const query = search.toLocaleLowerCase().trim();
  const visible = folders.filter(
    (f) => (term === null || f.term === term) && f.search.includes(query),
  );
  const reset = () => {
    setFilter(null);
    setSearch("");
  };
  // Keep the filter and scroll position on this history entry only.
  const open: OpenCourse = (course, source) => {
    if (modal !== "add")
      navigate("/courses", {
        replace: true,
        state: { term, search, y: window.scrollY, id: course.id },
      });
    onSelected(course, source);
  };
  useLayoutEffect(() => {
    if (!courses || !restore.current) return;
    const { id, y } = restore.current;
    restore.current = null;
    window.scrollTo(0, y);
    document
      .querySelector<HTMLButtonElement>(`[data-course="${id}"] .course-card`)
      ?.focus({ preventScroll: true });
  }, [courses]);
  return (
    <div className="shelf">
      <PageHeading
        title={t("Courses", "我的课程")}
        className="shelf-header"
        action={
          <div className="shelf-actions">
            {(folders.length > 6 || search) && (
              <label className="shelf-search">
                <Search aria-hidden size={16} />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label={t("Search courses", "搜索课程")}
                  placeholder={t("Search courses", "搜索课程")}
                />
              </label>
            )}
            {folders.length > 0 && (
              <TermPicker terms={terms} value={term} choose={setFilter} />
            )}
            <button
              className="button primary large shelf-add"
              onClick={() => setModal("add")}
              disabled={!courses}
            >
              <Plus size={17} />
              {t("Add course", "添加课程")}
            </button>
          </div>
        }
      />
      {failed ? null : !courses ? (
        <p role="status">{t("Loading courses…", "正在加载课程…")}</p>
      ) : !courses.length ? (
        <p className="shelf-empty">
          {t(
            "No courses yet. Add a course to get started.",
            "还没有课程，请先添加课程。",
          )}
        </p>
      ) : !visible.length ? (
        <p className="shelf-empty" role="status">
          {t("No matching courses.", "没有匹配的课程。")}{" "}
          <button className="text-action" onClick={reset}>
            {t("Show all courses", "显示全部课程")}
          </button>
        </p>
      ) : (
        <div className="course-grid" key={term}>
          {visible.map((folder) => (
            <FolderCard
              key={folder.course.id}
              folder={folder}
              selected={folder.course.id === selected}
              open={open}
              details={() => setModal(folder.course)}
            />
          ))}
        </div>
      )}
      {modal && (
        <CourseDialog
          course={modal === "add" ? null : modal}
          terms={terms}
          close={() => setModal(null)}
          open={open}
          refresh={(updatedTerm) => {
            setModal((current) => (current === modal ? null : current));
            if (updatedTerm !== undefined) setFilter(updatedTerm);
            onRefresh();
          }}
        />
      )}
    </div>
  );
}
