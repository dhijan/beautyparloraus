// Studio console: the day calendar, booking requests, client records, roster,
// treatment menu, closures and reporting. Staff-only — see studioRoutes.js for
// which role may call what. Studio scoping is enforced here with scopeFor() and
// canAccessStudio(), so a manager or staff member only ever sees and changes
// their own studio.

const pool = require("../config/db");
const { studios, studioByKey, isStudio, publicStudio } = require("../services/locationService");
const { slugify } = require("../db/migrations/002_categories");
const {
  formatBlock,
  formatBooking,
  formatShift,
  formatStaff,
  formatTreatment,
  getBookingByRef,
  getDay,
  getStaff,
  getTreatments,
  withItems,
} = require("../models/bookingModel");
const {
  SHIFT_HOURS,
  TIMES,
  HOLDS_CHAIR,
  dParts,
  holdsChair,
  isRealDate,
  normaliseTime,
  sydneyNow,
  t2m,
} = require("../utils/schedule");
const {
  BookingError,
  changeBooking,
  placeBooking,
  recordStudioPayment,
} = require("../services/bookingService");
const { refundBookingPayment } = require("./bookingController");
const { toCents } = require("../utils/schedule");
const { isSafeUrl } = require("../utils/validate");
const { scopeFor, canAccessStudio, actorOf } = require("../middleware/adminAuth");
const { notifyBooking } = require("../utils/bookingEmails");
const { audit } = require("../utils/audit");


function sendError(res, next, error) {
  if (error instanceof BookingError) {
    return res.status(error.status).json({ error: error.message });
  }
  return next(error);
}

const todayOr = (date) => (isRealDate(date) ? date : sydneyNow().date);

/** Minutes a therapist is rostered on for the weekday of `date`. */
function shiftMinutes(staff, date) {
  const shift = (staff.hours || {})[String(dParts(date).getDay())];
  return shift ? Math.max(0, t2m(shift[1]) - t2m(shift[0])) : 0;
}

