// Scheduling rules, shared by the public booking flow and the studio console so
// both agree on what "free" means. Times are minutes past midnight internally.
//
// Appointments are wall-clock times in Australia/Sydney. config/env pins the
// process timezone, and sydneyNow() reads the clock in that zone explicitly, so
// "today" and "already started" are right on a UTC server and across daylight
// saving changes.

const crypto = require("crypto");
const { BUSINESS_TZ } = require("../config/env");

const pad2 = (n) => String(n).padStart(2, "0");

const t2m = (t) => {
  const [h, m] = String(t).split(":");
  return Number(h) * 60 + Number(m);
};

const m2t = (m) => `${Math.floor(m / 60)}:${pad2(m % 60)}`;

const t12 = (t) => {
  const total = t2m(t);
  const h = Math.floor(total / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${pad2(total % 60)}${h >= 12 ? "pm" : "am"}`;
};

const isoDate = (d) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** Parses yyyy-mm-dd as a local date — `new Date(str)` would read it as UTC. */
const dParts = (s) => {
  const [y, m, d] = String(s).split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** Postgres hands back TIME as "09:30:00"; the rest of the app uses "9:30". */
const fromSqlTime = (t) => m2t(t2m(String(t).slice(0, 5)));

/** DATE columns arrive as "yyyy-mm-dd" strings (see config/db.js). */
const fromSqlDate = (d) => (d instanceof Date ? isoDate(d) : String(d).slice(0, 10));

const sydneyFormat = new Intl.DateTimeFormat("en-AU", {
  timeZone: BUSINESS_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** The business's local date ("yyyy-mm-dd") and minutes past midnight. */
function sydneyNow(now = new Date()) {
  const parts = Object.fromEntries(
    sydneyFormat.formatToParts(now).map((p) => [p.type, p.value])
  );

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** Adds whole days to a yyyy-mm-dd string (calendar arithmetic, DST-proof). */
function addDays(date, days) {
  const [y, m, d] = String(date).split("-").map(Number);
  const out = new Date(Date.UTC(y, m - 1, d + days));
  return out.toISOString().slice(0, 10);
}

/** Is yyyy-mm-dd a real calendar date? */
function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
  const [y, m, d] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

/**
 * Minutes from `now` until the appointment starts. Uses the pinned Sydney
 * timezone, so an appointment on a daylight-saving changeover day is measured
 * in real elapsed minutes.
 */
function minutesUntil(date, time, now = new Date()) {
  const [y, m, d] = String(date).split("-").map(Number);
  const start = new Date(y, m - 1, d, Math.floor(t2m(time) / 60), t2m(time) % 60);
  return Math.round((start.getTime() - now.getTime()) / 60000);
}

/** Normalises "09:30" / "9:30" / "09:30:00" to "9:30", or null if invalid. */
function normaliseTime(value) {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return m2t(h * 60 + m);
}

/** Bookable starts, every half hour. */
const TIMES = (() => {
  const out = [];
  for (let m = 9 * 60; m <= 20 * 60 + 30; m += 30) out.push(m2t(m));
  return out;
})();

/** Every half hour a shift could plausibly start or end — for the roster editor. */
const SHIFT_HOURS = (() => {
  const out = [];
  for (let m = 7 * 60; m <= 21 * 60; m += 30) out.push(m2t(m));
  return out;
})();

/**
 * Statuses that occupy the chair. "awaiting_payment" is a temporary online
 * reservation while the guest pays on Stripe; it stops holding the chair the
 * moment its hold time runs out (see holdsChair), even before the background
 * job marks it expired.
 */
const HOLDS_CHAIR = new Set(["pending", "confirmed", "awaiting_payment"]);

function holdsChair(booking, now = new Date()) {
  if (!HOLDS_CHAIR.has(booking.status)) return false;
  if (booking.status !== "awaiting_payment") return true;
  return !booking.holdExpiresAt || new Date(booking.holdExpiresAt).getTime() > now.getTime();
}

/** Dollars to integer cents without floating-point drift ($19.80 -> 1980). */
const toCents = (amount) => Math.round(Number(amount || 0) * 100);

/** The online deposit: exactly 20% of the price, in cents ($99 -> 1980). */
const DEPOSIT_PERCENT = 20;
const depositCentsFor = (totalCents) => Math.round((Number(totalCents) * DEPOSIT_PERCENT) / 100);

/** The same deposit in dollars ($99 -> 19.8). */
const depositFor = (price) => depositCentsFor(toCents(price)) / 100;

/**
 * Can `staff` take a `dur`-minute appointment starting at `start` on `date`?
 * `bookings` and `blocks` are that day's rows; `ignoreRef` excludes the booking
 * being rescheduled so it does not clash with itself.
 */
function freeAt(staff, date, start, dur, bookings, blocks, ignoreRef) {
  const shift = (staff.hours || {})[String(dParts(date).getDay())];
  if (!shift) return false;
  if (start < t2m(shift[0]) || start + dur > t2m(shift[1])) return false;

  const blocked = blocks.some(
    (b) =>
      (b.staffId === "all" || b.staffId === staff.id) &&
      (b.studio === "all" || b.studio === staff.studio) &&
      start < t2m(b.to) &&
      start + dur > t2m(b.from)
  );
  if (blocked) return false;

  return !bookings.some(
    (b) =>
      b.staffId === staff.id &&
      b.ref !== ignoreRef &&
      holdsChair(b) &&
      start < t2m(b.time) + b.dur &&
      start + dur > t2m(b.time)
  );
}

/**
 * Every half-hourly start on `date`, flagged open or taken. `pool` is the list
 * of therapists in play — one specific person, or everyone qualified.
 */
function slotsFor({ pool, date, dur, bookings, blocks, ignoreRef, now = new Date() }) {
  const { date: today, minutes: passed } = sydneyNow(now);

  return TIMES.map((time) => {
    // Never offer a start that has already been and gone today.
    if (date < today || (date === today && t2m(time) <= passed)) {
      return { time, ok: false, staffId: null };
    }
    const hit = pool.find((s) =>
      freeAt(s, date, t2m(time), dur, bookings, blocks, ignoreRef)
    );
    return { time, ok: Boolean(hit), staffId: hit ? hit.id : null };
  });
}

/** Reference codes skip I, O, 0 and 1 so they survive being read down a phone. */
const REF_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * The reference is the guest's only credential for /manage, so it comes from
 * a cryptographic RNG and has 8 characters (32^8, about 1.1 trillion codes).
 * Older 5-character references keep working.
 */
function makeRef() {
  let ref = "BBH-";
  for (let i = 0; i < 8; i++) {
    ref += REF_CHARS[crypto.randomInt(REF_CHARS.length)];
  }
  return ref;
}

/** Accepts BBH- followed by 5 (legacy) to 8 reference characters. */
const REF_RE = /^BBH-[A-Z0-9]{5,8}$/;

/**
 * Folds one date's day assignments into the roster: a therapist covering
 * elsewhere takes that studio and those hours for the day. `studio` filters
 * afterwards, never before — a visitor belongs to the studio they are visiting,
 * not the one on their staff record.
 */
function applyShifts(staff, shifts, date, studio = null) {
  const weekday = String(dParts(date).getDay());
  const byStaff = new Map(shifts.map((s) => [s.staffId, s]));

  const covered = staff.map((s) => {
    const shift = byStaff.get(s.id);
    if (!shift) return s;
    return {
      ...s,
      studio: shift.studio,
      homeStudio: s.studio,
      hours: { ...s.hours, [weekday]: [shift.from, shift.to] },
    };
  });

  return studio && studio !== "all" ? covered.filter((s) => s.studio === studio) : covered;
}

module.exports = {
  applyShifts,
  pad2,
  t2m,
  m2t,
  t12,
  isoDate,
  dParts,
  fromSqlTime,
  fromSqlDate,
  sydneyNow,
  addDays,
  isRealDate,
  minutesUntil,
  normaliseTime,
  TIMES,
  SHIFT_HOURS,
  HOLDS_CHAIR,
  holdsChair,
  toCents,
  DEPOSIT_PERCENT,
  depositCentsFor,
  depositFor,
  freeAt,
  slotsFor,
  makeRef,
  REF_RE,
};
