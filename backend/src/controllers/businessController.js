// Locations, business settings, the dashboard, and exports and backups.

const { spawn } = require("child_process");
const fs = require("fs");
const pool = require("../config/db");
const { audit } = require("../utils/audit");
const { isSafeUrl } = require("../utils/validate");
const { scopeFor } = require("../middleware/adminAuth");
const { loadLocations, studios, studioShort } = require("../services/locationService");
const { businessSettings, updateBusinessSettings, SettingsError } = require("../services/settingsService");
const { getSettings } = require("../services/shopService");
const { sydneyNow, addDays } = require("../utils/schedule");
const { csvCell } = require("./productController");
const mediaStorage = require("../services/mediaStorage");

/* --------------------------------------------------------------- locations */

async function listAdminLocations(req, res, next) {
  try {
    const all = await loadLocations();
    res.json(all);
  } catch (error) {
    next(error);
  }
}

function cleanLocation(body, { creating }) {
  const out = {};
  const text = (key, col, max, required = false) => {
    if (creating || body[key] !== undefined) {
      const v = String(body[key] ?? "").trim().slice(0, max);
      if (required && v.length < 2) throw new SettingsError(`Enter the ${key === "short" ? "short name" : key}`);
      out[col] = v;
    }
  };
  text("name", "name", 160, true);
  text("short", "short", 80, true);
  text("address", "address", 400, true);
  text("phone", "phone", 40);
  text("email", "email", 160);
  text("hours", "hours", 400);
  text("badge", "badge", 60);
  text("transit", "transit", 200);
  text("note", "note", 1000);
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(out.email)) throw new SettingsError("Enter a valid email address");
  for (const [key, col] of [["mapUrl", "map_url"], ["imageUrl", "image_url"]]) {
    if (creating || body[key] !== undefined) {
      const v = String(body[key] ?? "").trim();
      if (!isSafeUrl(v)) throw new SettingsError(key === "mapUrl" ? "The map link must start with https://" : "Choose the picture from the Media Library");
      out[col] = v;
    }
  }
  if (creating || body.tags !== undefined) {
    const tags = Array.isArray(body.tags) ? body.tags : [];
    out.tags = JSON.stringify(tags.map((t) => String(t).trim().slice(0, 60)).filter(Boolean).slice(0, 12));
  }
  if (body.isActive !== undefined) out.is_active = Boolean(body.isActive);
  if (body.pickupEnabled !== undefined) out.pickup_enabled = Boolean(body.pickupEnabled);
  if (body.displayOrder !== undefined) {
    const n = Number(body.displayOrder);
    if (!Number.isInteger(n) || n < 0) throw new SettingsError("Display order must be a whole number");
    out.display_order = n;
  }
  return out;
}

async function createLocation(req, res, next) {
  try {
    const fields = cleanLocation(req.body || {}, { creating: true });
    // A short, permanent code for the new location (bookings, stock and staff
    // accounts refer to it): letters from its short name, made unique.
    const base = fields.short.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || "LOC";
    const existing = await pool.query(`SELECT key FROM locations`);
    const taken = new Set(existing.rows.map((r) => r.key));
    let key = base;
    for (let i = 2; taken.has(key); i++) key = `${base.slice(0, 3)}${i}`.slice(0, 8);

    const cols = Object.keys(fields);
    await pool.query(
      `INSERT INTO locations (key, no, ${cols.join(", ")}${fields.display_order === undefined ? ", display_order" : ""})
       VALUES ($1, LPAD(((SELECT COUNT(*) FROM locations) + 1)::text, 2, '0'), ${cols.map((_, i) => `$${i + 2}`).join(", ")}${
         fields.display_order === undefined ? ", (SELECT COALESCE(MAX(display_order), 0) + 1 FROM locations)" : ""
       })`,
      [key, ...cols.map((c) => fields[c])]
    );
    await loadLocations();
    await audit(req, { action: "location.create", entity: "location", entityId: key, details: { name: fields.name } });
    res.status(201).json(studios({ includeInactive: true }).find((s) => s.k === key));
  } catch (error) {
    if (error instanceof SettingsError) return res.status(400).json({ error: error.message });
    next(error);
  }
}

