import { useState, type FormEvent } from "react";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";
import { LanguageSwitch, Monogram, ThemeToggle } from "../App";
import { ApiError } from "../api";

export function LoginPage() {
  const { login, register } = useAuth();
  const { t } = useI18n();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "login") await login(email, password);
      else await register(email, fullName, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errorGeneric"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-head">
          <span className="auth-brand">
            <Monogram />
            <span className="brand-word">{t("appName")}</span>
          </span>
          <span style={{ display: "inline-flex", gap: "0.4rem" }}>
            <ThemeToggle />
            <LanguageSwitch />
          </span>
        </div>
        <p className="tagline">{t("tagline")}</p>
        <form onSubmit={onSubmit}>
          <label htmlFor="email">{t("email")}</label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@eui.edu.eg"
          />
          {mode === "register" && (
            <>
              <label htmlFor="fullName">{t("fullName")}</label>
              <input
                id="fullName"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </>
          )}
          <label htmlFor="password">{t("password")}</label>
          <input
            id="password"
            type="password"
            required
            minLength={mode === "register" ? 10 : 1}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <p className="error">{error}</p>}
          <button type="submit" disabled={busy}>
            {mode === "login" ? t("login") : t("register")}
          </button>
        </form>
        <p style={{ marginTop: "1rem" }}>
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setError(null);
              setMode(mode === "login" ? "register" : "login");
            }}
          >
            {mode === "login" ? t("needAccount") : t("haveAccount")}
          </a>
        </p>
      </div>
    </div>
  );
}
