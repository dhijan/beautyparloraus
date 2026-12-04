// Row loading and shaping for the studio schedule. Controllers stay thin and
// both the public flow and the admin console read the same shapes.

const pool = require("../config/db");
const { applyShifts, fromSqlDate, fromSqlTime } = require("../utils/schedule");

function formatTreatment(row) {
  return {
    number: row.number,
    // The category's current name. Kept for display and older callers; the
    // stable link is categoryId.
    label: row.category_name || row.label,
    categoryId: row.category_id ?? null,
    title: row.title,
    dur: row.dur,
    price: Number(row.price),
    description: row.description,
    imageUrl: row.image_url || row.category_image || "",
    displayOrder: row.display_order ?? 0,
    // Location keys this treatment is offered at. Empty = every location.
    locations: Array.isArray(row.locations) ? row.locations : [],
    isActive: row.is_active,
    archived: Boolean(row.archived_at),
  };
}

function formatStaff(row) {
  const categoryIds = Array.isArray(row.category_ids) ? row.category_ids.map(Number) : [];
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    studio: row.studio,
    categoryIds,
    // Category names, for display. Derived from categoryIds when available.
    cats: Array.isArray(row.category_names) ? row.category_names : row.cats || [],
    hours: row.hours || {},
    isActive: row.is_active,
  };
}

function formatBooking(row) {
  return {
    ref: row.ref,
    studio: row.studio,
    treatment: row.treatment_number,
    staffId: row.staff_id,
    date: fromSqlDate(row.booking_date),
    time: fromSqlTime(row.booking_time),
    dur: row.dur,
    price: Number(row.price),
    deposit: Number(row.deposit),
    name: row.client_name,
    phone: row.client_phone,
    email: row.client_email,
    notes: row.notes,
    status: row.status,
    paid: row.paid,
    channel: row.channel,
    paymentOption: row.payment_option || "in_store",
    paymentStatus: row.payment_status || (row.paid ? "deposit_paid" : "unpaid"),
    amountPaid: Number(row.amount_paid || 0),
    amountRefunded: Number(row.amount_refunded || 0),
    onlineAmount: Number(row.online_amount || 0),
    // What is still owed at the studio.
    balanceDue: Math.max(
      0,
      Math.round(Number(row.price) * 100) - Math.round(Number(row.amount_paid || 0) * 100)
    ) / 100,
    holdExpiresAt: row.hold_expires_at || null,
    balancePaidAt: row.balance_paid_at || null,
    balanceMethod: row.balance_method || "",
    stripeSessionId: row.stripe_session_id || null,
    stripePaymentIntent: row.stripe_payment_intent || null,
    cancelReason: row.cancel_reason || "",
    checkedInAt: row.checked_in_at || null,
    createdAt: row.created_at,
    // Filled in by withItems(); a single-treatment booking has one item.
    items: [],
  };
}

function formatItem(row) {
  return {
    treatment: row.treatment_number,
    title: row.title,
    dur: row.dur,
    price: Number(row.price),
  };
}

/**
 * Attaches the treatment lines to each booking. Bookings made before
 * multi-treatment support have no rows in booking_items, so they get one line
 * built from the booking itself.
 */
async function withItems(bookings, db = pool) {
  const list = Array.isArray(bookings) ? bookings : [bookings];
  if (list.length === 0) return bookings;

  const result = await db.query(
    `
    SELECT * FROM booking_items
    WHERE booking_ref = ANY($1)
    ORDER BY booking_ref, position
    `,
    [list.map((b) => b.ref)]
  );

  const legacy = list.filter((b) => !result.rows.some((r) => r.booking_ref === b.ref));
  const titles = legacy.length
    ? await db.query(`SELECT number, title FROM treatments WHERE number = ANY($1)`, [
        legacy.map((b) => b.treatment),
      ])
    : { rows: [] };
  const titleOf = Object.fromEntries(titles.rows.map((r) => [r.number, r.title]));

  for (const booking of list) {
    const rows = result.rows.filter((r) => r.booking_ref === booking.ref);
    booking.items = rows.length
      ? rows.map(formatItem)
      : [
          {
            treatment: booking.treatment,
            title: titleOf[booking.treatment] || "Treatment",
            dur: booking.dur,
            price: booking.price,
          },
        ];
  }

  return bookings;
}

