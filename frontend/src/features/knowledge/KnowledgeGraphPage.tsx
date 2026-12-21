import { dismiss } from "../../shared/ui/dismiss";
import { StarRating } from "../../shared/ui/design/Reading";
import { StudyDialog } from "../../shared/ui/StudyInputs";
import {
  Badge,
  EmptyState,
  Feedback,
} from "../../shared/ui/design/Information";
import { Tabs } from "../../shared/ui/design/Tabs";
import {
  Input,
  SearchField,
  Select,
  TextArea,
} from "../../shared/ui/design/Fields";
import { CanvasUpdates } from "../../shared/ui/CanvasUpdates";
import { checks, type Levels } from "../../shared/api/checks";
import { CheckLevels } from "../../shared/ui/CheckLevels";
import { WeeklyDetail } from "./WeeklyDetail";
import {
  countReviewWeeks,
  primaryScope,
  QuestionPicker,
  scopeFor,
} from "./WeekScope";
import { PageHeading } from "../../shared/ui/PageHeading";
import { useMapText } from "../../shared/ui/MapLanguage";
import { CourseMap } from "./CourseMap";
import type { MapLane } from "./atlasLayout";
import { ClipboardCheck, Network, ListTree, Plus, Route } from "lucide-react";
import { MapBuilder } from "./MapBuilder";
import { ProfessorInsights } from "./ProfessorInsights";
import { StudentModel } from "./StudentModel";
import { MapTools } from "./MapTools";
import { LanguageModes, useLanguage } from "../../shared/ui/Language";
import { ConceptFocus } from "./ConceptFocus";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import {
  api,
  type Concept,
  type ConceptGroup,
  type Course,
  type Graph,
  type GraphNode,
  type GraphRelation,
} from "../../shared/api";
import { Originals, PriorityReview, reviewDepth } from "./ReviewPanel";
import { Depth } from "./StudyGuide";
import { StudyText } from "../../shared/ui/Language";
import { NewConceptDialog } from "./NewConceptDialog";
import { RouteEditor } from "./RouteEditor";
import { GraphMetadataEditor } from "./GraphMetadataEditor";
import { ConceptLearningFields } from "./ConceptLearningFields";
import {
  CourseEvidence,
  evidenceFor,
  evidenceStars,
  useEvidenceLabels,
} from "./CourseEvidence";
import "./knowledge-graph.css";
import "./course-atlas.css";
import "./knowledge-review.css";
import "./weekly-map.css";
import "./notepaper.css";
import { useMapScreen } from "./useMapScreen";
import { Minimize } from "lucide-react";

const views = ["map", "outline"] as const;
type View = (typeof views)[number];

