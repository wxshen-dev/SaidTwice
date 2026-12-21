import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  PencilLine,
  Quote,
  History,
  Network,
} from "lucide-react";
import type { Course, DisplayLanguage } from "../../shared/api";
import {
  insights,
  type Facet,
  type Insight,
  type InsightDetail,
  type Review,
} from "../../shared/api/insights";
import { StudyDialog } from "../../shared/ui/StudyInputs";
import { StudyText, useLanguage } from "../../shared/ui/Language";
import { SourceNotes, PersonalReview, Changes } from "./InsightSheets";
import { CourseOverview, useFacets } from "./CourseOverview";
import "./insights.css";

type Context = { course: Course; onConcept: (id: number) => void };
export function ProfessorInsights({
  course,
  open,
  show,
  onConcept,
}: Context & { open: boolean; show: (value: boolean) => void }) {
  const { t } = useLanguage();
  const title = t("Professor Insights", "教授教学分析");
  return (
    <>
      <button
        className="button insights-trigger"
        onClick={() => show(true)}
        aria-haspopup="dialog"
      >
        <BookOpenCheck aria-hidden />
        {title}
      </button>
      {open &&
        createPortal(
          <StudyDialog title={title} onClose={() => show(false)}>
            <Notebook course={course} onConcept={onConcept} />
          </StudyDialog>,
          document.body,
        )}
    </>
  );
}

