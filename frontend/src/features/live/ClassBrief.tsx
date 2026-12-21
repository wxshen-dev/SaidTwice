import { useLayerClose } from "../../shared/ui/dismiss";
import { Feedback } from "../../shared/ui/design/Information";
import { TextArea } from "../../shared/ui/design/Fields";
import { useState } from "react";
import { studyAI, type Provider } from "../../shared/api/studyAI";
import {
  SourcePicker,
  StudyDialog,
  useConfirmSend,
} from "../../shared/ui/StudyInputs";
import { useLanguage } from "../../shared/ui/Language";

export function ClassBrief({
  course,
  provider,
  lecture,
  initial,
  discussion,
  onSave,
  onClose,
}: {
  course: number;
  provider: Provider;
  lecture?: number;
  initial: string;
  discussion: boolean;
  onSave: (s: string) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage(),
    confirmSend = useConfirmSend();
  const [picker, setPicker] = useState(false);
  const [notes, setNotes] = useState(""),
    [previous, setPrevious] = useState(initial),
    [ids, setIds] = useState<number[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function load(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    try {
      let body = notes;
      for (const file of Array.from(files)) {
        const doc = await studyAI.handout(file);
        body += (body ? "\n" : "") + file.name + "\n" + doc.text;
        if (doc.partial || body.length > 24000)
          setError(
            t(
              "Only the first 24,000 characters fit. Review before sending.",
              "仅保留前 24000 字，请核对。",
            ),
          );
      }
      setNotes(body.slice(0, 24000));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const layer = useLayerClose(onClose);
  async function send() {
    if (
      !(await confirmSend(
        provider,
        t(
          `Prepare a reusable brief from ${ids.length} selected sources, the text below and any existing brief.`,
          `使用 ${ids.length} 份资料的节选、下方文字和已有背景准备本课摘要。`,
        ),
      ))
    )
      return;
    setBusy(true);
    setError("");
    try {
      const b = await studyAI.prepare(
        course,
        provider,
        ids,
        notes,
        previous,
        lecture,
      );
      await layer.finish(() => {
        onSave(b.background);
        onClose();
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const local = [previous.trim(), notes.trim()].filter(Boolean).join("\n\n");
  return (
    <StudyDialog
      title={t("Class background", "课堂背景")}
      ref={layer.ref}
      busy={busy}
      onClose={onClose}
    >
      {picker && discussion ? (
        <>
          <SourcePicker course={course} selected={ids} change={setIds} />
          <button
            className="button"
            disabled={busy}
            onClick={() => setPicker(false)}
          >
            {t("Done", "完成")}
          </button>
        </>
      ) : (
        <>
          {initial && (
            <>
              <p>
                {t(
                  discussion
                    ? "Review excerpts before sharing with a question."
                    : "Captions only · stays on this device.",
                  discussion
                    ? "可核对、编辑提问时附带的背景。"
                    : "仅字幕 · 内容保留在本机。",
                )}
              </p>
              <TextArea
                rows={8}
                value={previous}
                onChange={(e) => setPrevious(e.target.value)}
                maxLength={5000}
                aria-label={t("Previous brief", "已有背景")}
              />
            </>
          )}
          {discussion && (
            <button
              className="button"
              disabled={busy}
              onClick={() => setPicker(true)}
            >
              {t("More sources for AI brief", "为 AI 摘要补充资料")}{" "}
              {ids.length || ""}
            </button>
          )}
          <label className="study-row">
            {t("Add handouts", "添加课件")}{" "}
            <input
              type="file"
              multiple
              disabled={busy}
              accept=".pptx,.pdf,.docx,.txt"
              onChange={(e) => void load(e.target.files)}
            />
          </label>
          <p>
            {t(
              "PDF, PPTX, DOCX or TXT · text only",
              "PDF、PPTX、DOCX 或 TXT · 仅提取文字",
            )}
          </p>
          <TextArea
            maxLength={24000}
            placeholder={t("Paste or edit class notes…", "粘贴或编辑课堂资料…")}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <footer className="study-row">
            <small>{local.length} / 5000</small>
            {discussion && (
              <button
                className={
                  lecture || ids.length || local.length > 5000
                    ? "button primary"
                    : "button"
                }
                disabled={busy || (!ids.length && !local) || ids.length > 150}
                onClick={send}
              >
                {busy
                  ? t("Preparing…", "准备中…")
                  : t("Prepare AI brief", "生成 AI 摘要")}
              </button>
            )}
            {!lecture && (
              <button
                className="button primary"
                disabled={busy || local.length > 5000 || ids.length > 0}
                onClick={() => {
                  void layer.finish(() => {
                    onSave(local);
                    onClose();
                  });
                }}
              >
                {t("Use locally", "本地使用")}
              </button>
            )}
          </footer>
          {local.length > 5000 && (
            <p>
              {t(
                "Shorten the text to use it locally.",
                "本地使用前请精简文字。",
              )}
            </p>
          )}
        </>
      )}
      {error && (
        <Feedback as="p" tone="error">
          {error}
        </Feedback>
      )}
    </StudyDialog>
  );
}
