import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import type { CalendarItem, CourseSummary } from "@eui/shared";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import { useI18n, type MessageKey } from "../i18n";

const KIND_KEYS: Record<CalendarItem["kind"], MessageKey> = {
  deadline: "deadline",
  lecture: "lecture",
  lab: "lab",
  exam: "exam",
  other: "other",
};

interface Collision {
  windowStart: string;
  windowEnd: string;
  items: { id: string; courseCode: string; title: string; kind: string; at: string }[];
  courseCodes: string[];
  sharedStudents: number;
  severity: "warning" | "high";
}

const COLLISION_KIND_KEYS: Record<string, MessageKey> = {
  assignment: "notifAssignment",
  quiz: "notifQuiz",
  exam: "examLabel",
};

/** Stable hue per course code so a student's courses stay visually distinct. */
function hueFor(code: string): number {
  let hash = 0;
  for (let i = 0; i < code.length; i++) hash = (hash * 31 + code.charCodeAt(i)) % 360;
  return hash;
}

export function DashboardPage() {
  const { user } = useAuth();
  const { t, locale } = useI18n();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [upcoming, setUpcoming] = useState<CalendarItem[]>([]);
  const [collisions, setCollisions] = useState<Collision[]>([]);
  const [error, setError] = useState<string | null>(null);

  const canCreate = user && ["professor", "coordinator", "admin"].includes(user.role);

  async function refresh() {
    const [courseData, calendarData, radarData] = await Promise.all([
      api<{ courses: CourseSummary[] }>("/api/courses"),
      api<{ items: CalendarItem[] }>("/api/calendar"),
      api<{ collisions: Collision[] }>("/api/airtraffic/collisions"),
    ]);
    setCourses(courseData.courses);
    const now = new Date().toISOString();
    setUpcoming(calendarData.items.filter((i) => i.startsAt >= now).slice(0, 8));
    setCollisions(radarData.collisions);
  }

  useEffect(() => {
    refresh().catch(() => setError(t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (courses === null) return <p>{t("loading")}</p>;

  return (
    <>
      {error && <p className="error">{error}</p>}
      <h1>{t("myCourses")}</h1>
      {courses.length === 0 && <p className="muted">{t("noCourses")}</p>}
      <div className="grid">
        {courses.map((course) => (
          <Link
            key={course.id}
            to={`/courses/${course.id}`}
            className="card course-card"
            style={{ ["--course-hue" as string]: String(hueFor(course.code)) }}
          >
            <h3>{locale === "ar" ? course.titleAr : course.titleEn}</h3>
            <p className="course-meta">
              {course.code} · {course.term}
              <span className="badge">{course.courseRole}</span>
            </p>
          </Link>
        ))}
      </div>

      {collisions.length > 0 && (
        <div className="card radar-card">
          <h2>⚠️ {t("workloadRadar")}</h2>
          {collisions.map((collision, index) => (
            <div key={index} className="list-item">
              <div className="row">
                <strong>
                  {collision.items.length} {t("deadlinesClose")} —{" "}
                  {collision.courseCodes.join(" + ")}
                  <span className={`badge ${collision.severity === "high" ? "warn" : ""}`}>
                    {new Date(collision.windowStart).toLocaleDateString(locale)}
                  </span>
                </strong>
                <span className="muted">
                  {collision.sharedStudents} {t("sharedStudentsLabel")}
                </span>
              </div>
              {collision.items.map((item) => (
                <div key={item.id} className="row" style={{ paddingInlineStart: "1rem" }}>
                  <span>
                    <strong>{item.courseCode}</strong> — {item.title}
                    <span className="badge">
                      {t(COLLISION_KIND_KEYS[item.kind] ?? "other")}
                    </span>
                  </span>
                  <span className="muted">{new Date(item.at).toLocaleString(locale)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h2>{t("upcoming")}</h2>
        {upcoming.length === 0 && <p className="muted">{t("nothingUpcoming")}</p>}
        {upcoming.map((item) => (
          <div key={`${item.kind}-${item.id}`} className="list-item row">
            <span>
              <strong>{item.courseCode}</strong> — {item.title}
              <span className="badge">{t(KIND_KEYS[item.kind])}</span>
            </span>
            <span className="muted">{new Date(item.startsAt).toLocaleString(locale)}</span>
          </div>
        ))}
      </div>

      <JoinCourseCard onJoined={refresh} />
      {canCreate && <CreateCourseCard onCreated={refresh} />}
    </>
  );
}

function JoinCourseCard({ onJoined }: { onJoined: () => Promise<void> }) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api("/api/courses/join", { method: "POST", body: { code } });
      setCode("");
      await onJoined();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  return (
    <div className="card">
      <h2>{t("joinCourse")}</h2>
      <form onSubmit={onSubmit} className="row">
        <input
          style={{ maxWidth: 200, marginBottom: 0 }}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="CSE241"
          required
        />
        <button type="submit">{t("join")}</button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function CreateCourseCard({ onCreated }: { onCreated: () => Promise<void> }) {
  const { t } = useI18n();
  const [form, setForm] = useState({ code: "", titleEn: "", titleAr: "", term: "" });
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api("/api/courses", { method: "POST", body: form });
      setForm({ code: "", titleEn: "", titleAr: "", term: "" });
      await onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  return (
    <div className="card">
      <h2>{t("createCourse")}</h2>
      <form onSubmit={onSubmit}>
        <label>{t("courseCode")}</label>
        <input
          value={form.code}
          onChange={(e) => setForm({ ...form, code: e.target.value })}
          placeholder="CSE 241"
          required
        />
        <label>{t("titleEnglish")}</label>
        <input
          value={form.titleEn}
          onChange={(e) => setForm({ ...form, titleEn: e.target.value })}
          required
        />
        <label>{t("titleArabic")}</label>
        <input
          dir="rtl"
          value={form.titleAr}
          onChange={(e) => setForm({ ...form, titleAr: e.target.value })}
          required
        />
        <label>{t("term")}</label>
        <input
          value={form.term}
          onChange={(e) => setForm({ ...form, term: e.target.value })}
          placeholder="Fall 2026"
          required
        />
        {error && <p className="error">{error}</p>}
        <button type="submit">{t("create")}</button>
      </form>
    </div>
  );
}
