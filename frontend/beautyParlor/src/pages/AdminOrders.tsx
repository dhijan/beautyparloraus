import { useCallback, useEffect, useMemo, useState } from "react";

import { getOrders, notifyOrder, refundOrder, restockOrder, saveOrderNotes, setOrderStatus } from "../api/adminShopApi";
import { getAdminSession } from "../api/adminAuthApi";
import type { AdminOrder } from "../types/adminOrder";
import { aud, fmtDateTime, useAction } from "../lib/adminUi";

const ORDER_STATUS_LABEL: Record<string, string> = {
  awaiting_payment: "Awaiting payment",
  payment_received: "Payment received",
  payment_review: "Check payment",
  processing: "Processing",
  packed: "Packed",
  shipped: "Shipped",
  delivered: "Delivered",
  ready_for_pickup: "Ready for pick-up",
  collected: "Collected",
  cancelled: "Cancelled",
  refunded: "Refunded",
  expired: "Checkout abandoned",
  payment_failed: "Payment failed",
  partially_refunded: "Partly refunded",
};

const DELIVERY_FLOW = ["payment_received", "processing", "packed", "shipped", "delivered"];
const PICKUP_FLOW = ["payment_received", "processing", "packed", "ready_for_pickup", "collected"];
const OPEN = ["payment_received", "processing", "packed", "ready_for_pickup", "shipped", "payment_review"];
const UNPAID = ["awaiting_payment", "expired", "payment_failed"];

const PAYMENT_LABEL: Record<string, string> = {
  unpaid: "Not paid",
  paid: "Paid",
  failed: "Payment failed",
  partially_refunded: "Partly refunded",
  refunded: "Refunded",
};

const TONE: Record<string, string> = {
  payment_received: "pending",
  processing: "pending",
  packed: "pending",
  shipped: "confirmed",
  delivered: "confirmed",
  ready_for_pickup: "confirmed",
  collected: "confirmed",
  cancelled: "cancelled",
  refunded: "cancelled",
  payment_review: "cancelled",
};

const TABS = [
  ["open", "To do"],
  ["all", "All paid"],
  ["shipped", "Shipped"],
  ["delivered", "Delivered"],
  ["collected", "Collected"],
  ["cancelled", "Cancelled"],
  ["unpaid", "Unpaid checkouts"],
] as const;