async function updateLocation(req, res, next) {
  try {
    const fields = cleanLocation(req.body || {}, { creating: false });
    const cols = Object.keys(fields);
    if (!cols.length) return res.status(400).json({ error: "Nothing to change" });

    if (fields.is_active === false) {
      const active = await pool.query(`SELECT COUNT(*)::int AS n FROM locations WHERE is_active AND key <> $1`, [req.params.key]);
      if (active.rows[0].n === 0) return res.status(400).json({ error: "At least one location must stay open" });
    }

    const updated = await pool.query(
      `UPDATE locations SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(", ")}, updated_at = NOW() WHERE key = $1 RETURNING key`,
      [req.params.key, ...cols.map((c) => fields[c])]
    );
    if (!updated.rows[0]) return res.status(404).json({ error: "Location not found" });
    await loadLocations();
    await audit(req, { action: "location.update", entity: "location", entityId: req.params.key, details: req.body });
    res.json(studios({ includeInactive: true }).find((s) => s.k === req.params.key));
  } catch (error) {
    if (error instanceof SettingsError) return res.status(400).json({ error: error.message });
    next(error);
  }
}

/* ---------------------------------------------------------------- settings */

async function readBusinessSettings(req, res) {
  res.json(businessSettings());
}

async function saveBusinessSettings(req, res, next) {
  try {
    const { before, after } = await updateBusinessSettings(req.body || {}, req.admin.username);
    await audit(req, {
      action: "settings.business",
      entity: "business_settings",
      entityId: "1",
      details: Object.fromEntries(
        Object.keys(after)
          .filter((k) => !["updatedAt", "updatedBy"].includes(k) && before[k] !== after[k])
          .map((k) => [k, [before[k], after[k]]])
      ),
    });
    res.json(after);
  } catch (error) {
    if (error instanceof SettingsError) return res.status(400).json({ error: error.message });
    next(error);
  }
}

/* --------------------------------------------------------------- dashboard */

/**
 * The figures on the admin home page, from real records. Managers and staff
 * see their own location; money figures are hidden from staff accounts.
 */
