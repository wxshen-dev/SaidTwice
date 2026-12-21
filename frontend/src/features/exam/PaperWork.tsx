import { dismiss } from "../../shared/ui/dismiss";
import { usePageTurn } from "../../shared/ui/usePageTurn";
import { ProgressMeter } from "../../shared/ui/design/Reading";
import { Feedback } from "../../shared/ui/design/Information";
import { Input, Select, TextArea } from "../../shared/ui/design/Fields";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Flag,
  Pause,
  Timer,
  ArrowUpRight,
  Network,
} from "lucide-react";
import type {
  Draft,
  Paper,
  Papers,
  Pair,
  Question,
} from "../../shared/api/papers";
import { FullName } from "../../shared/ui/FullName";
import {
  LanguageModes,
  StudyText,
  useLanguage,
} from "../../shared/ui/Language";
import { Dialog } from "./PaperDialog";

import {
  clock,
  keyOf,
  marks,
  written,
  questionName,
  earned,
  max,
} from "./paper";

export const copy = (p: Pair) => <StudyText en={p.en} zh={p.zh} />;
function promptText(part: Question["parts"][number]) {
  const clean = (s: string) =>
    s.replace(
      new RegExp(
        "\\s*[\\[（(]" + part.max + "\\s*(?:pts?|points?|分)[\\]）)]$",
        "i",
      ),
      "",
    );
  return <StudyText en={clean(part.ask.en)} zh={clean(part.ask.zh)} />;
}

export function Citations({
  course,
  paper,
  ids,
}: {
  course: number;
  paper: Paper;
  ids: number[];
}) {
  const { t } = useLanguage();
  const [open, toggle] = useState(false);
  if (!ids.length) return null;
  return (
    <>
      <button className="text-action" onClick={() => toggle(true)}>
        {t("Source excerpts", "查看原文")} · {ids.length}
      </button>
      {open && (
        <Dialog
          kind="sheet"
          wide
          title={t("Evidence at generation", "出卷时的原文依据")}
          close={() => toggle(false)}
        >
          <div className="paper-evidence">
            {ids.map((id) => {
              const ref = paper.sources[id];
              return (
                <section key={id}>
                  <FullName name={ref.title} />
                  <small>
                    {ref.locator_kind} {ref.locator_index}
                  </small>
                  <p>{ref.quote}</p>
                  <a
                    className="text-action"
                    target="_blank"
                    rel="noreferrer"
                    href={
                      "/materials?course=" +
                      course +
                      "&material=" +
                      ref.material +
                      (ref.id ? "&passage=" + ref.id : "")
                    }
                  >
                    {t("Course materials", "课程资料")}
                    <ArrowUpRight className="icon-inline" />
                  </a>
                </section>
              );
            })}
          </div>
        </Dialog>
      )}
    </>
  );
}

export function GradeNotice({ ai }: { ai: boolean }) {
  const { t } = useLanguage();
  return (
    <p className="sub">
      {ai
        ? t(
            "One OpenAI call via Codex CLI uses ChatGPT quota. Sends your written responses, mock prompts, rubric and related course evidence, graph and professor analysis. Never submitted to Canvas.",
            "本次经 Codex CLI 调用 OpenAI 一次，使用 ChatGPT 额度。发送本卷简答作答、模拟题干、评分标准及相关课程证据、图谱与教授分析。不会提交到 Canvas。",
          )
        : t(
            "Only empty or automatically checkable responses. This check runs locally.",
            "本卷仅有空白或可自动核对的答案，直接在本机评分。",
          )}
    </p>
  );
}

type Props = {
  api: Papers;
  paper: Paper;
  course: number;
  title: string;
  initial: number;
  focusPart: string | null;
  back: () => void;
  change: (paper: Paper) => void;
  grade: (paper: Paper) => void;
};

