import { ProgressMeter } from "../../shared/ui/design/Reading";
import { Badge } from "../../shared/ui/design/Information";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { Card, Move, Pair, Feedback } from "../../shared/api/checks";
import { useLessonText } from "./useLessonText";

const letter = (i: number) => String.fromCharCode(65 + i);

type Props = {
  card: Card;
  busy: boolean;
  send: (move: Move) => void;
  course: number;
  date: string;
};

function Match({ card, busy, send }: Props) {
  const { localize: t, t: term } = useLessonText();
  const [active, select] = useState(0);
  const [pairs, assign] = useState(() => card.choices.map(() => -1));
  const saved = card.feedback?.answer;
  const choices = Array.isArray(saved) ? saved : pairs;
  function pair(index: number) {
    const next = pairs.map((value, i) =>
      i === active ? index : value === index ? -1 : value,
    );
    assign(next);
    const open = next.indexOf(-1);
    if (open >= 0) select(open);
  }
  return (
    <>
      <div className="check-matching">
        <div>
          {card.choices.map((x, i) => (
            <button
              key={i}
              disabled={busy || !!card.feedback}
              aria-pressed={!card.feedback && i === active}
              onClick={() => select(i)}
            >
              <b>
                {letter(i)}
                {choices[i] >= 0 ? " · " + (choices[i] + 1) : ""}
              </b>
              {term(x.en, x.zh)}
            </button>
          ))}
        </div>
        <div>
          {card.clues.map((x, i) => (
            <button
              key={i}
              disabled={busy || !!card.feedback}
              onClick={() => pair(i)}
            >
              <b>
                {i + 1}
                {choices.includes(i) ? " · " + letter(choices.indexOf(i)) : ""}
              </b>
              {term(x.en, x.zh)}
            </button>
          ))}
        </div>
      </div>
      {!card.feedback && (
        <div className="check-row">
          <small>
            {t(
              "Choose a term, then its clue.",
              "先选左边的词，再选右边的线索。",
            )}
          </small>
          <button
            className="button primary"
            disabled={pairs.includes(-1) || busy}
            onClick={() => send({ action: "answer", answer: pairs })}
          >
            {t("Check pairs", "核对配对")}
          </button>
        </div>
      )}
    </>
  );
}

function FeedbackText({ card, f }: { card: Card; f: Feedback }) {
  const { localize: t } = useLessonText();
  const read = (x: Pair) => t(x.en, x.zh);
  const answer = f.answer;
  const correct = f.correct;
  const contrast = f.chosen && f.meaning;
  return (
    <div className="check-feedback motion-fade" role="status">
      <strong className={f.ok ? "check-right" : "check-wrong"}>
        {f.ok
          ? f.help
            ? t("Correct with a hint", "借助提示答对了")
            : t("Correct", "回答正确")
          : answer === null
            ? t("Here’s the clue", "先看关键线索")
            : t("Notice the difference", "再看一眼区别")}
      </strong>
      {f.chosen && typeof answer === "number" && (
        <p>
          {t("You picked ", "你选了 ")}
          <b>{read(card.choices[answer])}</b> · {read(f.chosen)}
        </p>
      )}
      {contrast && typeof correct === "number" && (
        <p>
          <b>{read(card.choices[correct])}</b> · {read(contrast)}
        </p>
      )}
      {Array.isArray(correct) &&
        correct.map((pos, i) => (
          <p
            key={i}
            className={
              Array.isArray(answer) && answer[i] !== pos ? "check-wrong" : ""
            }
          >
            <b>
              {letter(i)} → {pos + 1} · {read(card.choices[i])}
            </b>{" "}
            — {read(card.clues[pos])}
          </p>
        ))}
      {!Array.isArray(correct) &&
        (!contrast || read(contrast) !== read(f.clue)) && <p>{read(f.clue)}</p>}
      {f.next === "promoted" && (
        <p className="check-right">
          {t(
            "The contrasting question is up next. Same set size.",
            "已把对应的辨析题提前，总题数不变。",
          )}
        </p>
      )}
      {f.next === "repair" && (
        <p>
          {t(
            "Next, try the same idea from another angle.",
            "下一题换个角度，再辨认一次。",
          )}
        </p>
      )}
      {f.corrected && (
        <p>
          {t(
            "You corrected the mix-up. Check it again tomorrow.",
            "刚才的混淆已纠正，明天再回看。",
          )}
        </p>
      )}
    </div>
  );
}

