// Online store rules in one place: settings, discount codes, stock
// availability and the price quote. The cart, Stripe Checkout and the
// confirmation email all use quote(), so they can never disagree.
//
// All money is handled in integer cents. Prices are GST-inclusive.

const crypto = require("crypto");
const pool = require("../config/db");
const { STUDIOS } = require("../db/salon-data");
const { sydneyNow } = require("../utils/schedule");

const STUDIO_KEYS = STUDIOS.map((s) => s.k);
const MAX_LINES = 30;
const MAX_QTY = 10;

class ShopError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const cents = (amount) => Math.round(Number(amount || 0) * 100);
const dollars = (value) => Math.round(value) / 100;

/* ---------------------------------------------------------------- settings */

function formatSettings(row) {
  return {
    deliveryEnabled: row.delivery_enabled,
    deliveryFee: Number(row.delivery_fee),
    freeDeliveryOver: row.free_delivery_over === null ? null : Number(row.free_delivery_over),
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

async function updateSettings(input, actor) {
  const current = await getSettings();
  const next = { ...current };

  if (input.deliveryEnabled !== undefined) next.deliveryEnabled = Boolean(input.deliveryEnabled);
  if (input.deliveryFee !== undefined) {
    const fee = Number(input.deliveryFee);
    if (!Number.isFinite(fee) || fee < 0 || fee > 500) {
      throw new ShopError(400, "Delivery fee must be between $0 and $500");
    }
    next.deliveryFee = Math.round(fee * 100) / 100;
  }
  if (input.freeDeliveryOver !== undefined) {
    if (input.freeDeliveryOver === null || input.freeDeliveryOver === "") {
      next.freeDeliveryOver = null;
    } else {
      const over = Number(input.freeDeliveryOver);
      if (!Number.isFinite(over) || over < 0 || over > 100000) {
        throw new ShopError(400, "Free delivery threshold must be a positive amount, or empty");
      }
      next.freeDeliveryOver = Math.round(over * 100) / 100;
    }
  }
  if (input.dispatchStudio !== undefined) {
    if (!STUDIO_KEYS.includes(input.dispatchStudio)) {
      throw new ShopError(400, "Choose the studio that sends out deliveries");
    }
    next.dispatchStudio = input.dispatchStudio;
  }
  if (input.businessName !== undefined) {
    next.businessName = String(input.businessName).trim().slice(0, 160);
  }
  if (input.abn !== undefined) {
    const abn = String(input.abn).replace(/\s/g, "");
    if (abn && !isValidAbn(abn)) throw new ShopError(400, "That ABN is not valid");
    next.abn = abn;
  }
  if (input.businessAddress !== undefined) {
    next.businessAddress = String(input.businessAddress).trim().slice(0, 500);
  }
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
        updated_at = NOW(), updated_by = $9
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
      actor,
    ]
  );

  return { before: current, after: formatSettings(updated.rows[0]) };
}

/* ---------------------------------------------------------- discount codes */

const normaliseCode = (code) => String(code || "").trim().toUpperCase().replace(/\s+/g, "");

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

  const min = input.minSubtotal === undefined || input.minSubtotal === "" ? 0 : Number(input.minSubtotal);
  const max =
    input.maxRedemptions === undefined || input.maxRedemptions === "" || input.maxRedemptions === null
      ? null
      : Number(input.maxRedemptions);
  if (!Number.isFinite(min) || min < 0) throw new ShopError(400, "Minimum spend must be $0 or more");
  if (max !== null && (!Number.isInteger(max) || max <= 0)) {
    throw new ShopError(400, "Usage limit must be a whole number, or empty for unlimited");
  }

  const startsOn = input.startsOn || null;
  const endsOn = input.endsOn || null;
  if (startsOn && endsOn && startsOn > endsOn) {
    throw new ShopError(400, "The end date must be after the start date");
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
  };
}

/**
 * Finds a usable code, or explains why it cannot be used. `subtotalCents` is
 * the goods value the code would apply to.
 */
