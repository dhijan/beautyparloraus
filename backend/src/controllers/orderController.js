// Shop orders and Stripe.
//
// Cart checkout (POST /api/checkout):
//   1. The browser sends product ids and quantities only. Every price, the
//      delivery fee and the total are read from the database here.
//   2. An order is stored as `awaiting_payment` with its lines, then a Stripe
//      Checkout Session is created for exactly those amounts in AUD.
//   3. The signed webhook (or the success page's status check, which asks
//      Stripe directly) moves the order to `confirmed` once Stripe reports it
//      paid. That update only matches `awaiting_payment` rows, so retries and
//      duplicate events can never confirm or email an order twice.
//
// Legacy Stripe Payment Links still work: a paid session without our metadata
// is recorded as before, keyed on the session id.

const crypto = require("crypto");
const pool = require("../config/db");
const { STUDIOS } = require("../db/salon-data");
const { getStripe, stripeEnabled, toCents, siteUrl } = require("../utils/stripe");
const { sendEmail } = require("../utils/emailService");
const { orderReceivedTemplate, orderStatusTemplate } = require("../utils/emailTemplates");
const { notifyBooking } = require("../utils/bookingEmails");
const { formatBooking, withItems } = require("../models/bookingModel");
const { audit } = require("../utils/audit");

const STUDIO_KEYS = STUDIOS.map((s) => s.k);
const MAX_LINES = 30;
const MAX_QTY = 10;

// Statuses staff can set on a paid order.
const ADMIN_STATUSES = ["confirmed", "processing", "ready", "completed", "cancelled", "refunded"];

/** Flat delivery fee in AUD, or null when only studio pick-up is offered. */
function deliveryFee() {
  const raw = process.env.SHOP_DELIVERY_FEE;
  if (raw === undefined || raw === "") return null;
  const fee = Number(raw);
  return Number.isFinite(fee) && fee >= 0 ? Math.round(fee * 100) / 100 : null;
}

const REF_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function makeOrderNumber() {
  let out = "BBH-S";
  for (let i = 0; i < 8; i++) out += REF_CHARS[crypto.randomInt(REF_CHARS.length)];
  return out;
}

function getCheckoutConfig(req, res) {
  res.json({
    enabled: stripeEnabled(),
    currency: "aud",
    deliveryFee: deliveryFee(),
    pickupStudios: STUDIOS.map((s) => ({ k: s.k, name: s.name, short: s.short })),
    maxQty: MAX_QTY,
  });
}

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

