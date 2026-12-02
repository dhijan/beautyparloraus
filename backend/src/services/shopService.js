// Online store rules in one place: settings, discount codes, stock
// availability and the price quote. The cart, the checkout page, Stripe
// Checkout and the confirmation email all use quote(), so they can never
// disagree.
//
// All money is handled in integer cents. Prices are GST-inclusive AUD.
//
// Availability = units on the shelf at the fulfilling location minus units
// held by other customers' unpaid checkouts (stock_reservations).

const crypto = require("crypto");
const pool = require("../config/db");
const { studios, studioByKey, isStudio } = require("./locationService");
const { sydneyNow } = require("../utils/schedule");

const MAX_LINES = 30;
const MAX_QTY = 10;
const AU_STATES = ["NSW", "VIC", "QLD", "SA", "WA", "TAS", "ACT", "NT"];

class ShopError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const cents = (amount) => Math.round(Number(amount || 0) * 100);
const dollars = (value) => Math.round(value) / 100;

/** The price a customer pays today: the sale price when one is set. */
function effectivePriceCents(product) {
  const regular = product.price === null ? null : cents(product.price);
  const sale = product.sale_price === null || product.sale_price === undefined ? null : cents(product.sale_price);
  if (regular === null) return null;
  return sale !== null && sale >= 0 && sale < regular ? sale : regular;
}

/* ---------------------------------------------------------------- settings */

function formatSettings(row) {
  return {
    deliveryEnabled: row.delivery_enabled,
    deliveryFee: Number(row.delivery_fee),
    freeDeliveryOver: row.free_delivery_over === null ? null : Number(row.free_delivery_over),
    standardEta: row.standard_eta ?? "3–7 business days",
    expressEnabled: Boolean(row.express_enabled),
    expressFee: Number(row.express_fee || 0),
    expressEta: row.express_eta ?? "1–3 business days",
    pickupEnabled: row.pickup_enabled !== false,
    pickupEta: row.pickup_eta ?? "Usually ready within 1 business day",
    shippingRegions: Array.isArray(row.shipping_regions) ? row.shipping_regions : AU_STATES,
    checkoutMinutes: Number(row.checkout_minutes || 60),
    autoStatusEmails: row.auto_status_emails !== false,
    dispatchStudio: row.dispatch_studio,
    gstEnabled: row.gst_enabled,
    businessName: row.business_name,
    abn: row.abn,
    businessAddress: row.business_address,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

async function getSettings(db = pool) {
  const result = await db.query(`SELECT * FROM shop_settings WHERE id = 1`);
  if (result.rows[0]) return formatSettings(result.rows[0]);
  // The migration inserts the row; this only covers a race on first start.
  const inserted = await db.query(
    `INSERT INTO shop_settings (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET id = 1 RETURNING *`
  );
  return formatSettings(inserted.rows[0]);
}

/** Australian Business Number checksum (ATO algorithm). */
function isValidAbn(value) {
  const digits = String(value || "").replace(/\s/g, "");
  if (!/^\d{11}$/.test(digits)) return false;
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const sum = digits
    .split("")
    .map(Number)
    .reduce((total, d, i) => total + (i === 0 ? d - 1 : d) * weights[i], 0);
  return sum % 89 === 0;
}

const formatAbn = (abn) => {
  const d = String(abn || "").replace(/\s/g, "");
  return d.length === 11 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : d;
};

function moneyInput(value, label, max = 500) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > max) {
    throw new ShopError(400, `${label} must be between $0 and $${max}`);
  }
  return Math.round(n * 100) / 100;
}

const textInput = (value, max) => String(value ?? "").trim().slice(0, max);

