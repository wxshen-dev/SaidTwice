import { Feedback } from "../../shared/ui/design/Information";
import { Select, TextArea } from "../../shared/ui/design/Fields";
import { useId, useState } from "react";
import {
  api,
  type DiscussionQuestion,
  type TranscriptSegment,
  type Lecture,
} from "../../shared/api";
import { studyAI } from "../../shared/api/studyAI";
import { StudyText, useLanguage } from "../../shared/ui/Language";
import { useConfirmSend } from "../../shared/ui/StudyInputs";

export function preceding(turns: TranscriptSegment[], text: string) {
  const clean = (v: string) => v.toLowerCase().replace(/\s+/g, " ").trim();
  const question = clean(text);
  const index = question
    ? [...turns]
        .reverse()
        .findIndex(
          (s) =>
            clean(s.text).includes(question) ||
            question.includes(clean(s.text)),
        )
    : -1;
  const end = index < 0 ? turns.length : turns.length - 1 - index;
  return turns.slice(Math.max(0, end - 6), end);
}

export function DiscussionPanel({
  lecture,
  brief,
  segments,
  questions,
  onSaved,
}: {
  lecture: Lecture;
  brief: string;
  segments: TranscriptSegment[];
  questions: DiscussionQuestion[];
  onSaved: (v: DiscussionQuestion) => void;
}) {
  const { t } = useLanguage(),
    confirmSend = useConfirmSend();
  const uploadError = useId();
  const [fileError, setFileError] = useState("");
  const [text, setText] = useState(""),
    [image, setImage] = useState<string | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [share, setShare] = useState(true),
    [includeBrief, setIncludeBrief] = useState(true);
  const [snapshot, setSnapshot] = useState<TranscriptSegment[] | null>(null),
    [choice, setChoice] = useState(0);
  const answers = questions.filter((q) => q.answer_en);
  const selected = answers.find((q) => q.id === choice) ?? answers.at(-1);
  const prior = preceding(snapshot ?? segments, text);
  function attach(file: File) {
    if (
      file.size > 4 * 1024 * 1024 ||
      !["image/png", "image/jpeg"].includes(file.type)
    ) {
      setFileError(
        t(
          "Choose a PNG or JPEG up to 4 MB.",
          "请选择不超过 4 MB 的 PNG 或 JPEG。",
        ),
      );
      return;
    }
    setFileError("");
    setError("");
    setSnapshot(snapshot ?? segments);
    const reader = new FileReader();
    reader.onload = () => setImage(String(reader.result));
    reader.onerror = () =>
      setFileError(t("Could not read the screenshot.", "无法读取截图。"));
    reader.readAsDataURL(file);
  }
  async function send() {
    if (!lecture.provider) return;
    const turns = share ? prior : [];
    const background = includeBrief && !!brief;
    const scope = [
      text.trim() && t("Question", "问题"),
      image &&
        t(
          "Screenshot · save extracted text for review",
          "截图 · 保留识别文字供课后复习",
        ),
      background && t("Class brief", "本课背景"),
      turns.length > 0 &&
        t(`${turns.length} preceding turns`, `前文 ${turns.length} 段`),
    ]
      .filter(Boolean)
      .join(" · ");
    if (
      !(await confirmSend(
        lecture.provider,
        scope + "\n" + turns.map((x) => x.text.slice(0, 90)).join("\n"),
      ))
    )
      return;
    setBusy(true);
    setError("");
    try {
      const answer = await studyAI.ask(
        lecture.id,
        lecture.provider,
        text,
        turns.map((s) => s.id),
        background,
        image,
      );
      onSaved(answer);
      setChoice(answer.id);
      setText("");
      setImage(null);
      setSnapshot(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (lecture.status === "ended" && !answers.length) {
    return (
      <Feedback as="p">
        {t("No discussion was saved for this session.", "本节课没有保存讨论。")}
      </Feedback>
    );
  }
  return (
    <section className="panel live-assistant">
      <header>
        <h2>{t("Discussion", "课堂讨论")}</h2>
        <small>
          {lecture.provider === "codex_cli" ? "Codex CLI" : "Claude Code"}
        </small>
      </header>
      <div className="class-compose">
        {lecture.status !== "ended" && (
          <>
            <TextArea
              rows={3}
              disabled={busy}
              value={text}
              maxLength={5000}
              onChange={(e) => {
                setText(e.target.value);
                setSnapshot(
                  e.target.value || image ? (snapshot ?? segments) : null,
                );
              }}
              onPaste={(e) => {
                const file = e.clipboardData.files[0];
                if (file) {
                  e.preventDefault();
                  attach(file);
                }
              }}
              placeholder={t(
                "Paste a question or a slide screenshot…",
                "粘贴问题或课件截图…",
              )}
              aria-label={t("Question", "问题")}
            />
            {image && (
              <div className="study-row">
                <img alt={t("Slide preview", "课件预览")} src={image} />
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => {
                    setFileError("");
                    setImage(null);
                    if (!text) setSnapshot(null);
                  }}
                >
                  {t("Remove", "移除")}
                </button>
              </div>
            )}
            <div className="study-row">
              <label className="button">
                {t("Screenshot", "截图")}
                <input
                  type="file"
                  aria-invalid={!!fileError}
                  aria-describedby={fileError ? uploadError : undefined}
                  disabled={busy}
                  accept="image/png,image/jpeg"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) attach(f);
                    e.target.value = "";
                  }}
                />
              </label>
              {brief && (
                <label>
                  <input
                    type="checkbox"
                    checked={includeBrief}
                    onChange={(e) => setIncludeBrief(e.target.checked)}
                  />
                  {t("Class brief", "本课背景")}
                </label>
              )}
              {!!prior.length && (
                <label>
                  <input
                    type="checkbox"
                    checked={share}
                    onChange={(e) => setShare(e.target.checked)}
                  />
                  {t("Prior turns", "前文")} ({prior.length})
                </label>
              )}
              <button
                className="button primary push"
                disabled={busy || (!text.trim() && !image)}
                onClick={send}
              >
                {busy ? t("Thinking…", "分析中…") : t("Ask", "提问")}
              </button>
            </div>
          </>
        )}
        {fileError && (
          <Feedback as="p" id={uploadError} tone="error">
            {fileError}
          </Feedback>
        )}
        {error && (
          <Feedback as="p" tone="error">
            {error}
          </Feedback>
        )}
        {selected && (
          <article key={selected.id} className="motion-fade">
            <div className="study-row">
              {answers.length > 1 ? (
                <Select
                  value={selected.id}
                  aria-label={t("Past questions", "历史问题")}
                  onChange={(e) => setChoice(Number(e.target.value))}
                >
                  {[...answers].reverse().map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.pinned ? "★ " : ""}
                      {q.question_text}
                    </option>
                  ))}
                </Select>
              ) : (
                <small>{selected.question_text}</small>
              )}
              <button
                className="button push"
                aria-pressed={selected.pinned}
                onClick={() =>
                  api
                    .pinQuestion(lecture.id, selected.id, !selected.pinned)
                    .then(onSaved)
                    .catch((e) => setError(e.message))
                }
              >
                {selected.pinned ? t("Unpin", "取消标记") : t("Pin", "标记")}
              </button>
            </div>
            <h4>
              {t(
                "AI suggestion · In your own words",
                "AI 建议 · 请用自己的话表达",
              )}
            </h4>
            <p className="live-answer-text">
              <StudyText en={selected.answer_en} zh={selected.answer_zh} />
            </p>
            <small>
              <StudyText
                en={selected.explanation_en}
                zh={selected.explanation_zh}
              />
            </small>
          </article>
        )}
      </div>
    </section>
  );
}