export function KnowledgeGraphPage({ course }: { course: Course | null }) {
  const { t, language, error: languageError } = useLanguage();
  const { label, pair, texts, refresh } = useMapText();
  function nameOf(group: ConceptGroup | undefined) {
    return label(group?.title, true).trim() || t("Course concepts", "课程概念");
  }

  const [searchParams, setSearchParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const requestedRouteId = Number(searchParams.get("route")) || null;
  const requestedGroupId = Number(searchParams.get("group")) || null;
  const requestedConceptId = Number(searchParams.get("concept")) || null;
  const [graph, setGraph] = useState<Graph | null>(null);
  const [detail, setDetail] = useState<Concept | null>(null);
  const { prose } = useMapText(detail?.translations);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const hasReference = graph?.nodes.some(
    (node) => node.provenance === "reference_fixture",
  );
  const [view, setView] = useState<View>("map");
  const [routeId, setRouteId] = useState<number | null>(null);
  const [routeStep, setRouteStep] = useState(0);
  useEffect(() => {
    setRouteStep(0);
    setDay("");
    history.current = [];
    setAnchorId(null);
    setSearch("");
    setLevel("All");
    setTrace(null);
    setMapSelection(null);
    setFocused(!!requestedRouteId);
  }, [course?.id, requestedRouteId]);
  const [focused, setFocused] = useState(false);
  const [anchorId, setAnchorId] = useState<number | null>(null);
  const [mapSelection, setMapSelection] = useState<number | null>(null);
  const pagePosition = useRef<number | null>(null);
  const restoringCamera = useRef(false);
  function leaveFocus() {
    setSelectedId(anchorId);
    setMapSelection(anchorId);
    setAnchorId(null);
    requestAnimationFrame(() => {
      const top = pagePosition.current;
      // External links have no saved viewport. Bring the linked node into view.
      if (top !== null) window.scrollTo({ top, behavior: "instant" });
      restoringCamera.current = top !== null;
      document.getElementById(`map-concept-${anchorId}`)?.focus({
        preventScroll: restoringCamera.current,
      });
      restoringCamera.current = false;
    });
  }
  const [search, setSearch] = useState("");
  const [level, setLevel] = useState("All");
  const evidenceLabels = useEvidenceLabels();
  const [paused, setPaused] = useState(false);
  const [light, setLight] = useState(true);
  const [reviewMode, setReviewMode] = useState<"exam" | "core" | null>(null);
  useEffect(() => setReviewMode(null), [course?.id]);
  const { stage, screen, toggle } = useMapScreen();
  const [trace, setTrace] = useState<number | null>(null);
  const traced = graph?.routes.find((r) => r.id === trace);

  const [editing, setEditing] = useState(false);
  const [savingConcept, setSavingConcept] = useState(false);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [groupId, setGroupId] = useState("");
  const [newGroup, setNewGroup] = useState("");
  const [relationTarget, setRelationTarget] = useState("");
  const [relationType, setRelationType] = useState("leads_to");
  const [relationLabel, setRelationLabel] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [progress, setProgress] = useState<Record<string, Levels>>({});
  useEffect(() => {
    if (!course) return;
    let active = true;
    checks
      .levels(course.id)
      .then((data) => {
        if (active) setProgress(data);
      })
      .catch(() => {
        if (active)
          setNotice(
            t("Practice progress unavailable.", "暂时无法读取练习进度。"),
          );
      });
    return () => {
      active = false;
    };
  }, [course?.id, revision]);
  useEffect(() => {
    if (!course) {
      setGraph(null);
      return;
    }
    let live = true;
    setError("");
    api
      .graph(course.id, true)
      .then((value) => {
        if (!live) return;
        setGraph(value);
        setRouteId((current) =>
          requestedRouteId &&
          value.routes.some((route) => route.id === requestedRouteId)
            ? requestedRouteId
            : value.routes.some((route) => route.id === current)
              ? current
              : (value.routes[0]?.id ?? null),
        );
        if (requestedRouteId)
          setFocused(value.routes.some((r) => r.id === requestedRouteId));
        if (
          requestedGroupId &&
          value.groups.some((group) => group.id === requestedGroupId)
        ) {
          setFocused(false);
          setView("map");
        }
        const linkedConcept =
          !requestedRouteId && !requestedGroupId
            ? value.nodes.find((node) => node.id === requestedConceptId)
            : undefined;
        const linkedGroup =
          requestedGroupId &&
          value.nodes.find((node) => node.group_id === requestedGroupId);
        if (linkedGroup) setDay(linkedGroup.review_scope ?? "");
        if (linkedConcept) {
          setView("map");
          setDay(linkedConcept.review_scope ?? "");
          setAnchorId(linkedConcept.id);
          pagePosition.current = null;
          setSearchParams({}, { replace: true });
        }
        const requestedStep = value.routes.find(
          (route) => route.id === requestedRouteId,
        )?.steps[0]?.concept_id;
        const requestedGroupConcept = linkedGroup ? linkedGroup.id : null;
        setSelectedId(
          (current) =>
            linkedConcept?.id ??
            requestedGroupConcept ??
            requestedStep ??
            (value.nodes.some((node) => node.id === current)
              ? current
              : (value.routes[0]?.steps[0]?.concept_id ??
                value.nodes[0]?.id ??
                null)),
        );
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [course?.id, requestedRouteId, requestedGroupId, revision]);

  useEffect(() => {
    if (!course || !selectedId) {
      setDetail(null);
      return;
    }
    let live = true;
    api
      .concept(course.id, selectedId)
      .then((value) => {
        if (live) {
          setDetail(value);
          setTitle(value.title);
          setSummary(value.summary);
          setGroupId(value.group_id?.toString() ?? "");
        }
      })
      .catch((issue) => live && setError((issue as Error).message));
    return () => {
      live = false;
    };
  }, [course?.id, selectedId, revision]);

  const route = graph?.routes.find((item) => item.id === routeId) ?? null;
  const selected = graph?.nodes.find((node) => node.id === selectedId) ?? null;
  const selectedTier = selected ? evidenceFor(selected) : "E0";
  const nodeById = useMemo(
    () => new Map(graph?.nodes.map((node) => [node.id, node]) ?? []),
    [graph],
  );
  const anchor = anchorId === null ? null : nodeById.get(anchorId);
  const connection =
    anchor && selected && anchor.id !== selected.id
      ? graph?.relations.find(
          (e) =>
            (e.source_id === selected.id && e.target_id === anchor.id) ||
            (e.source_id === anchor.id && e.target_id === selected.id),
        )
      : undefined;
  const matched = (node: GraphNode) =>
    (!search ||
      `${label(node.title)} ${node.summary} ${pair(node.title).zh} ${pair(node.summary).en}`
        .toLowerCase()
        .includes(search.toLowerCase())) &&
    (level === "All" ||
      evidenceFor(node) === level ||
      node.assessment_scope === level);
  const [chosenDay, setDay] = useState("");
  const primary = primaryScope(graph);
  const day = chosenDay || primary;
  const history = useRef<
    {
      day: string;
      root: number | null;
      reading: number | null;
      trace: number | null;
    }[]
  >([]);
  const scopedView = !!graph?.weeks?.length && !focused;
  const weekly = scopedView && light && view === "map";
  const scoped = useMemo(
    () => (scopedView ? scopeFor(graph, day) : graph),
    [graph, scopedView, day],
  );
  const questions = useMemo(() => {
    const visible = new Set(scoped?.nodes.map((n) => n.id));
    if (scoped?.nodes.some((n) => n.review_scope))
      return scoped.routes.filter((r) => r.steps.length);
    const routes =
      graph?.routes.filter(
        (r) =>
          r.steps.length &&
          r.steps.every((s) => !nodeById.get(s.concept_id)?.review_scope),
      ) ?? [];
    return routes
      .slice()
      .sort(
        (a, b) =>
          Number(b.steps.some((s) => visible.has(s.concept_id))) -
          Number(a.steps.some((s) => visible.has(s.concept_id))),
      );
  }, [graph, scoped, nodeById]);
  function switchWeek(next: string, id: number | null = null) {
    if (id && anchorId)
      history.current.push({ day, root: anchorId, reading: selectedId, trace });
    else history.current = [];
    setDay(next);
    setAnchorId(id);
    setSelectedId(id);
    setTrace(null);
    setLevel("All");
    setMapSelection(null);
    setSearch("");
  }
  function back() {
    const prev = history.current.pop();
    if (prev) {
      setDay(prev.day);
      setAnchorId(prev.root);
      setSelectedId(prev.reading);
      setTrace(prev.trace);
    } else {
      setTrace(null);
      leaveFocus();
    }
  }
  useEffect(() => {
    if (!weekly || !anchorId) return;
    const escape = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !document.querySelector("dialog[open], :popover-open") &&
        !(e.target instanceof HTMLInputElement)
      )
        back();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [weekly, anchorId, day]);
  const lanes = useMemo<MapLane[]>(() => {
    const graph = scoped;
    if (!graph) return [];
    const savedLesson = graph.nodes.some((n) => n.review_scope);
    const activeGroups = new Set(graph.nodes.map((n) => n.group_id));
    const groups: MapLane[] = graph.groups
      .filter((g) => !savedLesson || activeGroups.has(g.id))
      .map((g, tone) => ({
        id: g.id,
        tone,
        name: nameOf(g),
        translatedName:
          language === "bilingual" && g.title ? pair(g.title).zh : undefined,
        subtitle: label(g.subtitle, true),
        description: [label(g.title), label(g.subtitle)]
          .filter(Boolean)
          .join(" · "),
        nodes: [],
      }));
    if (graph.nodes.some((n) => n.group_id === null))
      groups.push({
        id: null,
        name: t("Course concepts", "课程概念"),
        nodes: [],
      });
    const byId = new Map(groups.map((g) => [g.id, g]));
    for (const n of graph.nodes) byId.get(n.group_id)?.nodes.push(n);
    for (const group of groups)
      group.nodes.sort((a, b) => (a.map_order ?? a.id) - (b.map_order ?? b.id));
    return groups.filter((g) => g.nodes.length);
  }, [scoped, language, texts]);
  const overview = view === "map" && (!anchor || weekly) && !(focused && route);
  function chooseRoute(value: number) {
    const next = graph?.routes.find((item) => item.id === value);
    setRouteId(value);
    setRouteStep(0);
    if (next?.steps[0]) {
      const first = nodeById.get(next.steps[0].concept_id);
      if (first?.review_scope || !scoped?.routes.includes(next))
        setDay(first?.review_scope ?? "");
      setFocused(true);
      setSelectedId(next.steps[0].concept_id);
    }
  }
  const routeList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = routeList.current;
    const item = list?.querySelector<HTMLElement>(".route-node.selected");
    if (!list || !item) return;
    if (routeStep === 0) {
      list.scrollTop = 0;
      return;
    }
    const delta =
      item.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (delta < 0 || delta + item.offsetHeight > list.clientHeight)
      list.scrollTop += delta - (list.clientHeight - item.offsetHeight) / 2;
  }, [routeStep, routeId, focused]);
  function moveStep(index: number) {
    if (!route) return;
    const bounded = Math.max(0, Math.min(route.steps.length - 1, index));
    setRouteStep(bounded);
    setSelectedId(route.steps[bounded].concept_id);
  }
  async function saveConcept(event: FormEvent) {
    event.preventDefault();
    if (!course || !selectedId || savingConcept) return;
    const layer = event.currentTarget.closest("dialog");
    setSavingConcept(true);
    setError("");
    try {
      await api.updateConcept(course.id, selectedId, {
        title,
        summary,
        group_id: groupId ? Number(groupId) : null,
      });
      await dismiss(layer, () => setEditing(false));
      setRevision((value) => value + 1);
      setNotice(t("Concept saved.", "已保存概念。"));
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setSavingConcept(false);
    }
  }
  async function addGroup(event: FormEvent) {
    event.preventDefault();
    if (!course || !newGroup.trim()) return;
    try {
      await api.createGroup(course.id, {
        position: (graph?.groups.length ?? 0) + 1,
        title: newGroup.trim(),
      });
      setNewGroup("");
      setRevision((value) => value + 1);
      setNotice(t("Group added.", "已添加分组。"));
    } catch (issue) {
      setError((issue as Error).message);
    }
  }
  async function addRelation(event: FormEvent) {
    event.preventDefault();
    if (!course || !selectedId || !relationTarget) return;
    try {
      await api.createRelation(course.id, {
        source_id: selectedId,
        target_id: Number(relationTarget),
        relation_type: relationType,
        label: relationLabel.trim(),
      });
      setRelationTarget("");
      setRelationLabel("");
      setRevision((value) => value + 1);
      setNotice(t("Directed relation saved.", "已保存关联。"));
    } catch (issue) {
      setError((issue as Error).message);
    }
  }
  async function removeRelation(edge: GraphRelation) {
    if (!course) return;
    try {
      await api.deleteRelation(course.id, edge.id);
      setRevision((value) => value + 1);
      setNotice(t("Relation removed.", "已移除关联。"));
    } catch (issue) {
      setError((issue as Error).message);
    }
  }

  function showConcept(id: number) {
    const target = nodeById.get(id);
    setSearchParams({}, { replace: true });
    if (!target) return;
    setView("map");
    setFocused(false);
    switchWeek(target.review_scope ?? "", id);
  }
  function toggleReport(key: "student" | "insights", open: boolean) {
    const next = new URLSearchParams(searchParams);
    if (open) next.set(key, "1");
    else next.delete(key);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  }
  return (
    <>
      <PageHeading
        course={course}
        title={t("Knowledge", "知识地图")}
        subtitle={
          course && <CanvasUpdates key={course.id} course={course.id} />
        }
        action={
          course && (
            <div className="heading-actions graph-heading-actions">
              <ProfessorInsights
                key={`insights-${course.id}`}
                course={course}
                open={
                  searchParams.has("insights") && !searchParams.has("student")
                }
                show={(open) => toggleReport("insights", open)}
                onConcept={showConcept}
              />
              <StudentModel
                key={`student-${course.id}`}
                course={course}
                open={searchParams.has("student")}
                show={(open) => toggleReport("student", open)}
                onConcept={showConcept}
                conceptName={(id) => label(nodeById.get(id)?.title)}
              />
              <MapBuilder
                course={course.id}
                key={course.id}
                refresh={(n) => {
                  refresh();
                  setRevision((x) => x + 1);
                  setNotice(
                    t(
                      `Map updated · ${n} new concepts`,
                      `已更新地图 · 新增 ${n} 个概念`,
                    ),
                  );
                }}
              />
              {graph && (
                <MapTools
                  error={error}
                  notice={notice}
                  routes={
                    graph.nodes.length > 0 && (
                      <RouteEditor
                        course={course}
                        graph={graph}
                        selectedConceptId={selectedId}
                        onSaved={(id) => {
                          setRouteId(id);
                          setRouteStep(0);
                          setRevision((value) => value + 1);
                          setNotice(
                            id
                              ? t("Route saved.", "路线已保存。")
                              : t("Route deleted.", "路线已删除。"),
                          );
                        }}
                      />
                    )
                  }
                  metadata={
                    (graph.groups.length > 0 || graph.nodes.length > 0) && (
                      <GraphMetadataEditor
                        course={course}
                        graph={graph}
                        selectedId={selectedId}
                        onSaved={() => setRevision((value) => value + 1)}
                      />
                    )
                  }
                >
                  <div className="graph-editor-grid">
                    <form onSubmit={(event) => void addGroup(event)}>
                      <h3>{t("Add a group", "添加分组")}</h3>
                      <Input
                        aria-label={t("New group title", "新分组名称")}
                        placeholder={t("Group title", "分组名称")}
                        value={newGroup}
                        onChange={(event) => setNewGroup(event.target.value)}
                      />
                      <button className="button" disabled={!newGroup.trim()}>
                        {t("Add group", "添加分组")}
                      </button>
                    </form>
                    <form onSubmit={(event) => void addRelation(event)}>
                      <h3>{t("Add a directed relation", "添加有向关系")}</h3>
                      {selected && (
                        <p>
                          {t("From", "起点")} · {label(selected.title)}
                        </p>
                      )}
                      <Select
                        aria-label={t("Target concept", "目标概念")}
                        value={relationTarget}
                        onChange={(event) =>
                          setRelationTarget(event.target.value)
                        }
                      >
                        <option value="">
                          {t("Choose target concept", "选择目标概念")}
                        </option>
                        {graph?.nodes
                          .filter((node) => node.id !== selectedId)
                          .map((node) => (
                            <option key={node.id} value={node.id}>
                              {label(node.title)}
                            </option>
                          ))}
                      </Select>
                      <Select
                        aria-label={t("Relation type", "关联类型")}
                        value={relationType}
                        onChange={(event) =>
                          setRelationType(event.target.value)
                        }
                      >
                        <option value="leads_to">
                          {t("Leads to", "指向")}
                        </option>
                        <option value="prerequisite">
                          {t("Prerequisite", "前提")}
                        </option>
                        <option value="supports">
                          {t("Supports", "支持")}
                        </option>
                        <option value="contrasts">
                          {t("Contrasts", "对比")}
                        </option>
                        <option value="applies_to">
                          {t("Applies to", "适用于")}
                        </option>
                      </Select>
                      <Input
                        aria-label={t("Relation label", "关系说明")}
                        placeholder={t(
                          "Optional relation label",
                          "关系说明（可选）",
                        )}
                        value={relationLabel}
                        onChange={(event) =>
                          setRelationLabel(event.target.value)
                        }
                      />
                      <button
                        className="button"
                        disabled={!selectedId || !relationTarget}
                      >
                        {t("Save relation", "保存关系")}
                      </button>
                    </form>
                    <div>
                      <h3>
                        {t("Relations for selected concept", "当前概念的关联")}
                      </h3>
                      {graph?.relations
                        .filter(
                          (edge) =>
                            edge.source_id === selectedId ||
                            edge.target_id === selectedId,
                        )
                        .map((edge) => (
                          <div className="graph-edit-relation" key={edge.id}>
                            <span>
                              {label(nodeById.get(edge.source_id)?.title)} →{" "}
                              {label(nodeById.get(edge.target_id)?.title)}
                            </span>
                            <button
                              className="button compact danger"
                              onClick={() => void removeRelation(edge)}
                            >
                              {t("Remove", "移除")}
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                </MapTools>
              )}
              <button className="button" onClick={() => setAdding(true)}>
                <Plus aria-hidden />
                {t("Add concept", "添加概念")}
              </button>
              {adding && (
                <NewConceptDialog
                  key={course.id}
                  courseId={course.id}
                  onClose={() => setAdding(false)}
                  onSaved={(id) => {
                    setAdding(false);
                    setAnchorId(null);
                    setEditing(false);
                    setFocused(false);
                    setView("map");
                    setDay("");
                    history.current = [];
                    setSearch("");
                    setLevel("All");
                    setTrace(null);
                    setMapSelection(null);
                    setSelectedId(id);
                    setSearchParams({}, { replace: true });
                    setNotice(
                      t(
                        "Concept saved with its original citation.",
                        "概念及原始出处已保存。",
                      ),
                    );
                    setRevision((n) => n + 1);
                  }}
                />
              )}
              {graph?.nodes.length && !(weekly && anchor && selected) ? (
                <Link
                  className="button graph-practice-link"
                  to={
                    selectedId ? `/practice?concept=${selectedId}` : "/practice"
                  }
                >
                  <ClipboardCheck aria-hidden />
                  {t("Practice", "课后自查")}
                </Link>
              ) : null}
            </div>
          )
        }
      />
      {!course ? (
        <EmptyState className="panel learning-empty">
          <h2>{t("Choose a course first", "请先选择课程")}</h2>
          <Link className="button" to="/courses">
            {t("Open courses", "打开课程")}
          </Link>
        </EmptyState>
      ) : (
        <>
          {error && !editing && (
            <Feedback tone="error" className="error-banner">
              {error}{" "}
              <button
                className="button"
                onClick={() => setRevision((value) => value + 1)}
              >
                {t("Retry", "重试")}
              </button>
            </Feedback>
          )}
          {notice && <Feedback className="learning-notice">{notice}</Feedback>}
          {hasReference && (
            <div className="learning-notice">
              {t(
                "Imported map · lecture claims and exam signals unverified",
                "导入地图 · 课堂陈述和考试重点未经核实",
              )}
            </div>
          )}
          {!graph && !error && (
            <Feedback as="p" tone="loading" className="loading">
              {t("Loading map…", "正在加载地图…")}
            </Feedback>
          )}
          {graph && !graph.nodes.length ? (
            <EmptyState className="panel learning-empty">
              <h2>{t("No concepts yet", "还没有概念")}</h2>
            </EmptyState>
          ) : (
            graph && (
              <div
                ref={stage}
                className={
                  "knowledge-stage" +
                  (screen ? " map-screen" : "") +
                  (weekly ? " weekly-stage" : "") +
                  (light ? " light-stage" : "")
                }
              >
                {reviewMode && (
                  <PriorityReview
                    nodes={scoped?.nodes ?? graph.nodes}
                    mode={reviewMode}
                    close={() => setReviewMode(null)}
                    open={(n) => {
                      setReviewMode(null);
                      setTrace(null);
                      history.current = [];
                      pagePosition.current = window.scrollY;
                      setSelectedId(n.id);
                      setAnchorId(n.id);
                      setMapSelection(n.id);
                    }}
                  />
                )}
                <div className="knowledge-toolbar">
                  {screen && weekly && (
                    <div className="week-brand">
                      <strong>SaidTwice</strong>
                      <span title={course.name}>
                        {course.code || course.name}
                      </span>
                      <b>{t("Knowledge map", "知识地图")}</b>
                    </div>
                  )}
                  <Tabs
                    className="graph-tabs"
                    role="tablist"
                    aria-label={t("Knowledge views", "知识视图")}
                  >
                    {views.map((item) => (
                      <button
                        key={item}
                        role="tab"
                        aria-selected={view === item && !focused}
                        tabIndex={view === item && !focused ? 0 : -1}
                        onClick={() => {
                          history.current = [];
                          setTrace(null);
                          setLevel("All");
                          if (anchor && item === "map") return leaveFocus();
                          setAnchorId(null);
                          setFocused(false);
                          setView(item);
                        }}
                      >
                        {item === "map" ? (
                          <Network className="icon-tool" />
                        ) : (
                          <ListTree className="icon-tool" />
                        )}
                        {item === "map"
                          ? t("Map", "全图")
                          : t("Outline", "大纲")}
                      </button>
                    ))}
                    {route && (
                      <button
                        role="tab"
                        aria-selected={focused}
                        tabIndex={focused ? 0 : -1}
                        onClick={() => {
                          setAnchorId(null);
                          history.current = [];
                          setTrace(null);
                          setView("map");
                          chooseRoute(
                            scoped?.routes.find((r) => r.id === route.id)?.id ??
                              scoped?.routes[0]?.id ??
                              route.id,
                          );
                        }}
                      >
                        <Route className="icon-tool" />
                        {t("Reasoning", "推理路线")}
                      </button>
                    )}
                  </Tabs>
                  {!focused && (!anchor || weekly) && (
                    <div className="graph-tools">
                      <SearchField
                        aria-label={t("Find a concept", "查找概念")}
                        placeholder={t("Find a concept…", "搜索概念…")}
                        value={search}
                        onKeyDown={(event) => {
                          if (
                            event.key !== "Enter" ||
                            !overview ||
                            !search.trim()
                          )
                            return;
                          event.preventDefault();
                          const hits = (scoped ?? graph).nodes.filter(matched);
                          const target =
                            hits.find(
                              (n) =>
                                label(n.title, true).toLowerCase() ===
                                search.trim().toLowerCase(),
                            ) ?? hits[0];
                          if (target) {
                            pagePosition.current = null;
                            history.current = [];
                            setTrace(null);
                            setSelectedId(target.id);
                            setAnchorId(target.id);
                          }
                        }}
                        onChange={(event) => {
                          setTrace(null);
                          if (weekly) {
                            history.current = [];
                            setAnchorId(null);
                          }
                          setSearch(event.target.value);
                        }}
                      />
                      {!weekly &&
                        (((level === "E0" || view === "outline") &&
                          graph.nodes.some((n) => evidenceFor(n) !== "E0")) ||
                          graph.nodes.some(
                            (n) => n.assessment_scope !== "unknown",
                          )) && (
                          <Select
                            aria-label={t(
                              "Filter by evidence level",
                              "按证据等级筛选",
                            )}
                            value={level}
                            onChange={(event) => {
                              setTrace(null);
                              setLevel(event.target.value);
                            }}
                          >
                            <option value="All">
                              {t("All evidence", "全部证据")}
                            </option>
                            {(
                              [
                                ...(Object.keys(
                                  evidenceStars,
                                ) as (keyof typeof evidenceStars)[]),
                                "in",
                                "out",
                              ] as const
                            )
                              .filter((e) =>
                                graph.nodes.some(
                                  (n) =>
                                    evidenceFor(n) === e ||
                                    n.assessment_scope === e,
                                ),
                              )
                              .map((e) => (
                                <option key={e} value={e}>
                                  {evidenceLabels[e]}
                                </option>
                              ))}
                          </Select>
                        )}
                    </div>
                  )}
                  {weekly && scoped && (
                    <QuestionPicker
                      routes={questions}
                      local={scoped.routes}
                      route={trace}
                      choose={(r) => {
                        if (!r) return;
                        if (!scoped.routes.includes(r)) {
                          history.current.push({
                            day,
                            root: anchorId,
                            reading: selectedId,
                            trace,
                          });
                          setDay("");
                        } else history.current = [];
                        setTrace(r.id);
                        setAnchorId(r.steps[0].concept_id);
                        setSelectedId(r.steps[0].concept_id);
                        setSearch("");
                        setLevel("All");
                      }}
                    />
                  )}
                  {weekly && screen && (
                    <LanguageModes compact className="week-language" />
                  )}
                  {weekly && screen && languageError && (
                    <Feedback as="small" tone="error">
                      {languageError}
                    </Feedback>
                  )}
                  {screen && !overview && (
                    <button
                      className="button map-tool quiet icon-only screen-exit"
                      onClick={toggle}
                      aria-label={t("Exit full screen", "退出全屏")}
                    >
                      <Minimize className="icon-tool" />
                    </button>
                  )}
                </div>
                <div
                  className={`knowledge-workspace ${overview ? "map-overview" : ""}`}
                >
                  <section className="panel graph-main">
                    {anchor && !weekly && (
                      <ConceptFocus
                        light={light}
                        paused={paused}
                        lanes={lanes}
                        anchor={anchor}
                        nodes={nodeById}
                        edges={(scoped ?? graph).relations}
                        selected={selectedId}
                        inspect={setSelectedId}
                        close={leaveFocus}
                      />
                    )}
                    <div hidden={!overview}>
                      <CourseMap
                        restoringCamera={restoringCamera}
                        key={course.id}
                        week={
                          weekly && scoped
                            ? {
                                weeks: graph.weeks!,
                                primary,
                                reviewCount: countReviewWeeks(graph),
                                day,
                                choose: switchWeek,
                                root: anchorId,
                                reading: selectedId,
                                inspect: setSelectedId,
                                panel:
                                  anchor && selected ? (
                                    <WeeklyDetail
                                      levels={progress[selected.id]}
                                      course={course.id}
                                      node={selected}
                                      root={anchor}
                                      graph={scoped}
                                      courseGraph={graph}
                                      day={day}
                                      detail={detail}
                                      visit={switchWeek}
                                      backDay={history.current.at(-1)?.day}
                                      back={back}
                                      inspect={setSelectedId}
                                      route={traced}
                                    />
                                  ) : null,
                              }
                            : undefined
                        }
                        lanes={lanes}
                        edges={(scoped ?? graph).relations}
                        matched={matched}
                        selected={mapSelection}
                        requestedGroup={requestedGroupId}
                        screen={screen}
                        toggleScreen={toggle}
                        routes={(scoped ?? graph).routes}
                        trace={traced}
                        traceRoute={(id) => {
                          setSearch("");
                          setTrace(id);
                        }}
                        studyRoute={chooseRoute}
                        filtering={
                          (!weekly || !anchorId) &&
                          (!!search || level !== "All")
                        }
                        paused={paused}
                        light={light}
                        setPaused={setPaused}
                        setLight={(v) => {
                          history.current = [];
                          setAnchorId(null);
                          setTrace(null);
                          setLight(v);
                        }}
                        filter={level}
                        changeFilter={setLevel}
                        onReview={setReviewMode}
                        open={(node) => {
                          history.current = [];
                          pagePosition.current = window.scrollY;
                          setSelectedId(node.id);
                          setAnchorId(node.id);
                        }}
                      />
                    </div>
                    <div hidden={!!anchor || overview}>
                      {focused && route && (
                        <div className="graph-route-select">
                          <label htmlFor="reasoning-route">
                            {t("REASONING ROUTE", "推理路线")}
                          </label>
                          <div>
                            <Select
                              id="reasoning-route"
                              value={routeId ?? ""}
                              onChange={(event) =>
                                chooseRoute(Number(event.target.value))
                              }
                            >
                              {graph?.routes.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {String(item.position).padStart(2, "0")} ·{" "}
                                  {label(item.title, true).slice(0, 60)}
                                  {label(item.title, true).length > 60
                                    ? "…"
                                    : ""}
                                </option>
                              ))}
                            </Select>
                          </div>
                        </div>
                      )}
                      {view === "map" && route && focused && (
                        <div className="route-progress">
                          <b>
                            {routeStep + 1}/{route.steps.length} ·{" "}
                            {label(
                              nodeById.get(route.steps[routeStep]?.concept_id)
                                ?.title,
                            )}
                          </b>
                          <div>
                            {" "}
                            <button
                              className="button compact"
                              onClick={() => moveStep(routeStep - 1)}
                              disabled={routeStep === 0}
                            >
                              {t("Previous", "上一页")}
                            </button>
                            <button
                              className="button compact"
                              onClick={() => moveStep(routeStep + 1)}
                              disabled={routeStep === route.steps.length - 1}
                            >
                              {t("Next", "下一页")}
                            </button>
                          </div>
                          {route.steps[routeStep]?.guidance && (
                            <p>{label(route.steps[routeStep]?.guidance)}</p>
                          )}
                        </div>
                      )}
                      {view === "map" && focused && route && (
                        <div
                          className={
                            "route-sequence" + (paused ? " paused" : "")
                          }
                          ref={routeList}
                        >
                          <h3 className="route-title">{prose(route.title)}</h3>
                          {route.steps.map((step, index) => {
                            const node = nodeById.get(step.concept_id);
                            if (!node) return null;
                            return (
                              <div key={step.id} className="route-node-wrap">
                                <button
                                  aria-current={selectedId === node.id}
                                  className={`route-node list-row ${selectedId === node.id ? "selected" : ""}`}
                                  title={label(node.title)}
                                  onClick={() => {
                                    setSelectedId(node.id);
                                    setRouteStep(index);
                                  }}
                                >
                                  <span
                                    className={
                                      "route-stop tone-" +
                                      (lanes.findIndex(
                                        (l) => l.id === node.group_id,
                                      ) %
                                        7)
                                    }
                                  >
                                    {String(index + 1).padStart(2, "0")}
                                  </span>
                                  <span>
                                    <small className="indicator-meta">
                                      {nameOf(
                                        graph?.groups.find(
                                          (group) => group.id === node.group_id,
                                        ),
                                      )}
                                    </small>
                                    <strong className="indicator-label">
                                      {label(node.title)}
                                    </strong>
                                    <em>
                                      {label(node.summary, true).split("\n")[0]}
                                    </em>
                                  </span>
                                  {evidenceFor(node) !== "E0" && (
                                    <b
                                      className={`evidence-level ${evidenceFor(node).toLowerCase()}`}
                                    >
                                      {evidenceLabels[evidenceFor(node)]}
                                    </b>
                                  )}
                                </button>
                                {index < route.steps.length - 1 && (
                                  <div
                                    className={
                                      "route-arrow" +
                                      (routeStep === index ? " next-stop" : "")
                                    }
                                  >
                                    <span aria-hidden>↓</span>
                                    {label(
                                      graph.relations.find(
                                        (e) =>
                                          e.source_id === node.id &&
                                          e.target_id ===
                                            route.steps[index + 1].concept_id,
                                      )?.label,
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {view === "outline" && (
                        <div className="graph-outline">
                          {lanes.map((lane, index) => (
                            <div key={lane.id ?? "ungrouped"}>
                              <h3>
                                {index + 1} · {lane.name.toUpperCase()}
                              </h3>
                              {lane.nodes.filter(matched).map((node) => (
                                <button
                                  key={node.id}
                                  className="list-row row-marked"
                                  aria-current={node.id === selectedId}
                                  title={label(node.title)}
                                  onClick={() => setSelectedId(node.id)}
                                >
                                  <span>
                                    <strong className="indicator-label">
                                      <span className="row-title">
                                        {label(node.title)}
                                      </span>
                                    </strong>
                                    <small className="indicator-meta">
                                      {label(node.summary, true).split("\n")[0]}
                                    </small>
                                  </span>
                                  {evidenceFor(node) !== "E0" && (
                                    <b
                                      className={`evidence-level ${evidenceFor(node).toLowerCase()}`}
                                    >
                                      {evidenceLabels[evidenceFor(node)]}
                                    </b>
                                  )}
                                </button>
                              ))}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </section>
                  {!overview && (
                    <aside
                      className="panel graph-inspector"
                      aria-label={t("Concept details", "概念详情")}
                    >
                      {selected && detail?.id === selected.id ? (
                        <div className="graph-inspector-body" key={selectedId}>
                          {(!anchor ||
                            anchor.group_id !== selected.group_id) && (
                            <div className="graph-section-title">
                              {nameOf(
                                graph?.groups.find(
                                  (group) => group.id === selected.group_id,
                                ),
                              ).toUpperCase()}
                            </div>
                          )}
                          <ConceptLearningFields
                            sources={
                              <Originals
                                key={detail.id}
                                course={course.id}
                                node={selected}
                                detail={detail}
                              />
                            }
                            course={course}
                            concept={detail}
                            onSaved={() => setRevision((value) => value + 1)}
                          >
                            <div className="graph-badges">
                              {detail.provenance === "accepted_candidate" && (
                                <Badge tone="example">
                                  {t("AI synthesis", "AI 整理")}
                                </Badge>
                              )}
                              {selected.guide &&
                              selected.guide.depth === reviewDepth(selected) ? (
                                <Depth guide={selected.guide} />
                              ) : (
                                selectedTier !== "E0" && (
                                  <Badge tone="source">
                                    {selectedTier === "rubric" ? (
                                      <span aria-hidden>◇</span>
                                    ) : (
                                      <StarRating
                                        className="concept-stars"
                                        value={evidenceStars[selectedTier]}
                                        outline={
                                          selectedTier === "exam" ||
                                          selectedTier === "discussion" ||
                                          selectedTier === "reading"
                                        }
                                      />
                                    )}{" "}
                                    {evidenceLabels[selectedTier]}
                                  </Badge>
                                )
                              )}
                              {selected.assessment_scope !== "unknown" && (
                                <Badge
                                  tone={
                                    selected.assessment_scope === "in"
                                      ? "attention"
                                      : "neutral"
                                  }
                                >
                                  {selected.assessment_scope === "in"
                                    ? t("In scope", "范围内")
                                    : t("Out of scope", "范围外")}
                                </Badge>
                              )}
                            </div>
                            <p className="graph-summary">
                              {prose(detail.summary)}
                            </p>
                            {connection?.label && (
                              <p className="connection-reason">
                                <strong>
                                  {label(
                                    nodeById.get(connection.source_id)?.title,
                                    true,
                                  )}{" "}
                                  →{" "}
                                  {label(
                                    nodeById.get(connection.target_id)?.title,
                                    true,
                                  )}
                                </strong>
                                {prose(connection.label)}
                              </p>
                            )}
                            {selected.guide &&
                            selected.guide.depth === reviewDepth(selected) ? (
                              <section className="course-evidence">
                                <p>
                                  <StudyText {...selected.guide.reason} />
                                </p>
                              </section>
                            ) : (
                              <CourseEvidence node={selected} />
                            )}
                            {selected.provenance === "reference_fixture" && (
                              <div className="graph-source-warning">
                                <strong>
                                  {t(
                                    "WHY THIS MATTERS · UNVERIFIED",
                                    "重要性 · 未核实",
                                  )}
                                </strong>
                                <p>
                                  {detail.why_matters ||
                                    t(
                                      "Imported map analysis; check the original course source.",
                                      "导入的地图分析，请核对课程原文。",
                                    )}
                                </p>
                              </div>
                            )}
                            {detail.why_matters &&
                              selected.provenance !== "reference_fixture" && (
                                <p>
                                  <strong>
                                    {t("Why it matters", "重要性")}
                                  </strong>{" "}
                                  · {prose(detail.why_matters)}
                                </p>
                              )}
                          </ConceptLearningFields>
                          {!anchor && (
                            <>
                              <div className="graph-section-title">
                                {t("RELATIONS", "关联")}
                              </div>
                              <div className="graph-neighbors">
                                {graph?.relations
                                  .filter(
                                    (edge) =>
                                      edge.source_id === selectedId ||
                                      edge.target_id === selectedId,
                                  )
                                  .map((edge) => {
                                    const other = nodeById.get(
                                      edge.source_id === selectedId
                                        ? edge.target_id
                                        : edge.source_id,
                                    );
                                    return (
                                      <button
                                        key={edge.id}
                                        onClick={() =>
                                          setSelectedId(other?.id ?? null)
                                        }
                                      >
                                        {edge.source_id === selectedId
                                          ? "→"
                                          : "←"}{" "}
                                        {label(other?.title)}{" "}
                                        <small>
                                          {label(edge.label) ||
                                            edge.relation_type}
                                        </small>
                                      </button>
                                    );
                                  })}
                                {!graph?.relations.some(
                                  (edge) =>
                                    edge.source_id === selectedId ||
                                    edge.target_id === selectedId,
                                ) && (
                                  <p>
                                    {t(
                                      "No relations recorded yet.",
                                      "尚未记录关联。",
                                    )}
                                  </p>
                                )}
                              </div>
                            </>
                          )}
                          {progress[detail.id] && (
                            <CheckLevels levels={progress[detail.id]} />
                          )}
                          <div className="graph-inspector-actions">
                            <Link
                              className="button primary"
                              to={`/knowledge/recall?concept=${selectedId}`}
                            >
                              {t("Study concept", "复习概念")}
                            </Link>
                            <button
                              className="button"
                              aria-haspopup="dialog"
                              onClick={() => {
                                setError("");
                                setEditing(true);
                              }}
                            >
                              {t("Edit concept", "编辑概念")}
                            </button>
                          </div>
                          {editing && (
                            <StudyDialog
                              kind="sheet"
                              busy={savingConcept}
                              title={t("Edit concept", "编辑概念")}
                              onClose={() => setEditing(false)}
                            >
                              <form
                                className="graph-edit"
                                onSubmit={(event) => void saveConcept(event)}
                              >
                                <label>
                                  {t("Title", "标题")}
                                  <Input
                                    value={title}
                                    required
                                    onChange={(event) =>
                                      setTitle(event.target.value)
                                    }
                                  />
                                </label>
                                <label>
                                  {t("Explanation", "解释")}
                                  <TextArea
                                    value={summary}
                                    required
                                    rows={5}
                                    onChange={(event) =>
                                      setSummary(event.target.value)
                                    }
                                  />
                                </label>
                                <label>
                                  {t("Group", "分组")}
                                  <Select
                                    value={groupId}
                                    onChange={(event) =>
                                      setGroupId(event.target.value)
                                    }
                                  >
                                    <option value="">
                                      {t("Unsorted", "未分组")}
                                    </option>
                                    {graph?.groups.map((group) => (
                                      <option key={group.id} value={group.id}>
                                        {nameOf(group)}
                                      </option>
                                    ))}
                                  </Select>
                                </label>
                                <button
                                  className="button primary"
                                  disabled={savingConcept}
                                >
                                  {t("Save concept", "保存概念")}
                                </button>
                              </form>
                              {error && (
                                <Feedback tone="error">{error}</Feedback>
                              )}
                            </StudyDialog>
                          )}
                        </div>
                      ) : (
                        <EmptyState
                          as="div"
                          variant="inline"
                          className="empty-state"
                        >
                          {selected
                            ? t("Loading concept…", "正在加载概念…")
                            : t("Select a concept", "选择概念")}
                        </EmptyState>
                      )}
                    </aside>
                  )}
                </div>
              </div>
            )
          )}
        </>
      )}
    </>
  );
}
