import { useEffect, useState } from "react";

import {
  createDiscountCode,
  getDiscountCodes,
  getShopSettings,
  saveShopSettings,
  setDiscountActive,
} from "../api/adminShopApi";
import type { DiscountCode, ShopSettings } from "../api/adminShopApi";
import { getStudioContext } from "../api/studioApi";
import type { Studio } from "../api/bookingApi";
import { dLabel, money } from "../lib/booking";

const blankCode = {
  code: "",
  description: "",
  kind: "percent" as "percent" | "fixed",
  amount: "",
  minSubtotal: "",
  maxRedemptions: "",
  startsOn: "",
  endsOn: "",
};

function AdminShopSettings() {
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [form, setForm] = useState({
    deliveryEnabled: false,
    deliveryFee: "",
    freeDeliveryOver: "",
    dispatchStudio: "R",
    gstEnabled: false,
    businessName: "",
    abn: "",
    businessAddress: "",
  });
  const [studios, setStudios] = useState<Studio[]>([]);
  const [codes, setCodes] = useState<DiscountCode[]>([]);
  const [draft, setDraft] = useState(blankCode);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([getShopSettings(), getDiscountCodes(), getStudioContext()])
      .then(([s, list, ctx]) => {
        setSettings(s);
        setForm({
          deliveryEnabled: s.deliveryEnabled,
          deliveryFee: String(s.deliveryFee),
          freeDeliveryOver: s.freeDeliveryOver === null ? "" : String(s.freeDeliveryOver),
          dispatchStudio: s.dispatchStudio,
          gstEnabled: s.gstEnabled,
          businessName: s.businessName,
          abn: s.abn,
          businessAddress: s.businessAddress,
        });
        setCodes(list);
        setStudios(ctx.studios);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  async function run(work: () => Promise<void>, done: string) {
    setBusy(true);
    try {
      await work();
      setError("");
      setNotice(done);
    } catch (e) {
      setNotice("");
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const saveSettings = () =>
    run(async () => {
      const saved = await saveShopSettings({
        deliveryEnabled: form.deliveryEnabled,
        deliveryFee: Number(form.deliveryFee || 0),
        freeDeliveryOver: form.freeDeliveryOver === "" ? null : Number(form.freeDeliveryOver),
        dispatchStudio: form.dispatchStudio,
        gstEnabled: form.gstEnabled,
        businessName: form.businessName,
        abn: form.abn,
        businessAddress: form.businessAddress,
      });
      setSettings(saved);
    }, "Store settings saved. New checkouts use them straight away.");

  const addCode = () =>
    run(async () => {
      await createDiscountCode({
        code: draft.code,
        description: draft.description,
        kind: draft.kind,
        amount: Number(draft.amount),
        minSubtotal: draft.minSubtotal === "" ? "" : Number(draft.minSubtotal),
        maxRedemptions: draft.maxRedemptions === "" ? "" : Number(draft.maxRedemptions),
        startsOn: draft.startsOn,
        endsOn: draft.endsOn,
      });
      setCodes(await getDiscountCodes());
      setDraft(blankCode);
    }, `Code ${draft.code.trim().toUpperCase()} created.`);

  const toggleCode = (code: DiscountCode) =>
    run(async () => {
      await setDiscountActive(code.id, !code.isActive);
      setCodes(await getDiscountCodes());
    }, code.isActive ? `${code.code} switched off.` : `${code.code} switched on.`);

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Owner only</div>
          <h1>Shop settings</h1>
        </div>
        <span className="studio-muted">
          Pick-up from any studio is always free. Changes apply to new checkouts.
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

      {!settings ? (
        <p className="studio-muted">Loading settings…</p>
      ) : (
        <div className="studio-split even">
          <div className="studio-card">
            <span className="studio-eyebrow">Delivery</span>
            <div className="studio-field-stack">
              <label className="studio-field">
                <span>Offer delivery in Australia</span>
                <select
                  value={form.deliveryEnabled ? "yes" : "no"}
                  onChange={(e) => setForm({ ...form, deliveryEnabled: e.target.value === "yes" })}
                >
                  <option value="no">No — studio pick-up only</option>
                  <option value="yes">Yes</option>
                </select>
              </label>
              <label className="studio-field">
                <span>Delivery fee (AUD, GST inclusive)</span>
                <input
                  type="number"
                  min="0"
                  step="0.05"
                  value={form.deliveryFee}
                  disabled={!form.deliveryEnabled}
                  onChange={(e) => setForm({ ...form, deliveryFee: e.target.value })}
                />
              </label>
              <label className="studio-field">
                <span>Free delivery when goods total reaches (blank = never)</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.freeDeliveryOver}
                  disabled={!form.deliveryEnabled}
                  onChange={(e) => setForm({ ...form, freeDeliveryOver: e.target.value })}
                />
              </label>
              <label className="studio-field">
                <span>Studio that sends deliveries (stock is taken from here)</span>
                <select
                  value={form.dispatchStudio}
                  onChange={(e) => setForm({ ...form, dispatchStudio: e.target.value })}
                >
                  {studios.map((s) => (
                    <option key={s.k} value={s.k}>
                      {s.short}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="studio-card">
            <span className="studio-eyebrow">GST and tax invoices</span>
            <div className="studio-field-stack">
              <label className="studio-field">
                <span>Business is registered for GST</span>
                <select
                  value={form.gstEnabled ? "yes" : "no"}
                  onChange={(e) => setForm({ ...form, gstEnabled: e.target.value === "yes" })}
                >
                  <option value="no">No — issue receipts</option>
                  <option value="yes">Yes — prices include GST, issue tax invoices</option>
                </select>
              </label>
              <label className="studio-field">
                <span>Business name on invoices</span>
                <input
                  value={form.businessName}
                  maxLength={160}
                  onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                />
              </label>
              <label className="studio-field">
                <span>ABN</span>
                <input
                  value={form.abn}
                  inputMode="numeric"
                  maxLength={14}
                  placeholder="11 digits"
                  onChange={(e) => setForm({ ...form, abn: e.target.value })}
                />
              </label>
              <label className="studio-field">
                <span>Business address on invoices</span>
                <textarea
                  rows={2}
                  value={form.businessAddress}
                  onChange={(e) => setForm({ ...form, businessAddress: e.target.value })}
                />
              </label>
              <p className="studio-muted">
                Prices are entered GST inclusive. With GST on, each order records
                its GST (1/11 of the total) and the customer's invoice is titled
                "Tax invoice" with your ABN. Check the setting with your
                accountant before switching it on.
              </p>
            </div>
          </div>
        </div>
      )}

      {settings && (
        <div className="studio-card-foot">
          <button className="studio-btn" onClick={saveSettings} disabled={busy}>
            Save store settings
          </button>
          <span className="studio-muted">
            Last saved {new Date(settings.updatedAt).toLocaleString("en-AU", { timeZone: "Australia/Sydney" })}
            {settings.updatedBy ? ` by ${settings.updatedBy}` : ""}
          </span>
        </div>
      )}

      <div className="studio-card">
        <div className="studio-card-head">
          <span className="studio-eyebrow">Discount codes</span>
          <span className="studio-muted">Codes apply to products, not delivery.</span>
        </div>

        <div className="studio-field-grid">
          <label className="studio-field">
            <span>Code</span>
            <input
              value={draft.code}
              maxLength={40}
              autoCapitalize="characters"
              placeholder="WELCOME10"
              onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })}
            />
          </label>
          <label className="studio-field">
            <span>Type</span>
            <select
              value={draft.kind}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value as "percent" | "fixed" })}
            >
              <option value="percent">Percent off</option>
              <option value="fixed">Dollars off</option>
            </select>
          </label>
          <label className="studio-field">
            <span>{draft.kind === "percent" ? "Percent" : "Amount (AUD)"}</span>
            <input
              type="number"
              min="0"
              step={draft.kind === "percent" ? "1" : "0.5"}
              value={draft.amount}
              onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
            />
          </label>
          <label className="studio-field">
            <span>Minimum spend (optional)</span>
            <input
              type="number"
              min="0"
              value={draft.minSubtotal}
              onChange={(e) => setDraft({ ...draft, minSubtotal: e.target.value })}
            />
          </label>
          <label className="studio-field">
            <span>Usage limit (optional)</span>
            <input
              type="number"
              min="1"
              step="1"
              value={draft.maxRedemptions}
              onChange={(e) => setDraft({ ...draft, maxRedemptions: e.target.value })}
            />
          </label>
          <label className="studio-field">
            <span>Starts (optional)</span>
            <input
              type="date"
              value={draft.startsOn}
              onChange={(e) => setDraft({ ...draft, startsOn: e.target.value })}
            />
          </label>
          <label className="studio-field">
            <span>Ends (optional)</span>
            <input
              type="date"
              value={draft.endsOn}
              onChange={(e) => setDraft({ ...draft, endsOn: e.target.value })}
            />
          </label>
          <label className="studio-field">
            <span>Note (staff only)</span>
            <input
              value={draft.description}
              maxLength={160}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              placeholder="First-order popup"
            />
          </label>
        </div>

        <div className="studio-card-foot">
          <button
            className="studio-btn"
            onClick={addCode}
            disabled={busy || !draft.code.trim() || !draft.amount}
          >
            Create code
          </button>
        </div>

        <div className="studio-moves" style={{ marginTop: 16 }}>
          {codes.length === 0 && <p className="studio-muted">No discount codes yet.</p>}
          {codes.map((c) => (
            <div key={c.id}>
              <div>
                <span className="mono">{c.code}</span>{" "}
                <span className={`studio-badge ${c.isActive ? "confirmed" : "cancelled"}`}>
                  {c.isActive ? "Active" : "Off"}
                </span>
                <div className="studio-eyebrow">
                  {c.kind === "percent" ? `${c.amount}% off` : `${money(c.amount)} off`}
                  {c.minSubtotal > 0 ? ` · min ${money(c.minSubtotal)}` : ""}
                  {` · used ${c.redemptions}${c.maxRedemptions ? ` of ${c.maxRedemptions}` : ""}`}
                  {c.startsOn ? ` · from ${dLabel(c.startsOn)}` : ""}
                  {c.endsOn ? ` · until ${dLabel(c.endsOn)}` : ""}
                  {c.description ? ` · ${c.description}` : ""}
                </div>
              </div>
              <button className="studio-btn ghost" onClick={() => toggleCode(c)} disabled={busy}>
                {c.isActive ? "Switch off" : "Switch on"}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default AdminShopSettings;
