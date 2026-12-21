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
    dismiss(modal.current, () => {
      modal.current?.close();
      modal.current?.removeAttribute("data-closing");
      setTab(null);
    });
  }
  return (
    <>
      <button
        className="button"
        onClick={() => {
          setTab("connections");
          modal.current?.showModal();
        }}
      >
        <Pencil aria-hidden />
        {t("Edit map", "编辑地图")}
      </button>
      <dialog
        ref={modal}
        aria-label={t("Edit map", "编辑地图")}
        className="panel graph-editor map-tools"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <header>
          <button
            className="button compact"
            aria-pressed={tab === "connections"}
            onClick={() => setTab("connections")}
          >
            {t("Add links", "新增关联")}
          </button>
          {metadata && (
            <button
              className="button compact"
              aria-pressed={tab === "metadata"}
              onClick={() => setTab("metadata")}
            >
              {t("Edit labels", "编辑标签")}
            </button>
          )}
          {routes && (
            <button
              className="button compact"
              aria-pressed={tab === "routes"}
              onClick={() => setTab("routes")}
            >
              {t("Routes", "推理路线")}
            </button>
          )}
          <button className="button compact icon-only quiet" aria-label={t("Close", "关闭")} onClick={close}>
            <X size={16} />
          </button>
        </header>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {tab && (
          <div className="map-tools-content">
            <div hidden={tab !== "connections"}>{children}</div>
            <div hidden={tab !== "metadata"}>{metadata}</div>
            <div hidden={tab !== "routes"}>{routes}</div>
          </div>
        )}
      </dialog>
    </>
  );
}
