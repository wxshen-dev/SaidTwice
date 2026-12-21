import { Input } from "../../shared/ui/design/Fields";
import { useLanguage } from "../../shared/ui/Language";
import { Link } from "react-router";
import type { PlanItem, StudyPlan } from "../../shared/api";

export function StudyPlanPanel({
  plan,
  budget,
  onBudget,
  onGenerate,
  onStatus,
  busy,
}: {
  plan: StudyPlan | null;
  budget: number;
  onBudget: (minutes: number) => void;
  onGenerate: () => Promise<void>;
  onStatus: (item: PlanItem, status: PlanItem["status"]) => Promise<void>;
  busy: boolean;
}) {
  const { t } = useLanguage();

  return (
    <section className="panel exam-plan">
      <div className="exam-plan-head">
        <h3>{t("Study plan", "复习计划")}</h3>
        <button className="button compact" onClick={() => void onGenerate()} disabled={busy}>
          {busy
            ? t("Planning…", "规划中…")
            : plan
              ? t("Regenerate", "重新生成")
              : t("Generate plan", "生成计划")}
        </button>
      </div>
      <div className="exam-budget">
        <label htmlFor="exam-budget">{t("Available time", "可用时间")}</label>
        <div className="exam-budget-value">
          <Input
            aria-label={t("Available minutes", "可用分钟数")}
            type="number"
            min="60"
            max="600"
            step="15"
            value={budget}
            onChange={(event) => {
              const minutes = Number(event.target.value);
              if (minutes >= 60 && minutes <= 600) onBudget(minutes);
            }}
          />
          <span>min</span>
        </div>
      </div>
      <input
        id="exam-budget"
        type="range"
        min="60"
        max="600"
        step="15"
        value={budget}
        onChange={(event) => onBudget(Number(event.target.value))}
      />
      <div className="exam-budget-scale">
        <span>{t("1 hour", "1 小时")}</span>
        <span>{t("10 hours", "10 小时")}</span>
      </div>
      {plan?.items.length ? (
        <ol className="exam-plan-items">
          {plan.items.map((item) => (
            <li key={item.id} className={item.status}>
              <div className="exam-plan-item-top">
                <strong>{item.title}</strong>
                <span>{item.estimated_minutes} min</span>
              </div>
              <p>
                {item.task_kind === "confirm_scope"
                  ? t("Confirm scope", "确认范围")
                  : t("Diagnostic", "诊断")}{" "}
                · {item.reason}
              </p>
              <div className="exam-actions">
                <Link
                  to={
                    item.task_kind === "confirm_scope"
                      ? `/exam?assessment=${plan.assessment_id}&concept=${item.concept_id}`
                      : `/knowledge/recall?concept=${item.concept_id}`
                  }
                >
                  {item.task_kind === "confirm_scope"
                    ? t("Check scope", "检查范围")
                    : t("Start", "开始")}{" "}
                  →
                </Link>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    void onStatus(
                      item,
                      item.status === "completed" ? "pending" : "completed",
                    )
                  }
                >
                  {item.status === "completed"
                    ? t("Undo complete", "撤销完成")
                    : t("Complete", "完成")}
                </button>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    void onStatus(
                      item,
                      item.status === "skipped" ? "pending" : "skipped",
                    )
                  }
                >
                  {item.status === "skipped"
                    ? t("Undo skip", "撤销跳过")
                    : t("Skip", "跳过")}
                </button>
              </div>
            </li>
          ))}
        </ol>
      ) : plan ? (
        <p className="source-note">
          {t(
            "No remaining tasks fit this scope and budget.",
            "当前范围与时间内没有可安排的剩余任务。",
          )}
        </p>
      ) : null}
      {plan && (
        <p className="source-note">
          {t("Scheduled", "已安排")} {plan.scheduled_minutes}/
          {plan.budget_minutes} {t("min", "分钟")} · {plan.remaining_minutes}{" "}
          {t("min left", "分钟剩余")}
        </p>
      )}
    </section>
  );
}
