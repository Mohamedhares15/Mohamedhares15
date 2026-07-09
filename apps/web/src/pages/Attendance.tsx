import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { useI18n } from "../i18n";

interface PublicSession {
  id: string;
  intervalSeconds: number;
  startedAt: string;
  endedAt: string | null;
}

interface StaffHistory {
  totalSessions: number;
  sessions: PublicSession[];
  students: { id: string; name: string; present: number }[];
}

interface StudentHistory {
  totalSessions: number;
  sessions: (PublicSession & { present: boolean })[];
}

const ACTIVE_POLL_MS = 10_000;
const CODE_POLL_MS = 4_000;
const ROSTER_POLL_MS = 6_000;

export function AttendanceTab({ courseId, isStaff }: { courseId: string; isStaff: boolean }) {
  return isStaff ? <StaffAttendance courseId={courseId} /> : <StudentAttendance courseId={courseId} />;
}

// ---------------------------------------------------------------------------
// Staff: run a live session with the rotating code, then see history.
// ---------------------------------------------------------------------------

function StaffAttendance({ courseId }: { courseId: string }) {
  const { t, locale } = useI18n();
  const [active, setActive] = useState<PublicSession | null>(null);
  const [history, setHistory] = useState<StaffHistory | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [activeData, historyData] = await Promise.all([
      api<{ session: PublicSession | null }>(`/api/courses/${courseId}/attendance/active`),
      api<StaffHistory>(`/api/courses/${courseId}/attendance`),
    ]);
    setActive(activeData.session);
    setHistory(historyData);
  }, [courseId]);

  useEffect(() => {
    refresh().catch(() => setError(t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  async function start() {
    setError(null);
    try {
      await api(`/api/courses/${courseId}/attendance/sessions`, { method: "POST", body: {} });
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  if (history === null) return <p>{t("loading")}</p>;

  return (
    <>
      {error && <p className="error">{error}</p>}
      {active ? (
        <LiveSession session={active} onEnded={refresh} />
      ) : (
        <p>
          <button type="button" onClick={() => void start()}>
            {t("startAttendance")}
          </button>
        </p>
      )}

      {history.totalSessions === 0 && <p className="muted">{t("noAttendance")}</p>}
      {history.totalSessions > 0 && (
        <div className="card">
          <h3>
            {t("attendanceRate")} — {history.totalSessions}
          </h3>
          {history.students.map((s) => (
            <div key={s.id} className="list-item row">
              <span>{s.name}</span>
              <span>
                {s.present}/{history.totalSessions}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function LiveSession({ session, onEnded }: { session: PublicSession; onEnded: () => Promise<void> }) {
  const { t } = useI18n();
  const [code, setCode] = useState<string>("· · · · · ·");
  const [presentCount, setPresentCount] = useState(0);
  const [enrolledCount, setEnrolledCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    const pollCode = async () => {
      try {
        const data = await api<{ code: string }>(`/api/attendance/sessions/${session.id}/code`);
        if (!stopped) setCode(data.code);
      } catch {
        /* ended or transient — roster poll handles state */
      }
    };
    const pollRoster = async () => {
      try {
        const data = await api<{ present: unknown[]; enrolledCount: number }>(
          `/api/attendance/sessions/${session.id}`,
        );
        if (!stopped) {
          setPresentCount(data.present.length);
          setEnrolledCount(data.enrolledCount);
        }
      } catch {
        /* transient */
      }
    };
    void pollCode();
    void pollRoster();
    const codeTimer = setInterval(() => void pollCode(), CODE_POLL_MS);
    const rosterTimer = setInterval(() => void pollRoster(), ROSTER_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(codeTimer);
      clearInterval(rosterTimer);
    };
  }, [session.id]);

  async function end() {
    setError(null);
    try {
      await api(`/api/attendance/sessions/${session.id}/end`, { method: "POST", body: {} });
      await onEnded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  return (
    <div className="card" style={{ textAlign: "center" }}>
      <h3>{t("attendanceOpen")}</h3>
      <div className="attendance-code">{code}</div>
      <p className="muted">{t("codeRotates")}</p>
      <p>
        <strong>
          {presentCount}
          {enrolledCount !== null ? `/${enrolledCount}` : ""}
        </strong>{" "}
        {t("checkedInCount")}
      </p>
      {error && <p className="error">{error}</p>}
      <button type="button" onClick={() => void end()}>
        {t("endSession")}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Student: check in while a session is open, see own history.
// ---------------------------------------------------------------------------

function StudentAttendance({ courseId }: { courseId: string }) {
  const { t, locale } = useI18n();
  const [active, setActive] = useState<{ session: PublicSession | null; present: boolean }>();
  const [history, setHistory] = useState<StudentHistory | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [activeData, historyData] = await Promise.all([
      api<{ session: PublicSession | null; present: boolean }>(
        `/api/courses/${courseId}/attendance/active`,
      ),
      api<StudentHistory>(`/api/courses/${courseId}/attendance`),
    ]);
    setActive(activeData);
    setHistory(historyData);
  }, [courseId]);

  useEffect(() => {
    refresh().catch(() => setError(t("errorGeneric")));
    const timer = setInterval(() => void refresh().catch(() => {}), ACTIVE_POLL_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  async function checkIn(event: FormEvent) {
    event.preventDefault();
    if (!active?.session) return;
    setError(null);
    try {
      await api(`/api/attendance/sessions/${active.session.id}/checkin`, {
        method: "POST",
        body: { code },
      });
      setCode("");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  if (history === null || active === undefined) return <p>{t("loading")}</p>;

  return (
    <>
      {active.session &&
        (active.present ? (
          <div className="card" style={{ textAlign: "center" }}>
            <p>
              <span className="badge ok">{t("checkedIn")}</span>
            </p>
          </div>
        ) : (
          <div className="card">
            <h3>{t("attendanceOpen")}</h3>
            <form onSubmit={checkIn} className="row" style={{ justifyContent: "flex-start" }}>
              <input
                style={{ maxWidth: 160, marginBottom: 0, fontSize: "1.3rem", letterSpacing: "0.2em" }}
                inputMode="numeric"
                placeholder="000000"
                aria-label={t("enterCode")}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
              <button type="submit">{t("checkIn")}</button>
            </form>
            <p className="muted">{t("enterCode")}</p>
            {error && <p className="error">{error}</p>}
          </div>
        ))}

      {history.totalSessions === 0 && <p className="muted">{t("noAttendance")}</p>}
      {history.sessions.map((s) => (
        <div key={s.id} className="card row">
          <span>{new Date(s.startedAt).toLocaleString(locale)}</span>
          {s.endedAt === null ? (
            <span className="badge">{t("attendanceOpen")}</span>
          ) : (
            <span className={`badge ${s.present ? "ok" : "warn"}`}>
              {s.present ? t("present") : t("absent")}
            </span>
          )}
        </div>
      ))}
    </>
  );
}
