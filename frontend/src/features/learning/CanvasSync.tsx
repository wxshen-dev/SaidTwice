import { PaperPopover } from "../../shared/ui/design/PaperPopover";
import { ChevronDown, RefreshCw } from "lucide-react";
import { useLanguage } from "../../shared/ui/Language";

export type SyncMode = "daily" | "full" | "retry";

export function SyncButton({
  disabled,
  start,
}: {
  disabled: boolean;
  start: (mode: SyncMode) => void;
}) {
  const { t } = useLanguage();
  const options = t("Sync options", "同步选项");
  return (
    <div className="sync-controls">
      <button
        className="button primary"
        disabled={disabled}
        onClick={() => start("daily")}
      >
        <RefreshCw className="icon-inline" />
        {t("Sync Canvas", "同步 Canvas")}
      </button>
      <button
        className="button primary icon-only"
        disabled={disabled}
        aria-label={options}
        title={options}
        popoverTarget="canvas-sync-options"
      >
        <ChevronDown className="icon-tool" />
      </button>
      <PaperPopover
        id="canvas-sync-options"

        data-paper-menu
        role="group"
        aria-label={options}
      >
        <button
          className="button quiet"
          popoverTarget="canvas-sync-options"
          popoverTargetAction="hide"
          onClick={() => start("full")}
        >
          {t("Full sync", "完整同步")}
        </button>
        <small>
          {t(
            "Recheck access and download all supported files to verify their contents.",
            "重新检查权限，下载可读取的受支持文件并逐一校验。",
          )}
        </small>
      </PaperPopover>
    </div>
  );
}
