import { usePageTurn } from "../../shared/ui/usePageTurn";
import { Pager } from "../../shared/ui/design/Reading";
import { Badge, Feedback } from "../../shared/ui/design/Information";
import { materialTone } from "./materialTone";
import { PaperLayer } from "../../shared/ui/design/PaperLayer";
import { useMaterialLabel } from "./materialLanguage";
import { useLanguage } from "../../shared/ui/Language";
import { Fragment, useEffect, useRef, useState, type RefObject } from "react";
import {
  ExternalLink,
  Tag,
  Lock,
  LockKeyhole,
  FileText,
  X,
  ArrowLeft,
  Sparkles,
  File,
} from "lucide-react";
import {
  api,
  type LibrarySource,
  type CanvasFile,
  type CanvasImage,
  type PassagePage,
} from "../../shared/api";
import { CanvasFileCard } from "./CanvasFileCard";
import { LocalOriginal } from "./LocalOriginal";
import { References } from "./References";
import { dismiss } from "../../shared/ui/dismiss";
import { Locator } from "./components";
import { categoryIcons, formatOf, origins, statuses } from "./libraryLabels";
import { FullName } from "../../shared/ui/FullName";
import { SubmissionDetails } from "./SubmissionDetails";
import { safeExternalUrl } from "./externalUrl";

type Props = {
  dialog: RefObject<HTMLDialogElement | null>;
  courseId: number;
  source: LibrarySource;
  visibleModule?: string;
  anchor: number | null;
  onClose: () => void;
  onSaved: () => void;
  onCategory: () => void;
  compact: boolean;
};

function PreviewText({ text, ends }: { text: string; ends: number[] }) {
  const { t } = useLanguage();

  if (!ends.length) return <span>{text}</span>;
  const chars = Array.from(text);
  return (
    <span>
      {ends.map((end, i) => (
        <Fragment key={end}>
          {chars.slice(ends[i - 1] ?? 0, end).join("")}
          <small className="canvas-link-missing">
            {t("Unavailable in Canvas", "Canvas 中不可用")}
          </small>
        </Fragment>
      ))}
      {chars.slice(ends[ends.length - 1]).join("")}
    </span>
  );
}

