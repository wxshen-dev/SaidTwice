import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { X, ArrowLeft } from "lucide-react";
import { useLanguage } from "../../shared/ui/Language";
import { office, type Passage } from "../../shared/api/officeHours";
import { anchor, studyNotes, type Turn, type Thread } from "./conversation";

export type Sheet =
  | { kind: "source"; source: Passage }
  | { kind: "find" }
  | { kind: "detail"; turn: Turn }
  | { kind: "history" };
type Props = {
  sheet: Sheet;
  close: () => void;
  course: number;
  threads: Thread[];
  select: (id: string) => void;
  clear: () => void;
  correct: (turn: Turn) => void;
  pin: (p: Passage) => void;
  busy: boolean;
};

export function OfficeSheet({
  sheet,
  close,
  course,
  threads,
  select,
  clear,
  correct,
  pin,
  busy,
}: Props) {
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<Passage | null>(
    sheet.kind === "source" ? sheet.source : null,
  );
  const [reset, confirm] = useState(false);
  const back = useRef<{ el: HTMLElement; top: number } | null>(null);
  const title = source
    ? t("Source text", "原始资料")
    : sheet.kind === "history"
      ? t("Conversations in this tab", "本标签页的对话")
      : sheet.kind === "find"
        ? t("Find a passage", "查课程资料")
        : t("This turn", "本轮详情");
  useLayoutEffect(() => {
    const d = dialog.current!;
    const trigger = document.activeElement as HTMLElement;
    d.showModal();
    return () => {
      d.close();
      trigger?.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    if (source) {
      content.current!.scrollTop = 0;
      dialog.current
        ?.querySelector<HTMLButtonElement>("button")
        ?.focus({ preventScroll: true });
    } else if (back.current) {
      content.current!.scrollTop = back.current.top;
      back.current.el.focus({ preventScroll: true });
    }
  }, [source]);
  function leave() {
    if (source && sheet.kind !== "source") setSource(null);
    else close();
  }
  function open(s: Passage) {
    back.current = {
      el: document.activeElement as HTMLElement,
      top: content.current!.scrollTop,
    };
    setSource(s);
  }
  function item(p: Passage, note?: ReactNode) {
    return (
      <button className="oh-result" key={p.id} onClick={() => open(p)}>
        <strong>{p.name}</strong>
        <span>
          {anchor(p, t)} {note}
        </span>
        <span>{p.text}</span>
      </button>
    );
  }
  const turn = sheet.kind === "detail" ? sheet.turn : null;
  return (
    <dialog
      ref={dialog}
      className="oh-sheet"
      aria-labelledby="oh-sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
    >
      <header>
        {source && sheet.kind !== "source" && (
          <button className="button icon-only quiet" onClick={leave} aria-label={t("Back", "返回")}>
            <ArrowLeft size={18} />
          </button>
        )}
        <h2 id="oh-sheet-title">{title}</h2>
        <button className="button icon-only quiet" aria-label={t("Close", "关闭")} onClick={close}>
          <X size={18} />
        </button>
      </header>
      <div className="oh-scroll" ref={content} tabIndex={0}>
        <div hidden={!!source}>
          {sheet.kind === "find" && <Find course={course} item={item} />}
          {turn && (
            <>
              {turn.answer && (
                <>
                  <h3>{t("Learning notes · AI", "本话题学习记录 · AI")}</h3>
                  {studyNotes(turn.answer.learning, t).map(([label, value]) => (
                    <p key={label}>
                      <b>{label}</b>　{value}
                    </p>
                  ))}
                  <small>
                    {t(
                      "A tentative guide for follow-ups. No mastery score.",
                      "仅辅助后续讲解，不计入掌握度。",
                    )}
                  </small>
                  {turn.answer.learning.focus &&
                    turn.id ===
                      threads[0].rows.filter((r) => r.answer).at(-1)?.id && (
                      <p>
                        <button className="button" disabled={busy} onClick={() => correct(turn)}>
                          {t("Clarify where I’m stuck", "纠正我卡住的地方")}
                        </button>
                      </p>
                    )}
                </>
              )}
              {turn.focus && (
                <>
                  <h3>{t("Selected words", "选中的内容")}</h3>
                  <p>{turn.focus.text}</p>
                </>
              )}
              {turn.profile && (
                <>
                  <h3>{t("Sent this turn", "本轮发送")}</h3>
                  <p>
                    {turn.profile.reuse
                      ? t("Continued session", "沿用同一会话")
                      : turn.profile.restored
                        ? t("Restored from local context", "从本地记忆恢复")
                        : t("New topic", "新话题")}{" "}
                    · {turn.profile.sentSources.length}{" "}
                    {t("full passages", "段原文")} ·{" "}
                    {turn.profile.reusedSources.length}{" "}
                    {t("reused by ID", "段沿用编号")}
                  </p>
                  {turn.profile.inputTokens != null && (
                    <small>
                      {t("Input tokens, including cache", "输入 token，含缓存")}{" "}
                      {turn.profile.inputTokens.toLocaleString()} ·{" "}
                      {t("Cached", "命中缓存")}{" "}
                      {turn.profile.cachedInputTokens?.toLocaleString() ?? "—"}
                    </small>
                  )}
                </>
              )}
              <h3>{t("Retrieved passages", "本轮检索资料")}</h3>
              {turn.sources.map((p) =>
                item(
                  p,
                  <>
                    {" "}
                    ·{" "}
                    {turn.profile?.reusedSources.includes(p.id)
                      ? t("Reused", "沿用编号")
                      : t("Full text", "原文")}
                    {turn.parts.some((a) => a.sources.includes(p.id)) &&
                      t(" · Cited", " · 已引用")}
                  </>,
                ),
              )}
            </>
          )}
          {sheet.kind === "history" && (
            <>
              <p>
                {t(
                  "Saved in this tab for this course. Reload restores up to 8 conversations and 32 completed answers each.",
                  "仅保留本标签页的当前课程对话。刷新后最多恢复 8 段对话，每段 32 轮。",
                )}
              </p>
              {threads
                .filter((th) => th.rows.length)
                .map((th, i) => (
                  <button
                    key={th.id}
                    className="oh-result"
                    onClick={() => select(th.id)}
                    disabled={busy}
                  >
                    <strong>
                      {th.rows.find((r) => r.answer)?.answer?.title ||
                        t("Question", "提问")}
                    </strong>
                    <span>
                      {i + 1} · {th.rows.length} {t("turns", "轮")}
                    </span>
                    <span>{th.rows[0].question}</span>
                  </button>
                ))}
              {!threads.some((th) => th.rows.length) ? (
                <p>{t("No questions yet.", "还没有提问。")}</p>
              ) : reset ? (
                <p>
                  {t(
                    "Clear chats and notes for this course in this tab?",
                    "清除此标签页内本课的对话与学习记录？",
                  )}{" "}
                  <button className="button danger" disabled={busy} onClick={clear}>
                    {t("Clear", "确认清除")}
                  </button>{" "}
                  <button className="button" onClick={() => confirm(false)}>
                    {t("Cancel", "取消")}
                  </button>
                </p>
              ) : (
                <button className="button" onClick={() => confirm(true)} disabled={busy}>
                  {t("Clear course chats", "清除本课对话")}
                </button>
              )}
            </>
          )}
        </div>
        {source && (
          <div className="oh-original">
            <h3>{source.title}</h3>
            <p>
              {anchor(source, t)}{" "}
              {source.ocr &&
                t(" · OCR may contain errors", " · 文字识别可能有误")}
            </p>
            {source.time && (
              <small>
                {t(
                  "Class excerpt · speaker unverified",
                  "课堂节选 · 说话人未经核实",
                )}
              </small>
            )}
            <p className="oh-excerpt">{source.text}</p>
            <div className="oh-buttons">
              <button
                className="button primary"
                disabled={busy}
                onClick={() => pin(source)}
              >
                {t("Ask about this passage", "针对这段提问")}
              </button>
              <a
                target="_blank"
                rel="noreferrer"
                href={
                  "/api/courses/" +
                  course +
                  "/materials/" +
                  source.material +
                  "/original" +
                  (source.pdf ? "#page=" + source.location : "")
                }
              >
                {source.pdf
                  ? t("Open PDF page", "打开 PDF 原页")
                  : t("Original file", "查看原文件")}{" "}
                ↗
              </a>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

function Find({
  course,
  item,
}: {
  course: number;
  item: (s: Passage) => ReactNode;
}) {
  const { t } = useLanguage();
  const [query, set] = useState(""),
    [offset, page] = useState(0),
    [retry, refresh] = useState(0);
  const [results, show] = useState<{ total: number; items: Passage[] } | null>(
    null,
  );
  const [error, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    show(null);
    fail(false);
    const timer = setTimeout(
      () =>
        office
          .find(course, query, offset, controller.signal)
          .then((data) => {
            if (!controller.signal.aborted) show(data);
          })
          .catch(() => {
            if (!controller.signal.aborted) fail(true);
          }),
      180,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [course, query, offset, retry]);
  return (
    <>
      <input
        type="search"
        maxLength={180}
        value={query}
        placeholder={t("Search title or original text", "搜索标题或原文")}
        aria-label={t("Search course text", "搜索本课原文")}
        onChange={(e) => {
          set(e.target.value);
          page(0);
        }}
      />
      <div className="oh-buttons">
        <button
          className="button"
          disabled={!offset || !results}
          onClick={() => page(offset - 12)}
        >
          {t("Previous", "上一页")}
        </button>
        <span>
          {results?.total
            ? offset +
              1 +
              "–" +
              (offset + results.items.length) +
              " / " +
              results.total
            : "—"}
        </span>
        <button
          className="button"
          disabled={!results || offset + 12 >= results.total}
          onClick={() => page(offset + 12)}
        >
          {t("Next", "下一页")}
        </button>
      </div>
      {error ? (
        <button className="button" onClick={() => refresh(retry + 1)}>
          {t("Search failed. Retry", "搜索失败，重试")}
        </button>
      ) : !results ? (
        <p role="status">{t("Searching…", "搜索中…")}</p>
      ) : !results.total ? (
        <p>{t("No matching excerpts.", "没有匹配的课程节选。")}</p>
      ) : (
        results.items.map((s) => item(s))
      )}
    </>
  );
}
