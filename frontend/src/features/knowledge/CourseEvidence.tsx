import type { GraphNode } from "../../shared/api";
import { useLanguage } from "../../shared/ui/Language";
import { useMapText } from "../../shared/ui/MapLanguage";

export function evidenceFor(node: GraphNode) {
  const s = node.signal;
  // Saved evidence is independent of importance, connectivity and scope.
  const level =
    s?.verification === "verified" && s.evidence_level > node.evidence_level
      ? s.evidence_level
      : node.evidence_level;
  if (level !== "E0") return level;
  if (!s) return "E0";
  if (s.signal_type === "answer_expectation") return "rubric";
  if (s.signal_type === "reading_based") return "reading";
  if (s.signal_type === "exam_related") return "exam";
  return "discussion";
}

export function useEvidenceLabels() {
  const { t } = useLanguage();
  return {
    E3: t("Exam mention", "提过考试"),
    E2: t("Class emphasis", "课堂重点"),
    E1: t("Reading", "阅读线索"),
    E0: t("No signal", "暂无线索"),
    exam: t("Exam lead", "考试线索"),
    discussion: t("Class lead", "课堂线索"),
    rubric: t("Criteria", "作答标准"),
    reading: t("Reading lead", "阅读推断"),
    in: t("In scope", "范围内"),
    out: t("Out of scope", "范围外"),
  };
}

export const evidenceStars = {
  E3: 3,
  E2: 2,
  E1: 1,
  exam: 3,
  discussion: 2,
  rubric: 0,
  reading: 1,
  E0: 0,
};

export function CourseEvidence({ node }: { node: GraphNode }) {
  const { t } = useLanguage();
  const { prose } = useMapText();
  const s = node.signal;
  if (!s) return null;
  const kind = {
    exam_related: t("Exam mention", "考试线索"),
    lecture_emphasis: t("Class question", "课堂提问"),
    reasoning_pattern: t("Discussion", "讨论思路"),
    answer_expectation: t("Answer criteria", "作答标准"),
    reading_based: t("Reading", "阅读推断"),
  }[s.signal_type];
  return (
    <section className="course-evidence">
      <div>
        {kind} ·{" "}
        {s.verification === "verified"
          ? t("Verified", "已核实")
          : t("Unverified", "待核实")}
      </div>
      <strong>{prose(s.title)}</strong>
      <p>{prose(s.rationale)}</p>
    </section>
  );
}
