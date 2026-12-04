// Public booking flow: browse the menu, find a slot, book it and pay online
// (in full or a 20% deposit), then move or cancel it with the reference code.

const { studios, studioByKey, publicStudio, isStudio } = require("../services/locationService");
const { businessSettings } = require("../services/settingsService");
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
  toCents,
  DEPOSIT_PERCENT,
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
  expireHold,
  recordBookingRefund,
} = require("../services/bookingService");
const { notifyBooking } = require("../utils/bookingEmails");
const { getStripe, stripeEnabled, siteUrl } = require("../utils/stripe");
const pool = require("../config/db");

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
    paymentOption: booking.paymentOption,
    paymentStatus: booking.paymentStatus,
    amountPaid: booking.amountPaid,
    amountRefunded: booking.amountRefunded,
    onlineAmount: booking.onlineAmount,
    balanceDue: booking.balanceDue,
    holdExpiresAt: booking.status === "awaiting_payment" ? booking.holdExpiresAt : null,
    channel: booking.channel,
    createdAt: booking.createdAt,
    items: booking.items,
  };
}

/** Which ways of paying guests are offered right now. */
function paymentChoices() {
  const s = businessSettings();
  const online = stripeEnabled();
  const choices = [];
  if (online && s.allowFullPayment) choices.push("full");
  if (online && s.allowDeposit) choices.push("deposit");
  if (!online || s.allowPayInStore) choices.push("in_store");
  return choices;
}

/** What the guest may still do online, given the studio's change policy. */
function policyFor(booking) {
  const minutes = minutesUntil(booking.date, booking.time);
  const cutoff = changeCutoffHours();
  const settings = businessSettings();
  const live = ["pending", "confirmed"].includes(booking.status) && minutes > 0;
  const paidOnline = booking.amountPaid - booking.amountRefunded > 0;
  const holdOpen =
    booking.status === "awaiting_payment" &&
    booking.holdExpiresAt &&
    new Date(booking.holdExpiresAt).getTime() > Date.now();

  return {
    cutoffHours: cutoff,
    refundWindowHours: settings.refundWindowHours,
    lateCancelRefund: settings.lateCancelRefund,
    canReschedule: live && minutes >= cutoff * 60,
    canCancel: live || Boolean(holdOpen),
    depositAtRisk:
      live && paidOnline && minutes < settings.refundWindowHours * 60 && settings.lateCancelRefund !== "full",
    canPayDeposit:
      live &&
      booking.paymentStatus === "unpaid" &&
      booking.deposit > 0 &&
      booking.channel === "online" &&
      stripeEnabled(),
    canResumePayment: Boolean(holdOpen) && stripeEnabled(),
  };
}

