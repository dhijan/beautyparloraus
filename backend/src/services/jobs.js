// Background housekeeping, every minute:
//
//   * unpaid online booking reservations whose hold ran out are released
//     (their Stripe page is closed first; a payment that already went through
//     is confirmed instead);
//   * unpaid shop checkouts past their time are closed and their stock
//     reservation released;
//   * the location and settings caches are refreshed, so several API
//     containers stay in step.
//
// A Postgres advisory lock makes sure only one API instance runs a pass at a
// time.

const pool = require("../config/db");
const { getStripe } = require("../utils/stripe");
const { loadLocations } = require("./locationService");
const { loadBusinessSettings } = require("./settingsService");
const { formatBooking } = require("../models/bookingModel");

const JOB_LOCK = 727275;
let timer = null;

async function expireBookingHolds() {
  const due = await pool.query(
    `SELECT * FROM bookings WHERE status = 'awaiting_payment' AND hold_expires_at <= NOW() LIMIT 100`
  );
  const stripe = getStripe();
  // Loaded lazily: orderController requires this module's neighbours.
  const { handleBookingSession } = require("../controllers/orderController");
  const { expireHold } = require("./bookingService");

  for (const row of due.rows) {
    const booking = formatBooking(row);
    if (stripe && booking.stripeSessionId) {
      try {
        const session = await stripe.checkout.sessions.retrieve(booking.stripeSessionId);
        if (session.payment_status === "paid") {
          await handleBookingSession(session);
          continue;
        }
        if (session.status === "open") await stripe.checkout.sessions.expire(booking.stripeSessionId);
      } catch (error) {
        console.warn(`Could not check booking payment ${booking.ref}:`, error.message);
      }
    }
    await expireHold(booking.ref, booking.stripeSessionId, "Online payment was not completed in time");
  }

  // Holds created without a Stripe session (payment page never opened).
  await pool.query(
    `UPDATE bookings SET status = 'expired', hold_expires_at = NULL, updated_at = NOW(),
            cancel_reason = 'Online payment was not completed in time'
     WHERE status = 'awaiting_payment' AND hold_expires_at <= NOW() AND stripe_session_id IS NULL`
  );
  return due.rowCount;
}

async function runOnce() {
  const client = await pool.connect();
  let locked = false;
  try {
    const got = await client.query(`SELECT pg_try_advisory_lock($1) AS ok`, [JOB_LOCK]);
    locked = got.rows[0].ok;
    if (!locked) return;

    await loadLocations();
    await loadBusinessSettings();
    await expireBookingHolds();
    const { expireStaleCheckouts } = require("../controllers/orderController");
    await expireStaleCheckouts();
  } catch (error) {
    console.error("Background job failed:", error.message);
  } finally {
    if (locked) await client.query(`SELECT pg_advisory_unlock($1)`, [JOB_LOCK]).catch(() => {});
    client.release();
  }
}

function startJobs(intervalMs = Number(process.env.JOB_INTERVAL_MS || 60000)) {
  if (timer) return;
  timer = setInterval(runOnce, intervalMs);
  timer.unref();
  setTimeout(runOnce, 5000).unref();
}

function stopJobs() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { startJobs, stopJobs, runOnce, expireBookingHolds };