async function getDashboard(req, res, next) {
  try {
    const studio = scopeFor(req);
    const today = sydneyNow().date;
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from)) ? req.query.from : `${today.slice(0, 8)}01`;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to)) ? req.query.to : today;
    const showMoney = req.admin.role !== "staff";
    const settings = await getSettings();

    const [todayList, upcoming, bookingMoney, outstanding, online, inStore, pending, stock, byStudio] =
      await Promise.all([
        pool.query(
          `SELECT b.ref, b.studio, b.booking_time, b.dur, b.status, b.client_name, b.payment_status,
                  b.price, b.amount_paid, s.name AS staff_name,
                  COALESCE((SELECT string_agg(title, ' + ' ORDER BY position) FROM booking_items WHERE booking_ref = b.ref), t.title) AS title
           FROM bookings b
           JOIN staff s ON s.id = b.staff_id
           LEFT JOIN treatments t ON t.number = b.treatment_number
           WHERE b.booking_date = $1 AND b.status IN ('pending', 'confirmed', 'completed', 'awaiting_payment')
             AND ($2::text IS NULL OR b.studio = $2)
           ORDER BY b.booking_time`,
          [today, studio]
        ),
        pool.query(
          `SELECT b.ref, b.studio, b.booking_date, b.booking_time, b.status, b.client_name, b.payment_status,
                  COALESCE((SELECT string_agg(title, ' + ' ORDER BY position) FROM booking_items WHERE booking_ref = b.ref), '') AS title
           FROM bookings b
           WHERE b.booking_date > $1 AND b.booking_date <= $3 AND b.status IN ('pending', 'confirmed')
             AND ($2::text IS NULL OR b.studio = $2)
           ORDER BY b.booking_date, b.booking_time
           LIMIT 15`,
          [today, studio, addDays(today, 7)]
        ),
        pool.query(
          `SELECT COALESCE(SUM(p.amount) FILTER (WHERE p.kind = 'online' AND b.payment_option = 'deposit'), 0) AS deposits,
                  COALESCE(SUM(p.amount) FILTER (WHERE p.kind = 'online' AND b.payment_option = 'full'), 0) AS full_online,
                  COALESCE(SUM(p.amount) FILTER (WHERE p.kind = 'online' AND b.payment_option NOT IN ('deposit', 'full')), 0) AS other_online,
                  COALESCE(SUM(p.amount) FILTER (WHERE p.kind = 'in_store'), 0) AS in_studio,
                  COALESCE(-SUM(p.amount) FILTER (WHERE p.kind = 'refund'), 0) AS refunds
           FROM booking_payments p JOIN bookings b ON b.ref = p.booking_ref
           WHERE p.created_at::date BETWEEN $1 AND $2 AND ($3::text IS NULL OR b.studio = $3)`,
          [from, to, studio]
        ),
        pool.query(
          `SELECT COUNT(*)::int AS n, COALESCE(SUM(price - amount_paid), 0) AS due
           FROM bookings
           WHERE status IN ('pending', 'confirmed') AND booking_date >= $1 AND price > amount_paid
             AND ($2::text IS NULL OR studio = $2)`,
          [today, studio]
        ),
        pool.query(
          `SELECT COALESCE(SUM(total - amount_refunded), 0) AS revenue, COUNT(*)::int AS orders
           FROM orders
           WHERE paid_at IS NOT NULL AND paid_at::date BETWEEN $1 AND $2
             AND ($3::text IS NULL OR fulfil_studio = $3)`,
          [from, to, studio]
        ),
        pool.query(
          `SELECT COALESCE(SUM(-qty * COALESCE(unit_price, 0)), 0) AS revenue, COALESCE(SUM(-qty), 0)::int AS units
           FROM stock_moves
           WHERE kind = 'sale' AND channel = 'in_store' AND moved_on BETWEEN $1 AND $2
             AND ($3::text IS NULL OR studio = $3)`,
          [from, to, studio]
        ),
        pool.query(
          `SELECT COUNT(*)::int AS n FROM orders
           WHERE status IN ('payment_received', 'processing', 'packed', 'ready_for_pickup', 'payment_review')
             AND ($1::text IS NULL OR fulfil_studio = $1)`,
          [studio]
        ),
        pool.query(`SELECT id, name, cat, stock, par FROM inventory_items WHERE archived_at IS NULL ORDER BY name`),
        pool.query(
          `SELECT l.key, l.short,
                  (SELECT COUNT(*)::int FROM bookings b WHERE b.studio = l.key AND b.booking_date BETWEEN $1 AND $2
                     AND b.status IN ('pending', 'confirmed', 'completed')) AS bookings,
                  (SELECT COALESCE(SUM(b.price), 0) FROM bookings b WHERE b.studio = l.key AND b.booking_date BETWEEN $1 AND $2
                     AND b.status = 'completed') AS service_revenue,
                  (SELECT COALESCE(SUM(o.total - o.amount_refunded), 0) FROM orders o WHERE o.fulfil_studio = l.key
                     AND o.paid_at IS NOT NULL AND o.paid_at::date BETWEEN $1 AND $2) AS online_sales,
                  (SELECT COALESCE(SUM(-m.qty * COALESCE(m.unit_price, 0)), 0) FROM stock_moves m WHERE m.studio = l.key
                     AND m.kind = 'sale' AND m.channel = 'in_store' AND m.moved_on BETWEEN $1 AND $2) AS in_store_sales
           FROM locations l
           WHERE ($3::text IS NULL OR l.key = $3)
           ORDER BY l.display_order`,
          [from, to, studio]
        ),
      ]);

    // Stock alerts: per location in scope; retail lines also at the online
    // fulfilment location.
    const scopeKeys = studio ? [studio] : studios().map((s) => s.k);
    const low = [];
    const out = [];
    for (const item of stock.rows) {
      for (const k of scopeKeys) {
        const qty = Number((item.stock || {})[k] || 0);
        const entry = { id: item.id, name: item.name, cat: item.cat, studio: k, studioName: studioShort(k), qty, par: item.par };
        if (qty === 0) out.push(entry);
        else if (qty <= item.par) low.push(entry);
      }
    }

    const m = bookingMoney.rows[0];
    const n = (v) => Number(v || 0);
    res.json({
      range: { from, to },
      today,
      role: req.admin.role,
      scope: studio || "all",
      onlineLocation: studioShort(settings.dispatchStudio),
      todayAppointments: todayList.rows.map((r) => ({
        ref: r.ref,
        studio: r.studio,
        studioName: studioShort(r.studio),
        time: String(r.booking_time).slice(0, 5),
        dur: r.dur,
        status: r.status,
        name: r.client_name,
        staff: r.staff_name,
        title: r.title,
        paymentStatus: r.payment_status,
        balanceDue: showMoney ? Math.max(0, n(r.price) - n(r.amount_paid)) : null,
      })),
      upcoming: upcoming.rows.map((r) => ({
        ref: r.ref,
        studioName: studioShort(r.studio),
        date: String(r.booking_date).slice(0, 10),
        time: String(r.booking_time).slice(0, 5),
        status: r.status,
        name: r.client_name,
        title: r.title,
        paymentStatus: r.payment_status,
      })),
      money: showMoney
        ? {
            depositsReceived: n(m.deposits),
            fullPaymentsOnline: n(m.full_online) + n(m.other_online),
            takenInStudio: n(m.in_studio),
            bookingRefunds: n(m.refunds),
            outstandingCount: outstanding.rows[0].n,
            outstandingAmount: n(outstanding.rows[0].due),
            onlineSales: n(online.rows[0].revenue),
            onlineOrders: online.rows[0].orders,
            inStoreSales: n(inStore.rows[0].revenue),
            inStoreUnits: inStore.rows[0].units,
            totalSales:
              n(online.rows[0].revenue) + n(inStore.rows[0].revenue) + n(m.deposits) + n(m.full_online) +
              n(m.other_online) + n(m.in_studio) - n(m.refunds),
          }
        : null,
      pendingOrders: pending.rows[0].n,
      lowStock: low.slice(0, 50),
      outOfStock: out.slice(0, 50),
      lowStockCount: low.length,
      outOfStockCount: out.length,
      branches: byStudio.rows.map((r) => ({
        key: r.key,
        name: r.short,
        bookings: r.bookings,
        serviceRevenue: showMoney ? n(r.service_revenue) : null,
        onlineSales: showMoney ? n(r.online_sales) : null,
        inStoreSales: showMoney ? n(r.in_store_sales) : null,
      })),
    });
  } catch (error) {
    next(error);
  }
}

