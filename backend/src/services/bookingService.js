// Every write to the appointment book goes through here, for guests and staff
// alike, so the rules are enforced in one place:
//
//   * dates and times are validated against the Sydney clock;
//   * a therapist must work at the studio, be qualified for every treatment
//     (by stable category id), be rostered on, and be clear of closures and
//     other appointments;
//   * the availability check and the write happen in one transaction with the
//     therapist rows locked, so two people cannot take the same chair;
//   * the bookings_no_overlap constraint (migrations) is the backstop.
//
// Online payments (full price or an exact 20% deposit):
//
//   1. placeBooking() with paymentOption full|deposit stores the appointment
//      as "awaiting_payment" with hold_expires_at. That temporary reservation
//      holds the chair while the guest is on Stripe's page.
//   2. confirmOnlinePayment() runs from the signature-checked Stripe webhook
//      (or a server-side Stripe lookup), never from anything the browser says.
//      It locks the booking, checks the amount and session, records the
//      payment once, and confirms the appointment.
//   3. expireHold() / expireStaleHolds() release unpaid reservations.
//
// All money is computed in integer cents from the database price.

const pool = require("../config/db");
const { studioByKey, isStudio } = require("./locationService");
const { businessSettings } = require("./settingsService");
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
  depositCentsFor,
  freeAt,
  isRealDate,
  makeRef,
  minutesUntil,
  normaliseTime,
  sydneyNow,
  t2m,
  toCents,
} = require("../utils/schedule");

const MAX_TREATMENTS = 4;
const PAYMENT_OPTIONS = ["full", "deposit", "in_store"];

const maxDaysAhead = () => businessSettings().bookingMaxDaysAhead;

/** Hours before the start inside which guests must phone to make changes. */
const changeCutoffHours = () => businessSettings().bookingChangeCutoffHours;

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

async function loadTreatments(numbers, db, { allowInactive = false, studio = null } = {}) {
  if (numbers.length === 0) {
    throw new BookingError(400, "Choose at least one treatment");
  }
  if (numbers.length > MAX_TREATMENTS) {
    throw new BookingError(400, `Book up to ${MAX_TREATMENTS} treatments in one appointment`);
  }

  const result = await db.query(
    `
    SELECT t.*, c.name AS category_name, c.is_active AS category_active, c.archived_at AS category_archived
    FROM treatments t
    LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.number = ANY($1)
    `,
    [numbers]
  );
  const byNumber = Object.fromEntries(result.rows.map((r) => [r.number, r]));

  return numbers.map((number) => {
    const row = byNumber[number];
    const bookable =
      row &&
      row.is_active &&
      !row.archived_at &&
      row.category_active !== false &&
      !row.category_archived;

    if (!row || (!allowInactive && !bookable)) {
      throw new BookingError(400, "One of those treatments is not available to book");
    }

    const locations = Array.isArray(row.locations) ? row.locations : [];
    if (studio && !allowInactive && locations.length && !locations.includes(studio)) {
      throw new BookingError(400, `${row.title} is not offered at this studio`);
    }

    return {
      number: row.number,
      label: row.category_name || row.label,
      categoryId: row.category_id ?? null,
      title: row.title,
      dur: row.dur,
      price: Number(row.price),
      priceCents: toCents(row.price),
      locations,
    };
  });
}

/** Does this therapist hold the qualification for a treatment? */
function qualifiedForTreatment(staff, treatment) {
  if (treatment.categoryId !== null && treatment.categoryId !== undefined) {
    if ((staff.categoryIds || []).map(Number).includes(Number(treatment.categoryId))) return true;
  }
  // Older rows with no category id fall back to the text label.
  return (staff.cats || []).includes(treatment.label);
}

