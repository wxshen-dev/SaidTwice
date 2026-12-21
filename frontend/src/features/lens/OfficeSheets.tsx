import { useSlideContent } from "../../shared/ui/design/useSlideContent";
import { FullName, listTitles } from "../../shared/ui/FullName";
import { usePageTurn } from "../../shared/ui/usePageTurn";
import { Pager } from "../../shared/ui/design/Reading";
import { useLayerClose } from "../../shared/ui/dismiss";
import { Feedback } from "../../shared/ui/design/Information";
import { PaperLayer } from "../../shared/ui/design/PaperLayer";
import { SearchField } from "../../shared/ui/design/Fields";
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
  const { ref: dialog, close: closeSheet, finish } = useLayerClose(close);
  const original = useRef<HTMLDivElement>(null);
  const [selected, setSource] = useState<Passage | null>(
    sheet.kind === "source" ? sheet.source : null,
  );
  const source = useSlideContent(original, selected, "translate");
  const [reset, confirm] = useState(false);
  const back = useRef<HTMLElement | null>(null);
  const title = source
    ? t("Source text", "原始资料")
    : sheet.kind === "history"
      ? t("Conversations in this tab", "本标签页的对话")
      : sheet.kind === "find"
        ? t("Find a passage", "查课程资料")
        : t("This turn", "本轮详情");
  useLayoutEffect(() => {
    if (source) {
      original.current!.scrollTop = 0;
      dialog.current
        ?.querySelector<HTMLButtonElement>("button")
        ?.focus({ preventScroll: true });
    } else if (back.current) {
      back.current.focus({ preventScroll: true });
    }
  }, [source]);
  function leave() {
    if (source && sheet.kind !== "source") setSource(null);
    else closeSheet();
  }
  function open(s: Passage) {
    back.current = document.activeElement as HTMLElement;
    setSource(s);
  }
  function item(p: Passage, title: string, note?: ReactNode) {
    return (
      <button className="oh-result list-row" key={p.id} onClick={() => open(p)}>
        <strong title={p.title}>{title}</strong>
        <span>
          {anchor(p, t)} {note}
        </span>
        <span>{p.text}</span>
      </button>
    );
  }
  const turn = sheet.kind === "detail" ? sheet.turn : null;
  const titles = listTitles(turn?.sources ?? []);
  return (
    <PaperLayer
      kind="sheet"
      ref={dialog}
      className="oh-sheet"
      aria-labelledby="oh-sheet-title"
      onDismiss={leave}
    >
      <header>
        {source && sheet.kind !== "source" && (
          <button
            className="button icon-only quiet"
            onClick={leave}
            aria-label={t("Back", "返回")}
          >
            <ArrowLeft className="icon-tool" />
          </button>
        )}
        <h2 id="oh-sheet-title">{title}</h2>
        <button
          className="button icon-only quiet"
          aria-label={t("Close", "关闭")}
          onClick={closeSheet}
        >
          <X className="icon-tool" />
        </button>
      </header>
      <div className="oh-pages">
        <div className="oh-scroll" inert={!!source} tabIndex={0}>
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
                        <button
                          className="button"
                          disabled={busy}
                          onClick={() => finish(() => correct(turn))}
                        >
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
              {turn.sources.map((p, i) =>
                item(
                  p,
                  titles[i],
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
                    className="oh-result list-row"
                    onClick={() => finish(() => select(th.id))}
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
                  <button
                    className="button danger"
                    disabled={busy}
                    onClick={() => finish(clear)}
                  >
                    {t("Clear", "确认清除")}
                  </button>{" "}
                  <button className="button" onClick={() => confirm(false)}>
                    {t("Cancel", "取消")}
                  </button>
                </p>
              ) : (
                <button
                  className="button"
                  onClick={() => confirm(true)}
                  disabled={busy}
                >
                  {t("Clear course chats", "清除本课对话")}
                </button>
              )}
            </>
          )}
        </div>
        {source && (
          <div
            ref={original}
            className="oh-scroll oh-original"
            data-slide-pane={sheet.kind === "source" ? undefined : "right"}
            inert={!selected}
            tabIndex={0}
          >
            <FullName
              as="h3"
              compact
              name={source.title}
              display={source.name || source.title}
            />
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
                onClick={() => finish(() => pin(source))}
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
    </PaperLayer>
  );
}

function Find({
  course,
  item,
}: {
  course: number;
  item: (s: Passage, title: string) => ReactNode;
}) {
  const { t } = useLanguage();
  const search = useRef<HTMLInputElement>(null);
  const [query, set] = useState(""),
    [offset, page] = useState(0),
    [retry, refresh] = useState(0);
  const [results, show] = useState<{ total: number; items: Passage[] } | null>(
    null,
  );
  const [error, fail] = useState(false);
  const titles = listTitles(results?.items ?? []);
  const pageTurn = usePageTurn(offset);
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
      <SearchField
        ref={search}
        maxLength={180}
        value={query}
        placeholder={t("Search title or original text", "搜索标题或原文")}
        aria-label={t("Search course text", "搜索本课原文")}
        onChange={(e) => {
          set(e.target.value);
          page(0);
        }}
      />
      <Pager
        persistent
        offset={offset}
        limit={12}
        total={results?.total ?? 0}
        disabled={!results}
        onMove={page}
      />
      {error ? (
        <Feedback tone="error">
          <button
            className="button"
            onClick={() => {
              search.current?.focus();
              refresh(retry + 1);
            }}
          >
            {t("Search failed. Retry", "搜索失败，重试")}
          </button>
        </Feedback>
      ) : !results ? (
        <Feedback as="p">{t("Searching…", "搜索中…")}</Feedback>
      ) : !results.total ? (
        <p>{t("No matching excerpts.", "没有匹配的课程节选。")}</p>
      ) : (
        <div key={offset} className={pageTurn}>
          {results.items.map((s, i) => item(s, titles[i]))}
        </div>
      )}
    </>
  );
}
