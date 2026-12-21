import { SlidePane } from "../../shared/ui/design/SlidePane";
import { Feedback } from "../../shared/ui/design/Information";
import { Select } from "../../shared/ui/design/Fields";
import { WeekNav, type WeekControls } from "./WeekScope";
import { weekFrame, wireNotes } from "./weekFrame";
import {
  ChevronRight,
  Compass,
  Network,
  BookOpen,
  Shapes,
  Scale,
  Target,
  Layers,
} from "lucide-react";
import { reviewDepth } from "./ReviewPanel";
import { useDepthLabels } from "./StudyGuide";
import { useMemo, type CSSProperties, type FocusEvent, type RefObject } from "react";
import {
  Maximize,
  Minimize,
  Scan,
  Route,
  Minus,
  Plus,
  Pause,
  Play,
  Moon,
  Sun,
} from "lucide-react";
import { useMapText } from "../../shared/ui/MapLanguage";
import { useLanguage } from "../../shared/ui/Language";
import type { GraphNode, GraphRelation, GraphRoute } from "../../shared/api";
import {
  atlasLayout,
  contour,
  labelPositions,
  type MapLane,
} from "./atlasLayout";
import { useMapGestures } from "./useMapGestures";
import { useAtlasCamera } from "./useAtlasCamera";
import { evidenceFor, useEvidenceLabels } from "./CourseEvidence";

// Review depth is separate from evidence verification and its dashed rings.
function ReviewMark({ depth }: { depth: ReturnType<typeof reviewDepth> }) {
  return (
    <svg
      className="review-mark"
      data-depth={depth}
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="currentColor"
    >
      {depth === "exam" ? (
        <path d="M7 0 14 7 7 14 0 7Z" />
      ) : depth === "core" ? (
        <circle
          cx="7"
          cy="7"
          r="5.25"
          fill="none"
          stroke="currentColor"
          strokeWidth="var(--map-ring-pen)"
        />
      ) : (
        <circle cx="7" cy="7" r="3" />
      )}
    </svg>
  );
}

// Reserve scarce label space for course evidence. This never changes a concept's level.
const labelPriority = {
  E3: 60,
  E2: 40,
  E1: 15,
  exam: 55,
  discussion: 35,
  rubric: 38,
  reading: 14,
  E0: 0,
} satisfies Record<ReturnType<typeof evidenceFor>, number>;

function terrain(regions: ReturnType<typeof atlasLayout>["regions"]) {
  return regions.map((r) => {
    const d = contour(r);
    return (
      <g
        key={r.index}
        className={"land tone-" + (r.index % symbols.length)}
        transform={
          "translate(" + (r.x + r.w / 2) + " " + (r.y + r.h / 2 + 12) + ")"
        }
      >
        <path
          d={d}
          fill="currentColor"
          fillOpacity=".093"
          stroke="currentColor"
          strokeOpacity=".38"
        />
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="currentColor"
            strokeOpacity={i % 4 === 0 ? ".17" : ".09"}
            strokeWidth="var(--map-detail-pen)"
            vectorEffect="non-scaling-stroke"
            transform={
              "translate(" +
              (i + 1) * Math.sin(r.index * 3) * r.w * 0.006 +
              " " +
              (i + 1) * Math.cos(r.index) * 1.45 +
              ") scale(" +
              (1 - (i + 1) * 0.073) +
              ")"
            }
          />
        ))}
      </g>
    );
  });
}

