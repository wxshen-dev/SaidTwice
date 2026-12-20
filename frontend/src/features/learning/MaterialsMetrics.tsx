import { useLanguage } from "../../shared/ui/Language";
import type { LibraryPage, CanvasSummary, CanvasSync } from "../../shared/api";

export function MaterialsMetrics({
  page,
  summary,
  work,
  progress,
  result,
}: {
  progress: React.ReactNode;
  result: CanvasSync | null;
  work: boolean;
  page: LibraryPage | null;
  summary: CanvasSummary | null;
}) {
  const { t } = useLanguage();

  const last = summary?.last_sync;
  if (!page) return <span>{t("Loading materials…", "加载资料中…")}</span>;
  const total = work ? page.work_count : page.total;
  const count = (
    <span className="library-count" aria-live="polite" aria-atomic="true">
      {page.matched === total
        ? total
        : `${page.matched} ${t("of", "/")} ${total}`}{" "}
      {t(
        work
          ? total === 1
            ? "activity"
            : "activities"
          : total === 1
            ? "item"
            : "items",
        "项",
      )}
    </span>
  );
  if (!summary?.linked) return <div className="library-sync">{count}</div>;
  const checked = page.work_checked_at
    ? t("Checked ", "已检查 ") +
      new Date(page.work_checked_at).toLocaleString(t("en-US", "zh-CN"), {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      })
    : null;
  const syncedAt = last && new Date(last.created_at);
  const date = syncedAt?.toLocaleDateString(t("en-US", "zh-CN"), {
    month: "short",
    day: "numeric",
    year:
      syncedAt.getFullYear() === new Date().getFullYear()
        ? undefined
        : "numeric",
  });
  return (
    <div className="library-sync">
      {count}
      {progress ? (
        <>· {progress}</>
      ) : work ? (
        <span>
          · {checked ?? t("Submissions not checked", "未检查提交情况")}
        </span>
      ) : !last ? (
        <span>{t("· Canvas not synced", "· 未同步 Canvas")}</span>
      ) : (
        <span>
          {t("· Last sync", "· 上次同步")} {date}
          {result && result.run_id === last.run_id && (
            <>
              {" "}
              · {result.elapsed_seconds.toFixed(1)} s
              {result.changed > 0 &&
                t(
                  " · " + result.changed + " new or revised",
                  " · 新增或修订 " + result.changed + " 项",
                )}
            </>
          )}
        </span>
      )}
    </div>
  );
}