export function Question(props: Props) {
  const { card, busy, send, course, date } = props;
  const { localize: t, t: term } = useLessonText();
  const f = card.feedback;
  const next = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    (f ? next : title).current?.focus({ preventScroll: true });
    if (f) next.current?.scrollIntoView({ block: "nearest" });
    else title.current?.scrollIntoView({ block: "nearest" });
  }, [!!f]);
  const mode = {
    main: t("Class check", "本课自查"),
    review: t("Next-day review", "隔日回看"),
    repair: t("Try another clue", "再辨一次"),
    interest: "Office Hours",
  };
  const kind = {
    tf: t("True or false", "判断"),
    choice: t("Choose one", "单选"),
    match: t("Match", "配对"),
  };
  const read = (p: Pair) => term(p.en, p.zh);
  const draft =
    t(
      "I’m stuck on this question. Please explain the deciding clue with a different example. ",
      "我卡在这道题了，请换个例子帮我理解关键线索。",
    ) +
    read(card.question) +
    (typeof f?.answer === "number"
      ? " " + t("I picked ", "我选了 ") + read(card.choices[f.answer])
      : "");
  return (
    <>
      <div className="check-row check-top">
        <div className="check-meter">
          <ProgressMeter
            value={card.position}
            total={card.size}
            label={t("Question", "题目进度")}
          />
          <small>
            {card.position} / {card.size}
          </small>
        </div>
        <button
          className="text-action"
          disabled={busy}
          onClick={() => send({ action: "pause" })}
        >
          {t("Pause", "先到这里")}
        </button>
      </div>
      <div className="check-row">
        <Badge tone="success" className="check-tag">
          {date} · {mode[card.mode]} ·{" "}
          {card.level === "definition"
            ? t("Definition", "基础定义")
            : t("Distinction", "概念区分")}
        </Badge>
        <small>{kind[card.kind]}</small>
      </div>
      <h2 ref={title} tabIndex={-1} className="check-prompt">
        {read(card.question)}
      </h2>
      {card.kind === "match" ? (
        <Match {...props} />
      ) : (
        <div className="check-options">
          {card.choices.map((x, i) => {
            const right = f?.correct === i;
            const wrong = !right && f?.answer === i;
            return (
              <button
                key={i}
                className={right ? "check-right" : wrong ? "check-wrong" : ""}
                aria-pressed={f?.answer === i}
                disabled={!!f || busy}
                onClick={() => send({ action: "answer", answer: i })}
              >
                <span className="answer-letter">{letter(i)}.</span>
                <span>{read(x)}</span>
                {right || wrong ? (
                  <b
                    role="img"
                    aria-label={right ? t("Correct", "正确") : t("Incorrect", "错误")}
                  >
                    {right ? "✓" : "×"}
                  </b>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
      <div className="check-row check-tools">
        <button
          disabled={busy}
          className="text-action"
          onClick={() => send({ action: "sources" })}
        >
          {card.source === "gpt" ? t("AI practice", "AI 练习") : "Knowledge"} ·{" "}
          {t("Sources", "依据")} ({card.references}) ↗
        </button>
        {!f && (
          <small>
            {card.help
              ? t("Hint used", "已看提示")
              : t("Opening sources counts as a hint.", "答前查看计为提示。")}
          </small>
        )}
      </div>
      {f && <FeedbackText f={f} card={card} />}
      <footer className="check-row">
        {f ? (
          <>
            <Link
              to="/lens"
              state={{ practice: { course, question: draft.slice(0, 1500) } }}
            >
              Office Hours ↗
            </Link>
            <button
              ref={next}
              className="button primary"
              disabled={busy}
              onClick={() => send({ action: "next" })}
            >
              {card.position === card.size
                ? t("Finish", "完成本组")
                : f.next
                  ? t("Try the contrast →", "换一题辨认 →")
                  : t("Next →", "下一题 →")}
            </button>
          </>
        ) : (
          <>
            <button
              disabled={busy}
              className="text-action"
              onClick={() => send({ action: "skip" })}
            >
              {t("Unclear question · Skip", "题意不清，跳过")}
            </button>
            <button
              className="button"
              disabled={busy}
              onClick={() => send({ action: "answer", answer: null })}
            >
              {t("I’m not sure", "还不确定")}
            </button>
          </>
        )}
      </footer>
    </>
  );
}
