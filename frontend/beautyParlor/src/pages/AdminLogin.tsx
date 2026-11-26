import { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { isAdminLoggedIn, loginAdmin } from "../api/adminAuthApi";

/** Only same-site console paths are allowed as a post-login destination. */
const safeNext = (value: string | null) =>
  value && /^\/admin(\/[a-z-]*)?$/.test(value) && value !== "/admin/login" ? value : "/admin";

function AdminLogin() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(
    params.get("expired") ? "Your session ended. Please sign in again." : ""
  );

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

  return (
    <main className="admin-login-page">
      <section className="admin-login-box">
        <p className="admin-eyebrow">Brow Beauty Hub</p>

        <h1>Studio console</h1>

        <p>Sign in with your staff account.</p>

        <form onSubmit={handleLogin} className="admin-login-form">
          <label htmlFor="admin-username">Username</label>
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
        </form>
      </section>
    </main>
  );
}

export default AdminLogin;