const symbols = [Compass, Network, BookOpen, Shapes, Scale, Target, Layers];
function LaneIcon({ index }: { index: number }) {
  const Icon = symbols[index % symbols.length];
  return <Icon className="icon-tool" />;
}
// Native focus scrolling can stop with a single visible pixel. Move only
// the owning scroller, using the transformed bounds at the current zoom.
function revealFocus({ currentTarget: view, target }: FocusEvent<HTMLDivElement>) {
  // Do not pan away from a pressed pointer or scroll towards a top-layer menu.
  if (view === target || view.matches(":active") || target.closest("[popover]")) return;
  const box = view.getBoundingClientRect();
  const item = target.getBoundingClientRect();
  const style = getComputedStyle(target);
  const ring = target.matches(":focus-visible")
    ? Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset))
    : 0;
  function shift(start: number, size: number, limit: number) {
    if (size + 2 * ring > limit) return start + (size - limit) / 2;
    if (start < ring) return start - ring;
    return Math.max(0, start + size + ring - limit);
  }
  const left = shift(item.left - box.left - view.clientLeft, item.width, view.clientWidth);
  const top = shift(item.top - box.top - view.clientTop, item.height, view.clientHeight);
  if (left || top) view.scrollBy({ left, top, behavior: "instant" });
}

