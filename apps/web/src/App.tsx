import { Link, Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import { useI18n } from "./i18n";
import { NotificationsBell } from "./Notifications";
import { LoginPage } from "./pages/Login";
import { DashboardPage } from "./pages/Dashboard";
import { CoursePage } from "./pages/Course";
import { SkillsPage } from "./pages/Skills";

function LanguageSwitch() {
  const { locale, setLocale } = useI18n();
  return (
    <button
      type="button"
      className="lang-switch"
      onClick={() => setLocale(locale === "en" ? "ar" : "en")}
    >
      {locale === "en" ? "العربية" : "English"}
    </button>
  );
}

export function App() {
  const { user, ready, logout } = useAuth();
  const { t } = useI18n();

  if (!ready) return <div className="container">{t("loading")}</div>;
  if (!user) return <LoginPage />;

  return (
    <>
      <header className="topbar">
        <span>
          <Link to="/" className="brand">
            {t("appName")}
          </Link>
          {user.role === "student" && (
            <Link to="/skills" style={{ color: "#fff", marginInlineStart: "1.2rem" }}>
              {t("skills")}
            </Link>
          )}
        </span>
        <div className="actions">
          <span>{user.fullName}</span>
          <NotificationsBell />
          <LanguageSwitch />
          <button type="button" className="ghost" onClick={logout}>
            {t("logout")}
          </button>
        </div>
      </header>
      <main className="container">
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/skills" element={<SkillsPage />} />
          <Route path="/courses/:id" element={<CoursePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}

export { LanguageSwitch };
