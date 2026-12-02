import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { resetPassword } from "../api/adminApi";

/** Opened from the password reset email. */
function AdminResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [done, setDone] = useState("");
  const [error, setError] = useState(token ? "" : "This reset link is incomplete. Ask for a new one from the sign-in page.");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== again) {
      setError("The two passwords do not match.");
      return;
    }
    try {
      setLoading(true);
      setError("");
      const r = await resetPassword(token, password);
      setDone(r.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="admin-login-page">
      <section className="admin-login-box">
        <p className="admin-eyebrow">Brow Beauty Hub</p>
        <h1>Choose a new password</h1>
        {done ? (
          <>
            <p className="admin-success" role="status">
              {done}
            </p>
            <Link to="/admin/login" className="admin-link-btn">
              Go to sign in
            </Link>
          </>
        ) : (
          <form onSubmit={submit} className="admin-login-form">
            <label htmlFor="pw1">New password</label>
            <input id="pw1" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={10} required />
            <label htmlFor="pw2">New password again</label>
            <input id="pw2" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
            <p className="admin-help">At least 10 characters, with letters and numbers.</p>
            {error && (
              <p className="admin-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" disabled={loading || !token}>
              {loading ? "Saving…" : "Save new password"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}

export default AdminResetPassword;
