import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight, Route } from "lucide-react";
import type { Graph, GraphRoute, MapWeek } from "../../shared/api";
import { useLanguage } from "../../shared/ui/Language";
import { useMapText } from "../../shared/ui/MapLanguage";

export type WeekControls = {
  weeks: MapWeek[];
  primary: string;
  reviewCount: number;
  day: string;
  choose: (day: string) => void;
  root: number | null;
  reading: number | null;
  inspect: (id: number) => void;
  panel: ReactNode;
};

// Imported lessons may arrive before a course-wide map has been built.
export function primaryScope(graph: Graph | null) {
  if (!graph?.weeks?.length || graph.nodes.some((node) => !node.review_scope))
    return "";
  return graph.nodes.some((node) => node.review_scope === "overview")
    ? "overview"
    : graph.weeks[0].day;
}

export function scopeFor(graph: Graph | null, day: string) {
  if (!graph) return null;
  const entry = graph.weeks?.find((w) => w.day === day);
  const ids = new Set(
    entry?.ids ??
      graph.nodes
        .filter((n) => (n.review_scope ?? "") === day)
        .map((n) => n.id),
  );
  return {
    ...graph,
    nodes: graph.nodes.filter((n) => ids.has(n.id)),
    relations: graph.relations.filter(
      (e) => ids.has(e.source_id) && ids.has(e.target_id),
    ),
    routes: graph.routes.filter((r) =>
      r.steps.every((s) => ids.has(s.concept_id)),
    ),
  };
}

function weekCount(weeks: MapWeek[]) {
  // Dates are local calendar days. Count Mondays without a time-zone conversion.
  return new Set(
    weeks.map(({ day }) => {
      const date = new Date(day + "T00:00:00Z");
      return date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    }),
  ).size;
}

export function countReviewWeeks(graph: Graph | null) {
  const scopes = new Set(graph?.nodes.map((n) => n.review_scope));
  if (!scopes.has("overview")) return 0;
  return weekCount(graph?.weeks?.filter((w) => scopes.has(w.day)) ?? []);
}

export function useWeekName(weeks: MapWeek[], count = 0) {
  const { language, t } = useLanguage();
  const years = new Set(weeks.map((w) => w.day.slice(0, 4))).size;
  const total = weekCount(weeks);
  const format = new Intl.DateTimeFormat(
    language === "zh" ? "zh-CN" : "en-US",
    {
      month: "short",
      day: "numeric",
      year: years > 1 ? "numeric" : undefined,
      timeZone: "UTC",
    },
  );
  return (day: string) =>
    day === "overview"
      ? t(count + "-week review", count + " 周复习")
      : day
        ? format.format(new Date(day + "T00:00:00Z"))
        : count
          ? t("Course map", "整课地图")
          : total > 1
            ? t(total + "-week review", total + " 周复习")
            : t("Course review", "全课复习");
}

export function WeekNav({ value }: { value: WeekControls }) {
  const { t } = useLanguage(),
    name = useWeekName(value.weeks, value.reviewCount);
  const row = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const list = row.current!;
    const reveal = () => {
      const tab = list.querySelector<HTMLElement>("[aria-pressed=true]");
      const nav = list.parentElement!;
      const room =
        nav.clientWidth -
        nav.firstElementChild!.clientWidth -
        parseFloat(getComputedStyle(nav).columnGap);
      const last = list.lastElementChild as HTMLElement | null;
      setOverflow(!!last && last.offsetLeft + last.offsetWidth > room + 1);
      if (!tab) {
        list.scrollLeft = 0;
        return;
      }
      const x = tab.offsetLeft - list.scrollLeft;
      if (x < 0 || x + tab.offsetWidth > list.clientWidth)
        list.scrollLeft =
          tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [value.day, value.weeks, overflow]);
  function move(direction: number) {
    const list = row.current!;
    list.scrollBy({ left: direction * Math.max(70, list.clientWidth - 60) });
  }
  return (
    <nav className="week-nav" aria-label={t("Review by week", "按周复习")}>
      <button
        className="button compact"
        aria-pressed={value.day === value.primary}
        onClick={() => value.choose(value.primary)}
      >
        {name(value.primary)}
      </button>
      {overflow && (
        <button
          className="button compact icon-only quiet week-arrow"
          aria-label={t("Earlier weeks", "前面的周次")}
          onClick={() => move(-1)}
        >
          <ChevronLeft size={15} />
        </button>
      )}
      <div ref={row}>
        {value.reviewCount > 0 && value.primary !== "overview" && (
          <button
            className="button compact"
            aria-pressed={value.day === "overview"}
            onClick={() => value.choose("overview")}
          >
            {name("overview")}
          </button>
        )}
        {value.weeks
          .filter((w) => w.day !== value.primary)
          .map((w) => (
            <button
              key={w.day}
              className="button compact week-date"
              title={w.day}
              aria-pressed={w.day === value.day}
              onClick={() => value.choose(w.day)}
            >
              {name(w.day)}
            </button>
          ))}
      </div>
      {overflow && (
        <button
          className="button compact icon-only quiet week-arrow"
          aria-label={t("Later weeks", "后面的周次")}
          onClick={() => move(1)}
        >
          <ChevronRight size={15} />
        </button>
      )}
    </nav>
  );
}

export function QuestionPicker({
  routes,
  route,
  choose,
  local,
}: {
  local: GraphRoute[];
  routes: GraphRoute[];
  route: number | null;
  choose: (route: GraphRoute | null) => void;
}) {
  const { label } = useMapText(),
    { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(e: PointerEvent) {
      if (!anchor.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  if (!routes.length) return null;
  return (
    <div
      ref={anchor}
      className="week-questions"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          anchor.current?.querySelector("button")?.focus();
        }
      }}
    >
      <button
        aria-expanded={open}
        className="button compact question-trigger"
        onClick={() => setOpen(!open)}
      >
        <Route size={16} />
        {t("Review by question", "按问题复习")} <span aria-hidden>⌄</span>
      </button>
      {open && (
        <div className="question-options motion-fade">
          {routes.map((r, i) => (
            <button
              key={r.id}
              aria-pressed={r.id === route}
              onClick={() => {
                setOpen(false);
                choose(r);
              }}
            >
              <b>{i + 1}</b>
              <span>
                {!local.includes(r) && (
                  <small>{t("Across weeks", "跨周")} · </small>
                )}
                {label(r.question || r.title)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function linkedNodes(root: number | null, graph: Graph) {
  if (!root) return [];
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  return graph.relations.flatMap((edge) => {
    const target =
      edge.source_id === root
        ? edge.target_id
        : edge.target_id === root
          ? edge.source_id
          : null;
    const node = target && byId.get(target);
    return node ? [{ node, edge }] : [];
  });
}
