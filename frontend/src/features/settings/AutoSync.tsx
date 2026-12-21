import { useLayerClose } from "../../shared/ui/dismiss";
import { Feedback } from "../../shared/ui/design/Information";
import { Select } from "../../shared/ui/design/Fields";
import { useEffect, useState } from "react";
import { api, type AutoPolicy, type AutoPreferences } from "../../shared/api";
import { useCanvasActivity } from "../../shared/ui/CanvasActivity";
import { useLanguage } from "../../shared/ui/Language";
import { StudyDialog } from "../../shared/ui/StudyInputs";
import { FullName } from "../../shared/ui/FullName";
import { courseLabels } from "../../shared/ui/courseLabels";
import "./auto-sync.css";

export function AutoSync() {
  const { t } = useLanguage();
  const { activity, refresh, offline } = useCanvasActivity();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const enabled = activity?.state === "enabled";
  const paused = activity?.state === "paused";
  async function disable() {
    setBusy(true);
    setFailed(false);
    try {
      await api.autoConfigure(false, {});
      refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="settings-panel auto-sync" aria-labelledby="auto-title">
      <div className="auto-row">
        <h3 id="auto-title">{t("Canvas auto-sync", "Canvas 自动同步")}</h3>
        {(enabled || paused) && (
          <button
            className="button"
            disabled={busy}
            onClick={() => void disable()}
          >
            {t("Turn off", "关闭")}
          </button>
        )}
        <button
          className="button"
          disabled={busy || !activity}
          onClick={() => setOpen(true)}
        >
          {enabled
            ? t("Manage courses", "管理课程")
            : paused
              ? t("Authorize again", "重新授权")
              : t("Set up", "设置自动同步")}
        </button>
      </div>
      <Feedback as="p">
        {paused
          ? t(
              "Paused. Check the Canvas connection before authorizing again.",
              "已暂停。请核对 Canvas 连接后重新授权。",
            )
          : enabled
            ? t(
                "On · Runs while the local service is running.",
                "已开启 · 本机服务运行时自动检查。",
              )
            : activity
              ? t(
                  "Off · You can still sync manually.",
                  "已关闭 · 仍可手动同步。",
                )
              : t("Checking settings…", "正在读取设置…")}
        {enabled &&
          activity?.checked &&
          t(" Last checked ", " 最近检查 ") +
            new Date(activity.checked).toLocaleString(t("en-US", "zh-CN"), {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}
      </Feedback>
      {!!activity?.failed && (
        <Feedback as="p">
          {t("Some courses are waiting to retry.", "部分课程正在等待重试。")}
        </Feedback>
      )}
      {(offline || failed) && (
        <Feedback as="p" tone="error">
          {t("Couldn’t verify auto-sync settings.", "无法确认自动同步设置。")}{" "}
          <button
            className="button"
            onClick={() => {
              setFailed(false);
              refresh();
            }}
          >
            {t("Refresh", "刷新")}
          </button>
        </Feedback>
      )}
      {open && <Policies enabled={enabled} close={() => setOpen(false)} />}
    </section>
  );
}

function Policies({ enabled, close }: { enabled: boolean; close: () => void }) {
  const { t } = useLanguage();
  const { refresh } = useCanvasActivity();
  const [prefs, setPrefs] = useState<AutoPreferences>();
  const [policies, setPolicies] = useState<Record<number, AutoPolicy>>({});
  const [records, setRecords] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const periods = {
    current: t("Current", "当期"),
    recent: t("Recently ended", "刚结课"),
    past: t("Past", "往期"),
    upcoming: t("Starting soon", "即将开课"),
    future: t("Later term", "未来学期"),
    unknown: t("Dates unknown", "日期不明确"),
  };
  useEffect(() => {
    let live = true;
    setError(false);
    api
      .autoPreferences()
      .then((data) => {
        if (live) setPrefs(data);
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  const items = prefs?.items ?? [];
  const labels = courseLabels(items);
  const layer = useLayerClose(close);
  async function save() {
    setBusy(true);
    setError(false);
    try {
      await api.autoConfigure(true, policies, records);
      await layer.finish(() => {
        refresh();
        close();
      });
    } catch {
      setBusy(false);
      setError(true);
    }
  }
  return (
    <StudyDialog
      title={t("Canvas auto-sync", "Canvas 自动同步")}
      ref={layer.ref}
      busy={busy}
      onClose={close}
    >
      <div className="sync-policy">
        <p>
          {t(
            "Read-only while the local service runs. Personal records save released work, grades, feedback and supported files on this device. No AI calls.",
            "本机服务运行时只读同步。勾选后在本机保存已公布的答卷、成绩、批注和支持的附件。同步不调用 AI。",
          )}
        </p>
        <p>
          {t(
            "In term, checks run every 30 minutes for coursework and records, every 6 hours for materials and weekly for originals.",
            "学期内每 30 分钟核对课程动态和考核记录，每 6 小时检查资料，每周复核原件。",
          )}
        </p>
        <p>
          {t(
            "By term also checks daily for 30 days before and after term. New courses start without personal records.",
            "按学期同步还会在开课前、结课后各 30 天内每天检查。新课程默认不读取个人记录。",
          )}
        </p>
        {!prefs && !error && (
          <Feedback as="p" tone="loading">
            {t("Loading courses…", "读取课程中…")}
          </Feedback>
        )}
        {prefs && !items.length && (
          <p>{t("Link a Canvas course first.", "请先关联 Canvas 课程。")}</p>
        )}
        <div className="auto-list">
          {items.map((c) => {
            const label = labels.get(c.id)!;
            const policy = policies[c.id] ?? c.policy;
            const checked = policy !== "off" && (records[c.id] ?? c.records);
            const status = c.record_status;
            return (
              <div key={c.id} className="auto-course">
                <div>
                  <FullName
                    name={[c.code, c.name].filter(Boolean).join(" · ")}
                    display={label}
                  />
                  <small>
                    {periods[c.period]}
                    {c.retry_at && t(" · Retry pending", " · 等待重试")}
                  </small>
                </div>
                <Select
                  disabled={busy}
                  aria-label={label}
                  value={policy}
                  onChange={(e) =>
                    setPolicies({
                      ...policies,
                      [c.id]: e.target.value as AutoPolicy,
                    })
                  }
                >
                  <option value="term">{t("By term", "按学期")}</option>
                  <option value="always">{t("Always", "始终同步")}</option>
                  <option value="off">{t("Off", "不同步")}</option>
                </Select>
                <div className="record-option">
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy || policy === "off"}
                      aria-label={
                        t("Personal records", "个人考核记录") + " · " + label
                      }
                      onChange={(e) =>
                        setRecords({ ...records, [c.id]: e.target.checked })
                      }
                    />
                    {t("Personal records", "个人考核记录")}
                  </label>
                  {checked && status && (
                    <small>
                      {t(
                        `${status.count} checked`,
                        `已核对 ${status.count} 项`,
                      )}
                      {status.limited > 0 &&
                        t(
                          ` · ${status.limited} partial`,
                          ` · ${status.limited} 项不完整`,
                        )}
                    </small>
                  )}
                  {checked && c.records && !status && (
                    <small>{t("Awaiting first check", "等待首次核对")}</small>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {error && (
          <Feedback as="p" tone="error">
            {t(
              "Couldn’t load or save settings. Try again.",
              "无法读取或保存设置，请重试。",
            )}{" "}
            {!prefs && (
              <button className="button" onClick={() => retry((n) => n + 1)}>
                {t("Retry", "重试")}
              </button>
            )}
          </Feedback>
        )}
        <footer className="auto-row">
          <button className="button" disabled={busy} onClick={close}>
            {t("Cancel", "取消")}
          </button>
          <button
            className="button primary"
            disabled={!items.length || busy}
            onClick={() => void save()}
          >
            {busy
              ? t("Saving…", "保存中…")
              : enabled
                ? t("Save changes", "保存更改")
                : t("Allow read-only auto-sync", "授权只读自动同步")}
          </button>
        </footer>
      </div>
    </StudyDialog>
  );
}