async function updateSettings(input, actor) {
  const current = await getSettings();
  const next = { ...current };

  if (input.deliveryEnabled !== undefined) next.deliveryEnabled = Boolean(input.deliveryEnabled);
  if (input.deliveryFee !== undefined) next.deliveryFee = moneyInput(input.deliveryFee, "Standard delivery");
  if (input.expressEnabled !== undefined) next.expressEnabled = Boolean(input.expressEnabled);
  if (input.expressFee !== undefined) next.expressFee = moneyInput(input.expressFee, "Express delivery");
  if (input.standardEta !== undefined) next.standardEta = textInput(input.standardEta, 80);
  if (input.expressEta !== undefined) next.expressEta = textInput(input.expressEta, 80);
  if (input.pickupEta !== undefined) next.pickupEta = textInput(input.pickupEta, 80);
  if (input.pickupEnabled !== undefined) next.pickupEnabled = Boolean(input.pickupEnabled);
  if (input.autoStatusEmails !== undefined) next.autoStatusEmails = Boolean(input.autoStatusEmails);
  if (input.freeDeliveryOver !== undefined) {
    next.freeDeliveryOver =
      input.freeDeliveryOver === null || input.freeDeliveryOver === ""
        ? null
        : moneyInput(input.freeDeliveryOver, "Free delivery threshold", 100000);
  }
  if (input.shippingRegions !== undefined) {
    const regions = Array.isArray(input.shippingRegions) ? input.shippingRegions : [];
    const clean = [...new Set(regions.map((r) => String(r).toUpperCase()))].filter((r) => AU_STATES.includes(r));
    if (next.deliveryEnabled && clean.length === 0) {
      throw new ShopError(400, "Choose at least one state or territory to deliver to");
    }
    next.shippingRegions = clean;
  }
  if (input.checkoutMinutes !== undefined) {
    const m = Number(input.checkoutMinutes);
    if (!Number.isInteger(m) || m < 30 || m > 1440) {
      throw new ShopError(400, "Checkout hold time must be 30 to 1440 minutes");
    }
    next.checkoutMinutes = m;
  }
  if (input.dispatchStudio !== undefined) {
    if (!isStudio(input.dispatchStudio)) {
      throw new ShopError(400, "Choose the location that sends out online orders");
    }
    next.dispatchStudio = input.dispatchStudio;
  }
  if (input.businessName !== undefined) next.businessName = textInput(input.businessName, 160);
  if (input.abn !== undefined) {
    const abn = String(input.abn).replace(/\s/g, "");
    if (abn && !isValidAbn(abn)) throw new ShopError(400, "That ABN is not valid");
    next.abn = abn;
  }
  if (input.businessAddress !== undefined) next.businessAddress = textInput(input.businessAddress, 500);
  if (input.gstEnabled !== undefined) next.gstEnabled = Boolean(input.gstEnabled);

  // A tax invoice must show the seller's name and ABN.
  if (next.gstEnabled && (!next.abn || !next.businessName)) {
    throw new ShopError(400, "Add the business name and a valid ABN before turning on GST tax invoices");
  }

  const updated = await pool.query(
    `
    UPDATE shop_settings
    SET delivery_enabled = $1, delivery_fee = $2, free_delivery_over = $3, dispatch_studio = $4,
        gst_enabled = $5, business_name = $6, abn = $7, business_address = $8,
        standard_eta = $9, express_enabled = $10, express_fee = $11, express_eta = $12,
        pickup_enabled = $13, pickup_eta = $14, shipping_regions = $15, checkout_minutes = $16,
        auto_status_emails = $17, updated_at = NOW(), updated_by = $18
    WHERE id = 1
    RETURNING *
    `,
    [
      next.deliveryEnabled,
      next.deliveryFee,
      next.freeDeliveryOver,
      next.dispatchStudio,
      next.gstEnabled,
      next.businessName,
      next.abn,
      next.businessAddress,
      next.standardEta,
      next.expressEnabled,
      next.expressFee,
      next.expressEta,
      next.pickupEnabled,
      next.pickupEta,
      JSON.stringify(next.shippingRegions),
      next.checkoutMinutes,
      next.autoStatusEmails,
      actor,
    ]
  );

  return { before: current, after: formatSettings(updated.rows[0]) };
}