function formatBlock(row) {
  return {
    id: row.id,
    studio: row.studio,
    staffId: row.staff_id,
    date: fromSqlDate(row.block_date),
    from: fromSqlTime(row.from_time),
    to: fromSqlTime(row.to_time),
    reason: row.reason,
  };
}

const TREATMENT_SELECT = `
  SELECT t.*, c.name AS category_name, c.image_url AS category_image,
         c.display_order AS category_order, c.is_active AS category_active
  FROM treatments t
  LEFT JOIN categories c ON c.id = t.category_id
`;

/**
 * The menu. activeOnly = what guests can book: active, not archived, and in
 * an active category.
 */
async function getTreatments({ activeOnly = false, includeArchived = false } = {}, db = pool) {
  const result = await db.query(
    `
    ${TREATMENT_SELECT}
    WHERE (${activeOnly ? "t.is_active = TRUE AND t.archived_at IS NULL AND COALESCE(c.is_active, TRUE) AND c.archived_at IS NULL" : "TRUE"})
      AND ($1::boolean OR t.archived_at IS NULL)
    ORDER BY COALESCE(c.display_order, 999), t.display_order, t.number
    `,
    [includeArchived]
  );

  return result.rows.map(formatTreatment);
}

async function getTreatment(number, db = pool) {
  const result = await db.query(`${TREATMENT_SELECT} WHERE t.number = $1`, [String(number)]);
  return result.rows[0] ? formatTreatment(result.rows[0]) : null;
}

function formatShift(row) {
  return {
    id: row.id,
    staffId: row.staff_id,
    date: fromSqlDate(row.shift_date),
    studio: row.studio,
    from: fromSqlTime(row.from_time),
    to: fromSqlTime(row.to_time),
  };
}

/**
 * The roster. Pass `date` and any day assignment for that date replaces the
 * therapist's home studio and weekly hours, so availability, the diary and
 * every booking path see the cover without knowing the shift table exists.
 * With a date the studio filter runs after the override, or a visiting
 * therapist would be filtered out of the studio they are visiting.
 */
async function getStaff({ studio, includeInactive = false, date } = {}, db = pool) {
  const scope = studio && studio !== "all" ? studio : null;
  const staff = await loadStaff(date ? null : scope, includeInactive, db);
  if (!date) return staff;

  const shifts = await db.query(`SELECT * FROM staff_shifts WHERE shift_date = $1`, [date]);
  return applyShifts(staff, shifts.rows.map(formatShift), date, scope);
}

async function loadStaff(studio, includeInactive, db) {
  const result = await db.query(
    `
    SELECT s.*,
           (SELECT COALESCE(json_agg(c.name ORDER BY c.display_order), '[]'::json)
            FROM categories c
            WHERE c.kind = 'service' AND s.category_ids @> to_jsonb(c.id)) AS category_names
    FROM staff s
    WHERE ($2::boolean OR s.is_active = TRUE)
      AND ($1::text IS NULL OR s.studio = $1)
    ORDER BY s.id ASC
    `,
    [studio, includeInactive]
  );

  return result.rows.map(formatStaff);
}

/**
 * Appointments and closures for one day — everything availability depends on.
 * Pass a transaction client to read inside the same transaction as a write.
 */
async function getDay(date, db = pool) {
  const [bookings, blocks] = await Promise.all([
    db.query(`SELECT * FROM bookings WHERE booking_date = $1`, [date]),
    db.query(`SELECT * FROM blocks WHERE block_date = $1`, [date]),
  ]);

  return {
    bookings: bookings.rows.map(formatBooking),
    blocks: blocks.rows.map(formatBlock),
  };
}

async function getBookingByRef(ref, db = pool, { lock = false } = {}) {
  const result = await db.query(
    `SELECT * FROM bookings WHERE ref = $1 ${lock ? "FOR UPDATE" : ""}`,
    [String(ref).trim().toUpperCase()]
  );

  return result.rows[0] ? formatBooking(result.rows[0]) : null;
}

module.exports = {
  formatTreatment,
  formatStaff,
  formatBooking,
  formatBlock,
  formatShift,
  withItems,
  getTreatments,
  getTreatment,
  getStaff,
  getDay,
  getBookingByRef,
};
