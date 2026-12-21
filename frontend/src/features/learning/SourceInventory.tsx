import { listTitles } from "../../shared/ui/FullName";
import { usePageTurn } from "../../shared/ui/usePageTurn";
import { Pager } from "../../shared/ui/design/Reading";
import {
  Badge,
  EmptyState,
  Feedback,
} from "../../shared/ui/design/Information";
import { materialTone } from "./materialTone";
import { Tabs } from "../../shared/ui/design/Tabs";
import { SearchField, Select } from "../../shared/ui/design/Fields";
import { useMaterialLabel } from "./materialLanguage";
import { useLanguage } from "../../shared/ui/Language";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { activitySummary, SubmissionBadge } from "./SubmissionDetails";
import { WeekNavigator } from "./WeekNavigator";
import { weeklyAction, weeklyTiming } from "./weeklyAction";
import { canFilter, clearFacets, countFacets } from "./MaterialFilters";
import {
  CategoryMenu,
  type CategoryAction,
  PurposeDetails,
} from "./PurposeDetails";
import { FullName } from "../../shared/ui/FullName";
import {
  ArrowLeft,
  SlidersHorizontal,
  ChevronRight,
  File,
  Folder,
  X,
  ArrowDownAZ,
  LockKeyhole,
} from "lucide-react";
import type {
  LibraryPage,
  LibraryQuery,
  LibrarySource,
} from "../../shared/api";
import {
  categoryIcons,
  childPurposeLabel,
  formatOf,
  origins,
  sourceKey,
  statuses,
} from "./libraryLabels";

const views = {
  week: ["This week", "Week"],
  category: ["By purpose", "Purpose"],
  module: ["By module", "Module"],
  work: ["Submissions", "Work"],
  all: ["All materials", "All"],
} as const;

const wideDirectory = window.matchMedia("(min-width: 1320px)");
function subscribeDirectory(listener: () => void) {
  wideDirectory.addEventListener("change", listener);
  return () => wideDirectory.removeEventListener("change", listener);
}

type Props = {
  page: LibraryPage | null;
  query: LibraryQuery;
  loading: boolean;
  selected: LibrarySource | null;
  onQuery: (patch: Partial<LibraryQuery>) => void;
  onSelect: (source: LibrarySource) => void;
  onReset: () => void;
  onFilters: () => void;
  onManage: (action: CategoryAction) => void;
};

function hasSubgroups(group: LibraryPage["groups"][number]) {
  return group.children.length > 1;
}

