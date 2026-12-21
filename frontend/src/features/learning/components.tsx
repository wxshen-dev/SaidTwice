import { EmptyState } from "../../shared/ui/design/Information";
import { useLanguage } from "../../shared/ui/Language";
import { Link } from "react-router";
export { PageHeading as Heading } from "../../shared/ui/PageHeading";

export function CourseNeeded() {
  const { t } = useLanguage();

  return (
    <EmptyState className="panel learning-empty">
      <h2>{t("Choose a course first", "请先选择课程")}</h2>
      <Link className="button" to="/courses">
        {t("Open courses", "打开课程")}
      </Link>
    </EmptyState>
  );
}

export { Locator } from "../../shared/ui/Locator";