async function createCheckout(req, res, next) {
  try {
    const stripe = getStripe();

    if (!stripe) {
      return res.status(503).json({ error: "Online checkout is not available right now." });
    }

    const { lines, error } = parseCart(req.body?.items);
    if (error) return res.status(400).json({ error });

    const fulfilment = req.body?.fulfilment === "delivery" ? "delivery" : "pickup";
    const pickupStudio = fulfilment === "pickup" ? String(req.body?.pickupStudio || "") : null;
    const fee = fulfilment === "delivery" ? deliveryFee() : 0;

    if (fulfilment === "pickup" && !STUDIO_KEYS.includes(pickupStudio)) {
      return res.status(400).json({ error: "Choose the studio you will collect from" });
    }
    if (fulfilment === "delivery" && fee === null) {
      return res.status(400).json({ error: "Delivery is not available. Choose studio pick-up." });
    }

    const found = await pool.query(
      `SELECT id, name, price FROM products WHERE id = ANY($1) AND is_active = TRUE`,
      [lines.map((l) => l.id)]
    );
    const byId = Object.fromEntries(found.rows.map((p) => [p.id, p]));

    for (const line of lines) {
      const product = byId[line.id];
      if (!product || product.price === null || Number(product.price) <= 0) {
        return res.status(409).json({
          error: "One of the products in your cart is no longer available. Please review your cart.",
          productId: line.id,
        });
      }
    }

    const priced = lines.map((l) => ({
      id: l.id,
      name: byId[l.id].name,
      qty: l.qty,
      unitCents: toCents(byId[l.id].price),
    }));
    const subtotalCents = priced.reduce((n, l) => n + l.unitCents * l.qty, 0);
    const feeCents = toCents(fee || 0);
    const studio = STUDIOS.find((s) => s.k === pickupStudio);

    // 1. Store the order and its lines before any money moves.
    const client = await pool.connect();
    let order;

    try {
      await client.query("BEGIN");

      for (let attempt = 0; attempt < 5 && !order; attempt++) {
        const inserted = await client.query(
          `
          INSERT INTO orders (
            order_number, first_name, last_name, email, address, city, postcode,
            subtotal, total, status, fulfilment, pickup_studio, delivery_fee, currency
          )
          VALUES ($1, '', '', '', $2, '', '', $3, $4, 'awaiting_payment', $5, $6, $7, 'aud')
          ON CONFLICT (order_number) DO NOTHING
          RETURNING *
          `,
          [
            makeOrderNumber(),
            fulfilment === "pickup" ? `Pick-up: ${studio.name}` : "",
            subtotalCents / 100,
            (subtotalCents + feeCents) / 100,
            fulfilment,
            pickupStudio,
            feeCents / 100,
          ]
        );
        order = inserted.rows[0];
      }

      if (!order) throw new Error("Could not allocate an order number");

      for (const line of priced) {
        await client.query(
          `
          INSERT INTO order_items (order_id, product_id, product_name, quantity, price)
          VALUES ($1, $2, $3, $4, $5)
          `,
          [order.id, line.id, line.name, line.qty, line.unitCents / 100]
        );
      }

      await client.query("COMMIT");
    } catch (dbError) {
      await client.query("ROLLBACK").catch(() => {});
      throw dbError;
    } finally {
      client.release();
    }

    // 2. Ask Stripe for a hosted checkout for exactly those amounts.
    const base = siteUrl();
    let session;

    try {
      session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          currency: "aud",
          client_reference_id: order.order_number,
          line_items: priced.map((line) => ({
            quantity: line.qty,
            price_data: {
              currency: "aud",
              unit_amount: line.unitCents,
              product_data: { name: line.name },
            },
          })),
          ...(fulfilment === "delivery"
            ? {
                shipping_address_collection: { allowed_countries: ["AU"] },
                shipping_options: [
                  {
                    shipping_rate_data: {
                      type: "fixed_amount",
                      display_name: "Standard delivery (Australia)",
                      fixed_amount: { amount: feeCents, currency: "aud" },
                    },
                  },
                ],
              }
            : {}),
          phone_number_collection: { enabled: true },
          metadata: { kind: "shop_order", orderId: String(order.id), orderNumber: order.order_number },
          payment_intent_data: {
            metadata: { kind: "shop_order", orderNumber: order.order_number },
          },
          expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
          success_url: `${base}/shop/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${base}/shop?checkout=cancelled`,
        },
        { idempotencyKey: `shop-order-${order.order_number}` }
      );
    } catch (stripeError) {
      await pool.query(`UPDATE orders SET status = 'expired', updated_at = NOW() WHERE id = $1`, [
        order.id,
      ]);
      console.error("Stripe checkout could not be created:", stripeError.message);
      return res.status(502).json({ error: "We could not start checkout. Please try again." });
    }

    await pool.query(`UPDATE orders SET stripe_session_id = $2 WHERE id = $1`, [
      order.id,
      session.id,
    ]);

    res.status(201).json({ url: session.url, orderNumber: order.order_number });
  } catch (error) {
    next(error);
  }
}

function splitName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);

  return {
    firstName: parts[0] || "Stripe",
    lastName: parts.slice(1).join(" ") || "Customer",
  };
}

/**
 * Confirms a cart order from a paid Checkout Session. Safe to call any number
 * of times: only the first call for an `awaiting_payment` order changes it,
 * and only that call sends the confirmation email.
 */
