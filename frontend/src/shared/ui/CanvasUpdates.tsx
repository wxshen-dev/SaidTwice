import { LayerLink } from "./design/LayerLink";
import { useLayerClose } from "./dismiss";
import { Feedback } from "./design/Information";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Bell, ArrowUpRight } from "lucide-react";
import { api, type CanvasChange } from "../api";
import { useLanguage } from "./Language";
import { useCanvasActivity } from "./CanvasActivity";
import { StudyDialog } from "./StudyInputs";
import { FullName } from "./FullName";
import "./canvas-updates.css";

export function CanvasUpdates({
  course,
  labels,
}: {
  course?: number;
  labels?: Map<number, string>;
}) {
  const { activity } = useCanvasActivity();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [affected, setAffected] = useState<boolean | "error">(false);
  const revision = course ? activity?.courses?.[course] : null;
  useEffect(() => {
    if (!course || !revision) return;
    let live = true;
    api
      .updates(course)
      .then((data) => {
        if (live) setAffected(data.items.length > 0);
      })
      .catch(() => {
        if (live) setAffected("error");
      });
    return () => {
      live = false;
    };
  }, [course, revision]);
  const count = activity?.unread ?? 0;
  const warning =
    !course && (activity?.state === "paused" || !!activity?.failed);
  if (!open && !warning && !(course ? affected : count)) return null;
  return (
    <div className="canvas-updates">
      {!!(course ? affected : count) && (
        <button className="text-action" onClick={() => setOpen(true)}>
          <Bell className="icon-inline" />
          {affected === "error"
            ? t("Retry checking sources", "重新检查引用资料")
            : course
              ? t("Review source changes", "查看引用资料变化")
              : t(
                  count + (count === 1 ? " course update" : " course updates"),
                  count + " 条课程更新",
                )}
        </button>
      )}
      {warning && (
        <Link to="/settings#canvas">
          {activity?.state === "paused"
            ? t("Auto-sync paused", "自动同步已暂停")
            : t("Sync retry pending", "同步等待重试")}
        </Link>
      )}
      {open && (
        <Recent
          course={course}
          labels={labels}
          close={() => setOpen(false)}
          onEmpty={() => setAffected(false)}
        />
      )}
    </div>
  );
}

function Recent({
  course,
  labels,
  close,
  onEmpty,
}: {
  course?: number;
  labels?: Map<number, string>;
  close: () => void;
  onEmpty: () => void;
}) {
  const { refresh } = useCanvasActivity();
  const { t } = useLanguage();
  const [page, setPage] = useState<{ items: CanvasChange[]; more: boolean }>();
  const [failed, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cursor, setCursor] = useState<number>();
  const [request, reload] = useState(0);
  const format = new Intl.DateTimeFormat(t("en-US", "zh-CN"), {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const when = (time: string | null) =>
    time ? format.format(new Date(time)) : t("No due date", "无截止日期");
  const names: Record<string, string> = {
    added: t("Added", "新增"),
    content: t("Content revised", "正文或文件已更新"),
    cleared: t("Text cleared", "正文已清空"),
    renamed: t("Renamed", "名称变化"),
    attachments: t("Attachments changed", "附件变化"),
    image: t("Image replaced", "插图已替换"),
    rubric: t("Rubric changed", "评分细则变化"),
    assessment: t("Assessment record updated", "考核记录已更新"),
    requirements: t("Requirements changed", "作业要求变化"),
    deadline: t("Due date changed", "截止日期变化"),
  };
  useEffect(() => {
    let live = true;
    fail(false);
    setPage(undefined);
    api
      .updates(course, cursor)
      .then((data) => {
        if (live) setPage(data);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [course, cursor, request]);
  const layer = useLayerClose(close);
  async function read() {
    if (!page) return;
    fail(false);
    setBusy(true);
    try {
      await api.readUpdates(
        page.items.map((item) => item.id),
        course,
      );
      refresh();
      if (page.more || cursor) {
        setCursor(undefined);
        reload((n) => n + 1);
      } else {
        await layer.finish(() => {
          if (course) onEmpty();
          close();
        });
      }
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <StudyDialog
      ref={layer.ref}
      busy={busy}
      title={
        course
          ? t("Changed sources", "引用资料变化")
          : t("Recent updates", "最近更新")
      }
      onClose={close}
    >
      <p>
        {course
          ? t(
              "These sources are cited by your map or professor report. Your saved analysis is unchanged.",
              "知识地图或教授报告引用了以下资料。已有分析保留原样。",
            )
          : t(
              "Compared with your last saved copy. Times show when changes were detected.",
              "与上次保存的版本比较。时间为本机发现变化的时间。",
            )}
      </p>
      {!page && !failed && (
        <Feedback as="p" tone="loading">{t("Loading changes…", "正在读取变化…")}</Feedback>
      )}
      {failed && (
        <Feedback as="p" tone="error">
          {t("Couldn’t update the list.", "无法更新列表。")}{" "}
          <button className="button" onClick={() => reload((n) => n + 1)}>
            {t("Retry", "重试")}
          </button>
        </Feedback>
      )}
      {page && (
        <>
          {!page.items.length && (
            <p>{t("You're caught up.", "没有未读更新。")}</p>
          )}
          <div className="canvas-changes" key={cursor}>
            {page.items.map((row) => {
              const target = new URLSearchParams({
                course: String(row.course_id),
              });
              if (row.material_id)
                target.set("material", String(row.material_id));
              else if (row.resource_type === "assignments")
                target.set("view", "work");
              const title = row.title.trim();
              return (
                <article key={row.id}>
                  <div className="change-info">
                    <small>
                      {!course &&
                        (labels?.get(row.course_id) ?? "#" + row.course_id) +
                          " · "}
                      {when(row.created_at)}
                    </small>
                    <FullName
                      name={title}
                      display={
                        title.length > 50
                          ? title.slice(0, 34) + "…" + title.slice(-12)
                          : title
                      }
                    />
                    <div>
                      {row.changes.map((flag) => names[flag]).join(" · ")}
                    </div>
                    {row.changes.includes("deadline") && (
                      <div className="change-dates">
                        <span>{when(row.old_due)}</span>
                        <span>→ {when(row.new_due)}</span>
                      </div>
                    )}
                  </div>
                  <LayerLink
                    to={"/materials?" + target}
                    aria-label={t("Open material", "打开资料") + " · " + title}
                  >
                    {t("Open", "查看")}
                    <ArrowUpRight className="icon-inline" />
                  </LayerLink>
                </article>
              );
            })}
          </div>
          <footer className="study-row">
            {cursor && (
              <button className="button" disabled={busy} onClick={() => setCursor(undefined)}>
                {t("Latest", "最新")}
              </button>
            )}
            {page.more && (
              <button
                className="button"
                disabled={busy}
                onClick={() => setCursor(page.items.at(-1)?.id)}
              >
                {t("Older", "更早")}
              </button>
            )}
            {!!page.items.length && (
              <button
                className="button primary"
                disabled={busy}
                onClick={() => void read()}
              >
                {course
                  ? t("Reviewed", "已核对")
                  : t("Mark as read", "标为已读")}{" "}
                ({page.items.length})
              </button>
            )}
          </footer>
        </>
      )}
    </StudyDialog>
  );
}
