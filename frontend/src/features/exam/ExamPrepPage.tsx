import { dismiss } from "../../shared/ui/dismiss";
import { Badge, Feedback } from "../../shared/ui/design/Information";
import { PageHeader } from "../../shared/ui/PageHeading";
import { Select } from "../../shared/ui/design/Fields";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Clock3,
  FileText,
  ListChecks,
  Plus,
  StickyNote,
} from "lucide-react";
import { api, type Course, type Exam } from "../../shared/api";
import {
  papers,
  type Desk,
  type Form,
  type Gap,
  type Paper,
} from "../../shared/api/papers";
import { useLanguage, LanguageModes } from "../../shared/ui/Language";
import { FullName } from "../../shared/ui/FullName";
import { CourseNeeded } from "../learning/components";
import { ExamPlan } from "./ExamPlan";
import { Citations, copy, GradeNotice, PaperWork } from "./PaperWork";
import { clock, max, written, questionName } from "./paper";
import { courseLabels } from "../../shared/ui/courseLabels";
import { Dialog, GenerateDialog } from "./PaperDialog";
import { Records, Results } from "./Results";
import "./paper.css";

export function ExamPrepPage({ course }: { course: Course | null }) {
  const [params] = useSearchParams();
  if (params.has("plan") || params.has("concept"))
    return <ExamPlan course={course} />;
  if (!course) return <CourseNeeded />;
  return <Exams key={course.id} course={course} />;
}

function Exams({ course }: { course: Course }) {
  const { t } = useLanguage();
  const [params, route] = useSearchParams();
  const [items, show] = useState<Exam[]>();
  const [issue, error] = useState("");
  const [reload, retry] = useState(0);
  useEffect(() => {
    let active = true;
    async function fetch() {
      const all: Exam[] = [];
      for (;;) {
        const batch = await api.exams(course.id, all.length);
        if (!active) return;
        all.push(...batch.items);
        if (!batch.items.length || all.length >= batch.total) break;
      }
      show(all);
    }
    void fetch().catch((e) => active && error(e.message));
    return () => {
      active = false;
    };
  }, [course.id, reload]);
  if (issue)
    return (
      <Feedback as="p" tone="error">
        {issue}{" "}
        <button
          className="button"
          onClick={() => {
            error("");
            retry(reload + 1);
          }}
        >
          {t("Retry", "重试")}
        </button>
      </Feedback>
    );
  if (!items)
    return (
      <Feedback as="p" tone="loading">
        {t("Loading exams…", "正在读取考试…")}
      </Feedback>
    );
  const exam =
    items.find((e) => e.id === Number(params.get("assessment"))) ??
    items.find((e) => e.due_at && Date.parse(e.due_at) >= Date.now()) ??
    items.at(-1);
  if (!exam)
    return (
      <div className="examdesk">
        <PageHeader>
          <h1>{t("Exam Prep", "考试准备")}</h1>
        </PageHeader>
        <section className="sheet cover">
          <div className="cover-text">
            <h2>{t("No exam yet", "还没有考试")}</h2>
            <Link className="button" to="/exam?plan=1">
              {t("Add an assessment", "添加考试")}
            </Link>
          </div>
          <span className="alarm scene-art" data-art="clock" aria-hidden />
        </section>
      </div>
    );
  const id = Number(params.get("paper")) || 0;
  return (
    <Workspace
      key={exam.id}
      exam={exam}
      course={course}
      id={id}
      select={
        items.length > 1 ? (
          <Select
            aria-label={t("Assessment", "考核")}
            value={exam.id}
            onChange={(e) =>
              route({ course: String(course.id), assessment: e.target.value })
            }
          >
            {items.map((x, i) => (
              <option key={x.id} value={x.id}>
                {i + 1}.{" "}
                {x.title.length > 48
                  ? x.title.slice(0, 28) + "…" + x.title.slice(-14)
                  : x.title}
              </option>
            ))}
          </Select>
        ) : null
      }
    />
  );
}

type Modal =
  { kind: "grade" } | { kind: "generate"; gap?: Gap; defaults?: Form };