async function confirmShopOrder(session) {
  const orderId = Number(session.metadata?.orderId);
  if (!orderId || session.payment_status !== "paid") return null;

  const existing = await pool.query(`SELECT * FROM orders WHERE id = $1`, [orderId]);
  const row = existing.rows[0];

  if (!row || row.stripe_session_id !== session.id) {
    console.error(`Stripe session ${session.id} does not match order ${orderId}`);
    return null;
  }

  // Stripe's total must equal what we priced, or the order is held for review.
  const expected = toCents(row.total);
  const amountOk = session.amount_total === expected && session.currency === "aud";

  const details = session.customer_details || {};
  const shipping =
    session.collected_information?.shipping_details || session.shipping_details || {};
  const address = shipping.address || {};
  const { firstName, lastName } = splitName(shipping.name || details.name);

  const updated = await pool.query(
    `
    UPDATE orders
    SET status = $2,
        paid_at = NOW(),
        stripe_payment_intent = $3,
        first_name = $4,
        last_name = $5,
        email = $6,
        phone = $7,
        address = CASE WHEN fulfilment = 'delivery' THEN $8 ELSE address END,
        city = CASE WHEN fulfilment = 'delivery' THEN $9 ELSE city END,
        postcode = CASE WHEN fulfilment = 'delivery' THEN $10 ELSE postcode END,
        updated_at = NOW()
    WHERE id = $1 AND status IN ('awaiting_payment', 'expired')
    RETURNING id
    `,
    [
      orderId,
      amountOk ? "confirmed" : "payment_review",
      typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || null,
      firstName,
      lastName,
      details.email || "",
      details.phone || null,
      [address.line1, address.line2].filter(Boolean).join(", ") || "Not collected",
      [address.city, address.state].filter(Boolean).join(" ") || "Not collected",
      address.postal_code || "Not collected",
    ]
  );

  if (updated.rowCount === 0) return null;

  if (!amountOk) {
    console.error(
      `Order ${row.order_number}: Stripe charged ${session.amount_total} but the order total is ${expected}. Held for review.`
    );
  }

  return getOrderWithItems(orderId);
}

/** Marks a booking deposit paid. Idempotent for the same reason. */
async function confirmDeposit(session) {
  const ref = session.metadata?.bookingRef;
  if (!ref || session.payment_status !== "paid") return null;

  const updated = await pool.query(
    `
    UPDATE bookings
    SET paid = TRUE, deposit_paid_at = NOW(), updated_at = NOW()
    WHERE ref = $1 AND paid = FALSE AND stripe_session_id = $2
      AND $3::int = ROUND(deposit * 100)::int
    RETURNING *
    `,
    [ref, session.id, session.amount_total]
  );

  if (updated.rowCount === 0) return null;
  return withItems(formatBooking(updated.rows[0]));
}

/** Customer-facing status for the checkout success page. No personal details. */
async function getCheckoutStatus(req, res, next) {
  try {
    const sessionId = String(req.params.sessionId || "");
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
      return res.status(404).json({ error: "Unknown checkout" });
    }

    let found = await pool.query(`SELECT id, status FROM orders WHERE stripe_session_id = $1`, [
      sessionId,
    ]);

    if (found.rowCount === 0) return res.status(404).json({ error: "Unknown checkout" });

    // If the webhook has not landed yet, ask Stripe directly.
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

    res.json({
      orderNumber: order.orderNumber,
      status: order.status,
      paid: Boolean(order.paidAt),
      fulfilment: order.fulfilment,
      pickupStudio: order.pickupStudioName,
      items: order.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price })),
      deliveryFee: order.deliveryFee,
      total: order.total,
    });
  } catch (error) {
    next(error);
  }
}

async function getAdminOrders(req, res, next) {
  try {
    const ordersResult = await pool.query(
      `
      SELECT *
      FROM orders
      ORDER BY created_at DESC
      LIMIT 500
      `
    );

    const ids = ordersResult.rows.map((o) => o.id);
    const itemsResult = await pool.query(
      `SELECT * FROM order_items WHERE order_id = ANY($1) ORDER BY id ASC`,
      [ids]
    );

    res.json(ordersResult.rows.map((order) => shapeOrder(order, itemsResult.rows)));
  } catch (error) {
    next(error);
  }
}

