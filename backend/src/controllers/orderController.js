// Online store checkout, orders and Stripe.
//
// Flow:
//   1. POST /api/checkout/quote   - the cart asks the server for prices,
//                                    discount, delivery, GST and total.
//   2. POST /api/checkout         - customer details and delivery address are
//                                    validated; in ONE transaction, with the
//                                    stock rows locked, the order is stored
//                                    (awaiting_payment) and its units are
//                                    reserved. Then a Stripe Checkout Session
//                                    is created for exactly that amount in AUD.
//   3. Stripe webhook / status    - on payment the order is confirmed ONCE in a
//                                    locked transaction: payment recorded,
//                                    discount use counted, reserved stock
//                                    deducted, confirmation email sent.
//   4. Failures, expiry and customer cancels release the reservation.
//
// Every Stripe event id is recorded, so a redelivered event does nothing, and
// each step also checks the order's own state, so even a replay with a new
// event id cannot deduct stock twice.

const pool = require("../config/db");
const { studioByKey, studioName } = require("../services/locationService");
const { getStripe, stripeEnabled, siteUrl } = require("../utils/stripe");
const { sendEmail } = require("../utils/emailService");
const {
  orderReceivedTemplate,
  orderStatusTemplate,
  orderRefundTemplate,
} = require("../utils/emailTemplates");
const { invoiceHtml } = require("../utils/invoice");
const { notifyBooking } = require("../utils/bookingEmails");
const { applyMove } = require("./inventoryController");
const { audit } = require("../utils/audit");
const {
  confirmOnlinePayment,
  expireHold,
  recordBookingRefund,
} = require("../services/bookingService");
const {
  ShopError,
  MAX_QTY,
  AU_STATES,
  cents,
  fingerprint,
  getSettings,
  invoiceToken,
  invoiceTokenValid,
  parseCart,
  pickupStudios,
  quote,
} = require("../services/shopService");

// Statuses staff set by hand on a paid order. Payment states come from Stripe.
const ORDER_STATUSES = [
  "awaiting_payment",
  "payment_received",
  "processing",
  "packed",
  "shipped",
  "delivered",
  "ready_for_pickup",
  "collected",
  "cancelled",
  "refunded",
];
const ADMIN_STATUSES = [
  "payment_received",
  "processing",
  "packed",
  "shipped",
  "delivered",
  "ready_for_pickup",
  "collected",
  "cancelled",
];
const UNPAID = ["awaiting_payment", "expired", "payment_failed"];
const PAID_STATES = ["paid", "partially_refunded", "refunded"];

function handle(res, next, error) {
  if (error instanceof ShopError) {
    return res.status(error.status).json({ error: error.message, ...error.extra });
  }
  return next(error);
}

const REF_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function makeOrderNumber() {
  let out = "BBH-S";
  for (let i = 0; i < 8; i++) out += REF_CHARS[require("crypto").randomInt(REF_CHARS.length)];
  return out;
}

// The API's public address. Behind Nginx it is the site's own /api; in local
// development (separate ports) set PUBLIC_API_URL=http://localhost:5000/api.
const publicApiUrl = () => (process.env.PUBLIC_API_URL || `${siteUrl()}/api`).replace(/\/$/, "");

const invoiceUrlFor = (orderNumber) =>
  `${publicApiUrl()}/orders/${encodeURIComponent(orderNumber)}/invoice?t=${invoiceToken(orderNumber)}`;

async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/* ------------------------------------------------------ customer details */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const text = (value, max) => String(value ?? "").trim().replace(/\s+/g, " ").slice(0, max);

/**
 * Validates the checkout form. Contact details are always required; the
 * delivery address only for delivery. Australian formats.
 */
function checkCustomer(body, fulfilment) {
  const c = body.customer || {};
  const a = body.address || {};

  const customer = {
    firstName: text(c.firstName, 100),
    lastName: text(c.lastName, 100),
    email: text(c.email, 150).toLowerCase(),
    phone: text(c.phone, 30),
  };

  if (!customer.firstName) throw new ShopError(400, "Enter your first name", { field: "firstName" });
  if (!customer.lastName) throw new ShopError(400, "Enter your last name", { field: "lastName" });
  if (!EMAIL_RE.test(customer.email)) throw new ShopError(400, "Enter a valid email address", { field: "email" });
  const digits = customer.phone.replace(/\D/g, "");
  if (!/^[+\d\s()-]+$/.test(customer.phone) || digits.length < 8 || digits.length > 15) {
    throw new ShopError(400, "Enter a valid mobile number", { field: "phone" });
  }

  const address = {
    street: text(a.street, 200),
    unit: text(a.unit, 60),
    suburb: text(a.suburb, 100),
    state: text(a.state, 10).toUpperCase(),
    postcode: text(a.postcode, 10),
    country: "Australia",
    instructions: String(a.instructions ?? "").trim().slice(0, 500),
  };

  if (fulfilment === "delivery") {
    if (!address.street) throw new ShopError(400, "Enter the street address", { field: "street" });
    if (!address.suburb) throw new ShopError(400, "Enter the suburb or city", { field: "suburb" });
    if (!AU_STATES.includes(address.state)) throw new ShopError(400, "Choose the state", { field: "state" });
    if (!/^\d{4}$/.test(address.postcode)) {
      throw new ShopError(400, "Enter a 4-digit Australian postcode", { field: "postcode" });
    }
    if (a.country && !/^(australia|au)$/i.test(String(a.country).trim())) {
      throw new ShopError(400, "We only deliver within Australia", { field: "country" });
    }
  }

  return { customer, address };
}

/* ------------------------------------------------------------ public API */

async function getCheckoutConfig(req, res, next) {
  try {
    const settings = await getSettings();
    res.json({
      enabled: stripeEnabled(),
      currency: "aud",
      deliveryEnabled: settings.deliveryEnabled,
      deliveryFee: settings.deliveryEnabled ? settings.deliveryFee : null,
      freeDeliveryOver: settings.deliveryEnabled ? settings.freeDeliveryOver : null,
      standardEta: settings.standardEta,
      expressEnabled: settings.deliveryEnabled && settings.expressEnabled,
      expressFee: settings.deliveryEnabled && settings.expressEnabled ? settings.expressFee : null,
      expressEta: settings.expressEta,
      shippingRegions: settings.shippingRegions,
      pickupEnabled: settings.pickupEnabled,
      pickupEta: settings.pickupEta,
      gstRegistered: settings.gstEnabled,
      pickupStudios: pickupStudios(settings).map((s) => ({
        k: s.k,
        name: s.name,
        short: s.short,
        address: s.address,
      })),
      states: AU_STATES,
      maxQty: MAX_QTY,
    });
  } catch (error) {
    next(error);
  }
}