function Workspace({
  course,
  exam,
  id,
  select,
}: {
  course: Course;
  exam: Exam;
  id: number;
  select: React.ReactNode;
}) {
  const { t } = useLanguage();
  const client = useMemo(
    () => papers(course.id, exam.id),
    [course.id, exam.id],
  );
  const [params, route] = useSearchParams();
  const [desk, load] = useState<Desk>();
  const [current, change] = useState<Paper>();
  const [modal, show] = useState<Modal>();
  const [detail, review] = useState<number>();
  const [busy, wait] = useState("");
  const [issue, error] = useState("");
  const [reload, retry] = useState(0);
  const [gaps, viewGaps] = useState(false);
  useEffect(() => {
    if (gaps && !id)
      document
        .querySelector(".examdesk .records")
        ?.scrollIntoView({ block: "start" });
  }, [gaps, id, desk, current]);
  const last = useRef<{ top: number; index: number } | undefined>(undefined);
  const revision = useRef(0);
  useEffect(() => {
    const token = ++revision.current;
    error("");
    review(undefined);
    wait("");
    change(undefined);
    async function read() {
      const data = await client.desk();
      if (token !== revision.current) return;
      load(data);
      const best = data.history.items.find((s) =>
        ["running", "paused", "ready", "submitted"].includes(s.state),
      );
      const key = id || best?.id;
      if (key) {
        const item = await client.get(key);
        if (token !== revision.current) return;
        change(item);
        const position = Number(params.get("part")?.split(".")[0]) - 1;
        if (item.state === "graded" && item.questions[position])
          review(position);
      }
    }
    void read().catch((e) => {
      if (token === revision.current) error(e.message);
    });
    return () => {
      revision.current++;
    };
  }, [client, id, reload]);
  useEffect(() => {
    if (detail === undefined && last.current) {
      const { top, index } = last.current;
      last.current = undefined;
      window.scrollTo(0, top);
      document
        .querySelector<HTMLElement>('[data-row="' + index + '"]')
        ?.focus({ preventScroll: true });
    }
  }, [detail]);
  function open(paper = 0, part?: string) {
    window.scrollTo(0, 0);
    route(
      {
        course: String(course.id),
        assessment: String(exam.id),
        ...(paper ? { paper: String(paper) } : {}),
        ...(part ? { part } : {}),
      },
      { replace: true },
    );
    if (paper === id) retry((v) => v + 1);
  }
  function cover(showMistakes = false) {
    viewGaps(showMistakes);
    open();
  }
  function present(p: Paper) {
    const token = revision.current;
    change(p);
    window.scrollTo(0, 0);
    void client
      .desk()
      .then((d) => {
        if (token === revision.current) load(d);
      })
      .catch((e) => {
        if (token === revision.current) error(e.message);
      });
  }
  async function run(label: string, work: () => Promise<Paper>) {
    const token = revision.current;
    show(undefined);
    wait(label);
    error("");
    try {
      const result = await work();
      if (token !== revision.current) return;
      if (result.id !== id) open(result.id);
      else present(result);
    } catch (e) {
      if (token === revision.current) error((e as Error).message);
    } finally {
      if (token === revision.current) wait("");
    }
  }
  function grade(p: Paper) {
    change(p);
    void run(t("Checking your paper…", "正在逐题批改…"), () =>
      client.grade(p.id, written(p, p.draft)),
    );
  }
  const pending = busy && (
    <Feedback as="p" tone="loading" className="paper-working">
      {busy}
    </Feedback>
  );
  const plan = "/exam?plan=1&assessment=" + exam.id;
  const code = courseLabels([course]).get(course.id)!;
  const title = code + " · " + exam.title;
  const p = current;
  function generate(gap?: Gap) {
    if (!desk) return;
    if (gap && gap.run_id !== p?.id) {
      const token = revision.current;
      wait(t("Reading sources…", "读取资料…"));
      void client
        .get(gap.run_id)
        .then((source) => {
          if (token === revision.current)
            show({ kind: "generate", gap, defaults: form(source) });
        })
        .catch((e) => {
          if (token === revision.current) error(e.message);
        })
        .finally(() => {
          if (token === revision.current) wait("");
        });
      return;
    }
    show({
      kind: "generate",
      gap,
      defaults: p && !p.gap_id ? form(p) : undefined,
    });
  }
  function form(source: Paper): Form {
    return {
      minutes: source.minutes,
      count: source.count,
      points: source.total,
      materials: source.roles,
      use_profile: source.profile,
      gap_id: null,
    };
  }
  const report = p?.state === "graded";
  const running = p?.state === "running";
  const panel = p && (running || (report && detail !== undefined));
  if (panel)
    return (
      <div className="examdesk">
        <PaperWork
          key={p.id}
          api={client}
          paper={p}
          course={course.id}
          title={title}
          initial={detail ?? 0}
          focusPart={params.get("part")}
          back={() => {
            review(undefined);
            if (params.has("part"))
              route(
                {
                  course: String(course.id),
                  assessment: String(exam.id),
                  paper: String(id),
                },
                { replace: true },
              );
          }}
          change={present}
          grade={grade}
        />
      </div>
    );
  return (
    <div className="examdesk">
      <PageHeader>
        <div>
          {report ? (
            <button className="text-action" onClick={() => cover()}>
              <ArrowLeft className="icon-tool" />
              {t("Exam Prep", "考试准备")}
            </button>
          ) : (
            <div className="course-identity">
              <FullName
                name={[code, course.term].filter(Boolean).join(" · ")}
              />
            </div>
          )}
          <h1>
            {report
              ? t("Marking report", "批改结果")
              : t("Exam Prep", "考试准备")}
          </h1>
        </div>
        <div className="row paper-options">
          {!report && select}
          <LanguageModes compact />
        </div>
      </PageHeader>
      {issue && (
        <Feedback as="p" tone="error">
          {issue}{" "}
          <button className="text-action" onClick={() => retry((v) => v + 1)}>
            {t("Reload saved papers", "重新读取记录")}
          </button>
          {!!id && (
            <button className="text-action" onClick={() => cover()}>
              {t("Back", "返回")}
            </button>
          )}
        </Feedback>
      )}
      {pending}
      {!desk && !issue && (
        <Feedback as="p" tone="loading">
          {t("Loading…", "正在读取…")}
        </Feedback>
      )}
      {desk && (
        <>
          {report ? (
            <>
              <Results
                paper={p}
                title={title}
                open={(n) => {
                  last.current = { top: scrollY, index: n };
                  review(n);
                }}
                generate={() => generate()}
              />
              {desk.mistakes.items.length > 0 && (
                <button
                  className="text-action mistakes-entry"
                  onClick={() => cover(true)}
                >
                  {t("Review mistakes", "查看错题集")}
                  <ArrowRight className="icon-tool" />
                </button>
              )}
            </>
          ) : (
            <>
              <section className="sheet cover">
                <div className="cover-text">
                  <div className="overline">
                    <Badge className="marker" tone="attention">
                      {p?.gap_id
                        ? t("Retest", "变式复测")
                        : t("Practice paper", "模拟卷")}
                      {p ? " #" + p.id : ""}
                    </Badge>
                    <FullName name={course.name} />
                  </div>
                  <h2>
                    <FullName name={exam.title} />
                  </h2>
                  <div className="facts">
                    {p && (
                      <>
                        <span>
                          <Clock3 />
                          {p.minutes} {t("min", "分钟")}
                        </span>
                        <span>
                          <FileText />
                          {p.count} {t("questions", "道大题")}
                        </span>
                      </>
                    )}
                    {!!(p?.total || desk.points) && (
                      <span>
                        <Award />
                        {p?.total || desk.points} {t("points", "分")}
                      </span>
                    )}
                    {p && (
                      <span>
                        <StickyNote />
                        {t(p.aids.en, p.aids.zh)}
                      </span>
                    )}
                  </div>
                  {p?.state === "paused" && (
                    <div className="row">
                      <strong>
                        {t("Paused · Time left", "已暂停 · 剩余时间")}
                      </strong>
                      {clock(p.remaining_ms)}
                    </div>
                  )}
                  {p?.state === "submitted" && (
                    <p>
                      {t(
                        "Submitted. Your answers are locked and saved.",
                        "已交卷，作答已锁定并保存。",
                      )}
                    </p>
                  )}
                  <div className="actions">
                    {p && (
                      <button
                        disabled={!!busy}
                        className="button large primary"
                        onClick={() => {
                          if (p.state === "submitted") show({ kind: "grade" });
                          else
                            void run(t("Opening paper…", "正在打开…"), () =>
                              client.edit(
                                p,
                                p.state === "paused" ? "resume" : "start",
                              ),
                            );
                        }}
                      >
                        {p.state === "paused"
                          ? t("Resume exam", "继续作答")
                          : p.state === "submitted"
                            ? t("Grade paper", "批改答卷")
                            : p.gap_id
                              ? t("Start retest", "开始复测")
                              : t("Start mock exam", "开始模拟考试")}
                        <ArrowRight className="icon-tool" />
                      </button>
                    )}
                    <button
                      disabled={!!busy || desk.policy === "prohibited"}
                      className={"button large " + (!p ? "primary" : "")}
                      onClick={() => generate()}
                    >
                      <Plus className="icon-tool" />
                      {p
                        ? t("New mock", "再生成一套")
                        : t("Generate mock exam", "生成模拟卷")}
                    </button>
                  </div>
                  <p className="sub">
                    {desk.policy === "prohibited"
                      ? t(
                          "AI is prohibited for this assessment.",
                          "此考核禁止使用 AI。",
                        )
                      : p?.example
                        ? t(
                            "Generated test paper. Starting it creates your own practice record.",
                            "实测生成的模拟卷。开始后将作为你的个人练习。",
                          )
                        : t(
                            "Each paper is saved separately. You can pause and resume.",
                            "每套卷单独保存，支持暂停和继续作答。",
                          )}
                  </p>
                </div>
                <span
                  className="alarm scene-art"
                  data-art="clock"
                  aria-hidden
                />
              </section>
              <div className="cover-lower">
                <section className="outline">
                  <h2>
                    <ListChecks className="icon-prominent" />
                    {p
                      ? t("On this paper", "本卷练习内容")
                      : t("Exam sources", "出卷依据")}
                  </h2>
                  {p ? (
                    <ol>
                      {p.questions.map((q, n) => (
                        <li key={n}>
                          <span className="serial">
                            {String(n + 1).padStart(2, "0")}
                          </span>
                          <FullName
                            name={questionName(t(q.title.en, q.title.zh), n)}
                          />
                          <span className="sub">
                            {max(q)} {t("pts", "分")}
                          </span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <>
                      <p>
                        {desk.sources.length
                          ? t(
                              "Review the selected materials and adjust the format before generating.",
                              "生成前可以核对选中的资料、时限和分值。",
                            )
                          : t(
                              "Select the exam instructions, readings and classroom evidence to begin.",
                              "生成时请先选择考试说明、阅读和课堂证据。",
                            )}
                      </p>
                      <p>
                        {t("Selected sources", "已选资料")} ·{" "}
                        {desk.sources.length}
                      </p>
                      {desk.profile !== "missing" && (
                        <p>
                          Professor Model ·{" "}
                          {desk.profile === "current"
                            ? t("Available", "可复用")
                            : t(
                                "Prior analysis, verify current instructions",
                                "资料有更新，以最新要求为准",
                              )}
                        </p>
                      )}
                    </>
                  )}
                </section>
                <section className="note">
                  <h2>{t("Before you begin", "考试须知")}</h2>
                  {p ? (
                    <>
                      <p className="rule-note">{copy(p.format_note)}</p>
                      <Citations
                        course={course.id}
                        paper={p}
                        ids={p.rule_refs}
                      />
                    </>
                  ) : (
                    <p>
                      {t(
                        "Use AI only for independent practice when course rules permit. Never use it during a real exam.",
                        "仅在课程允许时用 AI 做独立复习，请勿在真实考试中使用。",
                      )}
                    </p>
                  )}
                  <div className="aside-copy">
                    {p && (
                      <p>
                        {p.profile ? "Professor Model · " : ""}
                        {p.graph_size} {t("concepts", "个知识点")} ·{" "}
                        {p.edge_count} {t("links", "条关系")}
                      </p>
                    )}
                    <Link className="text-action" to={plan}>
                      {t(
                        "Scope, plan & assessment settings",
                        "范围、计划与考试设置",
                      )}
                    </Link>
                  </div>
                </section>
              </div>
              <Records
                key={String(gaps)}
                desk={desk}
                api={client}
                open={open}
                retest={generate}
                onlyGaps={gaps}
              />
            </>
          )}
          {modal?.kind === "generate" && (
            <GenerateDialog
              course={course.id}
              desk={desk}
              gap={modal.gap}
              defaults={modal.defaults}
              close={() => show(undefined)}
              send={(args) =>
                void run(t("Creating a new paper…", "正在生成新卷…"), () =>
                  client.generate(args),
                )
              }
            />
          )}
          {modal?.kind === "grade" && p && (
            <Dialog
              kind="confirm"
              title={t("Grade this submission?", "批改这份答卷？")}
              close={() => show(undefined)}
            >
              <GradeNotice ai={written(p, p.draft)} />
              <button
                className="button primary"
                onClick={(e) =>
                  dismiss(e.currentTarget.closest("dialog"), () => grade(p))
                }
              >
                {written(p, p.draft)
                  ? t("Authorize grading", "授权批改")
                  : t("Check locally", "本机核对")}
              </button>
            </Dialog>
          )}
        </>
      )}
    </div>
  );
}
