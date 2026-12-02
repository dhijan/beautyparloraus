import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  cancelBooking,
  findBooking,
  getMoveSlots,
  moveBooking,
  startDepositPayment,
} from "../api/bookingApi";
import type { BookingDetail, Slot } from "../api/bookingApi";
import {
  PAYMENT_LABEL,
  STATUS_LABEL,
  dLabel,
  itemsLabel,
  money,
  money2,
  nextDays,
  t12,
} from "../lib/booking";
import { useSection } from "../lib/siteContent";
import QrPass from "../components/QrPass";

function Manage() {
  const [params] = useSearchParams();
  const initialRef = (params.get("ref") || "").toUpperCase();
  const depositResult = params.get("deposit") || params.get("payment");
  const global = useSection("global");
  const BIZ = { phone: global.phone, tel: `tel:${global.phone.replace(/[^\d+]/g, "")}` };

  const [code, setCode] = useState(initialRef);
  const [found, setFound] = useState<BookingDetail | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(
    depositResult === "success"
      ? "Thank you — we are confirming your payment with Stripe. This usually takes a few seconds."
      : depositResult === "cancelled"
        ? "The payment was not completed, so nothing was charged. If your time is still held you can finish paying below."
        : ""
  );
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [slotState, setSlotState] = useState<{ key: string; slots: Slot[] }>({
    key: "",
    slots: [],
  });

  const booking = found?.booking || null;
  const policy = found?.policy;
  const dateOptions = nextDays(14);

  const lookup = useCallback(async (ref: string, check = false) => {
    if (!ref.trim()) return;

    setBusy(true);

    try {
      const detail = await findBooking(ref, check);
      setFound(detail);
      setDate(detail.booking.date);
      setTime(detail.booking.time);
      setError("");
    } catch (e) {
      setFound(null);
      setError(
        `${(e as Error).message}. Check the code on your confirmation, or call the studio.`
      );
    } finally {
      setBusy(false);
    }
  }, []);

  // Deep link from the confirmation screen, the email and the QR pass.
  useEffect(() => {
    if (!initialRef) return;
    // Defer so the lookup's state updates happen outside the effect body.
    const timer = window.setTimeout(() => lookup(initialRef, depositResult === "success"), 0);
    return () => window.clearTimeout(timer);
  }, [initialRef, lookup, depositResult]);

  // Back from Stripe: the webhook can trail the redirect by a few seconds.
  const waitingForPayment =
    depositResult === "success" && found?.booking.paymentStatus === "unpaid" && found.booking.status !== "expired";
  const [polls, setPolls] = useState(0);
  useEffect(() => {
    if (!waitingForPayment || polls >= 8) return;
    const timer = window.setTimeout(() => {
      setPolls((n) => n + 1);
      lookup(initialRef, true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [waitingForPayment, polls, initialRef, lookup]);

  // Back from a successful payment: say so once Stripe has confirmed it.
  const paymentNotice =
    depositResult === "success" && found && found.booking.paymentStatus !== "unpaid" && found.booking.status !== "cancelled"
      ? found.booking.paymentStatus === "paid"
        ? "Payment received — your appointment is confirmed and fully paid. A confirmation email is on its way."
        : `Deposit received — your appointment is confirmed. ${money2(found.booking.balanceDue)} is paid at the studio.`
      : "";

  // Which times are still free on the chosen day, for this therapist.
  const slotKey = booking && policy?.canReschedule && date ? `${booking.ref}|${date}` : "";

  useEffect(() => {
    if (!slotKey || !booking) return;

    let live = true;

    getMoveSlots(booking.ref, date)
      .then((data) => {
        if (live) {
          setSlotState({
            key: slotKey,
            slots: data.slots.filter(
              (s) => s.ok || (date === booking.date && s.time === booking.time)
            ),
          });
        }
      })
      .catch(() => {
        if (live) setSlotState({ key: slotKey, slots: [] });
      });

    return () => {
      live = false;
    };
    // booking and date are captured through slotKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotKey]);

  const slots = slotState.key === slotKey ? slotState.slots : [];

  // Changing the day can strip the chosen time out of the list — fall back to
  // the first slot still open rather than submitting an empty select.
  const resolvedTime = slots.some((s) => s.time === time)
    ? time
    : slots[0]?.time || "";

  const unchanged = booking && date === booking.date && resolvedTime === booking.time;

  async function reschedule() {
    if (!booking || !resolvedTime || !found) return;

    setBusy(true);

    try {
      const { policy: nextPolicy, ...moved } = await moveBooking(booking.ref, date, resolvedTime);
      setFound({ ...found, booking: moved, policy: nextPolicy });
      setError("");
      setNotice(
        moved.status === "confirmed"
          ? `Moved to ${dLabel(moved.date)} at ${t12(moved.time)}. A new confirmation is on its way.`
          : `Moved to ${dLabel(moved.date)} at ${t12(moved.time)}. The studio will reconfirm, and a new confirmation is on its way.`
      );
    } catch (e) {
      setNotice("");
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!booking || !found) return;

    setBusy(true);
    setConfirmCancel(false);

    try {
      const { policy: nextPolicy, depositForfeited, refunded, refundPending, ...cancelled } = await cancelBooking(
        booking.ref
      );
      setFound({ ...found, booking: cancelled, policy: nextPolicy });
      setError("");
      setNotice(
        refunded > 0
          ? `Appointment cancelled. ${money2(refunded)} is being refunded to your card; it usually appears within 5 to 10 business days.`
          : refundPending
            ? "Appointment cancelled. Your refund could not be sent automatically; the studio will process it and contact you."
            : depositForfeited
              ? `Appointment cancelled. As this was within ${nextPolicy.refundWindowHours} hours of your appointment, the amount paid online is kept, as set out in our cancellation policy.`
              : "Appointment cancelled. We hope to see you soon."
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function payDeposit() {
    if (!booking) return;

    setBusy(true);

    try {
      const { url } = await startDepositPayment(booking.ref);
      window.location.assign(url);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const badgeClass =
    booking?.status === "confirmed" || booking?.status === "completed"
      ? "ok"
      : booking?.status === "cancelled" || booking?.status === "declined"
        ? "off"
        : "";

  const live = booking?.status === "pending" || booking?.status === "confirmed";
  const holding = booking?.status === "awaiting_payment";
  const paidOnline = booking ? booking.amountPaid - booking.amountRefunded : 0;

  return (
    <main className="bbh-page bbh-mg">
      <Link to="/" className="bbh-back">
        ← Back home
      </Link>

      <h1 className="bbh-display bbh-h1 bbh-fade-up" style={{ marginTop: 18 }}>
        Manage your <em>booking</em>
      </h1>

      <p className="bbh-lede" style={{ maxWidth: 520, marginTop: 16 }}>
        Enter the reference code from your confirmation to move or cancel your
        appointment.
      </p>

      <form
        className="bbh-mg-lookup"
        onSubmit={(e) => {
          e.preventDefault();
          setNotice("");
          lookup(code);
        }}
      >
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="BBH-XXXXXXXX"
          aria-label="Booking reference"
          autoComplete="off"
          maxLength={12}
        />
        <button type="submit" disabled={busy || !code.trim()}>
          {busy && !found ? "Looking…" : "Find booking"}
        </button>
      </form>

      {error && (
        <p className="bbh-mg-error" role="alert">
          {error}
        </p>
      )}

      {notice && !booking && (
        <p className="bbh-mg-notice" role="status">
          {notice}
        </p>
      )}

      {booking && policy && (
        <div className="bbh-mg-card">
          <div className="bbh-mg-head">
            <div>
              <span className={`bbh-mg-badge ${badgeClass}`}>
                {STATUS_LABEL[booking.status]}
              </span>

              <h2>
                {itemsLabel(booking, found?.treatment?.title)} · {dLabel(booking.date)} at{" "}
                {t12(booking.time)}
              </h2>

              <p>
                {found?.therapist?.name} at {found?.studio?.short} · {booking.name} ·{" "}
                {booking.dur} min · {money(booking.price)}
              </p>
              <p className="bbh-meta" style={{ marginTop: 6 }}>
                {PAYMENT_LABEL[booking.paymentStatus]}
                {booking.amountPaid > 0 ? ` · paid ${money2(booking.amountPaid)}` : ""}
                {booking.amountRefunded > 0 ? ` · refunded ${money2(booking.amountRefunded)}` : ""}
                {live && booking.balanceDue > 0 ? ` · ${money2(booking.balanceDue)} to pay at the studio` : ""}
              </p>
            </div>

            <div className="bbh-mg-ref">
              <div className="lbl">Reference</div>
              <div className="code">{booking.ref}</div>
            </div>
          </div>

          {holding && (
            <div className="bbh-mg-move">
              <div className="bbh-mg-cancel">
                <p>
                  {policy.canResumePayment
                    ? `We are holding this time for you until ${new Date(booking.holdExpiresAt || "").toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })}. Complete your ${money2(booking.onlineAmount)} payment to confirm it.`
                    : waitingForPayment
                      ? "Confirming your payment…"
                      : "This reservation was not paid in time. Please book again."}
                </p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {policy.canResumePayment && (
                    <button onClick={payDeposit} disabled={busy}>
                      Complete payment
                    </button>
                  )}
                  {policy.canCancel && (
                    <button onClick={cancel} disabled={busy}>
                      Release this time
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {booking.status === "expired" && (
            <p className="bbh-bk-hint" style={{ marginTop: 14 }}>
              This reservation was released because the payment was not completed in time.{" "}
              <Link to="/book">Book again</Link>.
            </p>
          )}

          {live && (
            <>
              <div className="bbh-mg-move">
                {policy.canPayDeposit && (
                  <div className="bbh-mg-cancel" style={{ marginBottom: 18 }}>
                    <p>
                      Secure your booking with a {money2(booking.deposit)} deposit,
                      paid on Stripe's checkout page. It comes off your bill.
                    </p>
                    <button onClick={payDeposit} disabled={busy}>
                      Pay deposit
                    </button>
                  </div>
                )}

                <span className="bbh-meta">Move it</span>

                {policy.canReschedule ? (
                  <div className="row">
                    <label className="bbh-bk-field">
                      <span style={{ fontSize: 12.5, color: "rgba(23,20,15,.5)" }}>
                        New date
                      </span>
                      <select
                        value={date}
                        onChange={(e) => {
                          setDate(e.target.value);
                          setNotice("");
                        }}
                      >
                        {(dateOptions.includes(booking.date)
                          ? dateOptions
                          : [booking.date, ...dateOptions]
                        ).map((d) => (
                          <option key={d} value={d}>
                            {dLabel(d)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="bbh-bk-field">
                      <span style={{ fontSize: 12.5, color: "rgba(23,20,15,.5)" }}>
                        New time
                      </span>
                      <select
                        value={resolvedTime}
                        disabled={!slots.length}
                        onChange={(e) => {
                          setTime(e.target.value);
                          setNotice("");
                        }}
                      >
                        {slots.length === 0 && <option value="">No times free</option>}
                        {slots.map((s) => (
                          <option key={s.time} value={s.time}>
                            {t12(s.time)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <button onClick={reschedule} disabled={busy || !resolvedTime || Boolean(unchanged)}>
                      Reschedule
                    </button>
                  </div>
                ) : (
                  <p className="bbh-bk-hint" style={{ marginTop: 8 }}>
                    Your appointment is within {policy.cutoffHours} hours, so it can
                    no longer be moved online. Please call the studio on{" "}
                    <a href={BIZ.tel}>{BIZ.phone}</a>.
                  </p>
                )}

                {policy.canCancel && (
                  <div className="bbh-mg-cancel">
                    <p>
                      {policy.depositAtRisk
                        ? `You are within ${policy.refundWindowHours} hours of your appointment, so under our cancellation policy ${
                            policy.lateCancelRefund === "keep_deposit" ? "the deposit is kept" : "the amount paid online is not refunded"
                          }.`
                        : paidOnline > 0
                          ? `Cancelling now refunds the ${money2(paidOnline)} you paid online to your card automatically.`
                          : "Nothing has been paid online, so there is no charge to cancel."}
                    </p>

                    {confirmCancel ? (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button onClick={cancel} disabled={busy}>
                          Yes, cancel it
                        </button>
                        <button onClick={() => setConfirmCancel(false)} disabled={busy}>
                          Keep my booking
                        </button>
                      </div>
                    ) : (
                      <button onClick={() => setConfirmCancel(true)} disabled={busy}>
                        Cancel appointment
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="bbh-mg-pass">
                <QrPass reference={booking.ref} caption="Scan at reception" />
              </div>
            </>
          )}

          {(paymentNotice || notice) && (
            <p className="bbh-mg-notice" role="status">
              {notice && !notice.startsWith("Thank you — we are confirming") ? notice : paymentNotice || notice}
            </p>
          )}
        </div>
      )}
    </main>
  );
}

export default Manage;
