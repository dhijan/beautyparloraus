// Every write to the appointment book goes through here, for guests and staff
// alike, so the rules are enforced in one place:
//
//   * dates and times are validated against the Sydney clock;
//   * a therapist must work at the studio, be qualified for every treatment,
//     be rostered on, and be clear of closures and other appointments;
//   * the availability check and the write happen in one transaction with the
//     therapist rows locked, so two people cannot take the same chair;
//   * the bookings_no_overlap constraint (migrations.sql) is the backstop.

const pool = require("../config/db");
const { STUDIOS } = require("../db/salon-data");
const {
  formatBooking,
  getDay,
  getStaff,
  withItems,
  getBookingByRef,
} = require("../models/bookingModel");
const {
  HOLDS_CHAIR,
  TIMES,
  addDays,
  depositFor,
  freeAt,
  isRealDate,
  makeRef,
  minutesUntil,
  normaliseTime,
  sydneyNow,
  t2m,
} = require("../utils/schedule");

const STUDIO_KEYS = STUDIOS.map((s) => s.k);
const MAX_TREATMENTS = 4;

const maxDaysAhead = () => Number(process.env.BOOKING_MAX_DAYS_AHEAD || 90);

/** Hours before the start inside which guests must phone to make changes. */
const changeCutoffHours = () => Number(process.env.BOOKING_CHANGE_CUTOFF_HOURS ?? 24);

class BookingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** "01,05" or ["01","05"] -> ["01","05"], de-duplicated, order kept. */
function parseTreatmentList(input) {
  const raw = Array.isArray(input) ? input : String(input || "").split(",");
  return [...new Set(raw.map((n) => String(n).trim()).filter(Boolean))];
}

async function loadTreatments(numbers, db, { allowInactive = false } = {}) {
  if (numbers.length === 0) {
    throw new BookingError(400, "Choose at least one treatment");
  }
  if (numbers.length > MAX_TREATMENTS) {
    throw new BookingError(400, `Book up to ${MAX_TREATMENTS} treatments in one appointment`);
  }

  const result = await db.query(`SELECT * FROM treatments WHERE number = ANY($1)`, [numbers]);
  const byNumber = Object.fromEntries(result.rows.map((r) => [r.number, r]));

  return numbers.map((number) => {
    const row = byNumber[number];
    if (!row || (!allowInactive && !row.is_active)) {
      throw new BookingError(400, "One of those treatments is not available to book");
    }
    return {
      number: row.number,
      label: row.label,
      title: row.title,
      dur: row.dur,
      price: Number(row.price),
    };
  });
}

/** Therapists at `studio` qualified for every one of `treatments`. */
function qualifiedFor(staff, studio, treatments) {
  return staff.filter(
    (s) =>
      s.isActive !== false &&
      s.studio === studio &&
      treatments.every((t) => (s.cats || []).includes(t.label))
  );
}

/**
 * Validates and normalises a requested date and start time.
 * Staff may record an appointment earlier today (a walk-in already in the
 * chair); guests can only book starts that are still ahead.
 */
function checkWhen(date, time, { allowPastToday = false } = {}) {
  if (!isRealDate(date)) throw new BookingError(400, "Choose a valid date");

  const start = normaliseTime(time);
  if (!start || !TIMES.includes(start)) {
    throw new BookingError(400, "Choose one of the listed start times");
  }

  const now = sydneyNow();

  if (date < now.date) throw new BookingError(400, "That date has already passed");

  if (date > addDays(now.date, maxDaysAhead())) {
    throw new BookingError(400, `Bookings open ${maxDaysAhead()} days ahead`);
  }

  if (date === now.date && t2m(start) <= now.minutes && !allowPastToday) {
    throw new BookingError(400, "That time has already passed");
  }

  return { date, time: start };
}

function checkClient({ name, phone, email, notes }, { requireEmail }) {
  const cleanName = String(name || "").trim().replace(/\s+/g, " ");
  const cleanPhone = String(phone || "").trim();
  const cleanEmail = String(email || "").trim().toLowerCase();

  if (cleanName.length < 2 || cleanName.length > 120) {
    throw new BookingError(400, "Enter the client's full name");
  }

  const digits = cleanPhone.replace(/[^\d]/g, "");
  if (cleanPhone && (!/^[+\d\s()-]+$/.test(cleanPhone) || digits.length < 8 || digits.length > 15)) {
    throw new BookingError(400, "Enter a valid mobile number");
  }

  if (requireEmail && !cleanEmail) throw new BookingError(400, "Enter an email address");
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new BookingError(400, "Enter a valid email address");
  }

  return {
    name: cleanName,
    phone: cleanPhone,
    email: cleanEmail.slice(0, 160),
    notes: String(notes || "").trim().slice(0, 1000),
  };
}

