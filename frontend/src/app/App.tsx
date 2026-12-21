import { afterPopoverExit } from "../shared/ui/dismiss";
import { Feedback } from "../shared/ui/design/Information";
import { CanvasActivityProvider, useCanvasWake } from "../shared/ui/CanvasActivity";
import { useWorkspaceCourses } from "./useWorkspaceCourses";
import { FullName } from "../shared/ui/FullName";
import { MapLanguage } from "../shared/ui/MapLanguage";
import { LanguageProvider, useLanguage } from "../shared/ui/Language";
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router";
import {
  BookOpen,
  ClipboardCheck,
  Folder,
  Home,
  Mic,
  Menu,
  Network,
  NotebookTabs,
  PanelLeft,
  Sun,
} from "lucide-react";
import { MaterialsPage } from "../features/learning/MaterialsPage";

import { Today } from "../features/today/TodayPage";
import { Courses } from "../features/courses/CoursesPage";
import { SettingsPage } from "../features/settings/SettingsPage";

import "../style.css";
import "../shared/ui/motion.css";
import "../shared/ui/indicators.css";
import "../shared/ui/design/notebook.css";
import "../shared/ui/design/buttons.css";
import "../shared/ui/design/controls.css";
import "../shared/ui/design/components.css";
import "../shared/ui/design/details.css";
import "../shared/ui/design/scenes.css";
import { ConfirmationProvider } from "../shared/ui/design/Confirmation";

const KnowledgeGraphPage = lazy(() =>
  import("../features/knowledge/KnowledgeGraphPage").then((module) => ({
    default: module.KnowledgeGraphPage,
  })),
);
const LiveClassroomPage = lazy(() =>
  import("../features/live/LiveClassroomPage").then((module) => ({
    default: module.LiveClassroomPage,
  })),
);
const OfficeHours = lazy(() => import("../features/lens/OfficeHours"));
const LensPage = lazy(() =>
  import("../features/lens/LensPage").then((module) => ({
    default: module.LensPage,
  })),
);
const ExamPrepPage = lazy(() =>
  import("../features/exam/ExamPrepPage").then((module) => ({
    default: module.ExamPrepPage,
  })),
);
const PracticePage = lazy(() => import("../features/practice/PracticePage"));
const ApplicationPage = lazy(() =>
  import("../features/learning/ApplicationPage").then((module) => ({
    default: module.ApplicationPage,
  })),
);
const RecallPage = lazy(() =>
  import("../features/learning/RecallPage").then((module) => ({
    default: module.RecallPage,
  })),
);

const groups = [
  {
    label: "WORKSPACE",
    zh: "工作区",
    entries: [
      { title: "Today", zh: "今天", href: "/", icon: Home },
      { title: "Courses", zh: "我的课程", href: "/courses", icon: PanelLeft },
    ],
  },
  {
    label: "COURSE",
    zh: "当前课程",
    entries: [
      { title: "Materials", zh: "课程资料", href: "/materials", icon: Folder },
      { title: "Office Hours", zh: "课程答疑", href: "/lens", icon: BookOpen },
      { title: "Knowledge", zh: "知识地图", href: "/knowledge", icon: Network },
      { title: "Live Classroom", zh: "实时课堂", href: "/live", icon: Mic },
    ],
  },
  {
    label: "PREPARE",
    zh: "备考",
    entries: [
      {
        title: "Practice",
        zh: "练习",
        href: "/practice",
        icon: ClipboardCheck,
      },
      { title: "Exam Prep", zh: "考试准备", href: "/exam", icon: NotebookTabs },
    ],
  },
  {
    label: "",
    zh: "",
    entries: [{ title: "Settings", zh: "设置", href: "/settings", icon: Sun }],
  },
];

export function App() {
  return (
    <LanguageProvider>
      <CanvasActivityProvider>
        <ConfirmationProvider>
          <Workspace />
        </ConfirmationProvider>
      </CanvasActivityProvider>
    </LanguageProvider>
  );
}

const compactNav = window.matchMedia("(max-width: 760px)");

