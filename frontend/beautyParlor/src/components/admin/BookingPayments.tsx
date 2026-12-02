import { useEffect, useState } from "react";
import { getBookingDetail, updateBooking } from "../../api/studioApi";
import { recordBookingPayment, refundBooking } from "../../api/adminApi";
import type { Booking } from "../../api/bookingApi";
import { getAdminSession } from "../../api/adminAuthApi";
import { PAYMENT_LABEL, STATUS_LABEL, dLabel, itemsLabel, t12 } from "../../lib/booking";
import { aud, fmtDateTime, useAction } from "../../lib/adminUi";

interface Payment {
  id: number;
  kind: "online" | "in_store" | "refund";
  amount: number;
  method: string;
  recordedBy: string;
  createdAt: string;
}

const NEXT: Record<string, [string, string][]> = {
  pending: [
    ["confirmed", "Confirm"],
    ["declined", "Decline"],
    ["cancelled", "Cancel"],
  ],
  confirmed: [
    ["completed", "Mark completed"],
    ["cancelled", "Cancel"],
  ],
  awaiting_payment: [["cancelled", "Release the hold"]],
  completed: [["confirmed", "Reopen"]],
  cancelled: [["confirmed", "Reopen"]],
  declined: [["confirmed", "Reopen"]],
  expired: [["confirmed", "Reopen"]],
};

/**
 * A booking's payments: what was paid online and in the studio, what is still
 * owed, recording the remaining balance, refunds, and status changes.
 */
function BookingPayments({ refCode, onChanged, onClose }: { refCode: string; onChanged?: () => void; onClose?: () => void }) {
  const [booking, setBooking] = useState<Booking | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [extra, setExtra] = useState({ therapist: "", studio: "" });
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("card");
  const [refund, setRefund] = useState("");
  const { busy, run, Messages, setError } = useAction();
  const session = getAdminSession();

  const load = () =>
    getBookingDetail(refCode)
      .then((d) => {
        const detail = d as typeof d & { payments: Payment[] };
        setBooking(detail.booking);
        setPayments(detail.payments || []);
        setExtra({ therapist: detail.therapist?.name || "", studio: detail.studio?.short || "" });
        setAmount(detail.booking.balanceDue ? String(detail.booking.balanceDue) : "");
      })
      .catch((e: Error) => setError(e.message));

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refCode]);

  if (!booking) return <Messages />;

  const refundable = Math.max(0, Math.min(booking.onlineAmount || booking.amountPaid, booking.amountPaid) - booking.amountRefunded);
  const canRefund = session?.role !== "staff" && refundable > 0 && payments.some((p) => p.kind === "online");
  const active = ["pending", "confirmed", "completed"].includes(booking.status);

  return (
    <div className="console-booking">
      <div className="studio-card-head">
        <div>
          <span className="studio-ref">{booking.ref}</span>
          <h3 style={{ margin: "6px 0 0" }}>{booking.name}</h3>
          <div className="studio-muted">
            {itemsLabel(booking)} · {dLabel(booking.date)} {t12(booking.time)} · {extra.therapist} · {extra.studio}
          </div>
          <div className="studio-muted">
            {booking.phone} {booking.email && `· ${booking.email}`}
          </div>
        </div>
        {onClose && (
          <button className="studio-icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
        <span className={`studio-badge ${booking.status}`}>{STATUS_LABEL[booking.status]}</span>
        <span className={`console-pay ${booking.paymentStatus}`}>{PAYMENT_LABEL[booking.paymentStatus]}</span>
      </div>

      <Messages />

      <table className="console-table full" style={{ marginTop: 12 }}>
        <tbody>
          <tr>
            <td>Service price</td>
            <td className="num">{aud(booking.price)}</td>
          </tr>
          <tr>
            <td>Paid</td>
            <td className="num">{aud(booking.amountPaid)}</td>
          </tr>
          {booking.amountRefunded > 0 && (
            <tr>
              <td>Refunded</td>
              <td className="num">−{aud(booking.amountRefunded)}</td>
            </tr>
          )}
          <tr>
            <td>
              <strong>Still to pay at the studio</strong>
            </td>
            <td className="num">
              <strong>{aud(booking.balanceDue)}</strong>
            </td>
          </tr>
        </tbody>
      </table>

      {payments.length > 0 && (
        <ul className="console-plain-list">
          {payments.map((p) => (
            <li key={p.id}>
              <span>
                {p.kind === "online" ? "Paid online (Stripe)" : p.kind === "refund" ? "Refund" : `Paid in studio (${p.method})`}
                <span className="studio-muted"> · {fmtDateTime(p.createdAt)} · {p.recordedBy}</span>
              </span>
              <span className="mono">{aud(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}

      {active && booking.balanceDue > 0 && (
        <div className="console-subgroup">
          <span className="studio-eyebrow">Record payment taken at the studio</span>
          <div className="studio-field-grid">
            <label className="studio-field">
              <span>Amount</span>
              <input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label className="studio-field">
              <span>Paid by</span>
              <select value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="card">Card</option>
                <option value="eftpos">EFTPOS</option>
                <option value="cash">Cash</option>
                <option value="other">Other</option>
              </select>
            </label>
          </div>
          <button
            className="studio-btn"
            style={{ marginTop: 10 }}
            disabled={busy || !amount}
            onClick={() =>
              run(async () => {
                await recordBookingPayment(booking.ref, Number(amount), method);
                await load();
                onChanged?.();
              }, "Payment recorded.")
            }
          >
            Record {amount ? aud(Number(amount)) : "payment"}
          </button>
        </div>
      )}

      {canRefund && (
        <div className="console-subgroup">
          <span className="studio-eyebrow">Refund the online payment</span>
          <p className="studio-muted">Up to {aud(refundable)} goes back to the customer's card through Stripe.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input className="console-input-sm" type="number" min="0" step="0.01" value={refund} onChange={(e) => setRefund(e.target.value)} placeholder={String(refundable)} aria-label="Refund amount" />
            <button
              className="studio-btn danger"
              disabled={busy}
              onClick={() =>
                window.confirm(`Refund ${aud(refund ? Number(refund) : refundable)} to the customer's card?`) &&
                run(async () => {
                  await refundBooking(booking.ref, refund ? Number(refund) : undefined);
                  setRefund("");
                  await load();
                  onChanged?.();
                }, "Refund sent. The customer is emailed.")
              }
            >
              Refund
            </button>
          </div>
        </div>
      )}

      {(NEXT[booking.status] || []).length > 0 && (
        <div className="console-subgroup">
          <span className="studio-eyebrow">Appointment</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {NEXT[booking.status].map(([status, label]) => (
              <button
                key={status}
                className={`studio-btn ${status === "cancelled" || status === "declined" ? "danger" : "ghost"}`}
                disabled={busy}
                onClick={() =>
                  (status !== "cancelled" || window.confirm("Cancel this appointment? Refund any online payment separately above.")) &&
                  run(async () => {
                    await updateBooking(booking.ref, { status });
                    await load();
                    onChanged?.();
                  }, "Appointment updated.")
                }
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default BookingPayments;
