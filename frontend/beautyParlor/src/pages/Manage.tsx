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
  STATUS_LABEL,
  dLabel,
  itemsLabel,
  money,
  nextDays,
  t12,
} from "../lib/booking";
import { BIZ } from "../data/salonData";
import QrPass from "../components/QrPass";

function Manage() {
  const [params] = useSearchParams();
  const initialRef = (params.get("ref") || "").toUpperCase();
  const depositResult = params.get("deposit");

  const [code, setCode] = useState(initialRef);
  const [found, setFound] = useState<BookingDetail | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(
    depositResult === "success"
      ? "Thank you — your deposit payment was received. It may take a moment to show below."
      : depositResult === "cancelled"
        ? "The deposit payment was not completed. Your booking is still held; you can pay below or in studio."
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

  const lookup = useCallback(async (ref: string) => {
    if (!ref.trim()) return;

    setBusy(true);

    try {
      const detail = await findBooking(ref);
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
    const timer = window.setTimeout(() => lookup(initialRef), 0);
    return () => window.clearTimeout(timer);
  }, [initialRef, lookup]);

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
        `Moved to ${dLabel(moved.date)} at ${t12(moved.time)}. The studio will reconfirm, and a new confirmation is on its way.`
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
      const { policy: nextPolicy, depositForfeited, ...cancelled } = await cancelBooking(
        booking.ref
      );
      setFound({ ...found, booking: cancelled, policy: nextPolicy });
      setError("");
      setNotice(
        depositForfeited
          ? `Appointment cancelled. As this was within ${nextPolicy.cutoffHours} hours, the ${money(cancelled.deposit)} deposit is kept.`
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
                {booking.paid ? ` · ${money(booking.deposit)} deposit paid` : ""}
              </p>
            </div>

            <div className="bbh-mg-ref">
              <div className="lbl">Reference</div>
              <div className="code">{booking.ref}</div>
            </div>
          </div>

          {live && (
            <>
              <div className="bbh-mg-move">
                {policy.canPayDeposit && (
                  <div className="bbh-mg-cancel" style={{ marginBottom: 18 }}>
                    <p>
                      Secure your booking with a {money(booking.deposit)} deposit,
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
                        ? `You are within ${policy.cutoffHours} hours of your appointment, so cancelling now forfeits the ${money(booking.deposit)} deposit.`
                        : booking.paid
                          ? `Cancelling more than ${policy.cutoffHours} hours ahead: the ${money(booking.deposit)} deposit is refunded by the studio.`
                          : "No deposit has been paid, so there is no charge to cancel."}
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

          {notice && (
            <p className="bbh-mg-notice" role="status">
              {notice}
            </p>
          )}
        </div>
      )}
    </main>
  );
}

export default Manage;
