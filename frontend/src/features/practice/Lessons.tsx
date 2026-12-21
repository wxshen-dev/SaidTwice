import { Badge, Feedback } from "../../shared/ui/design/Information";
import {
  Check,
  ChevronRight,
  NotebookPen,
  Network,
  Pencil,
} from "lucide-react";
import { Link } from "react-router";
import type { Lesson, Topic } from "../../shared/api/checks";
import { CheckLevels } from "../../shared/ui/CheckLevels";
import { useLessonText } from "./useLessonText";

type LessonView = {
  lesson: Lesson;
  busy: boolean;
  progress: (n?: Topic) => void;
};

export function LessonHome({
  lesson,
  interests,
  target,
  canStart,
  busy,
  begin,
  progress,
}: LessonView & {
  interests: Record<number, number>;
  target?: Topic;
  canStart: boolean;
  begin: () => void;
}) {
  const { localize: ui, name, day, t } = useLessonText();
  const featured = [...lesson.topics]
    .sort(
      (a, b) =>
        Number(b === target) - Number(a === target) ||
        (interests[b.id] || 0) - (interests[a.id] || 0),
    )
    .slice(0, 3);
  function priority(n: Topic) {
    if (interests[n.id] >= 2) return "Office Hours";
    if (n.depth === "exam") return t("Exam mention", "提到考试");
    if (n.depth === "core") return t("Core", "核心");
    return ui("Concept", "知识点");
  }
  function intro() {
    if (lesson.seconds >= 1800)
      return [
        ui("That’s enough for today", "今天先到这里"),
        ui("Pick up the rest tomorrow.", "剩下的留到明天。"),
      ];
    if (lesson.active)
      return [
        ui("Pick up where you left off", "接着上次的进度练习"),
        ui(
          "Your place and feedback are saved.",
          "已保存上次的位置和答题反馈。",
        ),
      ];
    if (lesson.due)
      return [
        ui("Ready to try again?", "还记得上次容易混的地方吗？"),
        ui("Review your earlier choices first.", "先回看上次容易混淆的概念。"),
      ];
    if (!lesson.total)
      return [
        ui("No short questions yet", "暂无短题"),
        ui(
          "Check the question bank for other ways to practice.",
          "看看题库里是否可以补题。",
        ),
      ];
    if (!canStart)
      return [
        lesson.done === lesson.total
          ? ui("Class check complete", "本课自查完成")
          : ui("All set for today", "今天先到这里"),
        lesson.gaps
          ? ui(
              "A short follow-up is scheduled for tomorrow.",
              "已安排明日回看。",
            )
          : ui(
              "Check progress or choose another class.",
              "可以查看进度或换一堂课。",
            ),
      ];
    return [
      ui("What stuck from class?", "这堂课，记住了多少？"),
      ui(
        lesson.total + " short questions with instant feedback.",
        lesson.total + " 道短题，选一选、判对错、做配对。每题答完就能看解释。",
      ),
    ];
  }
  const [title, description] = intro();
  return (
    <>
      <div className="check-row check-top">
        <Badge tone="success" className="check-tag">
          <NotebookPen className="icon-tool" />
          {lesson.day === "course" ? day(lesson) : lesson.day} ·{" "}
          {ui("After class", "课后自查")}
        </Badge>
        <small>{ui("Up to 30 min", "30 分钟以内")}</small>
      </div>
      <h2>{title}</h2>
      <p className="check-credit">
        <NotebookPen className="icon-tool" />
        <span>
          Knowledge {lesson.total - lesson.added}
          {ui(" local", " 道本地题")} · GPT {lesson.added}
          {ui(" added", " 道补题")}
        </span>
        <span>
          {lesson.covered} / {lesson.topics.length}
          {ui(" concepts", " 个知识点")}
        </span>
      </p>
      <p>{description}</p>
      <div className="check-priorities row-list">
        {featured.map((n) => (
          <button key={n.id} onClick={() => progress(n)}>
            <Pencil className="icon-inline" />
            <span className="check-ellipsis">{name(n)}</span>
            <small>{priority(n)}</small>
          </button>
        ))}
      </div>
      <footer className="check-row">
        <button className="text-action" onClick={() => progress()}>
          {ui("All concepts", "全部知识点")} ({lesson.topics.length}) ↗
        </button>
        {canStart ? (
          <button className="button primary" disabled={busy} onClick={begin}>
            {lesson.active
              ? ui("Resume →", "继续练习 →")
              : lesson.due
                ? ui("Review →", "开始回看 →")
                : ui("Start check →", "开始自查 →")}
          </button>
        ) : (
          <Link to="/knowledge">
            {ui("Review in Knowledge", "去知识地图复习")} ↗
          </Link>
        )}
      </footer>
    </>
  );
}