const quoteInput = (body) => ({
  items: body?.items,
  fulfilment: body?.fulfilment,
  shippingMethod: body?.shippingMethod,
  pickupStudio: body?.pickupStudio,
  discountCode: body?.discountCode,
  state: body?.address?.state || body?.state,
});

async function postQuote(req, res, next) {
  try {
    const q = await quote(quoteInput(req.body));
    res.json(q.view);
  } catch (error) {
    handle(res, next, error);
  }
}

async function expireSession(stripe, sessionId) {
  if (!stripe || !sessionId) return;
  try {
    await stripe.checkout.sessions.expire(sessionId);
  } catch (error) {
    // Already expired or completed: nothing to expire.
    console.warn(`Could not expire ${sessionId}:`, error.message);
  }
}

/** Gives an unpaid order's held units back. Safe to repeat. */
async function releaseReservations(db, orderId) {
  await db.query(
    `UPDATE stock_reservations SET status = 'released', updated_at = NOW()
     WHERE order_id = $1 AND status = 'active'`,
    [orderId]
  );
}

/** Closes an unpaid checkout: status, payment status and reservation. */
async function closeUnpaidOrder(orderId, status, paymentStatus, note) {
  return withTransaction(async (db) => {
    const updated = await db.query(
      `UPDATE orders SET status = $2, payment_status = $3, updated_at = NOW()
       WHERE id = $1 AND status = 'awaiting_payment'
       RETURNING id`,
      [orderId, status, paymentStatus]
    );
    if (updated.rowCount === 0) return false;
    await releaseReservations(db, orderId);
    await db.query(
      `INSERT INTO order_status_history (order_id, status, note, actor) VALUES ($1, $2, $3, 'system')`,
      [orderId, status, note]
    );
    return true;
  });
}

async function createCheckout(req, res, next) {
  try {
    const stripe = getStripe();

    if (!stripe) {
      return res.status(503).json({ error: "Online checkout is not available right now." });
    }

    const body = req.body || {};
    const checkoutKey = String(body.checkoutKey || "");
    if (checkoutKey && !/^[A-Za-z0-9-]{16,64}$/.test(checkoutKey)) {
      return res.status(400).json({ error: "Invalid checkout reference" });
    }

    const fulfilment = body.fulfilment === "delivery" ? "delivery" : "pickup";
    const { customer, address } = checkCustomer(body, fulfilment);

    // A first pass outside the transaction gives fast, friendly errors.
    const preview = await quote(quoteInput(body));
    if (preview.cents.total < 50) {
      return res.status(400).json({ error: "The order total must be at least $0.50" });
    }

    const fp = fingerprint(preview, { customer, address });

    // Same browser checkout submitted again (double click, back button):
    // reuse the open session instead of creating a second order.
    if (checkoutKey) {
      const open = await pool.query(
        `SELECT * FROM orders WHERE checkout_key = $1 AND status = 'awaiting_payment'
         ORDER BY created_at DESC`,
        [checkoutKey]
      );

      for (const row of open.rows) {
        const fresh =
          row.reservation_expires_at &&
          new Date(row.reservation_expires_at).getTime() - Date.now() > 15 * 60000;
        if (row.checkout_fingerprint === fp && row.checkout_url && fresh) {
          return res.json({ url: row.checkout_url, orderNumber: row.order_number, reused: true });
        }
        // The cart changed: close the old checkout so it can never be paid,
        // and give its units back.
        await expireSession(stripe, row.stripe_session_id);
        await closeUnpaidOrder(row.id, "expired", "unpaid", "Replaced by a new checkout");
      }
    }

    const settings = await getSettings();
    const minutes = settings.checkoutMinutes;

    // 1. Store the order, its lines and its stock reservation in one
    //    transaction. The stock rows are locked first, so two customers
    //    reaching for the last unit are served one after the other and the
    //    second is told it has gone.
    const { order, q } = await withTransaction(async (db) => {
      const productRows = await db.query(
        `SELECT DISTINCT inventory_item_id FROM products WHERE id = ANY($1) AND inventory_item_id IS NOT NULL`,
        [preview.lines.map((l) => l.id)]
      );
      const itemIds = productRows.rows.map((r) => r.inventory_item_id).sort();
      if (itemIds.length) {
        await db.query(`SELECT id FROM inventory_items WHERE id = ANY($1) ORDER BY id FOR UPDATE`, [itemIds]);
      }

      const locked = await quote(quoteInput(body), db, { lockDiscount: true });
      if (locked.cents.total < 50) throw new ShopError(400, "The order total must be at least $0.50");

      let row;
      for (let attempt = 0; attempt < 5 && !row; attempt++) {
        const inserted = await db.query(
          `
          INSERT INTO orders (
            order_number, first_name, last_name, email, phone, address, unit, city, state, postcode,
            country, delivery_instructions, subtotal, total, status, fulfilment, shipping_method,
            shipping_eta, pickup_studio, fulfil_studio, delivery_fee, currency, discount_code,
            discount_amount, gst_amount, gst_registered, payment_status, checkout_key,
            checkout_fingerprint, reservation_expires_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'awaiting_payment',
                  $15, $16, $17, $18, $19, $20, 'aud', $21, $22, $23, $24, 'unpaid', $25, $26,
                  NOW() + ($27::int * INTERVAL '1 minute'))
          ON CONFLICT (order_number) DO NOTHING
          RETURNING *
          `,
          [
            makeOrderNumber(),
            customer.firstName,
            customer.lastName,
            customer.email,
            customer.phone,
            fulfilment === "delivery" ? address.street : `Pick-up: ${studioName(locked.pickupStudio)}`,
            fulfilment === "delivery" ? address.unit : "",
            fulfilment === "delivery" ? address.suburb : "",
            fulfilment === "delivery" ? address.state : "",
            fulfilment === "delivery" ? address.postcode : "",
            "Australia",
            fulfilment === "delivery" ? address.instructions : "",
            locked.cents.subtotal / 100,
            locked.cents.total / 100,
            locked.fulfilment,
            locked.shippingMethod,
            locked.eta,
            locked.pickupStudio,
            locked.stockStudio,
            locked.cents.delivery / 100,
            locked.discount ? locked.discount.code : null,
            locked.cents.discount / 100,
            locked.cents.gst / 100,
            locked.settings.gstEnabled,
            checkoutKey || null,
            fp,
            minutes + 10,
          ]
        );
        row = inserted.rows[0];
      }

      if (!row) throw new Error("Could not allocate an order number");

      for (const line of locked.lines) {
        await db.query(
          `INSERT INTO order_items (order_id, product_id, product_name, quantity, price)
           VALUES ($1, $2, $3, $4, $5)`,
          [row.id, line.id, line.name, line.qty, line.unitCents / 100]
        );
        if (line.inventoryItemId) {
          await db.query(
            `INSERT INTO stock_reservations (order_id, item_id, studio, qty, expires_at)
             VALUES ($1, $2, $3, $4, $5)`,
            [row.id, line.inventoryItemId, locked.stockStudio, line.qty, row.reservation_expires_at]
          );
        }
      }

      await db.query(
        `INSERT INTO order_status_history (order_id, status, note, actor)
         VALUES ($1, 'awaiting_payment', 'Checkout started', 'customer')`,
        [row.id]
      );

      return { order: row, q: locked };
    });

    // 2. A Stripe Checkout Session for exactly that order, in AUD.
    const base = siteUrl();
    let session;

    try {
      // A one-off coupon shows the discount on Stripe's page and receipt.
      let coupon = null;
      if (q.cents.discount > 0) {
        coupon = await stripe.coupons.create(
          {
            amount_off: q.cents.discount,
            currency: "aud",
            duration: "once",
            max_redemptions: 1,
            name: q.view.discountLabel.slice(0, 40),
          },
          { idempotencyKey: `coupon-${order.order_number}` }
        );
      }

      const shippingLabel =
        q.shippingMethod === "express"
          ? "Express delivery"
          : q.view.freeDelivery
            ? "Free standard delivery"
            : "Standard delivery";

      session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          currency: "aud",
          customer_email: customer.email,
          client_reference_id: order.order_number,
          line_items: q.lines.map((line) => ({
            quantity: line.qty,
            price_data: {
              currency: "aud",
              unit_amount: line.unitCents,
              product_data: { name: line.name },
            },
          })),
          ...(coupon ? { discounts: [{ coupon: coupon.id }] } : {}),
          ...(q.fulfilment === "delivery"
            ? {
                shipping_options: [
                  {
                    shipping_rate_data: {
                      type: "fixed_amount",
                      display_name: `${shippingLabel} (${q.eta})`.slice(0, 100),
                      fixed_amount: { amount: q.cents.delivery, currency: "aud" },
                    },
                  },
                ],
              }
            : {}),
          // Cards, Apple Pay, Google Pay and Afterpay are switched on in the
          // Stripe Dashboard (dynamic payment methods).
          ...(process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION
            ? { payment_method_configuration: process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION }
            : {}),
          metadata: { kind: "shop_order", orderId: String(order.id), orderNumber: order.order_number },
          payment_intent_data: {
            description: `Brow Beauty Hub order ${order.order_number}`,
            metadata: { kind: "shop_order", orderId: String(order.id), orderNumber: order.order_number },
          },
          expires_at: Math.floor(Date.now() / 1000) + minutes * 60,
          success_url: `${base}/shop/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${base}/checkout?checkout=cancelled&order=${encodeURIComponent(order.order_number)}`,
        },
        { idempotencyKey: `shop-order-${order.order_number}` }
      );
    } catch (stripeError) {
      await closeUnpaidOrder(order.id, "expired", "unpaid", "Payment page could not be created");
      console.error("Stripe checkout could not be created:", stripeError.message);
      return res.status(502).json({ error: "We could not start checkout. Please try again." });
    }

    await pool.query(
      `UPDATE orders SET stripe_session_id = $2, checkout_url = $3 WHERE id = $1`,
      [order.id, session.id, session.url]
    );

    res.status(201).json({ url: session.url, orderNumber: order.order_number });
  } catch (error) {
    handle(res, next, error);
  }
}

