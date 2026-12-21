import { useLayerClose } from "../../shared/ui/dismiss";
import { usePageTurn } from "../../shared/ui/usePageTurn";
import { Pager } from "../../shared/ui/design/Reading";
import { Feedback } from "../../shared/ui/design/Information";
import { SearchField, Select } from "../../shared/ui/design/Fields";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { StudyDialog, useConfirmSend } from "../../shared/ui/StudyInputs";
import { useLanguage } from "../../shared/ui/Language";
import {
  professor,
  type CourseReport,
  type MaterialRole,
} from "../../shared/api/professor";

export function useRoles(): Record<MaterialRole, string> {
  const { t } = useLanguage();
  return {
    class: t("Class", "课堂"),
    reading: t("Reading", "读物"),
    assignment: t("Assignment", "作业"),
    syllabus: t("Syllabus", "课程大纲"),
    assessment: t("Current instructions", "本次考核说明"),
    sample: t("Past paper", "往年试卷"),
    other: t("Other", "其他"),
  };
}
export function ReportBuilder({
  course,
  close,
  done,
}: {
  course: number;
  close: () => void;
  done: (r: CourseReport) => void;
}) {
  const { t } = useLanguage();
  const roles = useRoles();
  const confirm = useConfirmSend();
  const [page, turn] = useState(0),
    [revision, retry] = useState(0);
  const [rows, setRows] =
    useState<Awaited<ReturnType<typeof professor.materials>>>();
  const [selected, set] = useState<Record<number, MaterialRole>>({});
  const [search, query] = useState(""),
    [full, show] = useState("");
  const [error, fail] = useState(false),
    [busy, wait] = useState(false),
    [message, tell] = useState("");
  const pageTurn = usePageTurn(page);
  useEffect(() => {
    const ctl = new AbortController();
    setRows(undefined);
    fail(false);
    professor
      .materials(course, page, ctl.signal)
      .then((data) => {
        if (!ctl.signal.aborted) setRows(data);
      })
      .catch(() => {
        if (!ctl.signal.aborted) fail(true);
      });
    return () => ctl.abort();
  }, [course, page, revision]);
  const count = Object.keys(selected).length;
  const layer = useLayerClose(close);
  async function generate() {
    if (
      !(await confirm(
        "codex_cli",
        t(
          `Analyze ${count} ${count === 1 ? "source" : "sources"} once. Send up to 130,000 characters of excerpts, map labels, titles, source types and criteria. For classes with map evidence, text flagged as missing context stays local. No files, past reports or chats. Saves a new overview.`,
          `一次分析 ${count} 份资料。发送最多 13 万字符的节选、地图标记、标题、来源类型和评分标准。复用课堂证据时，标为上下文不明的原文仅留在本地。不发送文件、旧报告或聊天。成功后保存新总览。`,
        ),
      ))
    )
      return;
    wait(true);
    tell("");
    try {
      const overview = await professor.analyze(course, selected);
      await layer.finish(() => done(overview));
    } catch (e) {
      tell(e instanceof Error ? e.message : String(e));
      wait(false);
    }
  }
  return createPortal(
    <StudyDialog
      title={t("Analyze course materials", "分析课程资料")}
      ref={layer.ref}
      busy={busy}
      onClose={close}
    >
      <div className="report-picker">
        <p>
          {t(
            "Choose a type to include a source. Select Class to reuse available map evidence. Exclude submissions and active exam questions.",
            "选择类型即可加入资料。选为课堂时优先复用地图证据。请排除个人提交和正在进行的考题。",
          )}
        </p>
        <div className="report-switch">
          <SearchField
            disabled={busy}
            placeholder={t("Search this page", "搜索本页资料")}
            value={search}
            onChange={(e) => query(e.target.value)}
          />
          <span>{count} / 50</span>
        </div>
        {error ? (
          <Feedback as="p" tone="error">
            {t("Cannot open materials.", "资料读取失败。")}{" "}
            <button className="button" onClick={() => retry(revision + 1)}>
              {t("Retry", "重试")}
            </button>
          </Feedback>
        ) : !rows ? (
          <Feedback as="p" tone="loading">
            {t("Loading…", "正在读取…")}
          </Feedback>
        ) : (
          <>
            <div key={page} className={"study-choices row-list " + pageTurn}>
              {rows.items
                .filter((m) =>
                  m.title.toLowerCase().includes(search.toLowerCase()),
                )
                .map((m) => (
                  <div className="report-pick list-row" key={m.id}>
                    <button
                      title={m.title}
                      onFocus={() => show(m.title)}
                      onClick={() => show(m.title)}
                    >
                      {m.title}
                    </button>
                    <Select
                      value={selected[m.id] ?? ""}
                      aria-label={m.title}
                      onFocus={() => show(m.title)}
                      disabled={busy}
                      onChange={(e) => {
                        const value = e.target.value as MaterialRole;
                        const next = { ...selected };
                        if (value) next[m.id] = value;
                        else delete next[m.id];
                        set(next);
                      }}
                    >
                      <option value="">{t("Skip", "不选")}</option>
                      {Object.entries(roles).map(([k, label]) => (
                        <option key={k} value={k}>
                          {k === "class" && m.has_teaching
                            ? t("Class · Map", "课堂 · 地图")
                            : label}
                        </option>
                      ))}
                    </Select>
                  </div>
                ))}
              {!rows.items.length && (
                <p>{t("No readable materials.", "没有可读资料。")}</p>
              )}
            </div>
            <p className="source-name" aria-live="polite">
              {full}
            </p>
            <Pager
              offset={page}
              limit={100}
              more={rows.more}
              length={rows.items.length}
              disabled={busy}
              onMove={turn}
            />
          </>
        )}
        <small>
          {t(
            "One OpenAI request via Codex CLI · Uses ChatGPT quota",
            "Codex CLI 调用 OpenAI 一次 · 使用 ChatGPT 额度",
          )}
        </small>
        {message && (
          <Feedback as="p" tone="error">
            {message}
          </Feedback>
        )}
        <footer className="study-row">
          {busy && (
            <Feedback as="span">
              {t(
                "Comparing sources. Keep this window open.",
                "正在对照资料，请保持窗口打开。",
              )}
            </Feedback>
          )}
          <button
            className="button primary"
            disabled={busy || !count || count > 50}
            onClick={generate}
          >
            {busy
              ? t("Analyzing…", "分析中…")
              : t("Review & send once", "核对并发送一次")}
          </button>
        </footer>
      </div>
    </StudyDialog>,
    document.body,
  );
}