function Notebook({ course, onConcept }: Context) {
  const { t, language, change, saving } = useLanguage();
  return (
    <div className="insight-book">
      <div className="insight-tools">
        <span title={course.name}>
          {[course.code || course.name, course.instructor, course.term]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <select
          aria-label={t("Language", "语言")}
          value={language}
          disabled={saving}
          onChange={(e) => change(e.target.value as DisplayLanguage)}
        >
          <option value="en">English</option>
          <option value="bilingual">EN + 中</option>
          <option value="zh">中文</option>
        </select>
      </div>
      <CourseOverview course={course.id}>
        <TopicNotes course={course} onConcept={onConcept} />
      </CourseOverview>
    </div>
  );
}

function TopicNotes({ course, onConcept }: Context) {
  const { t, language } = useLanguage();
  const [search, query] = useState("");
  const [facet, filter] = useState("");
  const [offset, page] = useState(0);
  const [selected, select] = useState<number>();
  const [list, setList] = useState<Awaited<ReturnType<typeof insights.list>>>();
  const [error, fail] = useState(false);
  const [reload, retry] = useState(0);
  const labels: Record<Facet, string> = useFacets();
  useEffect(() => {
    const controller = new AbortController();
    setList(undefined);
    fail(false);
    const timer = setTimeout(
      () => {
        insights
          .list(course.id, facet, search, offset, controller.signal)
          .then((data) => {
            if (!controller.signal.aborted) setList(data);
          })
          .catch(() => {
            if (!controller.signal.aborted) fail(true);
          });
      },
      search ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [course.id, facet, search, offset, reload]);
  const chosen = list?.items.find((i) => i.id === selected) ?? list?.items[0];
  const label = (item: Insight) =>
    language === "zh" ? item.title.zh : item.title.en;
  function saved(id: number, review: Review) {
    setList(
      (old) =>
        old && {
          ...old,
          items: old.items.map((i) =>
            i.id === id ? { ...i, decision: review.decision } : i,
          ),
        },
    );
  }
  function turn(next: number) {
    page(next);
    select(undefined);
  }
  return (
    <div className="insight-layout">
      <nav aria-label={t("Learning expectations", "学习要求")}>
        <select
          aria-label={t("Area", "分析角度")}
          value={facet}
          onChange={(e) => {
            filter(e.target.value);
            turn(0);
          }}
        >
          <option value="">{t("All insights", "全部分析")}</option>
          {Object.entries(labels).map(([key, text]) => (
            <option value={key} key={key}>
              {text}
            </option>
          ))}
        </select>
        <input
          type="search"
          placeholder={t("Search insights", "搜索教学分析")}
          aria-label={t("Search insights", "搜索教学分析")}
          maxLength={240}
          value={search}
          onChange={(e) => {
            query(e.target.value);
            turn(0);
          }}
        />
        {chosen && list && (
          <>
            <div className="insight-index">
              {list.items.map((item) => (
                <button
                  key={item.id}
                  aria-pressed={chosen.id === item.id}
                  title={label(item)}
                  onClick={() => select(item.id)}
                >
                  <small>
                    {labels[item.facet]}{" "}
                    {item.decision === "disputed"
                      ? t("· Disputed", "· 有异议")
                      : item.decision === "useful"
                        ? t("· Useful", "· 有帮助")
                        : item.changed
                          ? t("· Updated", "· 有变化")
                          : ""}
                  </small>
                  <strong>{label(item)}</strong>
                </button>
              ))}
            </div>
            <select
              className="insight-mobile"
              aria-label={t("Topic", "主题")}
              value={chosen.id}
              onChange={(e) => select(Number(e.target.value))}
            >
              {list.items.map((item, i) => (
                <option value={item.id} key={item.id}>
                  {offset + i + 1} · {label(item)}
                </option>
              ))}
            </select>
          </>
        )}
        {(offset > 0 || list?.more) && (
          <div className="study-row">
            <button
              className="button icon-only quiet"
              disabled={!offset}
              onClick={() => turn(offset - 100)}
              aria-label={t("Previous page", "上一页")}
            >
              <ChevronLeft size={16} />
            </button>
            {offset + 1}–{offset + (list?.items.length ?? 0)}
            <button
              className="button icon-only quiet"
              disabled={!list?.more}
              onClick={() => turn(offset + 100)}
              aria-label={t("Next page", "下一页")}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </nav>
      {error ? (
        <div role="alert">
          {t("Couldn’t load insights.", "未能读取教学分析。")}{" "}
          <button className="button" onClick={() => retry(reload + 1)}>
            {t("Retry", "重试")}
          </button>
        </div>
      ) : !list ? (
        <p role="status">{t("Reading your notes…", "正在读取分析…")}</p>
      ) : chosen ? (
        <Entry
          key={chosen.id}
          course={course}
          onConcept={onConcept}
          item={chosen}
          area={labels[chosen.facet]}
          onSaved={saved}
        />
      ) : (
        <div className="insight-empty">
          {search || facet ? (
            <>
              <h3>{t("No matching insights", "没有匹配的分析")}</h3>
              <button
                className="button"
                onClick={() => {
                  query("");
                  filter("");
                  turn(0);
                }}
              >
                {t("Clear filters", "清除筛选")}
              </button>
            </>
          ) : (
            <>
              <h3>{t("No topic notes saved yet", "这门课还没有主题笔记")}</h3>
              <p>
                {t(
                  "In Generate map, select class notes and assignment instructions. Review the evidence before adding the preview to Knowledge.",
                  "在「生成地图」中选择课堂记录和作业要求。先核对预览中的依据，再加入知识地图。",
                )}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Entry({
  course,
  item,
  onConcept,
  area,
  onSaved,
}: Context & {
  item: Insight;
  area: string;
  onSaved: (id: number, r: Review) => void;
}) {
  const { t } = useLanguage();
  const [detail, setDetail] = useState<InsightDetail>();
  const [error, fail] = useState(false);
  const [reload, retry] = useState(0);
  const [sheet, open] = useState<"sources" | "review" | "change">();
  const close = () => open(undefined);
  useEffect(() => {
    const controller = new AbortController();
    fail(false);
    insights
      .read(course.id, item.id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setDetail(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [course.id, item.id, reload]);
  const scope = {
    course: t("Course", "课程"),
    class: t("Class", "课堂"),
    assignment: t("Coursework", "作业"),
    exam: t("Exam", "考试"),
    historical: t("Past paper", "历史样卷"),
  }[item.scope];
  if (error)
    return (
      <div role="alert">
        {t("Couldn’t open this note.", "未能打开这条分析。")}{" "}
        <button className="button" onClick={() => retry(reload + 1)}>{t("Retry", "重试")}</button>
      </div>
    );
  if (!detail) return <p role="status">{t("Opening note…", "正在打开…")}</p>;
  return (
    <article
      className="insight-page motion-fade"
      aria-label={t("Teaching note", "教学笔记")}
      tabIndex={0}
    >
      <small>
        {area} · {scope} · {t("AI interpretation", "AI 解读")}
      </small>
      <h3>
        <StudyText {...detail.title} />
      </h3>
      {detail.decision === "disputed" && (
        <b className="insight-caution">
          {t("You flagged this interpretation.", "你对这条解读有异议。")}
        </b>
      )}
      {detail.citations.some((s) => !s.current) && (
        <p className="insight-caution">
          {t(
            "A source has changed. Recheck this note.",
            "部分来源已失效，请重新核对。",
          )}
        </p>
      )}
      <p>
        <StudyText {...detail.expectation} />
      </p>
      <h4>{t("Can you explain it?", "试着讲给同学听")}</h4>
      <p>
        <StudyText {...detail.check} />
      </p>
      <h4>{t("What the evidence supports", "学到哪一步")}</h4>
      <p>
        <StudyText {...detail.limit} />
      </p>
      {detail.note && (
        <div className="insight-own">
          <h4>{t("My correction", "我的补充")}</h4>
          <p>{detail.note}</p>
        </div>
      )}
      <div className="insight-links">
        <button className="button primary" onClick={() => open("sources")}>
          <Quote size={15} />
          {t("Sources", "查看依据")} ({detail.citations.length})
        </button>
        <button className="button" onClick={() => onConcept(item.concept_id)}>
          <Network size={15} />
          {t("On map", "定位知识点")}
        </button>
        <button className="button" onClick={() => open("review")}>
          <PencilLine size={15} />
          {t("Review", "补充或纠正")}
        </button>
        {detail.previous && (
          <button className="button" onClick={() => open("change")}>
            <History size={15} />
            {t("What changed", "查看变化")}
          </button>
        )}
      </div>
      <small>
        {t("Updated", "更新于")} {item.updated_at.slice(0, 10)}
      </small>
      {sheet === "sources" && (
        <SourceNotes
          course={course.id}
          sources={detail.citations}
          close={close}
        />
      )}
      {sheet === "change" && detail.previous && (
        <Changes current={detail} previous={detail.previous} close={close} />
      )}
      {sheet === "review" && (
        <PersonalReview
          course={course.id}
          id={item.id}
          detail={detail}
          close={close}
          saved={(r) => {
            setDetail({ ...detail, ...r });
            onSaved(item.id, r);
            close();
          }}
        />
      )}
    </article>
  );
}
