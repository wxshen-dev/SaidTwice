import type { ReactNode } from "react";
import type { Course } from "../api";
import { FullName } from "./FullName";

export function PageHeader({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <header className={`page-heading ${className}`}>{children}</header>;
}

export function PageHeading({
  course,
  className,
  title,
  subtitle,
  action,
}: {
  course?: Pick<Course, "code" | "name"> | null;
  className?: string;
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
}) {
  const identity =
    course?.code && course.code !== course.name
      ? [course.code, course.name].filter(Boolean).join(" · ")
      : course?.name;
  return (
    <PageHeader className={className}>
      <div>
        {identity && (
          <div className="eyebrow course-identity">
            <FullName name={identity} />
          </div>
        )}
        <h1>{title}</h1>
        {typeof subtitle === "string" ? <p>{subtitle}</p> : subtitle}
      </div>
      {action}
    </PageHeader>
  );
}
