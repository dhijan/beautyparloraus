// Public booking flow: browse the menu, find a slot, book it, pay a deposit,
// then move or cancel it with the reference code.

const { STUDIOS } = require("../db/salon-data");
const {
  getBookingByRef,
  getDay,
  getStaff,
  getTreatments,
  withItems,
} = require("../models/bookingModel");
const {
  REF_RE,
  addDays,
  isRealDate,
  minutesUntil,
  slotsFor,
  sydneyNow,
  HOLDS_CHAIR,
} = require("../utils/schedule");
const {
  BookingError,
  MAX_TREATMENTS,
  cancelAsGuest,
  changeBooking,
  changeCutoffHours,
  loadTreatments,
  maxDaysAhead,
  parseTreatmentList,
  placeBooking,
  qualifiedFor,
} = require("../services/bookingService");
const { notifyBooking } = require("../utils/bookingEmails");
const { getStripe, stripeEnabled, toCents, siteUrl } = require("../utils/stripe");
const pool = require("../config/db");

const STUDIO_KEYS = STUDIOS.map((s) => s.k);

function sendError(res, next, error) {
  if (error instanceof BookingError) {
    return res.status(error.status).json({ error: error.message });
  }
  return next(error);
}

/** The guest sees enough to recognise their details, not enough to harvest them. */
function maskPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 3 ? `•••• ••• ${digits.slice(-3)}` : "";
}

function maskEmail(email) {
  const [user, domain] = String(email || "").split("@");
  return user && domain ? `${user.slice(0, 1)}•••@${domain}` : "";
}

function publicBooking(booking) {
  return {
    ref: booking.ref,
    studio: booking.studio,
    treatment: booking.treatment,
    staffId: booking.staffId,
    date: booking.date,
    time: booking.time,
    dur: booking.dur,
    price: booking.price,
    deposit: booking.deposit,
    name: booking.name,
    phone: maskPhone(booking.phone),
    email: maskEmail(booking.email),
    notes: "",
    status: booking.status,
    paid: booking.paid,
    channel: booking.channel,
    createdAt: booking.createdAt,
    items: booking.items,
  };
}

/** What the guest may still do online, given the studio's change policy. */
function policyFor(booking) {
  const minutes = minutesUntil(booking.date, booking.time);
  const cutoff = changeCutoffHours();
  const live = HOLDS_CHAIR.has(booking.status) && minutes > 0;

  return {
    cutoffHours: cutoff,
    canReschedule: live && minutes >= cutoff * 60,
    canCancel: live,
    depositAtRisk: live && booking.paid && minutes < cutoff * 60,
    canPayDeposit:
      live && !booking.paid && booking.deposit > 0 && booking.channel === "online" && stripeEnabled(),
  };
}

async function getConfig(req, res, next) {
  try {
    const [treatments, staff] = await Promise.all([
      getTreatments({ activeOnly: true }),
      getStaff(),
    ]);

    // Categories are the menu's own labels, in menu order — no second list to
    // keep in step when a treatment is added.
    const categories = [];
    treatments.forEach((t) => {
      if (!categories.includes(t.label)) categories.push(t.label);
    });

    res.json({
      studios: STUDIOS,
      treatments,
      categories,
      // Enough for the client to show who is qualified before a date is picked.
      staff: staff.map((s) => ({
        id: s.id,
        name: s.name,
        role: s.role,
        studio: s.studio,
        cats: s.cats,
      })),
      policy: {
        today: sydneyNow().date,
        timezone: process.env.TZ,
        maxDaysAhead: maxDaysAhead(),
        cutoffHours: changeCutoffHours(),
        maxTreatments: MAX_TREATMENTS,
        onlineDeposits: stripeEnabled(),
      },
    });
  } catch (error) {
    next(error);
  }
}

function checkSlotDate(date) {
  if (!isRealDate(date)) throw new BookingError(400, "date must be yyyy-mm-dd");
  const today = sydneyNow().date;
  if (date < today || date > addDays(today, maxDaysAhead())) {
    throw new BookingError(400, "That date is outside the booking window");
  }
}

async function getSlots(req, res, next) {
  try {
    const { studio, date, staff: staffId } = req.query;

    if (!STUDIO_KEYS.includes(studio)) {
      throw new BookingError(400, "Choose a studio");
    }
    checkSlotDate(date);

    const treatments = await loadTreatments(
      parseTreatmentList(req.query.treatments || req.query.treatment),
      pool
    );
    const dur = treatments.reduce((n, t) => n + t.dur, 0);

    const [allStaff, day] = await Promise.all([getStaff(), getDay(date)]);
    const qualified = qualifiedFor(allStaff, studio, treatments);

    const inPlay =
      staffId && staffId !== "any" ? qualified.filter((s) => s.id === staffId) : qualified;

    res.json({
      treatments,
      dur,
      staff: qualified.map((s) => ({
        id: s.id,
        name: s.name,
        role: s.role,
        studio: s.studio,
      })),
      slots: slotsFor({
        pool: inPlay,
        date,
        dur,
        bookings: day.bookings,
        blocks: day.blocks,
      }),
    });
  } catch (error) {
    sendError(res, next, error);
  }
}