function shapeOrder(order, itemRows) {
  return {
    id: order.id,
    orderNumber: order.order_number,
    customer: {
      firstName: order.first_name,
      lastName: order.last_name,
      email: order.email,
      phone: order.phone,
      address: order.address,
      city: order.city,
      postcode: order.postcode,
      notes: order.notes,
    },
    items: itemRows
      .filter((item) => item.order_id === order.id)
      .map((item) => ({
        id: item.product_id,
        name: item.product_name,
        qty: item.quantity,
        price: Number(item.price),
      })),
    subtotal: Number(order.subtotal),
    deliveryFee: Number(order.delivery_fee || 0),
    total: Number(order.total),
    status: order.status,
    fulfilment: order.fulfilment || "delivery",
    pickupStudio: order.pickup_studio || null,
    pickupStudioName: STUDIOS.find((s) => s.k === order.pickup_studio)?.name || null,
    paidAt: order.paid_at || null,
    source: order.stripe_session_id ? "stripe" : "manual",
    createdAt: order.created_at,
  };
}

async function updateOrderStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { status } = req.body || {};

    if (!ADMIN_STATUSES.includes(status)) {
      return res.status(400).json({ error: "Invalid order status" });
    }

    const current = await pool.query(`SELECT status FROM orders WHERE id = $1`, [Number(id)]);

    if (current.rowCount === 0) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Unpaid checkouts are Stripe's to settle, not the console's.
    if (["awaiting_payment", "expired"].includes(current.rows[0].status)) {
      return res.status(409).json({ error: "This checkout was never paid, so it cannot be fulfilled" });
    }

    const result = await pool.query(
      `UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [status, Number(id)]
    );

    await audit(req, {
      action: "order.status",
      entity: "order",
      entityId: result.rows[0].order_number,
      details: { from: current.rows[0].status, to: status },
    });

    res.json({
      message: "Order status updated",
      order: await getOrderWithItems(result.rows[0].id),
    });
  } catch (error) {
    next(error);
  }
}

async function sendOrderReceivedEmail(fullOrder) {
  if (!fullOrder.customer.email) return;

  const email = orderReceivedTemplate(fullOrder);

  try {
    const emailResult = await sendEmail({
      to: fullOrder.customer.email,
      subject: email.subject,
      html: email.html,
    });

    if (emailResult?.skipped) return;

    await logEmail({
      orderId: fullOrder.id,
      emailType: "order_received",
      toEmail: fullOrder.customer.email,
      subject: email.subject,
      status: "sent",
      providerMessageId: emailResult.id || emailResult.data?.id || null,
    });
  } catch (emailError) {
    await logEmail({
      orderId: fullOrder.id,
      emailType: "order_received",
      toEmail: fullOrder.customer.email,
      subject: email.subject,
      status: "failed",
      errorMessage: emailError.message,
    }).catch(() => {});

    console.error("Order confirmation email failed:", emailError.message);
  }
}

async function logEmail({
  orderId,
  emailType,
  toEmail,
  subject,
  status,
  providerMessageId,
  errorMessage,
}) {
  await pool.query(
    `
    INSERT INTO email_logs (
      order_id,
      email_type,
      to_email,
      subject,
      status,
      provider_message_id,
      error_message
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    `,
    [
      orderId,
      emailType,
      toEmail,
      subject,
      status,
      providerMessageId || null,
      errorMessage || null,
    ]
  );
}

async function getOrderWithItems(orderId) {
  const orderResult = await pool.query(`SELECT * FROM orders WHERE id = $1`, [orderId]);

  if (orderResult.rows.length === 0) {
    return null;
  }

  const itemsResult = await pool.query(
    `SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC`,
    [orderId]
  );

  return shapeOrder(orderResult.rows[0], itemsResult.rows);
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

    const emailResult = await sendEmail({
      to: order.customer.email,
      subject: email.subject,
      html: email.html,
    });

    if (emailResult?.skipped) {
      return res.status(503).json({
        error: "Email sending is turned off (EMAIL_ENABLED is not true).",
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

    res.json({
      message: "Customer notified successfully",
    });
  } catch (error) {
    next(error);
  }
}

// A paid session from a legacy Stripe Payment Link: Stripe only sends the
// session, so the line items need a second call.
async function recordPaymentLinkOrder(stripe, session) {
  const lineItems = await stripe.checkout.sessions.listLineItems(session.id, {
    limit: 100,
  });

  const details = session.customer_details || {};
  const shipping =
    session.collected_information?.shipping_details ||
    session.shipping_details ||
    {};
  const address = shipping.address || details.address || {};
  const { firstName, lastName } = splitName(shipping.name || details.name);

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const orderResult = await client.query(
      `
      INSERT INTO orders (
        order_number, stripe_session_id, first_name, last_name, email, phone,
        address, city, postcode, subtotal, total, status, paid_at, currency
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'confirmed', NOW(), $12)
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
        [address.line1, address.line2].filter(Boolean).join(", ") ||
          "Not collected",
        address.city || "Not collected",
        address.postal_code || "Not collected",
        (session.amount_subtotal ?? session.amount_total ?? 0) / 100,
        (session.amount_total ?? 0) / 100,
        session.currency || "aud",
      ]
    );

    // Stripe retries deliveries; a conflict means we already recorded this one.
    if (orderResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return null;
    }

    const order = orderResult.rows[0];

    for (const item of lineItems.data) {
      // Product names in our DB match the Stripe product names (see
      // build-products.js). No match is fine — the name is still recorded.
      const match = await client.query(
        "SELECT id FROM products WHERE name = $1",
        [item.description]
      );

      const unitAmount =
        item.price?.unit_amount ??
        (item.quantity ? item.amount_total / item.quantity : item.amount_total);

      await client.query(
        `
        INSERT INTO order_items (order_id, product_id, product_name, quantity, price)
        VALUES ($1, $2, $3, $4, $5)
        `,
        [
          order.id,
          match.rows[0]?.id || null,
          item.description,
          item.quantity || 1,
          unitAmount / 100,
        ]
      );
    }

    await client.query("COMMIT");

    return getOrderWithItems(order.id);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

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

  const session = event.data.object;
  const kind = session?.metadata?.kind;

  try {
    if (event.type === "checkout.session.expired") {
      if (kind === "shop_order") {
        await pool.query(
          `UPDATE orders SET status = 'expired', updated_at = NOW()
           WHERE id = $1 AND status = 'awaiting_payment' AND stripe_session_id = $2`,
          [Number(session.metadata.orderId), session.id]
        );
      }
      return res.json({ received: true });
    }

    const paidEvent =
      event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded";

    if (!paidEvent || session.payment_status !== "paid") {
      return res.json({ received: true });
    }

    if (kind === "shop_order") {
      const order = await confirmShopOrder(session);
      if (order) await sendOrderReceivedEmail(order);
    } else if (kind === "booking_deposit") {
      const booking = await confirmDeposit(session);
      if (booking) notifyBooking("deposit_paid", booking);
    } else {
      const order = await recordPaymentLinkOrder(stripe, session);
      if (order) await sendOrderReceivedEmail(order);
    }
  } catch (error) {
    // 500 tells Stripe to retry, which is what a transient DB failure needs.
    console.error("Stripe webhook could not be processed:", error);
    return res.status(500).json({ error: "Could not process event" });
  }

  res.json({ received: true });
}

module.exports = {
  getCheckoutConfig,
  createCheckout,
  getCheckoutStatus,
  getAdminOrders,
  updateOrderStatus,
  notifyOrderStatus,
  stripeWebhook,
  parseCart,
};
