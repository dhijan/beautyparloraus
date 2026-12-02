import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { createTreatment, getStudioContext, getTreatments, updateTreatment } from "../api/studioApi";
import { listAdminCategories } from "../api/adminApi";
import { can, getAdminSession } from "../api/adminAuthApi";
import type { Studio, Treatment } from "../api/bookingApi";
import type { ShopCategoryRecord } from "../types/shop";
import ImageField from "../components/admin/ImageField";
import { mediaUrl } from "../lib/media";
import { useAction } from "../lib/adminUi";

const DURATIONS = [5, 10, 15, 20, 30, 40, 45, 60, 75, 90, 120, 150, 180, 240];

interface Form {
  number: string | null;
  title: string;
  categoryId: string;
  description: string;
  dur: number;
  price: string;
  imageUrl: string;
  locations: string[];
  displayOrder: string;
  isActive: boolean;
}

const blank = (categoryId = ""): Form => ({
  number: null,
  title: "",
  categoryId,
  description: "",
  dur: 30,
  price: "",
  imageUrl: "",
  locations: [],
  displayOrder: "",
  isActive: true,
});

/**
 * The service menu: names, categories, prices, durations, pictures,
 * locations, order and visibility. One menu drives /services and booking.
 */
function AdminTreatments() {
  const [rows, setRows] = useState<Treatment[]>([]);
  const [categories, setCategories] = useState<ShopCategoryRecord[]>([]);
  const [studios, setStudios] = useState<Studio[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [filter, setFilter] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(true);
  const canEdit = can(getAdminSession(), "treatmentsEdit");
  const { busy, run, Messages, setError } = useAction();

  const load = useCallback(
    () =>
      getTreatments(showArchived)
        .then(setRows)
        .finally(() => setLoading(false)),
    [showArchived]
  );

  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
  }, [load, setError]);

  useEffect(() => {
    listAdminCategories("service")
      .then((c) => setCategories(c.filter((x) => !x.archived)))
      .catch(() => {});
    getStudioContext()
      .then((c) => setStudios(c.studios))
      .catch(() => {});
  }, []);

  const shown = useMemo(
    () => rows.filter((r) => (showArchived ? r.archived : !r.archived) && (!filter || String(r.categoryId) === filter)),
    [rows, showArchived, filter]
  );

  async function quickSave(number: string, patch: Parameters<typeof updateTreatment>[1]) {
    const before = rows;
    setRows(rows.map((r) => (r.number === number ? { ...r, ...patch } : r)));
    try {
      await updateTreatment(number, patch);
      setError("");
    } catch (e) {
      setError((e as Error).message);
      setRows(before);
    }
  }

  const edit = (t: Treatment) =>
    setForm({
      number: t.number,
      title: t.title,
      categoryId: t.categoryId ? String(t.categoryId) : "",
      description: t.description,
      dur: t.dur,
      price: String(t.price),
      imageUrl: t.imageUrl,
      locations: t.locations || [],
      displayOrder: String(t.displayOrder ?? ""),
      isActive: t.isActive,
    });

  const save = () =>
    form &&
    run(async () => {
      const body = {
        title: form.title.trim(),
        categoryId: Number(form.categoryId),
        description: form.description.trim(),
        dur: form.dur,
        price: Number(form.price),
        imageUrl: form.imageUrl,
        locations: form.locations,
        displayOrder: form.displayOrder === "" ? undefined : Number(form.displayOrder),
        isActive: form.isActive,
      };
      if (form.number) await updateTreatment(form.number, body);
      else await createTreatment(body);
      await load();
      setForm(null);
    }, form.number ? "Service saved. The website and booking page show the change now." : "Service added.");

  const archive = (t: Treatment, archived: boolean) =>
    run(async () => {
      await updateTreatment(t.number, { archived });
      await load();
      setForm(null);
    }, archived ? `${t.title} archived. Past bookings keep it.` : `${t.title} restored.`);

  const catName = (id: number | null) => categories.find((c) => c.id === id)?.name || "";
  const where = (t: Treatment) =>
    !t.locations?.length ? "All locations" : studios.filter((s) => t.locations.includes(s.k)).map((s) => s.short).join(", ");

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Services</div>
          <h1>Service menu</h1>
        </div>

        <div className="studio-head-actions">
          <span className="studio-muted" style={{ maxWidth: 380 }}>
            Prices and durations apply to new bookings. Existing appointments keep the price they were booked at.
          </span>
          {canEdit && (
            <button className="studio-btn" onClick={() => setForm(blank(categories[0] ? String(categories[0].id) : ""))}>
              <i className="fa-solid fa-plus" aria-hidden="true"></i> Add service
            </button>
          )}
        </div>
      </header>

      <Messages />

      {!canEdit && <p className="studio-muted">Only the owner can change the menu and prices.</p>}

      {form && canEdit && (
        <div className="studio-card console-editor">
          <h2 className="console-h2">{form.number ? `Edit ${form.title}` : "New service"}</h2>
          <div className="console-editor-grid">
            <div className="console-fields">
              <label className="studio-field">
                <span>Service name</span>
                <input value={form.title} maxLength={160} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </label>
              <label className="studio-field">
                <span>Category</span>
                <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                  <option value="">Choose…</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <small className="studio-muted">
                  New categories: <Link to="/admin/service-categories">Service Categories</Link>. Staff need the category ticked under Staff Management to be bookable.
                </small>
              </label>
              <div className="studio-field-grid" style={{ marginTop: 0 }}>
                <label className="studio-field">
                  <span>Price (AUD)</span>
                  <input type="number" min="0" step="0.5" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
                </label>
                <label className="studio-field">
                  <span>Duration</span>
                  <select value={form.dur} onChange={(e) => setForm({ ...form, dur: Number(e.target.value) })}>
                    {(DURATIONS.includes(form.dur) ? DURATIONS : [form.dur, ...DURATIONS]).map((d) => (
                      <option key={d} value={d}>
                        {d} min
                      </option>
                    ))}
                  </select>
                </label>
                <label className="studio-field">
                  <span>Display order</span>
                  <input type="number" min="0" value={form.displayOrder} onChange={(e) => setForm({ ...form, displayOrder: e.target.value })} />
                </label>
              </div>
              <label className="studio-field">
                <span>Description shown on the Services page</span>
                <textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </label>
              <label className="console-toggle">
                <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                <span>Bookable and shown on the website</span>
              </label>
            </div>
            <div className="console-fields">
              <ImageField label="Service picture" value={form.imageUrl} onChange={(url) => setForm({ ...form, imageUrl: url })} folder="services" hint="Leave empty to use the category's picture." />
              <div className="studio-field">
                <span>Offered at</span>
                <label className="console-toggle">
                  <input type="checkbox" checked={form.locations.length === 0} onChange={(e) => setForm({ ...form, locations: e.target.checked ? [] : studios.map((s) => s.k) })} />
                  <span>All locations</span>
                </label>
                {form.locations.length > 0 &&
                  studios.map((s) => (
                    <label key={s.k} className="console-toggle">
                      <input
                        type="checkbox"
                        checked={form.locations.includes(s.k)}
                        onChange={(e) =>
                          setForm({ ...form, locations: e.target.checked ? [...form.locations, s.k] : form.locations.filter((k) => k !== s.k) })
                        }
                      />
                      <span>{s.short}</span>
                    </label>
                  ))}
              </div>
            </div>
          </div>
          <div className="console-modal-foot">
            {form.number && (
              <button className="studio-btn ghost" disabled={busy} onClick={() => archive(rows.find((r) => r.number === form.number)!, true)}>
                Archive
              </button>
            )}
            <button className="studio-btn ghost" onClick={() => setForm(null)} disabled={busy}>
              Cancel
            </button>
            <button className="studio-btn" onClick={save} disabled={busy || !form.title.trim() || !form.categoryId || form.price === ""}>
              {busy ? "Saving…" : "Save service"}
            </button>
          </div>
        </div>
      )}

      <div className="studio-toolbar console-filters">
        <select className="console-select" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <label className="console-toggle">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          <span>Show archived services</span>
        </label>
      </div>

      <div className="studio-card studio-table-card scroll-x">
        <table className="console-table full">
          <thead>
            <tr>
              <th></th>
              <th>Service</th>
              <th>Category</th>
              <th>Duration</th>
              <th>Price</th>
              <th>Website</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={7} className="studio-muted">
                  Loading the menu…
                </td>
              </tr>
            )}
            {shown.map((t) => (
              <tr key={t.number}>
                <td>{t.imageUrl ? <img className="console-thumb" src={mediaUrl(t.imageUrl)} alt="" /> : <span className="console-thumb empty" />}</td>
                <td>
                  <span className="studio-ref">{t.number}</span> <strong>{t.title}</strong>
                  <div className="studio-muted">{where(t)}</div>
                </td>
                <td className="studio-muted">{catName(t.categoryId) || t.label}</td>
                <td>
                  <select
                    value={t.dur}
                    disabled={!canEdit || t.archived}
                    aria-label={`${t.title} duration`}
                    onChange={(e) => quickSave(t.number, { dur: Number(e.target.value) })}
                  >
                    {(DURATIONS.includes(t.dur) ? DURATIONS : [t.dur, ...DURATIONS]).map((d) => (
                      <option key={d} value={d}>
                        {d} min
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <span className="studio-price">
                    <em>$</em>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      disabled={!canEdit || t.archived}
                      aria-label={`${t.title} price`}
                      value={t.price}
                      onChange={(e) => setRows(rows.map((r) => (r.number === t.number ? { ...r, price: Number(e.target.value) } : r)))}
                      onBlur={(e) => {
                        const price = Number(e.target.value);
                        if (!Number.isFinite(price) || price < 0) {
                          setError("Price must be zero or more.");
                          return;
                        }
                        quickSave(t.number, { price });
                      }}
                    />
                  </span>
                </td>
                <td>
                  {t.archived ? (
                    <span className="studio-badge">Archived</span>
                  ) : (
                    <button
                      className={`studio-status ${t.isActive ? "on" : ""}`}
                      disabled={!canEdit}
                      aria-pressed={t.isActive}
                      onClick={() => quickSave(t.number, { isActive: !t.isActive })}
                    >
                      {t.isActive ? "Bookable" : "Hidden"}
                    </button>
                  )}
                </td>
                <td>
                  {canEdit &&
                    (t.archived ? (
                      <button className="studio-btn ghost" onClick={() => archive(t, false)} disabled={busy}>
                        Restore
                      </button>
                    ) : (
                      <button className="studio-btn ghost" onClick={() => edit(t)}>
                        Edit
                      </button>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default AdminTreatments;
