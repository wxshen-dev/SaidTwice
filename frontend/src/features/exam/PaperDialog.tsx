import { dismiss, useLayerClose } from "../../shared/ui/dismiss";
import { Feedback } from "../../shared/ui/design/Information";
import { PaperLayer } from "../../shared/ui/design/PaperLayer";
import { Input, SearchField, Select } from "../../shared/ui/design/Fields";
import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { professor, type MaterialRole } from "../../shared/api/professor";
import type { Desk, Gap, Form, Source } from "../../shared/api/papers";
import { useLanguage } from "../../shared/ui/Language";
import { FullName } from "../../shared/ui/FullName";

export function Dialog({
  title,
  close,
  children,
  wide = false,
  kind = "dialog",
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  kind?: "dialog" | "sheet" | "confirm";
}) {
  const { t } = useLanguage();
  const layer = useLayerClose(close);
  return (
    <PaperLayer
      ref={layer.ref}
      kind={kind}
      aria-labelledby="paper-modal-title"
      onDismiss={layer.close}
      className={"decision " + (wide ? "wide" : "")}
    >
      <div>
        <header className="spread">
          <h2 id="paper-modal-title">{title}</h2>
          <button
            type="button"
            className="button icon-only quiet close"
            onClick={layer.close}
            aria-label={t("Close", "关闭")}
          >
            <X className="icon-prominent" />
          </button>
        </header>
        {children}
      </div>
    </PaperLayer>
  );
}

