import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import type { CourseRole } from "@eui/shared";
import { api, ApiError, getToken } from "../api";
import { useI18n } from "../i18n";
import { QuizzesTab } from "./Quizzes";
import { GradesTab } from "./Grades";
import { AttendanceTab } from "./Attendance";
import { AccreditationTab } from "./Accreditation";

interface CourseDetail {
  course: {
    id: string;
    code: string;
    titleEn: string;
    titleAr: string;
    description: string;
    term: string;
  };
  courseRole: CourseRole;
  outcomes: { id: string; code: string; description: string }[];
}

interface Announcement {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  authorName: string;
}

interface Material {
  id: string;
  title: string;
  kind: string;
  url: string | null;
  fileName: string | null;
  sizeBytes: number | null;
}

interface Assignment {
  id: string;
  title: string;
  description: string;
  dueAt: string;
  points: number;
  mySubmission: {
    id: string;
    submittedAt: string;
    grade: string | null;
    feedback: string | null;
  } | null;
}

type Tab =
  | "announcements"
  | "assignments"
  | "quizzes"
  | "grades"
  | "attendance"
  | "materials"
  | "accreditation";

export function CoursePage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [tab, setTab] = useState<Tab>("announcements");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api<CourseDetail>(`/api/courses/${id}`)
      .then(setDetail)
      .catch((err) => setError(err instanceof ApiError ? err.message : t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (error) return <p className="error">{error}</p>;
  if (!detail || !id) return <p>{t("loading")}</p>;

  const isStaff = detail.courseRole !== "student";

  return (
    <>
      <h1>{locale === "ar" ? detail.course.titleAr : detail.course.titleEn}</h1>
      <p className="muted">
        {detail.course.code} · {detail.course.term}
        <span className="badge">{detail.courseRole}</span>
      </p>
      {detail.course.description && <p>{detail.course.description}</p>}
      {detail.outcomes.length > 0 && (
        <p className="muted">
          {t("outcomes")}: {detail.outcomes.map((o) => o.code).join(", ")}
        </p>
      )}

      <div className="tabs">
        {(
          [
            "announcements",
            "assignments",
            "quizzes",
            "grades",
            "attendance",
            "materials",
            ...(isStaff ? (["accreditation"] as const) : []),
          ] as Tab[]
        ).map((name) => (
          <button
            key={name}
            type="button"
            className={tab === name ? "active" : ""}
            onClick={() => setTab(name)}
          >
            {t(name)}
          </button>
        ))}
      </div>

      {tab === "announcements" && <AnnouncementsTab courseId={id} isStaff={isStaff} />}
      {tab === "assignments" && <AssignmentsTab courseId={id} isStaff={isStaff} />}
      {tab === "quizzes" && <QuizzesTab courseId={id} isStaff={isStaff} />}
      {tab === "grades" && <GradesTab courseId={id} isStaff={isStaff} />}
      {tab === "attendance" && <AttendanceTab courseId={id} isStaff={isStaff} />}
      {tab === "materials" && <MaterialsTab courseId={id} isStaff={isStaff} />}
      {tab === "accreditation" && isStaff && <AccreditationTab courseId={id} />}
    </>
  );
}

function AnnouncementsTab({ courseId, isStaff }: { courseId: string; isStaff: boolean }) {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<Announcement[] | null>(null);
  const [form, setForm] = useState({ title: "", body: "" });
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const data = await api<{ announcements: Announcement[] }>(
      `/api/courses/${courseId}/announcements`,
    );
    setItems(data.announcements);
  }, [courseId]);

  useEffect(() => {
    refresh().catch(() => setError(t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api(`/api/courses/${courseId}/announcements`, { method: "POST", body: form });
      setForm({ title: "", body: "" });
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  if (items === null) return <p>{t("loading")}</p>;

  return (
    <>
      {isStaff && (
        <div className="card">
          <h3>{t("postAnnouncement")}</h3>
          <form onSubmit={onSubmit}>
            <label>{t("title")}</label>
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
            />
            <label>{t("body")}</label>
            <textarea
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              required
            />
            {error && <p className="error">{error}</p>}
            <button type="submit">{t("post")}</button>
          </form>
        </div>
      )}
      {items.length === 0 && <p className="muted">{t("noAnnouncements")}</p>}
      {items.map((a) => (
        <div key={a.id} className="card">
          <div className="row">
            <h3>{a.title}</h3>
            <span className="muted">
              {a.authorName} · {new Date(a.createdAt).toLocaleDateString(locale)}
            </span>
          </div>
          <p style={{ whiteSpace: "pre-wrap" }}>{a.body}</p>
        </div>
      ))}
    </>
  );
}

function AssignmentsTab({ courseId, isStaff }: { courseId: string; isStaff: boolean }) {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<Assignment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ title: "", description: "", dueAt: "", points: 100 });
  const [outcomeCodes, setOutcomeCodes] = useState("");

  const refresh = useCallback(async () => {
    const data = await api<{ assignments: Assignment[] }>(`/api/courses/${courseId}/assignments`);
    setItems(data.assignments);
  }, [courseId]);

  useEffect(() => {
    refresh().catch(() => setError(t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api(`/api/courses/${courseId}/assignments`, {
        method: "POST",
        body: {
          ...form,
          dueAt: new Date(form.dueAt).toISOString(),
          outcomeCodes: outcomeCodes
            .split(",")
            .map((code) => code.trim().toUpperCase())
            .filter(Boolean),
        },
      });
      setForm({ title: "", description: "", dueAt: "", points: 100 });
      setOutcomeCodes("");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  if (items === null) return <p>{t("loading")}</p>;

  return (
    <>
      {isStaff && (
        <div className="card">
          <h3>{t("newAssignment")}</h3>
          <form onSubmit={onCreate}>
            <label>{t("title")}</label>
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
            />
            <label>{t("description")}</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
            <label>{t("dueDate")}</label>
            <input
              type="datetime-local"
              value={form.dueAt}
              onChange={(e) => setForm({ ...form, dueAt: e.target.value })}
              required
            />
            <label>{t("outcomeCodesLabel")}</label>
            <input
              placeholder="LO1, LO2"
              value={outcomeCodes}
              onChange={(e) => setOutcomeCodes(e.target.value)}
            />
            {error && <p className="error">{error}</p>}
            <button type="submit">{t("create")}</button>
          </form>
        </div>
      )}
      {items.length === 0 && <p className="muted">{t("noAssignments")}</p>}
      {items.map((a) => (
        <AssignmentCard key={a.id} assignment={a} isStaff={isStaff} onChanged={refresh} />
      ))}
    </>
  );
}

function AssignmentCard({
  assignment,
  isStaff,
  onChanged,
}: {
  assignment: Assignment;
  isStaff: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submission = assignment.mySubmission;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api(`/api/assignments/${assignment.id}/submissions`, {
        method: "POST",
        body: { content },
      });
      setContent("");
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    }
  }

  return (
    <div className="card">
      <div className="row">
        <h3>{assignment.title}</h3>
        <span className="muted">
          {t("due")}: {new Date(assignment.dueAt).toLocaleString(locale)} · {assignment.points}{" "}
          {t("points")}
        </span>
      </div>
      {assignment.description && <p>{assignment.description}</p>}
      {!isStaff && (
        <>
          {submission ? (
            <p>
              <span className="badge ok">{t("submitted")}</span>
              {submission.grade !== null && (
                <span className="badge">
                  {t("grade")}: {submission.grade}/{assignment.points}
                </span>
              )}
              {submission.feedback && (
                <span className="muted">
                  {" "}
                  — {t("feedback")}: {submission.feedback}
                </span>
              )}
            </p>
          ) : (
            <p>
              <span className="badge warn">{t("notSubmitted")}</span>
            </p>
          )}
          <form onSubmit={onSubmit}>
            <label>{t("yourAnswer")}</label>
            <textarea value={content} onChange={(e) => setContent(e.target.value)} required />
            {error && <p className="error">{error}</p>}
            <button type="submit">{submission ? t("resubmit") : t("submit")}</button>
          </form>
        </>
      )}
    </div>
  );
}

interface ImportReport {
  files: number;
  pages: number;
  assignments: number;
  announcements: number;
  quizzesSkipped: number;
  warnings: string[];
}

function ImportCanvasCard({
  courseId,
  onImported,
}: {
  courseId: string;
  onImported: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch(`/api/courses/${courseId}/import/canvas`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getToken()}` },
        body,
      });
      const data = (await res.json().catch(() => ({}))) as {
        report?: ImportReport;
        error?: string;
      };
      if (!res.ok || !data.report) {
        throw new ApiError(res.status, data.error ?? t("errorGeneric"));
      }
      setReport(data.report);
      setFile(null);
      await onImported();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h3>{t("importFromCanvas")}</h3>
      <p className="muted">{t("importHint")}</p>
      <form onSubmit={onSubmit} className="row" style={{ justifyContent: "flex-start" }}>
        <input
          type="file"
          accept=".imscc,.zip"
          style={{ maxWidth: 320, marginBottom: 0 }}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          required
        />
        <button type="submit" disabled={busy || !file}>
          {t("importAction")}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {report && (
        <p>
          <span className="badge ok">{t("importDone")}</span>{" "}
          {t("filesLabel")}: {report.files} · {t("pagesLabel")}: {report.pages} ·{" "}
          {t("assignments")}: {report.assignments} · {t("announcements")}:{" "}
          {report.announcements}
          {report.quizzesSkipped > 0 && (
            <>
              {" "}
              · {t("quizzesSkipped")}: {report.quizzesSkipped}
            </>
          )}
          {report.warnings.map((warning, i) => (
            <span key={i} className="muted" style={{ display: "block" }}>
              ⚠ {warning}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function MaterialsTab({ courseId, isStaff }: { courseId: string; isStaff: boolean }) {
  const { t } = useI18n();
  const [items, setItems] = useState<Material[] | null>(null);
  const [mode, setMode] = useState<"link" | "file">("link");
  const [form, setForm] = useState({ title: "", url: "" });
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const data = await api<{ materials: Material[] }>(`/api/courses/${courseId}/materials`);
    setItems(data.materials);
  }, [courseId]);

  useEffect(() => {
    refresh().catch(() => setError(t("errorGeneric")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "link") {
        await api(`/api/courses/${courseId}/materials`, {
          method: "POST",
          body: { title: form.title, kind: "link", url: form.url },
        });
      } else {
        if (!file) return;
        const body = new FormData();
        body.append("title", form.title);
        body.append("file", file);
        const res = await fetch(`/api/courses/${courseId}/materials/upload`, {
          method: "POST",
          headers: { Authorization: `Bearer ${getToken()}` },
          body,
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new ApiError(res.status, data.error ?? t("errorGeneric"));
        }
      }
      setForm({ title: "", url: "" });
      setFile(null);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    } finally {
      setBusy(false);
    }
  }

  async function download(material: Material) {
    const res = await fetch(`/api/materials/${material.id}/download`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!res.ok) {
      setError(t("errorGeneric"));
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = material.fileName ?? material.title;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (items === null) return <p>{t("loading")}</p>;

  return (
    <>
      {isStaff && <ImportCanvasCard courseId={courseId} onImported={refresh} />}
      {isStaff && (
        <div className="card">
          <h3>{t("addMaterial")}</h3>
          <form onSubmit={onSubmit}>
            <label>{t("title")}</label>
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required={mode === "link"}
            />
            <label>{t("questionKind")}</label>
            <select value={mode} onChange={(e) => setMode(e.target.value as "link" | "file")}>
              <option value="link">{t("link")}</option>
              <option value="file">{t("fileLabel")}</option>
            </select>
            {mode === "link" ? (
              <>
                <label>{t("link")}</label>
                <input
                  type="url"
                  value={form.url}
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                  required
                />
              </>
            ) : (
              <>
                <label>{t("fileLabel")}</label>
                <input
                  type="file"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  required
                />
              </>
            )}
            {error && <p className="error">{error}</p>}
            <button type="submit" disabled={busy}>
              {mode === "file" ? t("uploadFile") : t("create")}
            </button>
          </form>
        </div>
      )}
      {items.length === 0 && <p className="muted">{t("noMaterials")}</p>}
      {items.map((m) => (
        <div key={m.id} className="card row">
          <span>
            {m.title}
            <span className="badge">{m.kind === "file" ? t("fileLabel") : m.kind}</span>
            {m.sizeBytes !== null && <span className="muted"> {formatSize(m.sizeBytes)}</span>}
          </span>
          {m.kind === "file" ? (
            <button type="button" onClick={() => void download(m)}>
              {t("download")}
            </button>
          ) : (
            <a href={m.url ?? "#"} target="_blank" rel="noreferrer">
              {t("open")}
            </a>
          )}
        </div>
      ))}
    </>
  );
}