/**
 * The customer pressed "back" on Stripe's page. Their checkout is closed so it
 * can no longer be paid, the held units are released, and the cart stays in
 * their browser.
 */
async function cancelCheckout(req, res, next) {
  try {
    const orderNumber = String(req.body?.orderNumber || "");
    const checkoutKey = String(req.body?.checkoutKey || "");

    const found = await pool.query(
      `SELECT * FROM orders WHERE order_number = $1 AND checkout_key = $2`,
      [orderNumber, checkoutKey]
    );
    const order = found.rows[0];

    if (!order) return res.status(404).json({ error: "Unknown checkout" });
    if (order.status !== "awaiting_payment") return res.json({ status: order.status });

    const stripe = getStripe();

    // Paid in another tab just before cancelling? Then confirm, never cancel.
    if (stripe && order.stripe_session_id) {
      try {
        const session = await stripe.checkout.sessions.retrieve(order.stripe_session_id);
        if (session.payment_status === "paid") {
          const confirmed = await confirmShopOrder(session);
          if (confirmed) await sendOrderReceivedEmail(confirmed);
          const now = await pool.query(`SELECT status FROM orders WHERE id = $1`, [order.id]);
          return res.json({ status: now.rows[0].status });
        }
      } catch (error) {
        console.warn("Cancel check failed:", error.message);
      }
      await expireSession(stripe, order.stripe_session_id);
    }

    await closeUnpaidOrder(order.id, "expired", "unpaid", "Customer left the payment page");

    res.json({ status: "expired" });
  } catch (error) {
    next(error);
  }
}

/** Customer-facing status for the success page. No address details. */
async function getCheckoutStatus(req, res, next) {
  try {
    const sessionId = String(req.params.sessionId || "");
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
      return res.status(404).json({ error: "Unknown checkout" });
    }

    const found = await pool.query(`SELECT id, status FROM orders WHERE stripe_session_id = $1`, [
      sessionId,
    ]);

    if (found.rowCount === 0) return res.status(404).json({ error: "Unknown checkout" });

    // If the webhook has not landed yet, ask Stripe directly (server to
    // Stripe with the secret key; nothing from the browser is trusted).
    const stripe = getStripe();
    if (found.rows[0].status === "awaiting_payment" && stripe) {
      try {
        const session = await stripe.checkout.sessions.retrieve(sessionId);
        const order = await confirmShopOrder(session);
        if (order) await sendOrderReceivedEmail(order);
      } catch (stripeError) {
        console.error("Checkout status check failed:", stripeError.message);
      }
    }

    const order = await getOrderWithItems(found.rows[0].id);
    const paid = PAID_STATES.includes(order.paymentStatus);

    res.json({
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paid,
      fulfilment: order.fulfilment,
      shippingMethod: order.shippingMethod,
      eta: order.shippingEta,
      pickupStudio: order.pickupStudioName,
      email: order.customer.email ? `${order.customer.email.slice(0, 1)}•••@${order.customer.email.split("@")[1] || ""}` : "",
      items: order.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price })),
      subtotal: order.subtotal,
      discount: order.discountAmount,
      discountCode: order.discountCode,
      deliveryFee: order.deliveryFee,
      total: order.total,
      gstIncluded: order.gstAmount,
      gstRegistered: order.gstRegistered,
      invoiceUrl: paid ? invoiceUrlFor(order.orderNumber) : null,
    });
  } catch (error) {
    next(error);
  }
}

