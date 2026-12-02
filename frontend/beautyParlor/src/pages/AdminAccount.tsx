import { useState } from "react";
import { changeOwnPassword } from "../api/adminApi";
import { getAdminSession } from "../api/adminAuthApi";
import { writeAdminToken } from "../api/http";
import { useAction } from "../lib/adminUi";

/** The signed-in person's own account: change password. */
function AdminAccount() {
  const session = getAdminSession();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const { busy, run, Messages } = useAction();

  const problem =
    next && next.length < 10
      ? "Use at least 10 characters."
      : next && (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next))
        ? "Use letters and numbers."
        : again && next !== again
          ? "The two new passwords do not match."
          : "";

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">My account</div>
          <h1>{session?.name}</h1>
        </div>
        <span className="studio-muted">
          Signed in as {session?.username} ({session?.role})
        </span>
      </header>

      <Messages />

      <form
        className="studio-card"
        style={{ maxWidth: 520 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (problem || !next || next !== again) return;
          run(async () => {
            const { token } = await changeOwnPassword(current, next);
            writeAdminToken(token);
            setCurrent("");
            setNext("");
            setAgain("");
          }, "Password changed. Any other devices signed in to your account have been signed out.");
        }}
      >
        <span className="studio-eyebrow">Change password</span>
        <div className="console-fields">
          <label className="studio-field">
            <span>Current password</span>
            <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </label>
          <label className="studio-field">
            <span>New password</span>
            <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={10} />
            <small className="studio-muted">At least 10 characters, with letters and numbers.</small>
          </label>
          <label className="studio-field">
            <span>New password again</span>
            <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
          </label>
          {problem && (
            <p className="studio-error" role="alert">
              {problem}
            </p>
          )}
        </div>
        <div className="console-modal-foot">
          <button className="studio-btn" type="submit" disabled={busy || Boolean(problem) || !current || !next || next !== again}>
            {busy ? "Saving…" : "Change password"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default AdminAccount;
