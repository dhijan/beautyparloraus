// Formatting helpers for appointments. The scheduling rules themselves live on
// the server (backend/src/utils/schedule.js) so the diary has one source of
// truth — this file only turns its values into something readable.

import type { Booking, Studio, Treatment } from "../api/bookingApi";

const pad2 = (n: number) => String(n).padStart(2, "0");

export const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MON = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export const isoDate = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** "9:30" -> 570 minutes past midnight. */
export const t2m = (t: string) => {
  const [h, m] = t.split(":");
  return Number(h) * 60 + Number(m);
};

export const m2t = (m: number) => `${Math.floor(m / 60)}:${pad2(m % 60)}`;

/** "13:30" -> "1:30pm". */
export const t12 = (t: string) => {
  const total = t2m(t);
  const h = Math.floor(total / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${pad2(total % 60)}${h >= 12 ? "pm" : "am"}`;
};

/** Parses yyyy-mm-dd as a *local* date — `new Date(str)` would read it as UTC. */
export const dParts = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const dLabel = (s: string) => {
  const d = dParts(s);
  return `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
};

/**
 * Today's date in Sydney, where every studio is. A guest browsing from Perth
 * or overseas still sees the studio's calendar, not their own.
 */
export function sydneyToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Calendar arithmetic on yyyy-mm-dd strings, unaffected by daylight saving. */
export function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** `n` consecutive dates starting from `start` (default: today in Sydney). */
export const nextDays = (n: number, start = sydneyToday()) =>
  Array.from({ length: n }, (_, i) => addDays(start, i));

/** Whole dollars stay whole ($85); anything else shows cents ($12.50). */
export const money = (n: number) => {
  const cents = Math.round(n * 100);
  return cents % 100 === 0 ? `${cents / 100}` : `${(cents / 100).toFixed(2)}`;
};

/** Always two decimals: $19.80. */
export const money2 = (n: number) => `${(Math.round(n * 100) / 100).toFixed(2)}`;

/** "Brow lamination + Brow tint", for a booking with several treatments. */
export const itemsLabel = (booking: Booking, fallback = "Appointment") =>
  booking.items?.length ? booking.items.map((i) => i.title).join(" + ") : fallback;

/**
 * Mirrors the server's rule so the summary panel can show it before booking:
 * exactly 20% of the price, to the cent ($99 -> $19.80). The server
 * recalculates it from the database price; this is display only.
 */
export const depositFor = (price: number) => Math.round(Math.round(price * 100) * 0.2) / 100;

export const STATUS_LABEL: Record<Booking["status"], string> = {
  pending: "Awaiting confirmation",
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
  declined: "Declined",
  awaiting_payment: "Awaiting payment",
  expired: "Reservation expired",
};

export const PAYMENT_LABEL: Record<Booking["paymentStatus"], string> = {
  unpaid: "Unpaid",
  deposit_paid: "Deposit paid",
  paid: "Fully paid",
  partially_refunded: "Partly refunded",
  refunded: "Refunded",
};

/** Downloadable calendar entry for the confirmation screen. */
export function icsFor(
  booking: Booking,
  treatment: Treatment | null,
  studio: Studio | null
) {
  const start = t2m(booking.time);
  const stamp = (mins: number) =>
    `${booking.date.replace(/-/g, "")}T${pad2(Math.floor(mins / 60))}${pad2(mins % 60)}00`;

  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Brow Beauty Hub//Booking//EN",
    // The event is pinned to Sydney time so it lands right in any calendar,
    // including across daylight saving.
    "BEGIN:VTIMEZONE",
    "TZID:Australia/Sydney",
    "BEGIN:STANDARD",
    "DTSTART:19700405T030000",
    "RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU",
    "TZOFFSETFROM:+1100",
    "TZOFFSETTO:+1000",
    "END:STANDARD",
    "BEGIN:DAYLIGHT",
    "DTSTART:19701004T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU",
    "TZOFFSETFROM:+1000",
    "TZOFFSETTO:+1100",
    "END:DAYLIGHT",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    `UID:${booking.ref}@browbeautyhub`,
    `SUMMARY:${itemsLabel(booking, treatment ? treatment.title : "Appointment")} at Brow Beauty Hub`,
    `DTSTART;TZID=Australia/Sydney:${stamp(start)}`,
    `DTEND;TZID=Australia/Sydney:${stamp(start + booking.dur)}`,
    `LOCATION:${studio ? studio.address.replace(/,/g, "\\,") : ""}`,
    `DESCRIPTION:Reference ${booking.ref}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  return `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`;
}