/** Receipt or tax invoice as a printable page, opened from the email link. */
async function getInvoice(req, res, next) {
  try {
    const orderNumber = String(req.params.orderNumber || "");

    if (!invoiceTokenValid(orderNumber, req.query.t)) {
      return res.status(404).type("text/plain").send("Invoice not found");
    }

    const found = await pool.query(`SELECT id FROM orders WHERE order_number = $1`, [orderNumber]);
    if (found.rowCount === 0) return res.status(404).type("text/plain").send("Invoice not found");

    const order = await getOrderWithItems(found.rows[0].id);
    if (!PAID_STATES.includes(order.paymentStatus)) {
      return res.status(404).type("text/plain").send("Invoice not found");
    }

    // The invoice page has its own inline styles and no scripts.
    res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:");
    res.type("html").send(invoiceHtml(order, await getSettings()));
  } catch (error) {
    next(error);
  }
}

/* -------------------------------------------------------------- shaping */

function shapeOrder(order, itemRows, historyRows = []) {
  const fulfilStudio = order.fulfil_studio || order.pickup_studio || null;
  return {
    id: order.id,
    orderNumber: order.order_number,
    customer: {
      firstName: order.first_name,
      lastName: order.last_name,
      email: order.email,
      phone: order.phone,
      // Kept for older screens: street, suburb and postcode.
      address: order.address,
      city: order.city,
      postcode: order.postcode,
      notes: order.notes,
    },
    deliveryAddress:
      order.fulfilment === "delivery"
        ? {
            street: order.address,
            unit: order.unit || "",
            suburb: order.city,
            state: order.state || "",
            postcode: order.postcode,
            country: order.country || "Australia",
            instructions: order.delivery_instructions || "",
          }
        : null,
    items: itemRows
      .filter((item) => item.order_id === order.id)
      .map((item) => ({
        id: item.product_id,
        name: item.product_name,
        qty: item.quantity,
        price: Number(item.price),
      })),
    subtotal: Number(order.subtotal),
    discountCode: order.discount_code || null,
    discountAmount: Number(order.discount_amount || 0),
    deliveryFee: Number(order.delivery_fee || 0),
    total: Number(order.total),
    gstAmount: Number(order.gst_amount || 0),
    gstRegistered: Boolean(order.gst_registered),
    status: order.status,
    paymentStatus: order.payment_status || (order.paid_at ? "paid" : "unpaid"),
    amountRefunded: Number(order.amount_refunded || 0),
    fulfilment: order.fulfilment || "delivery",
    shippingMethod: order.shipping_method || (order.fulfilment === "pickup" ? "pickup" : "standard"),
    shippingEta: order.shipping_eta || "",
    pickupStudio: order.pickup_studio || null,
    pickupStudioName: order.pickup_studio ? studioName(order.pickup_studio) : null,
    fulfilStudio,
    fulfilStudioName: fulfilStudio ? studioName(fulfilStudio) : null,
    courier: order.courier || "",
    trackingNumber: order.tracking_number || "",
    trackingUrl: order.tracking_url || "",
    shippedAt: order.shipped_at || null,
    deliveredAt: order.delivered_at || null,
    cancelledAt: order.cancelled_at || null,
    paidAt: order.paid_at || null,
    stripePaymentIntent: order.stripe_payment_intent || null,
    stockDeductedAt: order.stock_deducted_at || null,
    stockRestoredAt: order.stock_restored_at || null,
    stockShortfall: order.stock_shortfall || null,
    reservationExpiresAt: order.reservation_expires_at || null,
    adminNotes: order.admin_notes || "",
    source: order.stripe_session_id ? "stripe" : "manual",
    history: historyRows
      .filter((h) => h.order_id === order.id)
      .map((h) => ({
        status: h.status,
        note: h.note,
        actor: h.actor,
        customerNotified: h.customer_notified,
        at: h.created_at,
      })),
    createdAt: order.created_at,
    updatedAt: order.updated_at,
  };
}

async function getOrderWithItems(orderId, db = pool) {
  const orderResult = await db.query(`SELECT * FROM orders WHERE id = $1`, [orderId]);
  if (orderResult.rows.length === 0) return null;

  const [itemsResult, history] = await Promise.all([
    db.query(`SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC`, [orderId]),
    db.query(`SELECT * FROM order_status_history WHERE order_id = $1 ORDER BY created_at, id`, [orderId]),
  ]);

  return shapeOrder(orderResult.rows[0], itemsResult.rows, history.rows);
}

/* ------------------------------------------------------- payment events */

function splitName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || "Stripe",
    lastName: parts.slice(1).join(" ") || "Customer",
  };
}

/**
 * Deducts sold stock for a paid order on an open transaction, exactly once
 * (guarded by stock_deducted_at). Reserved units are deducted from the
 * location they were reserved at. If the shelf is short (an in-store sale
 * took the unit after the reservation lapsed), what is there is deducted and
 * the gap is recorded on the order for staff to resolve.
 */
async function deductStock(db, orderRow, fallbackStudio) {
  const items = await db.query(
    `
    SELECT oi.quantity, oi.product_name, p.inventory_item_id
    FROM order_items oi
    JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = $1 AND p.inventory_item_id IS NOT NULL
    ORDER BY p.inventory_item_id
    `,
    [orderRow.id]
  );

  const studio = orderRow.fulfil_studio || orderRow.pickup_studio || fallbackStudio;
  const shortfall = [];

  for (const line of items.rows) {
    const locked = await db.query(`SELECT stock FROM inventory_items WHERE id = $1 FOR UPDATE`, [
      line.inventory_item_id,
    ]);
    const onHand = Number((locked.rows[0]?.stock || {})[studio] || 0);
    const take = Math.min(onHand, line.quantity);

    if (take > 0) {
      await applyMove(db, {
        itemId: line.inventory_item_id,
        studio,
        qty: take,
        kind: "sale",
        who: "online shop",
        note: `Online order ${orderRow.order_number}`,
        reference: `ORDER-${orderRow.order_number}`,
        channel: "online",
      });
    }
    if (take < line.quantity) {
      shortfall.push({ item: line.product_name, missing: line.quantity - take, studio });
    }
  }

  await db.query(
    `UPDATE stock_reservations SET status = 'consumed', updated_at = NOW()
     WHERE order_id = $1 AND status = 'active'`,
    [orderRow.id]
  );

  await db.query(
    `UPDATE orders SET stock_deducted_at = NOW(), stock_shortfall = $2 WHERE id = $1`,
    [orderRow.id, shortfall.length ? JSON.stringify(shortfall) : null]
  );
}

/**
 * Confirms a cart order from a paid Checkout Session, exactly once: the order
 * row is locked and only an unpaid order moves to paid. Payment, discount
 * usage and the stock deduction commit together.
 */
