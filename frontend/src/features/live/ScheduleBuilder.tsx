import { useLayerClose } from "../../shared/ui/dismiss";
import { Feedback } from "../../shared/ui/design/Information";
import { useConfirmation } from "../../shared/ui/design/Confirmation";
import { useEffect, useState } from "react";
import { type Course } from "../../shared/api";
import {
  studyAI,
  type ProposedClass,
  type Provider,
} from "../../shared/api/studyAI";
import { useLanguage } from "../../shared/ui/Language";
import {
  CliSelect,
  SourcePicker,
  StudyDialog,
  useConfirmSend,
} from "../../shared/ui/StudyInputs";

export function ScheduleBuilder({
  course,
  reviewed,
  close,
  refresh,
}: {
  course: Course;
  reviewed: boolean;
  close: () => void;
  refresh: () => void;
}) {
  const { t } = useLanguage();
  const ask = useConfirmation();
  const confirm = useConfirmSend();
  const [provider, setProvider] = useState<Provider>("codex_cli");
  const [docs, setDocs] = useState<{ id: number; title: string }[]>([]);
  const [ids, setIds] = useState<number[]>([]);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<ProposedClass[]>();
  const [busy, setBusy] = useState(true);
  const [issue, setIssue] = useState("");
  useEffect(() => {
    let live = true;
    studyAI
      .scheduleSources(course.id)
      .then((items) => {
        if (!live) return;
        setDocs(items);
        setIds(items.map((d) => d.id));
        setEdit(!items.length);
      })
      .catch((e) => {
        if (live) setIssue(e.message);
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [course.id]);
  async function preview() {
    if (
      !(await confirm(
        provider,
        t(
          "Send the term, titles and excerpts from the selected materials to identify class times.",
          "发送学期、选中资料的标题和节选，识别上课时间。",
        ),
      ))
    )
      return;
    setBusy(true);
    setIssue("");
    try {
      setDraft(
        (await studyAI.schedulePreview(course.id, provider, ids)).classes,
      );
    } catch (e) {
      setIssue((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const layer = useLayerClose(close);
  async function save(classes: ProposedClass[]) {
    if (
      !classes.length &&
      !(await ask({
        title: t("Remove schedule?", "移除课表？"),
        action: t("Remove", "移除"),
        destructive: true,
        message: t(
          "Remove the reviewed schedule and use synced times?",
          "移除已确认的课表，恢复同步时间？",
        ),
      }))
    )
      return;
    setBusy(true);
    setIssue("");
    try {
      await studyAI.saveSchedule(course.id, classes);
      await layer.finish(() => {
        close();
        refresh();
      });
    } catch (e) {
      setIssue((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <StudyDialog
      ref={layer.ref}
      busy={busy}
      title={
        t("Class schedule", "课程表") + " · " + (course.code || course.name)
      }
      onClose={close}
    >
      {issue && (
        <Feedback as="p" tone="error">
          {issue}
        </Feedback>
      )}
      {busy ? (
        <Feedback as="p">{t("Preparing schedule…", "正在整理课表…")}</Feedback>
      ) : draft ? (
        <>
          <div className="study-preview schedule-preview">
            {!draft.length && (
              <p>
                {t("No confirmed times found.", "未找到可确认的上课时间。")}
              </p>
            )}
            {draft.map((row) => (
              <article key={row.day + row.start}>
                <strong>
                  {row.day} · {row.start}
                  {row.end && " – " + row.end}
                </strong>
                <p>{row.quote}</p>
              </article>
            ))}
          </div>
          <footer className="study-row">
            <button className="button" onClick={() => setDraft(undefined)}>
              {t("Back", "返回")}
            </button>
            <button
              className="button primary"
              disabled={!draft.length}
              onClick={() => save(draft)}
            >
              {t("Use this schedule", "采用这份课表")} · {draft.length}
            </button>
          </footer>
        </>
      ) : (
        <>
          {edit ? (
            <SourcePicker course={course.id} selected={ids} change={setIds} />
          ) : (
            <div className="study-choices row-list">
              {docs.map((item) => (
                <label key={item.id} title={item.title}>
                  <input
                    type="checkbox"
                    checked={ids.includes(item.id)}
                    onChange={(e) =>
                      setIds(
                        e.target.checked
                          ? [...ids, item.id]
                          : ids.filter((i) => i !== item.id),
                      )
                    }
                  />
                  <span>{item.title}</span>
                </label>
              ))}
            </div>
          )}
          <footer className="study-row">
            {!edit && (
              <button className="button" onClick={() => setEdit(true)}>
                {t("All materials", "全部资料")}
              </button>
            )}
            {reviewed && (
              <button className="button" onClick={() => save([])}>
                {t("Use synced times", "恢复同步课表")}
              </button>
            )}
            <CliSelect value={provider} onChange={setProvider} />
            <button
              className="button primary"
              disabled={!ids.length || ids.length > 150}
              onClick={preview}
            >
              {t("Preview", "预览")} · {ids.length}
            </button>
          </footer>
        </>
      )}
    </StudyDialog>
  );
}
