// Online store checkout, orders and Stripe.
//
// Flow:
//   1. POST /api/checkout/quote   - the cart asks the server for prices,
//                                    discount, delivery, GST and total.
//   2. POST /api/checkout         - the same quote is stored as an order
//                                    (awaiting_payment) and a Stripe Checkout
//                                    Session is created for exactly that amount
//                                    in AUD. A repeated submit of the same cart
//                                    reuses the open session (checkout_key).
//   3. Stripe webhook / status    - on payment the order is confirmed ONCE in a
//                                    locked transaction: payment recorded,
//                                    discount use counted, stock deducted,
//                                    confirmation email sent.
//   4. Failures, expiry, customer cancel and refunds update payment_status.
//
// Every Stripe event id is recorded, so a redelivered event does nothing.

const pool = require("../config/db");
const { STUDIOS } = require("../db/salon-data");
const { getStripe, stripeEnabled, siteUrl } = require("../utils/stripe");
const { sendEmail } = require("../utils/emailService");
const {
  orderReceivedTemplate,
  orderStatusTemplate,
  orderRefundTemplate,
} = require("../utils/emailTemplates");
const { invoiceHtml } = require("../utils/invoice");
const { notifyBooking } = require("../utils/bookingEmails");
const { formatBooking, withItems } = require("../models/bookingModel");
const { applyMove } = require("./inventoryController");
const { audit } = require("../utils/audit");
const {
  ShopError,
  MAX_QTY,
  cents,
  fingerprint,
  getSettings,
  invoiceToken,
  invoiceTokenValid,
  parseCart,
  quote,
} = require("../services/shopService");

// Fulfilment statuses staff can set on a paid order. Payment states
// (paid, refunded, failed) come from Stripe only.
const ADMIN_STATUSES = ["confirmed", "processing", "ready", "completed", "cancelled"];
const UNPAID = ["awaiting_payment", "expired", "payment_failed"];
const SESSION_MINUTES = 60;

const studioName = (key) => STUDIOS.find((s) => s.k === key)?.name || key;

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
      gstRegistered: settings.gstEnabled,
      pickupStudios: STUDIOS.map((s) => ({ k: s.k, name: s.name, short: s.short })),
      maxQty: MAX_QTY,
    });
  } catch (error) {
    next(error);
  }
}