function OrderPanel({ order, onChange }: { order: AdminOrder; onChange: (o: AdminOrder) => void }) {
  const isOwner = getAdminSession()?.role === "owner";
  const flow = order.fulfilment === "pickup" ? PICKUP_FLOW : DELIVERY_FLOW;
  const [status, setStatus] = useState(order.status);
  const [tracking, setTracking] = useState({ courier: order.courier, trackingNumber: order.trackingNumber, trackingUrl: order.trackingUrl });
  const [note, setNote] = useState("");
  const [notify, setNotify] = useState(true);
  const [restock, setRestock] = useState(true);
  const [notes, setNotes] = useState(order.adminNotes);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundRestock, setRefundRestock] = useState(false);
  const { busy, run, Messages } = useAction();

  const paid = ["paid", "partially_refunded"].includes(order.paymentStatus);
  const locked = UNPAID.includes(order.status) || order.status === "refunded";
  const remaining = Math.round((order.total - order.amountRefunded) * 100) / 100;
  const a = order.deliveryAddress;

  return (
    <div className="console-booking">
      <div className="studio-card-head">
        <div>
          <span className="studio-ref">{order.orderNumber}</span>
          <h3 style={{ margin: "6px 0 0" }}>
            {order.customer.firstName} {order.customer.lastName}
          </h3>
          <div className="studio-muted">
            {order.customer.email} · {order.customer.phone}
          </div>
          <div className="studio-muted">Placed {fmtDateTime(order.createdAt)}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
          <span className={`studio-badge ${TONE[order.status] || ""}`}>{ORDER_STATUS_LABEL[order.status] || order.status}</span>
          <span className={`console-pay ${order.paymentStatus === "paid" ? "paid" : order.paymentStatus}`}>{PAYMENT_LABEL[order.paymentStatus] || order.paymentStatus}</span>
        </div>
      </div>

      <Messages />

      <div className="console-subgroup">
        <span className="studio-eyebrow">
          {order.fulfilment === "pickup" ? "Studio pick-up" : order.shippingMethod === "express" ? "Express delivery" : "Standard delivery"}
        </span>
        {a ? (
          <p style={{ margin: "6px 0 0", lineHeight: 1.55 }}>
            {a.unit ? `${a.unit}/` : ""}
            {a.street}
            <br />
            {a.suburb} {a.state} {a.postcode}
            <br />
            {a.country}
            {a.instructions && (
              <>
                <br />
                <em>“{a.instructions}”</em>
              </>
            )}
          </p>
        ) : (
          <p style={{ margin: "6px 0 0" }}>Collect from {order.pickupStudioName}</p>
        )}
        {order.shippingEta && <p className="studio-muted">Promised: {order.shippingEta}</p>}
      </div>

      <table className="console-table full">
        <tbody>
          {order.items.map((i, idx) => (
            <tr key={idx}>
              <td>
                {i.qty} × {i.name}
              </td>
              <td className="num">{aud(i.qty * i.price)}</td>
            </tr>
          ))}
          {order.discountAmount > 0 && (
            <tr>
              <td>Discount {order.discountCode}</td>
              <td className="num">−{aud(order.discountAmount)}</td>
            </tr>
          )}
          <tr>
            <td>{order.fulfilment === "pickup" ? "Pick-up" : "Delivery"}</td>
            <td className="num">{order.deliveryFee ? aud(order.deliveryFee) : "Free"}</td>
          </tr>
          <tr>
            <td>
              <strong>Total</strong>
            </td>
            <td className="num">
              <strong>{aud(order.total)}</strong>
            </td>
          </tr>
          {order.amountRefunded > 0 && (
            <tr>
              <td>Refunded</td>
              <td className="num">−{aud(order.amountRefunded)}</td>
            </tr>
          )}
        </tbody>
      </table>

      {order.stockShortfall && (
        <p className="studio-error">
          Short on the shelf when paid: {order.stockShortfall.map((s) => `${s.missing} × ${s.item}`).join(", ")}. Check stock before packing.
        </p>
      )}
      {order.invoiceUrl && (
        <p>
          <a href={order.invoiceUrl} target="_blank" rel="noopener noreferrer">
            Open {order.gstRegistered ? "tax invoice" : "receipt"}
          </a>
        </p>
      )}

      {!locked && (
        <div className="console-subgroup">
          <span className="studio-eyebrow">Update status</span>
          <div className="console-steps">
            {flow.map((s) => (
              <button key={s} type="button" className={status === s ? "on" : ""} onClick={() => setStatus(s)}>
                {ORDER_STATUS_LABEL[s]}
              </button>
            ))}
            <button type="button" className={status === "cancelled" ? "on danger" : "danger"} onClick={() => setStatus("cancelled")}>
              Cancelled
            </button>
          </div>
          {(status === "shipped" || order.trackingNumber) && order.fulfilment === "delivery" && (
            <div className="studio-field-grid">
              <label className="studio-field">
                <span>Courier</span>
                <input list="couriers" value={tracking.courier} onChange={(e) => setTracking({ ...tracking, courier: e.target.value })} />
                <datalist id="couriers">
                  <option value="Australia Post" />
                  <option value="StarTrack" />
                  <option value="Sendle" />
                  <option value="Aramex" />
                  <option value="CouriersPlease" />
                  <option value="DHL" />
                </datalist>
              </label>
              <label className="studio-field">
                <span>Tracking number</span>
                <input value={tracking.trackingNumber} onChange={(e) => setTracking({ ...tracking, trackingNumber: e.target.value })} />
              </label>
              <label className="studio-field">
                <span>Tracking link (optional)</span>
                <input value={tracking.trackingUrl} onChange={(e) => setTracking({ ...tracking, trackingUrl: e.target.value })} placeholder="https://…" />
              </label>
            </div>
          )}
          <label className="studio-field" style={{ marginTop: 8 }}>
            <span>Note for the history (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <label className="console-toggle">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            <span>Email the customer about this change</span>
          </label>
          {status === "cancelled" && order.stockDeductedAt && !order.stockRestoredAt && (
            <label className="console-toggle">
              <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
              <span>Put the items back in stock</span>
            </label>
          )}
          {status === "cancelled" && paid && <p className="studio-muted">Cancelling does not refund. Use Refund below if the customer paid.</p>}
          <button
            className="studio-btn"
            style={{ marginTop: 10 }}
            disabled={busy || (status === order.status && tracking.trackingNumber === order.trackingNumber && tracking.courier === order.courier && tracking.trackingUrl === order.trackingUrl)}
            onClick={() =>
              (status !== "cancelled" || window.confirm("Cancel this order?")) &&
              run(async () => {
                const r = await setOrderStatus(order.id, { status, ...tracking, note, notify, restock: status === "cancelled" && restock });
                onChange(r.order);
                setNote("");
                return r;
              }, notify ? "Order updated. The customer has been emailed (if email is switched on)." : "Order updated.")
            }
          >
            Save status
          </button>
        </div>
      )}

      {isOwner && paid && order.stripePaymentIntent && (
        <div className="console-subgroup">
          <span className="studio-eyebrow">Refund</span>
          <p className="studio-muted">Up to {aud(remaining)} back to the customer's card. Leave empty for the full amount.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input className="console-input-sm" type="number" min="0" step="0.01" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} placeholder={String(remaining)} aria-label="Refund amount" />
            <label className="console-toggle">
              <input type="checkbox" checked={refundRestock} onChange={(e) => setRefundRestock(e.target.checked)} />
              <span>Items came back: return them to stock</span>
            </label>
            <button
              className="studio-btn danger"
              disabled={busy}
              onClick={() =>
                window.confirm(`Refund ${aud(refundAmount ? Number(refundAmount) : remaining)}?`) &&
                run(async () => {
                  const r = await refundOrder(order.id, refundAmount ? Number(refundAmount) : undefined, refundRestock);
                  onChange(r.order);
                  setRefundAmount("");
                }, "Refund sent through Stripe. The customer is emailed.")
              }
            >
              Refund
            </button>
          </div>
        </div>
      )}

      {["cancelled", "refunded"].includes(order.status) && order.stockDeductedAt && !order.stockRestoredAt && (
        <button
          className="studio-btn ghost"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const r = await restockOrder(order.id);
              onChange(r.order);
            }, "Items returned to stock.")
          }
        >
          Return items to stock
        </button>
      )}
      {order.stockRestoredAt && <p className="studio-muted">Items were returned to stock {fmtDateTime(order.stockRestoredAt)}.</p>}

      <div className="console-subgroup">
        <span className="studio-eyebrow">History</span>
        <ul className="console-plain-list">
          {order.history.map((h, i) => (
            <li key={i}>
              <span>
                <strong>{ORDER_STATUS_LABEL[h.status] || h.status}</strong>
                {h.note && <span className="studio-muted"> · {h.note}</span>}
                {h.customerNotified && <span className="studio-muted"> · customer emailed</span>}
              </span>
              <span className="studio-muted">
                {fmtDateTime(h.at)} · {h.actor}
              </span>
            </li>
          ))}
        </ul>
        {!locked && (
          <button className="studio-btn ghost" disabled={busy} onClick={() => run(() => notifyOrder(order.id), "Status email sent again.")}>
            Re-send status email
          </button>
        )}
      </div>

      <div className="console-subgroup">
        <span className="studio-eyebrow">Internal notes (not shown to the customer)</span>
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} style={{ width: "100%" }} />
        <button
          className="studio-btn ghost"
          disabled={busy || notes === order.adminNotes}
          onClick={() =>
            run(async () => {
              const r = await saveOrderNotes(order.id, notes);
              onChange(r.order);
            }, "Note saved.")
          }
        >
          Save note
        </button>
      </div>
    </div>
  );
}

