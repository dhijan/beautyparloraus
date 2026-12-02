import { useCallback, useEffect, useState } from "react";
import { createReview, deleteReview, listAdminReviews, updateReview } from "../api/adminApi";
import type { Review } from "../types/review";
import { useAction } from "../lib/adminUi";

const blank: Partial<Review> = { clientName: "", serviceName: "", location: "", rating: 5, reviewText: "", isFeatured: true, isActive: true, displayOrder: 0 };

/** Client reviews shown on the homepage. */
function AdminReviews() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [form, setForm] = useState<Partial<Review>>(blank);
  const { busy, run, Messages } = useAction();

  const load = useCallback(() => listAdminReviews().then(setReviews), []);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const save = () =>
    run(async () => {
      if (editing === "new") await createReview(form);
      else if (editing) await updateReview(editing, form);
      await load();
      setEditing(null);
    }, "Review saved.");

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Website</div>
          <h1>Reviews</h1>
        </div>
        <div className="studio-head-actions">
          <span className="studio-muted">Featured, visible reviews appear on the homepage, in order.</span>
          <button
            className="studio-btn"
            onClick={() => {
              setEditing("new");
              setForm({ ...blank, displayOrder: reviews.length + 1 });
            }}
          >
            <i className="fa-solid fa-plus" aria-hidden="true"></i> Add review
          </button>
        </div>
      </header>

      <Messages />

      {editing && (
        <div className="studio-card console-editor">
          <div className="studio-field-grid">
            <label className="studio-field">
              <span>Client name</span>
              <input value={form.clientName || ""} onChange={(e) => setForm({ ...form, clientName: e.target.value })} />
            </label>
            <label className="studio-field">
              <span>Treatment</span>
              <input value={form.serviceName || ""} onChange={(e) => setForm({ ...form, serviceName: e.target.value })} />
            </label>
            <label className="studio-field">
              <span>Studio</span>
              <input value={form.location || ""} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            </label>
            <label className="studio-field">
              <span>Stars</span>
              <select value={form.rating} onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })}>
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {"★".repeat(n)}
                  </option>
                ))}
              </select>
            </label>
            <label className="studio-field">
              <span>Order</span>
              <input type="number" value={form.displayOrder ?? 0} onChange={(e) => setForm({ ...form, displayOrder: Number(e.target.value) })} />
            </label>
          </div>
          <label className="studio-field" style={{ marginTop: 12 }}>
            <span>Review</span>
            <textarea rows={4} value={form.reviewText || ""} onChange={(e) => setForm({ ...form, reviewText: e.target.value })} />
          </label>
          <label className="console-toggle">
            <input type="checkbox" checked={Boolean(form.isFeatured)} onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })} />
            <span>Feature on the homepage</span>
          </label>
          <label className="console-toggle">
            <input type="checkbox" checked={form.isActive !== false} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
            <span>Visible</span>
          </label>
          <div className="console-modal-foot">
            <button className="studio-btn ghost" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </button>
            <button className="studio-btn" onClick={save} disabled={busy}>
              Save review
            </button>
          </div>
        </div>
      )}

      <div className="console-cards">
        {reviews.map((r) => (
          <div key={r.id} className={`studio-card console-card-row ${r.isActive ? "" : "muted"}`}>
            <div>
              <strong>{r.clientName}</strong> <span className="studio-muted">{"★".repeat(r.rating)}</span>
              <div className="studio-muted">
                {r.serviceName} {r.location && `· ${r.location}`} · order {r.displayOrder}
                {r.isFeatured ? " · on homepage" : ""}
                {!r.isActive ? " · hidden" : ""}
              </div>
              <p style={{ margin: "8px 0 0" }}>“{r.reviewText}”</p>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                className="studio-btn ghost"
                onClick={() => {
                  setEditing(r.id);
                  setForm(r);
                }}
              >
                Edit
              </button>
              <button
                className="studio-btn danger"
                disabled={busy}
                onClick={() =>
                  window.confirm("Delete this review?") &&
                  run(async () => {
                    await deleteReview(r.id);
                    await load();
                  }, "Review deleted.")
                }
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default AdminReviews;
