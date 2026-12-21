import { SlideSlot } from "../../shared/ui/design/SlideRegion";
import { FullName } from "../../shared/ui/FullName";
import { EmptyState, Feedback } from "../../shared/ui/design/Information";
import { TextArea } from "../../shared/ui/design/Fields";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { rememberInterest } from "../../shared/studyInterest";
import {
  ArrowUp,
  ArrowDown,
  History,
  Plus,
  Search,
  X,
  Mic,
  BookOpen,
  Pencil,
  Compass,
} from "lucide-react";
import { PageHeading } from "../../shared/ui/PageHeading";
import { useLanguage } from "../../shared/ui/Language";
import type { Course } from "../../shared/api";
import {
  office,
  type Overview,
  type Passage,
  type Part,
} from "../../shared/api/officeHours";
import {
  anchor,
  blank,
  historyFor,
  persist,
  problem,
  restore,
  type Focus,
  type Thread,
  type Turn,
} from "./conversation";
import { Explanation, SelectionMenu } from "./Explanation";
import { OfficeSheet, type Sheet } from "./OfficeSheets";
import "./office-hours.css";

export default function OfficeHours({ course }: { course: Course | null }) {
  const { t } = useLanguage();
  return course ? (
    <Tutor key={course.id} course={course} />
  ) : (
    <>
      <PageHeading title="Office Hours" />
      <EmptyState className="panel learning-empty">
        <h2>{t("Choose a course first", "请先选择课程")}</h2>
        <Link to="/courses">{t("Open Courses", "打开课程")}</Link>
      </EmptyState>
    </>
  );
}

