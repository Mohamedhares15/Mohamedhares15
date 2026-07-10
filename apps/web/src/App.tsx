import { useEffect, useState } from "react";
import { Link, Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import { useI18n } from "./i18n";
import { NotificationsBell } from "./Notifications";
import { LoginPage } from "./pages/Login";
import { DashboardPage } from "./pages/Dashboard";
import { CoursePage } from "./pages/Course";
import { SkillsPage } from "./pages/Skills";

/** Navy monogram tile with the gold underline that echoes the wordmark. */
export function Monogram() {
  return <span className="monogram">EUI</span>;
}

export function BrandLockup() {
  const { t } = useI18n();
  return (
    <Link to="/" className="brand-lockup">
      <Monogram />
      <span className="brand-word">{t("appName")}</span>
    </Link>
  );
}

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

type Theme = "light" | "dark";

function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(
    () => (localStorage.getItem("eui.theme") as Theme | null) ?? null,
  );

  useEffect(() => {
    const root = document.documentElement;
    if (theme) {
      root.dataset.theme = theme;
      localStorage.setItem("eui.theme", theme);
    } else {
      delete root.dataset.theme;
    }
  }, [theme]);

  const effective = theme ?? systemTheme();
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label="Toggle theme"
      onClick={() => setTheme(effective === "dark" ? "light" : "dark")}
    >
      {effective === "dark" ? "☀️" : "🌙"}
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
        <span style={{ display: "inline-flex", alignItems: "center" }}>
          <BrandLockup />
          {user.role === "student" && (
            <nav className="topnav">
              <Link to="/">{t("dashboard")}</Link>
              <Link to="/skills">{t("skills")}</Link>
            </nav>
          )}
        </span>
        <div className="actions">
          <span className="who">{user.fullName}</span>
          <NotificationsBell />
          <ThemeToggle />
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

export { LanguageSwitch, ThemeToggle };
