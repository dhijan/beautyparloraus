import { useEffect, useMemo, useState } from "react";

import { getOrders, notifyOrder, refundOrder, setOrderStatus } from "../api/adminShopApi";
import { getAdminSession } from "../api/adminAuthApi";
import type { AdminOrder } from "../types/adminOrder";
import { dLabel, money } from "../lib/booking";

// Statuses staff can set on a paid order.
// Fulfilment statuses staff set. Payment states come from Stripe.
const STATUSES = ["confirmed", "processing", "ready", "completed", "cancelled"];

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
  payment_failed: "payment failed",
  pending: "pending",
};

// Which states still need someone to act — drives the "needs action" filter
// and the top counter.
const OPEN = ["pending", "confirmed", "processing", "ready", "payment_review"];

// Checkouts that never completed. Shown separately and never counted as sales.
const UNPAID = ["awaiting_payment", "expired", "payment_failed"];

const PAYMENT_LABEL: Record<string, string> = {
  unpaid: "Not paid",
  paid: "Paid",
  failed: "Payment failed",
  partially_refunded: "Partly refunded",
  refunded: "Refunded",
};

const PAYMENT_TONE: Record<string, string> = {
  unpaid: "pending",
  paid: "confirmed",
  failed: "cancelled",
  partially_refunded: "pending",
  refunded: "cancelled",
};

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
  // Money actually kept: paid orders less anything refunded.
  const revenue = orders
    .filter((o) => ["paid", "partially_refunded"].includes(o.paymentStatus))
    .reduce((sum, o) => sum + o.total - o.amountRefunded, 0);
  const isOwner = getAdminSession()?.role === "owner";
  const [refundFor, setRefundFor] = useState<number | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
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

  async function refund(order: AdminOrder) {
    const remaining = Math.round((order.total - order.amountRefunded) * 100) / 100;
    const amount = refundAmount.trim() === "" ? undefined : Number(refundAmount);
    if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0 || amount > remaining)) {
      setError(`Enter a refund between $0.01 and ${money(remaining)}, or leave it empty for the full amount.`);
      return;
    }

    setBusyId(order.id);
    try {
      const { order: updated } = await refundOrder(order.id, amount);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, ...updated } : o)));
      setRefundFor(null);
      setRefundAmount("");
      setError("");
      setNotice(
        `Refunded ${money(amount ?? remaining)} on ${order.orderNumber} through Stripe. The customer has been emailed. Stock is not returned automatically — adjust it in Inventory if the items came back.`
      );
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
            sub: "AUD paid, less refunds",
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

                      <dl className="studio-rows" style={{ marginTop: 12 }}>
                        <div>
                          <dt>Subtotal</dt>
                          <dd>{money(o.subtotal)}</dd>
                        </div>
                        {o.discountAmount > 0 && (
                          <div>
                            <dt>Discount{o.discountCode ? ` (${o.discountCode})` : ""}</dt>
                            <dd>−{money(o.discountAmount)}</dd>
                          </div>
                        )}
                        <div>
                          <dt>{o.fulfilment === "pickup" ? "Pick-up" : "Delivery"}</dt>
                          <dd>{o.deliveryFee > 0 ? money(o.deliveryFee) : "Free"}</dd>
                        </div>
                        <div>
                          <dt>Total (AUD)</dt>
                          <dd>{money(o.total)}</dd>
                        </div>
                        {o.gstRegistered && (
                          <div>
                            <dt>Includes GST</dt>
                            <dd>{money(o.gstAmount)}</dd>
                          </div>
                        )}
                        {o.amountRefunded > 0 && (
                          <div>
                            <dt>Refunded</dt>
                            <dd>−{money(o.amountRefunded)}</dd>
                          </div>
                        )}
                        {o.stripePaymentIntent && (
                          <div>
                            <dt>Stripe payment</dt>
                            <dd className="mono">{o.stripePaymentIntent}</dd>
                          </div>
                        )}
                      </dl>

                      {o.stockShortfall && o.stockShortfall.length > 0 && (
                        <p className="studio-error" role="alert">
                          Stock was short when this order was paid:{" "}
                          {o.stockShortfall.map((s) => `${s.missing} × ${s.item} at ${s.studio}`).join(", ")}.
                          Restock or contact the customer.
                        </p>
                      )}

                      {o.status === "payment_review" && (
                        <p className="studio-error" role="alert">
                          Stripe charged a different amount from this order's total. Check
                          the payment in Stripe before fulfilling.
                        </p>
                      )}

                      {o.invoiceUrl && (
                        <p className="studio-muted">
                          <a href={o.invoiceUrl} target="_blank" rel="noopener noreferrer">
                            {o.gstRegistered ? "Open tax invoice" : "Open receipt"}
                          </a>
                        </p>
                      )}

                      {isOwner && ["paid", "partially_refunded"].includes(o.paymentStatus) && o.stripePaymentIntent && (
                        <div className="studio-move-row" style={{ marginTop: 12 }}>
                          {refundFor === o.id ? (
                            <>
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={refundAmount}
                                onChange={(e) => setRefundAmount(e.target.value)}
                                placeholder={`Full: ${money(o.total - o.amountRefunded)}`}
                                aria-label={`Refund amount for ${o.orderNumber}`}
                              />
                              <button
                                className="studio-btn danger"
                                disabled={busyId === o.id}
                                onClick={() => refund(o)}
                              >
                                Confirm refund
                              </button>
                              <button className="studio-btn ghost" onClick={() => setRefundFor(null)}>
                                Keep payment
                              </button>
                            </>
                          ) : (
                            <button
                              className="studio-btn ghost"
                              onClick={() => {
                                setRefundFor(o.id);
                                setRefundAmount("");
                              }}
                            >
                              Refund…
                            </button>
                          )}
                        </div>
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
                  <span className={`studio-badge ${PAYMENT_TONE[o.paymentStatus] || "pending"}`}>
                    {PAYMENT_LABEL[o.paymentStatus] || o.paymentStatus}
                  </span>

                  {!UNPAID.includes(o.status) && o.status !== "refunded" && (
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
