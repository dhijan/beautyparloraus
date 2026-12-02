import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import {
  getBusinessSettings,
  getSecurityStatus,
  getShopSettingsFull,
  listLocations,
  saveBusinessSettings,
  saveShopSettingsFull,
} from "../api/adminApi";
import type { AdminLocation, BusinessSettings, ShopSettingsFull } from "../api/adminApi";
import { useAction } from "../lib/adminUi";

const STATES = ["NSW", "VIC", "QLD", "SA", "WA", "TAS", "ACT", "NT"];

/** Business settings the owner controls: bookings, payments, delivery, GST. */
function AdminSettings() {
  const [booking, setBooking] = useState<BusinessSettings | null>(null);
  const [shop, setShop] = useState<ShopSettingsFull | null>(null);
  const [locations, setLocations] = useState<AdminLocation[]>([]);
  const [system, setSystem] = useState<Awaited<ReturnType<typeof getSecurityStatus>> | null>(null);
  const { busy, run, Messages, setError } = useAction();

  useEffect(() => {
    Promise.all([getBusinessSettings(), getShopSettingsFull(), listLocations()])
      .then(([b, s, l]) => {
        setBooking(b);
        setShop(s);
        setLocations(l);
      })
      .catch((e: Error) => setError(e.message));
    getSecurityStatus().then(setSystem).catch(() => {});
  }, [setError]);

  if (!booking || !shop) {
    return (
      <div className="studio-page">
        <Messages />
        <p className="studio-muted">Loading settings…</p>
      </div>
    );
  }

  const b = (k: keyof BusinessSettings, v: unknown) => setBooking({ ...booking, [k]: v });
  const s = (k: keyof ShopSettingsFull, v: unknown) => setShop({ ...shop, [k]: v });

  const saveBooking = () =>
    run(async () => setBooking(await saveBusinessSettings(booking)), "Booking settings saved. They apply to new bookings straight away.");

  const saveShop = () =>
    run(async () => setShop(await saveShopSettingsFull(shop)), "Shop settings saved. New checkouts use them straight away.");

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Owner</div>
          <h1>Business settings</h1>
        </div>
        <span className="studio-muted">
          Salon addresses, phones and opening hours are under <Link to="/admin/website?page=locationsPage">Website Management → Contact & Locations</Link>.
        </span>
      </header>

      <Messages />

      {system && (
        <div className="studio-card console-status-row">
          <span className={`studio-badge ${system.stripeMode === "live" ? "confirmed" : system.stripeMode === "test" ? "pending" : "cancelled"}`}>
            Payments: {system.stripeMode === "live" ? "Live" : system.stripeMode === "test" ? "Test mode" : "Off"}
          </span>
          <span className={`studio-badge ${system.emailEnabled ? "confirmed" : "cancelled"}`}>Emails: {system.emailEnabled ? "On" : "Off"}</span>
          <span className="studio-muted">
            Payment and email keys are set on the server by your developer (see the Owner Guide). They are never shown here.
          </span>
        </div>
      )}

      <div className="studio-split even">
        <div className="studio-card">
          <span className="studio-eyebrow">Appointments and payments</span>
          <div className="console-fields">
            <label className="console-toggle">
              <input type="checkbox" checked={booking.allowFullPayment} onChange={(e) => b("allowFullPayment", e.target.checked)} />
              <span>Guests can pay the full price online</span>
            </label>
            <label className="console-toggle">
              <input type="checkbox" checked={booking.allowDeposit} onChange={(e) => b("allowDeposit", e.target.checked)} />
              <span>Guests can pay a 20% deposit online and the rest at the studio</span>
            </label>
            <label className="console-toggle">
              <input type="checkbox" checked={booking.allowPayInStore} onChange={(e) => b("allowPayInStore", e.target.checked)} />
              <span>Guests can book without paying online (pay everything at the studio)</span>
            </label>
            <label className="studio-field">
              <span>Hold an unpaid online booking for (minutes)</span>
              <input type="number" min={10} max={240} value={booking.bookingHoldMinutes} onChange={(e) => b("bookingHoldMinutes", Number(e.target.value))} />
              <small className="studio-muted">While the guest pays, nobody else can take the time. If they do not pay in time, it is released.</small>
            </label>
            <label className="studio-field">
              <span>Guests can reschedule online until (hours before)</span>
              <input type="number" min={0} max={336} value={booking.bookingChangeCutoffHours} onChange={(e) => b("bookingChangeCutoffHours", Number(e.target.value))} />
            </label>
            <label className="studio-field">
              <span>Bookings open this many days ahead</span>
              <input type="number" min={1} max={365} value={booking.bookingMaxDaysAhead} onChange={(e) => b("bookingMaxDaysAhead", Number(e.target.value))} />
            </label>
          </div>
          <span className="studio-eyebrow" style={{ marginTop: 18 }}>
            Cancellation and refund policy
          </span>
          <div className="console-fields">
            <label className="studio-field">
              <span>Full refund when cancelled at least (hours before)</span>
              <input type="number" min={0} max={336} value={booking.refundWindowHours} onChange={(e) => b("refundWindowHours", Number(e.target.value))} />
            </label>
            <label className="studio-field">
              <span>Cancelled later than that</span>
              <select value={booking.lateCancelRefund} onChange={(e) => b("lateCancelRefund", e.target.value)}>
                <option value="none">No refund</option>
                <option value="keep_deposit">Refund everything except the 20% deposit</option>
                <option value="full">Refund in full anyway</option>
              </select>
            </label>
            <small className="studio-muted">
              Refunds for online cancellations go back to the card automatically. Keep the wording in{" "}
              <Link to="/admin/website?page=policies">Policies → Cancellation</Link> in step with these settings.
            </small>
          </div>
          <div className="console-modal-foot">
            <button className="studio-btn" onClick={saveBooking} disabled={busy}>
              Save booking settings
            </button>
          </div>
        </div>

        <div className="studio-card">
          <span className="studio-eyebrow">Online shop: delivery and pick-up</span>
          <div className="console-fields">
            <label className="studio-field">
              <span>Online orders are sent from (stock comes from here)</span>
              <select value={shop.dispatchStudio} onChange={(e) => s("dispatchStudio", e.target.value)}>
                {locations.map((l) => (
                  <option key={l.k} value={l.k}>
                    {l.short}
                  </option>
                ))}
              </select>
              <small className="studio-muted">Online availability shows the stock at this location.</small>
            </label>
            <label className="console-toggle">
              <input type="checkbox" checked={shop.pickupEnabled} onChange={(e) => s("pickupEnabled", e.target.checked)} />
              <span>Free pick-up from a studio</span>
            </label>
            <label className="studio-field">
              <span>Pick-up time shown to customers</span>
              <input value={shop.pickupEta} onChange={(e) => s("pickupEta", e.target.value)} />
              <small className="studio-muted">Choose which studios offer pick-up under Contact & Locations.</small>
            </label>
            <label className="console-toggle">
              <input type="checkbox" checked={shop.deliveryEnabled} onChange={(e) => s("deliveryEnabled", e.target.checked)} />
              <span>Home delivery</span>
            </label>
            <div className="studio-field-grid" style={{ marginTop: 0 }}>
              <label className="studio-field">
                <span>Standard delivery ($)</span>
                <input type="number" min="0" step="0.05" value={shop.deliveryFee} onChange={(e) => s("deliveryFee", Number(e.target.value))} />
              </label>
              <label className="studio-field">
                <span>Standard delivery time</span>
                <input value={shop.standardEta} onChange={(e) => s("standardEta", e.target.value)} />
              </label>
              <label className="studio-field">
                <span>Free delivery over ($, blank = never)</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={shop.freeDeliveryOver ?? ""}
                  onChange={(e) => s("freeDeliveryOver", e.target.value === "" ? null : Number(e.target.value))}
                />
              </label>
            </div>
            <label className="console-toggle">
              <input type="checkbox" checked={shop.expressEnabled} onChange={(e) => s("expressEnabled", e.target.checked)} />
              <span>Express delivery</span>
            </label>
            <div className="studio-field-grid" style={{ marginTop: 0 }}>
              <label className="studio-field">
                <span>Express delivery ($)</span>
                <input type="number" min="0" step="0.05" value={shop.expressFee} onChange={(e) => s("expressFee", Number(e.target.value))} />
              </label>
              <label className="studio-field">
                <span>Express delivery time</span>
                <input value={shop.expressEta} onChange={(e) => s("expressEta", e.target.value)} />
              </label>
            </div>
            <div className="studio-field">
              <span>We deliver to</span>
              <div className="console-chip-list">
                {STATES.map((st) => {
                  const on = shop.shippingRegions.includes(st);
                  return (
                    <button
                      type="button"
                      key={st}
                      className={`console-chip ${on ? "on" : ""}`}
                      onClick={() => s("shippingRegions", on ? shop.shippingRegions.filter((x) => x !== st) : [...shop.shippingRegions, st])}
                    >
                      {st}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="studio-field">
              <span>Hold stock while a customer pays (minutes, 30–1440)</span>
              <input type="number" min={30} max={1440} value={shop.checkoutMinutes} onChange={(e) => s("checkoutMinutes", Number(e.target.value))} />
            </label>
            <label className="console-toggle">
              <input type="checkbox" checked={shop.autoStatusEmails} onChange={(e) => s("autoStatusEmails", e.target.checked)} />
              <span>Email customers automatically when an order's status changes</span>
            </label>
          </div>

          <span className="studio-eyebrow" style={{ marginTop: 18 }}>
            Business details and GST
          </span>
          <div className="console-fields">
            <label className="studio-field">
              <span>Business name (on receipts)</span>
              <input value={shop.businessName} onChange={(e) => s("businessName", e.target.value)} />
            </label>
            <label className="studio-field">
              <span>ABN</span>
              <input value={shop.abn} onChange={(e) => s("abn", e.target.value)} placeholder="11 digits" />
            </label>
            <label className="studio-field">
              <span>Business address (on receipts)</span>
              <textarea rows={2} value={shop.businessAddress} onChange={(e) => s("businessAddress", e.target.value)} />
            </label>
            <label className="console-toggle">
              <input type="checkbox" checked={shop.gstEnabled} onChange={(e) => s("gstEnabled", e.target.checked)} />
              <span>Registered for GST: issue tax invoices showing the GST included</span>
            </label>
          </div>
          <div className="console-modal-foot">
            <button className="studio-btn" onClick={saveShop} disabled={busy}>
              Save shop settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminSettings;
