import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { listBookings } from "../api/adminApi";
import type { BookingRow } from "../api/adminApi";
import { getStudioContext } from "../api/studioApi";
import type { Studio } from "../api/bookingApi";
import { getAdminSession } from "../api/adminAuthApi";
import { useStudioScope } from "../lib/studioScope";
import BookingPayments from "../components/admin/BookingPayments";
import { PAYMENT_LABEL, STATUS_LABEL, dLabel, itemsLabel, t12 } from "../lib/booking";
import { aud, useAction } from "../lib/adminUi";

const sydneyToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** Every booking with its payment status: unpaid, deposit paid, fully paid or refunded. */
function AdminBookings() {
  const session = getAdminSession();
  const [params, setParams] = useSearchParams();
  const [studios, setStudios] = useState<Studio[]>([]);
  const [studio, setStudio] = useStudioScope();
  const [from, setFrom] = useState(sydneyToday());
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [payment, setPayment] = useState(params.get("payment") || "");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<BookingRow[]>([]);
  const [open, setOpen] = useState<string | null>(params.get("ref"));
  const [loading, setLoading] = useState(true);
  const { Messages, setError } = useAction();

  useEffect(() => {
    getStudioContext()
      .then((c) => setStudios(c.studios))
      .catch(() => {});
  }, []);

  const load = useCallback(
    () =>
      listBookings({ studio, from, to, status, payment, q })
        .then(setRows)
        .catch((e: Error) => setError(e.message))
        .finally(() => setLoading(false)),
    [studio, from, to, status, payment, q, setError]
  );

  useEffect(() => {
    const t = window.setTimeout(load, 250);
    return () => window.clearTimeout(t);
  }, [load]);

  const choose = (ref: string | null) => {
    setOpen(ref);
    const next = new URLSearchParams(params);
    if (ref) next.set("ref", ref);
    else next.delete("ref");
    setParams(next, { replace: true });
  };

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Bookings</div>
          <h1>All bookings</h1>
        </div>
        <div className="studio-head-actions">
          <Link className="studio-btn ghost" to="/admin/requests">
            Requests to confirm
          </Link>
          <Link className="studio-btn" to="/admin/diary">
            Open calendar
          </Link>
        </div>
      </header>

      <Messages />

      <div className="studio-toolbar console-filters">
        {session?.role === "owner" && (
          <select className="console-select" value={studio} onChange={(e) => setStudio(e.target.value)} aria-label="Location">
            <option value="all">All locations</option>
            {studios.map((s) => (
              <option key={s.k} value={s.k}>
                {s.short}
              </option>
            ))}
          </select>
        )}
        <label className="console-inline">
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="console-inline">
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <select className="console-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          {Object.entries(STATUS_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select className="console-select" value={payment} onChange={(e) => setPayment(e.target.value)} aria-label="Payment">
          <option value="">Any payment</option>
          <option value="balance_due">Balance still due</option>
          {Object.entries(PAYMENT_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <label className="studio-search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reference, name, phone or email" />
        </label>
      </div>

      <div className={`console-two-col ${open ? "with-panel" : "single"}`}>
        <div className="studio-card studio-table-card scroll-x">
          <table className="console-table full">
            <thead>
              <tr>
                <th>When</th>
                <th>Client</th>
                <th>Treatment</th>
                <th>Status</th>
                <th>Payment</th>
                <th className="num">Due</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={6} className="studio-muted">
                    Loading…
                  </td>
                </tr>
              )}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="studio-muted">
                    No bookings match.
                  </td>
                </tr>
              )}
              {rows.map((b) => (
                <tr key={b.ref} className={`clickable ${open === b.ref ? "active" : ""}`} onClick={() => choose(b.ref)}>
                  <td className="mono">
                    {dLabel(b.date)} {t12(b.time)}
                  </td>
                  <td>
                    <strong>{b.name}</strong>
                    <div className="studio-muted">
                      {b.ref} · {studios.find((s) => s.k === b.studio)?.short || b.studio}
                    </div>
                  </td>
                  <td>
                    {itemsLabel(b)}
                    <div className="studio-muted">{b.staffName}</div>
                  </td>
                  <td>
                    <span className={`studio-badge ${b.status}`}>{STATUS_LABEL[b.status]}</span>
                  </td>
                  <td>
                    <span className={`console-pay ${b.paymentStatus}`}>{PAYMENT_LABEL[b.paymentStatus]}</span>
                  </td>
                  <td className="num">{["cancelled", "declined", "expired"].includes(b.status) ? "—" : aud(b.balanceDue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {open && (
          <aside className="studio-card console-sticky">
            <BookingPayments key={open} refCode={open} onChanged={load} onClose={() => choose(null)} />
          </aside>
        )}
      </div>
    </div>
  );
}

export default AdminBookings;
