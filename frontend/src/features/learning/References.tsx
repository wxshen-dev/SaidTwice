import { Feedback } from "../../shared/ui/design/Information";
import { useLanguage } from "../../shared/ui/Language";
import { useEffect, useState } from "react";
import {
  Download,
  ExternalLink,
  FileText,
  Sparkles,
  Link2,
  MessageSquareText,
  Headphones,
} from "lucide-react";
import {
  referenceApi,
  type ReferencePack,
  type ReferenceItem,
} from "../../shared/api/references";
import { OpenLocalOriginal } from "./LocalOriginal";
import { safeExternalUrl } from "./externalUrl";
import "./references.css";

function Item({ item, course }: { item: ReferenceItem; course: number }) {
  const { t } = useLanguage();

  const html = item.kind === "canvas_html",
    lecture = item.kind === "lecture_transcript";
  const Icon = html ? MessageSquareText : lecture ? Headphones : FileText;
  const status = item.local_match
    ? "Text match"
    : item.attached
      ? "Attached"
      : "AI suggestion";
  const file = item.material_id;
  const pages =
    item.kind === "pdf"
      ? [
          ...new Set([
            ...(item.page ? [item.page] : []),
            ...item.related_pages,
          ]),
        ].sort((a, b) => a - b)
      : [];
  return (
    <div className="ref-item">
      <Icon className="icon-tool" aria-hidden />
      <div>
        <div className="ref-row">
          <strong>{item.title}</strong>
          {html || lecture ? (
            <a
              className="button"
              href={`/materials?course=${course}&material=${file}${item.passage_id ? "&passage=" + item.passage_id : ""}`}
              target="_blank"
              rel="noreferrer"
            >
              {t("Open source", "打开来源")} <ExternalLink className="icon-fine" />
            </a>
          ) : (
            <OpenLocalOriginal
              courseId={course}
              materialId={file}
              extension={item.kind}
            />
          )}
        </div>
        <p>
          <span>{status}</span> · {item.reason}
        </p>
        {pages.length > 0 && (
          <p className="ref-pages">
            {pages.length === 1
              ? t("Suggested page", "建议阅读页")
              : t("Suggested pages", "建议阅读页")}{" "}
            {pages.join(", ")}
          </p>
        )}
      </div>
    </div>
  );
}