export function CourseMap({
  restoringCamera,
  week,
  routes,
  trace,
  traceRoute,
  studyRoute,
  screen,
  toggleScreen,
  lanes,
  edges,
  matched,
  selected,
  open,
  requestedGroup,
  filtering,
  paused,
  light,
  setPaused,
  setLight,
  changeFilter,
  filter,
  onReview,
}: {
  restoringCamera: RefObject<boolean>;
  week?: WeekControls;
  screen: boolean;
  toggleScreen: () => void;
  routes: GraphRoute[];
  trace?: GraphRoute;
  traceRoute: (id: number | null) => void;
  studyRoute: (id: number) => void;
  lanes: MapLane[];
  edges: GraphRelation[];
  matched: (node: GraphNode) => boolean;
  selected: number | null;
  open: (node: GraphNode) => void;
  requestedGroup: number | null;
  filtering: boolean;
  paused: boolean;
  light: boolean;
  setPaused: (v: boolean) => void;
  setLight: (v: boolean) => void;
  changeFilter: (v: string) => void;
  filter: string;
  onReview: (mode: "exam" | "core") => void;
}) {
  const { t, language } = useLanguage();
  const { label, pair } = useMapText();
  const names = useEvidenceLabels();
  const atlas = useAtlasCamera(
    lanes,
    edges,
    requestedGroup,
    screen,
    toggleScreen,
    light,
    week?.day,
    !!week?.root,
  );
  const {
    viewport,
    canvas,
    layout,
    zoom,
    expand,
    goToGroup,
    space,
    size,
    scroll,
  } = atlas;
  const lands = useMemo(
    () => (light ? null : terrain(layout.regions)),
    [layout, light],
  );
  const path = trace?.steps.map((s) => s.concept_id) ?? [];
  const tracing = path.length > 0 && !filtering;
  const root = week?.root;
  const active = root ?? (filtering || tracing ? null : selected);
  const group = new Set<number>(tracing ? path : root ? [root] : []);
  const focusArcs = root
    ? layout.arcs.filter(({ a, b }) =>
        tracing
          ? path.some((id, i) => id === a.node.id && path[i + 1] === b.node.id)
          : a.node.id === root || b.node.id === root,
      )
    : [];
  for (const { a, b } of focusArcs) {
    group.add(a.node.id);
    group.add(b.node.id);
  }
  const frame = weekFrame(
    layout.stations,
    group,
    root,
    size.w,
    size.h,
    layout.width,
    layout.height,
    zoom,
    scroll.x,
    scroll.y,
  );
  const gestures = useMapGestures(
    atlas,
    frame,
    `${week?.day}/${root}/${trace?.id}`,
  );
  const mutedLane = (r: (typeof layout.regions)[number]) =>
    root && !r.lane.nodes.some((n) => group.has(n.id)) ? " quiet-lane" : "";
  const tone = (r: (typeof layout.regions)[number]) =>
    week ? (r.lane.tone ?? r.index) : r.index;
  const notes = wireNotes(focusArcs, layout.stations, (s) => label(s, true));
  const matchIds = new Set(
    layout.stations.filter((p) => matched(p.node)).map((p) => p.node.id),
  );
  const rank = (n: GraphNode) =>
    (n.id === active || (tracing && path.includes(n.id)) ? 200 : 0) +
    (matchIds.has(n.id) ? 100 : 0) +
    labelPriority[evidenceFor(n)];
  const order = layout.stations
    .slice()
    .sort(
      (a, b) =>
        rank(b.node) - rank(a.node) ||
        b.degree - a.degree ||
        a.node.id - b.node.id,
    );
  const major = new Set<number>(),
    hubs = new Set<number>();
  for (const r of layout.regions) {
    const points = order.filter((p) => p.region === r);
    const count = Math.max(
      1,
      Math.min(
        zoom >= 1.45 ? points.length : 5,
        Math.floor((r.w * r.h * zoom * zoom) / 29500),
      ),
    );
    for (const p of points.slice(0, 2)) hubs.add(p.node.id);
    for (const p of points.slice(0, count)) major.add(p.node.id);
  }
  const captionFor = (n: GraphNode) => label(n.title, true);
  const metrics = useMemo(() => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    return new Map(
      layout.stations.map(({ node }) => {
        const tier = evidenceFor(node);
        const exam = tier === "E3" || tier === "exam";
        ctx.font = exam
          ? '700 15px "Segoe UI", sans-serif'
          : '600 14px "Segoe UI", sans-serif';
        return [
          node.id,
          {
            width: ctx.measureText(captionFor(node)).width,
            radius: exam ? 15 : 10,
          },
        ];
      }),
    );
  }, [layout]);
  const positions = light ? null : labelPositions(order, zoom, metrics, active);
  const shown = zoom >= 1.7 ? layout.arcs : layout.primary;
  const related = (id: number) =>
    active === id ||
    (tracing && path.includes(id)) ||
    (filtering && matchIds.has(id));
  const reference = layout.stations.some(
    (p) => p.node.provenance === "reference_fixture",
  );
  const depthLabels = useDepthLabels();
  const reviews = (["exam", "core"] as const).filter((k) =>
    order.some((p) => reviewDepth(p.node) === k),
  );
  const guided = order.some((p) => p.node.guide);
  const showDepth = !!week || guided;
  const counts = Object.keys(labelPriority)
    .map((k) => k as keyof typeof labelPriority)
    .map((k) => ({
      k,
      n: order.filter(({ node }) => evidenceFor(node) === k).length,
    }))
    .filter(({ k, n }) => k !== "E0" && n);
  const shownIds = new Set(shown.map((e) => e.edge.id));
  const screenButton = (
    <button
      className="button map-tool quiet icon-only screen-toggle"
      aria-label={
        screen ? t("Exit full screen", "退出全屏") : t("Full screen", "全屏")
      }
      title={
        screen ? t("Exit full screen", "退出全屏") : t("Full screen", "全屏")
      }
      onClick={expand}
    >
      {screen ? (
        <Minimize className="icon-tool" />
      ) : (
        <Maximize className="icon-tool" />
      )}
    </button>
  );
  let animated = 0;
  return (
    <div
      className={
        "atlas-surface" +
        (week ? " by-week" : "") +
        (root ? " is-reading" : "") +
        (gestures.adjusted ? " adjusted" : "") +
        (counts.length || reviews.length ? " has-evidence" : "") +
        (zoom < 0.57 ? " distant" : "") +
        (paused ? " paused" : "") +
        (light ? " daylight" : "")
      }
    >
      {(week || counts.length > 0 || reviews.length > 0) && (
        <div className="atlas-key" onFocus={revealFocus}>
          {week && <WeekNav value={week} />}
          {!showDepth &&
            counts.map(({ k, n }) => (
              <button
                key={k}
                className="filter-tag"
                aria-pressed={filter === k}
                onClick={() => {
                  traceRoute(null);
                  changeFilter(filter === k ? "All" : k);
                }}
              >
                <i aria-hidden="true" data-emphasis={k} />
                {names[k]} {n}
              </button>
            ))}
          {reviews.map((mode) => (
            <button
              key={mode}
              className="open-review"
              data-tier={mode}
              onClick={() => onReview(mode)}
            >
              {showDepth && <ReviewMark depth={mode} />}
              {depthLabels[mode]}{" "}
              {order.filter((p) => reviewDepth(p.node) === mode).length}
              <ChevronRight className="icon-inline" aria-hidden="true" />
            </button>
          ))}
          {!week &&
            guided &&
            order.some((p) => reviewDepth(p.node) === "brief") && (
              <small>
                {depthLabels.brief}{" "}
                {order.filter((p) => reviewDepth(p.node) === "brief").length}
              </small>
            )}
          {week && screenButton}
          {reference && (
            <small>{t("Reference · unverified", "参考图 · 未核实")}</small>
          )}
        </div>
      )}
      <div className="map-bed">
        <div
          className="graph-viewport course-atlas"
          ref={viewport}
          {...gestures.handlers}
          onFocus={(event) => {
            if (!restoringCamera.current) revealFocus(event);
          }}
        >
          <div className="atlas-space" style={space}>
            <div
              className="atlas-window"
              style={{
                width: layout.width * zoom,
                height: layout.height * zoom,
              }}
            >
              <div
                className="atlas-world"
                ref={canvas}
                style={
                  {
                    width: layout.width,
                    height: layout.height,
                    transform: gestures.transform,
                    "--unzoom": 1 / zoom,
                  } as CSSProperties
                }
              >
                {light &&
                  layout.regions.map((r) => (
                    <div
                      key={r.index}
                      aria-hidden="true"
                      className={
                        "study-lane tone-" +
                        (tone(r) % symbols.length) +
                        mutedLane(r)
                      }
                      style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
                    />
                  ))}
                <svg
                  className="atlas-geometry"
                  width={layout.width}
                  height={layout.height}
                  aria-hidden="true"
                >
                  <defs>
                    <marker
                      id="current-arrow"
                      markerWidth="7"
                      markerHeight="8"
                      refX="3"
                      refY="4"
                      orient="auto"
                      markerUnits="userSpaceOnUse"
                    >
                      <path
                        d="M1 1 L5 4 L1 7"
                        fill="none"
                        stroke="context-stroke"
                        strokeWidth="var(--map-arrow-pen)"
                      />
                    </marker>
                  </defs>
                  {lands}
                  {layout.arcs.map(({ a, b, d, bridge, edge }) => {
                    const focus = tracing
                      ? path.some(
                          (id, i) =>
                            id === a.node.id && path[i + 1] === b.node.id,
                        )
                      : filtering
                        ? matchIds.has(a.node.id) && matchIds.has(b.node.id)
                        : active === a.node.id || active === b.node.id;
                    if (!shownIds.has(edge.id) && !focus) return null;
                    const faded = (filtering || tracing || !!root) && !focus;
                    const flow =
                      !faded &&
                      (focus || (!bridge && a.degree + b.degree >= 4)) &&
                      animated++ < 10;
                    return (
                      <g
                        key={edge.id}
                        className={
                          "wire tone-" +
                          (tone(a.region) % symbols.length) +
                          (bridge ? " bridge" : "") +
                          (focus ? " current" : "") +
                          (faded ? " muted" : "")
                        }
                      >
                        <path
                          d={d}
                          markerMid={light ? undefined : "url(#current-arrow)"}
                          markerEnd={light ? "url(#current-arrow)" : undefined}
                          vectorEffect="non-scaling-stroke"
                        />
                        {flow && (
                          <path
                            className="atlas-flow"
                            pathLength="100"
                            d={d}
                            style={{
                              animationDelay: tracing
                                ? `calc(${path.indexOf(a.node.id)} * var(--motion-map-step))`
                                : `calc(${-(edge.id % 11)} * var(--motion-map-stagger))`,
                            }}
                          />
                        )}
                      </g>
                    );
                  })}
                </svg>
                {notes.map((note) => (
                  <span
                    className="week-note"
                    key={note.id}
                    style={{ left: note.x, top: note.y }}
                  >
                    {note.caption}
                  </span>
                ))}
                {layout.regions.map((r) => (
                  <button
                    key={r.index}
                    className={
                      "atlas-heading tone-" +
                      (tone(r) % symbols.length) +
                      mutedLane(r)
                    }
                    style={{
                      left: r.x + 9,
                      top: r.y + 4,
                      width: light ? r.w - 18 : r.w * zoom - 22,
                    }}
                    disabled={!!root}
                    onClick={() => goToGroup(r)}
                    title={
                      r.lane.description ||
                      [r.lane.name, r.lane.subtitle].filter(Boolean).join(" · ")
                    }
                  >
                    {week ? (
                      <LaneIcon index={tone(r)} />
                    ) : (
                      <small>{String(r.index + 1).padStart(2, "0")}</small>
                    )}
                    <em>
                      {r.lane.name.replace(/ and /gi, " & ")}
                      {light &&
                        r.lane.translatedName &&
                        r.lane.translatedName !== r.lane.name && (
                          <span className="note-translation" lang="zh-CN">
                            {r.lane.translatedName}
                          </span>
                        )}
                    </em>
                    {light && <b>{r.lane.nodes.length}</b>}
                    {light && r.lane.subtitle && (
                      <span className="lane-question">{r.lane.subtitle}</span>
                    )}
                  </button>
                ))}
                {layout.stations.map((p) => {
                  const n = p.node,
                    tier = evidenceFor(n),
                    depth = reviewDepth(n),
                    box = positions?.get(n.id);
                  const keyPoint = tier === "E3" || tier === "exam";
                  const isMajor = keyPoint || hubs.has(n.id) || related(n.id);
                  const caption = captionFor(n);
                  const translation =
                    language === "bilingual" ? pair(n.title).zh : "";
                  const markerLabel = showDepth
                    ? depthLabels[depth]
                    : tier !== "E0"
                      ? names[tier]
                      : "";
                  const aria =
                    label(n.title) + (markerLabel ? " · " + markerLabel : "");
                  const show =
                    box &&
                    (isMajor || major.has(n.id) || zoom >= 1.45) &&
                    (!tracing || path.includes(n.id)) &&
                    matchIds.has(n.id);
                  return (
                    <button
                      key={n.id}
                      className={
                        "graph-node tone-" +
                        (tone(p.region) % symbols.length) +
                        (isMajor ? " major" : "") +
                        (active === n.id ? " selected" : "") +
                        (root
                          ? group.has(n.id)
                            ? " connected"
                            : " unrelated"
                          : "") +
                        (root && week?.reading === n.id ? " reading" : "") +
                        ((!root && !matchIds.has(n.id)) ||
                        (tracing && !path.includes(n.id))
                          ? " dim"
                          : "")
                      }
                      id={"map-concept-" + n.id}
                      style={{
                        left: p.x,
                        top: p.y,
                        width: light ? p.region.w - 18 : undefined,
                      }}
                      data-depth={depth}
                      title={aria}
                      aria-label={aria}
                      disabled={!!root && !group.has(n.id)}
                      onClick={() => (root ? week?.inspect(n.id) : open(n))}
                    >
                      {showDepth ? (
                        <ReviewMark depth={depth} />
                      ) : (
                        <i aria-hidden="true" data-emphasis={tier} />
                      )}
                      {tracing && path.includes(n.id) && (
                        <sup>{path.indexOf(n.id) + 1}</sup>
                      )}
                      {light ? (
                        <span className="atlas-name column-caption">
                          <span className="note-lines">
                            <strong>{caption}</strong>
                            {translation && translation !== caption && (
                              <span className="note-translation" lang="zh-CN">
                                {translation}
                              </span>
                            )}
                          </span>
                          {active === n.id && (
                            <svg
                              className="selection-ring"
                              aria-hidden="true"
                              viewBox="0 0 160 48"
                              preserveAspectRatio="none"
                            >
                              <path
                                pathLength="1"
                                vectorEffect="non-scaling-stroke"
                                d="M18 4 Q70 1 148 3 Q158 3 157 15 L158 34 Q158 45 148 45 Q67 47 12 45 Q2 45 3 34 L2 16 Q1 2 12 3 L35 3.5"
                              />
                            </svg>
                          )}
                        </span>
                      ) : show ? (
                        <span
                          className="atlas-name"
                          style={{
                            width: box.w,
                            left: box.x - p.x * zoom + 13,
                            top: box.y - p.y * zoom + 13,
                          }}
                        >
                          {caption}
                        </span>
                      ) : (
                        <span className="atlas-reveal">{caption}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
        <SlidePane
          className="week-sheet"
          label={t("Concept details", "概念详情")}
          side={frame?.left ? "left" : "right"}
        >
          {week?.panel}
        </SlidePane>
      </div>
      <div className="atlas-footer">
        <Feedback as="span">
          {filtering ? matchIds.size + " / " : ""}
          {layout.stations.length}{" "}
          {t(layout.stations.length === 1 ? "concept" : "concepts", "个概念")} ·{" "}
          {edges.length} {t(edges.length === 1 ? "link" : "links", "条联系")}
        </Feedback>
        {week && (
          <div className="week-legend">
            {root ? (
              <span>
                {t("Focus", "聚焦")} ·{" "}
                {label(
                  layout.stations.find((s) => s.node.id === root)?.node.title,
                  true,
                )}
              </span>
            ) : (
              reviews.map((k) => (
                <span key={k}>
                  <ReviewMark depth={k} />
                  {depthLabels[k]}
                </span>
              ))
            )}
          </div>
        )}
        {!week && routes.length > 0 && (
          <div className="atlas-questions">
            <Route className="icon-tool" aria-hidden />
            <Select
              aria-label={t("Review question", "复习问题")}
              value={trace?.id ?? ""}
              title={
                trace
                  ? label(trace.title)
                  : t("Review by question", "按问题复习")
              }
              onChange={(e) => {
                changeFilter("All");
                traceRoute(Number(e.target.value) || null);
              }}
            >
              <option value="">{t("Review by question", "按问题复习")}</option>
              {routes.map((r, i) => (
                <option key={r.id} value={r.id}>
                  {i + 1}. {label(r.title, true).slice(0, 78)}
                  {label(r.title, true).length > 78 ? "…" : ""}
                </option>
              ))}
            </Select>
            {trace && (
              <button
                className="button map-tool quiet"
                onClick={() => studyRoute(trace.id)}
              >
                {t("Follow route", "沿路线复习")} →
              </button>
            )}
          </div>
        )}
        <div className="zoom-tools">
          <button
            className="button map-tool quiet icon-only"
            aria-label={
              light ? t("Dark map", "深色地图") : t("Light map", "浅色地图")
            }
            disabled={!!root}
            onClick={() => setLight(!light)}
          >
            {light ? (
              <Moon className="icon-tool" />
            ) : (
              <Sun className="icon-tool" />
            )}
          </button>
          <button
            className="button map-tool quiet icon-only toggle-flow"
            aria-label={
              paused ? t("Play flow", "播放流动") : t("Pause flow", "暂停流动")
            }
            onClick={() => setPaused(!paused)}
          >
            {paused ? (
              <Play className="icon-inline" />
            ) : (
              <Pause className="icon-inline" />
            )}
          </button>
          <button
            className="button map-tool quiet icon-only"
            onClick={() => gestures.zoomBy(1 / 1.3)}
            disabled={gestures.zoom <= gestures.minZoom}
            aria-label={t("Zoom out", "缩小")}
          >
            <Minus className="icon-inline" />
          </button>
          <output>{Math.round(gestures.zoom * 100)}%</output>
          <button
            className="button map-tool quiet icon-only"
            onClick={() => gestures.zoomBy(1.3)}
            disabled={gestures.zoom >= 5}
            aria-label={t("Zoom in", "放大")}
          >
            <Plus className="icon-inline" />
          </button>
          <button className="button map-tool quiet" onClick={gestures.fit}>
            <Scan className="icon-inline" />
            {t("Fit", "全图")}
          </button>
          {!week && screenButton}
        </div>
      </div>
    </div>
  );
}
