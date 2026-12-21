import { PaperPopover } from "../../shared/ui/design/PaperPopover";
import { Badge } from "../../shared/ui/design/Information";
import { materialTone } from "./materialTone";
import { useMaterialLabel } from "./materialLanguage";
import { useLanguage } from "../../shared/ui/Language";
import { useId } from "react";
import { Info, X } from "lucide-react";
import type { LibrarySource } from "../../shared/api";

export const methods: Record<string, string> = {
  online_upload: "Upload",
  online_text_entry: "Text entry",
  online_url: "Website URL",
  media_recording: "Media",
  student_annotation: "Annotation",
  discussion_topic: "Discussion",
  online_quiz: "Quiz",
  external_tool: "External tool",
  on_paper: "On paper",
  basic_lti_launch: "LTI launch",
};
const labels = {
  submitted: "Submitted",
  graded: "Graded",
  no_online: "",
  optional: "Optional",
  graded_only: "Grade recorded",
  check: "Check instructions",
  missing: "Missing",
  unsubmitted: "Unsubmitted",
  excused: "Excused",
};

export const activities = {
  reading: "Reading",
  class: "In class",
  preparation: "Preparation",
  appointment: "Appointment",
  activity: "Course activity",
  discussion: "Discussion",
  quiz: "Quiz",
  assignment: "Assignment",
};

function activityName(item: LibrarySource) {
  return item.activity_kind ? activities[item.activity_kind] : item.category;
}

function methodLabel(item: LibrarySource) {
  if (
    item.submission_state === "no_online" ||
    item.submission_state === "excused" ||
    item.submission_state === "graded_only" ||
    item.submission_rule === "review"
  )
    return "";
  return [
    ...new Set(item.submission_types?.map((m) => methods[m]).filter(Boolean)),
  ].join(" or ");
}

function hasGrade(item: LibrarySource) {
  return (
    item.grade_recorded &&
    item.grading_type !== "not_graded" &&
    item.grading_note !== "not_scored" &&
    !item.submission_types?.includes("not_graded")
  );
}

function stateLabel(item: LibrarySource) {
  const state = item.submission_state;
  if (!state) return "";
  if (state === "no_online") return hasGrade(item) ? "Grade recorded" : "";
  if (state === "graded" && !hasGrade(item)) return "Submitted";
  if (state === "graded_only" && !hasGrade(item)) return "Check instructions";
  return labels[state];
}

function date(value: string, full = false, compact = false, locale = "en-US") {
  return new Date(value).toLocaleString(locale, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(compact ? { hourCycle: "h23" as const } : {}),
    ...(full || new Date(value).getFullYear() !== new Date().getFullYear()
      ? { year: "numeric" }
      : {}),
    ...(full ? { timeZoneName: "short" } : {}),
  });
}

function dateLabel(item: LibrarySource) {
  if (item.submission_state !== "no_online") return "Due";
  if (item.activity_kind === "reading") return "Read by";
  if (item.activity_kind === "preparation") return "Prepare by";
  return "Canvas due";
}

export function activitySummary(
  item: LibrarySource,
  group?: string,
  purpose?: string | null,
  local: (name: string) => string = (name) => name,
  locale = "en-US",
) {
  const plain = item.submission_state === "no_online";
  const when = item.due_at
    ? local(dateLabel(item)) + " " + date(item.due_at, false, false, locale)
    : "";
  if (purpose) return [when, purpose].filter(Boolean).join(" · ");
  if (
    when &&
    plain &&
    (item.activity_kind === "reading" || item.activity_kind === "preparation")
  )
    return when;
  const action =
    item.activity_kind === "appointment"
      ? "Arrange meeting"
      : activityName(item);
  if (
    when &&
    ((group === item.category &&
      plain &&
      item.activity_kind !== "appointment") ||
      (item.submission_state === "graded_only" && group === "Grade recorded"))
  )
    return when;
  const parts = plain
    ? [local(action), when]
    : [when, local(methodLabel(item) || action)];
  return parts.filter(Boolean).join(" \u00b7 ");
}

export function SubmissionBadge({
  source,
  group,
}: {
  source: LibrarySource;
  group?: string;
}) {
  const local = useMaterialLabel();
  const label = stateLabel(source);
  return label && label !== group ? (
    <Badge
      tone={materialTone(source.submission_state)}
      className={"submission-badge " + source.submission_state}
    >
      {local(label)}
    </Badge>
  ) : null;
}

