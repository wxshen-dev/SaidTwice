import { Feedback } from "../../shared/ui/design/Information";
import { PaperLayer } from "../../shared/ui/design/PaperLayer";
import { Tabs } from "../../shared/ui/design/Tabs";
import { useRef, useState, type ReactNode } from "react";
import { Pencil, X } from "lucide-react";
import { useLanguage } from "../../shared/ui/Language";
import { dismiss } from "../../shared/ui/dismiss";

export function MapTools({
  children,
  routes,
  metadata,
  notice,
  error,
}: {
  children: ReactNode;
  routes: ReactNode;
  metadata: ReactNode;
  notice: string;
  error: string;
}) {
  const { t } = useLanguage();
  const modal = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<"connections" | "metadata" | "routes" | null>(
    null,
  );
  function close() {
    dismiss(modal.current, () => setTab(null));
  }
  return (
    <>
      <button
        className="button"
        onClick={() => {
          setTab("connections");
        }}
      >
        <Pencil aria-hidden />
        {t("Edit map", "编辑地图")}
      </button>
      {tab && (
        <PaperLayer
          ref={modal}
          aria-label={t("Edit map", "编辑地图")}
          className="panel graph-editor map-tools"
          onDismiss={close}
        >
          <Tabs as="header" className="editor-tabs">
            <button
              aria-pressed={tab === "connections"}
              onClick={() => setTab("connections")}
            >
              {t("Add links", "新增关联")}
            </button>
            {metadata && (
              <button
                aria-pressed={tab === "metadata"}
                onClick={() => setTab("metadata")}
              >
                {t("Edit labels", "编辑标签")}
              </button>
            )}
            {routes && (
              <button
                aria-pressed={tab === "routes"}
                onClick={() => setTab("routes")}
              >
                {t("Routes", "推理路线")}
              </button>
            )}
            <button
              className="button compact icon-only quiet"
              aria-label={t("Close", "关闭")}
              onClick={close}
            >
              <X className="icon-tool" />
            </button>
          </Tabs>
          {error && (
            <Feedback as="p" tone="error">
              {error}
            </Feedback>
          )}
          {notice && <Feedback as="p">{notice}</Feedback>}
          <div className="map-tools-content">
            <div hidden={tab !== "connections"}>{children}</div>
            <div hidden={tab !== "metadata"}>{metadata}</div>
            <div hidden={tab !== "routes"}>{routes}</div>
          </div>
        </PaperLayer>
      )}
    </>
  );
}
