import { useEffect, useState } from "react";

import {
  createTeamMember,
  getStudioContext,
  getTeam,
  updateTeamMember,
} from "../api/studioApi";
import type { TeamMember } from "../api/studioApi";
import type { Studio } from "../api/bookingApi";
import type { AdminRole } from "../api/adminAuthApi";

const ROLE_COPY: Record<AdminRole, string> = {
  owner: "Everything: website, products, prices, bookings, stock, reports, settings and accounts",
  manager: "One location: bookings, calendar, staff and roster, stock, orders and reports",
  staff: "One location: appointments, check-in, payments at the counter, in-store sales and stock use",
};

const blankDraft = {
  username: "",
  name: "",
  role: "staff" as AdminRole,
  studio: "R",
  password: "",
  email: "",
};

function AdminTeam() {
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [studios, setStudios] = useState<Studio[]>([]);
  const [draft, setDraft] = useState(blankDraft);
  const [resetFor, setResetFor] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([getTeam(), getStudioContext()])
      .then(([members, ctx]) => {
        setTeam(members);
        setStudios(ctx.studios);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const studioName = (key: string | null) =>
    key ? studios.find((s) => s.k === key)?.short || key : "All studios";

  async function run(work: () => Promise<void>, done: string) {
    setBusy(true);
    try {
      await work();
      setTeam(await getTeam());
      setError("");
      setNotice(done);
    } catch (e) {
      setNotice("");
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Owner only</div>
          <h1>User management</h1>
        </div>
        <span className="studio-muted">
          Give everyone their own sign-in. Managers and staff only ever see
          their own location.
        </span>
      </header>

      {error && (
        <p className="studio-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="studio-muted" role="status">
          {notice}
        </p>
      )}

      <div className="studio-card">
        <div className="studio-card-head">
          <span className="studio-eyebrow">Add an account</span>
          <span className="studio-muted">{ROLE_COPY[draft.role]}</span>
        </div>

        <form
          className="studio-field-grid"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await createTeamMember({
                ...draft,
                username: draft.username.trim().toLowerCase(),
                studio: draft.role === "owner" ? null : draft.studio,
              });
              setDraft(blankDraft);
            }, `Account ${draft.username.trim().toLowerCase()} created. Share the password privately.`);
          }}
        >
          <label className="studio-field">
            <span>Username</span>
            <input
              value={draft.username}
              onChange={(e) => setDraft({ ...draft, username: e.target.value })}
              autoComplete="off"
              autoCapitalize="none"
              required
              minLength={3}
              maxLength={40}
              placeholder="e.g. nadia"
            />
          </label>

          <label className="studio-field">
            <span>Name</span>
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              maxLength={120}
              placeholder="Shown in the console"
            />
          </label>

          <label className="studio-field">
            <span>Email (for password resets)</span>
            <input
              type="email"
              value={draft.email}
              onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              autoComplete="off"
              maxLength={160}
              placeholder="name@example.com"
            />
          </label>

          <label className="studio-field">
            <span>Role</span>
            <select
              value={draft.role}
              onChange={(e) => setDraft({ ...draft, role: e.target.value as AdminRole })}
            >
              <option value="staff">Staff</option>
              <option value="manager">Manager</option>
              <option value="owner">Owner</option>
            </select>
          </label>

          {draft.role !== "owner" && (
            <label className="studio-field">
              <span>Studio</span>
              <select
                value={draft.studio}
                onChange={(e) => setDraft({ ...draft, studio: e.target.value })}
              >
                {studios.map((s) => (
                  <option key={s.k} value={s.k}>
                    {s.short}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="studio-field">
            <span>Temporary password</span>
            <input
              type="password"
              value={draft.password}
              onChange={(e) => setDraft({ ...draft, password: e.target.value })}
              autoComplete="new-password"
              required
              minLength={10}
              placeholder="10+ characters, letters and numbers"
            />
          </label>

          <div className="studio-card-foot" style={{ alignSelf: "end" }}>
            <button className="studio-btn" type="submit" disabled={busy}>
              Create account
            </button>
          </div>
        </form>
      </div>

      <div className="studio-stack">
        {loading ? (
          <p className="studio-muted">Loading accounts…</p>
        ) : team.length === 0 ? (
          <div className="studio-card studio-empty">
            <h3>No named accounts yet</h3>
            <p>
              You are signed in with the setup account from the server settings.
              Create an owner account for yourself, then turn that one off by
              clearing ADMIN_PASSWORD.
            </p>
          </div>
        ) : (
          team.map((m) => (
            <div className="studio-card studio-request" key={m.id}>
              <span className="studio-avatar" aria-hidden="true">
                {(m.name || m.username).slice(0, 1).toUpperCase()}
              </span>

              <div className="studio-request-body">
                <div className="studio-request-top">
                  <strong>{m.name || m.username}</strong>
                  <span className="studio-ref">{m.username}</span>
                  <span className={`studio-badge ${m.isActive ? "confirmed" : "cancelled"}`}>
                    {m.isActive ? "Active" : "Disabled"}
                  </span>
                  {m.locked && <span className="studio-badge cancelled">Locked</span>}
                </div>
                <div className="studio-muted">
                  {m.role[0].toUpperCase() + m.role.slice(1)} · {studioName(m.studio)} ·{" "}
                  {m.email ? `${m.email} · ` : "no email · "}
                  {m.lastLoginAt
                    ? `last signed in ${new Date(m.lastLoginAt).toLocaleDateString("en-AU")}`
                    : "never signed in"}
                </div>

                {resetFor === m.id && (
                  <form
                    className="studio-move-row"
                    style={{ marginTop: 10 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      run(async () => {
                        await updateTeamMember(m.id, { password: resetPassword });
                        setResetFor(null);
                        setResetPassword("");
                      }, `Password reset for ${m.username}. They have been signed out everywhere.`);
                    }}
                  >
                    <input
                      type="password"
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      placeholder="New password"
                      autoComplete="new-password"
                      minLength={10}
                      required
                      aria-label={`New password for ${m.username}`}
                    />
                    <button className="studio-btn" type="submit" disabled={busy}>
                      Save
                    </button>
                  </form>
                )}
              </div>

              <div className="studio-request-actions">
                <button
                  className="studio-btn ghost"
                  onClick={() => {
                    setResetFor(resetFor === m.id ? null : m.id);
                    setResetPassword("");
                  }}
                >
                  {resetFor === m.id ? "Close" : "Reset password"}
                </button>
                {m.locked && (
                  <button
                    className="studio-btn ghost"
                    disabled={busy}
                    onClick={() =>
                      run(() => updateTeamMember(m.id, { unlock: true }).then(() => {}), `${m.username} unlocked.`)
                    }
                  >
                    Unlock
                  </button>
                )}
                <button
                  className={`studio-btn ${m.isActive ? "danger" : "solid"}`}
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => updateTeamMember(m.id, { isActive: !m.isActive }).then(() => {}),
                      m.isActive ? `${m.username} can no longer sign in.` : `${m.username} re-enabled.`
                    )
                  }
                >
                  {m.isActive ? "Disable" : "Enable"}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default AdminTeam;