function Stamp({ label, value }: { label: string; value: string }) {
  const { t } = useLanguage();

  const locale = t("en-US", "zh-CN");
  const full = label + " " + date(value, true, false, locale);
  return (
    <time dateTime={value} title={full} aria-label={full}>
      <span className="stamp-full">
        {label} {date(value, false, false, locale)}
      </span>
      <span className="stamp-short">
        {label === "Submitted" ? t("Sent", "已发送") : label}{" "}
        {date(value, false, true, locale)}
      </span>
    </time>
  );
}

function InstructionSource({ quote }: { quote: string }) {
  const { t } = useLanguage();

  const id = useId();
  return (
    <>
      <button
        className="button compact icon-only quiet instruction-source"
        aria-label={t("Show course instructions", "显示课程要求")}
        popoverTarget={id}
        title={t("View course instructions", "查看课程要求")}
      >
        <Info className="icon-inline" />
      </button>
      <PaperPopover
        variant="name"
        className="instruction-quote"
        role="group"
        aria-label={t("Canvas instructions", "Canvas 要求")}
        id={id}
      >
        <button
          className="button compact icon-only quiet"
          popoverTarget={id}
          popoverTargetAction="hide"
          aria-label={t("Close course instructions", "关闭课程要求")}
        >
          <X className="icon-tool" />
        </button>
        <strong>{t("Canvas instructions", "Canvas 要求")}</strong>
        <blockquote>{quote}</blockquote>
      </PaperPopover>
    </>
  );
}

function gradingContext(source: LibrarySource) {
  if (source.grading_note === "not_scored") return "Not for points";
  if (source.grading_note === "excluded") return "Excluded from final grade";
  if (
    source.grading_type === "not_graded" ||
    source.submission_types?.includes("not_graded")
  )
    return "";
  const points = source.points_possible;
  if (source.submission_state === "no_online")
    return points != null && points > 0 ? points + " pts possible" : "";
  return !hasGrade(source) && source.grading_type === "pass_fail"
    ? "Pass / fail"
    : "";
}

export function SubmissionDetails({ source }: { source: LibrarySource }) {
  const { t } = useLanguage();

  const local = useMaterialLabel();
  const state = source.submission_state;
  if (!state || !source.checked_at) return null;
  const method = methodLabel(source);
  const plain = state === "no_online";
  const note = gradingContext(source);
  const submitted = source.submitted_at && stateLabel(source) === "Submitted";
  const activity =
    (plain &&
      (!source.due_at ||
        !["reading", "preparation"].includes(source.activity_kind ?? ""))) ||
    state === "graded_only";
  return (
    <section
      className="submission-detail"
      aria-label={t("Canvas activity", "Canvas 活动")}
    >
      {activity && (
        <strong>
          {source.activity_kind === "appointment"
            ? t("Arrange a meeting", "安排会面")
            : local(activityName(source))}
        </strong>
      )}
      {submitted && source.submitted_at ? (
        <Badge tone="success" className="submission-badge submitted">
          <Stamp label={t("Submitted", "已提交")} value={source.submitted_at} />
        </Badge>
      ) : (
        <SubmissionBadge source={source} />
      )}
      {source.submission_rule === "no_upload" && (
        <span>{t("No upload needed", "无需上传")}</span>
      )}
      {source.submission_rule === "required" && !method && (
        <span>{t("Submission required", "需要提交")}</span>
      )}
      {source.submission_rule === "optional" && state !== "optional" && (
        <span>{t("Optional", "可选")}</span>
      )}
      {method && (
        <strong>
          {local(method)}
          {source.submission_rule === "required" && t(" required", "（必需）")}
        </strong>
      )}
      {source.submission_locked && <span>{t("Locked", "已锁定")}</span>}
      {source.submission_late && <span>{t("Late", "迟交")}</span>}
      {source.due_at && (
        <Stamp label={local(dateLabel(source))} value={source.due_at} />
      )}
      {source.submitted_at && !submitted && (
        <Stamp label={t("Submitted", "已提交")} value={source.submitted_at} />
      )}
      {(note || source.instruction_excerpt) && (
        <div className="grading-context">
          {local(note)}
          {source.instruction_excerpt && (
            <InstructionSource quote={source.instruction_excerpt} />
          )}
        </div>
      )}
    </section>
  );
}
