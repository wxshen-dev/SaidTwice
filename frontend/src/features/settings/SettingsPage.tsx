import { Badge, Feedback } from "../../shared/ui/design/Information";
import { AutoSync } from "./AutoSync";
import { useCanvasActivity } from "../../shared/ui/CanvasActivity";
import { LanguageModes, useLanguage } from "../../shared/ui/Language";
import { useEffect, useState } from "react";
import {
  api,
  type CanvasCourse,
  type CanvasPreview,
  type CanvasStatus,
  type CanvasSync,
  type InferenceStatus,
} from "../../shared/api";
import { Link, useLocation } from "react-router";
import { CanvasProgress } from "../../shared/ui/CanvasProgress";
import { PageHeading } from "../../shared/ui/PageHeading";

export function SettingsPage({
  onImported,
}: {
  onImported: (id: number) => void;
}) {
  const { hash } = useLocation();
  const { refresh } = useCanvasActivity();
  useEffect(() => {
    if (hash === "#canvas") document.getElementById("canvas")?.focus();
  }, [hash]);
  const [canvasStatus, setCanvasStatus] = useState<CanvasStatus | null>(null);
  const [canvasCourses, setCanvasCourses] = useState<CanvasCourse[]>([]);
  const [canvasPreview, setCanvasPreview] = useState<CanvasPreview | null>(
    null,
  );
  const [canvasBusy, setCanvasBusy] = useState(false);
  const [canvasError, setCanvasError] = useState("");
  const [canvasVerified, setCanvasVerified] = useState(false);
  const [canvasLocalCourse, setCanvasLocalCourse] = useState<number | null>(
    null,
  );
  const [canvasSync, setCanvasSync] = useState<CanvasSync | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tools, setTools] = useState<InferenceStatus | null>(null);
  useEffect(() => {
    api
      .inferenceStatus()
      .then(setTools)
      .catch((issue) => setError((issue as Error).message));
  }, []);
  useEffect(() => {
    api
      .canvasStatus()
      .then(setCanvasStatus)
      .catch((issue) => setCanvasError((issue as Error).message));
  }, []);
  const resetCanvasSelection = () => {
    setCanvasPreview(null);
    setCanvasLocalCourse(null);
    setCanvasSync(null);
    setNotice("");
  };
  const checkCanvas = async () => {
    setCanvasBusy(true);
    setCanvasError("");
    resetCanvasSelection();
    try {
      const result = await api.canvasTest();
      setCanvasCourses(result.items);
      setCanvasVerified(result.connected);
    } catch (issue) {
      setCanvasVerified(false);
      setCanvasError((issue as Error).message);
    } finally {
      setCanvasBusy(false);
    }
  };
  const previewCanvas = async (id: number) => {
    resetCanvasSelection();
    setCanvasBusy(true);
    setCanvasError("");
    try {
      setCanvasPreview(await api.canvasPreview(id));
    } catch (issue) {
      setCanvasError((issue as Error).message);
    } finally {
      setCanvasBusy(false);
    }
  };
  const importCanvas = async () => {
    if (!canvasPreview) return;
    setCanvasBusy(true);
    setCanvasError("");
    try {
      const result = await api.canvasImport(canvasPreview.external_course_id);
      setCanvasLocalCourse(result.course_id);
      onImported(result.course_id);
      setNotice(
        result.created
          ? t("Canvas course added locally.", "课程已添加到本机。")
          : t("Existing local Canvas course selected.", "已选择本机的现有课程。"),
      );
    } catch (issue) {
      setCanvasError((issue as Error).message);
    } finally {
      setCanvasBusy(false);
    }
  };
  const syncCanvas = async (retry = false) => {
    if (!canvasLocalCourse) return;
    setCanvasSync(null);
    setCanvasBusy(true);
    setCanvasError("");
    try {
      setCanvasSync(
        retry && canvasSync
          ? await api.canvasRetry(canvasLocalCourse, canvasSync.run_id)
          : await api.canvasSync(canvasLocalCourse, true),
      );
      refresh();
    } catch {
      setCanvasError(
        t(
          "Couldn’t sync materials. Check your Canvas connection and try again.",
          "同步失败，请检查 Canvas 连接后重试。",
        ),
      );
    } finally {
      setCanvasBusy(false);
    }
  };
  const { error: languageError, t } = useLanguage();
  return (
    <>
      <PageHeading title={t("Settings", "设置")} />
      <div className="panel preferences">
        <section className="settings-panel language-settings">
          <div>
            <h3 id="language-title">{t("Language", "语言")}</h3>
            {languageError && <Feedback as="span" tone="error">{languageError}</Feedback>}
          </div>
          <LanguageModes />
        </section>
        {error && (
          <Feedback tone="error" className="error-banner">
            {error}
          </Feedback>
        )}
        {notice && (
          <Feedback tone="success" className="success-banner">
            {notice}
          </Feedback>
        )}
        <section id="canvas" tabIndex={-1} className="settings-panel connection-setting">
          <div className="status-row">
            <h3>{t("Canvas connection", "Canvas 连接")}</h3>
            <Badge tone={canvasVerified ? "success" : canvasStatus?.configured ? "attention" : "neutral"} className="tag">
              {canvasVerified
                ? t("Verified this session", "本次已验证")
                : canvasStatus?.configured
                  ? t("Configured, unverified", "已配置，未验证")
                  : t("Not configured", "未配置")}
            </Badge>
            {canvasStatus?.base_url && <span>{canvasStatus.base_url}</span>}
          </div>
          <button
            className="button primary"
            disabled={!canvasStatus?.configured || canvasBusy}
            onClick={() => void checkCanvas()}
          >
            {t("Test read-only connection", "测试只读连接")}
          </button>
          {canvasBusy && !canvasLocalCourse && (
            <Feedback as="p">{t("Checking Canvas…", "检查 Canvas 中…")}</Feedback>
          )}
          {canvasError && (
            <Feedback as="p" tone="error" className="form-error">
              {canvasError}
            </Feedback>
          )}
        </section>
        {canvasStatus?.configured && <AutoSync />}
        {canvasVerified && (
          <section className="settings-panel">
            <h3>{t("Choose a course", "选择课程")}</h3>
            {canvasCourses.length ? (
              <div className="canvas-choices">
                {canvasCourses.map((course) => (
                  <div className="canvas-course" key={course.id}>
                    <div>
                      <strong>{course.name}</strong>
                      {course.course_code &&
                        course.course_code !== course.name && (
                          <span>{course.course_code}</span>
                        )}
                    </div>
                    <button
                      className="button"
                      disabled={canvasBusy}
                      onClick={() => void previewCanvas(course.id)}
                    >
                      {t("Preview modules", "预览模块")}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p>
                {t(
                  "No accessible student courses were returned.",
                  "未找到可访问的学生课程。",
                )}
              </p>
            )}
            {canvasPreview && (
              <div className="canvas-preview">
                <h4>
                  {t("Preview ·", "预览 ·")} {canvasPreview.modules.length}{" "}
                  modules
                </h4>
                <p>
                  {
                    canvasCourses.find(
                      (c) => c.id === canvasPreview.external_course_id,
                    )?.name
                  }
                </p>
                {canvasPreview.modules.map((module) => (
                  <div key={module.id}>
                    <strong>{module.name}</strong>
                    <span>{module.items.length} items</span>
                    {module.items.map((item) => (
                      <small key={item.id}>
                        {item.type}: {item.title}
                      </small>
                    ))}
                  </div>
                ))}
              </div>
            )}
            {canvasPreview && !canvasLocalCourse && (
              <button className="button" disabled={canvasBusy} onClick={() => void importCanvas()}>
                {t("Add this course locally", "添加到本机")}
              </button>
            )}
            {canvasLocalCourse && (
              <div className="canvas-sync-actions">
                {!canvasSync && (
                  <p>
                    {t(
                      "Sync materials and submission status. Your submitted files stay in Canvas.",
                      "同步课程资料和提交状态，已提交的文件仍留在 Canvas。",
                    )}
                  </p>
                )}
                {canvasSync && !canvasSync.sync_failed ? (
                  <Feedback as="p">
                    {canvasSync.resource_count}{" "}
                    {t("course items checked.", "项已检查。")}{" "}
                    <Link to="/materials">
                      {t("Open Materials", "打开课程资料")}
                    </Link>
                  </Feedback>
                ) : (
                  <button
                    className="button"
                    disabled={canvasBusy}
                    onClick={() => void syncCanvas(!!canvasSync?.sync_failed)}
                  >
                    {canvasSync?.sync_failed
                      ? t("Retry sync", "重试同步")
                      : t("Sync sources", "同步资料")}
                  </button>
                )}
                {canvasBusy && <CanvasProgress id={canvasLocalCourse} />}
                {canvasSync?.sync_failed && (
                  <Feedback as="p" tone="error">
                    {t(
                      "Canvas couldn’t finish syncing.",
                      "Canvas 未完成同步。",
                    )}
                  </Feedback>
                )}
              </div>
            )}
          </section>
        )}
        <section className="settings-panel ai-tools-setting">
          <h3>{t("Local AI tools", "本机 AI 工具")}</h3>
          {tools && (
            <>
              <div className="installed-tools">
                <span>
                  Codex CLI ·{" "}
                  {tools.codex_cli_found
                    ? t("Installed", "已安装")
                    : t("Not found", "未找到")}
                </span>
                <span>
                  Claude CLI ·{" "}
                  {tools.claude_cli_found
                    ? t("Installed", "已安装")
                    : t("Not found", "未找到")}
                </span>
              </div>
              <p>
                {tools.study_cli_enabled
                  ? t(
                      "Each AI request needs approval and may use cloud quota.",
                      "每次 AI 请求均需确认，可能消耗云端额度。",
                    )
                  : t(
                      "Course map and classroom AI requests are off. To allow requests, set STUDY_CLI_ENABLED=true in .env and restart the backend.",
                      "地图生成和课堂 AI 已关闭。在 .env 中设置 STUDY_CLI_ENABLED=true 并重启后端可启用请求。",
                    )}
              </p>
            </>
          )}
        </section>
        <section className="settings-panel">
          <h3>{t("Data policy", "数据使用")}</h3>
          <p>
            {t(
              "Canvas is read-only. Files and study history stay local. Sharing excerpts requires approval.",
              "Canvas 只读。文件与学习记录保存在本机，分享节选须经确认。",
            )}
          </p>
        </section>
      </div>
    </>
  );
}
