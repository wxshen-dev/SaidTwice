import { LayerLink } from "../../shared/ui/design/LayerLink";
import { dismiss } from "../../shared/ui/dismiss";
import { BookOpen, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { Concept, GraphNode } from "../../shared/api";
import { StudyDialog } from "../../shared/ui/StudyInputs";
import { Locator } from "../../shared/ui/Locator";
import { StudyText, useLanguage } from "../../shared/ui/Language";
import { useMapText } from "../../shared/ui/MapLanguage";
import { ExtraSources } from "./MapBuilder";
import { Depth, useDepthLabels } from "./StudyGuide";
import { evidenceFor } from "./CourseEvidence";

export function reviewDepth(node: GraphNode) {
  const tag = evidenceFor(node);
  if (node.assessment_scope !== "out" && (tag === "E3" || tag === "exam"))
    return "exam";
  if (tag === "E2") return "core";
  if (node.guide)
    return node.guide.depth === "exam" ? "core" : node.guide.depth;
  return tag === "discussion" || tag === "rubric" ? "core" : "brief";
}

function Quote({ node }: { node: GraphNode }) {
  const { t } = useLanguage();
  const s = node.signal;
  if (!s) return null;
  return (
    <section className="review-quote">
      <small>
        {s.verification === "verified"
          ? t("Verified", "已核实")
          : t("Unverified", "未经核实")}
        {s.timestamp ? " · " + s.timestamp : ""}
      </small>
      <p>{s.quote}</p>
      <LayerLink
        to={
          "/materials?material=" +
          s.material_id +
          "&passage=" +
          s.passage_id +
          "&locator=" +
          s.locator_index
        }
      >
        {s.source_title} ↗
      </LayerLink>
    </section>
  );
}
export function Originals({
  course,
  detail,
  node,
}: {
  course: number;
  detail: Concept;
  node: GraphNode;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="button compact original-trigger"
        onClick={() => setOpen(true)}
      >
        <BookOpen className="icon-inline" />
        {t("Sources", "原文")}
      </button>
      {open && (
        <StudyDialog
          title={t("Sources", "原文")}
          onClose={() => setOpen(false)}
        >
          <div className="original-copy">
            <Quote node={node} />
            {detail.source_title !== node.signal?.source_title && (
              <strong>{detail.source_title}</strong>
            )}
            <div className="review-actions">
              <LayerLink
                to={`/materials?material=${detail.material_id}&passage=${detail.source_passage_id}&locator=${detail.locator_index}`}
              >
                <Locator
                  kind={detail.locator_kind}
                  index={detail.locator_index}
                />{" "}
                · {t("View in context", "查看上下文")} ↗
              </LayerLink>
              <a
                href={`/api/courses/${course}/materials/${detail.material_id}/original`}
                target="_blank"
                rel="noreferrer"
              >
                {t("Local file", "本地文件")} ↗
              </a>
            </div>
            {detail.source_text !== node.signal?.quote && (
              <p>{detail.source_text}</p>
            )}
            {detail.provenance === "accepted_candidate" && (
              <ExtraSources course={course} concept={detail.id} />
            )}
          </div>
        </StudyDialog>
      )}
    </>
  );
}

export function PriorityReview({
  nodes,
  open,
  close,
  mode,
}: {
  nodes: GraphNode[];
  open: (n: GraphNode) => void;
  close: () => void;
  mode: "exam" | "core";
}) {
  const { label, prose } = useMapText(),
    { t } = useLanguage(),
    names = useDepthLabels();
  const [source, setSource] = useState<GraphNode | null>(null);
  return (
    <StudyDialog title={names[mode]} onClose={close}>
      <div className="review-scroll">
        {nodes
          .filter((n) => reviewDepth(n) === mode)
          .map((n) => (
            <article key={n.id}>
              <div className="review-title">
                <strong>{label(n.title)}</strong>
                {n.guide && mode === "core" && n.guide.depth === "core" && (
                  <Depth guide={n.guide} />
                )}
              </div>
              <p>
                {n.guide && n.guide.depth === mode ? (
                  <StudyText {...n.guide.reason} />
                ) : (
                  prose(n.signal?.rationale || n.summary)
                )}
              </p>
              {n.signal?.title &&
                (n.signal.signal_type !== "exam_related" ||
                  mode === "exam") && (
                  <p className="review-prompt">{prose(n.signal.title)}</p>
                )}
              <div className="review-actions">
                <button
                  className="button primary"
                  onClick={(e) =>
                    dismiss(e.currentTarget.closest("dialog"), () => open(n))
                  }
                >
                  {t("Review concept", "复习概念")}{" "}
                  <ChevronRight className="icon-inline" />
                </button>
                {n.signal && (
                  <button className="button" onClick={() => setSource(n)}>
                    <BookOpen className="icon-inline" />
                    {t("Sources", "原文")}
                  </button>
                )}
              </div>
            </article>
          ))}
      </div>
      {source && (
        <StudyDialog
          title={t("Sources", "原文")}
          onClose={() => setSource(null)}
        >
          <div className="original-copy">
            <strong>{label(source.title)}</strong>
            <Quote node={source} />
          </div>
        </StudyDialog>
      )}
    </StudyDialog>
  );
}
