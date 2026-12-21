import { LayerLink } from "../../shared/ui/design/LayerLink";
import { usePageTurn } from "../../shared/ui/usePageTurn";
import { Pager } from "../../shared/ui/design/Reading";
import { X } from "lucide-react";
import { Feedback } from "../../shared/ui/design/Information";
import { PaperLayer } from "../../shared/ui/design/PaperLayer";
import { Input, SearchField, TextArea } from "../../shared/ui/design/Fields";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type MaterialPage, type PassagePage } from "../../shared/api";
import { Locator } from "../../shared/ui/Locator";
import { dismiss } from "../../shared/ui/dismiss";
import { FullName } from "../../shared/ui/FullName";
import "./new-concept.css";

type Props = {
  courseId: number;
  onClose: () => void;
  onSaved: (id: number) => void;
};

export function NewConceptDialog({ courseId, onClose, onSaved }: Props) {
  const { t } = useLanguage();

  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [files, setFiles] = useState<MaterialPage | null>(null);
  const [material, setMaterial] = useState<number | null>(null);
  const [part, setPart] = useState(0);
  const [page, setPage] = useState<PassagePage | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    setError("");
    setFiles(null);
    const timer = setTimeout(
      () => {
        api
          .materials(courseId, search.trim(), "ready", offset)
          .then((result) => {
            if (live) setFiles(result);
          })
          .catch((e) => {
            if (live) setError(e.message);
          });
      },
      search ? 250 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [courseId, search, offset]);
  useEffect(() => {
    if (!material) return;
    let live = true;
    setError("");
    setPage(null);
    setChosen(null);
    api
      .passages(courseId, material, part)
      .then((result) => {
        if (live) setPage(result);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [courseId, material, part]);
  function reset() {
    setChosen(null);
    setPart(0);
    setPage(null);
    setMaterial(null);
    setError("");
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!chosen || saving) return;
    setSaving(true);
    setError("");
    try {
      const concept = await api.createConcept(courseId, {
        title,
        summary,
        source_passage_id: chosen,
      });
      dismiss(dialog.current, () => onSaved(concept.id));
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  const file = files?.items.find((x) => x.id === material);
  const current = material ? page : files;
  const pageTurn = usePageTurn(material ? part : offset);
  return (
    <PaperLayer
      className="new-concept panel"
      aria-labelledby="new-title"
      ref={dialog}
      onDismiss={() => {
        if (!saving) dismiss(dialog.current, onClose);
      }}
    >
      <form onSubmit={save}>
        <header>
          <h2 id="new-title">{t("Add concept", "添加概念")}</h2>
          <button
            type="button"
            className="button compact quiet icon-only"
            aria-label={t("Close", "关闭")}
            disabled={saving}
            onClick={() => dismiss(dialog.current, onClose)}
          >
            <X aria-hidden />
          </button>
        </header>
        <fieldset disabled={saving}>
          <label>
            {t("Concept name", "概念名称")}
            <Input
              required
              maxLength={240}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            {t("In your own words", "用自己的话描述")}
            <TextArea
              required
              rows={3}
              maxLength={4000}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </label>
          {file ? (
            <div className="citation-heading">
              <button className="button compact" type="button" onClick={reset}>
                {t("Change file", "更换文件")}
              </button>
              <FullName name={file.title} />
            </div>
          ) : (
            <label>
              {t("Find a course material", "查找课程资料")}
              <SearchField
                placeholder={t("Search by title or module", "搜索标题或模块")}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setOffset(0);
                }}
              />
            </label>
          )}
          {file && <p>{t("Supporting passage", "引用段落")}</p>}
          <div
            className={"citation-list row-list " + pageTurn}
            key={material ? material + "-" + part : "files-" + offset}
          >
            {!current && !error && (
              <Feedback as="p" tone="loading">
                {t("Loading…", "加载中…")}
              </Feedback>
            )}
            {!material &&
              files?.items.map((f) => (
                <button
                  type="button"
                  key={f.id}
                  className="citation-file list-row"
                  title={f.title}
                  onClick={() => setMaterial(f.id)}
                >
                  <span className="indicator-label">{f.title}</span>
                </button>
              ))}
            {file &&
              page?.items.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  aria-pressed={chosen === p.id}
                  onClick={() => setChosen(p.id)}
                >
                  <Locator kind={p.locator_kind} index={p.locator_index} />
                  {p.text}
                </button>
              ))}
            {current && !current.total && (
              <p>
                {file ? (
                  t(
                    "No text available. Choose another file.",
                    "没有可用文本，请选择其他文件。",
                  )
                ) : search ? (
                  t("No matching materials.", "找不到对应资料。")
                ) : (
                  <>
                    {t("Add a readable file in ", "请先到")}
                    <LayerLink className="text-action" to="/materials">
                      {t("Materials", "课程资料")}
                    </LayerLink>
                    {t(" first.", "添加可阅读的文件。")}
                  </>
                )}
              </p>
            )}
          </div>
          {current && current.total > current.limit && (
            <Pager
              className="citation-pages"
              offset={current.offset}
              limit={current.limit}
              total={current.total}
              onMove={material ? setPart : setOffset}
            />
          )}
        </fieldset>
        {error && (
          <Feedback as="p" tone="error">
            {error}
          </Feedback>
        )}
        <div className="dialog-actions">
          <button
            className="button"
            type="button"
            disabled={saving}
            onClick={() => dismiss(dialog.current, onClose)}
          >
            {t("Cancel", "取消")}
          </button>
          <button
            className="button primary"
            disabled={saving || !chosen || !title.trim() || !summary.trim()}
          >
            {saving ? t("Saving…", "保存中…") : t("Save concept", "保存概念")}
          </button>
        </div>
      </form>
    </PaperLayer>
  );
}