async function getConfig(req, res, next) {
  try {
    const [treatments, staff, cats] = await Promise.all([
      getTreatments({ activeOnly: true }),
      getStaff(),
      pool.query(
        `SELECT id, name, description, image_url, display_order FROM categories
         WHERE kind = 'service' AND is_active = TRUE AND archived_at IS NULL
         ORDER BY display_order, name`
      ),
    ]);

    // Only categories that have something bookable in them, in menu order.
    const used = new Set(treatments.map((t) => t.categoryId));
    const categoryRecords = cats.rows
      .filter((c) => used.has(c.id))
      .map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        imageUrl: c.image_url,
      }));
    const categories = categoryRecords.map((c) => c.name);
    treatments.forEach((t) => {
      if (!categories.includes(t.label)) categories.push(t.label);
    });

    const settings = businessSettings();

    res.json({
      studios: studios().map(publicStudio),
      treatments,
      categories,
      categoryRecords,
      // Enough for the client to show who is qualified before a date is picked.
      staff: staff.map((s) => ({
        id: s.id,
        name: s.name,
        role: s.role,
        studio: s.studio,
        cats: s.cats,
        categoryIds: s.categoryIds,
      })),
      policy: {
        today: sydneyNow().date,
        timezone: process.env.TZ,
        maxDaysAhead: maxDaysAhead(),
        cutoffHours: changeCutoffHours(),
        maxTreatments: MAX_TREATMENTS,
        onlineDeposits: stripeEnabled() && settings.allowDeposit,
        onlinePayments: stripeEnabled(),
        paymentOptions: paymentChoices(),
        depositPercent: DEPOSIT_PERCENT,
        holdMinutes: settings.bookingHoldMinutes,
        refundWindowHours: settings.refundWindowHours,
        lateCancelRefund: settings.lateCancelRefund,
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

    if (!isStudio(studio)) {
      throw new BookingError(400, "Choose a studio");
    }
    checkSlotDate(date);

    const treatments = await loadTreatments(
      parseTreatmentList(req.query.treatments || req.query.treatment),
      pool,
      { studio }
    );
    const dur = treatments.reduce((n, t) => n + t.dur, 0);

    const [allStaff, day] = await Promise.all([getStaff({ date }), getDay(date)]);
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

/**
 * A Stripe Checkout Session for a booking's online payment. The amount is the
 * stored online_amount (or the deposit for an older booking), computed on
 * the server from database prices.
 */
async function createBookingCheckout(booking, { kind, amountCents, expiresMinutes }) {
  const stripe = getStripe();
  const studio = studioByKey(booking.studio);
  const base = siteUrl();
  const label =
    kind === "full"
      ? "Appointment payment"
      : `${DEPOSIT_PERCENT}% booking deposit`;

  // Stripe requires 30 minutes to 24 hours. A shorter hold is enforced by the
  // background job, which closes the session when the hold runs out.
  const minutes = Math.min(24 * 60, Math.max(30, Number(expiresMinutes) || 30));

  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      currency: "aud",
      customer_email: booking.email || undefined,
      client_reference_id: booking.ref,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "aud",
            unit_amount: amountCents,
            product_data: {
              name: `${label} · ${booking.ref}`,
              description: `${booking.items.map((i) => i.title).join(", ")} at ${
                studio ? studio.short : "Brow Beauty Hub"
              } on ${booking.date} ${booking.time}`.slice(0, 500),
            },
          },
        },
      ],
      metadata: { kind: "booking_payment", bookingRef: booking.ref, option: kind },
      payment_intent_data: {
        description: `Brow Beauty Hub booking ${booking.ref}`,
        metadata: { kind: "booking_payment", bookingRef: booking.ref, option: kind },
      },
      ...(process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION
        ? { payment_method_configuration: process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION }
        : {}),
      expires_at: Math.floor(Date.now() / 1000) + minutes * 60,
      success_url: `${base}/manage?ref=${encodeURIComponent(booking.ref)}&payment=success`,
      cancel_url: `${base}/manage?ref=${encodeURIComponent(booking.ref)}&payment=cancelled`,
    },
    { idempotencyKey: `booking-${booking.ref}-${kind}-${amountCents}` }
  );

  await pool.query(`UPDATE bookings SET stripe_session_id = $2 WHERE ref = $1`, [
    booking.ref,
    session.id,
  ]);

  return session;
}

async function createBooking(req, res, next) {
  try {
    const body = req.body || {};

    if (!String(body.phone || "").trim()) {
      return res.status(400).json({ error: "Enter your mobile number" });
    }

    const choices = paymentChoices();
    // Older clients did not send a payment option.
    const paymentOption = body.paymentOption || (choices.includes("in_store") ? "in_store" : choices[0]);

    if (!choices.includes(paymentOption)) {
      return res.status(400).json({ error: "That payment option is not available" });
    }

    // Anything the browser says about payment (paid, amount, deposit) is
    // ignored. The amount comes from the database and is only recorded once
    // Stripe confirms it.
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
      paymentOption,
    });

    if (paymentOption === "in_store") {
      notifyBooking("received", booking);
      return res.status(201).json({ ...publicBooking(booking), policy: policyFor(booking) });
    }

    let session;
    try {
      session = await createBookingCheckout(booking, {
        kind: paymentOption,
        amountCents: toCents(booking.onlineAmount),
        expiresMinutes: businessSettings().bookingHoldMinutes,
      });
    } catch (stripeError) {
      console.error("Booking checkout could not be created:", stripeError.message);
      await pool.query(
        `UPDATE bookings SET status = 'expired', hold_expires_at = NULL, updated_at = NOW(),
                cancel_reason = 'Payment page could not be opened'
         WHERE ref = $1 AND status = 'awaiting_payment'`,
        [booking.ref]
      );
      return res.status(502).json({
        error: "We could not open the payment page, so the time was not held. Please try again.",
      });
    }

    res.status(201).json({
      ...publicBooking(booking),
      policy: policyFor(booking),
      checkoutUrl: session.url,
    });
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

/**
 * If the guest is back from Stripe before the webhook arrived, ask Stripe
 * directly. Stripe's answer, fetched by the server with the secret key, is as
 * trustworthy as the signed webhook; the browser's word is never used.
 */
