import { Badge, Feedback } from "../../shared/ui/design/Information";
import { Tabs } from "../../shared/ui/design/Tabs";
import { useState } from "react";
import { ArrowRight, CheckCircle, ChevronRight, RotateCcw } from "lucide-react";
import type {
  Desk,
  Gap,
  Paper,
  Papers,
  Summary,
} from "../../shared/api/papers";
import { useLanguage } from "../../shared/ui/Language";
import { copy } from "./PaperWork";
import { earned, keyOf, marks, max, clock, questionName } from "./paper";

export function Results({
  paper: p,
  title,
  open,
  generate,
}: {
  paper: Paper;
  title: string;
  open: (n: number) => void;
  generate: () => void;
}) {
  const { t } = useLanguage();
  const rows = p.questions.map((q, i) => {
    const loss = q.parts.map((part, j) => part.max - marks(p, i, j));
    const j = loss.indexOf(Math.max(...loss));
    const mark = p.report![keyOf(i, j)];
    const criteria = q.parts[j].criteria!;
    const missed = criteria.find((c, k) => mark.scores[k] < c.points);
    return {
      i,
      j,
      q,
      got: earned(p, i),
      lost: max(q) - earned(p, i),
      focus: missed?.label,
      comment: mark.comment,
    };
  });
  const first = rows.reduce((best, r) => (r.lost > best.lost ? r : best));
  const empty = Object.values(p.draft.answers ?? {}).every((x) => !x.trim());
  return (
    <section className="sheet report-sheet">
      <div className="summary">
        <div className="score-side">
          <div className="score">
            <span>{p.score}</span>
            <small>/ {p.total}</small>
          </div>
          <span className="sub">
            {p.example
              ? t("Test paper", "实测样卷")
              : p.gap_id
                ? t("Retest", "变式复测")
                : t("Practice score", "模拟得分")}
          </span>
        </div>
        <div className="focus">
          <div className="sub">
            {title} · #{p.id}　{t("Time used", "用时")}{" "}
            {clock(p.minutes * 60000 - p.remaining_ms)}
          </div>
          <h2>
            {empty ? (
              t("No responses", "本次没有作答")
            ) : first.focus ? (
              <>
                <Badge className="marker" tone="attention">{t("Start here", "优先复习")}</Badge>{" "}
                {copy(first.focus)}
              </>
            ) : (
              t("Full marks on this paper", "本卷已获满分")
            )}
          </h2>
          <p>
            {empty
              ? t("Try a new paper when ready.", "可回到封面，再生成一份新卷。")
              : !first.lost
                ? t(
                    "Check your reasoning and try the extension prompts.",
                    "可以回看解题思路，尝试每题后的延伸思考。",
                  )
                : copy(
                    first.q.parts[first.j].kind === "write"
                      ? first.comment
                      : first.q.parts[first.j].guide!,
                  )}
          </p>
          {first.lost > 0 && !empty && (
            <button className="text-action" onClick={() => open(first.i)}>
              {t("Review question ", "查看第 ")}
              {first.i + 1}
              {t("", " 题")}
              <ArrowRight className="icon-tool" />
            </button>
          )}
        </div>
      </div>
      <div className="scorelist">
        <div className="spread">
          <h2>{t("Question breakdown", "逐题批改")}</h2>
          <span className="sub">
            {t("Select to review", "点击题目核对作答和批注")}
          </span>
        </div>
        {rows.map(({ q, i, focus, got }) => (
          <button
            key={i}
            className="plain score-row list-row"
            data-row={i}
            onClick={() => open(i)}
          >
            <span className="serial">{String(i + 1).padStart(2, "0")}</span>
            <span className="cut">
              {questionName(t(q.title.en, q.title.zh), i)}
            </span>
            <span className={"sub cut " + (!focus ? "ok" : "")}>
              {focus ? (
                t(focus.en, focus.zh)
              ) : (
                <>
                  <CheckCircle className="icon-inline" />
                  {t("Full credit", "满分")}
                </>
              )}
            </span>
            <b>
              {got} / {max(q)}
            </b>
            <ChevronRight className="icon-tool" />
          </button>
        ))}
      </div>
      <div className="report-foot">
        <p className="sub">
          {p.example
            ? t(
                "Test responses are kept out of your mistakes.",
                "实测作答与个人错题分开记录。",
              )
            : p.gap_id
              ? p.score === p.total
                ? t(
                    "Retest passed. Original entry moved to Reviewed.",
                    "复测通过，原错题已移入已复测。",
                  )
                : t(
                    "Review the original missed skill again.",
                    "原错题仍保留在待复测列表中。",
                  )
              : t(
                  "Partial or missed parts appear in your mistakes.",
                  "未得满分的小题会单独进入错题集。",
                )}{" "}
          {t("Practice scores only.", "分数仅供练习。")}
        </p>
        <button className="button" onClick={generate}>
          <RotateCcw className="icon-tool" />
          {t("New mock", "再生成一套")}
        </button>
      </div>
    </section>
  );
}