async function getDayView(req, res, next) {
  try {
    const date = todayOr(req.query.date);
    const studio = scopeFor(req);

    const [staff, day, pending] = await Promise.all([
      getStaff({ studio, date }),
      getDay(date),
      pool.query(
        `
        SELECT COUNT(*)::int AS n
        FROM bookings
        WHERE status = 'pending' AND ($1::text IS NULL OR studio = $1)
          AND booking_date >= $2
        `,
        [studio, sydneyNow().date]
      ),
    ]);

    const inScope = (b) => !studio || b.studio === studio;
    const onFloor = await withItems(
      day.bookings.filter(
        (b) => inScope(b) && b.status !== "cancelled" && b.status !== "declined"
      )
    );

    const minutes = onFloor.reduce((n, b) => n + b.dur, 0);
    // Capacity is the roster for that weekday, not an assumed nine hours.
    const capacity = Math.max(
      1,
      staff.reduce((n, s) => n + shiftMinutes(s, date), 0)
    );
    const confirmed = onFloor.filter((b) => b.status !== "pending");

    res.json({
      date,
      today: sydneyNow().date,
      times: TIMES,
      staff,
      bookings: onFloor,
      blocks: day.blocks.filter((b) => !studio || b.studio === "all" || b.studio === studio),
      kpis: {
        bookings: onFloor.length,
        pendingToday: onFloor.filter((b) => b.status === "pending").length,
        checkedIn: onFloor.filter((b) => b.checkedInAt).length,
        revenue: confirmed.reduce((n, b) => n + b.price, 0),
        utilisation: Math.min(100, Math.round((minutes / capacity) * 100)),
        therapists: staff.filter((s) => shiftMinutes(s, date) > 0).length,
        awaiting: pending.rows[0].n,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function getRequests(req, res, next) {
  try {
    const studio = scopeFor(req);

    const result = await pool.query(
      `
      SELECT b.*, t.title AS treatment_title, s.name AS staff_name
      FROM bookings b
      JOIN treatments t ON t.number = b.treatment_number
      JOIN staff s ON s.id = b.staff_id
      WHERE b.status = 'pending' AND ($1::text IS NULL OR b.studio = $1)
      ORDER BY b.booking_date ASC, b.booking_time ASC
      `,
      [studio]
    );

    const rows = await withItems(
      result.rows.map((row) => ({
        ...formatBooking(row),
        treatmentTitle: row.treatment_title,
        staffName: row.staff_name,
      }))
    );

    res.json(
      rows.map((row) => ({
        ...row,
        treatmentTitle: row.items.map((i) => i.title).join(" + ") || row.treatmentTitle,
      }))
    );
  } catch (error) {
    next(error);
  }
}

/** Full detail for the calendar drawer and the QR scanner. */
async function getBookingDetail(req, res, next) {
  try {
    const booking = await getBookingByRef(req.params.ref);

    if (!booking) {
      return res.status(404).json({ error: "No booking found for that code" });
    }

    if (!canAccessStudio(req, booking.studio)) {
      const studio = studioByKey(booking.studio);
      return res.status(403).json({
        error: `This booking is for ${studio ? studio.short : "another studio"}.`,
      });
    }

    const [treatments, staff, payments] = await Promise.all([
      getTreatments({ includeArchived: true }),
      getStaff({ includeInactive: true }),
      pool.query(
        `SELECT * FROM booking_payments WHERE booking_ref = $1 ORDER BY created_at, id`,
        [booking.ref]
      ),
    ]);

    res.json({
      booking: await withItems(booking),
      treatment: treatments.find((t) => t.number === booking.treatment) || null,
      therapist: staff.find((s) => s.id === booking.staffId) || null,
      studio: publicStudio(studioByKey(booking.studio)),
      payments: payments.rows.map((p) => ({
        id: p.id,
        kind: p.kind,
        amount: Number(p.amount),
        method: p.method,
        recordedBy: p.recorded_by,
        createdAt: p.created_at,
      })),
      today: sydneyNow().date,
    });
  } catch (error) {
    next(error);
  }
}

const STATUS_EMAIL = { confirmed: "confirmed", declined: "declined", cancelled: "cancelled" };

/** Approve, decline, complete, check in, or move to a different slot / therapist. */
async function updateBooking(req, res, next) {
  try {
    const { status, date, time, staffId, checkIn } = req.body || {};

    const { before, after, moved } = await changeBooking(
      req.params.ref,
      {
        status,
        date,
        time,
        staffId,
        checkIn: typeof checkIn === "boolean" ? checkIn : undefined,
      },
      {
        canAccess: (studio) => canAccessStudio(req, studio),
        allowPastToday: true,
      }
    );

    await audit(req, {
      action: "booking.update",
      entity: "booking",
      entityId: after.ref,
      studio: after.studio,
      details: {
        from: { status: before.status, date: before.date, time: before.time, staffId: before.staffId },
        to: { status: after.status, date: after.date, time: after.time, staffId: after.staffId },
        checkIn,
      },
    });

    if (after.status !== before.status && STATUS_EMAIL[after.status]) {
      notifyBooking(STATUS_EMAIL[after.status], after);
    } else if (moved && HOLDS_CHAIR.has(after.status)) {
      notifyBooking("moved", after);
    }

    res.json(after);
  } catch (error) {
    sendError(res, next, error);
  }
}

/** Walk-in or phone booking: confirmed on the spot, no deposit taken. */
async function createWalkIn(req, res, next) {
  try {
    const body = req.body || {};

    if (!canAccessStudio(req, body.studio)) {
      return res.status(403).json({ error: "You can only book into your own studio" });
    }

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
      status: "confirmed",
      channel: body.channel === "walk-in" ? "walk-in" : "phone",
      createdBy: actorOf(req),
      requireEmail: false,
      deposit: false,
      allowInactive: true,
      allowPastToday: true,
    });

    await audit(req, {
      action: "booking.create",
      entity: "booking",
      entityId: booking.ref,
      studio: booking.studio,
      details: { channel: booking.channel },
    });

    if (booking.email) notifyBooking("confirmed", booking);

    res.status(201).json(booking);
  } catch (error) {
    sendError(res, next, error);
  }
}

async function getClients(req, res, next) {
  try {
    const studio = scopeFor(req);
    const query = String(req.query.q || "").trim().slice(0, 80);

    const result = await pool.query(
      `
      SELECT
        client_phone AS phone,
        MAX(client_name) AS name,
        MAX(client_email) AS email,
        COUNT(*) FILTER (WHERE status = 'completed')::int AS visits,
        COUNT(*) FILTER (WHERE status IN ('pending', 'confirmed') AND booking_date >= CURRENT_DATE)::int AS upcoming,
        COALESCE(SUM(price) FILTER (WHERE status = 'completed'), 0) AS spend,
        MAX(booking_date) FILTER (WHERE status = 'completed') AS last_seen
      FROM bookings
      WHERE ($1::text IS NULL OR studio = $1)
        AND client_phone <> '-'
        AND ($2 = '' OR client_name ILIKE '%' || $2 || '%' OR client_phone ILIKE '%' || $2 || '%'
             OR client_email ILIKE '%' || $2 || '%')
      GROUP BY client_phone
      ORDER BY spend DESC, name ASC
      LIMIT 500
      `,
      [studio, query]
    );

    res.json(
      result.rows.map((row) => ({
        phone: row.phone,
        name: row.name,
        email: row.email,
        visits: row.visits,
        upcoming: row.upcoming,
        spend: Number(row.spend),
        lastSeen: row.last_seen || null,
      }))
    );
  } catch (error) {
    next(error);
  }
}

async function getClient(req, res, next) {
  try {
    const { phone } = req.params;
    const studio = scopeFor(req);

    const [history, notes] = await Promise.all([
      pool.query(
        `
        SELECT b.*, t.title AS treatment_title, s.name AS staff_name
        FROM bookings b
        JOIN treatments t ON t.number = b.treatment_number
        JOIN staff s ON s.id = b.staff_id
        WHERE b.client_phone = $1 AND ($2::text IS NULL OR b.studio = $2)
        ORDER BY b.booking_date DESC, b.booking_time DESC
        LIMIT 30
        `,
        [phone, studio]
      ),
      pool.query(
        `
        SELECT * FROM client_notes
        WHERE client_phone = $1
        ORDER BY created_at DESC
        `,
        [phone]
      ),
    ]);

    if (history.rowCount === 0) {
      return res.status(404).json({ error: "No client with that mobile" });
    }

    const rows = await withItems(
      history.rows.map((row) => ({
        ...formatBooking(row),
        treatmentTitle: row.treatment_title,
        staffName: row.staff_name,
      }))
    );

    res.json({
      phone,
      name: history.rows[0].client_name,
      email: history.rows[0].client_email,
      history: rows.map((row) => ({
        ...row,
        treatmentTitle: row.items.map((i) => i.title).join(" + ") || row.treatmentTitle,
      })),
      notes: notes.rows.map((row) => ({
        id: row.id,
        body: row.body,
        author: row.author,
        createdAt: row.created_at,
      })),
    });
  } catch (error) {
    next(error);
  }
}

async function addClientNote(req, res, next) {
  try {
    const body = String(req.body?.body || "").trim();

    if (!body) {
      return res.status(400).json({ error: "Note cannot be empty" });
    }
    if (body.length > 2000) {
      return res.status(400).json({ error: "Keep notes under 2000 characters" });
    }

    const studio = scopeFor(req);
    const known = await pool.query(
      `SELECT 1 FROM bookings WHERE client_phone = $1 AND ($2::text IS NULL OR studio = $2) LIMIT 1`,
      [req.params.phone, studio]
    );

    if (known.rowCount === 0) {
      return res.status(404).json({ error: "No client with that mobile" });
    }

    const inserted = await pool.query(
      `
      INSERT INTO client_notes (client_phone, body, author)
      VALUES ($1, $2, $3)
      RETURNING *
      `,
      [req.params.phone, body, actorOf(req)]
    );

    res.status(201).json({
      id: inserted.rows[0].id,
      body: inserted.rows[0].body,
      author: inserted.rows[0].author,
      createdAt: inserted.rows[0].created_at,
    });
  } catch (error) {
    next(error);
  }
}

async function getRoster(req, res, next) {
  try {
    const studio = scopeFor(req);

    // Day assignments carry their own name: the panel exists to show who is
    // coming *in* to a studio they do not normally work at, so the scoped staff
    // list would not have them. Scoped to assignments touching this studio.
    const shifts = await pool.query(
      `
      SELECT sh.*, s.name AS staff_name, s.studio AS home_studio
      FROM staff_shifts sh
      JOIN staff s ON s.id = sh.staff_id
      WHERE sh.shift_date >= $1
        AND ($2::text IS NULL OR sh.studio = $2 OR s.studio = $2)
      ORDER BY sh.shift_date ASC, s.name ASC
      `,
      [sydneyNow().date, studio && studio !== "all" ? studio : null]
    );

    res.json({
      staff: await getStaff({ studio, includeInactive: req.query.all === "1" }),
      shifts: shifts.rows.map((row) => ({
        ...formatShift(row),
        staffName: row.staff_name,
        homeStudio: row.home_studio,
      })),
      hourOptions: SHIFT_HOURS,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Live appointments a therapist already has on `date` that would no longer fit
 * if they worked `studio` from `from` to `to` that day.
 */
async function strandedBookings(db, staffId, date, studio, from, to) {
  const day = await db.query(
    `SELECT * FROM bookings WHERE staff_id = $1 AND booking_date = $2 ORDER BY booking_time`,
    [staffId, date]
  );

  return day.rows
    .map(formatBooking)
    .filter((b) => holdsChair(b))
    .filter(
      (b) =>
        b.studio !== studio ||
        !from ||
        t2m(b.time) < t2m(from) ||
        t2m(b.time) + b.dur > t2m(to)
    )
    .map((b) => ({ ref: b.ref, date: b.date, time: b.time, name: b.name, studio: b.studio }));
}

function strandedError(res, stranded) {
  return res.status(409).json({
    error: `${stranded.length} appointment(s) that day would no longer fit. Move them first.`,
    conflicts: stranded,
  });
}

/** A one-off day: this therapist, this date, at this studio, these hours. */
async function setShift(req, res, next) {
  try {
    const { staffId, date, studio } = req.body || {};
    const from = normaliseTime(req.body?.from);
    const to = normaliseTime(req.body?.to);

    if (!staffId || !isRealDate(date)) {
      return res.status(400).json({ error: "Pick a therapist and a date" });
    }
    if (date < sydneyNow().date) {
      return res.status(400).json({ error: "That date has already passed" });
    }
    if (!isStudio(studio)) {
      return res.status(400).json({ error: "Pick a studio for the day" });
    }
    if (!from || !to || !SHIFT_HOURS.includes(from) || !SHIFT_HOURS.includes(to) || t2m(from) >= t2m(to)) {
      return res.status(400).json({ error: "The shift has to finish after it starts, on the half hour" });
    }

    const person = await pool.query(`SELECT * FROM staff WHERE id = $1 AND is_active = TRUE`, [staffId]);
    if (person.rowCount === 0) {
      return res.status(400).json({ error: "Unknown therapist" });
    }

    // A manager can send their own people out, or bring someone in.
    const home = person.rows[0].studio;
    if (!canAccessStudio(req, home) && !canAccessStudio(req, studio)) {
      return res.status(403).json({ error: "That therapist and studio are both outside your studio" });
    }

    const stranded = await strandedBookings(pool, staffId, date, studio, from, to);
    if (stranded.length) return strandedError(res, stranded);

    // Re-assigning a day replaces it rather than stacking a second,
    // contradictory shift on the same date.
    const saved = await pool.query(
      `
      INSERT INTO staff_shifts (staff_id, shift_date, studio, from_time, to_time, created_by)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (staff_id, shift_date)
      DO UPDATE SET studio = EXCLUDED.studio,
                    from_time = EXCLUDED.from_time,
                    to_time = EXCLUDED.to_time,
                    created_by = EXCLUDED.created_by
      RETURNING *
      `,
      [staffId, date, studio, from, to, actorOf(req)]
    );
    const shift = formatShift(saved.rows[0]);

    await audit(req, {
      action: "roster.shift",
      entity: "staff",
      entityId: staffId,
      studio,
      details: { date, from, to, homeStudio: home },
    });

    res.status(201).json({ ...shift, staffName: person.rows[0].name, homeStudio: home });
  } catch (error) {
    next(error);
  }
}

async function deleteShift(req, res, next) {
  try {
    const found = await pool.query(
      `SELECT sh.*, s.studio AS home_studio, s.hours FROM staff_shifts sh
       JOIN staff s ON s.id = sh.staff_id WHERE sh.id = $1`,
      [req.params.id]
    );

    if (found.rowCount === 0) {
      return res.status(404).json({ error: "Unknown day assignment" });
    }

    const row = found.rows[0];
    const shift = formatShift(row);

    if (!canAccessStudio(req, row.home_studio) && !canAccessStudio(req, shift.studio)) {
      return res.status(403).json({ error: "That assignment is outside your studio" });
    }

    // Clearing the day puts them back on their usual studio and hours, which
    // must still hold whatever was booked against the assignment.
    const usual = (row.hours || {})[String(dParts(shift.date).getDay())] || [];
    const stranded = await strandedBookings(pool, shift.staffId, shift.date, row.home_studio, usual[0], usual[1]);
    if (stranded.length) return strandedError(res, stranded);

    await pool.query(`DELETE FROM staff_shifts WHERE id = $1`, [shift.id]);

    await audit(req, {
      action: "roster.shift.clear",
      entity: "staff",
      entityId: shift.staffId,
      studio: shift.studio,
      details: { date: shift.date },
    });

    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

/**
 * Replaces a therapist's whole week — the roster editor sends the full map.
 * Live future appointments that no longer fit are returned as `conflicts` so
 * the studio can move them; they are not cancelled automatically.
 */
async function updateStaffHours(req, res, next) {
  try {
    const { hours } = req.body || {};

    if (!hours || typeof hours !== "object" || Array.isArray(hours)) {
      return res.status(400).json({ error: "hours must be an object" });
    }

    const clean = {};
    for (const [day, span] of Object.entries(hours)) {
      const from = Array.isArray(span) ? normaliseTime(span[0]) : null;
      const to = Array.isArray(span) ? normaliseTime(span[1]) : null;

      if (
        !/^[0-6]$/.test(day) ||
        !from ||
        !to ||
        !SHIFT_HOURS.includes(from) ||
        !SHIFT_HOURS.includes(to) ||
        t2m(from) >= t2m(to)
      ) {
        return res
          .status(400)
          .json({ error: "Each day must be [from, to] on the half hour, with from before to" });
      }
      clean[day] = [from, to];
    }

    const current = await pool.query(`SELECT * FROM staff WHERE id = $1`, [req.params.id]);

    if (current.rowCount === 0) {
      return res.status(404).json({ error: "Unknown therapist" });
    }
    if (!canAccessStudio(req, current.rows[0].studio)) {
      return res.status(403).json({ error: "That therapist works at another studio" });
    }

    const updated = await pool.query(
      `UPDATE staff SET hours = $2 WHERE id = $1 RETURNING *`,
      [req.params.id, JSON.stringify(clean)]
    );
    const therapist = formatStaff(updated.rows[0]);

    const upcoming = await pool.query(
      `
      SELECT * FROM bookings
      WHERE staff_id = $1 AND status IN ('pending', 'confirmed') AND booking_date >= CURRENT_DATE
      ORDER BY booking_date, booking_time
      `,
      [therapist.id]
    );

    const conflicts = upcoming.rows
      .map(formatBooking)
      .filter((b) => {
        const shift = clean[String(dParts(b.date).getDay())];
        return !shift || t2m(b.time) < t2m(shift[0]) || t2m(b.time) + b.dur > t2m(shift[1]);
      })
      .map((b) => ({ ref: b.ref, date: b.date, time: b.time, name: b.name }));

    await audit(req, {
      action: "roster.update",
      entity: "staff",
      entityId: therapist.id,
      studio: therapist.studio,
      details: { hours: clean, conflicts: conflicts.length },
    });

    res.json({ ...therapist, conflicts });
  } catch (error) {
    next(error);
  }
}

/**
 * Sets which service categories a therapist is qualified for. Takes category
 * ids (categoryIds); older clients may still send category names (cats).
 */
async function updateStaffSkills(req, res, next) {
  try {
    const { categoryIds, cats } = req.body || {};
    const all = await pool.query(`SELECT id, name FROM categories WHERE kind = 'service'`);

    let ids;
    if (Array.isArray(categoryIds)) {
      const known = new Set(all.rows.map((r) => r.id));
      ids = [...new Set(categoryIds.map(Number))].filter((id) => known.has(id));
    } else if (Array.isArray(cats) && cats.every((c) => typeof c === "string")) {
      const byName = Object.fromEntries(all.rows.map((r) => [r.name, r.id]));
      ids = [...new Set(cats.map((c) => byName[c.trim()]).filter(Boolean))];
    } else {
      return res.status(400).json({ error: "Send the list of categories this therapist can do" });
    }
    const clean = all.rows.filter((r) => ids.includes(r.id)).map((r) => r.name);

    const current = await pool.query(`SELECT studio FROM staff WHERE id = $1`, [req.params.id]);
    if (current.rowCount === 0) {
      return res.status(404).json({ error: "Unknown therapist" });
    }
    if (!canAccessStudio(req, current.rows[0].studio)) {
      return res.status(403).json({ error: "That therapist works at another studio" });
    }

    await pool.query(`UPDATE staff SET cats = $2, category_ids = $3 WHERE id = $1`, [
      req.params.id,
      JSON.stringify(clean),
      JSON.stringify(ids),
    ]);
    const [updated] = await getStaff({ includeInactive: true }).then((list) =>
      list.filter((t) => t.id === req.params.id)
    );

    await audit(req, {
      action: "staff.skills",
      entity: "staff",
      entityId: req.params.id,
      studio: current.rows[0].studio,
      details: { cats: clean },
    });

    res.json(updated);
  } catch (error) {
    next(error);
  }
}

async function getMenu(req, res, next) {
  try {
    res.json(await getTreatments({ includeArchived: req.query.archived === "1" }));
  } catch (error) {
    next(error);
  }
}

/**
 * The service category a treatment belongs to: by id, or (older clients) by
 * name, creating the category if it does not exist yet.
 */
async function resolveServiceCategory(db, { categoryId, label }) {
  if (categoryId !== undefined && categoryId !== null && categoryId !== "") {
    const found = await db.query(`SELECT * FROM categories WHERE id = $1 AND kind = 'service'`, [
      Number(categoryId),
    ]);
    if (!found.rows[0]) throw new BookingError(400, "Choose a service category");
    return found.rows[0];
  }
  const name = String(label || "").trim().slice(0, 120);
  if (!name) return null;
  const found = await db.query(
    `SELECT * FROM categories WHERE kind = 'service' AND lower(name) = lower($1) ORDER BY id LIMIT 1`,
    [name]
  );
  if (found.rows[0]) return found.rows[0];
  const created = await db.query(
    `INSERT INTO categories (kind, slug, name, display_order)
     VALUES ('service', $1, $2, (SELECT COALESCE(MAX(display_order), 0) + 1 FROM categories WHERE kind = 'service'))
     ON CONFLICT (kind, slug) DO UPDATE SET updated_at = NOW()
     RETURNING *`,
    [slugify(name), name.toUpperCase()]
  );
  return created.rows[0];
}

function checkTreatmentFields(body, { creating }) {
  const { dur, price, title, imageUrl, displayOrder, locations } = body;
  if (creating || dur !== undefined) {
    const n = Number(dur);
    if (!Number.isInteger(n) || n < 5 || n > 480 || n % 5 !== 0) {
      return "Duration must be 5 to 480 minutes, in steps of 5";
    }
  }
  if (creating || price !== undefined) {
    const n = Number(price);
    if (!Number.isFinite(n) || n < 0 || n > 10000) return "Price must be between $0 and $10,000";
  }
  // Title and category are what the public menu reads — blanking either
  // would leave an unnamed row on /services and in the booking flow.
  if ((creating || title !== undefined) && !String(title || "").trim()) {
    return "Treatment name cannot be empty";
  }
  if (creating && !body.categoryId && !String(body.label || "").trim()) {
    return "Choose a category";
  }
  if (imageUrl !== undefined && !isSafeUrl(imageUrl)) {
    return "Choose the picture from the Media Library";
  }
  if (displayOrder !== undefined && (!Number.isInteger(Number(displayOrder)) || Number(displayOrder) < 0)) {
    return "Display order must be a whole number";
  }
  if (locations !== undefined) {
    if (!Array.isArray(locations) || locations.some((k) => !isStudio(k, { includeInactive: true }))) {
      return "Choose valid locations";
    }
  }
  return null;
}

async function updateTreatment(req, res, next) {
  try {
    const body = req.body || {};
    const { dur, price, isActive, title, description, imageUrl, displayOrder, locations, archived } = body;

    const problem = checkTreatmentFields(body, { creating: false });
    if (problem) return res.status(400).json({ error: problem });

    const before = await pool.query(`SELECT * FROM treatments WHERE number = $1`, [req.params.number]);

    if (before.rowCount === 0) {
      return res.status(404).json({ error: "Unknown treatment" });
    }

    const category =
      body.categoryId !== undefined || body.label !== undefined
        ? await resolveServiceCategory(pool, body)
        : null;

    // Existing appointments keep the price and duration they were booked at.
    await pool.query(
      `
      UPDATE treatments
      SET dur = COALESCE($2, dur),
          price = COALESCE($3, price),
          is_active = COALESCE($4, is_active),
          title = COALESCE($5, title),
          label = COALESCE($6, label),
          category_id = COALESCE($7, category_id),
          description = COALESCE($8, description),
          image_url = COALESCE($9, image_url),
          display_order = COALESCE($10, display_order),
          locations = COALESCE($11, locations),
          archived_at = CASE WHEN $12::boolean IS NULL THEN archived_at
                             WHEN $12 THEN COALESCE(archived_at, NOW()) ELSE NULL END,
          updated_at = NOW()
      WHERE number = $1
      `,
      [
        req.params.number,
        dur === undefined ? null : Number(dur),
        price === undefined ? null : Math.round(Number(price) * 100) / 100,
        isActive === undefined ? null : Boolean(isActive),
        title === undefined ? null : String(title).trim().slice(0, 160),
        category ? category.name : null,
        category ? category.id : null,
        description === undefined ? null : String(description).trim().slice(0, 2000),
        imageUrl === undefined ? null : String(imageUrl).trim(),
        displayOrder === undefined ? null : Number(displayOrder),
        locations === undefined ? null : JSON.stringify([...new Set(locations)]),
        typeof archived === "boolean" ? archived : null,
      ]
    );

    const was = formatTreatment(before.rows[0]);
    const now = (await getTreatments({ includeArchived: true })).find((t) => t.number === req.params.number);

    await audit(req, {
      action: "treatment.update",
      entity: "treatment",
      entityId: now.number,
      details: {
        price: was.price !== now.price ? [was.price, now.price] : undefined,
        dur: was.dur !== now.dur ? [was.dur, now.dur] : undefined,
        isActive: was.isActive !== now.isActive ? now.isActive : undefined,
        archived: typeof archived === "boolean" ? archived : undefined,
      },
    });

    res.json(now);
  } catch (error) {
    sendError(res, next, error);
  }
}

async function createTreatment(req, res, next) {
  try {
    const body = req.body || {};
    const problem = checkTreatmentFields(body, { creating: true });
    if (problem) return res.status(400).json({ error: problem });

    const category = await resolveServiceCategory(pool, body);

    const inserted = await pool.query(
      `
      INSERT INTO treatments (number, label, category_id, title, dur, price, description, is_active,
                              image_url, display_order, locations)
      SELECT LPAD((COALESCE(MAX(number::int), 0) + 1)::text, 2, '0'), $1, $2, $3, $4, $5, $6, TRUE,
             $7, COALESCE($8, COALESCE(MAX(number::int), 0) + 1), $9
      FROM treatments
      WHERE number ~ '^[0-9]+$'
      RETURNING number
      `,
      [
        category.name,
        category.id,
        String(body.title).trim().slice(0, 160),
        Number(body.dur),
        Math.round(Number(body.price) * 100) / 100,
        String(body.description || "").trim().slice(0, 2000),
        String(body.imageUrl || "").trim(),
        body.displayOrder === undefined || body.displayOrder === "" ? null : Number(body.displayOrder),
        JSON.stringify(Array.isArray(body.locations) ? [...new Set(body.locations)] : []),
      ]
    );

    const created = (await getTreatments({ includeArchived: true })).find(
      (t) => t.number === inserted.rows[0].number
    );

    await audit(req, {
      action: "treatment.create",
      entity: "treatment",
      entityId: created.number,
      details: { title: created.title, price: created.price },
    });

    res.status(201).json(created);
  } catch (error) {
    sendError(res, next, error);
  }
}

async function getBlocks(req, res, next) {
  try {
    const studio = scopeFor(req);

    const result = await pool.query(
      `
      SELECT * FROM blocks
      WHERE block_date >= CURRENT_DATE - INTERVAL '7 days'
        AND ($1::text IS NULL OR studio = 'all' OR studio = $1)
      ORDER BY block_date ASC, from_time ASC
      `,
      [studio]
    );

    res.json(result.rows.map(formatBlock));
  } catch (error) {
    next(error);
  }
}

/**
 * Blocks out time. Live appointments already inside the window are returned
 * as `affected` so the studio can contact and move those guests.
 */
async function createBlock(req, res, next) {
  try {
    const { studio = "all", staffId = "all", date, reason } = req.body || {};
    const from = normaliseTime(req.body?.from);
    const to = normaliseTime(req.body?.to);

    if (!isRealDate(date) || !from || !to) {
      return res.status(400).json({ error: "date, from and to are required" });
    }

    if (date < sydneyNow().date) {
      return res.status(400).json({ error: "That date has already passed" });
    }

    if (t2m(from) >= t2m(to)) {
      return res.status(400).json({ error: "The end time must be after the start" });
    }

    if (studio !== "all" && !isStudio(studio)) {
      return res.status(400).json({ error: "Unknown studio" });
    }

    if (studio === "all" ? req.admin.role !== "owner" : !canAccessStudio(req, studio)) {
      return res.status(403).json({ error: "You can only close your own studio" });
    }

    if (staffId !== "all") {
      const therapist = (await getStaff({ includeInactive: true, date })).find((s) => s.id === staffId);
      if (!therapist || (studio !== "all" && therapist.studio !== studio)) {
        return res.status(400).json({ error: "That therapist does not work at this studio" });
      }
    }

    const inserted = await pool.query(
      `
      INSERT INTO blocks (studio, staff_id, block_date, from_time, to_time, reason, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
      `,
      [
        studio,
        staffId,
        date,
        from,
        to,
        String(reason || "").trim().slice(0, 160) || "Blocked",
        actorOf(req),
      ]
    );
    const block = formatBlock(inserted.rows[0]);

    const [staff, day] = await Promise.all([getStaff({ includeInactive: true, date }), getDay(date)]);
    const affected = day.bookings
      .filter((b) => HOLDS_CHAIR.has(b.status))
      .filter((b) => {
        const therapist = staff.find((s) => s.id === b.staffId);
        return (
          therapist &&
          (staffId === "all" || staffId === b.staffId) &&
          (studio === "all" || studio === b.studio) &&
          t2m(b.time) < t2m(to) &&
          t2m(b.time) + b.dur > t2m(from)
        );
      })
      .map((b) => ({ ref: b.ref, time: b.time, name: b.name, phone: b.phone, studio: b.studio }));

    await audit(req, {
      action: "closure.create",
      entity: "block",
      entityId: block.id,
      studio: studio === "all" ? null : studio,
      details: { date, from, to, staffId, affected: affected.length },
    });

    res.status(201).json({ ...block, affected });
  } catch (error) {
    next(error);
  }
}

async function deleteBlock(req, res, next) {
  try {
    const found = await pool.query(`SELECT * FROM blocks WHERE id = $1`, [Number(req.params.id)]);

    if (found.rowCount === 0) {
      return res.status(404).json({ error: "Unknown closure" });
    }

    const block = found.rows[0];
    if (block.studio === "all" ? req.admin.role !== "owner" : !canAccessStudio(req, block.studio)) {
      return res.status(403).json({ error: "You can only remove your own studio's closures" });
    }

    await pool.query(`DELETE FROM blocks WHERE id = $1`, [block.id]);

    await audit(req, {
      action: "closure.delete",
      entity: "block",
      entityId: block.id,
      studio: block.studio === "all" ? null : block.studio,
      details: formatBlock(block),
    });

    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

async function getReports(req, res, next) {
  try {
    const studio = scopeFor(req);
    const today = sydneyNow().date;
    const from = isRealDate(req.query.from) ? req.query.from : null;
    const to = isRealDate(req.query.to) ? req.query.to : null;

    // Treatment lines: booking_items where present, otherwise the booking row
    // itself (appointments made before multi-treatment bookings existed).
    const LINES = `
      SELECT b.ref, b.studio, b.status, b.booking_date,
             COALESCE(bi.treatment_number, b.treatment_number) AS number,
             COALESCE(bi.title, t.title) AS title,
             COALESCE(bi.price, b.price) AS price
      FROM bookings b
      LEFT JOIN booking_items bi ON bi.booking_ref = b.ref
      LEFT JOIN treatments t ON t.number = b.treatment_number
    `;

    const range = `($2::date IS NULL OR booking_date >= $2) AND ($3::date IS NULL OR booking_date <= $3)`;

    const [totals, byStudio, byTreatment, staff, shop] = await Promise.all([
      pool.query(
        `
        SELECT
          COALESCE(SUM(price) FILTER (WHERE status = 'completed'), 0) AS completed_revenue,
          COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_count,
          COALESCE(SUM(price) FILTER (WHERE status = 'confirmed'), 0) AS booked_revenue,
          COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed_count,
          COUNT(*) FILTER (WHERE status IN ('cancelled', 'declined'))::int AS lost_count,
          COALESCE(SUM(online_amount) FILTER (WHERE paid_online_at IS NOT NULL), 0) AS deposits_taken,
          COUNT(*)::int AS total_count
        FROM bookings
        WHERE ($1::text IS NULL OR studio = $1) AND ${range}
        `,
        [studio, from, to]
      ),
      pool.query(
        `
        SELECT studio, COALESCE(SUM(price), 0) AS revenue
        FROM bookings
        WHERE status IN ('completed', 'confirmed')
          AND ($1::text IS NULL OR studio = $1)
          AND ${from || to ? range : "booking_date >= CURRENT_DATE - INTERVAL '30 days' AND $2::date IS NULL AND $3::date IS NULL"}
        GROUP BY studio
        `,
        [studio, from, to]
      ),
      pool.query(
        `
        SELECT number, title, COUNT(*)::int AS bookings, COALESCE(SUM(price), 0) AS revenue
        FROM (${LINES}) lines
        WHERE status IN ('completed', 'confirmed')
          AND ($1::text IS NULL OR studio = $1) AND ${range}
        GROUP BY number, title
        ORDER BY revenue DESC
        LIMIT 8
        `,
        [studio, from, to]
      ),
      pool.query(
        `
        SELECT s.id, s.name, s.studio, s.hours,
               COALESCE(SUM(b.dur) FILTER (
                 WHERE b.status IN ('pending', 'confirmed')
                   AND b.booking_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 6
               ), 0)::int AS booked_minutes
        FROM staff s
        LEFT JOIN bookings b ON b.staff_id = s.id
        WHERE s.is_active = TRUE AND ($1::text IS NULL OR s.studio = $1)
        GROUP BY s.id, s.name, s.studio, s.hours
        ORDER BY s.id
        `,
        [studio]
      ),
      pool.query(
        `
        SELECT COALESCE(SUM(total), 0) AS revenue, COUNT(*)::int AS orders
        FROM orders
        WHERE paid_at IS NOT NULL AND status NOT IN ('cancelled', 'refunded')
          AND ($1::date IS NULL OR created_at::date >= $1)
          AND ($2::date IS NULL OR created_at::date <= $2)
        `,
        [from, to]
      ),
    ]);

    const t = totals.rows[0];
    const studioRevenue = Object.fromEntries(
      byStudio.rows.map((row) => [row.studio, Number(row.revenue)])
    );

    // Rostered minutes over the next seven days, from each therapist's hours.
    const weekCapacity = (hours) =>
      [0, 1, 2, 3, 4, 5, 6].reduce((n, offset) => {
        const d = new Date(`${today}T12:00:00`);
        d.setDate(d.getDate() + offset);
        const shift = (hours || {})[String(d.getDay())];
        return n + (shift ? t2m(shift[1]) - t2m(shift[0]) : 0);
      }, 0);

    res.json({
      range: { from, to },
      kpis: {
        completedRevenue: Number(t.completed_revenue),
        completedCount: t.completed_count,
        bookedRevenue: Number(t.booked_revenue),
        confirmedCount: t.confirmed_count,
        averageTicket: t.completed_count
          ? Number(t.completed_revenue) / t.completed_count
          : 0,
        lostCount: t.lost_count,
        cancellationRate: t.total_count
          ? Math.round((t.lost_count / t.total_count) * 100)
          : 0,
        depositsTaken: Number(t.deposits_taken),
        // Shop sales are company-wide; only owners see them.
        shopRevenue: req.admin.role === "owner" ? Number(shop.rows[0].revenue) : null,
        shopOrders: req.admin.role === "owner" ? shop.rows[0].orders : null,
      },
      studios: studios().filter((s) => !studio || s.k === studio).map((s) => ({
        key: s.k,
        name: s.short,
        revenue: studioRevenue[s.k] || 0,
      })),
      treatments: byTreatment.rows.map((row) => ({
        number: row.number,
        title: row.title,
        bookings: row.bookings,
        revenue: Number(row.revenue),
      })),
      staff: staff.rows.map((row) => {
        const capacity = weekCapacity(row.hours);
        return {
          id: row.id,
          name: row.name,
          studio: row.studio,
          utilisation: capacity
            ? Math.min(100, Math.round((row.booked_minutes / capacity) * 100))
            : 0,
        };
      }),
    });
  } catch (error) {
    next(error);
  }
}

async function getStudios(req, res, next) {
  try {
    const studio = scopeFor(req);

    res.json({
      studios: studios().map(publicStudio),
      treatments: await getTreatments(),
      staff: await getStaff({ studio }),
      times: TIMES,
      today: sydneyNow().date,
      admin: {
        username: req.admin.username,
        name: req.admin.name,
        role: req.admin.role,
        studio: req.admin.studio || null,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function getAuditLog(req, res, next) {
  try {
    const studio = scopeFor(req);
    const entity = req.query.entity ? String(req.query.entity) : null;
    const entityId = req.query.entityId ? String(req.query.entityId) : null;

    const result = await pool.query(
      `
      SELECT * FROM audit_log
      WHERE ($1::text IS NULL OR studio = $1)
        AND ($2::text IS NULL OR entity = $2)
        AND ($3::text IS NULL OR entity_id = $3)
      ORDER BY created_at DESC
      LIMIT 100
      `,
      [studio, entity, entityId]
    );

    res.json(
      result.rows.map((row) => ({
        id: Number(row.id),
        actor: row.actor,
        role: row.actor_role,
        action: row.action,
        entity: row.entity,
        entityId: row.entity_id,
        studio: row.studio,
        details: row.details,
        createdAt: row.created_at,
      }))
    );
  } catch (error) {
    next(error);
  }
}

/* ------------------------------------------------------------ bookings */

const PAYMENT_FILTERS = ["unpaid", "deposit_paid", "paid", "partially_refunded", "refunded", "balance_due"];

/**
 * Bookings list for the Bookings screen: a date range, location, status,
 * payment status and a search across reference, name, phone and email.
 */
async function listBookings(req, res, next) {
  try {
    const studio = scopeFor(req);
    const today = sydneyNow().date;
    const from = isRealDate(req.query.from) ? req.query.from : today;
    const to = isRealDate(req.query.to) ? req.query.to : null;
    const status = typeof req.query.status === "string" && req.query.status ? req.query.status : null;
    const payment = PAYMENT_FILTERS.includes(req.query.payment) ? req.query.payment : null;
    const q = String(req.query.q || "").trim().slice(0, 80);

    const result = await pool.query(
      `
      SELECT b.*, s.name AS staff_name
      FROM bookings b
      JOIN staff s ON s.id = b.staff_id
      WHERE ($1::text IS NULL OR b.studio = $1)
        AND b.booking_date >= $2
        AND ($3::date IS NULL OR b.booking_date <= $3)
        AND ($4::text IS NULL OR b.status = $4)
        AND ($5::text IS NULL
             OR ($5 = 'balance_due' AND b.price > b.amount_paid AND b.status IN ('pending', 'confirmed', 'completed'))
             OR b.payment_status = $5)
        AND ($6 = '' OR b.ref ILIKE $7 OR b.client_name ILIKE $7 OR b.client_phone ILIKE $7 OR b.client_email ILIKE $7)
      ORDER BY b.booking_date, b.booking_time
      LIMIT 300
      `,
      [studio, q ? "2000-01-01" : from, to, status, payment, q, `%${q}%`]
    );

    const rows = await withItems(
      result.rows.map((row) => ({ ...formatBooking(row), staffName: row.staff_name }))
    );
    res.json(rows);
  } catch (error) {
    next(error);
  }
}

/* ------------------------------------------------------- staff members */

function cleanStaffFields(body, { creating }) {
  const out = {};
  if (creating || body.name !== undefined) {
    const name = String(body.name || "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 80) throw new BookingError(400, "Enter the therapist's name");
    out.name = name;
  }
  if (creating || body.role !== undefined) {
    out.role = String(body.role || "").trim().slice(0, 120) || "Beauty therapist";
  }
  if (creating || body.studio !== undefined) {
    if (!isStudio(body.studio)) throw new BookingError(400, "Choose the location they work at");
    out.studio = body.studio;
  }
  if (body.isActive !== undefined) out.is_active = Boolean(body.isActive);
  return out;
}

/** Adds a therapist. New starters get the standard trading hours to edit. */
async function createStaff(req, res, next) {
  try {
    const fields = cleanStaffFields(req.body || {}, { creating: true });
    if (!canAccessStudio(req, fields.studio)) {
      return res.status(403).json({ error: "You can only add staff to your own studio" });
    }

    const { TRADING_HOURS } = require("../db/salon-data");
    const categoryIds = Array.isArray(req.body?.categoryIds) ? req.body.categoryIds.map(Number) : [];

    const client = await pool.connect();
    let id;
    try {
      await client.query("BEGIN");
      await client.query(`LOCK TABLE staff IN SHARE ROW EXCLUSIVE MODE`);
      const next = await client.query(
        `SELECT COALESCE(MAX(substring(id from 2)::int), 0) + 1 AS n FROM staff WHERE id ~ '^s[0-9]+$'`
      );
      id = `s${next.rows[0].n}`;
      const known = await client.query(
        `SELECT id, name FROM categories WHERE kind = 'service' AND id = ANY($1)`,
        [categoryIds]
      );
      await client.query(
        `INSERT INTO staff (id, name, role, studio, cats, category_ids, hours)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          id,
          fields.name,
          fields.role,
          fields.studio,
          JSON.stringify(known.rows.map((r) => r.name)),
          JSON.stringify(known.rows.map((r) => r.id)),
          JSON.stringify(TRADING_HOURS),
        ]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    await audit(req, { action: "staff.create", entity: "staff", entityId: id, studio: fields.studio, details: fields });
    const created = (await getStaff({ includeInactive: true })).find((s) => s.id === id);
    res.status(201).json(created);
  } catch (error) {
    sendError(res, next, error);
  }
}

/**
 * Edits a therapist's name, title or location, or deactivates them.
 * Deactivated therapists keep their history but take no new bookings.
 */
async function updateStaff(req, res, next) {
  try {
    const current = await pool.query(`SELECT * FROM staff WHERE id = $1`, [req.params.id]);
    if (current.rowCount === 0) return res.status(404).json({ error: "Unknown therapist" });
    if (!canAccessStudio(req, current.rows[0].studio)) {
      return res.status(403).json({ error: "That therapist works at another studio" });
    }

    const fields = cleanStaffFields(req.body || {}, { creating: false });
    if (fields.studio && fields.studio !== current.rows[0].studio && req.admin.role !== "owner") {
      return res.status(403).json({ error: "Only the owner can move staff between locations" });
    }
    const keys = Object.keys(fields);
    if (!keys.length) return res.status(400).json({ error: "Nothing to change" });

    await pool.query(
      `UPDATE staff SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} WHERE id = $1`,
      [req.params.id, ...keys.map((k) => fields[k])]
    );

    // Appointments still in the diary for someone who has left or moved.
    const upcoming = await pool.query(
      `SELECT ref, booking_date, booking_time, client_name FROM bookings
       WHERE staff_id = $1 AND status IN ('pending', 'confirmed', 'awaiting_payment')
         AND booking_date >= CURRENT_DATE
       ORDER BY booking_date, booking_time`,
      [req.params.id]
    );

    await audit(req, {
      action: "staff.update",
      entity: "staff",
      entityId: req.params.id,
      studio: current.rows[0].studio,
      details: fields,
    });

    const updated = (await getStaff({ includeInactive: true })).find((s) => s.id === req.params.id);
    res.json({
      ...updated,
      upcoming:
        fields.is_active === false || (fields.studio && fields.studio !== current.rows[0].studio)
          ? upcoming.rows.map((b) => ({
              ref: b.ref,
              date: String(b.booking_date).slice(0, 10),
              time: String(b.booking_time).slice(0, 5),
              name: b.client_name,
            }))
          : [],
    });
  } catch (error) {
    sendError(res, next, error);
  }
}

/* ---------------------------------------------------- booking payments */

/** Staff record the remaining balance (or part of it) taken at the studio. */
async function recordBookingPayment(req, res, next) {
  try {
    const booking = await recordStudioPayment(
      req.params.ref,
      { amount: req.body?.amount, method: req.body?.method, actor: actorOf(req) },
      (studio) => canAccessStudio(req, studio)
    );

    await audit(req, {
      action: "booking.payment",
      entity: "booking",
      entityId: booking.ref,
      studio: booking.studio,
      details: { amount: Number(req.body?.amount), method: req.body?.method },
    });

    res.json(booking);
  } catch (error) {
    sendError(res, next, error);
  }
}

/** Refunds part or all of what a guest paid online, through Stripe. */
async function refundBooking(req, res, next) {
  try {
    const booking = await getBookingByRef(req.params.ref);
    if (!booking) return res.status(404).json({ error: "No booking found for that code" });
    if (!canAccessStudio(req, booking.studio)) {
      return res.status(403).json({ error: "That booking belongs to another studio" });
    }
    if (!booking.stripePaymentIntent) {
      return res.status(409).json({
        error: "Only online payments can be refunded here. Refund cash or card payments at the counter.",
      });
    }

    const refundable =
      Math.min(toCents(booking.onlineAmount) || toCents(booking.amountPaid), toCents(booking.amountPaid)) -
      toCents(booking.amountRefunded);
    const requested =
      req.body?.amount === undefined || req.body?.amount === null || req.body?.amount === ""
        ? refundable
        : toCents(req.body.amount);

    if (!Number.isInteger(requested) || requested <= 0 || requested > refundable) {
      return res.status(400).json({ error: `Refund between $0.01 and $${(refundable / 100).toFixed(2)}` });
    }

    const updated = await refundBookingPayment(
      await withItems(booking),
      requested,
      `Refunded by ${actorOf(req)}`
    );

    await audit(req, {
      action: "booking.refund",
      entity: "booking",
      entityId: booking.ref,
      studio: booking.studio,
      details: { amount: requested / 100 },
    });

    if (updated) notifyBooking("refunded", updated);
    res.json(updated || (await withItems(await getBookingByRef(booking.ref))));
  } catch (error) {
    sendError(res, next, error);
  }
}

module.exports = {
  listBookings,
  createStaff,
  updateStaff,
  setShift,
  deleteShift,
  recordBookingPayment,
  refundBooking,
  getDayView,
  getRequests,
  getBookingDetail,
  updateBooking,
  createWalkIn,
  getClients,
  getClient,
  addClientNote,
  getRoster,
  updateStaffHours,
  updateStaffSkills,
  getMenu,
  updateTreatment,
  createTreatment,
  getBlocks,
  createBlock,
  deleteBlock,
  getReports,
  getStudios,
  getAuditLog,
};
