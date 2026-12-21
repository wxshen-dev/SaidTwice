import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ChartNoAxesGantt } from "lucide-react";
import { LessonHome, LessonShelf } from "./Lessons";
import { useLessonText } from "./useLessonText";
import type { Course, DisplayLanguage } from "../../shared/api";
import {
  checks,
  type Bank,
  type Card,
  type Move,
  type Topic,
} from "../../shared/api/checks";
import type { Passage } from "../../shared/api/officeHours";
import { practiceInterest } from "../../shared/studyInterest";
import { PageHeading } from "../../shared/ui/PageHeading";
import { useLanguage } from "../../shared/ui/Language";
import { CourseNeeded } from "../learning/components";
import { Question } from "./Question";
import { BankSheet, Progress, Sheet, Sources } from "./Sheets";
import "./practice.css";

export default function PracticePage({ course }: { course: Course | null }) {
  const { t } = useLanguage();
  const [params] = useSearchParams();
  const concept = Number(params.get("concept"));
  return course ? (
    <Desk course={course} key={concept} concept={concept} />
  ) : (
    <>
      <PageHeading title={t("Practice", "练习")} />
      <CourseNeeded />
    </>
  );
}

function Desk({ course, concept }: { course: Course; concept: number }) {
  const { language, t, change, saving } = useLanguage();

  const id = course.id;
  const key = "saidtwice.practice.lesson." + id;
  const [bank, setBank] = useState<Bank>();
  const [selected, select] = useState("");
  const [card, showCard] = useState<Card | null>(null);
  const [busy, setBusy] = useState(false);
  const [filling, setFilling] = useState(false);
  const [issue, error] = useState("");
  const [note, notify] = useState("");
  const [sheet, open] = useState<"bank" | "progress" | "sources" | null>(null);
  const [focus, setFocus] = useState<Topic>();
  const [refs, setRefs] = useState<Passage[]>([]);
  const seconds = useRef(0);
  const main = useRef<HTMLElement>(null);
  const interests = useMemo(
    () => (bank ? practiceInterest(id, bank.lessons) : {}),
    [id, bank],
  );
  const lesson = bank?.lessons.find((l) => l.version === selected);
  const target = lesson?.topics.find(
    (n) => n.id === concept || n.groups.includes(concept),
  );
  const daily =
    lesson &&
    (lesson.due ||
      lesson.pending ||
      lesson.active ||
      lesson.topics.some(
        (n) => n.extra && interests[n.id] >= 2 && interests[n.id] > n.seen,
      ));
  const interest = lesson?.topics.some((n) => interests[n.id] >= 2);
  const feedback = card?.feedback;
  const tested = feedback?.corrected ?? Object.keys(feedback?.tested ?? {});
  const topic = lesson?.topics.find((n) => tested.includes(String(n.id)));
  const { day, localize } = useLessonText();
  async function choose(version: string) {
    if (selected === version) return;
    if (card && !(await send({ action: "pause" }))) return;
    select(version);
    localStorage.setItem(key, version);
    showCard(null);
    notify("");
    main.current?.scrollIntoView({ block: "nearest" });
  }

  async function read() {
    setBusy(true);
    error("");
    try {
      const data = await checks.bank(id);
      const rows = data.lessons;
      const counts = practiceInterest(id, rows);
      const current =
        rows.find((l) =>
          l.topics.some((n) => n.id === concept || n.groups.includes(concept)),
        ) ??
        rows.find((l) => l.due) ??
        rows.find((l) => l.version === localStorage.getItem(key)) ??
        rows.find(
          (l) => l.pending && l.topics.some((n) => counts[n.id] >= 2),
        ) ??
        rows.at(-1);
      setBank(data);
      select(current?.version ?? "");
      showCard(null);
    } catch (e) {
      error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void read();
  }, [id, concept]);

  async function send(move: Move) {
    if (!lesson || busy) return;
    setBusy(true);
    error("");
    notify("");
    try {
      const result = await checks.move(id, lesson, move, seconds.current);
      seconds.current = 0;
      setBank(
        (old) =>
          old && {
            ...old,
            lessons: old.lessons.map((l) =>
              l.version === selected ? result.lesson : l,
            ),
          },
      );
      showCard(move.action === "pause" ? null : result.card);
      if (move.action === "sources" && result.refs.length) {
        setRefs(result.refs);
        open("sources");
      }
      if (move.action === "skip")
        notify(t("Skipped. No change to progress.", "已跳过，掌握进度不变。"));
      if (move.action === "pause")
        notify(t("Saved. Resume when ready.", "进度已保存，可以随时继续。"));
      if (!result.card) main.current?.focus({ preventScroll: true });
      return true;
    } catch (e) {
      error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!card || !lesson || busy || sheet || issue) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      if (++seconds.current + lesson.seconds >= 1800)
        void send({ action: "pause" });
    }, 1000);
    return () => clearInterval(timer);
  });
  function begin(first = target?.id) {
    open(null);
    localStorage.setItem(key, selected);
    void send({ action: "start", first, interests });
  }
  function progress(n?: Topic) {
    setFocus(n);
    open("progress");
  }
  async function supplement() {
    if (!bank || filling) return;
    setFilling(true);
    open(null);
    error("");
    try {
      const result = await checks.refill(id, bank.batch.key);
      const fresh = await checks.bank(id);
      setBank((old) => ({
        ...fresh,
        lessons: fresh.lessons.map((row) => {
          const latest = old?.lessons.find((l) => l.version === row.version);
          return latest && latest.step > row.step ? latest : row;
        }),
      }));
      notify(
        t(
          "Added " + result.added + " questions.",
          "已补充 " + result.added + " 道题。",
        ),
      );
    } catch (e) {
      error((e as Error).message);
    } finally {
      setFilling(false);
    }
  }
  const canStart = !!lesson && lesson.seconds < 1800 && !!daily;
  return (
    <>
      <PageHeading
        course={course}
        title={t("Practice", "练习")}
        action={
          <div className="check-controls">
            {lesson && (
              <button className="button" disabled={busy} onClick={() => progress()}>
                <ChartNoAxesGantt size={17} />
                {localize("Progress", "分层进度")}
              </button>
            )}
            <select
              aria-label={t("Language", "语言")}
              value={language}
              disabled={saving}
              onChange={(e) => void change(e.target.value as DisplayLanguage)}
            >
              <option value="en">English</option>
              <option value="bilingual">EN + 中</option>
              <option value="zh">中文</option>
            </select>
          </div>
        }
      />
      {issue && (
        <p role="alert">
          {issue}{" "}
          <button className="button" disabled={busy} onClick={read}>
            {t("Reload set", "重新读取题组")}
          </button>
        </p>
      )}
      {!bank && busy && (
        <p role="status">{t("Gathering your notes…", "正在读取知识点…")}</p>
      )}
      {bank && !lesson && (
        <div className="panel learning-empty">
          <h2>{t("No source-backed notes yet", "还没有带出处的知识点")}</h2>
          <Link className="button" to="/knowledge">
            {t("Open Knowledge", "打开知识地图")}
          </Link>
        </div>
      )}
      {bank && lesson && (
        <div className="check-desk">
          <section
            className="check-paper"
            ref={main}
            tabIndex={-1}
            aria-busy={busy}
          >
            {card ? (
              <Question
                key={card.position + card.question.en}
                card={card}
                busy={busy}
                send={send}
                course={id}
                date={day(lesson)}
              />
            ) : (
              <LessonHome
                lesson={lesson}
                interests={interests}
                target={target}
                canStart={canStart}
                busy={busy}
                begin={() => begin()}
                progress={progress}
              />
            )}
            {note && <p role="status">{note}</p>}
          </section>
          <LessonShelf
            lessons={bank.lessons}
            lesson={lesson}
            busy={busy}
            topic={topic}
            interest={!!interest}
            filling={filling}
            choose={choose}
            bank={() => open("bank")}
            progress={progress}
          />
        </div>
      )}
      {sheet && bank && lesson && (
        <Sheet
          title={
            sheet === "sources"
              ? localize("Original sources", "原始依据")
              : sheet === "bank"
                ? localize("Question bank", "题库记录")
                : localize("Progress by concept", "分层进度")
          }
          close={() => open(null)}
        >
          {sheet === "bank" ? (
            <BankSheet bank={bank} busy={filling} refill={supplement} />
          ) : sheet === "sources" ? (
            <Sources refs={refs} course={id} />
          ) : (
            <Progress
              lesson={lesson}
              interests={interests}
              focus={focus}
              start={canStart && !card && !lesson.active ? begin : undefined}
            />
          )}
        </Sheet>
      )}
    </>
  );
}