export function LessonShelf({
  lessons,
  lesson,
  busy,
  topic,
  interest,
  filling,
  choose,
  bank,
  progress,
}: LessonView & {
  lessons: Lesson[];
  topic?: Topic;
  interest: boolean;
  filling: boolean;
  choose: (version: string) => void;
  bank: () => void;
}) {
  const { localize, day, name, t } = useLessonText();
  const status = (l: Lesson) =>
    l.due
      ? localize(l.due + " due", l.due + " 道到期")
      : l.gaps
        ? localize("Review tomorrow", "明日回看")
        : "";
  return (
    <aside>
      <section className="check-register">
        <div className="check-row">
          <h3>
            <NotebookPen className="icon-tool" />
            {localize("By class", "按课自查")}
          </h3>
          <button className="text-action" onClick={bank}>
            {localize("Question bank", "题库记录")} ↗
          </button>
        </div>
        <div className="check-list row-list">
          {lessons.map((l) => (
            <button
              key={l.version}
              disabled={busy}
              aria-current={lesson.version === l.version}
              onClick={() => choose(l.version)}
            >
              <span className="check-ellipsis">
                <b className="row-title">
                  {day(l)}　{l.topics.slice(0, 2).map(name).join(" · ")}
                </b>
                <small>
                  {localize("Done ", "已做 ")}
                  {l.done} / {l.total}
                  {localize("", " 题")}
                  {status(l) && " · " + status(l)}
                </small>
              </span>
              {lesson.version === l.version ? (
                <Check className="icon-tool" />
              ) : (
                <ChevronRight className="icon-tool" />
              )}
            </button>
          ))}
        </div>
      </section>
      <section className="check-note">
        <h3>
          {topic ? (
            <>
              <Network className="icon-tool" />
              Knowledge
            </>
          ) : (
            <>
              <Pencil className="icon-tool" />
              {localize("Quick check", "课后小测")}
            </>
          )}
        </h3>
        {topic ? (
          <>
            <button
              className="text-action check-ellipsis"
              onClick={() => progress(topic)}
            >
              {name(topic)} ↗
            </button>
            <CheckLevels levels={topic.levels} />
            {lesson.gaps > 0 && (
              <p>
                {localize("Short review tomorrow.", "已安排一次简短回看。")}
              </p>
            )}
          </>
        ) : (
          <>
            <p>
              {interest
                ? localize(
                    "Topics you asked about in Office Hours come first. Questions don’t change progress.",
                    "多次追问的概念优先练。提问本身不改变掌握进度。",
                  )
                : localize(
                    "If two ideas get mixed up, their contrast comes next when available.",
                    "选错后，优先把能帮你区分两个概念的题提前。能用已有题，就不加题。",
                  )}
            </p>
            <Link to="/exam">
              {localize("Application in Exam Prep", "去 Exam Prep 练灵活应用")}{" "}
              ↗
            </Link>
          </>
        )}
        {filling && (
          <Feedback as="p">
            {t("Adding variants… Keep practicing.", "补题中，可以继续练习。")}
          </Feedback>
        )}
      </section>
    </aside>
  );
}
