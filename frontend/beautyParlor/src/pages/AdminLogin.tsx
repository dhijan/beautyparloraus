import { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { isAdminLoggedIn, loginAdmin } from "../api/adminAuthApi";
import { forgotPassword } from "../api/adminApi";

/** Only same-site console paths are allowed as a post-login destination. */
const safeNext = (value: string | null) =>
  value && /^\/admin(\/[a-z-]*)?$/.test(value) && value !== "/admin/login" ? value : "/admin";

function AdminLogin() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [sent, setSent] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(params.get("expired") ? "Your session ended. Please sign in again." : "");

  if (isAdminLoggedIn()) {
    return <Navigate to={next} replace />;
  }

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();

    try {
      setLoading(true);
      setError("");
      await loginAdmin(username.trim(), password);
      navigate(next, { replace: true });
    } catch (e) {
      setError((e as Error).message || "Incorrect username or password.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      setLoading(true);
      setError("");
      const r = await forgotPassword(username.trim());
      setSent(r.message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="admin-login-page">
      <section className="admin-login-box">
        <p className="admin-eyebrow">Brow Beauty Hub</p>

        <h1>{mode === "login" ? "Admin dashboard" : "Reset your password"}</h1>

        <p>
          {mode === "login"
            ? "Sign in with your own username (or email) and password."
            : "Enter your username or email. If your account has an email address, we will send a reset link."}
        </p>

        {mode === "login" ? (
          <form onSubmit={handleLogin} className="admin-login-form">
            <label htmlFor="admin-username">Username or email</label>
            <input
              id="admin-username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              required
            />

            <label htmlFor="admin-password">Password</label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />

            {error && (
              <p className="admin-error" role="alert">
                {error}
              </p>
            )}

            <button type="submit" disabled={loading}>
              {loading ? "Signing in…" : "Sign in"}
            </button>
            <button
              type="button"
              className="admin-link-btn"
              onClick={() => {
                setMode("forgot");
                setError("");
              }}
            >
              Forgot your password?
            </button>
          </form>
        ) : (
          <form onSubmit={handleForgot} className="admin-login-form">
            <label htmlFor="admin-forgot">Username or email</label>
            <input id="admin-forgot" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" required />
            {error && (
              <p className="admin-error" role="alert">
                {error}
              </p>
            )}
            {sent && (
              <p className="admin-success" role="status">
                {sent}
              </p>
            )}
            <button type="submit" disabled={loading || Boolean(sent)}>
              {loading ? "Sending…" : "Email me a reset link"}
            </button>
            <button
              type="button"
              className="admin-link-btn"
              onClick={() => {
                setMode("login");
                setSent("");
                setError("");
              }}
            >
              Back to sign in
            </button>
            <p className="admin-help">No email on your account? Ask the business owner to set a new password for you in User Management.</p>
          </form>
        )}
      </section>
    </main>
  );
}

export default AdminLogin;
