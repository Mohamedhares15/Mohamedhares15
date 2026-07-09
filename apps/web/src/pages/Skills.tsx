import { useEffect, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";

interface Skill {
  outcomeCode: string;
  outcomeDescription: string;
  attainmentPct: number | null;
  demonstrated: boolean;
  evidence: { title: string; itemType: string; earned: number; points: number }[];
}

interface CourseSkills {
  courseId: string;
  courseCode: string;
  titleEn: string;
  titleAr: string;
  term: string;
  skills: Skill[];
}

export function SkillsPage() {
  const { t, locale } = useI18n();
  const [courses, setCourses] = useState<CourseSkills[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ courses: CourseSkills[] }>("/api/me/skills")
      .then((data) => setCourses(data.courses))
      .catch(() => setError(t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (courses === null) return <p>{t("loading")}</p>;

  return (
    <>
      <h1>{t("mySkills")}</h1>
      <p className="muted">{t("skillsIntro")}</p>
      {courses.length === 0 && <p className="muted">{t("noSkills")}</p>}
      {courses.map((course) => (
        <div key={course.courseId} className="card">
          <h2>
            {locale === "ar" ? course.titleAr : course.titleEn}{" "}
            <span className="muted" style={{ fontSize: "0.9rem" }}>
              {course.courseCode} · {course.term}
            </span>
          </h2>
          {course.skills.map((skill) => (
            <div key={skill.outcomeCode} className="list-item">
              <div className="row">
                <span>
                  <strong>{skill.outcomeCode}</strong>
                  {skill.outcomeDescription && ` — ${skill.outcomeDescription}`}
                </span>
                <span className={`badge ${skill.demonstrated ? "ok" : ""}`}>
                  {skill.demonstrated ? t("demonstrated") : t("inProgress")}
                  {skill.attainmentPct !== null && ` · ${skill.attainmentPct}%`}
                </span>
              </div>
              <div className="skill-bar">
                <div
                  className={`skill-bar-fill ${skill.demonstrated ? "ok" : ""}`}
                  style={{ width: `${skill.attainmentPct ?? 0}%` }}
                />
              </div>
              {skill.evidence.length > 0 && (
                <span className="muted">
                  {t("evidenceLabel")}:{" "}
                  {skill.evidence
                    .map((e) => `${e.title} (${e.earned}/${e.points})`)
                    .join(" · ")}
                </span>
              )}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
