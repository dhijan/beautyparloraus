import { useEffect, useMemo, useState } from "react";

import { getOrders, notifyOrder, setOrderStatus } from "../api/adminShopApi";
import type { AdminOrder } from "../types/adminOrder";
import { dLabel, money } from "../lib/booking";

// Statuses staff can set on a paid order.
const STATUSES = ["confirmed", "processing", "ready", "completed", "cancelled", "refunded"];

const STATUS_LABEL: Record<string, string> = {
  awaiting_payment: "awaiting payment",
  expired: "checkout abandoned",
  payment_review: "check payment",
  confirmed: "paid · new",
  processing: "processing",
  ready: "ready to collect",
  completed: "completed",
  cancelled: "cancelled",
  refunded: "refunded",
  pending: "pending",
};

// Which states still need someone to act — drives the "needs action" filter
// and the top counter.
const OPEN = ["pending", "confirmed", "processing", "ready", "payment_review"];

// Checkouts that never completed. Shown separately and never counted as sales.
const UNPAID = ["awaiting_payment", "expired"];

function AdminOrders() {
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [tab, setTab] = useState("open");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      setOrders(await getOrders());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // Deferred so the fetch's state updates never run inside the effect body.
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const rows = useMemo(() => {
    const needle = query.toLowerCase().trim();

    return orders.filter((o) => {
      const matchesTab =
        tab === "all"
          ? !UNPAID.includes(o.status)
          : tab === "open"
            ? OPEN.includes(o.status)
            : tab === "unpaid"
              ? UNPAID.includes(o.status)
              : o.status === tab;

      const haystack = [
        o.orderNumber,
        o.customer.firstName,
        o.customer.lastName,
        o.customer.email,
        o.customer.phone || "",
      ]
        .join(" ")
        .toLowerCase();

      return matchesTab && haystack.includes(needle);
    });
  }, [orders, tab, query]);

  const openCount = orders.filter((o) => OPEN.includes(o.status)).length;
  const revenue = orders
    .filter((o) => !UNPAID.includes(o.status) && !["cancelled", "refunded"].includes(o.status))
    .reduce((sum, o) => sum + o.total, 0);
  const paidCount = orders.filter((o) => !UNPAID.includes(o.status)).length;

  async function changeStatus(id: number, status: string) {
    setBusyId(id);

    try {
      await setOrderStatus(id, status);
      setNotice(`Order updated to ${STATUS_LABEL[status] || status}. Use "Email guest" to let them know.`);
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status } : o)));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function notify(order: AdminOrder) {
    setBusyId(order.id);

    try {
      await notifyOrder(order.id);
      setNotice(`${order.customer.email} emailed about ${order.orderNumber}.`);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Studio console</div>
          <h1>Shop orders</h1>
        </div>

        <span className="studio-muted">
          Orders appear here once Stripe confirms payment. Open one to see the
          items and the pick-up studio or delivery address.
        </span>
      </header>

      {error && (
        <p className="studio-error" role="alert">
          {error}
        </p>
      )}

      <div className="studio-kpis">
        {[
          { label: "Paid orders", value: String(paidCount), sub: "All time" },
          {
            label: "Needs action",
            value: String(openCount),
            sub: "New, processing or ready",
            warn: openCount > 0,
          },
          {
            label: "Order value",
            value: money(revenue),
            sub: "AUD, excludes cancelled and refunded",
          },
        ].map((k) => (
          <div className="studio-kpi" key={k.label}>
            <div className="studio-eyebrow">{k.label}</div>
            <div className={`studio-kpi-value ${k.warn ? "warn" : ""}`}>
              <span>{k.value}</span>
            </div>
            <div className="studio-muted">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="studio-card studio-toolbar">
        <div className="studio-pills">
          {["open", "all", ...STATUSES, "unpaid"].map((key) => (
            <button
              key={key}
              className={tab === key ? "active" : ""}
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
            >
              {key === "open"
                ? "Needs action"
                : key === "all"
                  ? "All paid"
                  : key === "unpaid"
                    ? "Unpaid checkouts"
                    : STATUS_LABEL[key] || key}
            </button>
          ))}
        </div>

        <input
          className="studio-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search order, name or email"
        />
      </div>

      <div className="studio-stack">
        {loading ? (
          <p className="studio-muted">Loading orders…</p>
        ) : rows.length === 0 ? (
          <div className="studio-card studio-empty">
            <h3>Nothing here</h3>
            <p>No orders match that filter.</p>
          </div>
        ) : (
          rows.map((o) => {
            const expanded = openId === o.id;

            return (
              <div className="studio-card studio-request" key={o.id}>
                <span className="studio-avatar">
                  {(o.customer.firstName || "?").slice(0, 1)}
                </span>

                <div className="studio-request-body">
                  <div className="studio-request-top">
                    <strong>
                      {o.customer.firstName || o.customer.lastName
                        ? `${o.customer.firstName} ${o.customer.lastName}`
                        : "Checkout not completed"}
                    </strong>
                    <span className="studio-ref">{o.orderNumber}</span>
                    <span className="studio-eyebrow">
                      {dLabel(String(o.createdAt).slice(0, 10))}
                    </span>
                  </div>

                  <div className="studio-muted">
                    {o.items.length} item{o.items.length === 1 ? "" : "s"} ·{" "}
                    {money(o.total)} ·{" "}
                    {o.fulfilment === "pickup"
                      ? `Pick-up at ${o.pickupStudioName || o.pickupStudio}`
                      : "Delivery"}
                    {o.customer.email ? ` · ${o.customer.email}` : ""} ·{" "}
                    <span className={`studio-badge ${o.status}`}>
                      {STATUS_LABEL[o.status] || o.status}
                    </span>
                  </div>

                  {expanded && (
                    <div className="studio-drawer-move">
                      <div className="studio-moves">
                        {o.items.map((item, index) => (
                          <div key={`${item.name}-${index}`}>
                            <div>
                              <span>{item.name}</span>
                              <div className="studio-eyebrow">
                                {item.qty} × {money(item.price)}
                              </div>
                            </div>
                            <span className="mono">
                              {money(item.qty * item.price)}
                            </span>
                          </div>
                        ))}
                      </div>

                      {o.deliveryFee > 0 && (
                        <p className="studio-muted">Delivery {money(o.deliveryFee)}</p>
                      )}

                      <p className="studio-muted" style={{ marginTop: 12 }}>
                        {o.fulfilment === "pickup"
                          ? `Collect from ${o.pickupStudioName || o.pickupStudio}`
                          : `${o.customer.address}, ${o.customer.city} ${o.customer.postcode}`}
                        {o.customer.phone ? ` · ${o.customer.phone}` : ""}
                        {o.paidAt
                          ? ` · paid ${new Date(o.paidAt).toLocaleString("en-AU", { timeZone: "Australia/Sydney" })}`
                          : ""}
                      </p>

                      {o.customer.notes && (
                        <p className="studio-note">{o.customer.notes}</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="studio-request-actions">
                  {!UNPAID.includes(o.status) && (
                    <select
                      value={o.status}
                      disabled={busyId === o.id}
                      aria-label={`Status of ${o.orderNumber}`}
                      onChange={(e) => changeStatus(o.id, e.target.value)}
                    >
                      {(STATUSES.includes(o.status) ? STATUSES : [o.status, ...STATUSES]).map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABEL[s] || s}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    className="studio-btn solid"
                    disabled={busyId === o.id || UNPAID.includes(o.status) || !o.customer.email}
                    onClick={() => notify(o)}
                  >
                    {busyId === o.id ? "Sending…" : "Email guest"}
                  </button>

                  <button
                    className="studio-btn ghost"
                    onClick={() => setOpenId(expanded ? null : o.id)}
                  >
                    {expanded ? "Hide" : "Details"}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {notice && <p className="studio-muted">{notice}</p>}
    </div>
  );
}

export default AdminOrders;