export function References({
  course,
  material,
  title,
}: {
  course: number;
  material: number;
  title: string;
}) {
  const { t } = useLanguage();

  const [pack, setPack] = useState<ReferencePack | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [restricted, setRestricted] = useState(false);
  const [policy, setPolicy] = useState<string | null>(null);
  const [mode, setMode] = useState<
    "loading" | "consent" | "running" | "ready" | "error"
  >("loading");
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    referenceApi
      .saved(course, material, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setPack(data.pack);
        setEnabled(data.enabled);
        setRestricted(data.restricted);
        setPolicy(data.policy_excerpt);
        setMode(data.pack ? "ready" : "consent");
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e.message);
          setMode("error");
        }
      });
    return () => controller.abort();
  }, [course, material]);
  async function find() {
    setError("");
    setMode("running");
    try {
      setPack(await referenceApi.find(course, material));
      setMode("ready");
    } catch (e) {
      setError((e as Error).message);
      setMode(pack ? "ready" : "consent");
    }
  }
  async function download() {
    setDownloading(true);
    setError("");
    try {
      await referenceApi.download(course, material, title);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDownloading(false);
    }
  }
  const total = pack ? pack.items.length + pack.links.length : 0;
  return (
    <section
      className="reference-pane motion-forward"
      aria-label={t("Assignment references", "作业参考资料")}
    >
      <div className="ref-row ref-top">
        <h3>{t("References", "参考资料")}</h3>
        {(mode === "ready" || mode === "consent") && (
          <div className="ref-buttons">
            {enabled && mode === "ready" && (
              <button
                className="button"
                onClick={() => {
                  setError("");
                  setMode("consent");
                }}
              >
                {t("Refresh", "刷新")}
              </button>
            )}
            <button
              className={pack ? "button primary" : "button"}
              disabled={downloading}
              onClick={download}
              title={t(
                "Assignment instructions, available rubric and local files",
                "作业要求、已有评分标准和本地文件",
              )}
            >
              <Download className="icon-inline" />
              {downloading
                ? t("Preparing…", "准备中…")
                : pack
                  ? t("Download ZIP", "下载 ZIP")
                  : t("Assignment ZIP", "作业资料包")}
            </button>
          </div>
        )}
      </div>
      <div className="ref-list" tabIndex={0}>
        {error && <Feedback as="p" tone="error">{error}</Feedback>}
        {mode === "loading" && (
          <Feedback as="p">
            {t("Checking saved references…", "检查已保存的参考资料…")}
          </Feedback>
        )}
        {mode === "running" && (
          <Feedback as="p">
            {t(
              "Finding course references with Codex…",
              "Codex 正在查找课程参考资料…",
            )}
          </Feedback>
        )}
        {mode === "consent" && restricted && (
          <p>
            {t(
              "AI use is restricted for this assignment.",
              "此作业限制使用 AI。",
            )}
          </p>
        )}
        {mode === "consent" && !enabled && !restricted && (
          <p>
            {t(
              "To search with Codex, set CODEX_REFERENCES_ENABLED=true in the local .env file and restart the backend.",
              "在本机 .env 设置 CODEX_REFERENCES_ENABLED=true 并重启后端即可使用 Codex。",
            )}
          </p>
        )}
        {mode === "consent" && enabled && (
          <div className="ref-confirm">
            <p>
              {t(
                "If your course allows it, send instructions, material titles and excerpts to OpenAI once using your ChatGPT account.",
                "仅在课程允许时，通过你的 ChatGPT 账号向 OpenAI 发送一次作业要求、资料标题和节选。",
              )}
            </p>
            {policy && (
              <p>
                {t("From the instructions ·", "作业要求提及 ·")} {policy}
              </p>
            )}
            <div className="ref-buttons">
              <button className="button primary" onClick={find}>
                <Sparkles className="icon-inline" />
                {t("Find with Codex", "用 Codex 查找")}
              </button>
              {pack && (
                <button
                  className="button"
                  onClick={() => setMode("ready")}
                >
                  {t("Cancel", "取消")}
                </button>
              )}
            </div>
          </div>
        )}
        {mode === "ready" && pack && (
          <>
            {pack.outdated && (
              <Feedback as="p">
                {t("Some sources changed.", "部分资料已更新。")}
                {enabled &&
                  t(
                    "Refresh to check for replacements.",
                    "请刷新以核对替代资料。",
                  )}
              </Feedback>
            )}
            {pack.limited && (
              <p>
                {t(
                  "Searched the 150 highest-ranked candidates.",
                  "已检索排名前 150 的资料。",
                )}
              </p>
            )}
            {!total && !pack.unmatched_titles.length && (
              <p>{t("No additional sources found.", "未找到其他资料。")}</p>
            )}
            {pack.items.map((item) => (
              <Item key={item.material_id} item={item} course={course} />
            ))}
            {pack.links.map((value) => {
              const href = safeExternalUrl(value);
              return href ? (
                <a
                  className="ref-item"
                  key={value}
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Link2 className="icon-tool" />
                  <div>
                    <strong>
                      {new URL(href).hostname} <ExternalLink className="icon-fine" />
                    </strong>
                    <p>
                      {t("Linked in instructions ·", "要求中关联 ·")}{" "}
                      {new URL(href).pathname
                        .split("/")
                        .filter(Boolean)
                        .pop()
                        ?.replaceAll("-", " ")}
                    </p>
                  </div>
                </a>
              ) : null;
            })}
            {pack.unmatched_titles.map((name) => (
              <div key={name} className="ref-item">
                <FileText className="icon-tool" aria-hidden />
                <div>
                  <strong>{name}</strong>
                  <p>
                    {/\bcase study\b/i.test(title) && title.endsWith(name)
                      ? t("Assigned case study", "指定案例")
                      : t(
                          "Reference from the assignment instructions",
                          "作业要求提及的参考资料",
                        )}
                  </p>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}