/** Locations customers can collect from. */
function pickupStudios(settings) {
  if (!settings.pickupEnabled) return [];
  return studios().filter((s) => s.pickupEnabled);
}

/* ---------------------------------------------------------- discount codes */

const normaliseCode = (code) => String(code || "").trim().toUpperCase().replace(/\s+/g, "");

const idList = (value) =>
  (Array.isArray(value) ? value : [])
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);

function formatDiscount(row) {
  return {
    id: row.id,
    code: row.code,
    description: row.description,
    kind: row.kind,
    amount: Number(row.amount),
    minSubtotal: Number(row.min_subtotal),
    maxRedemptions: row.max_redemptions,
    redemptions: row.redemptions,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    isActive: row.is_active,
    appliesTo: row.applies_to || "all",
    productIds: idList(row.product_ids),
    categoryIds: idList(row.category_ids),
    createdAt: row.created_at,
  };
}

function checkDiscountInput(input) {
  const code = normaliseCode(input.code);
  const kind = input.kind === "fixed" ? "fixed" : "percent";
  const amount = Number(input.amount);

  if (!/^[A-Z0-9_-]{3,40}$/.test(code)) {
    throw new ShopError(400, "Codes are 3-40 letters, numbers, dashes or underscores");
  }
  if (!Number.isFinite(amount) || amount <= 0 || (kind === "percent" && amount > 100)) {
    throw new ShopError(400, kind === "percent" ? "Percent off must be 1 to 100" : "Amount off must be above $0");
  }

  const min = input.minSubtotal === undefined || input.minSubtotal === "" || input.minSubtotal === null ? 0 : Number(input.minSubtotal);
  const max =
    input.maxRedemptions === undefined || input.maxRedemptions === "" || input.maxRedemptions === null
      ? null
      : Number(input.maxRedemptions);
  if (!Number.isFinite(min) || min < 0) throw new ShopError(400, "Minimum spend must be $0 or more");
  if (max !== null && (!Number.isInteger(max) || max <= 0)) {
    throw new ShopError(400, "Usage limit must be a whole number, or empty for unlimited");
  }

  const dateOk = (d) => !d || /^\d{4}-\d{2}-\d{2}$/.test(String(d));
  const startsOn = input.startsOn || null;
  const endsOn = input.endsOn || null;
  if (!dateOk(startsOn) || !dateOk(endsOn)) throw new ShopError(400, "Dates must be valid");
  if (startsOn && endsOn && startsOn > endsOn) {
    throw new ShopError(400, "The end date must be after the start date");
  }

  const appliesTo = ["all", "products", "categories"].includes(input.appliesTo) ? input.appliesTo : "all";
  const productIds = appliesTo === "products" ? idList(input.productIds) : [];
  const categoryIds = appliesTo === "categories" ? idList(input.categoryIds) : [];
  if (appliesTo === "products" && productIds.length === 0) {
    throw new ShopError(400, "Choose at least one product for this code");
  }
  if (appliesTo === "categories" && categoryIds.length === 0) {
    throw new ShopError(400, "Choose at least one category for this code");
  }

  return {
    code,
    kind,
    amount: Math.round(amount * 100) / 100,
    description: String(input.description || "").trim().slice(0, 160),
    minSubtotal: Math.round(min * 100) / 100,
    maxRedemptions: max,
    startsOn,
    endsOn,
    appliesTo,
    productIds,
    categoryIds,
  };
}

/**
 * Finds a usable code, or explains why it cannot be used. `subtotalCents` is
 * the goods value the minimum spend is checked against. Unpaid checkouts that
 * already hold this code count towards its usage limit, so a limited code
 * cannot be over-redeemed by customers paying at the same moment.
 */