async function postQuote(req, res, next) {
  try {
    const q = await quote({
      items: req.body?.items,
      fulfilment: req.body?.fulfilment,
      pickupStudio: req.body?.pickupStudio,
      discountCode: req.body?.discountCode,
    });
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

async function createCheckout(req, res, next) {
  try {
    const stripe = getStripe();

    if (!stripe) {
      return res.status(503).json({ error: "Online checkout is not available right now." });
    }

    const checkoutKey = String(req.body?.checkoutKey || "");
    if (checkoutKey && !/^[A-Za-z0-9-]{16,64}$/.test(checkoutKey)) {
      return res.status(400).json({ error: "Invalid checkout reference" });
    }

    const q = await quote({
      items: req.body?.items,
      fulfilment: req.body?.fulfilment,
      pickupStudio: req.body?.pickupStudio,
      discountCode: req.body?.discountCode,
    });

    if (q.cents.total < 50) {
      return res.status(400).json({ error: "The order total must be at least $0.50" });
    }

    const fp = fingerprint(q);

    // Same browser checkout submitted again (double click, back button):
    // reuse the open session instead of creating a second order.
    if (checkoutKey) {
      const open = await pool.query(
        `SELECT * FROM orders WHERE checkout_key = $1 AND status = 'awaiting_payment'
         ORDER BY created_at DESC`,
        [checkoutKey]
      );

      for (const row of open.rows) {
        const fresh = Date.now() - new Date(row.created_at).getTime() < (SESSION_MINUTES - 5) * 60000;
        if (row.checkout_fingerprint === fp && row.checkout_url && fresh) {
          return res.json({ url: row.checkout_url, orderNumber: row.order_number, reused: true });
        }
        // The cart changed: close the old checkout so it can never be paid.
        await expireSession(stripe, row.stripe_session_id);
        await pool.query(
          `UPDATE orders SET status = 'expired', updated_at = NOW()
           WHERE id = $1 AND status = 'awaiting_payment'`,
          [row.id]
        );
      }
    }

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
            subtotal, total, status, fulfilment, pickup_studio, delivery_fee, currency,
            discount_code, discount_amount, gst_amount, gst_registered, payment_status,
            checkout_key, checkout_fingerprint
          )
          VALUES ($1, '', '', '', $2, '', '', $3, $4, 'awaiting_payment', $5, $6, $7, 'aud',
                  $8, $9, $10, $11, 'unpaid', $12, $13)
          ON CONFLICT (order_number) DO NOTHING
          RETURNING *
          `,
          [
            makeOrderNumber(),
            q.fulfilment === "pickup" ? `Pick-up: ${studioName(q.pickupStudio)}` : "",
            q.cents.subtotal / 100,
            q.cents.total / 100,
            q.fulfilment,
            q.pickupStudio,
            q.cents.delivery / 100,
            q.discount ? q.discount.code : null,
            q.cents.discount / 100,
            q.cents.gst / 100,
            q.settings.gstEnabled,
            checkoutKey || null,
            fp,
          ]
        );
        order = inserted.rows[0];
      }

      if (!order) throw new Error("Could not allocate an order number");

      for (const line of q.lines) {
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

      session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          currency: "aud",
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
                shipping_address_collection: { allowed_countries: ["AU"] },
                shipping_options: [
                  {
                    shipping_rate_data: {
                      type: "fixed_amount",
                      display_name: q.view.freeDelivery
                        ? "Free delivery (Australia)"
                        : "Standard delivery (Australia)",
                      fixed_amount: { amount: q.cents.delivery, currency: "aud" },
                    },
                  },
                ],
              }
            : {}),
          // Cards, Apple Pay, Google Pay and Afterpay are switched on in the
          // Stripe Dashboard (dynamic payment methods); Checkout shows each
          // one when the customer's device and the order are eligible.
          ...(process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION
            ? { payment_method_configuration: process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION }
            : {}),
          phone_number_collection: { enabled: true },
          billing_address_collection: "auto",
          metadata: { kind: "shop_order", orderId: String(order.id), orderNumber: order.order_number },
          payment_intent_data: {
            description: `Brow Beauty Hub order ${order.order_number}`,
            metadata: { kind: "shop_order", orderId: String(order.id), orderNumber: order.order_number },
          },
          expires_at: Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60,
          success_url: `${base}/shop/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${base}/shop?checkout=cancelled&order=${encodeURIComponent(order.order_number)}`,
        },
        { idempotencyKey: `shop-order-${order.order_number}` }
      );
    } catch (stripeError) {
      await pool.query(
        `UPDATE orders SET status = 'expired', updated_at = NOW() WHERE id = $1`,
        [order.id]
      );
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
 * can no longer be paid, and the cart stays in their browser.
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

    await pool.query(
      `UPDATE orders SET status = 'expired', updated_at = NOW()
       WHERE id = $1 AND status = 'awaiting_payment'`,
      [order.id]
    );

    res.json({ status: "expired" });
  } catch (error) {
    next(error);
  }
}

/** Customer-facing status for the success page. No personal details. */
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
    const paid = ["paid", "partially_refunded", "refunded"].includes(order.paymentStatus);

    res.json({
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paid,
      fulfilment: order.fulfilment,
      pickupStudio: order.pickupStudioName,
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
    if (!["paid", "partially_refunded", "refunded"].includes(order.paymentStatus)) {
      return res.status(404).type("text/plain").send("Invoice not found");
    }

    res.type("html").send(invoiceHtml(order, await getSettings()));
  } catch (error) {
    next(error);
  }
}

/* -------------------------------------------------------------- shaping */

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
    pickupStudio: order.pickup_studio || null,
    pickupStudioName: STUDIOS.find((s) => s.k === order.pickup_studio)?.name || null,
    paidAt: order.paid_at || null,
    stripePaymentIntent: order.stripe_payment_intent || null,
    stockDeductedAt: order.stock_deducted_at || null,
    stockShortfall: order.stock_shortfall || null,
    source: order.stripe_session_id ? "stripe" : "manual",
    createdAt: order.created_at,
  };
}

async function getOrderWithItems(orderId, db = pool) {
  const orderResult = await db.query(`SELECT * FROM orders WHERE id = $1`, [orderId]);
  if (orderResult.rows.length === 0) return null;

  const itemsResult = await db.query(
    `SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC`,
    [orderId]
  );

  return shapeOrder(orderResult.rows[0], itemsResult.rows);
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
 * Deducts sold stock for an order on an open transaction. Products not linked
 * to a stock line are skipped. If the shelf is short (stock changed after the
 * customer paid), what is there is deducted and the gap is recorded on the
 * order for staff to resolve. Never runs twice for one order.
 */
async function deductStock(db, orderRow, studio) {
  const items = await db.query(
    `
    SELECT oi.quantity, oi.product_name, p.inventory_item_id
    FROM order_items oi
    JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = $1 AND p.inventory_item_id IS NOT NULL
    `,
    [orderRow.id]
  );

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
      });
    }
    if (take < line.quantity) {
      shortfall.push({ item: line.product_name, missing: line.quantity - take, studio });
    }
  }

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
    const shipping =
      session.collected_information?.shipping_details || session.shipping_details || {};
    const address = shipping.address || {};
    const { firstName, lastName } = splitName(shipping.name || details.name);

    await client.query(
      `
      UPDATE orders
      SET status = $2,
          payment_status = 'paid',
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
      WHERE id = $1
      `,
      [
        orderId,
        amountOk ? "confirmed" : "payment_review",
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id || null,
        firstName,
        lastName,
        details.email || "",
        details.phone || null,
        [address.line1, address.line2].filter(Boolean).join(", ") || "Not collected",
        [address.city, address.state].filter(Boolean).join(" ") || "Not collected",
        address.postal_code || "Not collected",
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
      await deductStock(client, row, row.pickup_studio || settings.dispatchStudio);
    }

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
  await pool.query(
    `UPDATE orders SET status = $3, payment_status = $4, updated_at = NOW()
     WHERE id = $1 AND stripe_session_id = $2 AND status = 'awaiting_payment'`,
    [orderId, session.id, status, paymentStatus]
  );
}

/**
 * Records a refund total from Stripe. Idempotent: it stores the total
 * refunded, not an increment, and only emails when the total changes.
 */
async function recordRefund({ paymentIntent, amountCents, refundedCents }) {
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
  return getOrderWithItems(updated.rows[0].id);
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

// A paid session from a legacy Stripe Payment Link: Stripe only sends the
// session, so the line items need a second call.
async function recordPaymentLinkOrder(stripe, session) {
  const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 100 });

  const details = session.customer_details || {};
  const shipping =
    session.collected_information?.shipping_details || session.shipping_details || {};
  const address = shipping.address || details.address || {};
  const { firstName, lastName } = splitName(shipping.name || details.name);

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const orderResult = await client.query(
      `
      INSERT INTO orders (
        order_number, stripe_session_id, first_name, last_name, email, phone,
        address, city, postcode, subtotal, total, status, paid_at, currency,
        payment_status, stripe_payment_intent
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'confirmed', NOW(), $12, 'paid', $13)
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
        [address.line1, address.line2].filter(Boolean).join(", ") || "Not collected",
        address.city || "Not collected",
        address.postal_code || "Not collected",
        (session.amount_subtotal ?? session.amount_total ?? 0) / 100,
        (session.amount_total ?? 0) / 100,
        session.currency || "aud",
        typeof session.payment_intent === "string" ? session.payment_intent : null,
      ]
    );

    // Stripe retries deliveries; a conflict means we already recorded this one.
    if (orderResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return null;
    }

    const order = orderResult.rows[0];

    for (const item of lineItems.data) {
      const match = await client.query("SELECT id FROM products WHERE name = $1", [
        item.description,
      ]);

      const unitAmount =
        item.price?.unit_amount ??
        (item.quantity ? item.amount_total / item.quantity : item.amount_total);

      await client.query(
        `
        INSERT INTO order_items (order_id, product_id, product_name, quantity, price)
        VALUES ($1, $2, $3, $4, $5)
        `,
        [order.id, match.rows[0]?.id || null, item.description, item.quantity || 1, unitAmount / 100]
      );
    }

    const settings = await getSettings(client);
    await deductStock(client, order, settings.dispatchStudio);

    await client.query("COMMIT");

    return getOrderWithItems(order.id);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

const HANDLED_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "charge.refunded",
];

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
        } else if (kind === "booking_deposit") {
          const booking = await confirmDeposit(object);
          if (booking) notifyBooking("deposit_paid", booking);
        } else {
          const order = await recordPaymentLinkOrder(stripe, object);
          if (order) await sendOrderReceivedEmail(order);
        }
        break;
      }

      case "checkout.session.async_payment_failed":
        if (kind === "shop_order") await markCheckoutClosed(object, "payment_failed", "failed");
        break;

      case "checkout.session.expired":
        if (kind === "shop_order") await markCheckoutClosed(object, "expired", "unpaid");
        break;

      case "charge.refunded": {
        const order = await recordRefund({
          paymentIntent:
            typeof object.payment_intent === "string" ? object.payment_intent : object.payment_intent?.id,
          amountCents: object.amount,
          refundedCents: object.amount_refunded,
        });
        if (order) await sendRefundEmail(order);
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

async function deliver(order, emailType, email) {
  if (!order.customer.email) return;

  try {
    const result = await sendEmail({ to: order.customer.email, subject: email.subject, html: email.html });
    if (result?.skipped) return;
    await logEmail({
      orderId: order.id,
      emailType,
      toEmail: order.customer.email,
      subject: email.subject,
      status: "sent",
      providerMessageId: result.id || result.data?.id,
    });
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
    const ordersResult = await pool.query(`SELECT * FROM orders ORDER BY created_at DESC LIMIT 500`);
    const ids = ordersResult.rows.map((o) => o.id);
    const itemsResult = await pool.query(
      `SELECT * FROM order_items WHERE order_id = ANY($1) ORDER BY id ASC`,
      [ids]
    );

    res.json(
      ordersResult.rows.map((row) => {
        const order = shapeOrder(row, itemsResult.rows);
        const paid = ["paid", "partially_refunded", "refunded"].includes(order.paymentStatus);
        return { ...order, invoiceUrl: paid ? invoiceUrlFor(order.orderNumber) : null };
      })
    );
  } catch (error) {
    next(error);
  }
}

async function updateOrderStatus(req, res, next) {
  try {
    const { status } = req.body || {};

    if (!ADMIN_STATUSES.includes(status)) {
      return res.status(400).json({ error: "Invalid order status" });
    }

    const current = await pool.query(`SELECT status, order_number FROM orders WHERE id = $1`, [
      Number(req.params.id),
    ]);

    if (current.rowCount === 0) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Unpaid checkouts and refunds are settled by Stripe, not the console.
    if ([...UNPAID, "refunded"].includes(current.rows[0].status)) {
      return res.status(409).json({ error: "This order's status is set by its payment, not by hand" });
    }

    await pool.query(`UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2`, [
      status,
      Number(req.params.id),
    ]);

    await audit(req, {
      action: "order.status",
      entity: "order",
      entityId: current.rows[0].order_number,
      details: { from: current.rows[0].status, to: status },
    });

    res.json({ message: "Order status updated", order: await getOrderWithItems(Number(req.params.id)) });
  } catch (error) {
    next(error);
  }
}

/**
 * Refunds a paid order through Stripe, in full or in part. The order is
 * updated straight away from Stripe's answer, and again by the
 * charge.refunded webhook (which stores the same total, so nothing doubles).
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
    const requested = req.body?.amount === undefined || req.body?.amount === null || req.body?.amount === ""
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
    });
    if (updated) await sendRefundEmail(updated);

    await audit(req, {
      action: "order.refund",
      entity: "order",
      entityId: order.orderNumber,
      details: { amount: requested / 100, refund: refund.id },
    });

    res.json({ order: updated || (await getOrderWithItems(order.id)) });
  } catch (error) {
    next(error);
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

    res.json({ message: "Customer notified successfully" });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getCheckoutConfig,
  postQuote,
  createCheckout,
  cancelCheckout,
  getCheckoutStatus,
  getInvoice,
  getAdminOrders,
  updateOrderStatus,
  refundOrder,
  notifyOrderStatus,
  stripeWebhook,
  parseCart,
  confirmShopOrder,
};
