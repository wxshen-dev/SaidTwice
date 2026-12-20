import { useCanvasRevision } from "../shared/ui/CanvasActivity";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { api, type Course, type CourseFolder } from "../shared/api";
import { courseLabels } from "../shared/ui/courseLabels";
import type { OpenCourse } from "../features/courses/directory";

type Catalog = { items: Course[]; total: number; folders?: CourseFolder[] };

export function useWorkspaceCourses() {
  const navigate = useNavigate();
  const location = useLocation();
  const inDirectory = location.pathname === "/courses";
  const lastSync = useCanvasRevision();
  const [catalog, setCatalog] = useState<Catalog>();
  const courses = catalog?.items ?? [];
  const needList = !inDirectory && !catalog;
  const [offPageCourse, setOffPageCourse] = useState<Course | null>(null);

  const [selected, setSelected] = useState<number | null>(() => {
    if (["/materials", "/exam", "/knowledge"].includes(location.pathname)) {
      const target = Number(new URLSearchParams(location.search).get("course"));
      if (Number.isSafeInteger(target) && target > 0) return target;
    }
    const saved =
      window.localStorage.getItem("saidtwice_course_id") ??
      window.localStorage.getItem("cyp_course_id");
    return saved ? Number(saved) : null;
  });
  const [courseError, setCourseError] = useState("");
  const [revision, setRevision] = useState(0);
  const refreshCourses = () => {
    if (!inDirectory) setCatalog(undefined);
    setRevision((version) => version + 1);
  };

  // Only Courses needs document metadata. Reuse its complete catalog on exit.
  useEffect(() => {
    setCourseError("");
    if (!inDirectory && !needList) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const folders = inDirectory
        ? await api.courseDirectory(signal)
        : undefined;
      const page = folders
        ? { items: folders, total: folders.length, folders }
        : await api.courses(signal);
      if (signal.aborted) return;
      setCatalog(page);
      setOffPageCourse(null);
      setSelected((current) =>
        current &&
        (page.total > page.items.length ||
          page.items.some((c) => c.id === current))
          ? current
          : ((folders ? folders.at(-1) : page.items[0])?.id ?? null),
      );
    }
    load().catch((error: Error) => {
      if (!signal.aborted) setCourseError(error.message);
    });
    return () => controller.abort();
  }, [inDirectory, needList, revision, lastSync]);

  const openCourse: OpenCourse = (course, source) => {
    if (!courses.some((item) => item.id === course.id))
      setOffPageCourse(course);
    setSelected(course.id);
    const anchor = source?.material_id
      ? `?course=${course.id}&material=${source.material_id}` +
        (source.passage_id ? "&passage=" + source.passage_id : "")
      : "";
    navigate("/materials" + anchor);
  };
  useEffect(() => {
    if (selected)
      window.localStorage.setItem("saidtwice_course_id", String(selected));
    else window.localStorage.removeItem("saidtwice_course_id");
    window.localStorage.removeItem("cyp_course_id");
  }, [selected]);

  // A saved selection or Materials link can point beyond the loaded course list.
  const listed = courses.find((course) => course.id === selected);
  const activeCourse =
    listed ?? (offPageCourse?.id === selected ? offPageCourse : null);
  const labels = useMemo(
    () =>
      courseLabels(
        activeCourse && !listed ? [...courses, activeCourse] : courses,
      ),
    [courses, activeCourse, listed],
  );
  useEffect(() => {
    if (
      inDirectory ||
      !selected ||
      activeCourse ||
      !catalog ||
      courses.length >= catalog.total
    )
      return;
    let current = true;
    api.course(selected).then(
      (course) => {
        if (current) setOffPageCourse(course);
      },
      (error: Error) => {
        if (current) setCourseError(error.message);
      },
    );
    return () => {
      current = false;
    };
  }, [selected, activeCourse, catalog, inDirectory]);

  function imported(id: number) {
    setSelected(id);
    refreshCourses();
  }
  return {
    selected,
    activeCourse,
    labels,
    folders: catalog?.folders,
    courseError,
    refreshCourses,
    openCourse,
    imported,
  };
}
