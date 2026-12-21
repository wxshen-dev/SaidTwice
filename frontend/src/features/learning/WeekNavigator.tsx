import { useLanguage } from "../../shared/ui/Language";
import { ChevronLeft, ChevronRight } from "lucide-react";

function weekRange(start: string, locale: string) {
  const monday = new Date(start + "T00:00:00");
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const year = new Date().getFullYear();
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year:
      monday.getFullYear() !== sunday.getFullYear()
        ? "2-digit"
        : monday.getFullYear() !== year
          ? "numeric"
          : undefined,
  }).formatRange(monday, sunday);
}

export function WeekNavigator({
  start,
  offset,
  move,
}: {
  start: string;
  offset: number;
  move: (offset: number) => void;
}) {
  const { t } = useLanguage();

  return (
    <div
      className="week-navigation"
      role="group"
      aria-label={t("Week navigation", "周次导航")}
    >
      <button
        className="button icon-only quiet"
        aria-label={t("Previous week", "上一周")}
        title={t("Previous week", "上一周")}
        disabled={offset <= -5200}
        onClick={() => move(offset - 1)}
      >
        <ChevronLeft className="icon-tool" />
      </button>
      <strong aria-live="polite" aria-atomic="true">
        <span key={start} className="motion-fade">
          {weekRange(start, t("en-US", "zh-CN"))}
        </span>
      </strong>
      <button
        className="button icon-only quiet"
        aria-label={t("Next week", "下一周")}
        title={t("Next week", "下一周")}
        disabled={offset >= 5200}
        onClick={() => move(offset + 1)}
      >
        <ChevronRight className="icon-tool" />
      </button>
      <button
        className="button week-today"
        aria-label={t("Back to this week", "回到本周")}
        title={t("Back to this week", "回到本周")}
        disabled={offset === 0}
        onClick={() => move(0)}
      >
        {t("Today", "今天")}
      </button>
    </div>
  );
}