function Tutor({ course }: { course: Course }) {
  const { language, t } = useLanguage(),
    id = course.id;
  const [threads, setThreads] = useState<Thread[]>(() => restore(id));
  const active = threads[0],
    rows = active.rows,
    home = rows.length === 0;
  const [status, setStatus] = useState<Overview | null>(null),
    [failed, setFailed] = useState(false),
    [revision, retry] = useState(0);
  const incoming = useLocation().state?.practice;
  const draftText = incoming?.course === id ? incoming.question : "";
  const [text, setText] = useState<string>(draftText),
    [focus, setFocus] = useState<Focus>(),
    [pin, setPin] = useState<Passage>(),
    [fresh, setFresh] = useState(!!draftText);
  const [sheet, setSheet] = useState<Sheet | null>(null),
    [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false),
    [atEnd, setEnd] = useState(true);
  const input = useRef<HTMLTextAreaElement>(null),
    log = useRef<HTMLDivElement>(null);
  const job = useRef<{ controller: AbortController; ticket: string } | null>(
      null,
    ),
    follow = useRef(true);
  const drafts = useRef(
    new Map<
      string,
      { text: string; focus?: Focus; pin?: Passage; fresh: boolean }
    >(),
  );
  const attachment = focus ? { title: focus.text, name: focus.text } : pin;
  const reason = !status
    ? ""
    : !status.enabled
      ? "disabled"
      : !status.cli
        ? "cli"
        : !status.search
          ? "search"
          : "";
  const ready = !!status?.available && !reason;
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    office
      .status(id, controller.signal)
      .then((v) => {
        if (!controller.signal.aborted) setStatus(v);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      job.current?.controller.abort();
      job.current = null;
    };
  }, [id, revision]);
  useEffect(() => {
    if (!busy && !persist(id, threads))
      setNotice(
        t(
          "Cannot save in this tab. Keep this page open.",
          "未能在标签页保存对话，请保留当前页面。",
        ),
      );
  }, [busy, id, threads]);
  useLayoutEffect(() => {
    const el = log.current;
    if (!el || !follow.current || sheet) return;
    if (!busy || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    let frame = 0;
    const followTail = () => {
      if (!follow.current) return;
      const gap = el.scrollHeight - el.clientHeight - el.scrollTop;
      if (gap <= 1) el.scrollTop = el.scrollHeight;
      else {
        el.scrollTop += Math.max(1, gap * 0.3);
        frame = requestAnimationFrame(followTail);
      }
    };
    followTail();
    return () => cancelAnimationFrame(frame);
  }, [rows, sheet, busy]);
  function goEnd() {
    follow.current = true;
    setEnd(true);
    log.current?.scrollTo({
      top: log.current.scrollHeight,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  function focusInput() {
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }
  function fill(value: string) {
    if (!text.trim()) setText(value);
    else
      setNotice(
        t(
          "Your draft is preserved. Edit before sending.",
          "保留了现有草稿，可编辑后发送。",
        ),
      );
    focusInput();
  }
  function changeThread(next: Thread, clear = false) {
    if (job.current) return;
    if (clear) drafts.current.clear();
    else if (rows.length)
      drafts.current.set(active.id, { text, focus, pin, fresh });
    const draft = drafts.current.get(next.id);
    setThreads((all) =>
      clear
        ? [next]
        : [next, ...all.filter((s) => s.id !== next.id && s.rows.length)],
    );
    setText(draft?.text ?? "");
    setFresh(draft?.fresh ?? false);
    setPin(draft?.pin);
    setFocus(draft?.focus);
    setSheet(null);
    setNotice("");
    follow.current = true;
    setEnd(true);
    focusInput();
  }
  function useFocus(x: Focus, value: string) {
    setPin(undefined);
    setFresh(false);
    setFocus(x);
    fill(value);
  }
  function quote(p: Passage) {
    setFocus(undefined);
    setPin(p);
    setSheet(null);
    focusInput();
  }
  function edit(r: Turn) {
    if (text.trim()) {
      fill(r.question);
      return;
    }
    setText(r.question);
    setFocus(r.focus);
    setPin(r.pin);
    setFresh(r.fresh);
    focusInput();
  }
  function stop() {
    const curr = job.current;
    if (!curr) return;
    curr.controller.abort();
    void office.cancel(id, curr.ticket).catch(() => {});
  }
  async function send() {
    const question = text.trim();
    if (job.current || !question || !ready || sheet) return;
    const ticket = crypto.randomUUID().replaceAll("-", ""),
      controller = new AbortController();
    job.current = { ticket, controller };
    const history = fresh ? [] : historyFor(id, rows, focus);
    const prev = rows.findLast((r) => r.answer);
    const key = history.length ? prev?.key || null : null;
    const turn: Turn = {
      id: ticket,
      question,
      parts: [],
      topics: [],
      sources: [],
      fresh: !history.length,
      focus,
      pin,
      stage: t("Searching this course…", "正在查找本课资料…"),
    };
    function update(patch: Partial<Turn>) {
      setThreads((all) =>
        all.map((thread) =>
          thread.id !== active.id
            ? thread
            : {
                ...thread,
                rows: thread.rows.map((r) =>
                  r.id === ticket ? { ...r, ...patch } : r,
                ),
              },
        ),
      );
    }
    follow.current = true;
    setEnd(true);
    setBusy(true);
    setNotice("");
    setThreads((all) => [
      { ...active, rows: [...rows, turn] },
      ...all.slice(1),
    ]);
    setText("");
    setFocus(undefined);
    setPin(undefined);
    setFresh(false);
    focusInput();
    let topics: string[] = [];
    let last = 0,
      target: Part[] = [],
      displayed: Part[] = [],
      frame = 0;
    // Drain short stream bursts in order, without delaying the first readable words.
    const flush = (now: number) => {
      frame = 0;
      if (controller.signal.aborted || job.current?.ticket !== ticket) return;
      if (now - last < 22 && displayed.length) {
        frame = requestAnimationFrame(flush);
        return;
      }
      last = now;
      let remaining = target.reduce(
        (n, p, i) => n + p.text.length - (displayed[i]?.text.length || 0),
        0,
      );
      let budget = Math.max(4, Math.ceil(remaining * 0.25));
      const next: Part[] = [];
      for (const [i, p] of target.entries()) {
        if (!budget) break;
        const old = displayed[i]?.text || "";
        const prefix = p.text.startsWith(old) ? old : "";
        const add = Array.from(p.text.slice(prefix.length))
          .slice(0, budget)
          .join("");
        next.push({ ...p, text: prefix + add });
        budget = Math.max(0, budget - add.length);
      }
      displayed = next;
      update({ parts: next, stage: "" });
      if (
        next.length !== target.length ||
        target.some((p, i) => p.text !== next[i]?.text)
      )
        frame = requestAnimationFrame(flush);
    };
    try {
      await office.ask(
        id,
        {
          ticket,
          question,
          history,
          key,
          language: language === "bilingual" ? "bi" : language,
          focus: focus?.text || "",
          focus_refs: focus?.refs || [],
          pinned: pin?.id || null,
        },
        controller.signal,
        (ev) => {
          if (controller.signal.aborted || job.current?.ticket !== ticket)
            return;
          if (ev.type === "sources") {
            topics = ev.topics;
            update({
              sources: ev.items,
              topics: ev.topics,
              fresh:
                !history.length ||
                ev.mode === "switch" ||
                ev.mode === "standalone",
              stage: t("Preparing the explanation…", "正在整理讲解…"),
            });
          }
          if (ev.type === "connected")
            update({ stage: t("Reading the evidence…", "正在核对依据…") });
          if (ev.type === "parts") {
            target = ev.paragraphs;
            if (
              document.hidden ||
              matchMedia("(prefers-reduced-motion: reduce)").matches
            )
              update({ parts: target, stage: "" });
            else if (!frame) frame = requestAnimationFrame(flush);
          }
          if (ev.type === "done") {
            cancelAnimationFrame(frame);
            update({
              parts: ev.answer.paragraphs,
              answer: ev.answer,
              profile: ev.profile,
              key: ev.nextKey,
              historyText: ev.historyText,
              stage: "",
            });
            try {
              rememberInterest(
                id,
                topics,
                ev.answer.paragraphs.flatMap((p) => p.sources),
              );
            } catch {
              setNotice(
                t("Couldn’t save Practice interests.", "无法保存练习关注点。"),
              );
            }
          }
        },
      );
    } catch (e) {
      if (job.current?.ticket === ticket)
        update({
          parts: [],
          error: controller.signal.aborted
            ? "cancel"
            : e instanceof Error
              ? e.message
              : "offline",
          stage: "",
        });
    } finally {
      cancelAnimationFrame(frame);
      if (job.current?.ticket === ticket) {
        job.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <section className={"office-hours" + (home ? " oh-home" : "")}>
      <PageHeading
        course={course}
        title="Office Hours"
        action={
          <div className="oh-actions">
            {draftText && (
              <Link to="/practice">{t("Back to Practice", "回到练习")}</Link>
            )}
            <Link to="/lens?view=evidence">
              {t("Course evidence", "课程证据")}
            </Link>
            <button
              className="button"
              disabled={busy}
              onClick={() => setSheet({ kind: "history" })}
            >
              <History className="icon-tool" />
              {t("History", "历史")}
            </button>
            <button
              className="button"
              disabled={busy || home}
              onClick={() => changeThread(blank())}
            >
              <Plus className="icon-tool" />
              {t("New chat", "新对话")}
            </button>
          </div>
        }
      />
      <div className="oh-center">
        {home ? (
          <div className="oh-intro">
            <span className="oh-desk scene-art" data-art="desk" aria-hidden />
            <h2>
              {t("What didn’t click in class?", "课堂上，哪里还没想明白？")}
            </h2>
            {language === "bilingual" && (
              <span lang="zh">课堂上，哪里还没想明白？</span>
            )}
          </div>
        ) : (
          <div
            className="oh-log"
            ref={log}
            tabIndex={0}
            aria-label={t("Conversation", "当前对话")}
            onWheel={(e) => {
              if (e.deltaY < 0) follow.current = false;
            }}
            onTouchStart={() => {
              follow.current = false;
            }}
            onPointerDown={() => {
              follow.current = false;
            }}
            onKeyDown={(e) => {
              if (["PageUp", "ArrowUp", "Home"].includes(e.key))
                follow.current = false;
            }}
            onScroll={(e) => {
              const el = e.currentTarget;
              const bottom =
                el.scrollHeight - el.scrollTop - el.clientHeight < 28;
              if (!busy || !follow.current || bottom) {
                setEnd(bottom);
                follow.current = bottom;
              }
            }}
          >
            {rows.map((r, n) => (
              <article key={r.id} className="oh-turn">
                <div className="oh-question">
                  {r.focus && <q>{r.focus.text}</q>}
                  {r.pin && (
                    <small>
                      {r.pin.name} · {anchor(r.pin, t)}
                    </small>
                  )}
                  {r.fresh && n > 0 && (
                    <small>{t("New topic", "新话题")}</small>
                  )}
                  <div>{r.question}</div>
                </div>
                <div className="oh-answer" aria-busy={!r.answer && !r.error}>
                  <div className="oh-byline">
                    <Pencil className="icon-tool" />
                    Office Hours · AI <Feedback as="span">{r.stage}</Feedback>
                  </div>
                  {r.parts.map((p, i) => (
                    <Explanation
                      key={i}
                      part={p}
                      row={r}
                      selectable={!busy}
                      onFocus={useFocus}
                      onSource={(s) => setSheet({ kind: "source", source: s })}
                    />
                  ))}
                  {r.error && (
                    <Feedback as="p" tone="error">
                      {problem(r.error, t)}{" "}
                      <button
                        className="text-action"
                        disabled={busy}
                        onClick={() => edit(r)}
                      >
                        {t("Edit question", "重新编辑")}
                      </button>
                    </Feedback>
                  )}
                  {r.answer && (
                    <footer>
                      <button
                        className="text-action"
                        onClick={() => setSheet({ kind: "detail", turn: r })}
                      >
                        {t("Sources & learning notes", "资料与学习记录")} ·{" "}
                        {r.sources.length}
                      </button>
                      <span>
                        {t("Select text to ask about it", "选中文字可追问")} ·
                        Alt + Enter
                      </span>
                    </footer>
                  )}
                </div>
                {n === rows.length - 1 && r.answer && (
                  <div className="oh-follow">
                    {[
                      ...r.answer.suggestions,
                      t("Check my retelling", "我试着讲一遍"),
                    ].map((q, i) => (
                      <button
                        className="button"
                        key={i}
                        title={q}
                        onClick={() =>
                          fill(
                            i === r.answer!.suggestions.length
                              ? t(
                                  "Here is how I would explain it. What should I correct?\n",
                                  "我试着讲给同学听，请帮我找出需要修改的地方。\n",
                                )
                              : q,
                          )
                        }
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
        <form
          className="oh-compose"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {!home && !atEnd && (
            <button
              className="button compact oh-down"
              type="button"
              onClick={goEnd}
            >
              <ArrowDown className="icon-inline" />
              {t("Latest", "最新")}
            </button>
          )}
          <div className="oh-box">
            <SlideSlot>
              {attachment ? (
                <div className="oh-attach">
                  <FullName
                    compact
                    name={attachment.title}
                    display={attachment.name}
                  />
                  <button
                    className="button compact icon-only quiet"
                    type="button"
                    aria-label={t("Remove", "移除")}
                    onClick={() => {
                      setFocus(undefined);
                      setPin(undefined);
                      focusInput();
                    }}
                  >
                    <X className="icon-tool" />
                  </button>
                </div>
              ) : null}
            </SlideSlot>
            <TextArea
              ref={input}
              rows={home ? 3 : 2}
              maxLength={1600}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setNotice("");
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.keyCode !== 229
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
              aria-label={t("Ask a question", "提问")}
              aria-describedby="oh-consent"
              placeholder={
                home
                  ? t(
                      "Describe the part you remember, even if it’s just an example…",
                      "用自己的话提问，记得一个例子也行…",
                    )
                  : t(
                      "Follow up or change one detail…",
                      "接着问，或者改变一个条件…",
                    )
              }
            />
            <div className="oh-controls">
              <button
                className="text-action oh-browse"
                type="button"
                disabled={busy}
                onClick={() => setSheet({ kind: "find" })}
              >
                <Search className="icon-tool" />
                {t("Find a source", "查课程资料")}
              </button>
              {!home && !focus && (
                <label>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={fresh}
                    onChange={(e) => setFresh(e.target.checked)}
                  />
                  {t("New topic", "换话题")}
                </label>
              )}
              {busy ? (
                <button className="button" type="button" onClick={stop}>
                  {t("Stop", "停止")}
                </button>
              ) : (
                <button
                  type="submit"
                  className="button primary"
                  disabled={!ready || !text.trim()}
                >
                  {t("Send", "发送")}
                  <ArrowUp className="icon-tool" />
                </button>
              )}
            </div>
          </div>
          {notice && <Feedback>{notice}</Feedback>}
          <div id="oh-consent">
            {failed ? (
              <Feedback as="span" tone="error">
                {t("Cannot load course.", "课程加载失败。")}{" "}
                <button
                  className="button"
                  type="button"
                  onClick={() => retry(revision + 1)}
                >
                  {t("Retry", "重试")}
                </button>
              </Feedback>
            ) : !status ? (
              t("Preparing sources…", "正在准备资料…")
            ) : !status.available ? (
              <span>
                {t("No usable text yet.", "本课暂时没有可用原文。")}{" "}
                <Link to="/materials">
                  {t("Open Materials", "前往课程资料")}
                </Link>
              </span>
            ) : reason ? (
              problem(reason, t)
            ) : (
              t(
                "Send authorizes one OpenAI call via Codex CLI using ChatGPT quota. Includes your question, selection, topic context, up to 10 excerpts and 4 concepts.",
                "发送即授权本次 OpenAI 调用，经 Codex CLI 使用 ChatGPT 额度。含问题、选文、话题上下文、最多 10 段资料与 4 个概念。",
              )
            )}
          </div>
        </form>
        {home && status && status.topics.length > 0 && (
          <section className="oh-start">
            <h3>{t("Start with a course concept", "从本课概念开始")}</h3>
            <div>
              {status.topics.map(([en, zh], i) => {
                const concept = t(en, zh),
                  Icon = [BookOpen, Mic, Compass][i];
                const q = [
                  t(
                    "How does the course explain " + concept + "?",
                    "这门课怎么讲「" + concept + "」？",
                  ),
                  t(
                    "Can you walk me through " + concept + " with an example?",
                    "用一个例子带我理解「" + concept + "」。",
                  ),
                  t(
                    "What is easy to miss about " + concept + "?",
                    "「" + concept + "」最容易误解的地方是什么？",
                  ),
                ][i];
                return (
                  <button key={en} title={q} onClick={() => fill(q)}>
                    <Icon className="icon-title" />
                    <b>{concept}</b>
                    <span>
                      {
                        [
                          t("Explain the idea", "讲清核心思路"),
                          t("Use an example", "结合例子理解"),
                          t("Check a misconception", "看看容易错在哪"),
                        ][i]
                      }
                    </span>
                    {language === "bilingual" && en !== zh && (
                      <small>{zh}</small>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
      <SelectionMenu active={!busy && !sheet} onFocus={useFocus} />
      {sheet && (
        <OfficeSheet
          sheet={sheet}
          close={() => setSheet(null)}
          course={id}
          busy={busy}
          pin={quote}
          threads={threads}
          select={(key) => changeThread(threads.find((th) => th.id === key)!)}
          correct={(turn) => {
            setSheet(null);
            if (text.trim()) {
              fill("");
              return;
            }
            setFocus(undefined);
            setPin(undefined);
            setFresh(false);
            fill(
              t(
                "About “" +
                  turn.answer!.learning.focus +
                  "”, the step I actually need help with is ",
                "关于「" + turn.answer!.learning.focus + "」，我真正卡住的是",
              ),
            );
          }}
          clear={() => changeThread(blank(), true)}
        />
      )}
    </section>
  );
}