async function findDiscount(rawCode, subtotalCents, db = pool, { excludeOrderId = null, lock = false } = {}) {
  const code = normaliseCode(rawCode);
  if (!code) return null;

  const result = await db.query(
    `SELECT * FROM discount_codes WHERE code = $1 ${lock ? "FOR UPDATE" : ""}`,
    [code]
  );
  const row = result.rows[0];
  const today = sydneyNow().date;

  if (!row || !row.is_active) throw new ShopError(400, "That discount code is not valid");
  if (row.starts_on && today < row.starts_on) throw new ShopError(400, "That discount code is not active yet");
  if (row.ends_on && today > row.ends_on) throw new ShopError(400, "That discount code has expired");
  if (row.max_redemptions !== null) {
    const held = await db.query(
      `SELECT COUNT(*)::int AS n FROM orders
       WHERE discount_code = $1 AND status = 'awaiting_payment'
         AND (reservation_expires_at IS NULL OR reservation_expires_at > NOW())
         AND ($2::int IS NULL OR id <> $2)`,
      [code, excludeOrderId]
    );
    if (row.redemptions + held.rows[0].n >= row.max_redemptions) {
      throw new ShopError(400, "That discount code has been fully used");
    }
  }
  if (subtotalCents < cents(row.min_subtotal)) {
    throw new ShopError(400, `That code needs a minimum spend of $${Number(row.min_subtotal).toFixed(2)}`);
  }

  return formatDiscount(row);
}

/* ---------------------------------------------------------- availability */

/**
 * Units of each stock line held by unpaid checkouts at one location.
 * `excludeOrderId` leaves out an order's own reservations.
 */
async function reservedUnits(db, itemIds, studio, excludeOrderId = null) {
  if (!itemIds.length) return {};
  const result = await db.query(
    `
    SELECT item_id, COALESCE(SUM(qty), 0)::int AS qty
    FROM stock_reservations
    WHERE status = 'active' AND expires_at > NOW() AND studio = $2 AND item_id = ANY($1)
      AND ($3::int IS NULL OR order_id <> $3)
    GROUP BY item_id
    `,
    [itemIds, studio, excludeOrderId]
  );
  return Object.fromEntries(result.rows.map((r) => [r.item_id, r.qty]));
}

/** On-hand minus reserved, per stock line, at one location. */
async function availableUnits(db, rows, studio, excludeOrderId = null) {
  const itemIds = [...new Set(rows.map((r) => r.inventory_item_id).filter(Boolean))];
  const held = await reservedUnits(db, itemIds, studio, excludeOrderId);
  const out = {};
  for (const row of rows) {
    if (!row.inventory_item_id) continue;
    const onHand = Number((row.stock || {})[studio] || 0);
    out[row.inventory_item_id] = Math.max(0, onHand - (held[row.inventory_item_id] || 0));
  }
  return out;
}

/* ------------------------------------------------------------------ quote */

/** Merges duplicate lines and validates ids and quantities. */
function parseCart(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: "Your cart is empty" };
  }
  if (items.length > MAX_LINES) {
    return { error: `Checkout up to ${MAX_LINES} different products at a time` };
  }

  const merged = new Map();
  for (const line of items) {
    const id = Number(line?.id);
    const qty = Number(line?.qty);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(qty) || qty <= 0) {
      return { error: "Each item needs a product and a quantity of at least 1" };
    }
    merged.set(id, (merged.get(id) || 0) + qty);
  }

  for (const qty of merged.values()) {
    if (qty > MAX_QTY) return { error: `You can buy up to ${MAX_QTY} of each product online` };
  }

  return { lines: [...merged.entries()].map(([id, qty]) => ({ id, qty })) };
}

/**
 * Prices a cart from the database. Throws ShopError for anything the
 * customer must fix (unavailable product, bad code, no stock, region).
 *
 * Returns every amount in cents plus a dollars view for the API.
 */