async function findDiscount(rawCode, subtotalCents, db = pool) {
  const code = normaliseCode(rawCode);
  if (!code) return null;

  const result = await db.query(`SELECT * FROM discount_codes WHERE code = $1`, [code]);
  const row = result.rows[0];
  const today = sydneyNow().date;

  if (!row || !row.is_active) throw new ShopError(400, "That discount code is not valid");
  if (row.starts_on && today < row.starts_on) throw new ShopError(400, "That discount code is not active yet");
  if (row.ends_on && today > row.ends_on) throw new ShopError(400, "That discount code has expired");
  if (row.max_redemptions !== null && row.redemptions >= row.max_redemptions) {
    throw new ShopError(400, "That discount code has been fully used");
  }
  if (subtotalCents < cents(row.min_subtotal)) {
    throw new ShopError(
      400,
      `That code needs a minimum spend of $${Number(row.min_subtotal).toFixed(2)}`
    );
  }

  return formatDiscount(row);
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
 * customer must fix (unavailable product, bad code, no stock).
 *
 * Returns every amount in cents plus a dollars view for the API.
 */
async function quote({ items, fulfilment, pickupStudio, discountCode }, db = pool) {
  const { lines, error } = parseCart(items);
  if (error) throw new ShopError(400, error);

  const settings = await getSettings(db);
  const mode = fulfilment === "delivery" ? "delivery" : "pickup";

  if (mode === "pickup" && !STUDIO_KEYS.includes(pickupStudio)) {
    throw new ShopError(400, "Choose the studio you will collect from");
  }
  if (mode === "delivery" && !settings.deliveryEnabled) {
    throw new ShopError(400, "Delivery is not available. Choose free studio pick-up.");
  }

  const stockStudio = mode === "pickup" ? pickupStudio : settings.dispatchStudio;

  const found = await db.query(
    `
    SELECT p.id, p.name, p.price, p.inventory_item_id, i.stock
    FROM products p
    LEFT JOIN inventory_items i ON i.id = p.inventory_item_id
    WHERE p.id = ANY($1) AND p.is_active = TRUE
    `,
    [lines.map((l) => l.id)]
  );
  const byId = Object.fromEntries(found.rows.map((p) => [p.id, p]));

  const priced = lines.map((line) => {
    const product = byId[line.id];
    if (!product || product.price === null || Number(product.price) <= 0) {
      throw new ShopError(
        409,
        "One of the products in your cart is no longer available. Please review your cart.",
        { productId: line.id }
      );
    }

    // Products linked to a stock line can only be sold while it is on the shelf.
    if (product.inventory_item_id) {
      const onHand = Number((product.stock || {})[stockStudio] || 0);
      if (onHand < line.qty) {
        const where = STUDIOS.find((s) => s.k === stockStudio)?.short || stockStudio;
        throw new ShopError(
          409,
          onHand > 0
            ? `Only ${onHand} of ${product.name} available ${mode === "pickup" ? `at ${where}` : "for delivery"}.`
            : `${product.name} is out of stock ${mode === "pickup" ? `at ${where}` : "for delivery"}.`,
          { productId: line.id, available: onHand }
        );
      }
    }

    return {
      id: line.id,
      name: product.name,
      qty: line.qty,
      unitCents: cents(product.price),
      inventoryItemId: product.inventory_item_id || null,
    };
  });

  const subtotalCents = priced.reduce((n, l) => n + l.unitCents * l.qty, 0);

  // Discounts apply to goods only, never to delivery.
  let discount = null;
  let discountCents = 0;
  if (discountCode && normaliseCode(discountCode)) {
    discount = await findDiscount(discountCode, subtotalCents, db);
    discountCents =
      discount.kind === "percent"
        ? Math.round((subtotalCents * discount.amount) / 100)
        : Math.min(subtotalCents, cents(discount.amount));
  }

  const goodsCents = subtotalCents - discountCents;
  const freeDelivery =
    mode === "delivery" &&
    settings.freeDeliveryOver !== null &&
    goodsCents >= cents(settings.freeDeliveryOver);
  const deliveryCents = mode === "delivery" && !freeDelivery ? cents(settings.deliveryFee) : 0;
  const totalCents = goodsCents + deliveryCents;

  // GST-inclusive prices: the GST component of a taxable supply is 1/11.
  const gstCents = settings.gstEnabled ? Math.round(totalCents / 11) : 0;

  return {
    settings,
    fulfilment: mode,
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
      freeDelivery,
      total: dollars(totalCents),
      gstIncluded: dollars(gstCents),
      gstRegistered: settings.gstEnabled,
      currency: "aud",
    },
  };
}

/** Stable hash of what is being bought, to recognise a repeated submit. */
function fingerprint(q) {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify([
        q.lines.map((l) => [l.id, l.qty, l.unitCents]),
        q.fulfilment,
        q.pickupStudio,
        q.discount?.code || null,
        q.cents.total,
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
  cents,
  dollars,
  getSettings,
  updateSettings,
  isValidAbn,
  formatAbn,
  normaliseCode,
  formatDiscount,
  checkDiscountInput,
  findDiscount,
  parseCart,
  quote,
  fingerprint,
  invoiceToken,
  invoiceTokenValid,
};
