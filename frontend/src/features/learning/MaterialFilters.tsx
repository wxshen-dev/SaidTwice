import { useMaterialLabel } from "./materialLanguage";
import { useLanguage } from "../../shared/ui/Language";
import { useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { LibraryPage, LibraryQuery } from "../../shared/api";
import { dismiss } from "../../shared/ui/dismiss";
import { methods } from "./SubmissionDetails";

export const clearFacets = {
  include_page_assets: false,
  canvas_type: "",
  format: "",
  submission: "all",
  method: "all",
  deadline: "all",
} as const;

type Facet = keyof typeof clearFacets;
type Filters = Pick<LibraryQuery, Facet>;
const facets = Object.keys(clearFacets) as Facet[];

export function countFacets(query: Filters) {
  return facets.filter((key) => query[key] !== clearFacets[key]).length;
}

export function canFilter(page: LibraryPage, query: LibraryQuery) {
  return (
    countFacets(query) > 0 ||
    page.work_count > 0 ||
    (query.view !== "work" &&
      (page.page_asset_count > 0 ||
        page.canvas_types.length > 0 ||
        page.formats.length > 0))
  );
}

const canvasLabels: Record<string, string> = {
  assignments: "Assignments",
  syllabus: "Syllabus",
  files: "Files",
  pages: "Pages",
  quizzes: "Quizzes",
  announcements: "Announcements",
  Discussion: "Discussions",
  ExternalUrl: "External links",
  ExternalTool: "External tools",
};

export function MaterialFilters({
  query,
  page,
  apply,
  onClose,
}: {
  query: LibraryQuery;
  page: LibraryPage;
  apply: (filters: Filters) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();

  const [draft, setDraft] = useState<Filters>(() => ({
    include_page_assets: query.include_page_assets,
    canvas_type: query.canvas_type,
    format: query.format,
    submission: query.submission,
    method: query.method,
    deadline: query.deadline,
  }));
  const work = query.view === "work";
  const modal = useRef<HTMLDialogElement>(null);
  const close = () => dismiss(modal.current, onClose);
  useLayoutEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const local = useMaterialLabel();
  const title = work
    ? t("Filter submissions", "筛选提交情况")
    : t("Filter materials", "筛选资料");

  function field(
    name: Exclude<Facet, "include_page_assets">,
    label: string,
    options: Record<string, string>,
  ) {
    const choices = Object.entries(options);
    const value = draft[name];
    if (choices.length < 2 && value === clearFacets[name]) return null;
    return (
      <label>
        {local(label)}
        <select
          value={value}
          aria-label={local(label)}
          onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
        >
          {choices.map(([key, text]) => (
            <option key={key} value={key}>
              {local(text)}
            </option>
          ))}
          {!Object.hasOwn(options, value) && (
            <option value={value}>{value} (unavailable)</option>
          )}
        </select>
      </label>
    );
  }

  return (
    <dialog
      className="panel organize-dialog material-filters"
      ref={modal}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="button icon-only quiet" aria-label={t("Close", "关闭")} onClick={close}>
          <X size={17} />
        </button>
      </header>
      <form
        className="organize-scroll"
        onSubmit={(event) => {
          event.preventDefault();
          if (facets.some((key) => draft[key] !== query[key])) apply(draft);
          close();
        }}
      >
        <div className="organize-grid">
          {!work &&
            field("canvas_type", "Canvas type", {
              "": "All Canvas types",
              ...Object.fromEntries(
                page.canvas_types.map((t) => [t, canvasLabels[t] ?? t]),
              ),
            })}
          {!work &&
            field("format", "File format", {
              "": "All formats",
              ...Object.fromEntries(
                page.formats.map((t) => [t, t.toUpperCase()]),
              ),
            })}
          {!work &&
            (page.work_count > 0 || draft.submission !== "all") &&
            field("submission", "Submission status", {
              all: "All statuses",
              unsubmitted: "Unsubmitted",
              missing: "Missing in Canvas",
              submitted: "Submitted",
              online: "All online work",
              activities: "No online submission",
            })}
          {(page.work_count > 0 || draft.deadline !== "all") &&
            field("deadline", "Deadline", {
              all: "All dates",
              week: "Next 7 days",
              upcoming: "Upcoming",
              past: "Past due date",
              undated: "No due date",
            })}
          {work &&
            field("method", "Submission method", {
              all: "All methods",
              ...Object.fromEntries(
                Object.entries(methods).filter(([key]) =>
                  page.methods.includes(key),
                ),
              ),
            })}
        </div>
        <div className="organize-actions">
          {!work && page.page_asset_count > 0 && (
            <label className="organize-check">
              <input
                type="checkbox"
                checked={draft.include_page_assets}
                onChange={(e) =>
                  setDraft({ ...draft, include_page_assets: e.target.checked })
                }
              />
              {t("Include page graphics (", "包含页面装饰（")}
              {page.page_asset_count})
            </label>
          )}
          <div className="filter-buttons">
            {countFacets(draft) > 0 && (
              <button
                className="button"
                type="button"
                aria-label={t("Reset filters", "重置筛选")}
                onClick={() => setDraft(clearFacets)}
              >
                {t("Reset", "重置")}
              </button>
            )}
            <button
              className="button primary"
              aria-label={t("Apply filters", "应用筛选")}
            >
              {t("Apply", "应用")}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
