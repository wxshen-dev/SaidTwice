import { usePageTurn } from "../../shared/ui/usePageTurn";
import { Pager } from "../../shared/ui/design/Reading";
import { Feedback } from "../../shared/ui/design/Information";
import { Input, Select } from "../../shared/ui/design/Fields";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState } from "react";
import { ArrowRight, Undo2 } from "lucide-react";
import {
  api,
  type CategoryReview as Page,
  type Decision,
  type Catalog,
  type RunCategories,
} from "../../shared/api";

const pageSize = 12;
const providers = { codex_cli: "Codex CLI", claude_cli: "Claude CLI" };
const outcomes = {
  accepted: "Applied",
  dismissed: "Dismissed",
  superseded: "Outdated",
  undone: "Undone",
  unchanged: "Unchanged",
  pending: "Suggested",
};

export function AnalyzeCategories({
  catalog,
  run,
  busy,
}: {
  catalog: Catalog;
  run: (data: RunCategories) => void;
  busy: boolean;
}) {
  const { t } = useLanguage();

  const [provider, setProvider] = useState(catalog.providers[0]);
  const [all, setAll] = useState(false);
  const [model, setModel] = useState("");
  const [consent, setConsent] = useState(false);
  const count = all ? catalog.unlocked : catalog.eligible;
  return (
    <form
      className="organize-analysis"
      onSubmit={(e) => {
        e.preventDefault();
        if (consent && provider)
          run({
            provider,
            model,
            mode: all ? "all" : "changes",
            consent: true,
          });
      }}
    >
      <p>
        {catalog.eligible
          ? `${catalog.eligible} new or changed items. `
          : t("No new or changed items.", "没有新增或变更的资料。")}
        {t(
          "Locked items and transcripts excluded.",
          "已排除锁定项和课堂转写。",
        )}
      </p>
      {!catalog.providers.length ? (
        <Feedback as="p" className="organize-note">
          {t(
            "AI suggestions require cloud inference and a supported CLI.",
            "AI 分类需要启用云端推理并安装支持的 CLI。",
          )}
        </Feedback>
      ) : !catalog.unlocked ? (
        <Feedback as="p" className="organize-note">
          {t(
            "There are no unlocked materials to sort.",
            "没有可分类的未锁定资料。",
          )}
        </Feedback>
      ) : (
        <fieldset disabled={busy}>
          <div className="organize-grid">
            <label>
              {t("Review scope", "复核范围")}
              <Select
                value={all ? "all" : "changes"}
                onChange={(e) => {
                  setAll(e.target.value === "all");
                  setConsent(false);
                }}
              >
                <option value="changes">
                  {t("New or changed (", "新增或变更（")}
                  {catalog.eligible})
                </option>
                <option value="all">
                  {t("Revisit all unlocked (", "全部未锁定项（")}
                  {catalog.unlocked})
                </option>
              </Select>
            </label>
            <label>
              {t("Provider", "服务商")}
              <Select
                value={provider}
                onChange={(e) => {
                  setProvider(e.target.value as RunCategories["provider"]);
                  setConsent(false);
                }}
              >
                {catalog.providers.map((p) => (
                  <option key={p} value={p}>
                    {providers[p]}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <label>
            {t("Model ID (optional)", "模型编号（可选）")}
            <Input
              value={model}
              onChange={(e) => {
                setModel(e.target.value);
                setConsent(false);
              }}
              maxLength={100}
              placeholder={t("Use CLI default", "使用 CLI 默认值")}
            />
          </label>
          <label className="organize-check">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            {t("I authorize", "本次授权")} {providers[provider]}{" "}
            {t(
              "to send this course’s outline, titles, category examples and short source excerpts to the provider for this run. Usage may cost money.",
              "向服务商发送本课大纲、标题、分类示例及简短节选，可能产生费用。",
            )}
          </label>
          <div className="organize-actions">
            <button
              className="button primary"
              disabled={!consent || !count || count > 500}
            >
              {t("Generate suggestions (", "生成建议（")}
              {count})
            </button>
          </div>
          {count > 500 && (
            <Feedback as="p" tone="error">
              {t(
                "A review can include up to 500 materials. Choose a smaller scope.",
                "最多支持 500 份资料，请缩小范围。",
              )}
            </Feedback>
          )}
        </fieldset>
      )}
    </form>
  );
}