export function SourceInventory({
  page,
  query,
  loading,
  selected,
  onQuery,
  onSelect,
  onReset,
  onFilters,
  onManage,
}: Props) {
  const { t } = useLanguage();

  const label = useMaterialLabel();
  const [input, setInput] = useState(query.search);
  const list = useRef<HTMLDivElement>(null);
  const folders = useRef<HTMLDivElement>(null);
  const previous = useRef<{
    key: string;
    detail: LibraryQuery["detail"];
    scroll: number;
  }>({ key: "", detail: 0, scroll: 0 });
  const [openPurpose, setOpenPurpose] = useState<string | null>(null);
  const [showParents, setShowParents] = useState(false);
  const focus = useRef<"start" | "back" | null>(null);
  const active = page?.groups.find((g) => g.key === page.active);
  const wide = useSyncExternalStore(
    subscribeDirectory,
    () => wideDirectory.matches,
  );
  const categories = query.view === "category";
  const expandedKey = openPurpose ?? (wide ? active?.key : "");
  const facetCount = countFacets(query);
  const filtering = facetCount > 0 || !!query.search;
  const work = query.view === "work";
  const week = query.view === "week";
  const directoryTitle = work
    ? t("Submission status", "提交情况")
    : categories
      ? t("Purpose groups", "用途分组")
      : t("Modules", "模块");
  // When a filter leaves one status and the identical online roll-up,
  // present the files directly instead of two links to the same list.
  const sameOnlineGroup =
    work &&
    page?.groups.length === 2 &&
    page.groups[1].key === "All online work" &&
    page.groups[0].count === page.groups[1].count;
  const grouped = categories
    ? !!page &&
      (wide ||
        (page.matched > 0 && !filtering) ||
        page.groups.filter((g) => g.count).length > 1 ||
        page.groups.some(hasSubgroups))
    : query.view !== "all" && !sameOnlineGroup && (page?.group_count ?? 0) > 1;
  const titles = listTitles(page?.items ?? []);
  const fileSet = page?.items.map(sourceKey).join("-");
  const pageTurn = usePageTurn(page?.offset);
  const groupTurn = usePageTurn(query.group_offset);
  const directory = grouped && (!query.group || (categories && showParents));
  // Scroll just enough to keep the growing group in view. Do not move the
  // whole document or scroll a long group past its own trigger.
  useLayoutEffect(() => {
    const nav = folders.current;
    if (!categories || !expandedKey || !nav || !grouped) return;
    const region = nav.querySelector<HTMLElement>(".slide-region:not([inert])");
    if (!region) return;
    const observer = new ResizeObserver(() => {
      if (!region.isConnected) return;
      const bounds = nav.getBoundingClientRect();
      const box = region.parentElement!.getBoundingClientRect();
      const room = box.top - bounds.top;
      if (room > 0 && box.bottom > bounds.bottom) {
        nav.scrollTop += Math.min(room, box.bottom - bounds.bottom);
      }
    });
    observer.observe(region);
    return () => observer.disconnect();
  }, [categories, expandedKey, grouped, showParents, wide]);
  useEffect(() => {
    if (!categories || !grouped) {
      setOpenPurpose(null);
      setShowParents(false);
    }
  }, [categories, grouped]);
  useEffect(() => setInput(query.search), [query.search]);
  useEffect(() => {
    if (input.trim() === query.search) return;
    const id = setTimeout(() => onQuery({ search: input.trim() }), 250);
    return () => clearTimeout(id);
  }, [input, query.search, onQuery]);
  useLayoutEffect(() => {
    if (!showParents) return;
    const nav = folders.current;
    if (!nav) return;
    nav.scrollTop = previous.current.scroll;
    const parent = nav.querySelector<HTMLButtonElement>(
      '.directory-link[data-key="' + previous.current.key + '"]',
    );
    const child = parent?.parentElement?.querySelector<HTMLButtonElement>(
      '[data-detail="' + previous.current.detail + '"]',
    );
    (child ?? parent)?.focus({ preventScroll: true });
  }, [showParents]);
  useEffect(() => {
    if (!page) return;
    if (list.current) list.current.scrollTop = 0;
    const nav = folders.current;
    if (focus.current === "back" && nav) {
      nav.scrollTop = previous.current.scroll;
      Array.from(nav.querySelectorAll<HTMLButtonElement>(".directory-link"))
        .find((el) => el.dataset.key === previous.current.key)
        ?.focus({ preventScroll: true });
    } else if (focus.current === "start") {
      const area = list.current?.offsetWidth ? list.current : null;
      area
        ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
        ?.focus({ preventScroll: true });
    } else if (!query.group && nav) nav.scrollTop = 0;
    focus.current = null;
  }, [page]);
  const detail = active?.children.find((c) => c.id === page?.detail);
  const count = detail?.count ?? active?.count ?? 0;
  function chooseGroup(key: string, id: LibraryQuery["detail"] = 0) {
    previous.current = { key, detail: id, scroll: folders.current!.scrollTop };
    setShowParents(false);
    if (
      categories &&
      key === page?.active &&
      id === page.detail &&
      !loading &&
      (wide || query.group)
    ) {
      if (!wide)
        requestAnimationFrame(() => {
          const rows = list.current;
          (
            rows?.querySelector<HTMLButtonElement>(".selected") ??
            rows?.querySelector<HTMLButtonElement>("button")
          )?.focus();
        });
      return;
    }
    if (!wide) focus.current = "start";
    onQuery({ group: key, detail: id, group_offset: query.group_offset });
  }
  return (
    <section className="inventory" aria-label={t("Library", "资料库")}>
      <div
        className="inventory-header"
        hidden={
          page?.total === 0 &&
          !page.page_asset_count &&
          !page.module_count &&
          !work &&
          !week &&
          !filtering
        }
      >
        <Tabs
          className="library-tabs"
          role="group"
          aria-label={t("Organize sources", "资料视图")}
        >
          {(Object.keys(views) as LibraryQuery["view"][]).map((view) =>
            (view === "module" && !page?.module_count) ||
            (view === "work" && !work && !page?.work_count) ? null : (
              <button
                key={view}
                aria-label={label(views[view][0])}
                aria-pressed={query.view === view}
                onClick={() =>
                  onQuery(
                    view === "work" || work || view === "week" || week
                      ? {
                          view,
                          sort:
                            view === "work" || view === "week"
                              ? "due"
                              : "course",
                        }
                      : { view },
                  )
                }
              >
                <span>{label(views[view][0])}</span>
                <span className="short-view">{label(views[view][1])}</span>
              </button>
            ),
          )}
        </Tabs>
        <div className="library-tools">
          <div className="library-search">
            <SearchField
              aria-label={t("Find material or module", "搜索资料或模块")}
              placeholder={t("Search", "搜索")}
              title={
                work
                  ? t("Find assignment or module", "搜索作业或模块")
                  : t("Find material or module", "搜索资料或模块")
              }
              value={input}
              maxLength={200}
              onChange={(e) => setInput(e.target.value)}
            />
            {input && (
              <button
                className="button compact icon-only quiet"
                aria-label={t("Clear search", "清除搜索")}
                onClick={() => setInput("")}
              >
                <X className="icon-inline" />
              </button>
            )}
          </div>
          {facetCount > 0 && (
            <button
              className="button compact icon-only quiet reset-facets"
              title={t("Clear filters", "清除筛选")}
              aria-label={t("Clear active filters", "清除当前筛选")}
              onClick={() => onQuery(clearFacets)}
            >
              <X className="icon-inline" />
            </button>
          )}
          {page && canFilter(page, query) && (
            <button
              className="button facets-button"
              onClick={onFilters}
              aria-pressed={facetCount > 0}
              aria-haspopup="dialog"
            >
              <SlidersHorizontal className="icon-inline" />{" "}
              {t("Filters", "筛选")}
              {facetCount > 0 ? " (" + facetCount + ")" : ""}
            </button>
          )}
          <label
            className="library-sort"
            hidden={page?.total === 1}
            data-custom={query.sort !== (work || week ? "due" : "course")}
            title={t("Sort sources", "资料排序")}
          >
            <ArrowDownAZ className="icon-tool" aria-hidden />
            <Select
              aria-label={t("Sort sources", "资料排序")}
              value={query.sort}
              onChange={(e) =>
                onQuery({
                  sort: e.target.value as LibraryQuery["sort"],
                  detail: page?.detail ?? 0,
                  group: query.group,
                  group_offset: query.group_offset,
                })
              }
            >
              <option value="due">{t("Due date", "截止日期")}</option>
              <option value="course">{t("Course order", "课程顺序")}</option>
              <option value="title">{t("Title A–Z", "按标题排序")}</option>
              <option value="recent">{t("Recently added", "最近添加")}</option>
            </Select>
          </label>
        </div>
      </div>
      {grouped && page && (
        <nav
          className={"directory-pane" + (directory ? "" : " in-group")}
          data-view={query.view}
          aria-label={directoryTitle}
        >
          <div className="directory-caption">
            {directoryTitle}
            {categories && <CategoryMenu open={onManage} />}
          </div>
          <div
            className={"folder-scroll " + groupTurn}
            ref={folders}
            key={query.view + query.group_offset}
          >
            {page?.groups.map((group, i) => {
              const isModule = group.key.startsWith("module-");
              const expandable = categories && hasSubgroups(group);
              const expanded = expandable && expandedKey === group.key;
              const current = active?.key === group.key;
              const Icon = isModule
                ? Folder
                : (categoryIcons[group.key] ?? Folder);
              return (
                <div key={group.key} className="library-group">
                  {work && group.key === "All online work" && (
                    <div className="unfiled">
                      {t("Across statuses", "所有状态")}
                    </div>
                  )}
                  {query.view === "module" &&
                    !isModule &&
                    (i === 0 ||
                      page.groups[i - 1].key.startsWith("module-")) && (
                      <div className="unfiled">
                        {t("Outside modules", "模块之外")}
                      </div>
                    )}
                  <button
                    className="directory-link list-row"
                    title={isModule ? group.title : label(group.title)}
                    aria-current={
                      current && (wide || !categories) ? "true" : undefined
                    }
                    aria-expanded={expandable ? expanded : undefined}
                    aria-controls={
                      expandable ? "purpose-" + group.key : undefined
                    }
                    disabled={!group.count}
                    data-key={group.key}
                    onClick={() => {
                      if (categories) {
                        setOpenPurpose(expanded ? "" : group.key);
                        if (expandable && !wide) return;
                      }
                      chooseGroup(group.key);
                    }}
                  >
                    <Icon className="icon-tool" aria-hidden />
                    <strong className="indicator-label">
                      {isModule ? group.title : label(group.title)}
                    </strong>

                    <span className="paper-count">{group.count}</span>
                    <ChevronRight className="icon-tool" aria-hidden />
                  </button>
                  {expandable && (
                    <PurposeDetails
                      expanded={expanded}
                      group={group}
                      detail={current ? page.detail : 0}
                      showAll={!wide}
                      choose={(id) => chooseGroup(group.key, id)}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <Pager
            className="library-pages"
            total={page.group_count}
            offset={query.group_offset}
            limit={100}
            onMove={(group_offset) => {
              onQuery({ group_offset });
            }}
          />
        </nav>
      )}
      <div
        className={"file-pane" + (directory ? " at-root" : "")}
        data-empty={page?.matched === 0 && !selected}
        data-single={
          grouped &&
          !categories &&
          active?.count === 1 &&
          selected &&
          page?.items.some((x) => sourceKey(x) === sourceKey(selected))
            ? "true"
            : undefined
        }
      >
        {week && page?.week_start && (
          <WeekNavigator
            start={page.week_start}
            offset={query.week_offset}
            move={(week_offset) => onQuery({ week_offset })}
          />
        )}
        {!week && query.view !== "all" && active && (
          <div className="directory-path">
            {grouped && (
              <button
                onClick={() => {
                  if (categories) {
                    setShowParents(true);
                    return;
                  }
                  focus.current = "back";
                  onQuery({ group_offset: query.group_offset });
                }}
              >
                <ArrowLeft className="icon-inline" />
                {work
                  ? t("All statuses", "全部状态")
                  : categories
                    ? t("Purposes", "用途")
                    : t("All modules", "全部模块")}
              </button>
            )}
            <FullName
              key={active.key}
              name={
                detail
                  ? childPurposeLabel(active.title, detail.title)
                  : active.key.startsWith("module-")
                    ? active.title
                    : label(active.title)
              }
            />
            <span>{count}</span>
          </div>
        )}
        <div ref={list} className="library-scroll" aria-busy={loading}>
          {loading && (
            <Feedback tone="loading" className="library-loading">
              {t("Loading materials…", "加载资料中…")}
            </Feedback>
          )}
          {!loading && page && !page.matched && (
            <EmptyState
              as="div"
              variant={filtering ? "search" : "page"}
              className="library-empty"
            >
              <strong>
                {filtering
                  ? t("No matches", "没有匹配项")
                  : work
                    ? t("No submission records", "暂无提交记录")
                    : week
                      ? query.week_offset === 0
                        ? t(
                            "No materials scheduled this week",
                            "本周没有安排资料",
                          )
                        : t(
                            "No materials scheduled for these dates",
                            "这段时间没有安排资料",
                          )
                      : t("Your library is empty", "暂无资料")}
              </strong>
              {facetCount > 0 && query.search ? (
                <button className="button" onClick={onReset}>
                  {t("Clear search and filters", "清除搜索和筛选")}
                </button>
              ) : !filtering && !week && !work ? (
                <p>
                  {t(
                    "Import from Canvas in Settings.",
                    "可在设置中从 Canvas 导入。",
                  )}
                </p>
              ) : null}
            </EmptyState>
          )}

          <div className={"library-group " + pageTurn} key={fileSet}>
            {page?.items.map((item, index) => {
              const action = week ? weeklyAction(item) : null;
              const ItemIcon =
                action?.icon ?? categoryIcons[item.category] ?? File;
              const chosen =
                selected && sourceKey(selected) === sourceKey(item);
              const meta =
                query.view === "module"
                  ? item.category
                  : [...new Set(item.modules)].join(" · ") || formatOf(item);
              const showPurpose =
                item.purpose &&
                (query.view === "all" ||
                  (categories &&
                    active &&
                    hasSubgroups(active) &&
                    !detail &&
                    item.purpose !== active.title));
              return (
                <button
                  key={sourceKey(item)}
                  title={item.title}
                  className={
                    "inventory-row list-row row-marked" +
                    (chosen ? " selected" : "")
                  }
                  aria-pressed={!!chosen}
                  onClick={() => onSelect(item)}
                >
                  <ItemIcon className="icon-tool" aria-hidden />
                  <span className="source-name">
                    <strong>
                      <span className="row-title">{titles[index]}</span>
                    </strong>
                    <small>
                      {item.pending_review && !action && (
                        <span className="pending-category">
                          {t("Tag suggested ·", "建议标签 ·")}{" "}
                        </span>
                      )}
                      {showPurpose &&
                        !item.submission_state &&
                        item.purpose + " \u00b7 "}
                      {action ? (
                        <>
                          <b className="week-action">{label(action.label)}</b>
                          {" · "}
                          {weeklyTiming(item, t("en-US", "zh-CN"), label)}
                          {item.pending_review && (
                            <span className="pending-category">
                              {t(" · Tag suggested", " · 建议标签")}
                            </span>
                          )}
                        </>
                      ) : item.submission_state ? (
                        activitySummary(
                          item,
                          active?.key,
                          showPurpose ? item.purpose : null,
                          label,
                          t("en-US", "zh-CN"),
                        )
                      ) : (
                        [
                          label(origins[item.origin]),
                          item.modules.length && query.view !== "module"
                            ? meta
                            : label(meta),
                        ].join(" \u00b7 ")
                      )}
                      {item.file_count > 0 &&
                        " \u00b7 " +
                          item.file_count +
                          t(
                            item.file_count === 1 ? " file" : " files",
                            " 个文件",
                          )}
                      {item.related_locked &&
                        t("· Restricted link", "· 链接受限")}
                      {item.locked &&
                      !item.related_locked &&
                      item.status !== "needs_access"
                        ? t("· Locked", "· 已锁定")
                        : ""}
                    </small>
                  </span>
                  {item.submission_state &&
                  (work || item.submission_state !== "no_online") ? (
                    <SubmissionBadge
                      source={item}
                      group={action?.label ?? active?.key}
                    />
                  ) : (
                    item.status !== "ready" &&
                    item.status !== "saved" && (
                      <Badge
                        tone={materialTone(item.status)}
                        className={"status-chip " + item.status}
                      >
                        {item.status === "needs_access" && (
                          <LockKeyhole className="icon-fine" />
                        )}
                        {item.status === "discovered" && item.html_url
                          ? t("Canvas only", "仅 Canvas")
                          : label(statuses[item.status])}
                      </Badge>
                    )
                  )}
                </button>
              );
            })}
          </div>
        </div>
        {page && (
          <Pager
            className="library-pages"
            total={count}
            limit={page.limit}
            offset={page.offset}
            onMove={(offset) => {
              focus.current = "start";
              onQuery({
                offset,
                detail: page.detail,
                group: page.active,
                group_offset: query.group_offset,
              });
            }}
          />
        )}
      </div>
    </section>
  );
}