export function label(s: Summary, t: (en: string, zh: string) => string) {
  return {
    ready: t("Ready", "待开始"),
    running: t("In progress", "作答中"),
    paused: t("Paused", "已暂停"),
    submitted: t("Awaiting grading", "待批改"),
    graded: s.score + " / " + s.total,
  }[s.state];
}

type Lists = {
  desk: Desk;
  api: Papers;
  open: (id: number, part?: string) => void;
  retest: (g: Gap) => void;
  onlyGaps?: boolean;
};
export function Records({ desk, api, open, retest, onlyGaps = false }: Lists) {
  const { t, language } = useLanguage();
  const [moreHistory, historySet] = useState<typeof desk.history>();
  const [filteredGaps, gapSet] = useState<typeof desk.mistakes>();
  const history = moreHistory ?? desk.history;
  const gaps = filteredGaps ?? desk.mistakes;
  const [mode, choose] = useState<"history" | "open" | "resolved">(
    onlyGaps ? "open" : "history",
  );
  const [issue, error] = useState("");
  const [busy, wait] = useState(false);
  async function load(next: typeof mode, more = false) {
    wait(true);
    error("");
    try {
      if (next === "history" && more) {
        const page = await api.history(history.items.at(-1)!.id);
        historySet({
          items: [...history.items, ...page.items],
          more: page.more,
        });
      } else if (next !== "history") {
        const page = await api.mistakes(
          next === "resolved",
          more ? gaps.items.at(-1)?.id : undefined,
        );
        gapSet({
          items: more ? [...gaps.items, ...page.items] : page.items,
          more: page.more,
        });
      }
      choose(next);
    } catch (e) {
      error((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const current = mode === "history" ? history : gaps;
  return (
    <section className="records">
      <Tabs className="row record-tools">
        {(
          [
            ["history", t("Papers", "模拟记录")],
            ["open", t("Mistakes", "错题集")],
            ["resolved", t("Reviewed", "已复测")],
          ] as const
        ).map(([key, name]) => (
          <button
            key={key}
            disabled={busy}

            aria-pressed={key === mode}
            onClick={() => void load(key)}
          >
            {name}
          </button>
        ))}
      </Tabs>
      {issue && <Feedback as="p" tone="error">{issue}</Feedback>}
      {mode !== "history" && (
        <p className="sub">
          {t(
            "Each part below full credit stays open until a new version gets full credit.",
            "每个失分小题单独记录，换情境复测拿到满分后移入已复测。",
          )}
        </p>
      )}
      <div className="history-scroll row-list">
        {mode === "history"
          ? history.items.map((s) => (
              <button
                key={s.id}
                className="record plain"
                onClick={() => open(s.id)}
              >
                <span>
                  #{s.id} ·{" "}
                  {s.gap_id
                    ? t("Retest", "变式复测")
                    : t("Mock exam", "模拟卷")}
                  {s.example && t(" · Test", " · 实测样卷")}
                </span>
                <span className="sub">
                  {new Date(s.created).toLocaleString(
                    language === "zh" ? "zh-CN" : "en-US",
                    {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    },
                  )}
                </span>
                <strong>{label(s, t)}</strong>
                <ChevronRight className="icon-tool" />
              </button>
            ))
          : gaps.items.map((g) => (
              <div className="gap-row" key={g.id}>
                <button
                  className="plain cut"
                  onClick={() => open(g.run_id, g.part)}
                >
                  #{g.run_id} · {g.part}　{t(g.title.en, g.title.zh)}
                </button>
                <strong>
                  {g.score} / {g.total}
                </strong>
                {g.resolved_by ? (
                  <button className="text-action" onClick={() => open(g.resolved_by!)}>
                    {t("See retest", "查看复测")}
                  </button>
                ) : (
                  <button
                    className="text-action"
                    disabled={desk.policy === "prohibited"}
                    onClick={() => retest(g)}
                  >
                    {t("AI retest", "AI 复测")}
                    <ChevronRight className="icon-inline" />
                  </button>
                )}
              </div>
            ))}
        {!current.items.length && (
          <p className="sub">
            {mode === "history"
              ? t("No papers yet.", "还没有模拟记录。")
              : t("No items here yet.", "这里还没有记录。")}
          </p>
        )}
        {current.more && (
          <button
            className="text-action"
            disabled={busy}
            onClick={() => void load(mode, true)}
          >
            {t("Load more", "加载更多")}
          </button>
        )}
      </div>
    </section>
  );
}