async function confirmShopOrder(session) {
  const orderId = Number(session.metadata?.orderId);
  if (!orderId || session.payment_status !== "paid") return null;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const locked = await client.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId]);
    const row = locked.rows[0];

    if (!row || row.stripe_session_id !== session.id) {
      await client.query("ROLLBACK");
      console.error(`Stripe session ${session.id} does not match order ${orderId}`);
      return null;
    }

    if (!UNPAID.includes(row.status) || row.payment_status === "paid") {
      await client.query("ROLLBACK");
      return null; // Already confirmed by an earlier event.
    }

    // Stripe's total must equal what we priced, or staff review it.
    const expected = cents(row.total);
    const amountOk = session.amount_total === expected && session.currency === "aud";
    const details = session.customer_details || {};
    const { firstName, lastName } = splitName(details.name);

    await client.query(
      `
      UPDATE orders
      SET status = $2,
          payment_status = 'paid',
          paid_at = NOW(),
          stripe_payment_intent = $3,
          first_name = CASE WHEN first_name = '' THEN $4 ELSE first_name END,
          last_name = CASE WHEN last_name = '' THEN $5 ELSE last_name END,
          email = CASE WHEN email = '' THEN $6 ELSE email END,
          phone = COALESCE(NULLIF(phone, ''), $7),
          updated_at = NOW()
      WHERE id = $1
      `,
      [
        orderId,
        amountOk ? "payment_received" : "payment_review",
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id || null,
        firstName,
        lastName,
        details.email || "",
        details.phone || null,
      ]
    );

    if (row.discount_code) {
      await client.query(
        `UPDATE discount_codes SET redemptions = redemptions + 1 WHERE code = $1`,
        [row.discount_code]
      );
    }

    if (!row.stock_deducted_at) {
      const settings = await getSettings(client);
      await deductStock(client, row, settings.dispatchStudio);
    }

    await client.query(
      `INSERT INTO order_status_history (order_id, status, note, actor, customer_notified)
       VALUES ($1, $2, $3, 'stripe', TRUE)`,
      [
        orderId,
        amountOk ? "payment_received" : "payment_review",
        amountOk ? "Payment confirmed by Stripe" : "Amount charged differs from the order total",
      ]
    );

    await client.query("COMMIT");

    if (!amountOk) {
      console.error(
        `Order ${row.order_number}: Stripe charged ${session.amount_total} but the order total is ${expected}. Held for review.`
      );
    }

    return getOrderWithItems(orderId);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function markCheckoutClosed(session, status, paymentStatus) {
  const orderId = Number(session.metadata?.orderId);
  if (!orderId) return;
  const found = await pool.query(`SELECT id FROM orders WHERE id = $1 AND stripe_session_id = $2`, [
    orderId,
    session.id,
  ]);
  if (found.rowCount === 0) return;
  await closeUnpaidOrder(
    orderId,
    status,
    paymentStatus,
    status === "payment_failed" ? "Payment failed" : "Checkout expired unpaid"
  );
}

/**
 * Records a refund total from Stripe. Idempotent: it stores the total
 * refunded, not an increment, and only emails when the total changes.
 */
async function recordRefund({ paymentIntent, amountCents, refundedCents, actor = "stripe" }) {
  if (!paymentIntent) return null;

  const updated = await pool.query(
    `
    UPDATE orders
    SET amount_refunded = $2,
        payment_status = CASE WHEN $3 THEN 'refunded' ELSE 'partially_refunded' END,
        status = CASE WHEN $3 THEN 'refunded' ELSE status END,
        updated_at = NOW()
    WHERE stripe_payment_intent = $1 AND amount_refunded <> $2
    RETURNING id
    `,
    [paymentIntent, refundedCents / 100, refundedCents >= amountCents]
  );

  if (updated.rowCount === 0) return null;
  await pool.query(
    `INSERT INTO order_status_history (order_id, status, note, actor, customer_notified)
     VALUES ($1, $2, $3, $4, TRUE)`,
    [
      updated.rows[0].id,
      refundedCents >= amountCents ? "refunded" : "partially_refunded",
      `Refunded $${(refundedCents / 100).toFixed(2)} in total`,
      actor,
    ]
  );
  return getOrderWithItems(updated.rows[0].id);
}

/**
 * Handles a paid booking Checkout Session: records the payment and confirms
 * the appointment once. If the reservation had lapsed and the slot was taken,
 * the payment is refunded straight away.
 */
async function handleBookingSession(session) {
  const ref = session.metadata?.bookingRef;
  if (!ref || session.payment_status !== "paid") return null;

  const paymentIntent =
    typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || null;

  const { booking, outcome } = await confirmOnlinePayment({
    ref,
    sessionId: session.id,
    amountCents: session.amount_total,
    currency: session.currency,
    paymentIntent,
  });

  if (!booking || outcome === "duplicate" || !outcome) return booking;

  if (outcome === "confirmed") {
    notifyBooking(booking.paymentStatus === "paid" ? "paid_full" : "deposit_paid", booking);
  } else if (outcome === "mismatch") {
    console.error(`Booking ${ref}: Stripe charged ${session.amount_total}, which is not the expected amount. Held as pending.`);
  } else if (outcome === "slot_lost") {
    const stripe = getStripe();
    try {
      const refund = await stripe.refunds.create(
        { payment_intent: paymentIntent, reason: "requested_by_customer", metadata: { bookingRef: ref } },
        { idempotencyKey: `booking-slot-lost-${ref}-${session.id}` }
      );
      const updated = await recordBookingRefund({
        paymentIntent,
        ref,
        refundedCents: session.amount_total,
        reference: refund.id,
      });
      notifyBooking("slot_lost", updated || booking);
    } catch (error) {
      console.error(`Booking ${ref}: paid after the slot was lost and the refund failed:`, error.message);
    }
  }
  return booking;
}