async function quote(
  { items, fulfilment, pickupStudio, discountCode, shippingMethod, state },
  db = pool,
  { excludeOrderId = null, lockDiscount = false } = {}
) {
  const { lines, error } = parseCart(items);
  if (error) throw new ShopError(400, error);

  const settings = await getSettings(db);
  const mode = fulfilment === "delivery" ? "delivery" : "pickup";
  const method = mode === "pickup" ? "pickup" : shippingMethod === "express" ? "express" : "standard";

  if (mode === "pickup") {
    if (!settings.pickupEnabled) throw new ShopError(400, "Studio pick-up is not available. Choose delivery.");
    if (!pickupStudios(settings).some((s) => s.k === pickupStudio)) {
      throw new ShopError(400, "Choose the studio you will collect from");
    }
  }
  if (mode === "delivery") {
    if (!settings.deliveryEnabled) {
      throw new ShopError(400, "Delivery is not available. Choose free studio pick-up.");
    }
    if (method === "express" && !settings.expressEnabled) {
      throw new ShopError(400, "Express delivery is not available. Choose standard delivery.");
    }
    if (state) {
      const st = String(state).toUpperCase();
      if (!settings.shippingRegions.includes(st)) {
        throw new ShopError(400, `Sorry, we do not deliver to ${st} yet. Choose studio pick-up.`);
      }
    }
  }

  // Pick-up comes off that studio's shelf; deliveries off the online
  // fulfilment location chosen in Shop settings.
  const stockStudio = mode === "pickup" ? pickupStudio : settings.dispatchStudio;

  const found = await db.query(
    `
    SELECT p.id, p.name, p.price, p.sale_price, p.inventory_item_id, p.category_id, i.stock
    FROM products p
    LEFT JOIN inventory_items i ON i.id = p.inventory_item_id
    WHERE p.id = ANY($1) AND p.is_active = TRUE AND p.archived_at IS NULL
    `,
    [lines.map((l) => l.id)]
  );
  const byId = Object.fromEntries(found.rows.map((p) => [p.id, p]));
  const available = await availableUnits(db, found.rows, stockStudio, excludeOrderId);

  // Several products can share one stock line (e.g. a gift set and a single).
  const wanted = {};
  for (const line of lines) {
    const p = byId[line.id];
    if (p?.inventory_item_id) wanted[p.inventory_item_id] = (wanted[p.inventory_item_id] || 0) + line.qty;
  }

  const priced = lines.map((line) => {
    const product = byId[line.id];
    const unitCents = product ? effectivePriceCents(product) : null;
    if (!product || unitCents === null || unitCents <= 0) {
      throw new ShopError(
        409,
        "One of the products in your cart is no longer available. Please review your cart.",
        { productId: line.id }
      );
    }

    // Products linked to a stock line can only be sold while it is available.
    if (product.inventory_item_id) {
      const free = available[product.inventory_item_id] ?? 0;
      if (free < wanted[product.inventory_item_id]) {
        const where = studioByKey(stockStudio)?.short || stockStudio;
        throw new ShopError(
          409,
          free > 0
            ? `Only ${free} of ${product.name} available ${mode === "pickup" ? `at ${where}` : "for delivery"}.`
            : `${product.name} is out of stock ${mode === "pickup" ? `at ${where}` : "for delivery"}.`,
          { productId: line.id, available: free }
        );
      }
    }

    return {
      id: line.id,
      name: product.name,
      qty: line.qty,
      unitCents,
      regularCents: cents(product.price),
      categoryId: product.category_id,
      inventoryItemId: product.inventory_item_id || null,
    };
  });

  const subtotalCents = priced.reduce((n, l) => n + l.unitCents * l.qty, 0);

  // Discounts apply to goods only, never to delivery. A product or category
  // code only discounts the matching lines.
  let discount = null;
  let discountCents = 0;
  if (discountCode && normaliseCode(discountCode)) {
    discount = await findDiscount(discountCode, subtotalCents, db, { excludeOrderId, lock: lockDiscount });
    const eligible = priced.filter((l) =>
      discount.appliesTo === "products"
        ? discount.productIds.includes(l.id)
        : discount.appliesTo === "categories"
          ? discount.categoryIds.includes(Number(l.categoryId))
          : true
    );
    const eligibleCents = eligible.reduce((n, l) => n + l.unitCents * l.qty, 0);
    if (eligibleCents === 0) {
      throw new ShopError(400, "That code does not apply to anything in your cart");
    }
    discountCents =
      discount.kind === "percent"
        ? Math.round((eligibleCents * discount.amount) / 100)
        : Math.min(eligibleCents, cents(discount.amount));
  }

  const goodsCents = subtotalCents - discountCents;
  const freeDelivery =
    mode === "delivery" &&
    method === "standard" &&
    settings.freeDeliveryOver !== null &&
    goodsCents >= cents(settings.freeDeliveryOver);
  const deliveryCents =
    mode !== "delivery"
      ? 0
      : method === "express"
        ? cents(settings.expressFee)
        : freeDelivery
          ? 0
          : cents(settings.deliveryFee);
  const totalCents = goodsCents + deliveryCents;

  // GST-inclusive prices: the GST component of a taxable supply is 1/11.
  const gstCents = settings.gstEnabled ? Math.round(totalCents / 11) : 0;
  const eta = mode === "pickup" ? settings.pickupEta : method === "express" ? settings.expressEta : settings.standardEta;

  return {
    settings,
    fulfilment: mode,
    shippingMethod: method,
    eta,
    pickupStudio: mode === "pickup" ? pickupStudio : null,
    stockStudio,
    lines: priced,
    discount,
    cents: {
      subtotal: subtotalCents,
      discount: discountCents,
      delivery: deliveryCents,
      total: totalCents,
      gst: gstCents,
    },
    view: {
      items: priced.map((l) => ({
        id: l.id,
        name: l.name,
        qty: l.qty,
        unitPrice: dollars(l.unitCents),
        regularPrice: dollars(l.regularCents),
        lineTotal: dollars(l.unitCents * l.qty),
      })),
      subtotal: dollars(subtotalCents),
      discount: dollars(discountCents),
      discountCode: discount ? discount.code : null,
      discountLabel: discount
        ? discount.kind === "percent"
          ? `${discount.code} (${discount.amount}% off)`
          : `${discount.code} ($${discount.amount.toFixed(2)} off)`
        : null,
      delivery: dollars(deliveryCents),
      shippingMethod: method,
      eta,
      freeDelivery,
      total: dollars(totalCents),
      gstIncluded: dollars(gstCents),
      gstRegistered: settings.gstEnabled,
      currency: "aud",
    },
  };
}

