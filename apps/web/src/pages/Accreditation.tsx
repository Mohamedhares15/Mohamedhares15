import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { useI18n } from "../i18n";

interface Outcome {
  id?: string;
  code: string;
  description: string;
}

interface Report {
  course: { code: string; titleEn: string; titleAr: string; term: string };
  generatedAt: string;
  enrolledStudents: number;
  totalAssessments: number;
  attainmentThresholdPct: number;
  outcomes: {
    code: string;
    description: string;
    assessments: { title: string; itemType: string; points: number }[];
    attainmentPct: number | null;
    studentsAssessed: number;
    studentsAttained: number;
  }[];
  gradeDistribution: Record<"A" | "B" | "C" | "D" | "F", number>;
}

export function AccreditationTab({ courseId }: { courseId: string }) {
  const { t, locale } = useI18n();
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const data = await api<{ outcomes: Outcome[] }>(`/api/courses/${courseId}`);
    setOutcomes(data.outcomes.length > 0 ? data.outcomes : [{ code: "", description: "" }]);
  }, [courseId]);

  useEffect(() => {
    load().catch(() => setError(t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  async function saveOutcomes(event: FormEvent) {
    event.preventDefault();
    if (!outcomes) return;
    setError(null);
    try {
      const payload = outcomes.filter((o) => o.code.trim().length > 0);
      const data = await api<{ outcomes: Outcome[] }>(`/api/courses/${courseId}/outcomes`, {
        method: "PUT",
        body: { outcomes: payload },
      });
      setOutcomes(data.outcomes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  async function generate() {
    setError(null);
    setBusy(true);
    try {
      const data = await api<{ report: Report }>(`/api/courses/${courseId}/accreditation/report`);
      setReport(data.report);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    } finally {
      setBusy(false);
    }
  }

  if (outcomes === null) return <p>{t("loading")}</p>;

  return (
    <>
      {error && <p className="error">{error}</p>}

      <div className="card no-print">
        <h3>{t("outcomes")}</h3>
        <form onSubmit={saveOutcomes}>
          {outcomes.map((outcome, index) => (
            <div key={index} className="row" style={{ alignItems: "center", flexWrap: "nowrap" }}>
              <input
                style={{ maxWidth: 110 }}
                placeholder="LO1"
                value={outcome.code}
                onChange={(e) =>
                  setOutcomes(outcomes.map((o, i) => (i === index ? { ...o, code: e.target.value } : o)))
                }
              />
              <input
                placeholder={t("description")}
                value={outcome.description}
                onChange={(e) =>
                  setOutcomes(
                    outcomes.map((o, i) => (i === index ? { ...o, description: e.target.value } : o)),
                  )
                }
              />
            </div>
          ))}
          <div className="row" style={{ justifyContent: "flex-start" }}>
            <button
              type="button"
              onClick={() => setOutcomes([...outcomes, { code: "", description: "" }])}
            >
              {t("addOutcome")}
            </button>
            <button type="submit">{t("save")}</button>
          </div>
        </form>
      </div>

      <p className="no-print">
        <button type="button" disabled={busy} onClick={() => void generate()}>
          {t("generateReport")}
        </button>
      </p>

      {report && (
        <div className="card print-area">
          <div className="row">
            <h2>{t("reportTitle")}</h2>
            <button type="button" className="no-print" onClick={() => window.print()}>
              {t("printReport")}
            </button>
          </div>
          <p>
            <strong>
              {report.course.code} — {locale === "ar" ? report.course.titleAr : report.course.titleEn}
            </strong>{" "}
            · {report.course.term}
          </p>
          <p className="muted">
            {t("generatedLabel")}: {new Date(report.generatedAt).toLocaleString(locale)} ·{" "}
            {t("enrolledStudents")}: {report.enrolledStudents} · {t("assessmentsLabel")}:{" "}
            {report.totalAssessments} · {t("thresholdNote")}: {report.attainmentThresholdPct}%
          </p>

          <table style={{ borderCollapse: "collapse", width: "100%" }}>
            <thead>
              <tr>
                {[t("codeLabel"), t("description"), t("assessmentsLabel"), t("attainment"), `${t("attained")}/${t("assessed")}`].map(
                  (header) => (
                    <th
                      key={header}
                      style={{ textAlign: "start", padding: "0.4rem", borderBottom: "2px solid var(--border)" }}
                    >
                      {header}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {report.outcomes.map((outcome) => (
                <tr key={outcome.code} style={{ borderTop: "1px solid var(--border)" }}>
                  <td style={{ padding: "0.4rem" }}>
                    <strong>{outcome.code}</strong>
                  </td>
                  <td style={{ padding: "0.4rem" }}>{outcome.description}</td>
                  <td style={{ padding: "0.4rem" }}>
                    {outcome.assessments.map((a) => a.title).join(", ") || "—"}
                  </td>
                  <td style={{ padding: "0.4rem" }}>
                    {outcome.attainmentPct === null ? "—" : `${outcome.attainmentPct}%`}
                  </td>
                  <td style={{ padding: "0.4rem" }}>
                    {outcome.studentsAttained}/{outcome.studentsAssessed}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3 style={{ marginTop: "1rem" }}>{t("gradeDistribution")}</h3>
          <div className="row" style={{ justifyContent: "flex-start", gap: "1.5rem" }}>
            {(Object.entries(report.gradeDistribution) as ["A" | "B" | "C" | "D" | "F", number][]).map(
              ([grade, count]) => (
                <span key={grade}>
                  <strong>{grade}</strong>: {count}
                </span>
              ),
            )}
          </div>
        </div>
      )}
    </>
  );
}