async function createBooking(req, res, next) {
  try {
    const body = req.body || {};

    if (!String(body.phone || "").trim()) {
      return res.status(400).json({ error: "Enter your mobile number" });
    }

    // `paid` from the browser is ignored: a deposit only counts once Stripe
    // confirms it through the webhook.
    const booking = await placeBooking({
      studio: body.studio,
      treatments: body.treatments || body.treatment,
      staffId: body.staffId || "any",
      date: body.date,
      time: body.time,
      name: body.name,
      phone: body.phone,
      email: body.email,
      notes: body.notes,
      status: "pending",
      channel: "online",
      requireEmail: true,
    });

    notifyBooking("received", booking);

    res.status(201).json({ ...publicBooking(booking), policy: policyFor(booking) });
  } catch (error) {
    sendError(res, next, error);
  }
}

async function findByRef(ref) {
  const code = String(ref || "").trim().toUpperCase();
  if (!REF_RE.test(code)) return null;
  const booking = await getBookingByRef(code);
  return booking ? withItems(booking) : null;
}

async function lookupBooking(req, res, next) {
  try {
    const booking = await findByRef(req.params.ref);

    if (!booking) {
      return res.status(404).json({ error: "No booking found for that code" });
    }

    const [treatments, staff] = await Promise.all([getTreatments(), getStaff({ includeInactive: true })]);

    const therapist = staff.find((s) => s.id === booking.staffId) || null;
    const studio = STUDIOS.find((s) => s.k === booking.studio) || null;

    res.json({
      booking: publicBooking(booking),
      treatment: treatments.find((t) => t.number === booking.treatment) || null,
      therapist: therapist && { id: therapist.id, name: therapist.name },
      studio,
      policy: policyFor(booking),
    });
  } catch (error) {
    next(error);
  }
}

/** Slots the guest could move an existing appointment into. */
async function getMoveSlots(req, res, next) {
  try {
    const booking = await findByRef(req.params.ref);

    if (!booking) {
      return res.status(404).json({ error: "No booking found for that code" });
    }

    const date = req.query.date ? String(req.query.date) : booking.date;
    checkSlotDate(date);

    const [allStaff, day] = await Promise.all([getStaff(), getDay(date)]);
    const therapist = allStaff.filter((s) => s.id === booking.staffId);

    res.json({
      date,
      slots: slotsFor({
        pool: therapist,
        date,
        dur: booking.dur,
        bookings: day.bookings,
        blocks: day.blocks,
        ignoreRef: booking.ref,
      }),
    });
  } catch (error) {
    sendError(res, next, error);
  }
}

async function moveBooking(req, res, next) {
  try {
    const { date, time } = req.body || {};

    if (!date || !time) {
      return res.status(400).json({ error: "date and time are required" });
    }

    const code = String(req.params.ref || "").trim().toUpperCase();
    if (!REF_RE.test(code)) {
      return res.status(404).json({ error: "No booking found for that code" });
    }

    const { after, moved } = await changeBooking(code, { date, time }, { guest: true });

    if (moved) notifyBooking("moved", after);

    res.json({ ...publicBooking(after), policy: policyFor(after) });
  } catch (error) {
    sendError(res, next, error);
  }
}

async function cancelBooking(req, res, next) {
  try {
    const code = String(req.params.ref || "").trim().toUpperCase();
    if (!REF_RE.test(code)) {
      return res.status(404).json({ error: "No active booking found for that code" });
    }

    const { booking, depositForfeited } = await cancelAsGuest(code);

    notifyBooking("cancelled", booking);

    res.json({ ...publicBooking(booking), depositForfeited, policy: policyFor(booking) });
  } catch (error) {
    sendError(res, next, error);
  }
}

/**
 * Starts a Stripe Checkout for the booking's deposit. The booking is only
 * marked paid when the signed webhook arrives (see orderController).
 */
async function startDepositCheckout(req, res, next) {
  try {
    const stripe = getStripe();

    if (!stripe) {
      return res.status(503).json({ error: "Online deposits are not available. Pay in studio." });
    }

    const booking = await findByRef(req.params.ref);

    if (!booking) {
      return res.status(404).json({ error: "No booking found for that code" });
    }

    if (!policyFor(booking).canPayDeposit) {
      return res.status(409).json({ error: "This booking does not need a deposit payment" });
    }

    const studio = STUDIOS.find((s) => s.k === booking.studio);
    const base = siteUrl();

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      currency: "aud",
      customer_email: booking.email || undefined,
      client_reference_id: booking.ref,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "aud",
            unit_amount: toCents(booking.deposit),
            product_data: {
              name: `Booking deposit ${booking.ref}`,
              description: `${booking.items.map((i) => i.title).join(", ")} at ${
                studio ? studio.short : "Brow Beauty Hub"
              }`,
            },
          },
        },
      ],
      metadata: { kind: "booking_deposit", bookingRef: booking.ref },
      payment_intent_data: { metadata: { kind: "booking_deposit", bookingRef: booking.ref } },
      // Checkout links expire; 30 minutes is Stripe's minimum.
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      success_url: `${base}/manage?ref=${encodeURIComponent(booking.ref)}&deposit=success`,
      cancel_url: `${base}/manage?ref=${encodeURIComponent(booking.ref)}&deposit=cancelled`,
    });

    await pool.query(`UPDATE bookings SET stripe_session_id = $2 WHERE ref = $1`, [
      booking.ref,
      session.id,
    ]);

    res.json({ url: session.url });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getConfig,
  getSlots,
  createBooking,
  lookupBooking,
  getMoveSlots,
  moveBooking,
  cancelBooking,
  startDepositCheckout,
  maskPhone,
  maskEmail,
};