/** Stable hash of what is being bought and by whom, to recognise a repeated submit. */
function fingerprint(q, customer = {}) {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify([
        q.lines.map((l) => [l.id, l.qty, l.unitCents]),
        q.fulfilment,
        q.shippingMethod,
        q.pickupStudio,
        q.discount?.code || null,
        q.cents.total,
        customer,
      ])
    )
    .digest("hex");
}

/* --------------------------------------------------------------- invoices */

function invoiceSecret() {
  return process.env.INVOICE_SECRET || process.env.ADMIN_JWT_SECRET || "dev-invoice-secret";
}

/** Unguessable token so a customer can open their own invoice link. */
const invoiceToken = (orderNumber) =>
  crypto.createHmac("sha256", invoiceSecret()).update(`invoice:${orderNumber}`).digest("hex").slice(0, 32);

function invoiceTokenValid(orderNumber, token) {
  const expected = Buffer.from(invoiceToken(orderNumber));
  const given = Buffer.from(String(token || ""));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

module.exports = {
  ShopError,
  MAX_QTY,
  AU_STATES,
  cents,
  dollars,
  effectivePriceCents,
  getSettings,
  updateSettings,
  pickupStudios,
  isValidAbn,
  formatAbn,
  normaliseCode,
  formatDiscount,
  checkDiscountInput,
  findDiscount,
  reservedUnits,
  availableUnits,
  parseCart,
  quote,
  fingerprint,
  invoiceToken,
  invoiceTokenValid,
};
