// Owner-editable booking and refund policies (business_settings, one row),
// cached in memory like the location list.

const pool = require("../config/db");

function envDefaults() {
  const cutoff = Number(process.env.BOOKING_CHANGE_CUTOFF_HOURS ?? 24);
  return {
    bookingHoldMinutes: 30,
    bookingChangeCutoffHours: Number.isFinite(cutoff) ? cutoff : 24,
    bookingMaxDaysAhead: Number(process.env.BOOKING_MAX_DAYS_AHEAD || 90),
    allowPayInStore: false,
    allowFullPayment: true,
    allowDeposit: true,
    refundWindowHours: Number.isFinite(cutoff) ? cutoff : 24,
    lateCancelRefund: "none",
    updatedAt: null,
    updatedBy: "",
  };
}

let cache = envDefaults();

function formatSettings(row) {
  return {
    bookingHoldMinutes: row.booking_hold_minutes,
    bookingChangeCutoffHours: row.booking_change_cutoff_hours,
    bookingMaxDaysAhead: row.booking_max_days_ahead,
    allowPayInStore: row.allow_pay_in_store,
    allowFullPayment: row.allow_full_payment,
    allowDeposit: row.allow_deposit,
    refundWindowHours: row.refund_window_hours,
    lateCancelRefund: row.late_cancel_refund,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

async function loadBusinessSettings(db = pool) {
  try {
    const result = await db.query(`SELECT * FROM business_settings WHERE id = 1`);
    if (result.rows[0]) cache = formatSettings(result.rows[0]);
  } catch (error) {
    if (error.code !== "42P01") throw error;
  }
  return cache;
}

const businessSettings = () => cache;

class SettingsError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

function intBetween(value, min, max, label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new SettingsError(`${label} must be a whole number from ${min} to ${max}`);
  }
  return n;
}

async function updateBusinessSettings(input, actor) {
  const current = await loadBusinessSettings();
  const next = { ...current };

  if (input.bookingHoldMinutes !== undefined)
    next.bookingHoldMinutes = intBetween(input.bookingHoldMinutes, 10, 240, "Reservation time");
  if (input.bookingChangeCutoffHours !== undefined)
    next.bookingChangeCutoffHours = intBetween(input.bookingChangeCutoffHours, 0, 336, "Reschedule cut-off");
  if (input.bookingMaxDaysAhead !== undefined)
    next.bookingMaxDaysAhead = intBetween(input.bookingMaxDaysAhead, 1, 365, "Booking window");
  if (input.refundWindowHours !== undefined)
    next.refundWindowHours = intBetween(input.refundWindowHours, 0, 336, "Refund window");
  for (const key of ["allowPayInStore", "allowFullPayment", "allowDeposit"]) {
    if (input[key] !== undefined) next[key] = Boolean(input[key]);
  }
  if (input.lateCancelRefund !== undefined) {
    if (!["none", "keep_deposit", "full"].includes(input.lateCancelRefund)) {
      throw new SettingsError("Choose what happens to late cancellations");
    }
    next.lateCancelRefund = input.lateCancelRefund;
  }
  if (!next.allowPayInStore && !next.allowFullPayment && !next.allowDeposit) {
    throw new SettingsError("Leave at least one way for guests to pay");
  }

  const result = await pool.query(
    `
    UPDATE business_settings
    SET booking_hold_minutes = $1, booking_change_cutoff_hours = $2, booking_max_days_ahead = $3,
        allow_pay_in_store = $4, allow_full_payment = $5, allow_deposit = $6,
        refund_window_hours = $7, late_cancel_refund = $8, updated_at = NOW(), updated_by = $9
    WHERE id = 1
    RETURNING *
    `,
    [
      next.bookingHoldMinutes,
      next.bookingChangeCutoffHours,
      next.bookingMaxDaysAhead,
      next.allowPayInStore,
      next.allowFullPayment,
      next.allowDeposit,
      next.refundWindowHours,
      next.lateCancelRefund,
      actor,
    ]
  );

  cache = formatSettings(result.rows[0]);
  return { before: current, after: cache };
}

module.exports = {
  loadBusinessSettings,
  businessSettings,
  updateBusinessSettings,
  SettingsError,
};