function AdminOrders() {
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [tab, setTab] = useState("open");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const { Messages, setError } = useAction();

  const load = useCallback(
    () =>
      getOrders({ view: tab === "unpaid" ? "all" : "" })
        .then(setOrders)
        .catch((e: Error) => setError(e.message))
        .finally(() => setLoading(false)),
    [tab, setError]
  );

  useEffect(() => {
    load();
  }, [load]);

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
      const haystack = [o.orderNumber, o.customer.firstName, o.customer.lastName, o.customer.email, o.customer.phone || ""].join(" ").toLowerCase();
      return matchesTab && haystack.includes(needle);
    });
  }, [orders, tab, query]);

  const open = orders.find((o) => o.id === openId) || null;
  const replace = (o: AdminOrder) => setOrders((prev) => prev.map((x) => (x.id === o.id ? { ...x, ...o } : x)));

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Shop</div>
          <h1>Orders</h1>
        </div>
        <span className="studio-muted">{orders.filter((o) => OPEN.includes(o.status)).length} orders to pack, send or hand over.</span>
      </header>

      <Messages />

      <div className="studio-toolbar console-filters">
        <div className="studio-pills">
          {TABS.map(([k, label]) => (
            <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        <label className="studio-search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Order number, name, email or phone" />
        </label>
      </div>

      <div className={`console-two-col ${open ? "with-panel" : "single"}`}>
        <div className="studio-card studio-table-card scroll-x">
          <table className="console-table full">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>How</th>
                <th className="num">Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={5} className="studio-muted">
                    Loading orders…
                  </td>
                </tr>
              )}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="studio-muted">
                    No orders here.
                  </td>
                </tr>
              )}
              {rows.map((o) => (
                <tr key={o.id} className={`clickable ${openId === o.id ? "active" : ""}`} onClick={() => setOpenId(o.id)}>
                  <td>
                    <span className="studio-ref">{o.orderNumber}</span>
                    <div className="studio-muted">{fmtDateTime(o.createdAt)}</div>
                  </td>
                  <td>
                    {o.customer.firstName} {o.customer.lastName}
                    <div className="studio-muted">{o.items.reduce((n, i) => n + i.qty, 0)} items</div>
                  </td>
                  <td className="studio-muted">
                    {o.fulfilment === "pickup" ? `Pick-up · ${o.pickupStudioName}` : `${o.shippingMethod === "express" ? "Express" : "Delivery"} · ${o.deliveryAddress?.state || ""}`}
                  </td>
                  <td className="num">{aud(o.total)}</td>
                  <td>
                    <span className={`studio-badge ${TONE[o.status] || ""}`}>{ORDER_STATUS_LABEL[o.status] || o.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {open && (
          <aside className="studio-card console-sticky">
            <button className="studio-icon-btn" style={{ float: "right" }} onClick={() => setOpenId(null)} aria-label="Close">
              ×
            </button>
            <OrderPanel key={`${open.id}-${open.status}-${open.amountRefunded}`} order={open} onChange={replace} />
          </aside>
        )}
      </div>
    </div>
  );
}

export default AdminOrders;