// A paid session from a legacy Stripe Payment Link: Stripe only sends the
// session, so the line items need a second call.
async function recordPaymentLinkOrder(stripe, session) {
  const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 100 });

  const details = session.customer_details || {};
  const shipping =
    session.collected_information?.shipping_details || session.shipping_details || {};
  const address = shipping.address || details.address || {};
  const { firstName, lastName } = splitName(shipping.name || details.name);

  return withTransaction(async (client) => {
    const settings = await getSettings(client);
    const orderResult = await client.query(
      `
      INSERT INTO orders (
        order_number, stripe_session_id, first_name, last_name, email, phone,
        address, unit, city, state, postcode, subtotal, total, status, paid_at, currency,
        payment_status, stripe_payment_intent, fulfilment, shipping_method, fulfil_studio
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'payment_received', NOW(), $14,
              'paid', $15, 'delivery', 'standard', $16)
      ON CONFLICT (stripe_session_id) DO NOTHING
      RETURNING *
      `,
      [
        `BBH-${session.id.slice(-12).toUpperCase()}`,
        session.id,
        firstName,
        lastName,
        details.email || "",
        details.phone || null,
        address.line1 || "Not collected",
        address.line2 || "",
        address.city || "Not collected",
        address.state || "",
        address.postal_code || "Not collected",
        (session.amount_subtotal ?? session.amount_total ?? 0) / 100,
        (session.amount_total ?? 0) / 100,
        session.currency || "aud",
        typeof session.payment_intent === "string" ? session.payment_intent : null,
        settings.dispatchStudio,
      ]
    );

    // Stripe retries deliveries; a conflict means we already recorded this one.
    if (orderResult.rows.length === 0) return null;

    const order = orderResult.rows[0];

    for (const item of lineItems.data) {
      const match = await client.query("SELECT id FROM products WHERE name = $1", [item.description]);

      const unitAmount =
        item.price?.unit_amount ??
        (item.quantity ? item.amount_total / item.quantity : item.amount_total);

      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, price)
         VALUES ($1, $2, $3, $4, $5)`,
        [order.id, match.rows[0]?.id || null, item.description, item.quantity || 1, unitAmount / 100]
      );
    }

    await deductStock(client, order, settings.dispatchStudio);
    await client.query(
      `INSERT INTO order_status_history (order_id, status, note, actor) VALUES ($1, 'payment_received', 'Paid through a Stripe Payment Link', 'stripe')`,
      [order.id]
    );

    return order.id;
  }).then((id) => (id ? getOrderWithItems(id) : null));
}

const HANDLED_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "charge.refunded",
];

const BOOKING_KINDS = ["booking_payment", "booking_deposit"];

// Mounted on the raw body in app.js — signature verification needs the exact
// bytes Stripe signed, so this route must sit before express.json().
async function stripeWebhook(req, res) {
  const stripe = getStripe();

  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
    console.error("Stripe webhook hit but Stripe is not configured");
    return res.status(503).json({ error: "Stripe is not configured" });
  }

  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      req.headers["stripe-signature"],
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (error) {
    console.error("Stripe webhook signature rejected:", error.message);
    return res.status(400).json({ error: "Invalid signature" });
  }

  // Event types this API does not act on are acknowledged without any
  // database work.
  if (!HANDLED_EVENTS.includes(event.type)) return res.json({ received: true });

  try {
    const seen = await pool.query(`SELECT 1 FROM stripe_events WHERE id = $1`, [event.id]);
    if (seen.rowCount > 0) return res.json({ received: true, duplicate: true });

    const object = event.data.object;
    const kind = object?.metadata?.kind;

    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        // Bank-transfer style methods complete as "unpaid" and settle later.
        if (object.payment_status !== "paid") break;

        if (kind === "shop_order") {
          const order = await confirmShopOrder(object);
          if (order) await sendOrderReceivedEmail(order);
        } else if (BOOKING_KINDS.includes(kind)) {
          await handleBookingSession(object);
        } else {
          const order = await recordPaymentLinkOrder(stripe, object);
          if (order) await sendOrderReceivedEmail(order);
        }
        break;
      }

      case "checkout.session.async_payment_failed":
        if (kind === "shop_order") await markCheckoutClosed(object, "payment_failed", "failed");
        else if (BOOKING_KINDS.includes(kind)) {
          const released = await expireHold(object.metadata.bookingRef, object.id, "Payment failed");
          if (released) notifyBooking("payment_failed", released);
        }
        break;

      case "checkout.session.expired":
        if (kind === "shop_order") await markCheckoutClosed(object, "expired", "unpaid");
        else if (BOOKING_KINDS.includes(kind)) {
          await expireHold(object.metadata.bookingRef, object.id, "Payment page expired unpaid");
        }
        break;

      case "charge.refunded": {
        const paymentIntent =
          typeof object.payment_intent === "string" ? object.payment_intent : object.payment_intent?.id;
        const order = await recordRefund({
          paymentIntent,
          amountCents: object.amount,
          refundedCents: object.amount_refunded,
        });
        if (order) {
          await sendRefundEmail(order);
        } else {
          const booking = await recordBookingRefund({
            paymentIntent,
            refundedCents: object.amount_refunded,
            reference: `charge:${object.id}:${object.amount_refunded}`,
          });
          if (booking) notifyBooking("refunded", booking);
        }
        break;
      }

      default:
        break;
    }

    await pool.query(
      `INSERT INTO stripe_events (id, type) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
      [event.id, event.type]
    );
  } catch (error) {
    // 500 tells Stripe to retry, which is what a transient DB failure needs.
    console.error("Stripe webhook could not be processed:", error);
    return res.status(500).json({ error: "Could not process event" });
  }

  res.json({ received: true });
}

/* ---------------------------------------------------------------- emails */

