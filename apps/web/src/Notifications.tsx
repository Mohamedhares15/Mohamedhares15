import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "./api";
import { useI18n, type MessageKey } from "./i18n";

interface NotificationItem {
  id: string;
  courseId: string;
  kind: "announcement" | "assignment" | "quiz" | "grade";
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

const KIND_KEYS: Record<NotificationItem["kind"], MessageKey> = {
  announcement: "notifAnnouncement",
  assignment: "notifAssignment",
  quiz: "notifQuiz",
  grade: "notifGrade",
};

const POLL_MS = 60_000;

export function NotificationsBell() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await api<{ notifications: NotificationItem[]; unread: number }>(
        "/api/notifications",
      );
      setItems(data.notifications);
      setUnread(data.unread);
    } catch {
      // Bell is best-effort; never break the page over it.
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function toggle() {
    const willOpen = !open;
    setOpen(willOpen);
    if (willOpen && unread > 0) {
      setUnread(0); // optimistic; server confirms below
      await api("/api/notifications/read", { method: "POST", body: {} }).catch(() => {});
      await refresh();
    }
  }

  return (
    <div className="bell-wrap" ref={wrapRef}>
      <button
        type="button"
        className="ghost bell-button"
        aria-label={t("notificationsTitle")}
        onClick={() => void toggle()}
      >
        🔔
        {unread > 0 && <span className="bell-badge">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div className="bell-panel">
          <h3>{t("notificationsTitle")}</h3>
          {items.length === 0 && <p className="muted">{t("noNotifications")}</p>}
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`bell-item ${item.readAt ? "" : "unread"}`}
              onClick={() => {
                setOpen(false);
                navigate(`/courses/${item.courseId}`);
              }}
            >
              <span className="row">
                <strong>{item.title}</strong>
                <span className="badge">{t(KIND_KEYS[item.kind])}</span>
              </span>
              {item.body && <span className="muted bell-body">{item.body}</span>}
              <span className="muted">{new Date(item.createdAt).toLocaleString(locale)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
