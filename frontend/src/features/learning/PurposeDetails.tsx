import { SlideRegion } from "../../shared/ui/design/SlideRegion";
import { moveMenuFocus } from "../../shared/ui/usePicker";
import { useLanguage } from "../../shared/ui/Language";
import { useRef } from "react";
import { ChevronDown, FolderPen, History, Tags } from "lucide-react";
import type { LibraryPage } from "../../shared/api";
import { childPurposeLabel } from "./libraryLabels";

type Props = {
  expanded: boolean;
  group: LibraryPage["groups"][number];
  detail: LibraryPage["detail"];
  showAll: boolean;
  choose: (id: LibraryPage["detail"]) => void;
};

export function PurposeDetails({
  expanded,
  group,
  detail,
  showAll,
  choose,
}: Props) {
  const { t } = useLanguage();

  return (
    <SlideRegion id={"purpose-" + group.key} open={expanded}>
      <section
        className="purpose-details"
        aria-label={t("Subcategories", "子类")}
      >
        {showAll && (
          <button type="button" data-detail={0} onClick={() => choose(0)}>
            {t("All", "全部")} {group.title.toLowerCase()}
          </button>
        )}
        <div className="purpose-options row-list">
          {group.children.map((child) => {
            const label = childPurposeLabel(group.title, child.title);
            return (
              <button
                type="button"
                key={child.id}
                data-detail={child.id}
                title={label}
                aria-pressed={child.id === detail}
                onClick={() => choose(child.id)}
              >
                <strong className="indicator-label">{label}</strong>
                <span className="paper-count">{child.count}</span>
              </button>
            );
          })}
        </div>
      </section>
    </SlideRegion>
  );
}

export type CategoryAction = "categories" | "suggest" | "history";

export function CategoryMenu({
  open,
}: {
  open: (action: CategoryAction) => void;
}) {
  const { t } = useLanguage();

  const menu = useRef<HTMLDetailsElement>(null);
  function close() {
    const node = menu.current!;
    node.open = false;
    node.querySelector("summary")?.focus();
  }
  function choose(action: CategoryAction) {
    close();
    open(action);
  }
  return (
    <details
      ref={menu}
      className="category-menu"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (!event.currentTarget.open) return;
        if (event.key === "Escape") close();
        else moveMenuFocus(event);
      }}
    >
      <summary>
        {t("Manage", "管理")}{" "}
        <ChevronDown className="icon-inline" aria-hidden />
      </summary>
      <div>
        <button onClick={() => choose("categories")}>
          <FolderPen className="icon-inline" />
          {t("Edit subcategories", "编辑子类")}
        </button>
        <button onClick={() => choose("suggest")}>
          <Tags className="icon-inline" />
          {t("Get AI suggestions", "获取 AI 建议")}
        </button>
        <button onClick={() => choose("history")}>
          <History className="icon-inline" />
          {t("History & undo", "历史和撤销")}
        </button>
      </div>
    </details>
  );
}