function Clock({ deadline, reload }: { deadline: number; reload: () => void }) {
  const { t } = useLanguage();
  const [left, tick] = useState(() => deadline - Date.now());
  useEffect(() => {
    const update = () => tick(deadline - Date.now());
    const id = setInterval(update, 500);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", update);
    };
  }, [deadline]);
  const expired = left <= 0;
  useEffect(() => {
    if (expired) reload();
  }, [expired]);
  return (
    <span
      className={"time " + (left < 300000 ? "warn" : "")}
      role="timer"
      aria-label={t("Remaining", "剩余时间")}
    >
      <Timer className="icon-tool" />
      {clock(left)}
    </span>
  );
}

export function PaperWork({
  api,
  paper,
  course,
  title,
  initial,
  focusPart,
  back,
  change,
  grade,
}: Props) {
  const { t } = useLanguage();
  const review = paper.state === "graded";
  const [draft, setDraft] = useState<Draft>({
    answers: {},
    flags: [],
    position: 0,
    ...paper.draft,
    ...(review ? { position: initial } : {}),
  });
  const live = useRef(draft);
  const revision = useRef(paper);
  const [deadline, setDeadline] = useState(
    () => Date.now() + paper.remaining_ms,
  );
  const [confirm, ask] = useState(false);
  const [saving, saveStatus] = useState(false);
  const [busy, lock] = useState(false);
  const [issue, error] = useState("");
  const [expired, expire] = useState(false);
  const queue = useRef(Promise.resolve());
  const pending = useRef<number | undefined>(undefined);
  const list = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const i = draft.position,
    q = paper.questions[i],
    N = paper.questions.length;
  const flag = draft.flags.includes(i);
  const missing = paper.questions.map(
    (question, n) =>
      question.parts.filter((_, j) => !draft.answers[keyOf(n, j)]?.trim())
        .length,
  );
  const left = missing.filter(Boolean).length;
  const ai = written(paper, draft);
  const word = (text: Pair) => t(text.en, text.zh);

  function commit(
    action: "save" | "pause" | "submit" | "expire",
    leaving = false,
  ) {
    window.clearTimeout(pending.current);
    pending.current = undefined;
    const snapshot = live.current;
    if (action !== "save") lock(true);
    queue.current = queue.current
      .then(async () => {
        if (revision.current.state !== "running") return;
        const updated = await api.edit(
          revision.current,
          action === "expire" ? "save" : action,
          snapshot,
          leaving,
        );
        revision.current = updated;
        if (snapshot === live.current) saveStatus(false);
        error("");
        if (updated.state === "submitted") {
          if (action === "submit" && updated.remaining_ms > 0) grade(updated);
          else change(updated);
        } else if (updated.state === "paused") change(updated);
        else if (action === "expire") {
          // If the device clock jumped, continue with the time left on the server.
          setDeadline(Date.now() + updated.remaining_ms);
          expire(false);
          lock(false);
        }
      })
      .catch((e) => {
        error(e.message);
        lock(false);
        saveStatus(false);
      });
  }
  function modify(patch: Partial<Draft>) {
    if (busy || expired) return;
    live.current = { ...live.current, ...patch };
    setDraft(live.current);
    if (review) return;
    saveStatus(true);
    window.clearTimeout(pending.current);
    pending.current = window.setTimeout(() => commit("save"), 400);
  }
  useEffect(() => {
    if (review) return;
    const flush = () => {
      if (pending.current !== undefined) commit("save", true);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [review]);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    const nav = list.current!,
      item = nav.children[i] as HTMLElement;
    const box = item.getBoundingClientRect(),
      frame = nav.getBoundingClientRect();
    if (box.left < frame.left || box.right > frame.right)
      nav.scrollLeft += box.left - frame.left - (frame.width - box.width) / 2;
    if (box.top < frame.top || box.bottom > frame.bottom)
      nav.scrollTop += box.top - frame.top - (frame.height - box.height) / 2;
  }, [i]);
  useEffect(() => {
    if (!review || !focusPart) return;
    const target = document.getElementById("part-" + focusPart);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
  }, [review, focusPart]);
  const stop = () => {
    expire(true);
    ask(false);
    commit("expire");
  };
  const status = issue ? (
    <Feedback as="span" tone="error">
      {issue}{" "}
      <button
        className="text-action"
        onClick={() => commit(expired ? "expire" : "save")}
      >
        {t("Retry save", "重试保存")}
      </button>{" "}
      <button className="text-action" onClick={() => location.reload()}>
        {t("Reload saved version", "重载已保存版本")}
      </button>
    </Feedback>
  ) : (
    <Feedback
      as="span"
      className="sub saved"
      tone={saving ? "loading" : "success"}
    >
      {!saving && <Check className="icon-inline" />}
      {saving ? t("Saving…", "保存中…") : t("Saved locally", "已保存到本机")}
    </Feedback>
  );
  const go = (position: number) => modify({ position });
  const pageTurn = usePageTurn(i);
  const name = review ? t("Review", "逐题复盘") : t("Answer sheet", "答题卡");
  return (
    <div className="reading">
      <div className="running">
        <div className="frame">
          {review ? (
            <button className="text-action" onClick={back}>
              <ArrowLeft className="icon-tool" />
              {t("Marking report", "批改结果")}
            </button>
          ) : (
            <button
              className="text-action"
              disabled={busy || expired}
              onClick={() => commit("pause")}
            >
              <Pause className="icon-tool" />
              {t("Pause", "暂停考试")}
            </button>
          )}
          <div className="exam-title cut">
            {title} · {name}
          </div>
          {review ? (
            <span>
              {paper.score} / {paper.total}
            </span>
          ) : (
            <div className="row">
              <Clock deadline={deadline} reload={stop} />
              <button
                className="button primary"
                disabled={busy || expired}
                onClick={() => ask(true)}
              >
                {t("Submit", "交卷")}
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="reading-layout frame">
        <aside className="rail">
          <div className="rail-sheet">
            <header className="spread">
              <h2>{name}</h2>
              <span className="sub">
                {review
                  ? t("Score", "得分")
                  : t("Done ", "已答 ") + (N - left) + " / " + N}
              </span>
            </header>
            <nav ref={list} className="rail-list" aria-label={name}>
              {paper.questions.map((x, n) => {
                const done = !missing[n],
                  flagged = draft.flags.includes(n);
                const s = review
                  ? earned(paper, n) + " / " + max(x)
                  : done
                    ? t("Done", "已答完")
                    : t("Incomplete", "未答完");
                return (
                  <button
                    key={n}
                    aria-label={
                      n +
                      1 +
                      " " +
                      word(x.title) +
                      " · " +
                      s +
                      (flagged ? t(" · Flagged", " · 已标记") : "")
                    }
                    title={word(x.title)}
                    onClick={() => go(n)}
                    aria-current={n === i ? "step" : undefined}
                    className={"plain rail-item " + (done ? "done" : "")}
                  >
                    <span className="serial">{n + 1}</span>
                    <span className="rail-name cut">
                      {questionName(word(x.title), n)}
                    </span>
                    {flagged && <Flag className="flag-icon icon-inline" />}
                    {review ? (
                      <small className="mini-grade">{s}</small>
                    ) : done ? (
                      <Check className="ok tick icon-tool" />
                    ) : (
                      <span className="tick">
                        {missing[n] === x.parts.length ? "○" : "◐"}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            {!review && <div className="rail-foot">{status}</div>}
          </div>
          <LanguageModes />
          <p className="sub rail-hint">
            {review
              ? t("AI feedback is for practice only.", "AI 批改只用于复习。")
              : t(
                  "Pause to stop the timer. Closing the page does not pause the exam.",
                  "点击暂停可停止计时，直接关闭页面会继续计时。",
                )}
          </p>
        </aside>
        <div className="paper-body" key={i}>
          <article className={"sheet writing " + pageTurn}>
            <header className="spread">
              <div className="sub">
                {t("Question ", "第 ")}
                {i + 1}
                {t(" of ", " 题 / 共 ")}
                {N}
                {t("", " 题")} · {max(q)} {t("points", "分")}
              </div>
              {review ? (
                <strong>
                  {earned(paper, i)} / {max(q)}
                </strong>
              ) : (
                <button
                  className="text-action flag"
                  aria-pressed={flag}
                  onClick={() =>
                    modify({
                      flags: flag
                        ? draft.flags.filter((n) => n !== i)
                        : [...draft.flags, i],
                    })
                  }
                >
                  <Flag className="icon-tool" />
                  {flag
                    ? t("Flagged", "已标记")
                    : t("Flag for review", "标记待查")}
                </button>
              )}
            </header>
            <h1 ref={heading} data-top tabIndex={-1}>
              <FullName name={questionName(word(q.title), i)} />
            </h1>
            <p className="case">{copy(q.case)}</p>
            {q.choices.length > 0 && (
              <ol className="option-bank">
                {q.choices.map((c, n) => (
                  <li key={n}>{copy(c)}</li>
                ))}
              </ol>
            )}
            {q.parts.map((p, j) => {
              const id = keyOf(i, j),
                answer = draft.answers[id] ?? "",
                a = "part-" + id;
              const write = (value: string) =>
                modify({ answers: { ...draft.answers, [id]: value } });
              const mark = paper.report?.[id];
              const choice = (val: string) =>
                q.choices[Number(val) - 1]
                  ? copy(q.choices[Number(val) - 1])
                  : "—";
              const field = {
                "aria-labelledby": a,
                value: answer,
                disabled: busy || expired,
              };
              return (
                <section key={id} className="part">
                  <div className="ask" id={a} tabIndex={-1}>
                    <strong>{id}</strong>
                    <span>{promptText(p)}</span>
                    <strong
                      className={
                        mark ? (marks(paper, i, j) < p.max ? "warn" : "ok") : ""
                      }
                    >
                      {mark
                        ? marks(paper, i, j) + " / " + p.max
                        : "[" + p.max + "]"}
                    </strong>
                  </div>
                  {mark ? (
                    <>
                      <p className="answer">
                        <strong className="sub">
                          {paper.example
                            ? t("Test response", "实测作答")
                            : t("Your answer", "你的作答")}
                        </strong>
                        {p.kind === "choice"
                          ? choice(answer)
                          : answer || t("Blank", "未作答")}
                      </p>
                      <div className="correction">
                        <p className="review-text">{copy(mark.comment)}</p>
                        {p.kind !== "write" && (
                          <p>
                            <b>{t("Correct answer", "正确答案")}</b>　
                            {p.kind === "choice" ? choice(p.key!) : p.key}
                          </p>
                        )}
                        <p>
                          <b>{t("Scoring guide", "评分要点")}</b>　
                          {copy(p.guide!)}
                        </p>
                        <div className="criteria">
                          {p.criteria!.map((c, k) => (
                            <span
                              key={k}
                              className={
                                mark.scores[k] === c.points ? "ok" : "warn"
                              }
                            >
                              {word(c.label)} {mark.scores[k]} / {c.points}
                            </span>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : p.kind === "write" ? (
                    <TextArea
                      {...field}
                      maxLength={24000}
                      rows={4}
                      onChange={(e) => write(e.target.value)}
                      placeholder={t(
                        "Write your answer here…",
                        "在这里写下你的回答…",
                      )}
                    />
                  ) : p.kind === "number" ? (
                    <div className="number">
                      <Input
                        {...field}
                        maxLength={100}
                        onChange={(e) => write(e.target.value)}
                        placeholder={t("Number", "仅填数字")}
                      />
                    </div>
                  ) : (
                    <Select {...field} onChange={(e) => write(e.target.value)}>
                      <option value="">
                        {t("Select an option", "请选择")}
                      </option>
                      {q.choices.map((c, n) => (
                        <option key={n} value={n + 1}>
                          {n + 1}. {word(c)}
                        </option>
                      ))}
                    </Select>
                  )}
                </section>
              );
            })}
            {review && (
              <section className="extra">
                <h3>
                  {t("Further thought · No deduction", "延伸思考 · 不扣分")}
                </h3>
                <p>{copy(q.extension!)}</p>
                <div className="row">
                  <Citations course={course} paper={paper} ids={q.refs!} />
                  {!!q.concept_id && (
                    <a
                      className="text-action"
                      target="_blank"
                      rel="noreferrer"
                      href={
                        "/knowledge?course=" +
                        course +
                        "&concept=" +
                        q.concept_id
                      }
                    >
                      <Network className="icon-tool" />
                      {t("Knowledge Map", "知识地图")}
                      <ArrowUpRight className="icon-inline" />
                    </a>
                  )}
                </div>
              </section>
            )}
          </article>
          <footer className="spread">
            <button
              className="button"
              disabled={i === 0}
              onClick={() => go(i - 1)}
            >
              <ArrowLeft className="icon-tool" />
              {t("Previous", "上一题")}
            </button>
            <span className="sub desktop-only">
              {i + 1} / {N}
            </span>
            {i < N - 1 ? (
              <button className="button primary" onClick={() => go(i + 1)}>
                {t("Next question", "下一题")}
                <ArrowRight className="icon-tool" />
              </button>
            ) : (
              <span className="sub">
                {review
                  ? t("End of review", "复盘结束")
                  : t("Submit at the top", "请在顶部交卷")}
              </span>
            )}
          </footer>
          <div className="compact-controls">
            {!review && status}
            <LanguageModes />
          </div>
        </div>
      </div>
      {confirm && (
        <Dialog
          kind="confirm"
          title={t("Ready to submit?", "确认交卷？")}
          close={() => ask(false)}
        >
          <p>
            <ProgressMeter
              compact
              value={N - left}
              total={N}
              label={t("Completed", "已答完")}
            />{" "}
            {t("Completed ", "已答完 ")}
            {N - left} / {N}　·　{t("Flagged ", "已标记 ")}
            {draft.flags.length}
          </p>
          {left > 0 && (
            <p className="warn">
              {t(
                "Blanks earn zero. Remaining items",
                "空白项按零分计算，未填项共",
              )}{" "}
              {missing.reduce((a, b) => a + b, 0)}
            </p>
          )}
          <div className="jump-list">
            {missing.map((n, k) => (
              <button
                key={k}
                className="button"
                onClick={(e) =>
                  dismiss(e.currentTarget.closest("dialog"), () => {
                    ask(false);
                    go(k);
                  })
                }
              >
                {k + 1}
                {draft.flags.includes(k) ? (
                  <Flag className="icon-inline" />
                ) : n ? (
                  "○"
                ) : (
                  <Check className="icon-inline" />
                )}
              </button>
            ))}
          </div>
          <p>{t("Submission locks your answers.", "交卷后将锁定本次作答。")}</p>
          <GradeNotice ai={ai} />
          <div className="actions">
            <button
              className="button"
              onClick={(e) =>
                dismiss(e.currentTarget.closest("dialog"), () => {
                  ask(false);
                  if (left) go(missing.findIndex(Boolean));
                })
              }
            >
              {left
                ? t("Go to blanks", "返回未答题")
                : t("Keep working", "继续作答")}
            </button>
            <button
              className="button primary"
              onClick={(e) =>
                dismiss(e.currentTarget.closest("dialog"), () => {
                  ask(false);
                  commit("submit");
                })
              }
            >
              {ai
                ? t("Submit & authorize grading", "交卷并授权批改")
                : t("Confirm submission", "确认交卷")}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
