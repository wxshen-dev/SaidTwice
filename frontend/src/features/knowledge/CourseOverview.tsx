import { EmptyState, Feedback } from "../../shared/ui/design/Information";
import { Tabs } from "../../shared/ui/design/Tabs";
import { Select } from "../../shared/ui/design/Fields";
import { useCanvasRevision } from "../../shared/ui/CanvasActivity";
import { useState, useRef, useEffect, type ReactNode } from "react";
import { BookOpen, ArrowLeft, NotebookPen, Quote } from "lucide-react";
import { StudyText, useLanguage } from "../../shared/ui/Language";
import type { Citation, Facet } from "../../shared/api/insights";
import {
  professor,
  type CourseReport,
  type LearningAction,
  type SourceUse,
} from "../../shared/api/professor";
import { ExcerptList } from "./InsightSheets";
import { ReportBuilder, useRoles } from "./ReportBuilder";
import "./course-overview.css";

const order: Facet[] = [
  "priority",
  "depth",
  "reasoning",
  "assessment",
  "grading",
];
type Proof = { label: string; refs: number[]; use?: SourceUse; scope?: string };
export function useFacets() {
  const { t } = useLanguage();
  return {
    priority: t("Teaching priorities", "教学重点"),
    depth: t("Expected depth", "掌握深度"),
    reasoning: t("Reasoning", "推理方式"),
    assessment: t("Assessment", "考察方式"),
    grading: t("Grading criteria", "评分依据"),
  };
}

