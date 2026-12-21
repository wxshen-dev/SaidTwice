import { FullName } from "../../shared/ui/FullName";
import { usePageTurn } from "../../shared/ui/usePageTurn";
import { Link } from "react-router";
import type { Levels } from "../../shared/api/checks";
import { CheckLevels } from "../../shared/ui/CheckLevels";
import { ArrowLeft, ArrowRight, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import type { Graph, GraphNode, GraphRoute, Concept } from "../../shared/api";
import { useMapText } from "../../shared/ui/MapLanguage";
import { StudyText, useLanguage } from "../../shared/ui/Language";
import { StudyExplanation } from "../../shared/ui/StudyExplanation";
import { Originals, reviewDepth } from "./ReviewPanel";
import { Depth, GuideLesson, useDepthLabels } from "./StudyGuide";
import { countReviewWeeks, linkedNodes, useWeekName } from "./WeekScope";

export function WeeklyDetail({
  course,
  levels,
  graph,
  courseGraph,
  root,
  node,
  detail,
  day,
  backDay,
  back,
  visit,
  inspect,
  route,
}: {
  course: number;
  levels?: Levels;
  graph: Graph;
  courseGraph: Graph;
  root: GraphNode;
  node: GraphNode;
  detail: Concept | null;
  day: string;
  backDay?: string;
  back: () => void;
  visit: (day: string, id: number) => void;
  inspect: (id: number) => void;
  route?: GraphRoute;
}) {
  const { t } = useLanguage();
  const info = detail?.id === node.id ? detail : null;
  const { label, prose } = useMapText(info?.translations);
  const names = useDepthLabels(),
    depth = reviewDepth(node);
  const guide = node.guide?.depth === depth ? node.guide : null;
  const weeks = graph.weeks ?? [],
    name = useWeekName(weeks, countReviewWeeks(courseGraph));
  const links = linkedNodes(root.id, graph);
  const connection = links.find((x) => x.node.id === node.id)?.edge;

  const others = weeks
    .filter((w) => w.day !== day && w.ids.includes(node.id))
    .map((w) => ({ day: w.day, id: node.id, title: node.title }));
  if (day && !node.review_scope)
    others.unshift({ day: "", id: node.id, title: node.title });
  for (const link of courseGraph.review_links ?? []) {
    const id =
      link.source_id === node.id
        ? link.target_id
        : link.target_id === node.id
          ? link.source_id
          : null;
    if (!id) continue;
    const target = courseGraph.nodes.find((n) => n.id === id);
    if (target?.review_scope)
      others.push({
        day: target.review_scope,
        id: target.id,
        title: target.title,
      });
  }
  others.sort((a, b) => a.day.localeCompare(b.day));
  const step = route?.steps.findIndex((s) => s.concept_id === node.id) ?? -1;
  const pageTurn = usePageTurn(step);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (body.current) {
      body.current.scrollTop = 0;
      if (
        document.activeElement === document.body ||
        document.activeElement?.matches(".graph-node")
      )
        body.current.focus({ preventScroll: true });
    }
  }, [node.id, day]);
  return (
    <>
      <header>
        <button className="button compact quiet" onClick={back}>
          <ArrowLeft className="icon-tool" />
          {backDay === undefined
            ? t("Back to map", "返回全图")
            : t("Back to ", "返回") + name(backDay)}
        </button>
        {info && (
          <Originals key={node.id} course={course} node={node} detail={info} />
        )}
      </header>
      <div
        key={node.id}
        className={"week-reading " + pageTurn}
        ref={body}
        tabIndex={-1}
      >
        {route && step >= 0 ? (
          <section className="week-steps">
            <strong>{label(route.question || route.title)}</strong>
            <div>
              <button
                className="button compact quiet icon-only"
                disabled={!step}
                onClick={() => inspect(route.steps[step - 1].concept_id)}
                aria-label={t("Previous step", "上一步")}
              >
                <ArrowLeft className="icon-tool" />
              </button>
              {step + 1} / {route.steps.length}
              <button
                className="button compact quiet icon-only"
                disabled={step + 1 === route.steps.length}
                onClick={() => inspect(route.steps[step + 1].concept_id)}
                aria-label={t("Next step", "下一步")}
              >
                <ArrowRight className="icon-tool" />
              </button>
            </div>
            {route.steps[step].guidance && (
              <p>{prose(route.steps[step].guidance)}</p>
            )}
          </section>
        ) : (
          root.id !== node.id && (
            <button className="button compact quiet week-return" onClick={() => inspect(root.id)}>
              <ArrowLeft className="icon-inline" />
              <span>{label(root.title)}</span>
            </button>
          )
        )}
        <h2 data-depth={depth}>
          <FullName name={label(node.title)} />
        </h2>
        {guide ? (
          <Depth guide={guide} />
        ) : (
          depth !== "brief" && (
            <strong className="depth-name" data-depth={depth}>
              {names[depth]}
            </strong>
          )
        )}
        <p aria-live="polite">{prose(info?.summary ?? node.summary)}</p>
        {connection?.label && (
          <p className="relation-copy">{prose(connection.label)}</p>
        )}
        {guide &&
          guide.reason.en !== node.summary &&
          guide.reason.en !== info?.why_matters && (
            <p>
              <StudyText {...guide.reason} />
            </p>
          )}
        {info && (
          <>
            {info.why_matters && info.why_matters !== info.summary && (
              <p>{prose(info.why_matters)}</p>
            )}
            <StudyExplanation key={info.id} concept={info} tabs />
            {info.study_guide && (
              <GuideLesson key={"guide-" + info.id} guide={info.study_guide} />
            )}
          </>
        )}
        {levels && <CheckLevels levels={levels} />}
        <Link to={`/practice?concept=${node.id}`}>
          {t("Check this concept", "练习这个概念")} ↗
        </Link>
        {!!others.length && (
          <section className="lesson-links">
            <h3>{t("Related lessons", "跨周复习")}</h3>
            {others.map(({ day: d, id, title }) => (
              <button key={d + "/" + id} onClick={() => visit(d, id)}>
                <small>{name(d)}</small>
                <span>{label(title)}</span>
                <ChevronRight className="icon-inline" />
              </button>
            ))}
          </section>
        )}
        {!route && !!links.length && (
          <section className="lesson-links">
            <h3>
              {t("Connections", "关联知识点")} · {links.length}
            </h3>
            {links.map(({ node: other, edge }) => (
              <button
                key={edge.id}
                aria-pressed={node.id === other.id}
                onClick={() => inspect(other.id)}
              >
                {edge.source_id === root.id ? (
                  <ArrowRight className="icon-tool" />
                ) : (
                  <ArrowLeft className="icon-tool" />
                )}
                <span>
                  {label(other.title)}
                  {edge.label && (
                    <small>{label(edge.label, true).split(" · ")[0]}</small>
                  )}
                </span>
              </button>
            ))}
          </section>
        )}
      </div>
    </>
  );
}