/** Therapists at `studio` qualified for every one of `treatments`. */
function qualifiedFor(staff, studio, treatments) {
  return staff.filter(
    (s) =>
      s.isActive !== false &&
      s.studio === studio &&
      treatments.every((t) => qualifiedForTreatment(s, t))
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
 * Unpaid online reservations whose time ran out stop holding the chair.
 * Called inside booking transactions (so a lapsed hold never blocks a new
 * booking) and by the background job.
 */
async function expireStaleHolds(db, { date = null } = {}) {
  const result = await db.query(
    `
    UPDATE bookings
    SET status = 'expired', updated_at = NOW(),
        cancel_reason = 'Online payment was not completed in time'
    WHERE status = 'awaiting_payment' AND hold_expires_at <= NOW()
      AND ($1::date IS NULL OR booking_date = $1)
    RETURNING *
    `,
    [date]
  );
  return result.rows.map(formatBooking);
}

/** Amounts for a payment option, in cents. */
function amountsFor(priceCents, paymentOption) {
  const depositCents = depositCentsFor(priceCents);
  const onlineCents =
    paymentOption === "full" ? priceCents : paymentOption === "deposit" ? depositCents : 0;
  return {
    priceCents,
    depositCents,
    onlineCents,
    balanceCents: priceCents - onlineCents,
  };
}

/**
 * Creates an appointment for one or more treatments, done back to back by one
 * therapist. Returns the stored booking with its items.
 *
 * paymentOption "full" or "deposit" creates a temporary reservation
 * (awaiting_payment) that holds the chair for holdMinutes.
 */
async function placeBooking(input) {
  const {
    studio,
    treatments: requested,
    staffId = "any",
    channel = "online",
    createdBy = "",
    allowInactive = false,
    allowPastToday = false,
    requireEmail = true,
    paymentOption = "in_store",
    holdMinutes = businessSettings().bookingHoldMinutes,
  } = input;
  let { status = "pending" } = input;

  if (!isStudio(studio)) throw new BookingError(400, "Choose a studio");
  if (!PAYMENT_OPTIONS.includes(paymentOption)) {
    throw new BookingError(400, "Choose how you would like to pay");
  }

  const online = paymentOption !== "in_store";
  if (online) status = "awaiting_payment";

  const when = checkWhen(input.date, input.time, { allowPastToday });
  const client = checkClient(input, { requireEmail });
  const numbers = parseTreatmentList(requested);

  const booking = await inTransaction(async (db) => {
    const treatments = await loadTreatments(numbers, db, { allowInactive, studio });
    const dur = treatments.reduce((n, t) => n + t.dur, 0);
    const priceCents = treatments.reduce((n, t) => n + t.priceCents, 0);
    const amounts = amountsFor(priceCents, paymentOption);

    if (online && amounts.onlineCents < 50) {
      throw new BookingError(400, "Online payment needs an amount of at least $0.50. Choose pay in studio.");
    }

    const qualified = qualifiedFor(await getStaff({ date: when.date }, db), studio, treatments);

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
    await expireStaleHolds(db, { date: when.date });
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
          status, paid, channel, created_by, payment_option, online_amount, hold_expires_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, FALSE, $15, $16, $17, $18,
                CASE WHEN $19::int > 0 THEN NOW() + ($19::int * INTERVAL '1 minute') ELSE NULL END)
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
          priceCents / 100,
          // The 20% figure is kept on every online booking, so a guest who
          // chose to pay in studio can still pay a deposit later.
          channel === "online" && paymentOption !== "full" ? amounts.depositCents / 100 : 0,
          client.name,
          client.phone || "-",
          client.email,
          client.notes,
          status,
          channel,
          createdBy,
          paymentOption,
          amounts.onlineCents / 100,
          online ? Math.max(1, Number(holdMinutes) || 30) : 0,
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
  awaiting_payment: ["confirmed", "cancelled"],
  expired: ["confirmed"],
};

/**
 * Applies a change to an existing booking: a new time or therapist, a status
 * change, or a check-in. `policy` says who is asking:
 *   canAccess(studio) - may this caller touch this studio's bookings?
 *   guest             - true for the public /manage flow (cutoff applies)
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
        throw new BookingError(409, `A ${before.status.replace("_", " ")} booking cannot be marked ${changes.status}`);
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
      if (!["pending", "confirmed"].includes(before.status)) {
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

      const therapist = (await getStaff({ date: nextDate }, db)).find((s) => s.id === nextStaff);

      if (!therapist || !qualifiedFor([therapist], before.studio, treatments).length) {
        throw new BookingError(
          400,
          "That therapist does not work at this studio or does not offer this treatment"
        );
      }

      await lockStaff(db, [therapist.id]);
      await expireStaleHolds(db, { date: when.date });
      const day = await getDay(when.date, db);

      if (
        !freeAt(therapist, when.date, t2m(when.time), before.dur, day.bookings, day.blocks, before.ref)
      ) {
        throw new BookingError(409, `${therapist.name} is not free at that time`);
      }
    }

    // A guest's move of an unpaid booking goes back to the studio for
    // confirmation. A booking already paid online stays confirmed.
    const paidOnline = before.amountPaid > 0;
    const finalStatus = guest && moving && !paidOnline ? "pending" : nextStatus;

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
          hold_expires_at = CASE WHEN $2::text = 'awaiting_payment' THEN hold_expires_at ELSE NULL END,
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
 * How much of what was paid online a cancellation gives back, per the
 * owner's refund policy (Business Settings). In cents.
 */
function refundDueOnCancel(booking, now = new Date()) {
  const settings = businessSettings();
  const paidCents = toCents(booking.amountPaid) - toCents(booking.amountRefunded);
  if (paidCents <= 0) return { refundCents: 0, late: false };

  const minutes = minutesUntil(booking.date, booking.time, now);
  const late = minutes < settings.refundWindowHours * 60;

  if (!late || settings.lateCancelRefund === "full") return { refundCents: paidCents, late };
  if (settings.lateCancelRefund === "keep_deposit") {
    const keep = depositCentsFor(toCents(booking.price));
    return { refundCents: Math.max(0, paidCents - keep), late };
  }
  return { refundCents: 0, late };
}

/**
 * Guest cancellation. Allowed until the appointment starts. Returns the
 * refund the policy allows; the caller sends it to Stripe after commit.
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

    // An unpaid online reservation is simply released.
    const nextStatus = booking.status === "awaiting_payment" ? "expired" : "cancelled";

    const updated = await db.query(
      `
      UPDATE bookings
      SET status = $2, cancelled_at = NOW(), updated_at = NOW(), hold_expires_at = NULL,
          cancel_reason = 'Cancelled by the guest online'
      WHERE ref = $1
      RETURNING *
      `,
      [booking.ref, nextStatus]
    );

    const after = await withItems(formatBooking(updated.rows[0]), db);
    const { refundCents, late } = refundDueOnCancel(booking);
    const paidCents = toCents(booking.amountPaid) - toCents(booking.amountRefunded);

    return {
      booking: after,
      refundCents,
      wasAwaitingPayment: booking.status === "awaiting_payment",
      depositForfeited: late && paidCents > refundCents,
      forfeitedCents: Math.max(0, paidCents - refundCents),
    };
  });
}

/**
 * Records a verified online payment and confirms the appointment, exactly
 * once. `payment` comes from a Stripe Checkout Session that the server
 * fetched or received through a signature-checked webhook.
 *
 * Returns { booking, outcome } where outcome is:
 *   "confirmed"     - paid and confirmed (or the deposit recorded)
 *   "duplicate"     - this payment was already recorded
 *   "mismatch"      - amount or currency differs; held as pending for review
 *   "slot_lost"     - the hold expired and the slot was taken; refund it
 *   null            - nothing to do (unknown booking or session)
 */
async function confirmOnlinePayment({ ref, sessionId, amountCents, currency, paymentIntent }) {
  return inTransaction(async (db) => {
    const booking = await getBookingByRef(ref, db, { lock: true });
    if (!booking || booking.stripeSessionId !== sessionId) return { booking: null, outcome: null };

    const seen = await db.query(
      `SELECT 1 FROM booking_payments WHERE kind = 'online' AND reference = $1`,
      [sessionId]
    );
    if (seen.rowCount > 0) return { booking, outcome: "duplicate" };

    const expectedCents =
      booking.paymentOption === "in_store" || booking.onlineAmount === 0
        ? toCents(booking.deposit) // legacy "pay deposit" from Manage booking
        : toCents(booking.onlineAmount);
    const amountOk = amountCents === expectedCents && String(currency).toLowerCase() === "aud";

    // A lapsed hold whose slot has since gone cannot be confirmed.
    let outcome = amountOk ? "confirmed" : "mismatch";
    if (booking.status === "expired") {
      const withLines = await withItems(booking, db);
      const treatments = await loadTreatments(withLines.items.map((i) => i.treatment), db, {
        allowInactive: true,
      });
      const therapist = (await getStaff({ includeInactive: true, date: booking.date }, db)).find(
        (s) => s.id === booking.staffId
      );
      await lockStaff(db, [booking.staffId]);
      await expireStaleHolds(db, { date: booking.date });
      const day = await getDay(booking.date, db);
      const stillFree =
        therapist &&
        qualifiedFor([therapist], booking.studio, treatments).length > 0 &&
        minutesUntil(booking.date, booking.time) > 0 &&
        freeAt(therapist, booking.date, t2m(booking.time), booking.dur, day.bookings, day.blocks, booking.ref);
      if (!stillFree) outcome = "slot_lost";
    } else if (!["awaiting_payment", "pending", "confirmed"].includes(booking.status)) {
      // Cancelled or completed in the meantime: keep the money on record and
      // let staff decide.
      outcome = "slot_lost";
    }

    const paidTotalCents = toCents(booking.amountPaid) + amountCents;
    const paymentStatus =
      paidTotalCents >= toCents(booking.price) ? "paid" : "deposit_paid";

    let nextStatus = booking.status;
    if (outcome === "confirmed") nextStatus = "confirmed";
    else if (outcome === "mismatch" && ["awaiting_payment", "expired"].includes(booking.status)) nextStatus = "pending";

    const updated = await db.query(
      `
      UPDATE bookings
      SET status = $2,
          payment_status = $3,
          amount_paid = $4,
          paid = TRUE,
          paid_online_at = NOW(),
          deposit_paid_at = COALESCE(deposit_paid_at, NOW()),
          stripe_payment_intent = COALESCE($5, stripe_payment_intent),
          hold_expires_at = NULL,
          cancel_reason = CASE WHEN $6 THEN 'Paid after the reservation expired; the slot was taken' ELSE cancel_reason END,
          updated_at = NOW()
      WHERE ref = $1
      RETURNING *
      `,
      [
        booking.ref,
        nextStatus,
        paymentStatus,
        paidTotalCents / 100,
        paymentIntent || null,
        outcome === "slot_lost",
      ]
    );

    await db.query(
      `
      INSERT INTO booking_payments (booking_ref, kind, amount, method, reference, recorded_by)
      VALUES ($1, 'online', $2, 'stripe', $3, 'stripe')
      `,
      [booking.ref, amountCents / 100, sessionId]
    );

    return { booking: await withItems(formatBooking(updated.rows[0]), db), outcome };
  });
}

/** Releases an unpaid online reservation (Stripe session expired or failed). */
async function expireHold(ref, sessionId, reason = "Online payment was not completed") {
  const result = await pool.query(
    `
    UPDATE bookings
    SET status = 'expired', hold_expires_at = NULL, updated_at = NOW(), cancel_reason = $3
    WHERE ref = $1 AND stripe_session_id = $2 AND status = 'awaiting_payment'
    RETURNING *
    `,
    [ref, sessionId, reason]
  );
  return result.rows[0] ? withItems(formatBooking(result.rows[0])) : null;
}

/**
 * Records money taken at the studio (the remaining balance, or part of it).
 * Never more than is still owed.
 */
async function recordStudioPayment(ref, { amount, method, actor }, canAccess = () => true) {
  const cents = toCents(amount);
  const METHODS = ["cash", "card", "eftpos", "other"];

  if (!Number.isInteger(cents) || cents <= 0) {
    throw new BookingError(400, "Enter the amount received");
  }
  if (!METHODS.includes(method)) throw new BookingError(400, "Choose how it was paid");

  return inTransaction(async (db) => {
    const booking = await getBookingByRef(ref, db, { lock: true });
    if (!booking) throw new BookingError(404, "No booking found for that code");
    if (!canAccess(booking.studio)) throw new BookingError(403, "That booking belongs to another studio");
    if (["cancelled", "declined", "expired"].includes(booking.status)) {
      throw new BookingError(409, "This booking is not active");
    }

    const dueCents = toCents(booking.price) - toCents(booking.amountPaid);
    if (dueCents <= 0) throw new BookingError(409, "This booking is already fully paid");
    if (cents > dueCents) {
      throw new BookingError(400, `Only $${(dueCents / 100).toFixed(2)} is still owed`);
    }

    const paidCents = toCents(booking.amountPaid) + cents;
    const full = paidCents >= toCents(booking.price);

    const updated = await db.query(
      `
      UPDATE bookings
      SET amount_paid = $2,
          payment_status = CASE WHEN $3 THEN 'paid' ELSE payment_status END,
          paid = TRUE,
          balance_paid_at = CASE WHEN $3 THEN NOW() ELSE balance_paid_at END,
          balance_method = $4,
          balance_recorded_by = $5,
          updated_at = NOW()
      WHERE ref = $1
      RETURNING *
      `,
      [booking.ref, paidCents / 100, full, method, actor]
    );

    await db.query(
      `INSERT INTO booking_payments (booking_ref, kind, amount, method, recorded_by)
       VALUES ($1, 'in_store', $2, $3, $4)`,
      [booking.ref, cents / 100, method, actor]
    );

    return withItems(formatBooking(updated.rows[0]), db);
  });
}

/**
 * Records a refund total from Stripe (charge.refunded webhook or a refund we
 * just made). Idempotent: stores the running total, not an increment.
 */
async function recordBookingRefund({ paymentIntent, ref, refundedCents, reference = "" }) {
  return inTransaction(async (db) => {
    const found = await db.query(
      `SELECT ref FROM bookings WHERE ($1::text IS NOT NULL AND stripe_payment_intent = $1) OR ref = $2 FOR UPDATE`,
      [paymentIntent || null, ref || ""]
    );
    if (found.rowCount === 0) return null;

    const booking = await getBookingByRef(found.rows[0].ref, db);
    if (toCents(booking.amountRefunded) >= refundedCents) return null;

    const paidCents = toCents(booking.amountPaid);
    const updated = await db.query(
      `
      UPDATE bookings
      SET amount_refunded = $2,
          payment_status = CASE WHEN $2 >= amount_paid THEN 'refunded' ELSE 'partially_refunded' END,
          updated_at = NOW()
      WHERE ref = $1
      RETURNING *
      `,
      [booking.ref, Math.min(refundedCents, paidCents) / 100]
    );

    await db.query(
      `INSERT INTO booking_payments (booking_ref, kind, amount, method, reference, recorded_by)
       VALUES ($1, 'refund', $2, 'stripe', $3, 'stripe')
       ON CONFLICT DO NOTHING`,
      [booking.ref, -(refundedCents - toCents(booking.amountRefunded)) / 100, reference]
    );

    return withItems(formatBooking(updated.rows[0]), db);
  });
}

module.exports = {
  BookingError,
  MAX_TREATMENTS,
  PAYMENT_OPTIONS,
  changeCutoffHours,
  maxDaysAhead,
  parseTreatmentList,
  loadTreatments,
  qualifiedFor,
  qualifiedForTreatment,
  checkWhen,
  amountsFor,
  placeBooking,
  changeBooking,
  cancelAsGuest,
  refundDueOnCancel,
  confirmOnlinePayment,
  expireHold,
  expireStaleHolds,
  recordStudioPayment,
  recordBookingRefund,
  studioByKey,
};