export function CourseOverview({
  course,
  children,
}: {
  course: number;
  children: ReactNode;
}) {
  const { t, language } = useLanguage();
  const labels = useFacets();
  const compact = [
    t("Focus", "重点"),
    t("Depth", "深度"),
    t("Logic", "推理"),
    t("Tasks", "考察"),
    t("Marks", "评分"),
  ];
  const [view, setView] = useState<"overview" | "evidence" | "notes">(
    "overview",
  );
  const [report, setReport] = useState<CourseReport | null>();
  const [error, fail] = useState(false);
  const [revision, reload] = useState(0);
  const lastSync = useCanvasRevision(course);
  const [builder, configure] = useState(false);
  const [proof, select] = useState("priority");
  const sender = useRef<HTMLButtonElement | null>(null);
  const [sources, setSources] = useState<Record<number, Citation>>();
  const [sourceError, sourceFail] = useState(false);
  const [retry, again] = useState(0);
  const groupPicker = useRef<HTMLSelectElement>(null);
  const overview = useRef<HTMLDivElement>(null);
  const profile = report?.profile;
  useEffect(() => {
    const ctl = new AbortController();
    fail(false);
    professor
      .latest(course, ctl.signal)
      .then((data) => {
        if (!ctl.signal.aborted) setReport(data);
      })
      .catch(() => {
        if (!ctl.signal.aborted) fail(true);
      });
    return () => ctl.abort();
  }, [course, revision, lastSync]);
  useEffect(() => {
    if (view !== "evidence" || !report || sources) return;
    const ctl = new AbortController();
    sourceFail(false);
    professor
      .sources(course, report.ticket, ctl.signal)
      .then((s) => {
        if (!ctl.signal.aborted) setSources(s);
      })
      .catch(() => {
        if (!ctl.signal.aborted) sourceFail(true);
      });
    return () => ctl.abort();
  }, [view, course, report, sources, retry]);
  useEffect(() => {
    if (view === "evidence") groupPicker.current?.focus();
    if (view === "overview") {
      sender.current?.focus({ preventScroll: true });
      sender.current = null;
    }
  }, [view]);

  const groups: Record<string, Proof> = {};
  if (profile) {
    for (const id of order)
      groups[id] = { label: labels[id], refs: profile[id].refs };
  }
  const standards =
    profile?.standards.map((item, i) => {
      const actions = "actions" in item ? item.actions : [item];
      return {
        skill: item.skill,
        actions: actions.map((action, j) => {
          const key = `${i + 1}.${j + 1}`;
          const title = action.context ?? item.skill;
          const text = language === "zh" ? title.zh : title.en;
          groups[key] = {
            label:
              key + " · " + (text.length > 55 ? text.slice(0, 54) + "…" : text),
            refs: action.refs,
            scope: action.scope_quote,
          };
          return { ...action, key };
        }),
      };
    }) ?? [];

  if (report?.unresolved?.length) {
    groups.unresolved = {
      label: t("Missing context", "上下文待核对"),
      refs: report.unresolved,
    };
  }
  const purposes = {
    supports: t("Support", "支持"),
    qualifies: t("Qualification", "限制条件"),
    background: t("Background", "背景"),
    unresolved: t("Unclear", "待核实"),
  };
  const roles = useRoles();
  profile?.source_use?.forEach((use, i) => {
    const item = sources?.[use.refs[0]];
    const kind = item?.kind === "rubric" ? "assignment" : item?.kind;
    groups["source" + i] = {
      label: `${i + 1} · ${kind ? roles[kind] : t("Source", "资料")} · ${purposes[use.role]}`,
      refs: use.refs,
      use,
    };
  });
  function cite(key: string, caption = t("Sources", "查看依据")) {
    const count = groups[key].refs.length;
    if (!count) return <small>{t("No direct evidence", "没有直接依据")}</small>;
    return (
      <button
        className="text-action report-cite"
        onClick={(e) => {
          sender.current = e.currentTarget;
          select(key);
          setView("evidence");
        }}
      >
        <Quote className="icon-inline" aria-hidden />
        {caption} ({count})
      </button>
    );
  }
  const current = groups[proof];
  const primary = sources?.[current.refs[0]];
  return (
    <>
      <div className="report-toolbar">
        <Tabs className="report-toggle">
          <button
            aria-pressed={view === "overview"}
            onClick={() => setView("overview")}
          >
            <BookOpen aria-hidden className="icon-tool" />
            {t("Overview", "教学总览")}
          </button>
          <button
            aria-pressed={view !== "overview"}
            onClick={() => setView(report ? "evidence" : "notes")}
          >
            <Quote aria-hidden className="icon-tool" />
            {t("Evidence", "分析依据")}
          </button>
        </Tabs>
        <button className="button primary report-build" onClick={() => configure(true)}>
          <NotebookPen className="icon-tool" aria-hidden />
          {t("Analyze sources", "分析资料")}
        </button>
      </div>
      {builder && (
        <ReportBuilder
          course={course}
          close={() => configure(false)}
          done={(next) => {
            setReport(next);
            setSources(undefined);
            fail(false);
            select("priority");
            setView("overview");
            configure(false);
            overview.current?.scrollTo(0, 0);
          }}
        />
      )}
      {view === "notes" && (
        <div className="report-switch">
          <strong>
            {t("Topic notes from Knowledge", "知识地图的主题笔记")}
          </strong>
          <button className="button" onClick={() => setView(report ? "evidence" : "overview")}>
            <ArrowLeft className="icon-inline" />
            {report
              ? t("Course sources", "课程依据")
              : t("Overview", "教学总览")}
          </button>
        </div>
      )}
      {view === "notes" && children}
      {view === "evidence" && report && (
        <div className="report-evidence">
          <div className="report-switch">
            <Select
              ref={groupPicker}
              aria-label={t("Evidence for", "依据所属的判断")}
              value={proof}
              onChange={(e) => select(e.target.value)}
            >
              {Object.entries(groups).map(([id, g]) => (
                <option key={id} value={id}>
                  {g.label}
                </option>
              ))}
            </Select>
            <button className="button" onClick={() => setView("notes")}>
              {t("Topic notes", "知识点笔记")}
            </button>
          </div>
          <div className="report-sheet" key={proof} tabIndex={0}>
            {primary &&
              current.scope &&
              current.scope !== primary.title &&
              current.scope !== primary.quote && (
                <p>
                  {t("Task wording", "任务范围原文")} · <q>{current.scope}</q>
                </p>
              )}
            {proof === "unresolved" && (
              <p>
                {t(
                  "The task or topic is unclear. These excerpts stayed local and were excluded from the conclusions.",
                  "这些片段缺少明确的任务或所指对象，原文仅留在本地，未用于推断学习要求。",
                )}
              </p>
            )}
            {current.use && (
              <section className="report-source-use">
                <strong>
                  {t("How this source was used", "这份资料的作用")}
                </strong>
                <p>
                  <StudyText {...current.use.reason} />
                </p>
              </section>
            )}
            {sourceError ? (
              <Feedback as="p" tone="error">
                {t("Could not load sources.", "读取依据失败。")}{" "}
                <button className="button" onClick={() => again(retry + 1)}>
                  {t("Retry", "重试")}
                </button>
              </Feedback>
            ) : !sources ? (
              <Feedback as="p">{t("Opening sources…", "正在打开依据…")}</Feedback>
            ) : current.refs.length ? (
              <ExcerptList
                course={course}
                sources={current.refs.map((i) => sources[i])}
              />
            ) : (
              <p>{t("No direct evidence", "没有直接依据")}</p>
            )}
          </div>
        </div>
      )}
      <div hidden={view !== "overview"}>
        {error ? (
          <Feedback as="p" tone="error">
            {t("Could not load the course analysis.", "未能读取教学分析。")}{" "}
            <button className="button" onClick={() => reload(revision + 1)}>
              {t("Retry", "重试")}
            </button>
          </Feedback>
        ) : report === undefined ? (
          <Feedback as="p" tone="loading">{t("Opening overview…", "正在读取总览…")}</Feedback>
        ) : !profile || !report ? (
          <EmptyState as="div" variant="inline" className="insight-empty">
            <h3>
              {t("What does this course expect?", "这门课要学到哪一步？")}
            </h3>
            <p>
              {t(
                "Choose class excerpts, readings and task instructions together to identify course priorities, depth, reasoning, assessment and grading. Topic notes remain available under Evidence.",
                "一起选择课堂记录、文章和任务要求，综合判断教学重点、掌握深度、推理方式、考察方式和评分依据。已有知识点笔记仍可在「分析依据」中查看。",
              )}
            </p>
          </EmptyState>
        ) : (
          <>
            <nav
              className="report-jump"
              aria-label={t("Five dimensions", "五个维度")}
            >
              {order.map((id, i) => (
                <button
                  className="button"
                  key={id}
                  aria-label={labels[id]}
                  onClick={() => {
                    const h = overview.current?.querySelector<HTMLElement>(
                      "[data-section=" + id + "]",
                    );
                    h?.focus({ preventScroll: true });
                    h?.scrollIntoView({
                      block: "start",
                      behavior: window.matchMedia(
                        "(prefers-reduced-motion: reduce)",
                      ).matches
                        ? "instant"
                        : "smooth",
                    });
                  }}
                >
                  <span>0{i + 1}</span>
                  <span className="jump-name">{labels[id]}</span>
                  <span className="jump-short">{compact[i]}</span>
                </button>
              ))}
            </nav>
            <div className="report-sheet" ref={overview} tabIndex={0}>
              <small className="report-coverage">
                {t("AI interpretation", "AI 解读")} ·{" "}
                {report.created_at.slice(0, 10)} ·{" "}
                {Object.entries(report.coverage)
                  .map(
                    ([role, n]) =>
                      roles[role as keyof typeof roles] + " × " + n,
                  )
                  .join(" · ")}
                {!!report.reused &&
                  t(
                    ` · Map evidence from ${report.reused} ${report.reused === 1 ? "class" : "classes"}`,
                    ` · 复用课堂证据 × ${report.reused}`,
                  )}
              </small>
              {groups.unresolved && cite("unresolved", groups.unresolved.label)}
              {report.stale && (
                <Feedback as="p" tone="error">
                  {t(
                    "Some materials have changed. Check the evidence before relying on this analysis.",
                    "部分资料已有变化，请重新核对依据。",
                  )}
                </Feedback>
              )}
              {order.map((id, i) => (
                <section
                  key={id}
                  className="report-section"
                  data-section={id}
                  tabIndex={-1}
                >
                  <div className="report-title">
                    <h3>
                      <span className="report-heading">
                        <span>0{i + 1}</span> {labels[id]}
                      </span>
                    </h3>
                    {cite(id)}
                  </div>
                  <p>
                    <StudyText {...profile[id].summary} />
                  </p>
                  {report.review?.[id] && (
                    <div className="report-review">
                      <b>{t("Review note", "复核补注")} · </b>
                      <StudyText {...report.review[id]} />
                    </div>
                  )}
                  {id === "depth" &&
                    standards.map(({ skill, actions }, j) => (
                      <section key={j} className="report-standard">
                        <h4>
                          <StudyText {...skill} inlineClassName="report-heading" />
                        </h4>
                        {actions.map((action) => (
                          <ExpectedAction key={action.key} action={action}>
                            {cite(action.key)}
                          </ExpectedAction>
                        ))}
                      </section>
                    ))}
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}

function ExpectedAction({
  action,
  children,
}: {
  action: LearningAction;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const [label, performance] = {
    stated: [
      t("Task requirement", "任务明文要求"),
      t("What to do", "要做到什么"),
    ],
    classroom: [
      t("Classroom evidence", "课堂依据"),
      t("What the class covered", "课堂讲解或提问"),
    ],
    historical: [
      t("Past task", "历史任务"),
      t("What the task asked", "当时要求"),
    ],
    practice: [
      t("Practice suggestion", "练习建议"),
      t("What to practise", "练习内容"),
    ],
    inferred: [
      t("Study inference", "综合推断"),
      t("Try this independently", "自己能做到什么"),
    ],
    uncertain: [
      t("Unresolved", "证据不足"),
      t("What needs checking", "还需核对"),
    ],
  }[action.basis];
  return (
    <div className="report-action">
      <div className="report-title">
        <span>
          <b>{label}</b>
          {action.context && (
            <>
              {" "}
              · <StudyText {...action.context} />
            </>
          )}
        </span>
        {children}
      </div>
      <div className="report-threshold">
        <div>
          <b>{performance}</b>
          <p>
            <StudyText {...action.demonstrate} />
          </p>
        </div>
        <div>
          <b>{t("Where to stop", "学到哪里可以先停")}</b>
          <p>
            <StudyText {...action.boundary} />
          </p>
        </div>
      </div>
    </div>
  );
}
