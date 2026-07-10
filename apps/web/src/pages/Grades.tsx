import { useCallback, useEffect, useState } from "react";
import type { GradebookRow } from "@eui/shared";
import { api, ApiError, getToken } from "../api";
import { useI18n, type MessageKey } from "../i18n";

interface GradebookResponse {
  assignmentWeightPct: number;
  items: { itemId: string; itemType: "assignment" | "quiz"; title: string; points: number }[];
  rows: GradebookRow[];
}

function cell(earned: number | null | "pending", pendingLabel: string): string {
  if (earned === "pending") return pendingLabel;
  if (earned === null) return "—";
  return String(earned);
}

interface Warning {
  studentId: string;
  studentName: string;
  riskScore: number;
  level: "medium" | "high";
  signals: { kind: string; values: number[] }[];
}

const SIGNAL_KEYS: Record<string, MessageKey> = {
  missed_assignments: "sigMissed",
  late_submissions: "sigLate",
  low_attendance: "sigAttendance",
  low_quiz_avg: "sigQuizAvg",
  quiz_decline: "sigQuizDecline",
  low_total: "sigTotal",
};

function signalDetail(signal: { kind: string; values: number[] }): string {
  const [a, b] = signal.values;
  switch (signal.kind) {
    case "missed_assignments":
    case "late_submissions":
    case "low_attendance":
      return `${a}/${b}`;
    case "quiz_decline":
      return `${a}% ← ${b}%`;
    default:
      return `${a}%`;
  }
}

function EarlyWarningCard({ courseId }: { courseId: string }) {
  const { t } = useI18n();
  const [warnings, setWarnings] = useState<Warning[] | null>(null);

  useEffect(() => {
    api<{ warnings: Warning[] }>(`/api/courses/${courseId}/early-warning`)
      .then((data) => setWarnings(data.warnings))
      .catch(() => setWarnings([]));
  }, [courseId]);

  if (!warnings || warnings.length === 0) return null;

  return (
    <div className="card alert-card">
      <h2>🚨 {t("earlyWarning")}</h2>
      {warnings.map((warning) => (
        <div key={warning.studentId} className="list-item">
          <div className="row">
            <strong>{warning.studentName}</strong>
            <span className={`badge ${warning.level === "high" ? "warn" : ""}`}>
              {t(warning.level === "high" ? "riskHigh" : "riskMedium")}
            </span>
          </div>
          <span className="muted">
            {warning.signals
              .map(
                (signal) =>
                  `${t(SIGNAL_KEYS[signal.kind] ?? "other")}: ${signalDetail(signal)}`,
              )
              .join(" · ")}
          </span>
        </div>
      ))}
    </div>
  );
}

export function GradesTab({ courseId, isStaff }: { courseId: string; isStaff: boolean }) {
  const { t } = useI18n();
  const [book, setBook] = useState<GradebookResponse | null>(null);
  const [weight, setWeight] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const data = await api<GradebookResponse>(`/api/courses/${courseId}/gradebook`);
    setBook(data);
    setWeight(String(data.assignmentWeightPct));
  }, [courseId]);

  useEffect(() => {
    refresh().catch(() => setError(t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  async function saveWeight() {
    setError(null);
    try {
      await api(`/api/courses/${courseId}/weights`, {
        method: "PATCH",
        body: { assignmentWeightPct: Number(weight) },
      });
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  async function downloadCsv() {
    const res = await fetch(`/api/courses/${courseId}/gradebook.csv`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "gradebook.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  if (book === null) return <p>{t("loading")}</p>;
  if (book.items.length === 0) return <p className="muted">{t("noGrades")}</p>;

  // Student view: one row, listed vertically.
  if (!isStaff) {
    const row = book.rows[0];
    if (!row) return <p className="muted">{t("noGrades")}</p>;
    return (
      <div className="card">
        {row.items.map((item) => (
          <div key={item.itemId} className="list-item row">
            <span>
              {item.title}
              <span className="badge">{t(item.itemType === "quiz" ? "quizzes" : "assignments")}</span>
            </span>
            <span>
              {cell(item.earned, t("pending"))}/{item.points}
            </span>
          </div>
        ))}
        <div className="list-item row">
          <strong>{t("total")}</strong>
          <strong>{row.totalPct === null ? "—" : `${row.totalPct}%`}</strong>
        </div>
      </div>
    );
  }

  // Staff view: early warnings + matrix + weight editor + export.
  return (
    <>
      {error && <p className="error">{error}</p>}
      <EarlyWarningCard courseId={courseId} />
      <div className="card row">
        <span>
          <label>{t("assignmentWeight")}</label>
          <span className="row" style={{ justifyContent: "flex-start" }}>
            <input
              type="number"
              min={0}
              max={100}
              style={{ maxWidth: 100, marginBottom: 0 }}
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
            />
            <button type="button" onClick={() => void saveWeight()}>
              {t("save")}
            </button>
          </span>
          <span className="muted">{t("weightHint")}</span>
        </span>
        <button type="button" onClick={() => void downloadCsv()}>
          {t("exportCsv")}
        </button>
      </div>
      <div className="card" style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "start", padding: "0.4rem" }}>{t("student")}</th>
              {book.items.map((item) => (
                <th key={item.itemId} style={{ textAlign: "start", padding: "0.4rem" }}>
                  {item.title}
                  <span className="muted"> /{item.points}</span>
                </th>
              ))}
              <th style={{ textAlign: "start", padding: "0.4rem" }}>{t("total")}</th>
            </tr>
          </thead>
          <tbody>
            {book.rows.map((row) => (
              <tr key={row.studentId} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "0.4rem" }}>{row.studentName}</td>
                {row.items.map((item) => (
                  <td key={item.itemId} style={{ padding: "0.4rem" }}>
                    {cell(item.earned, t("pending"))}
                  </td>
                ))}
                <td style={{ padding: "0.4rem" }}>
                  <strong>{row.totalPct === null ? "—" : `${row.totalPct}%`}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