export function CategoryReview({
  families,
  courseId,
  pending,
  revision,
  busy,
  decide,
}: {
  families: Catalog["families"];
  courseId: number;
  pending: boolean;
  revision: number;
  busy: boolean;
  decide: (ids: number[], action: Decision) => void;
}) {
  const { t } = useLanguage();

  const [offset, setOffset] = useState(0);
  const pageTurn = usePageTurn(offset);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  useEffect(() => {
    const ctl = new AbortController();
    setPage(null);
    setSelected([]);
    api
      .categoryReview(courseId, pending, offset, pageSize, ctl.signal)
      .then((result) => {
        if (ctl.signal.aborted) return;
        if (offset && offset >= result.total)
          setOffset(Math.max(0, offset - pageSize));
        else setPage(result);
      })
      .catch((e) => {
        if (!ctl.signal.aborted) setError(e.message);
      });
    return () => ctl.abort();
  }, [courseId, pending, offset, revision]);
  if (error)
    return (
      <Feedback as="p" tone="error">
        {error}
      </Feedback>
    );
  if (!page)
    return (
      <Feedback as="p" tone="loading">
        {t("Loading review…", "加载建议中…")}
      </Feedback>
    );
  if (!page.total)
    return (
      <p>
        {pending
          ? t("No suggestions to review.", "暂无建议。")
          : t("No category changes yet.", "暂无分类变更。")}
      </p>
    );
  const choices = page.items
    .filter((r) => pending || r.can_undo)
    .map((r) => r.id);
  const all = choices.length > 0 && selected.length === choices.length;
  return (
    <div className="category-review">
      {!!choices.length && (
        <div className="review-tools">
          <label className="organize-check">
            <input
              type="checkbox"
              disabled={busy}
              checked={all}
              onChange={() => setSelected(all ? [] : choices)}
            />
            {t("Select page", "选择当前页")}
          </label>
          {pending && (
            <button
              className="button"
              disabled={!selected.length || busy}
              onClick={() => decide(selected, "dismiss")}
            >
              {t("Dismiss", "关闭")}
            </button>
          )}
          <button
            className="button primary"
            disabled={!selected.length || busy}
            onClick={() => decide(selected, pending ? "accept" : "undo")}
          >
            {!pending && <Undo2 className="icon-inline" />}
            {pending ? t("Apply", "应用") : t("Undo", "撤销")} (
            {selected.length})
          </button>
        </div>
      )}
      <div key={offset} className={"review-list " + pageTurn}>
        {page.items.map((row) => (
          <label className="review-entry list-row" key={row.id}>
            {(pending || row.can_undo) && (
              <input
                type="checkbox"
                disabled={busy}
                checked={selected.includes(row.id)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, row.id]
                      : selected.filter((i) => i !== row.id),
                  )
                }
              />
            )}
            <span className="review-copy">
              <span className="review-line">
                <strong title={row.title}>{row.title}</strong>
                <span className="review-change">
                  {(row.before || row.before_family) && (
                    <>
                      {row.before ?? families[row.before_family!]}{" "}
                      <ArrowRight className="icon-fine" />
                    </>
                  )}
                  <b>
                    {[row.after_family && families[row.after_family], row.after]
                      .filter(Boolean)
                      .join(" / ") || t("Automatic", "自动")}
                  </b>
                </span>
              </span>
              <span className="review-line">
                <span>{row.reason}</span>
                <small
                  title={[row.model, row.prompt_version]
                    .filter(Boolean)
                    .join(" / ")}
                >
                  {outcomes[row.state]} {" / "}
                  {row.provider === "user"
                    ? t("Manual", "手动")
                    : providers[row.provider as keyof typeof providers]}{" "}
                  {" / "}
                  {new Date(row.created_at).toLocaleDateString()}
                </small>
              </span>
              {pending && row.definition && <small>{row.definition}</small>}
            </span>
          </label>
        ))}
      </div>
      {page.total > pageSize && (
        <Pager
          className="library-pages"
          offset={offset}
          total={page.total}
          limit={pageSize}
          onMove={setOffset}
        />
      )}
    </div>
  );
}