async function syncFromStripe(booking) {
  const stripe = getStripe();
  if (!stripe || !booking.stripeSessionId) return booking;
  if (!["awaiting_payment", "expired", "pending"].includes(booking.status)) return booking;
  if (booking.paymentStatus !== "unpaid") return booking;

  try {
    const session = await stripe.checkout.sessions.retrieve(booking.stripeSessionId);
    if (session.payment_status === "paid") {
      const { handleBookingSession } = require("./orderController");
      await handleBookingSession(session);
      return findByRef(booking.ref);
    }
  } catch (error) {
    console.warn("Booking payment check failed:", error.message);
  }
  return booking;
}

async function lookupBooking(req, res, next) {
  try {
    let booking = await findByRef(req.params.ref);

    if (!booking) {
      return res.status(404).json({ error: "No booking found for that code" });
    }

    if (req.query.check === "1") booking = await syncFromStripe(booking);

    const [treatments, staff] = await Promise.all([getTreatments(), getStaff({ includeInactive: true })]);

    const therapist = staff.find((s) => s.id === booking.staffId) || null;
    const studio = publicStudio(studioByKey(booking.studio));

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

    const [allStaff, day] = await Promise.all([getStaff({ date }), getDay(date)]);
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

/** Refunds part or all of a booking's online payment through Stripe. */
async function refundBookingPayment(booking, refundCents, reason) {
  const stripe = getStripe();
  if (!stripe || refundCents <= 0 || !booking.stripePaymentIntent) return null;

  const already = toCents(booking.amountRefunded);
  const refund = await stripe.refunds.create(
    {
      payment_intent: booking.stripePaymentIntent,
      amount: refundCents,
      reason: "requested_by_customer",
      metadata: { bookingRef: booking.ref, reason: String(reason).slice(0, 200) },
    },
    { idempotencyKey: `booking-refund-${booking.ref}-${already}-${refundCents}` }
  );

  if (refund.status === "failed" || refund.status === "canceled") {
    throw new Error("Stripe could not process the refund");
  }

  return recordBookingRefund({
    paymentIntent: booking.stripePaymentIntent,
    ref: booking.ref,
    refundedCents: already + refundCents,
    reference: refund.id,
  });
}

async function cancelBooking(req, res, next) {
  try {
    const code = String(req.params.ref || "").trim().toUpperCase();
    if (!REF_RE.test(code)) {
      return res.status(404).json({ error: "No active booking found for that code" });
    }

    const result = await cancelAsGuest(code);
    let booking = result.booking;
    let refundError = null;

    // Close an open payment page so it can no longer be paid.
    if (result.wasAwaitingPayment && booking.stripeSessionId) {
      await getStripe()?.checkout.sessions.expire(booking.stripeSessionId).catch(() => {});
    }

    if (result.refundCents > 0) {
      try {
        booking = (await refundBookingPayment(booking, result.refundCents, "Guest cancelled")) || booking;
      } catch (error) {
        refundError = error.message;
        console.error(`Refund for ${booking.ref} failed:`, error.message);
      }
    }

    if (!result.wasAwaitingPayment) {
      notifyBooking("cancelled", booking, {
        refundCents: refundError ? 0 : result.refundCents,
        forfeitedCents: result.forfeitedCents,
      });
    }

    res.json({
      ...publicBooking(booking),
      depositForfeited: result.depositForfeited,
      refunded: refundError ? 0 : result.refundCents / 100,
      refundPending: Boolean(refundError),
      policy: policyFor(booking),
    });
  } catch (error) {
    sendError(res, next, error);
  }
}

/**
 * Pay online for an existing booking: resume an open reservation's payment
 * page, or pay a deposit on a booking made to pay in studio.
 */
async function startDepositCheckout(req, res, next) {
  try {
    if (!getStripe()) {
      return res.status(503).json({ error: "Online payments are not available. Pay in studio." });
    }

    const booking = await findByRef(req.params.ref);

    if (!booking) {
      return res.status(404).json({ error: "No booking found for that code" });
    }

    const policy = policyFor(booking);

    if (policy.canResumePayment) {
      const stripe = getStripe();
      try {
        const session = await stripe.checkout.sessions.retrieve(booking.stripeSessionId);
        if (session.status === "open" && session.url) return res.json({ url: session.url });
      } catch (error) {
        console.warn("Could not reopen the booking checkout:", error.message);
      }
      return res.status(409).json({ error: "That payment page has closed. Please book again." });
    }

    if (!policy.canPayDeposit) {
      return res.status(409).json({ error: "This booking does not need a deposit payment" });
    }

    const session = await createBookingCheckout(booking, {
      kind: "deposit",
      amountCents: toCents(booking.deposit),
      expiresMinutes: 30,
    });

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
  refundBookingPayment,
  expireHold,
  maskPhone,
  maskEmail,
  HOLDS_CHAIR,
};