async function logEmail({ orderId, emailType, toEmail, subject, status, providerMessageId, errorMessage }) {
  await pool
    .query(
      `
      INSERT INTO email_logs (order_id, email_type, to_email, subject, status, provider_message_id, error_message)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [orderId, emailType, toEmail, subject, status, providerMessageId || null, errorMessage || null]
    )
    .catch((error) => console.error("Email log write failed:", error.message));
}

/**
 * Sends an order email. Never throws: a failed email must not undo or block a
 * payment, an order or a status change. Returns true when it was sent.
 */
async function deliver(order, emailType, email) {
  if (!order.customer.email) return false;

  try {
    const result = await sendEmail({ to: order.customer.email, subject: email.subject, html: email.html });
    if (result?.skipped) return false;
    await logEmail({
      orderId: order.id,
      emailType,
      toEmail: order.customer.email,
      subject: email.subject,
      status: "sent",
      providerMessageId: result.id || result.data?.id,
    });
    return true;
  } catch (error) {
    await logEmail({
      orderId: order.id,
      emailType,
      toEmail: order.customer.email,
      subject: email.subject,
      status: "failed",
      errorMessage: error.message,
    });
    console.error(`Order email (${emailType}) failed:`, error.message);
    return false;
  }
}

async function sendOrderReceivedEmail(order) {
  const settings = await getSettings();
  await deliver(
    order,
    "order_received",
    orderReceivedTemplate(order, { settings, invoiceUrl: invoiceUrlFor(order.orderNumber) })
  );
}

async function sendRefundEmail(order) {
  await deliver(order, "order_refunded", orderRefundTemplate(order));
}

/* ----------------------------------------------------------------- admin */

async function getAdminOrders(req, res, next) {
  try {
    const status = String(req.query.status || "");
    const search = String(req.query.q || "").trim().slice(0, 80);
    const paidOnly = req.query.view !== "all";

    const ordersResult = await pool.query(
      `
      SELECT * FROM orders
      WHERE ($1 = '' OR status = $1)
        AND ($2 = '' OR order_number ILIKE $3 OR email ILIKE $3
             OR (first_name || ' ' || last_name) ILIKE $3 OR phone ILIKE $3)
        AND ($4::boolean = FALSE OR status NOT IN ('expired'))
      ORDER BY created_at DESC
      LIMIT 500
      `,
      [status, search, `%${search}%`, paidOnly]
    );
    const ids = ordersResult.rows.map((o) => o.id);
    const [itemsResult, historyResult] = await Promise.all([
      pool.query(`SELECT * FROM order_items WHERE order_id = ANY($1) ORDER BY id ASC`, [ids]),
      pool.query(`SELECT * FROM order_status_history WHERE order_id = ANY($1) ORDER BY created_at, id`, [ids]),
    ]);

    res.json(
      ordersResult.rows.map((row) => {
        const order = shapeOrder(row, itemsResult.rows, historyResult.rows);
        const paid = PAID_STATES.includes(order.paymentStatus);
        return { ...order, invoiceUrl: paid ? invoiceUrlFor(order.orderNumber) : null };
      })
    );
  } catch (error) {
    next(error);
  }
}

/**
 * Puts stock back for an order that was cancelled or returned. Only what was
 * actually deducted for this order is returned, and only once.
 */
async function restoreOrderStock(db, orderRow, actor) {
  if (!orderRow.stock_deducted_at || orderRow.stock_restored_at) return [];

  const moves = await db.query(
    `SELECT item_id, studio, SUM(-qty)::int AS qty
     FROM stock_moves
     WHERE reference = $1 AND kind = 'sale'
     GROUP BY item_id, studio
     HAVING SUM(-qty) > 0
     ORDER BY item_id`,
    [`ORDER-${orderRow.order_number}`]
  );

  const restored = [];
  for (const move of moves.rows) {
    await applyMove(db, {
      itemId: move.item_id,
      studio: move.studio,
      qty: move.qty,
      kind: "return",
      who: actor,
      note: `Returned to stock from order ${orderRow.order_number}`,
      reference: `RETURN-${orderRow.order_number}`,
    });
    restored.push({ itemId: move.item_id, studio: move.studio, qty: move.qty });
  }

  await db.query(`UPDATE orders SET stock_restored_at = NOW() WHERE id = $1`, [orderRow.id]);
  return restored;
}

const STATUS_STAMP = {
  shipped: "shipped_at = COALESCE(shipped_at, NOW())",
  delivered: "delivered_at = COALESCE(delivered_at, NOW())",
  collected: "delivered_at = COALESCE(delivered_at, NOW())",
  cancelled: "cancelled_at = COALESCE(cancelled_at, NOW())",
};

/**
 * Changes a paid order's status, with optional courier and tracking details,
 * an internal note, stock restoration on cancellation, and a customer email.
 */
async function updateOrderStatus(req, res, next) {
  try {
    const body = req.body || {};
    const { status } = body;
    const id = Number(req.params.id);

    if (!ADMIN_STATUSES.includes(status)) {
      return res.status(400).json({ error: "Invalid order status" });
    }

    const courier = body.courier !== undefined ? text(body.courier, 80) : undefined;
    const trackingNumber = body.trackingNumber !== undefined ? text(body.trackingNumber, 120) : undefined;
    const trackingUrl = body.trackingUrl !== undefined ? String(body.trackingUrl).trim().slice(0, 500) : undefined;
    if (trackingUrl && !/^https:\/\/[^\s"'<>]+$/i.test(trackingUrl)) {
      return res.status(400).json({ error: "The tracking link must start with https://" });
    }
    const note = String(body.note || "").trim().slice(0, 500);

    const result = await withTransaction(async (db) => {
      const current = await db.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [id]);
      const row = current.rows[0];
      if (!row) throw new ShopError(404, "Order not found");

      // Unpaid checkouts and refunds are settled by Stripe, not the console.
      if ([...UNPAID, "refunded"].includes(row.status)) {
        throw new ShopError(409, "This order's status is set by its payment, not by hand");
      }
      if (row.fulfilment === "pickup" && ["shipped", "delivered"].includes(status)) {
        throw new ShopError(400, "This is a pick-up order. Use Ready for pick-up and Collected.");
      }
      if (row.fulfilment === "delivery" && ["ready_for_pickup", "collected"].includes(status)) {
        throw new ShopError(400, "This is a delivery order. Use Shipped and Delivered.");
      }

      await db.query(
        `
        UPDATE orders
        SET status = $2,
            courier = COALESCE($3, courier),
            tracking_number = COALESCE($4, tracking_number),
            tracking_url = COALESCE($5, tracking_url),
            ${STATUS_STAMP[status] ? `${STATUS_STAMP[status]},` : ""}
            updated_at = NOW()
        WHERE id = $1
        `,
        [id, status, courier ?? null, trackingNumber ?? null, trackingUrl ?? null]
      );

      let restored = [];
      if (status === "cancelled" && body.restock === true) {
        restored = await restoreOrderStock(db, row, req.admin.username);
      }

      await db.query(
        `INSERT INTO order_status_history (order_id, status, note, actor) VALUES ($1, $2, $3, $4)`,
        [
          id,
          status,
          [note, restored.length ? `${restored.reduce((n, r) => n + r.qty, 0)} unit(s) returned to stock` : ""]
            .filter(Boolean)
            .join(" · "),
          req.admin.username,
        ]
      );

      return { before: row, restored };
    });

    const order = await getOrderWithItems(id);
    const settings = await getSettings();
    const notify = body.notify === undefined ? settings.autoStatusEmails : Boolean(body.notify);
    let emailed = false;
    if (notify && result.before.status !== status) {
      emailed = await deliver(order, `order_${status}`, orderStatusTemplate(order));
      if (emailed) {
        await pool.query(
          `UPDATE order_status_history SET customer_notified = TRUE
           WHERE id = (SELECT MAX(id) FROM order_status_history WHERE order_id = $1)`,
          [id]
        );
      }
    }

    await audit(req, {
      action: "order.status",
      entity: "order",
      entityId: order.orderNumber,
      details: { from: result.before.status, to: status, trackingNumber, restored: result.restored },
    });

    res.json({
      message: "Order status updated",
      emailed,
      order: await getOrderWithItems(id),
    });
  } catch (error) {
    handle(res, next, error);
  }
}

/** Saves an internal note on an order. */
async function updateOrderNotes(req, res, next) {
  try {
    const notes = String(req.body?.adminNotes || "").slice(0, 2000);
    const updated = await pool.query(
      `UPDATE orders SET admin_notes = $2, updated_at = NOW() WHERE id = $1 RETURNING id`,
      [Number(req.params.id), notes]
    );
    if (updated.rowCount === 0) return res.status(404).json({ error: "Order not found" });
    res.json({ order: await getOrderWithItems(Number(req.params.id)) });
  } catch (error) {
    next(error);
  }
}

/**
 * Refunds a paid order through Stripe, in full or in part, optionally
 * returning its items to stock. The order is updated straight away from
 * Stripe's answer, and again by the charge.refunded webhook (which stores the
 * same total, so nothing doubles).
 */
async function refundOrder(req, res, next) {
  try {
    const stripe = getStripe();
    if (!stripe) return res.status(503).json({ error: "Stripe is not configured" });

    const order = await getOrderWithItems(Number(req.params.id));
    if (!order) return res.status(404).json({ error: "Order not found" });

    if (!order.stripePaymentIntent || !["paid", "partially_refunded"].includes(order.paymentStatus)) {
      return res.status(409).json({ error: "Only paid Stripe orders can be refunded here" });
    }

    const remaining = cents(order.total) - cents(order.amountRefunded);
    const requested =
      req.body?.amount === undefined || req.body?.amount === null || req.body?.amount === ""
        ? remaining
        : cents(req.body.amount);

    if (!Number.isInteger(requested) || requested <= 0 || requested > remaining) {
      return res.status(400).json({
        error: `Refund between $0.01 and $${(remaining / 100).toFixed(2)}`,
      });
    }

    const refund = await stripe.refunds.create(
      {
        payment_intent: order.stripePaymentIntent,
        amount: requested,
        reason: "requested_by_customer",
        metadata: { orderNumber: order.orderNumber, by: req.admin.username },
      },
      // Same order, same already-refunded total, same amount = same refund.
      { idempotencyKey: `refund-${order.orderNumber}-${cents(order.amountRefunded)}-${requested}` }
    );

    if (refund.status === "failed" || refund.status === "canceled") {
      return res.status(502).json({ error: "Stripe could not process the refund" });
    }

    const updated = await recordRefund({
      paymentIntent: order.stripePaymentIntent,
      amountCents: cents(order.total),
      refundedCents: cents(order.amountRefunded) + requested,
      actor: req.admin.username,
    });
    if (updated) await sendRefundEmail(updated);

    let restored = [];
    if (req.body?.restock === true) {
      restored = await withTransaction(async (db) => {
        const row = await db.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [order.id]);
        return restoreOrderStock(db, row.rows[0], req.admin.username);
      });
    }

    await audit(req, {
      action: "order.refund",
      entity: "order",
      entityId: order.orderNumber,
      details: { amount: requested / 100, refund: refund.id, restored },
    });

    res.json({ order: await getOrderWithItems(order.id), restored });
  } catch (error) {
    next(error);
  }
}

/** Returns a cancelled or refunded order's items to stock, once. */
async function restockOrder(req, res, next) {
  try {
    const restored = await withTransaction(async (db) => {
      const row = await db.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [Number(req.params.id)]);
      if (!row.rows[0]) throw new ShopError(404, "Order not found");
      if (!["cancelled", "refunded"].includes(row.rows[0].status) && row.rows[0].payment_status !== "partially_refunded") {
        throw new ShopError(409, "Cancel or refund the order before returning its items to stock");
      }
      if (row.rows[0].stock_restored_at) throw new ShopError(409, "This order's items were already returned to stock");
      if (!row.rows[0].stock_deducted_at) throw new ShopError(409, "No stock was taken for this order");
      const done = await restoreOrderStock(db, row.rows[0], req.admin.username);
      await db.query(
        `INSERT INTO order_status_history (order_id, status, note, actor) VALUES ($1, $2, $3, $4)`,
        [row.rows[0].id, row.rows[0].status, `${done.reduce((n, r) => n + r.qty, 0)} unit(s) returned to stock`, req.admin.username]
      );
      return done;
    });

    await audit(req, { action: "order.restock", entity: "order", entityId: req.params.id, details: { restored } });
    res.json({ restored, order: await getOrderWithItems(Number(req.params.id)) });
  } catch (error) {
    handle(res, next, error);
  }
}

async function notifyOrderStatus(req, res, next) {
  try {
    const order = await getOrderWithItems(Number(req.params.id));

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    if (!order.customer.email) {
      return res.status(409).json({ error: "This order has no customer email" });
    }

    const email = orderStatusTemplate(order);
    let emailResult;
    try {
      emailResult = await sendEmail({ to: order.customer.email, subject: email.subject, html: email.html });
    } catch (error) {
      await logEmail({
        orderId: order.id,
        emailType: "order_status_update",
        toEmail: order.customer.email,
        subject: email.subject,
        status: "failed",
        errorMessage: error.message,
      });
      return res.status(502).json({ error: `The email could not be sent: ${error.message}` });
    }

    if (emailResult?.skipped) {
      return res.status(503).json({
        error: "Email sending is turned off. Ask your developer to set EMAIL_ENABLED=true and a Resend key.",
      });
    }

    await logEmail({
      orderId: order.id,
      emailType: "order_status_update",
      toEmail: order.customer.email,
      subject: email.subject,
      status: "sent",
      providerMessageId: emailResult.id || emailResult.data?.id || null,
    });

    res.json({ message: "Customer notified successfully" });
  } catch (error) {
    next(error);
  }
}

/**
 * Background job: closes unpaid checkouts whose time ran out and releases
 * their stock. The Stripe session is expired first so it can no longer be
 * paid; a payment that still lands is confirmed by the webhook as normal.
 */
async function expireStaleCheckouts() {
  const stale = await pool.query(
    `SELECT id, stripe_session_id FROM orders
     WHERE status = 'awaiting_payment' AND reservation_expires_at IS NOT NULL
       AND reservation_expires_at <= NOW()
     LIMIT 100`
  );
  const stripe = getStripe();
  for (const row of stale.rows) {
    if (stripe && row.stripe_session_id) {
      try {
        const session = await stripe.checkout.sessions.retrieve(row.stripe_session_id);
        if (session.payment_status === "paid") {
          const order = await confirmShopOrder(session);
          if (order) await sendOrderReceivedEmail(order);
          continue;
        }
        if (session.status === "open") await expireSession(stripe, row.stripe_session_id);
      } catch (error) {
        console.warn(`Could not check checkout ${row.stripe_session_id}:`, error.message);
      }
    }
    await closeUnpaidOrder(row.id, "expired", "unpaid", "Checkout expired unpaid");
  }
  // Reservations that outlived their order's checkout for any other reason.
  await pool.query(
    `UPDATE stock_reservations SET status = 'released', updated_at = NOW()
     WHERE status = 'active' AND expires_at <= NOW() - INTERVAL '1 day'`
  );
  return stale.rowCount;
}

module.exports = {
  ORDER_STATUSES,
  ADMIN_STATUSES,
  getCheckoutConfig,
  postQuote,
  createCheckout,
  cancelCheckout,
  getCheckoutStatus,
  getInvoice,
  getAdminOrders,
  updateOrderStatus,
  updateOrderNotes,
  refundOrder,
  restockOrder,
  notifyOrderStatus,
  stripeWebhook,
  parseCart,
  confirmShopOrder,
  handleBookingSession,
  expireStaleCheckouts,
  getOrderWithItems,
  studioByKey,
};