function Workspace() {
  const [mobile, setMobile] = useState(compactNav.matches);
  useEffect(() => {
    const resize = () => setMobile(compactNav.matches);
    compactNav.addEventListener("change", resize);
    return () => compactNav.removeEventListener("change", resize);
  }, []);
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    selected,
    activeCourse,
    labels,
    folders,
    courseError,
    refreshCourses,
    openCourse,
    imported,
  } = useWorkspaceCourses();
  useCanvasWake(activeCourse?.id);
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-mark" src="/saidtwice.svg" alt="" />
          <div>
            <strong>SaidTwice</strong>
          </div>
          {mobile && (
            <button
              className="button icon-only menu-toggle"
              popoverTarget="course-navigation"
              aria-label={t("Navigation menu", "导航菜单")}
            >
              <Menu className="icon-prominent" />
            </button>
          )}
        </div>
        <div
          id="course-navigation"
          popover={mobile ? "auto" : undefined}
        >
          {groups.map((group, index) => (
            <nav
              className="nav-group"
              aria-label={t(group.label, group.zh) || t("Settings", "设置")}
              key={`${group.label}-${index}`}
            >
              {group.label === "COURSE" ? (
                <div className="nav-course">
                  <span className="nav-heading">
                    {t(group.label, group.zh)}
                  </span>
                  {activeCourse && (
                    <FullName
                      name={[activeCourse.code, activeCourse.name]
                        .filter(Boolean)
                        .join(" · ")}
                      display={labels.get(activeCourse.id)}
                    />
                  )}
                </div>
              ) : (
                group.label && (
                  <div className="nav-heading">{t(group.label, group.zh)}</div>
                )
              )}
              {group.entries.map(({ title, zh, href, icon: Icon }) => (
                <NavLink
                  key={title}
                  className={({ isActive }) =>
                    `nav-link ${isActive ? "active" : ""}`
                  }
                  to={href}
                  onClick={(event) => {
                    if (!mobile || event.button !== 0 || event.metaKey ||
                        event.ctrlKey || event.altKey || event.shiftKey) return;
                    const menu = event.currentTarget.closest<HTMLElement>("[popover]");
                    if (!menu?.matches(":popover-open")) return;
                    event.preventDefault();
                    menu.hidePopover();
                    afterPopoverExit(menu, () => navigate(href));
                  }}
                >
                  <Icon className="icon-tool" />
                  <span>{t(title, zh)}</span>
                </NavLink>
              ))}
            </nav>
          ))}
        </div>
      </aside>
      <div className="workspace">
        <main
          className="content"
          data-page={location.pathname.slice(1) || "today"}
          key={location.pathname}
        >
          {courseError && (
            <Feedback tone="error" className="error-banner">
              {t("Cannot load courses", "无法加载课程")} · {courseError}{" "}
              <button className="button" type="button" onClick={refreshCourses}>
                {t("Retry", "重试")}
              </button>
            </Feedback>
          )}
          <Suspense fallback={<Feedback as="p" tone="loading">{t("Loading…", "加载中…")}</Feedback>}>
            <MapLanguage
              course={
                [
                  "/knowledge",
                  "/lens",
                  "/exam",
                  "/knowledge/recall",
                  "/exam/application",
                  "/practice",
                  "/live",
                ].includes(location.pathname)
                  ? activeCourse?.id
                  : undefined
              }
              graph={location.pathname === "/knowledge"}
            >
              <Routes>
                <Route
                  path="/office-hours"
                  element={<Navigate replace to="/lens" />}
                />
                <Route path="/" element={<Today />} />
                <Route
                  path="/courses"
                  element={
                    <Courses
                      courses={folders}
                      failed={Boolean(courseError)}
                      selected={selected}
                      onSelected={openCourse}
                      onRefresh={refreshCourses}
                    />
                  }
                />
                <Route
                  path="/overview"
                  element={<Navigate replace to="/materials" />}
                />
                <Route
                  path="/settings"
                  element={<SettingsPage onImported={imported} />}
                />
                <Route
                  path="/materials"
                  element={
                    <MaterialsPage
                      key={activeCourse?.id}
                      course={activeCourse}
                    />
                  }
                />
                <Route
                  path="/knowledge"
                  element={
                    <KnowledgeGraphPage
                      key={activeCourse?.id}
                      course={activeCourse}
                    />
                  }
                />
                <Route
                  path="/lens"
                  element={
                    new URLSearchParams(location.search).get("view") ===
                    "evidence" ? (
                      <LensPage course={activeCourse} />
                    ) : (
                      <OfficeHours course={activeCourse} />
                    )
                  }
                />
                <Route
                  path="/exam"
                  element={<ExamPrepPage course={activeCourse} />}
                />
                <Route
                  path="/knowledge/recall"
                  element={<RecallPage course={activeCourse} />}
                />
                <Route
                  path="/exam/application"
                  element={<ApplicationPage course={activeCourse} />}
                />
                <Route
                  path="/practice"
                  element={
                    <PracticePage
                      key={activeCourse?.id}
                      course={activeCourse}
                    />
                  }
                />
                <Route
                  path="/assignments"
                  element={<Navigate replace to="/materials" />}
                />
                <Route
                  path="/live"
                  element={<LiveClassroomPage course={activeCourse} />}
                />
              </Routes>
            </MapLanguage>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
