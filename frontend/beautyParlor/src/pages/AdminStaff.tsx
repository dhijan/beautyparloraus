import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { createTherapist, listAdminCategories, setTherapistSkills, updateTherapist } from "../api/adminApi";
import { apiRequest } from "../api/http";
import { getStudioContext } from "../api/studioApi";
import type { RosterTherapist } from "../api/studioApi";
import type { Studio } from "../api/bookingApi";
import type { ShopCategoryRecord } from "../types/shop";
import { getAdminSession } from "../api/adminAuthApi";
import { useStudioScope } from "../lib/studioScope";
import { dLabel, t12 } from "../lib/booking";
import { useAction } from "../lib/adminUi";

type Therapist = RosterTherapist & { isActive: boolean; categoryIds: number[] };

const blank = { name: "", role: "", studio: "", categoryIds: [] as number[] };

/** Therapists: add, edit, move between locations, qualifications, deactivate. */
function AdminStaff() {
  const session = getAdminSession();
  const [studio] = useStudioScope();
  const [studios, setStudios] = useState<Studio[]>([]);
  const [staff, setStaff] = useState<Therapist[]>([]);
  const [categories, setCategories] = useState<ShopCategoryRecord[]>([]);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState(blank);
  const [upcoming, setUpcoming] = useState<{ ref: string; date: string; time: string; name: string }[]>([]);
  const { busy, run, Messages } = useAction();

  const load = useCallback(
    () =>
      apiRequest<{ staff: Therapist[] }>(`/studio/roster?all=1${studio && studio !== "all" ? `&studio=${studio}` : ""}`, {}, { admin: true }).then((r) =>
        setStaff(r.staff)
      ),
    [studio]
  );

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  useEffect(() => {
    getStudioContext()
      .then((c) => setStudios(c.studios))
      .catch(() => {});
    listAdminCategories("service")
      .then((c) => setCategories(c.filter((x) => !x.archived)))
      .catch(() => {});
  }, []);

  const start = (t: Therapist | null) => {
    setUpcoming([]);
    setEditing(t ? t.id : "new");
    setForm(
      t
        ? { name: t.name, role: t.role, studio: t.studio, categoryIds: t.categoryIds || [] }
        : { ...blank, studio: session?.studio || (studio !== "all" ? studio : studios[0]?.k || "") }
    );
  };

  const current = staff.find((s) => s.id === editing) || null;

  const save = () =>
    run(async () => {
      if (editing === "new") {
        await createTherapist(form);
      } else if (editing) {
        const r = await updateTherapist(editing, { name: form.name, role: form.role, studio: form.studio });
        await setTherapistSkills(editing, form.categoryIds);
        setUpcoming(r.upcoming || []);
      }
      await load();
      if (editing === "new") setEditing(null);
    }, editing === "new" ? "Therapist added with standard trading hours. Adjust them under Staff Roster." : "Saved.");

  const setActive = (t: Therapist, isActive: boolean) =>
    (isActive || window.confirm(`Deactivate ${t.name}? They keep their history but cannot be booked.`)) &&
    run(async () => {
      const r = await updateTherapist(t.id, { isActive });
      setUpcoming(r.upcoming || []);
      await load();
    }, isActive ? `${t.name} can be booked again.` : `${t.name} deactivated.`);

  const studioName = (k: string) => studios.find((s) => s.k === k)?.short || k;

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Staff</div>
          <h1>Staff management</h1>
        </div>
        <div className="studio-head-actions">
          <Link className="studio-btn ghost" to="/admin/roster">
            Working hours (roster)
          </Link>
          <button className="studio-btn" onClick={() => start(null)}>
            <i className="fa-solid fa-plus" aria-hidden="true"></i> Add therapist
          </button>
        </div>
      </header>

      <Messages />

      {upcoming.length > 0 && (
        <div className="studio-card">
          <span className="studio-eyebrow">Appointments to reassign</span>
          <p className="studio-muted">These bookings are still with this therapist. Open each one in the calendar and move it to someone else.</p>
          <ul className="console-plain-list">
            {upcoming.map((b) => (
              <li key={b.ref}>
                <Link to={`/admin/bookings?ref=${b.ref}`}>
                  {b.ref} · {dLabel(b.date)} {t12(b.time)} · {b.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {editing && (
        <div className="studio-card console-editor">
          <h2 className="console-h2">{editing === "new" ? "New therapist" : `Edit ${current?.name}`}</h2>
          <div className="studio-field-grid">
            <label className="studio-field">
              <span>Name (shown to customers)</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} />
            </label>
            <label className="studio-field">
              <span>Title</span>
              <input value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} placeholder="e.g. Senior brow artist" maxLength={120} />
            </label>
            <label className="studio-field">
              <span>Location</span>
              <select value={form.studio} onChange={(e) => setForm({ ...form, studio: e.target.value })} disabled={session?.role !== "owner"}>
                {studios.map((s) => (
                  <option key={s.k} value={s.k}>
                    {s.short}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="console-subgroup">
            <span className="studio-eyebrow">Qualified for</span>
            <div className="console-chip-list">
              {categories.map((c) => {
                const on = form.categoryIds.includes(c.id);
                return (
                  <button
                    type="button"
                    key={c.id}
                    className={`console-chip ${on ? "on" : ""}`}
                    aria-pressed={on}
                    onClick={() => setForm({ ...form, categoryIds: on ? form.categoryIds.filter((id) => id !== c.id) : [...form.categoryIds, c.id] })}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="console-modal-foot">
            <button className="studio-btn ghost" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </button>
            <button className="studio-btn" onClick={save} disabled={busy || form.name.trim().length < 2 || !form.studio}>
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}

      <div className="studio-card studio-table-card scroll-x">
        <table className="console-table full">
          <thead>
            <tr>
              <th>Therapist</th>
              <th>Location</th>
              <th>Qualified for</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {staff.map((t) => (
              <tr key={t.id} className={t.isActive ? "" : "muted"}>
                <td>
                  <strong>{t.name}</strong>
                  <div className="studio-muted">{t.role}</div>
                </td>
                <td>{studioName(t.studio)}</td>
                <td className="studio-muted">{(t.cats || []).join(", ") || "Nothing yet"}</td>
                <td>{t.isActive ? <span className="studio-badge confirmed">Active</span> : <span className="studio-badge">Inactive</span>}</td>
                <td>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button className="studio-btn ghost" onClick={() => start(t)}>
                      Edit
                    </button>
                    <button className={`studio-btn ${t.isActive ? "danger" : "ghost"}`} onClick={() => setActive(t, !t.isActive)} disabled={busy}>
                      {t.isActive ? "Deactivate" : "Reactivate"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="studio-muted">Sign-in accounts for the admin dashboard are managed separately under User Management.</p>
    </div>
  );
}

export default AdminStaff;