/* ----------------------------------------------------------------- exports */

function sendCsv(res, name, header, rows) {
  const lines = [header.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  res.set("Content-Type", "text/csv; charset=utf-8");
  res.set("Content-Disposition", `attachment; filename="${name}-${sydneyNow().date}.csv"`);
  res.send(`﻿${lines.join("\r\n")}`);
}

async function exportCsv(req, res, next) {
  try {
    const what = req.params.what;
    if (what === "orders") {
      const r = await pool.query(`SELECT * FROM orders WHERE status <> 'expired' ORDER BY created_at DESC`);
      return sendCsv(
        res,
        "orders",
        ["Order", "Date", "Status", "Payment", "First name", "Last name", "Email", "Phone", "Fulfilment",
         "Street", "Unit", "Suburb", "State", "Postcode", "Subtotal", "Discount", "Delivery", "Total", "Refunded",
         "Courier", "Tracking"],
        r.rows.map((o) => [o.order_number, o.created_at?.toISOString?.() || o.created_at, o.status, o.payment_status,
          o.first_name, o.last_name, o.email, o.phone, o.fulfilment, o.address, o.unit, o.city, o.state, o.postcode,
          o.subtotal, o.discount_amount, o.delivery_fee, o.total, o.amount_refunded, o.courier, o.tracking_number])
      );
    }
    if (what === "bookings") {
      const r = await pool.query(
        `SELECT b.*, s.name AS staff_name FROM bookings b JOIN staff s ON s.id = b.staff_id ORDER BY booking_date DESC, booking_time DESC`
      );
      return sendCsv(
        res,
        "bookings",
        ["Reference", "Date", "Time", "Location", "Therapist", "Status", "Client", "Phone", "Email", "Price",
         "Payment option", "Payment status", "Paid", "Refunded", "Balance due", "Channel"],
        r.rows.map((b) => [b.ref, String(b.booking_date).slice(0, 10), String(b.booking_time).slice(0, 5),
          studioShort(b.studio), b.staff_name, b.status, b.client_name, b.client_phone, b.client_email, b.price,
          b.payment_option, b.payment_status, b.amount_paid, b.amount_refunded,
          Math.max(0, Number(b.price) - Number(b.amount_paid)), b.channel])
      );
    }
    if (what === "customers") {
      const r = await pool.query(`
        SELECT name, phone, email, MAX(last) AS last, SUM(visits)::int AS visits, SUM(orders)::int AS orders FROM (
          SELECT client_name AS name, client_phone AS phone, client_email AS email, MAX(booking_date)::text AS last,
                 COUNT(*) AS visits, 0 AS orders
          FROM bookings GROUP BY client_name, client_phone, client_email
          UNION ALL
          SELECT first_name || ' ' || last_name, phone, email, MAX(created_at)::date::text, 0, COUNT(*)
          FROM orders WHERE paid_at IS NOT NULL GROUP BY first_name, last_name, phone, email
        ) x GROUP BY name, phone, email ORDER BY MAX(last) DESC`);
      return sendCsv(res, "customers", ["Name", "Phone", "Email", "Last visit or order", "Bookings", "Orders"],
        r.rows.map((c) => [c.name, c.phone, c.email, c.last, c.visits, c.orders]));
    }
    if (what === "stock") {
      const r = await pool.query(`SELECT * FROM inventory_items ORDER BY cat DESC, name`);
      const locs = studios({ includeInactive: true });
      return sendCsv(
        res,
        "stock",
        ["ID", "Name", "Type", "SKU", "Barcode", "Supplier", "Cost", "Retail", "Low-stock level",
         ...locs.map((l) => l.short), "Total", "Archived"],
        r.rows.map((i) => [i.id, i.name, i.cat, i.sku, i.barcode, i.supplier, i.cost, i.retail, i.par,
          ...locs.map((l) => Number((i.stock || {})[l.k] || 0)),
          Object.values(i.stock || {}).reduce((n, q) => n + Number(q || 0), 0), i.archived_at ? "Yes" : "No"])
      );
    }
    if (what === "stock-movements") {
      const r = await pool.query(
        `SELECT m.*, i.name FROM stock_moves m JOIN inventory_items i ON i.id = m.item_id ORDER BY m.created_at DESC LIMIT 20000`
      );
      return sendCsv(res, "stock-movements",
        ["Date", "Item", "Location", "Change", "Type", "Balance after", "Sale price", "Reference", "Note", "By"],
        r.rows.map((m) => [m.created_at?.toISOString?.() || m.created_at, m.name, studioShort(m.studio), m.qty, m.kind,
          m.balance_after, m.unit_price, m.reference, m.note, m.who]));
    }
    return res.status(404).json({ error: "Unknown export" });
  } catch (error) {
    next(error);
  }
}

/**
 * Downloads a full database backup (pg_dump custom format). Restore it with
 * RESTORE.bat or `pg_restore` (see DEPLOYMENT.md).
 */
function downloadDatabase(req, res) {
  const args = ["-Fc", "--no-owner", "--no-privileges", "-h", process.env.DB_HOST || "127.0.0.1",
    "-p", String(process.env.DB_PORT || 5432), "-U", process.env.DB_USER || "beauty_user",
    process.env.DB_NAME || "beauty_parlour_db"];
  const child = spawn("pg_dump", args, { env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD || "" } });
  let started = false;
  let failed = "";

  child.on("error", () => {
    if (!started) res.status(501).json({ error: "Database backups are made with BACKUP.bat on this computer." });
  });
  child.stderr.on("data", (d) => {
    failed += d.toString();
  });
  child.stdout.once("data", () => {
    started = true;
    res.set("Content-Type", "application/octet-stream");
    res.set("Content-Disposition", `attachment; filename="browbeautyhub-database-${sydneyNow().date}.dump"`);
  });
  child.stdout.pipe(res);
  child.on("close", (code) => {
    if (code !== 0) {
      console.error("pg_dump failed:", failed);
      if (!started && !res.headersSent) res.status(500).json({ error: "The backup could not be made." });
      else res.end();
    }
    audit(req, { action: "backup.database", entity: "backup", entityId: code === 0 ? "ok" : "failed" });
  });
}

/** Downloads every uploaded picture and video as one .tar.gz file. */
function downloadMedia(req, res) {
  if (mediaStorage.DRIVER !== "local") {
    return res.status(409).json({ error: "Pictures are stored in cloud storage. Back them up with your storage provider." });
  }
  fs.mkdirSync(mediaStorage.MEDIA_DIR, { recursive: true });
  const child = spawn("tar", ["-czf", "-", "-C", mediaStorage.MEDIA_DIR, "."]);
  child.on("error", () => {
    if (!res.headersSent) res.status(501).json({ error: "Media backups are made with BACKUP.bat on this computer." });
  });
  res.set("Content-Type", "application/gzip");
  res.set("Content-Disposition", `attachment; filename="browbeautyhub-media-${sydneyNow().date}.tar.gz"`);
  child.stdout.pipe(res);
  child.on("close", () => audit(req, { action: "backup.media", entity: "backup", entityId: "media" }));
}

module.exports = {
  listAdminLocations,
  createLocation,
  updateLocation,
  readBusinessSettings,
  saveBusinessSettings,
  getDashboard,
  exportCsv,
  downloadDatabase,
  downloadMedia,
};