export function MaterialInspector({
  dialog,
  courseId,
  source,
  visibleModule,
  anchor,
  compact,
  onClose,
  onSaved,
  onCategory,
}: Props) {
  const { t } = useLanguage();

  const [page, setPage] = useState<PassagePage | null>(null);
  const passages = page?.items ?? [];
  const total = page?.total ?? 0;
  const offset = page?.offset ?? 0;
  const pageTurn = usePageTurn(page?.offset);
  // Returning to the list clears the deep link, not the reader's page.
  const [location, setLocation] = useState<{
    anchor: number | null;
    offset: number | null;
  }>({ anchor, offset: null });
  if (anchor && anchor !== location.anchor)
    setLocation({ anchor, offset: null });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [references, setReferences] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const url = safeExternalUrl(source.html_url);
  const related = safeExternalUrl(source.related_url);
  const relatedLink = related && related !== url && (
    <a
      className="button"
      href={related}
      target="_blank"
      rel="noreferrer"
      title={
        source.related_locked
          ? t("Canvas has restricted access to this item", "Canvas 已限制访问")
          : t("Open related item in Canvas", "在 Canvas 打开相关内容")
      }
    >
      {source.related_locked && (
        <LockKeyhole
          className="icon-fine"
          aria-label={t("Restricted", "访问受限")}
        />
      )}
      {source.activity_kind === "quiz"
        ? t("Quiz", "测验")
        : t("Discussion", "讨论")}
      {!source.related_locked && (
        <ExternalLink className="icon-fine" aria-hidden />
      )}
    </a>
  );
  const material = source.material_id;
  const localOriginal =
    !!material &&
    (source.source_kind === "pdf" || source.source_kind === "attachment");
  const local = useMaterialLabel();
  const readable = !localOriginal && !!material && source.status === "ready";
  const canFind =
    readable &&
    source.resource_type === "assignments" &&
    source.family !== "exams" &&
    !source.locked &&
    !source.submission_locked &&
    !source.related_locked &&
    (source.activity_kind === "assignment" || !source.activity_kind);
  useEffect(() => {
    if (!material || !readable) return;
    let live = true;
    setError("");
    setLoading(true);
    setPage(null);

    api
      .passages(
        courseId,
        material,
        location.offset ?? 0,
        location.offset === null ? location.anchor : null,
      )
      .then((result) => {
        if (!live) return;
        setPage(result);
      })
      .catch((e) => live && setError(e.message))
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [courseId, material, readable, location, revision]);
  useEffect(() => {
    if (!anchor || !page?.items.some((p) => p.id === anchor)) return;
    const el = panel.current?.querySelector<HTMLElement>(
      ".passage-row.selected",
    );
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [anchor, page]);

  const focused = readable && !!anchor && !compact;
  const modules = [...new Set(source.modules)].filter(
    (name) => focused || name !== visibleModule,
  );
  const context = [
    ...new Set([
      ...(!source.submission_state
        ? [local(origins[source.origin]), local(formatOf(source))]
        : []),
      ...modules,
    ]),
  ]
    .filter((value) => value !== source.title)
    .join(" \u00b7 ");
  const closeSheet = () => dismiss(dialog.current, onClose);
  useEffect(() => {
    if (!focused) return;
    function back(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector("dialog[open], :popover-open") ||
        (event.target instanceof HTMLSelectElement &&
          CSS.supports("selector(:open)") &&
          event.target.matches(":open"))
      )
        return;
      onClose();
    }
    document.addEventListener("keydown", back);
    return () => document.removeEventListener("keydown", back);
  }, [focused, onClose]);
  function renderImage(image: CanvasImage, index: number) {
    return image.available ? (
      <img
        className="canvas-inline-image"
        key={index}
        src={api.inlineImageUrl(courseId, image.file_id)}
        alt={image.alt}
        loading="lazy"
      />
    ) : (
      <small className="canvas-image-missing" key={index}>
        {image.alt || t("Image", "图片")} ·{" "}
        {image.unavailable_in_canvas
          ? t("Unavailable in Canvas", "Canvas 中不可用")
          : t("No local copy", "没有本地副本")}
      </small>
    );
  }
  function renderFile(attachment: CanvasFile) {
    if (!material) return null;
    return (
      <CanvasFileCard
        key={attachment.file_id}
        file={attachment}
        courseId={courseId}
        materialId={material}
        onSaved={(saved) => {
          const update = (file: CanvasFile) =>
            file.file_id === saved.file_id
              ? { ...file, material_id: saved.material_id }
              : file;
          setPage(
            (current) =>
              current && {
                ...current,
                attachments: current.attachments.map(update),
                items: current.items.map((item) => ({
                  ...item,
                  pdfs: item.pdfs.map(update),
                })),
              },
          );
          onSaved();
        }}
      />
    );
  }
  const Icon = categoryIcons[source.category] ?? File;
  const categoryControl = source.source_key ? (
    <button
      className="button compact purpose-button"
      type="button"
      aria-label={t("Set category", "设置分类")}
      aria-haspopup="dialog"
      onClick={onCategory}
      title={
        (source.purpose ??
          (source.family_label ? local(source.family_label) : null) ??
          t("Category", "分类")) +
        (source.purpose_locked ? t(" (locked)", "（已锁定）") : "") +
        t(" · Change category", " · 修改分类")
      }
    >
      {source.purpose_locked ? (
        <Lock className="icon-inline" />
      ) : (
        <Tag className="icon-inline" />
      )}
      <span>
        {source.purpose ??
          (source.family_label ? local(source.family_label) : null) ??
          t("Set category", "设置分类")}
      </span>
    </button>
  ) : null;
  const contents = localOriginal ? (
    <LocalOriginal
      categoryControl={categoryControl}
      courseId={courseId}
      materialId={material}
      source={source}
      anchor={anchor}
      onClose={compact ? closeSheet : undefined}
    />
  ) : !material ? (
    <section className="file-summary">
      {compact && (
        <button
          className="button icon-only quiet"
          aria-label={t("Close details", "关闭详情")}
          onClick={closeSheet}
        >
          <X className="icon-tool" />
        </button>
      )}
      <span className="scene-art" data-art="library" aria-hidden />
      <FullName as="h2" compact name={source.title} />
      <SubmissionDetails source={source} />
      {context && (
        <div className="source-meta">
          <FullName name={context} />
        </div>
      )}
      {source.error ? (
        <Feedback as="p" tone="error">
          {source.error}
        </Feedback>
      ) : source.locked || source.status === "needs_access" ? (
        <p>{t("Restricted by Canvas", "Canvas 限制访问")}</p>
      ) : !url ? (
        <p>{t("No file link in Canvas.", "Canvas 未提供文件链接。")}</p>
      ) : null}
      <div className="source-actions">
        {categoryControl}
        {relatedLink}
        {url && (
          <a
            className="button primary"
            href={url}
            target="_blank"
            rel="noreferrer"
          >
            {t("Open in Canvas", "在 Canvas 打开")}{" "}
            <ExternalLink className="icon-inline" aria-hidden />
          </a>
        )}
      </div>
    </section>
  ) : (
    <div className="inspector-body" ref={panel}>
      <section className="panel source-details">
        <div className="detail-head">
          <Icon className="icon-prominent" aria-hidden />
          <FullName as="h2" compact name={source.title} />
          {compact && (
            <button
              className="button icon-only quiet"
              aria-label={t("Close details", "关闭详情")}
              onClick={closeSheet}
            >
              <X className="icon-tool" />
            </button>
          )}
        </div>
        <div className="source-subhead">
          {context && (
            <div className="source-meta">
              <FullName name={context} />
            </div>
          )}
          <div className="source-actions">
            {focused && (
              <button
                className="button"
                aria-label={t("Return to library", "返回资料库")}
                onClick={onClose}
              >
                <ArrowLeft className="icon-inline" /> {t("Library", "资料库")}
              </button>
            )}
            {canFind && (
              <button
                type="button"
                className={"button" + (references ? "" : " primary")}
                onClick={() => setReferences(!references)}
              >
                {references ? (
                  <ArrowLeft className="icon-inline" />
                ) : (
                  <Sparkles className="icon-inline" />
                )}
                {references
                  ? t("Instructions", "作业要求")
                  : t("Find references", "查找参考资料")}
              </button>
            )}
            {!references && categoryControl}
            {relatedLink}
            {source.source_kind !== "canvas_html" && (
              <a
                className="button"
                aria-label={t("Open original", "打开原件")}
                href={`/api/courses/${courseId}/materials/${material}/original`}
                target="_blank"
                rel="noreferrer"
              >
                <FileText className="icon-inline" /> {t("Original", "原件")}
              </a>
            )}
            {url && (
              <a
                className="button"
                href={url}
                aria-label={t("Open in Canvas", "在 Canvas 打开")}
                target="_blank"
                rel="noreferrer"
              >
                Canvas <ExternalLink className="icon-fine" />
              </a>
            )}
          </div>
        </div>
        <SubmissionDetails source={source} />
        {!readable && (
          <Badge
            tone={materialTone(source.status)}
            className={"status-chip " + source.status}
          >
            {local(statuses[source.status])}
          </Badge>
        )}
        {source.error && (
          <Feedback as="p" tone="error" className="form-error">
            {source.error}
          </Feedback>
        )}
        {source.locked && !source.related_locked && (
          <p>
            {t(
              "Canvas has locked this item in the module.",
              "Canvas 已锁定此项。",
            )}
          </p>
        )}
      </section>
      {canFind && references && (
        <References
          course={courseId}
          material={material}
          title={source.title}
        />
      )}
      {readable && (
        <section
          hidden={canFind && references}
          className="panel passage-panel motion-back"
        >
          {error && (
            <Feedback as="p" tone="error">
              {error}{" "}
              <button
                className="button"
                onClick={() => setRevision((n) => n + 1)}
              >
                {t("Retry", "重试")}
              </button>
            </Feedback>
          )}
          {loading ? (
            <Feedback as="p" tone="loading">
              {t("Loading preview…", "加载预览中…")}
            </Feedback>
          ) : (
            <>
              {!error && !passages.length && !page?.images.length && (
                <p>{t("No preview is available.", "暂无预览。")}</p>
              )}
              <div
                className={"passage-list " + pageTurn}
                tabIndex={0}
                aria-label={t("Document preview", "文件预览")}
                role="region"
                key={offset}
              >
                {page?.unavailable_links.map((label, i) => (
                  <small className="canvas-image-missing" key={i}>
                    {label} {t("· Unavailable in Canvas", "· Canvas 中不可用")}
                  </small>
                ))}
                {page?.images.map(renderImage)}
                {page?.attachments?.length ? (
                  <div className="passage-row">
                    {page.attachments.map(renderFile)}
                  </div>
                ) : null}
                {passages.map((p) => {
                  const quoted = anchor === p.id;
                  const linked = [...p.pdfs, ...p.files];
                  const onlyFiles =
                    linked.length > 0 &&
                    linked.map((file) => file.name).join(" ") === p.text;
                  return (
                    <div
                      key={p.id}
                      className={
                        "passage-row list-row" + (quoted ? " selected" : "")
                      }
                    >
                      {quoted && (
                        <Locator
                          kind={p.locator_kind}
                          index={p.locator_index}
                        />
                      )}
                      {(!onlyFiles ||
                        quoted ||
                        p.unavailable_after.length > 0) && (
                        <PreviewText text={p.text} ends={p.unavailable_after} />
                      )}
                      {p.images.map(renderImage)}
                      {linked.map(renderFile)}
                    </div>
                  );
                })}
              </div>
              {total > 20 && (
                <Pager
                  className="library-pages"
                  offset={offset}
                  total={total}
                  limit={20}
                  onMove={(offset) => setLocation({ ...location, offset })}
                  showPages
                  label={t("Reading pages", "阅读页")}
                />
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
  return compact ? (
    <PaperLayer
      kind="sheet"
      className="material-inspector library-dialog"
      ref={dialog}
      aria-label={t("Material details", "资料详情")}
      onDismiss={closeSheet}
    >
      {contents}
    </PaperLayer>
  ) : (
    <aside
      className={"material-inspector" + (focused ? " reading-mode" : "")}
      aria-label={t("Material details", "资料详情")}
    >
      {contents}
    </aside>
  );
}