/** Locks therapist rows in a fixed order, so concurrent writers cannot deadlock. */
async function lockStaff(client, ids) {
  await client.query(`SELECT id FROM staff WHERE id = ANY($1) ORDER BY id FOR UPDATE`, [ids]);
}

async function inTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.code === "23P01") {
      throw new BookingError(409, "That slot has just been taken. Please choose another time.");
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Creates an appointment for one or more treatments, done back to back by one
 * therapist. Returns the stored booking with its items.
 */
async function placeBooking(input) {
  const {
    studio,
    treatments: requested,
    staffId = "any",
    status = "pending",
    channel = "online",
    createdBy = "",
    allowInactive = false,
    allowPastToday = false,
    requireEmail = true,
    deposit: takeDeposit = true,
  } = input;

  if (!STUDIO_KEYS.includes(studio)) throw new BookingError(400, "Choose a studio");

  const when = checkWhen(input.date, input.time, { allowPastToday });
  const client = checkClient(input, { requireEmail });
  const numbers = parseTreatmentList(requested);

  const booking = await inTransaction(async (db) => {
    const treatments = await loadTreatments(numbers, db, { allowInactive });
    const dur = treatments.reduce((n, t) => n + t.dur, 0);
    const price = treatments.reduce((n, t) => n + t.price, 0);

    const qualified = qualifiedFor(await getStaff({}, db), studio, treatments);

    if (qualified.length === 0) {
      throw new BookingError(
        400,
        treatments.length > 1
          ? "No one at this studio offers all of those treatments in one visit. Try booking them separately."
          : "That treatment is not offered at this studio"
      );
    }

    const candidates =
      !staffId || staffId === "any" ? qualified : qualified.filter((s) => s.id === staffId);

    if (candidates.length === 0) {
      throw new BookingError(400, "That therapist does not offer this treatment at this studio");
    }

    await lockStaff(db, candidates.map((s) => s.id));
    const day = await getDay(when.date, db);

    const chosen = candidates.find((s) =>
      freeAt(s, when.date, t2m(when.time), dur, day.bookings, day.blocks)
    );

    if (!chosen) {
      throw new BookingError(409, "That slot is no longer free. Please choose another time.");
    }

    let row = null;
    for (let attempt = 0; attempt < 5 && !row; attempt++) {
      const inserted = await db.query(
        `
        INSERT INTO bookings (
          ref, studio, treatment_number, staff_id, booking_date, booking_time,
          dur, price, deposit, client_name, client_phone, client_email, notes,
          status, paid, channel, created_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, FALSE, $15, $16)
        ON CONFLICT (ref) DO NOTHING
        RETURNING *
        `,
        [
          makeRef(),
          studio,
          treatments[0].number,
          chosen.id,
          when.date,
          when.time,
          dur,
          price,
          takeDeposit ? depositFor(price) : 0,
          client.name,
          client.phone || "-",
          client.email,
          client.notes,
          status,
          channel,
          createdBy,
        ]
      );
      row = inserted.rows[0] || null;
    }

    if (!row) throw new Error("Could not allocate a booking reference");

    for (const [position, t] of treatments.entries()) {
      await db.query(
        `
        INSERT INTO booking_items (booking_ref, position, treatment_number, title, dur, price)
        VALUES ($1, $2, $3, $4, $5, $6)
        `,
        [row.ref, position, t.number, t.title, t.dur, t.price]
      );
    }

    return withItems(formatBooking(row), db);
  });

  return booking;
}

// Which status changes staff can make. Anything else is refused.
const TRANSITIONS = {
  pending: ["confirmed", "declined", "cancelled"],
  confirmed: ["completed", "cancelled"],
  completed: ["confirmed"],
  cancelled: ["confirmed"],
  declined: ["confirmed"],
};

/**
 * Applies a change to an existing booking: a new time or therapist, a status
 * change, or a check-in. `policy` says who is asking:
 *   canAccess(studio) - may this caller touch this studio's bookings?
 *   guest             - true for the public /manage flow (cutoff applies,
 *                       a moved booking goes back to pending)
 *   allowPastToday    - staff can place a booking earlier today
 */
async function changeBooking(ref, changes, policy = {}) {
  const { canAccess = () => true, guest = false, allowPastToday = false } = policy;

  return inTransaction(async (db) => {
    const before = await getBookingByRef(ref, db, { lock: true });

    if (!before) throw new BookingError(404, "No booking found for that code");
    if (!canAccess(before.studio)) {
      throw new BookingError(403, "That booking belongs to another studio");
    }

    const nextStatus = changes.status || before.status;

    if (changes.status && changes.status !== before.status) {
      if (guest || !(TRANSITIONS[before.status] || []).includes(changes.status)) {
        throw new BookingError(409, `A ${before.status} booking cannot be marked ${changes.status}`);
      }
    }

    const nextDate = changes.date || before.date;
    const nextTime = changes.time ? normaliseTime(changes.time) : before.time;
    const nextStaff = changes.staffId || before.staffId;

    if (!nextTime) throw new BookingError(400, "Choose a valid time");

    const moving =
      nextDate !== before.date || nextTime !== before.time || nextStaff !== before.staffId;
    const reHolding = HOLDS_CHAIR.has(nextStatus) && !HOLDS_CHAIR.has(before.status);

    if (guest) {
      if (!HOLDS_CHAIR.has(before.status)) {
        throw new BookingError(409, "This appointment can no longer be changed online");
      }
      const cutoff = changeCutoffHours();
      if (minutesUntil(before.date, before.time) < cutoff * 60) {
        throw new BookingError(
          409,
          cutoff > 0
            ? `Changes within ${cutoff} hours of your appointment need a phone call to the studio.`
            : "This appointment has already started."
        );
      }
    }

    if (moving && !HOLDS_CHAIR.has(nextStatus)) {
      throw new BookingError(409, `A ${nextStatus} booking cannot be moved. Reopen it first.`);
    }

    if (moving || reHolding) {
      const when = checkWhen(nextDate, nextTime, { allowPastToday });
      const withLines = await withItems(before, db);
      const treatments = await loadTreatments(
        withLines.items.map((i) => i.treatment),
        db,
        { allowInactive: true }
      );

      const therapist = (await getStaff({}, db)).find((s) => s.id === nextStaff);

      if (!therapist || !qualifiedFor([therapist], before.studio, treatments).length) {
        throw new BookingError(
          400,
          "That therapist does not work at this studio or does not offer this treatment"
        );
      }

      await lockStaff(db, [therapist.id]);
      const day = await getDay(when.date, db);

      if (
        !freeAt(therapist, when.date, t2m(when.time), before.dur, day.bookings, day.blocks, before.ref)
      ) {
        throw new BookingError(409, `${therapist.name} is not free at that time`);
      }
    }

    // A guest's move goes back to the studio for confirmation, as before.
    const finalStatus = guest && moving ? "pending" : nextStatus;

    let checkedIn = before.checkedInAt ? "keep" : "none";
    if (changes.checkIn === true) {
      if (!["confirmed", "pending"].includes(before.status)) {
        throw new BookingError(409, "Only upcoming appointments can be checked in");
      }
      if (before.date !== sydneyNow().date) {
        throw new BookingError(409, "This appointment is not today");
      }
      checkedIn = "now";
    } else if (changes.checkIn === false) {
      checkedIn = "clear";
    }

    const updated = await db.query(
      `
      UPDATE bookings
      SET status = $2::text,
          booking_date = $3,
          booking_time = $4,
          staff_id = $5,
          checked_in_at = CASE $6::text
            WHEN 'now' THEN COALESCE(checked_in_at, NOW())
            WHEN 'clear' THEN NULL
            ELSE checked_in_at END,
          cancelled_at = CASE WHEN $2::text = 'cancelled' THEN COALESCE(cancelled_at, NOW()) ELSE NULL END,
          updated_at = NOW()
      WHERE ref = $1
      RETURNING *
      `,
      [
        before.ref,
        // Checking in a pending request confirms it.
        checkedIn === "now" && finalStatus === "pending" ? "confirmed" : finalStatus,
        nextDate,
        nextTime,
        nextStaff,
        checkedIn,
      ]
    );

    const after = await withItems(formatBooking(updated.rows[0]), db);
    return { before, after, moved: moving };
  });
}

/**
 * Guest cancellation. Allowed until the appointment starts; inside the cutoff
 * window a paid deposit is kept, per the policy shown at booking.
 */
async function cancelAsGuest(ref) {
  return inTransaction(async (db) => {
    const booking = await getBookingByRef(ref, db, { lock: true });

    if (!booking || !HOLDS_CHAIR.has(booking.status)) {
      throw new BookingError(404, "No active booking found for that code");
    }

    const minutes = minutesUntil(booking.date, booking.time);
    if (minutes <= 0) {
      throw new BookingError(409, "This appointment has already started. Please call the studio.");
    }

    const updated = await db.query(
      `
      UPDATE bookings
      SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW()
      WHERE ref = $1
      RETURNING *
      `,
      [booking.ref]
    );

    const after = await withItems(formatBooking(updated.rows[0]), db);
    return {
      booking: after,
      depositForfeited: after.paid && minutes < changeCutoffHours() * 60,
    };
  });
}

module.exports = {
  BookingError,
  MAX_TREATMENTS,
  changeCutoffHours,
  maxDaysAhead,
  parseTreatmentList,
  loadTreatments,
  qualifiedFor,
  checkWhen,
  placeBooking,
  changeBooking,
  cancelAsGuest,
};
