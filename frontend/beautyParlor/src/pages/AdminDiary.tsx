import { Link } from "react-router-dom";
import { useCallback, useEffect, useState } from "react";

import {
  createWalkIn,
  getBookingDetail,
  getDayView,
  getStudioContext,
  updateBooking,
} from "../api/studioApi";
import type { DayView, RosterTherapist } from "../api/studioApi";
import type { Booking, Studio, Treatment } from "../api/bookingApi";
import StudioBar from "../components/admin/StudioBar";
import { useStudioScope } from "../lib/studioScope";
import QrScanner from "../components/admin/QrScanner";
import {
  PAYMENT_LABEL,
  STATUS_LABEL,
  addDays,
  dLabel,
  itemsLabel,
  m2t,
  money,
  nextDays,
  sydneyToday,
  t12,
  t2m,
} from "../lib/booking";

/** Pixel height of one half-hour row in the calendar. */
const CELL = 38;
const GRID_START = 9 * 60;

const topFor = (time: string) => ((t2m(time) - GRID_START) / 30) * CELL;
const heightFor = (dur: number) => Math.max(CELL, (dur / 30) * CELL) - 3;

const checkInTime = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString("en-AU", {
        timeZone: "Australia/Sydney",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

const CHANNEL_LABEL: Record<string, string> = {
  online: "Online booking",
  phone: "Phone booking",
  "walk-in": "Walk-in",
};

function AdminDiary() {
  const [studio, setStudio] = useStudioScope();
  const [studios, setStudios] = useState<Studio[]>([]);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [allStaff, setAllStaff] = useState<RosterTherapist[]>([]);

  const today = sydneyToday();
  const [date, setDate] = useState(today);
  const [day, setDay] = useState<DayView | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [selected, setSelected] = useState<Booking | null>(null);
  const [moveDate, setMoveDate] = useState("");
  const [moveTime, setMoveTime] = useState("");

  const [scanning, setScanning] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [walkIn, setWalkIn] = useState({
    studio: studio !== "all" ? studio : "R",
    treatment: "",
    staffId: "",
    date: today,
    time: "10:00",
    name: "",
    phone: "",
    email: "",
    channel: "walk-in" as "walk-in" | "phone",
  });
  const [walkInNotice, setWalkInNotice] = useState("");

  const load = useCallback(async () => {
    try {
      setDay(await getDayView(date, studio));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [date, studio]);

  useEffect(() => {
    getStudioContext()
      .then((ctx) => {
        setStudios(ctx.studios);
        setTreatments(ctx.treatments);
        setAllStaff(ctx.staff);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    let live = true;
    getDayView(date, studio)
      .then((data) => {
        if (live) {
          setDay(data);
          setError("");
        }
      })
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [date, studio]);

  function shiftDay(days: number) {
    setDate(addDays(date, days));
    setSelected(null);
  }

  function openBooking(booking: Booking) {
    setSelected(booking);
    setMoveDate(booking.date);
    setMoveTime(booking.time);
    setNotice("");
  }

  async function act(ref: string, body: Parameters<typeof updateBooking>[1], done?: string) {
    setBusy(true);
    try {
      const updated = await updateBooking(ref, body);
      setSelected(updated.status === "declined" ? null : updated);
      setError("");
      if (done) setNotice(done);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onScan(ref: string) {
    setScanning(false);

    try {
      const detail = await getBookingDetail(ref);
      setDate(detail.booking.date);
      openBooking(detail.booking);
      setError("");
      if (detail.booking.date !== detail.today) {
        setNotice(`${ref} is booked for ${dLabel(detail.booking.date)}, not today.`);
      }
    } catch (e) {
      setError(`${ref}: ${(e as Error).message}`);
    }
  }

  async function submitWalkIn() {
    if (!walkIn.treatment) {
      setWalkInNotice("Choose a treatment.");
      return;
    }

    setBusy(true);
    try {
      const created = await createWalkIn({
        studio: walkIn.studio,
        treatments: [walkIn.treatment],
        staffId: walkIn.staffId || "any",
        date: walkIn.date,
        time: walkIn.time,
        name: walkIn.name,
        phone: walkIn.phone,
        email: walkIn.email || undefined,
        channel: walkIn.channel,
      });
      setWalkInNotice(
        `Booked ${created.name} — ${created.ref} · ${dLabel(created.date)} ${t12(created.time)}`
      );
      setWalkIn({ ...walkIn, name: "", phone: "", email: "" });
      setDate(created.date);
      await load();
    } catch (e) {
      setWalkInNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const times = day?.times || [];
  const staff = day?.staff || [];
  const walkInStaff = allStaff.filter(
    (s) =>
      s.studio === walkIn.studio &&
      (!walkIn.treatment ||
        (s.cats || []).includes(treatments.find((t) => t.number === walkIn.treatment)?.label || ""))
  );
  const walkInStudios = studio === "all" ? studios : studios.filter((s) => s.k === studio);

  const actionsFor = (booking: Booking) => {
    const isToday = booking.date === today;
    const out: { label: string; body: Parameters<typeof updateBooking>[1]; tone: string; done: string }[] = [];

    if ((booking.status === "pending" || booking.status === "confirmed") && isToday && !booking.checkedInAt) {
      out.push({ label: "Check in", body: { checkIn: true }, tone: "solid", done: `${booking.name} checked in.` });
    }

    if (booking.status === "pending") {
      out.push(
        { label: "Approve", body: { status: "confirmed" }, tone: isToday ? "ghost" : "solid", done: "Booking confirmed. The guest has been emailed." },
        { label: "Decline", body: { status: "declined" }, tone: "danger", done: "Booking declined. The guest has been emailed." }
      );
    } else if (booking.status === "confirmed") {
      out.push(
        { label: "Mark complete", body: { status: "completed" }, tone: booking.checkedInAt ? "solid" : "ghost", done: "Marked complete." },
        { label: "Cancel", body: { status: "cancelled" }, tone: "danger", done: "Booking cancelled." }
      );
      if (booking.checkedInAt) {
        out.push({ label: "Undo check-in", body: { checkIn: false }, tone: "ghost", done: "Check-in removed." });
      }
    } else {
      out.push({ label: "Reopen", body: { status: "confirmed" }, tone: "ghost", done: "Booking reopened." });
    }

    return out;
  };

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">
            Studio console ·{" "}
            {studio === "all"
              ? "All studios"
              : studios.find((s) => s.k === studio)?.short || studio}
          </div>
          <h1>{date === today ? "Today at a glance" : dLabel(date)}</h1>
        </div>

        <div className="studio-head-actions">
          <StudioBar studios={studios} studio={studio} onChange={setStudio} />

          <button className="studio-btn ghost" onClick={() => setScanning(!scanning)}>
            {scanning ? "Close scanner" : "Scan pass"}
          </button>

          <button
            className="studio-btn"
            onClick={() => {
              setNewOpen(!newOpen);
              setWalkInNotice("");
            }}
          >
            {newOpen ? "Close" : "＋ New booking"}
          </button>
        </div>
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

      {scanning && <QrScanner onScan={onScan} onClose={() => setScanning(false)} />}

      {newOpen && (
        <div className="studio-card studio-walkin">
          <div className="studio-card-head">
            <span className="studio-eyebrow">Walk-in / phone booking</span>
            <span className="studio-muted">Confirmed instantly, no deposit taken</span>
          </div>

          <div className="studio-field-grid">
            <label className="studio-field">
              <span>Type</span>
              <select
                value={walkIn.channel}
                onChange={(e) =>
                  setWalkIn({ ...walkIn, channel: e.target.value as "walk-in" | "phone" })
                }
              >
                <option value="walk-in">Walk-in</option>
                <option value="phone">Phone booking</option>
              </select>
            </label>

            <label className="studio-field">
              <span>Studio</span>
              <select
                value={walkIn.studio}
                onChange={(e) =>
                  setWalkIn({ ...walkIn, studio: e.target.value, staffId: "" })
                }
              >
                {walkInStudios.map((s) => (
                  <option key={s.k} value={s.k}>
                    {s.short}
                  </option>
                ))}
              </select>
            </label>

            <label className="studio-field">
              <span>Treatment</span>
              <select
                value={walkIn.treatment}
                onChange={(e) => setWalkIn({ ...walkIn, treatment: e.target.value, staffId: "" })}
              >
                <option value="">Choose…</option>
                {treatments.map((t) => (
                  <option key={t.number} value={t.number}>
                    {t.title} · {t.dur} min{t.isActive ? "" : " (hidden online)"}
                  </option>
                ))}
              </select>
            </label>

            <label className="studio-field">
              <span>Therapist</span>
              <select
                value={walkIn.staffId}
                onChange={(e) => setWalkIn({ ...walkIn, staffId: e.target.value })}
              >
                <option value="">First available</option>
                {walkInStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="studio-field">
              <span>Date</span>
              <select
                value={walkIn.date}
                onChange={(e) => setWalkIn({ ...walkIn, date: e.target.value })}
              >
                {nextDays(30).map((d) => (
                  <option key={d} value={d}>
                    {dLabel(d)}
                  </option>
                ))}
              </select>
            </label>

            <label className="studio-field">
              <span>Time</span>
              <select
                value={walkIn.time}
                onChange={(e) => setWalkIn({ ...walkIn, time: e.target.value })}
              >
                {times.map((t) => (
                  <option key={t} value={t}>
                    {t12(t)}
                  </option>
                ))}
              </select>
            </label>

            <label className="studio-field">
              <span>Client name</span>
              <input
                value={walkIn.name}
                onChange={(e) => setWalkIn({ ...walkIn, name: e.target.value })}
                placeholder="Walk-in guest"
                maxLength={120}
              />
            </label>

            <label className="studio-field">
              <span>Mobile</span>
              <input
                value={walkIn.phone}
                onChange={(e) => setWalkIn({ ...walkIn, phone: e.target.value })}
                placeholder="0412 000 000"
                inputMode="tel"
                maxLength={20}
              />
            </label>

            <label className="studio-field">
              <span>Email (optional)</span>
              <input
                type="email"
                value={walkIn.email}
                onChange={(e) => setWalkIn({ ...walkIn, email: e.target.value })}
                placeholder="For a confirmation email"
                maxLength={160}
              />
            </label>
          </div>

          <div className="studio-card-foot">
            <button className="studio-btn" onClick={submitWalkIn} disabled={busy}>
              {busy ? "Saving…" : "Create booking"}
            </button>
            <span className="studio-muted" role="status">
              {walkInNotice}
            </span>
          </div>
        </div>
      )}

      {day && (
        <div className="studio-kpis">
          {[
            {
              label: "Bookings",
              value: String(day.kpis.bookings),
              delta: day.kpis.pendingToday ? `${day.kpis.pendingToday} pending` : "",
              sub: date === today ? `Today · ${day.kpis.checkedIn} checked in` : dLabel(date),
            },
            {
              label: "Expected revenue",
              value: money(day.kpis.revenue),
              delta: "",
              sub: "Confirmed only",
            },
            {
              label: "Chair utilisation",
              value: `${day.kpis.utilisation}%`,
              delta: "",
              sub: `${day.kpis.therapists} therapists rostered`,
            },
            {
              label: "Awaiting action",
              value: String(day.kpis.awaiting),
              delta: "",
              sub: "Upcoming requests",
            },
          ].map((k) => (
            <div className="studio-kpi" key={k.label}>
              <div className="studio-eyebrow">{k.label}</div>
              <div className="studio-kpi-value">
                <span>{k.value}</span>
                {k.delta && <em>{k.delta}</em>}
              </div>
              <div className="studio-muted">{k.sub}</div>
            </div>
          ))}
        </div>
      )}

      <div className={`studio-split ${selected ? "with-drawer" : ""}`}>
        <div className="studio-card">
          <div className="studio-card-head">
            <div className="studio-daynav">
              <button className="studio-icon-btn" onClick={() => shiftDay(-1)} aria-label="Previous day">
                ‹
              </button>
              <span className="studio-day">
                {date === today ? `Today · ${dLabel(date)}` : dLabel(date)}
              </span>
              <button className="studio-icon-btn" onClick={() => shiftDay(1)} aria-label="Next day">
                ›
              </button>
              <button className="studio-chip" onClick={() => setDate(today)}>
                Today
              </button>
            </div>
            <span className="studio-eyebrow">Drag a card to reschedule</span>
          </div>

          {day && day.blocks.length > 0 && (
            <p className="studio-note">
              Closed:{" "}
              {day.blocks
                .map(
                  (b) =>
                    `${t12(b.from)}–${t12(b.to)} ${b.reason}${
                      b.staffId !== "all"
                        ? ` (${allStaff.find((s) => s.id === b.staffId)?.name || b.staffId})`
                        : ""
                    }`
                )
                .join(" · ")}
            </p>
          )}

          {loading ? (
            <p className="studio-muted">Loading the diary…</p>
          ) : staff.length === 0 ? (
            <p className="studio-muted">No therapists rostered at this studio.</p>
          ) : (
            <div className="studio-cal">
              <div className="studio-cal-times">
                {times.map((t) => (
                  <div key={t}>{t12(t)}</div>
                ))}
              </div>

              {staff.map((column) => (
                <div className="studio-cal-col" key={column.id}>
                  <div className="studio-cal-colhead">
                    <span>{column.name}</span>
                    <span className="studio-eyebrow">
                      {studios.find((s) => s.k === column.studio)?.short ||
                        column.studio}
                    </span>
                  </div>

                  <div className="studio-cal-body">
                    {times.map((t) => (
                      <div
                        key={t}
                        className="studio-cal-cell"
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const ref = e.dataTransfer.getData("text/plain");
                          if (ref) act(ref, { date, time: t, staffId: column.id }, "Booking moved.");
                        }}
                        onClick={() => {
                          setNewOpen(true);
                          setWalkInNotice("");
                          setWalkIn({
                            ...walkIn,
                            studio: column.studio,
                            staffId: column.id,
                            date,
                            time: t,
                          });
                        }}
                      ></div>
                    ))}

                    {day?.bookings
                      .filter((b) => b.staffId === column.id)
                      .map((b) => (
                        <button
                          key={b.ref}
                          className={`studio-chip-booking ${b.status}`}
                          style={{
                            top: topFor(b.time),
                            height: heightFor(b.dur),
                          }}
                          draggable
                          onDragStart={(e) => e.dataTransfer.setData("text/plain", b.ref)}
                          onClick={() => openBooking(b)}
                        >
                          <strong>
                            {b.checkedInAt ? "✓ " : ""}
                            {b.name}
                          </strong>
                          <span>
                            {itemsLabel(
                              b,
                              treatments.find((t) => t.number === b.treatment)?.title
                            )}
                          </span>
                          <span>
                            {t12(b.time)}–{t12(m2t(t2m(b.time) + b.dur))}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {selected && (
          <aside className="studio-card studio-drawer" aria-label={`Booking ${selected.ref}`}>
            <div className="studio-card-head">
              <div>
                <span className={`studio-badge ${selected.status}`}>
                  {selected.checkedInAt && selected.status === "confirmed"
                    ? `Checked in ${checkInTime(selected.checkedInAt)}`
                    : STATUS_LABEL[selected.status]}
                </span>
                <h3>{selected.name}</h3>
              </div>
              <button className="studio-icon-btn" onClick={() => setSelected(null)} aria-label="Close">
                ×
              </button>
            </div>

            <dl className="studio-rows">
              {[
                {
                  k: selected.items?.length > 1 ? "Treatments" : "Treatment",
                  v: `${itemsLabel(selected, treatments.find((t) => t.number === selected.treatment)?.title)} · ${selected.dur} min`,
                },
                {
                  k: "Therapist",
                  v: allStaff.find((s) => s.id === selected.staffId)?.name || selected.staffId,
                },
                {
                  k: "Studio",
                  v:
                    studios.find((s) => s.k === selected.studio)?.short ||
                    selected.studio,
                },
                { k: "When", v: `${dLabel(selected.date)} · ${t12(selected.time)}` },
                { k: "Mobile", v: selected.phone },
                { k: "Email", v: selected.email || "—" },
                { k: "Reference", v: selected.ref },
                {
                  k: "Payment",
                  v: `${PAYMENT_LABEL[selected.paymentStatus] || "Unpaid"} · paid ${money(selected.amountPaid || 0)} of ${money(selected.price)}${selected.balanceDue > 0 && ["pending", "confirmed", "completed"].includes(selected.status) ? ` · ${money(selected.balanceDue)} due` : ""}`,
                },
                {
                  k: "Channel",
                  v: CHANNEL_LABEL[selected.channel] || selected.channel,
                },
              ].map((row) => (
                <div key={row.k}>
                  <dt>{row.k}</dt>
                  <dd>{row.v}</dd>
                </div>
              ))}
            </dl>

            {selected.notes && <p className="studio-note">“{selected.notes}”</p>}

            <div className="studio-drawer-actions">
              {actionsFor(selected).map((a) => (
                <button
                  key={a.label}
                  className={`studio-btn ${a.tone}`}
                  disabled={busy}
                  onClick={() => act(selected.ref, a.body, a.done)}
                >
                  {a.label}
                </button>
              ))}
            </div>

            {(selected.status === "pending" || selected.status === "confirmed") && (
              <div className="studio-drawer-move">
                <span className="studio-eyebrow">Move to</span>

                <div className="studio-move-row">
                  <select
                    value={moveDate}
                    onChange={(e) => setMoveDate(e.target.value)}
                    aria-label="New date"
                  >
                    {(nextDays(30).includes(moveDate) ? nextDays(30) : [moveDate, ...nextDays(30)]).map(
                      (d) => (
                        <option key={d} value={d}>
                          {dLabel(d)}
                        </option>
                      )
                    )}
                  </select>

                  <select
                    value={moveTime}
                    onChange={(e) => setMoveTime(e.target.value)}
                    aria-label="New time"
                  >
                    {times.map((t) => (
                      <option key={t} value={t}>
                        {t12(t)}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  className="studio-btn ghost full"
                  disabled={busy}
                  onClick={() =>
                    act(selected.ref, { date: moveDate, time: moveTime }, "Booking moved. The guest has been emailed.")
                  }
                >
                  Apply move
                </button>
              </div>
            )}

            <Link className="studio-btn ghost full" style={{ marginTop: 12 }} to={`/admin/bookings?ref=${selected.ref}`}>
              Payments: record balance or refund
            </Link>
          </aside>
        )}
      </div>
    </div>
  );
}

export default AdminDiary;