export function GenerateDialog({
  course,
  desk,
  gap,
  close,
  send,
  defaults,
}: {
  course: number;
  desk: Desk;
  gap?: Gap;
  close: () => void;
  send: (form: Form) => void;
  defaults?: Form;
}) {
  const { t } = useLanguage();
  const [materials, select] = useState<Form["materials"]>(
    () =>
      defaults?.materials ??
      Object.fromEntries(desk.sources.map((s) => [s.id, s.role])),
  );
  const [profile, setProfile] = useState(
    defaults?.use_profile ?? desk.profile !== "missing",
  );
  const [all, setAll] = useState<Source[]>(desk.sources);
  const [error, setError] = useState("");
  const [ready, loaded] = useState(false);
  const [search, filter] = useState("");
  const [selected, showSelected] = useState(!!desk.sources.length);
  const [attempt, retry] = useState(0);
  const [allowed, allow] = useState(false);
  const roles: Record<MaterialRole, string> = {
    assessment: t("Exam rules", "考试说明"),
    class: t("Class", "课堂"),
    assignment: t("Task & rubric", "作业与评分"),
    reading: t("Reading", "阅读"),
    syllabus: t("Syllabus", "大纲"),
    sample: t("Past sample", "往年样卷"),
    other: t("Other", "其他"),
  };
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const rows: Source[] = [];
      for (;;) {
        const page = await professor.materials(
          course,
          rows.length,
          controller.signal,
        );
        rows.push(
          ...page.items.map((item) => ({
            id: item.id,
            title: item.title,
            role: "other" as const,
          })),
        );
        if (!page.more) break;
      }
      if (controller.signal.aborted) return;
      setAll(rows);
      loaded(true);
    }
    void load().catch((e) => {
      if (!controller.signal.aborted) setError(e.message);
    });
    return () => controller.abort();
  }, [course, attempt]);
  const list = all.filter(
    (x) =>
      (!selected || materials[x.id]) &&
      x.title.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const n = Object.keys(materials).length;
  const missing =
    ready &&
    Object.keys(materials).some(
      (id) => !all.some((item) => item.id === Number(id)),
    );
  return (
    <Dialog
      wide
      title={
        gap
          ? t("Retest this skill", "生成变式复测")
          : t("New mock exam", "生成新模拟卷")
      }
      close={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          void dismiss(e.currentTarget.closest("dialog"), () =>
            send({
              materials,
              use_profile: profile,
              minutes: Number(fields.get("minutes")) || null,
              points: Number(fields.get("points")) || null,
              count: Number(fields.get("count")) || null,
              gap_id: gap?.id ?? null,
            }),
          );
        }}
      >
        {gap ? (
          <p>
            {t("One new case for", "用新情境复测")}{" "}
            <b>{t(gap.title.en, gap.title.zh)}</b> · {gap.part}
          </p>
        ) : (
          <>
            <div className="params">
              {(
                [
                  ["minutes", t("Minutes", "分钟"), 1440],
                  ["count", t("Questions", "大题"), 100],
                  ["points", t("Points", "总分"), 10000],
                ] as const
              ).map(([name, label, max]) => (
                <label key={name}>
                  {label}
                  <Input
                    type="number"
                    min={1}
                    max={max}
                    name={name}
                    defaultValue={defaults?.[name] ?? undefined}
                    placeholder={
                      name === "points" && desk.points
                        ? String(desk.points)
                        : t("Auto", "自动")
                    }
                  />
                </label>
              ))}
            </div>
            <p className="sub">
              {t(
                "Blank fields use the exam instructions. AI proposes practice settings if no rule exists.",
                "留空时优先按考试说明出卷。资料未说明的部分由 AI 拟定模拟设置。",
              )}
            </p>
          </>
        )}
        {desk.profile !== "missing" && (
          <label className="consent">
            <input
              type="checkbox"
              checked={profile}
              onChange={(e) => setProfile(e.target.checked)}
            />
            Professor Model{" "}
            {desk.profile === "review" &&
              t(
                "· Older analysis, check against current sources",
                "· 资料有更新，仅作分析参考",
              )}
          </label>
        )}
        <div className="spread">
          <SearchField
            value={search}
            onChange={(e) => filter(e.target.value)}
            placeholder={t("Find source", "检索资料")}
            aria-label={t("Find source", "检索资料")}
          />
          <button
            type="button"
            className="text-action"
            onClick={() => showSelected(!selected)}
          >
            {selected
              ? t("All sources", "全部资料")
              : t("Selected", "只看已选")}{" "}
            · {n}
          </button>
        </div>
        {desk.unavailable > 0 && (
          <p className="warn">
            {t("Unavailable sources skipped", "旧版资料已跳过")} ·{" "}
            {desk.unavailable}
          </p>
        )}
        {error ? (
          <Feedback as="p" tone="error">
            {error}{" "}
            <button
              type="button"
              className="text-action"
              onClick={() => {
                setError("");
                retry(attempt + 1);
              }}
            >
              {t("Retry", "重试")}
            </button>
          </Feedback>
        ) : !ready ? (
          <Feedback as="p" tone="loading">
            {t("Loading sources…", "正在读取资料…")}
          </Feedback>
        ) : (
          <div className="source-picker">
            {list.map((x) => (
              <div key={x.id} className="list-row">
                <input
                  type="checkbox"
                  aria-label={x.title}
                  checked={!!materials[x.id]}
                  onChange={(e) => {
                    const next = { ...materials };
                    if (e.target.checked) next[x.id] = x.role;
                    else delete next[x.id];
                    select(next);
                  }}
                />
                <FullName name={x.title} />
                {materials[x.id] && (
                  <Select
                    value={materials[x.id]}
                    aria-label={t("Source role", "资料用途") + " " + x.title}
                    onChange={(e) =>
                      select({
                        ...materials,
                        [x.id]: e.target.value as MaterialRole,
                      })
                    }
                  >
                    {Object.entries(roles).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            ))}
            {!list.length && (
              <p>
                {t(
                  "No sources here. Check all sources or add materials.",
                  "没有匹配资料，请查看全部资料或先导入课程资料。",
                )}
              </p>
            )}
          </div>
        )}
        {missing && (
          <Feedback as="p" tone="error">
            {t("Prior materials changed.", "旧资料有变化。")}
            <button
              type="button"
              className="text-action"
              onClick={() =>
                select(
                  Object.fromEntries(desk.sources.map((s) => [s.id, s.role])),
                )
              }
            >
              {t("Use current sources", "改用当前资料")}
            </button>
          </Feedback>
        )}
        <p className="sub">
          {t(
            "One OpenAI call via Codex CLI uses ChatGPT quota. Sends selected excerpts, linked graph, exam settings, prior mock prompts, any selected professor analysis and the targeted missed criteria. No Canvas submissions or recordings.",
            "本次经 Codex CLI 调用 OpenAI 一次，使用 ChatGPT 额度。发送已选资料片段、关联图谱、考试设置、往次模拟题干、勾选的教授分析和复测所需的失分要点。不发送 Canvas 作答或录音。",
          )}
        </p>
        <label className="consent">
          <input
            type="checkbox"
            checked={allowed}
            onChange={(e) => allow(e.target.checked)}
          />
          {t(
            "I have checked these sources and may use AI for practice.",
            "我已核对资料，课程允许这样使用 AI 复习。",
          )}
        </label>
        <div className="actions">
          <button
            type="button"
            className="button"
            onClick={(e) => dismiss(e.currentTarget.closest("dialog"), close)}
          >
            {t("Cancel", "取消")}
          </button>
          <button
            disabled={!ready || !allowed || !n || n > 50 || missing}
            className="button primary"
          >
            {t("Authorize & generate", "授权并生成")}
          </button>
        </div>
        {n > 50 && (
          <Feedback as="p" tone="error">
            {t("Choose up to 50 materials.", "最多选择 50 份资料。")}
          </Feedback>
        )}
      </form>
    </Dialog>
  );
}
