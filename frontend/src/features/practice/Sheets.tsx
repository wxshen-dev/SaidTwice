import { LayerLink } from "../../shared/ui/design/LayerLink";
import { dismiss, useLayerClose } from "../../shared/ui/dismiss";
import { PaperLayer } from "../../shared/ui/design/PaperLayer";
import { SearchField } from "../../shared/ui/design/Fields";
import { useState, type ReactNode } from "react";
import { X } from "lucide-react";
import type { Bank, Lesson, Topic } from "../../shared/api/checks";
import type { Passage } from "../../shared/api/officeHours";
import { useLessonText } from "./useLessonText";
import { CheckLevels } from "../../shared/ui/CheckLevels";

export function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const { localize: t } = useLessonText();
  const layer = useLayerClose(close);
  return (
    <PaperLayer
      ref={layer.ref}
      kind="sheet"
      className="check-sheet"
      aria-label={title}
      onDismiss={layer.close}
    >
      <header className="check-row">
        <h2>{title}</h2>
        <button
          className="button icon-only quiet"
          onClick={layer.close}
          aria-label={t("Close", "关闭")}
        >
          <X className="icon-tool" />
        </button>
      </header>
      <section>{children}</section>
    </PaperLayer>
  );
}

export function Sources({ course, refs }: { course: number; refs: Passage[] }) {
  const { localize: t } = useLessonText();
  return refs.map((ref) => (
    <article key={ref.id}>
      <b>
        {ref.kind === "class"
          ? t("Class", "课堂")
          : ref.kind === "reading"
            ? t("Reading", "读物")
            : t("Material", "资料")}{" "}
        · {ref.name} ·{" "}
        {ref.time
          ? [ref.day, ref.part, ref.time].join(" · ")
          : (ref.pdf ? "PDF " : ref.slides ? t("Slide ", "幻灯片 ") : "¶ ") +
            ref.location}
      </b>
      <p>{ref.text}</p>
      <a
        target="_blank"
        rel="noreferrer"
        href={
          `/api/courses/${course}/materials/${ref.material}/original` +
          (ref.pdf ? "#page=" + ref.location : "")
        }
      >
        {t("Open original", "定位到原始资料")} ↗
      </a>
    </article>
  ));
}

export function Progress({
  lesson,
  focus,
  interests,
  start,
}: {
  lesson: Lesson;
  focus?: Topic;
  interests: Record<number, number>;
  start?: (id: number) => void;
}) {
  const { localize: t, name, bilingual } = useLessonText();
  const [filter, search] = useState("");
  const topics = focus
    ? [focus]
    : lesson.topics.filter((n) =>
        (n.name.en + " " + n.name.zh)
          .toLowerCase()
          .includes(filter.trim().toLowerCase()),
      );
  return (
    <>
      {!focus && (
        <SearchField
          placeholder={t("Find a concept", "搜索知识点")}
          aria-label={t("Find a concept", "搜索知识点")}
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
      )}
      {!topics.length && (
        <p>{t("No matching concepts.", "没有匹配的概念。")}</p>
      )}
      {topics.map((n) => (
        <article key={n.id}>
          <b>
            {name(n)}
            {bilingual && n.name.zh !== n.name.en && " · " + n.name.zh}
          </b>
          {interests[n.id] >= 2 && (
            <p>
              {t(
                "Repeated in Office Hours · priority only",
                "在 Office Hours 多次问到，仅影响练习顺序",
              )}
            </p>
          )}
          <CheckLevels levels={n.levels} />
          <div className="check-row">
            <LayerLink to={`/knowledge?concept=${n.id}`}>
              {t("Review in Knowledge", "回到知识地图")} ↗
            </LayerLink>
            {start && n.tested && !Object.keys(n.levels).length && (
              <button
                className="button"
                onClick={(e) =>
                  dismiss(e.currentTarget.closest("dialog"), () => start(n.id))
                }
              >
                {t("Start here", "从这里开始")}
              </button>
            )}
          </div>
        </article>
      ))}
    </>
  );
}

export function BankSheet({
  bank,
  busy,
  refill,
}: {
  bank: Bank;
  busy: boolean;
  refill: () => void;
}) {
  const { localize: t } = useLessonText();
  const b = bank.batch;
  return (
    <>
      {b.count > 0 ? (
        <>
          <h3>
            {t("Add alternate clues", "补充不同问法")} · {b.count}
          </h3>
          <p>
            {t(
              "One OpenAI request via Codex CLI uses ChatGPT quota. This sends ",
              "经本机 Codex CLI 调用一次 OpenAI，使用 ChatGPT 额度。发送 ",
            )}
            {b.topics}
            {t(
              " concept names, summaries and links, ",
              " 个概念的名称、摘要和关系，",
            )}
            {b.excerpts}
            {t(
              " course excerpts with IDs and quiz instructions. No chats, answers, files or audio.",
              " 段本课节选及编号和出题要求。不发送聊天、作答、文件或录音。",
            )}
          </p>
          <p>
            {t(
              "Your current set stays in order. You can keep practicing.",
              "已开始的题组保持原顺序，补题时可继续练习。",
            )}
          </p>
          {b.enabled ? (
            <button
              disabled={busy}
              className="button primary"
              onClick={(e) =>
                dismiss(e.currentTarget.closest("dialog"), refill)
              }
            >
              {busy
                ? t("Preparing…", "补题中…")
                : t("Authorize one batch", "授权本次批量补题")}
            </button>
          ) : (
            <p>
              {t(
                "Enable study AI and install Codex CLI to add questions.",
                "本地题已可用。补题需要启用学习 AI 和安装 Codex CLI。",
              )}
            </p>
          )}
        </>
      ) : (
        <p>
          {t(
            "No new source-backed gaps to fill.",
            "暂无需要补题且有来源支持的知识点。",
          )}
        </p>
      )}
      <table className="check-bank-table">
        <thead>
          <tr>
            <th>{t("Class", "课次")}</th>
            <th>{t("Local", "本地")}</th>
            <th>GPT</th>
            <th>{t("GPT spare", "GPT 备用")}</th>
            <th>{t("Coverage", "覆盖")}</th>
          </tr>
        </thead>
        <tbody>
          {bank.lessons.map((l) => (
            <tr key={l.day}>
              <th scope="row">
                {l.day === "course"
                  ? t("Course", "课程")
                  : l.day.slice(5).replace("-", "/")}
              </th>
              <td>{l.total - l.added}</td>
              <td>{l.added}</td>
              <td>{l.backups}</td>
              <td>
                {l.covered}/{l.topics.length}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
