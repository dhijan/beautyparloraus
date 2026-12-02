import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { createDiscount, listAdminCategories, listAdminProducts, listDiscounts, updateDiscount } from "../api/adminApi";
import type { AdminProduct, Discount, DiscountInput } from "../api/adminApi";
import { apiRequest } from "../api/http";
import type { ShopCategoryRecord } from "../types/shop";
import { aud, fmtDate, useAction } from "../lib/adminUi";

const blank: DiscountInput = {
  code: "",
  description: "",
  kind: "percent",
  amount: 10,
  minSubtotal: "",
  maxRedemptions: "",
  startsOn: null,
  endsOn: null,
  isActive: true,
  appliesTo: "all",
  productIds: [],
  categoryIds: [],
};

/** Discount codes (percentage or dollar amount, for everything or chosen products or categories) and sign-ups. */
function AdminOffers() {
  const [codes, setCodes] = useState<Discount[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<ShopCategoryRecord[]>([]);
  const [signups, setSignups] = useState<{ firstName: string; email: string; createdAt: string }[]>([]);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [form, setForm] = useState<DiscountInput>(blank);
  const { busy, run, Messages } = useAction();

  const load = useCallback(() => listDiscounts().then(setCodes), []);
  useEffect(() => {
    load().catch(() => {});
    listAdminProducts({ status: "active" }).then(setProducts).catch(() => {});
    listAdminCategories("product").then((c) => setCategories(c.filter((x) => !x.archived))).catch(() => {});
    apiRequest<{ firstName: string; email: string; createdAt: string }[]>("/signups", {}, { admin: true })
      .then(setSignups)
      .catch(() => {});
  }, [load]);

  const start = (d: Discount | null) => {
    setEditing(d ? d.id : "new");
    setForm(d ? { ...d, minSubtotal: d.minSubtotal || "", maxRedemptions: d.maxRedemptions ?? "" } : blank);
  };

  const save = () =>
    run(async () => {
      const body = { ...form, startsOn: form.startsOn || null, endsOn: form.endsOn || null };
      if (editing === "new") await createDiscount(body);
      else if (editing) await updateDiscount(editing, body);
      await load();
      setEditing(null);
    }, "Offer saved. It works at checkout straight away.");

  const toggle = (d: Discount) =>
    run(async () => {
      await updateDiscount(d.id, { isActive: !d.isActive });
      await load();
    }, d.isActive ? `${d.code} switched off.` : `${d.code} switched on.`);

  const describe = (d: Discount) => {
    const off = d.kind === "percent" ? `${d.amount}% off` : `${aud(d.amount)} off`;
    const scope =
      d.appliesTo === "products"
        ? `${d.productIds.length} product(s)`
        : d.appliesTo === "categories"
          ? categories.filter((c) => d.categoryIds.includes(c.id)).map((c) => c.name).join(", ") || "chosen categories"
          : "everything";
    return `${off} ${scope}`;
  };

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Marketing</div>
          <h1>Offers and discounts</h1>
        </div>
        <div className="studio-head-actions">
          <Link className="studio-btn ghost" to="/admin/website?page=announcement">
            Promotional banner
          </Link>
          <Link className="studio-btn ghost" to="/admin/website?page=popup">
            Sign-up popup
          </Link>
          <button className="studio-btn" onClick={() => start(null)}>
            <i className="fa-solid fa-plus" aria-hidden="true"></i> New discount code
          </button>
        </div>
      </header>

      <Messages />

      {editing && (
        <div className="studio-card console-editor">
          <h2 className="console-h2">{editing === "new" ? "New discount code" : `Edit ${form.code}`}</h2>
          <div className="studio-field-grid">
            <label className="studio-field">
              <span>Code customers type</span>
              <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} disabled={editing !== "new"} placeholder="SPRING20" maxLength={40} />
            </label>
            <label className="studio-field">
              <span>Description (for you)</span>
              <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={160} />
            </label>
            <label className="studio-field">
              <span>Type</span>
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "percent" | "fixed" })}>
                <option value="percent">Percentage off</option>
                <option value="fixed">Dollar amount off</option>
              </select>
            </label>
            <label className="studio-field">
              <span>{form.kind === "percent" ? "Percent off" : "Dollars off"}</span>
              <input type="number" min="0" step={form.kind === "percent" ? 1 : 0.5} value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} />
            </label>
            <label className="studio-field">
              <span>Minimum order (optional)</span>
              <input type="number" min="0" step="1" value={form.minSubtotal} onChange={(e) => setForm({ ...form, minSubtotal: e.target.value === "" ? "" : Number(e.target.value) })} />
            </label>
            <label className="studio-field">
              <span>Maximum uses (optional)</span>
              <input type="number" min="1" step="1" value={form.maxRedemptions ?? ""} onChange={(e) => setForm({ ...form, maxRedemptions: e.target.value === "" ? "" : Number(e.target.value) })} />
            </label>
            <label className="studio-field">
              <span>Starts (optional)</span>
              <input type="date" value={form.startsOn || ""} onChange={(e) => setForm({ ...form, startsOn: e.target.value || null })} />
            </label>
            <label className="studio-field">
              <span>Ends (optional)</span>
              <input type="date" value={form.endsOn || ""} onChange={(e) => setForm({ ...form, endsOn: e.target.value || null })} />
            </label>
            <label className="studio-field">
              <span>Applies to</span>
              <select value={form.appliesTo} onChange={(e) => setForm({ ...form, appliesTo: e.target.value as DiscountInput["appliesTo"] })}>
                <option value="all">The whole order</option>
                <option value="products">Chosen products only</option>
                <option value="categories">Chosen categories only</option>
              </select>
            </label>
          </div>
          {form.appliesTo === "products" && (
            <div className="console-subgroup">
              <span className="studio-eyebrow">Products</span>
              <div className="console-chip-list">
                {products.map((p) => {
                  const on = form.productIds.includes(p.id);
                  return (
                    <button
                      type="button"
                      key={p.id}
                      className={`console-chip ${on ? "on" : ""}`}
                      onClick={() => setForm({ ...form, productIds: on ? form.productIds.filter((id) => id !== p.id) : [...form.productIds, p.id] })}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {form.appliesTo === "categories" && (
            <div className="console-subgroup">
              <span className="studio-eyebrow">Categories</span>
              <div className="console-chip-list">
                {categories.map((c) => {
                  const on = form.categoryIds.includes(c.id);
                  return (
                    <button
                      type="button"
                      key={c.id}
                      className={`console-chip ${on ? "on" : ""}`}
                      onClick={() => setForm({ ...form, categoryIds: on ? form.categoryIds.filter((id) => id !== c.id) : [...form.categoryIds, c.id] })}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <label className="console-toggle" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
            <span>Active</span>
          </label>
          <div className="console-modal-foot">
            <button className="studio-btn ghost" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </button>
            <button className="studio-btn" onClick={save} disabled={busy || form.code.trim().length < 3}>
              {busy ? "Saving…" : "Save offer"}
            </button>
          </div>
        </div>
      )}

      <div className="studio-card studio-table-card scroll-x">
        <table className="console-table full">
          <thead>
            <tr>
              <th>Code</th>
              <th>Offer</th>
              <th>Dates</th>
              <th className="num">Used</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {codes.length === 0 && (
              <tr>
                <td colSpan={6} className="studio-muted">
                  No discount codes yet.
                </td>
              </tr>
            )}
            {codes.map((d) => (
              <tr key={d.id}>
                <td>
                  <strong className="mono">{d.code}</strong>
                  {d.description && <div className="studio-muted">{d.description}</div>}
                </td>
                <td>
                  {describe(d)}
                  {d.minSubtotal > 0 && <div className="studio-muted">Minimum {aud(d.minSubtotal)}</div>}
                </td>
                <td className="studio-muted">
                  {d.startsOn ? fmtDate(d.startsOn) : "Now"} – {d.endsOn ? fmtDate(d.endsOn) : "no end"}
                </td>
                <td className="num">
                  {d.redemptions}
                  {d.maxRedemptions ? ` / ${d.maxRedemptions}` : ""}
                </td>
                <td>{d.isActive ? <span className="studio-badge confirmed">Active</span> : <span className="studio-badge">Off</span>}</td>
                <td>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button className="studio-btn ghost" onClick={() => start(d)}>
                      Edit
                    </button>
                    <button className="studio-btn ghost" onClick={() => toggle(d)} disabled={busy}>
                      {d.isActive ? "Switch off" : "Switch on"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="studio-card">
        <span className="studio-eyebrow">Popup sign-ups ({signups.length})</span>
        <p className="studio-muted">People who asked for the first-order discount. Create a code above and email it to them.</p>
        <ul className="console-plain-list">
          {signups.slice(0, 50).map((s) => (
            <li key={s.email}>
              <span>
                {s.firstName} · {s.email}
              </span>
              <span className="studio-muted">{fmtDate(s.createdAt)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default AdminOffers;
