import { FullName } from "../../shared/ui/FullName";
import { Feedback } from "../../shared/ui/design/Information";
import { PaperLayer } from "../../shared/ui/design/PaperLayer";
import { Input, Select, TextArea } from "../../shared/ui/design/Fields";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useRef, useState } from "react";
import { Folder, Plus, X, Pencil, LockKeyhole } from "lucide-react";
import {
  api,
  type Category,
  type Catalog,
  type LibrarySource,
} from "../../shared/api";
import { dismiss } from "../../shared/ui/dismiss";
import { AnalyzeCategories, CategoryReview } from "./CategoryReview";

import type { CategoryAction } from "./PurposeDetails";

export type CategoryPanel = CategoryAction | "assign" | "review";
const titles = {
  categories: "Edit subcategories",
  suggest: "Get AI suggestions",
  history: "History & undo",
  assign: "Change category",
  review: "Review suggestions",
};
type Props = {
  courseId: number;
  panel: CategoryPanel;
  source: LibrarySource | null;
  onUpdate: (assigned?: boolean) => void;
  onClose: () => void;
};

export function CategoryDialog({
  courseId,
  panel,
  source: currentSource,
  onUpdate,
  onClose,
}: Props) {
  const { t } = useLanguage();

  // Freeze the selected item while creating the first category changes the directory.
  const [source] = useState(currentSource);
  const modal = useRef<HTMLDialogElement>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [screen, setScreen] = useState<CategoryPanel>(panel);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [choice, setChoice] = useState(
    String(source?.purpose_id ?? source?.family_only ?? ""),
  );
  const [locked, setLocked] = useState(true);
  const assigning = panel === "assign";
  const close = () => dismiss(modal.current, onClose);
  useEffect(() => {
    const ctl = new AbortController();
    api
      .categoryCatalog(courseId, ctl.signal)
      .then((c) => {
        if (ctl.signal.aborted) return;
        setCatalog(c);
      })
      .catch((e) => {
        if (!ctl.signal.aborted) setError(e.message);
      });
    return () => ctl.abort();
  }, [revision, courseId]);
  async function run(label: string, task: () => Promise<void>) {
    if (busy) return;
    setError("");
    setNotice("");
    setBusy(label);
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  function save(form: FormData) {
    const family = (form.get("family") || null) as Category["family"];
    void run("Saving…", async () => {
      const saved = await api.saveCategory(
        courseId,
        {
          name: String(form.get("name")),
          definition: String(form.get("definition")),
          family,
        },
        editing && editing !== "new" ? editing.id : undefined,
      );
      if (assigning) setChoice(String(saved.id));
      setEditing(null);
      setRevision((n) => n + 1);
      onUpdate();
      setNotice(t("Category saved.", "分类已保存。"));
    });
  }
  const title = editing
    ? editing === "new"
      ? "New subcategory"
      : "Edit subcategory"
    : titles[screen];
  return (
    <PaperLayer
      ref={modal}
      className="panel organize-dialog"
      aria-label={title}
      onDismiss={() => { if (!busy) close(); }}
    >
      <header>
        <h2>{title}</h2>
        <button
          className="button icon-only quiet"
          disabled={!!busy}
          aria-label={t("Close", "关闭")}
          onClick={close}
        >
          <X className="icon-tool" />
        </button>
      </header>
      {error && (
        <Feedback as="p" tone="error">
          {error}
        </Feedback>
      )}
      {(busy || notice) && (
        <Feedback as="p" tone={busy ? "loading" : "success"}>
          {busy || notice}
        </Feedback>
      )}
      {!catalog && !error && (
        <Feedback as="p" tone="loading">{t("Loading categories…", "加载分类中…")}</Feedback>
      )}
      {catalog && (
        <div className="organize-scroll motion-fade" key={screen}>
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save(new FormData(e.currentTarget));
              }}
            >
              <label>
                {t("Subcategory name", "子类名称")}
                <Input
                  name="name"
                  autoFocus
                  required
                  maxLength={80}
                  defaultValue={editing === "new" ? "" : editing.name}
                />
              </label>
              <label>
                {t("Parent group", "上级分组")}
                <Select
                  name="family"
                  defaultValue={editing === "new" ? "" : (editing.family ?? "")}
                >
                  <option value="">
                    {t("Keep each item in its own group", "保留原有分组")}
                  </option>
                  {Object.entries(catalog.families).map(([key, label]) => (
                    <option value={key} key={key}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                {t("What belongs in this subcategory?", "哪些资料属于此类？")}
                <TextArea
                  name="definition"
                  required
                  maxLength={400}
                  rows={3}
                  defaultValue={editing === "new" ? "" : editing.definition}
                />
              </label>
              {editing !== "new" && (
                <p className="edit-scope">
                  {t(
                    "Changes apply to every item in this subcategory.",
                    "修改会应用到该子类的全部资料。",
                  )}
                </p>
              )}
              <div className="organize-actions">
                <button className="button" type="button" onClick={() => setEditing(null)}>
                  {t("Cancel", "取消")}
                </button>
                <button className="button primary" disabled={!!busy}>
                  {t("Save category", "保存分类")}
                </button>
              </div>
            </form>
          ) : assigning && source?.source_key ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run("Saving…", async () => {
                  await api.assignCategory(
                    courseId,
                    source.source_key!,
                    Number(choice) || null,
                    Object.hasOwn(catalog.families, choice)
                      ? (choice as Category["family"])
                      : null,
                    locked,
                  );
                  await dismiss(modal.current, () => {
                    onClose();
                    onUpdate(true);
                  });
                });
              }}
            >
              <FullName as="h3" compact name={source.title} />
              <label>
                {t("Category for this item", "当前资料分类")}
                <Select
                  value={choice}
                  onChange={(e) => setChoice(e.target.value)}
                >
                  <option value="">
                    {t(
                      "Use the original activity or file type",
                      "使用原活动或文件类型",
                    )}
                  </option>
                  <optgroup label={t("Main groups", "主要分组")}>
                    {Object.entries(catalog.families).map(([key, label]) => (
                      <option value={key} key={key}>
                        {label}
                      </option>
                    ))}
                  </optgroup>
                  {!!catalog.categories.length && (
                    <optgroup label={t("Course subcategories", "课程子类")}>
                      {catalog.categories.map((c) => (
                        <option value={c.id} key={c.id}>
                          {c.family && catalog.families[c.family] + " / "}
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </Select>
              </label>
              <label className="organize-check">
                <input
                  type="checkbox"
                  checked={locked}
                  onChange={(e) => setLocked(e.target.checked)}
                />
                <LockKeyhole className="icon-inline" />
                {t(
                  "Keep my choice when AI suggests changes",
                  "保留我的选择，不受 AI 建议影响",
                )}
              </label>
              <div className="organize-actions">
                <button className="button" type="button" onClick={() => setEditing("new")}>
                  <Plus className="icon-inline" />
                  {t("New subcategory", "新增子类")}
                </button>
                <button className="button primary" disabled={!!busy}>
                  {t("Save choice", "保存选择")}
                </button>
              </div>
            </form>
          ) : screen === "categories" ? (
            <>
              <div className="category-intro">
                <button className="button primary" onClick={() => setEditing("new")}>
                  <Plus className="icon-inline" />
                  {t("New subcategory", "新增子类")}
                </button>
              </div>
              {!catalog.categories.length && (
                <p>{t("No custom subcategories yet.", "暂无自定义子类。")}</p>
              )}
              {catalog.categories.map((c) => (
                <button
                  key={c.id}
                  className="category-edit-row list-row"
                  onClick={() => setEditing(c)}
                  aria-label={"Edit " + c.name}
                >
                  <Folder className="icon-tool" />
                  <span title={c.name}>
                    <strong>{c.name}</strong>
                    <small>
                      {c.family
                        ? catalog.families[c.family]
                        : t("Multiple groups", "多个分组")}
                    </small>
                  </span>
                  <Pencil className="icon-inline" />
                </button>
              ))}
            </>
          ) : screen === "suggest" ? (
            <AnalyzeCategories
              catalog={catalog}
              busy={!!busy}
              run={(input) =>
                void run("Preparing suggestions…", async () => {
                  const result = await api.analyzeCategories(courseId, input);
                  setNotice(
                    result.checked +
                      " reviewed · " +
                      result.proposed +
                      " new suggestions. Your categories are unchanged.",
                  );
                  if (result.proposed) {
                    setScreen("review");
                    onUpdate();
                  }
                  setRevision((n) => n + 1);
                })
              }
            />
          ) : (
            <CategoryReview
              families={catalog.families}
              courseId={courseId}
              pending={screen === "review"}
              revision={revision}
              busy={!!busy}
              decide={(ids, action) =>
                void run("Saving…", async () => {
                  const result = await api.decideCategories(
                    courseId,
                    ids,
                    action,
                  );
                  setNotice(
                    result.changed +
                      " " +
                      (result.changed === 1 ? "item" : "items") +
                      " " +
                      {
                        undo: "restored",
                        dismiss: "dismissed",
                        accept: "applied",
                      }[action] +
                      ".",
                  );
                  setRevision((n) => n + 1);
                  onUpdate();
                })
              }
            />
          )}
        </div>
      )}
    </PaperLayer>
  );
}
