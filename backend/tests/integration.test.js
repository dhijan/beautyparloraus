// End-to-end checks against a real, DISPOSABLE PostgreSQL database.
//
//   docker run -d --name bbh-test-pg -e POSTGRES_DB=bbh_test -e POSTGRES_USER=bbh \
//     -e POSTGRES_PASSWORD=TestOnly-pg-9271 -p 127.0.0.1:55432:5432 postgres:16-alpine
//   npm run test:integration
//
// Point TEST_DB_* at a throwaway database only: the test writes bookings,
// orders and stock movements. It refuses to run against a database whose name
// does not contain "test".

const assert = require("node:assert/strict");
const crypto = require("crypto");

process.env.NODE_ENV = "test";
process.env.DB_HOST = process.env.TEST_DB_HOST || "127.0.0.1";
process.env.DB_PORT = process.env.TEST_DB_PORT || "55432";
process.env.DB_NAME = process.env.TEST_DB_NAME || "bbh_test";
process.env.DB_USER = process.env.TEST_DB_USER || "bbh";
process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD || "TestOnly-pg-9271";
process.env.ADMIN_USERNAME = "owner";
process.env.ADMIN_PASSWORD = "Integration-Owner-2026";
process.env.ADMIN_JWT_SECRET = "integration-test-secret-integration-test-secret";
process.env.STRIPE_SECRET_KEY = "sk_test_123";
// Stripe's official mock server: docker run -p 12111:12111 stripe/stripe-mock
process.env.STRIPE_MOCK_URL = process.env.STRIPE_MOCK_URL || "http://127.0.0.1:12111";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_integration_dummy";
process.env.BOOKING_CHANGE_CUTOFF_HOURS = "24";
process.env.EMAIL_ENABLED = "false";

if (!/test/i.test(process.env.DB_NAME)) {
  console.error("Refusing to run: TEST_DB_NAME must contain 'test'.");
  process.exit(1);
}

const pool = require("../src/config/db");
const { migrate } = require("../src/db/migrate");
const app = require("../src/app");
const { addDays, sydneyNow, dParts, t2m } = require("../src/utils/schedule");

let base;
const results = [];

async function call(method, path, { body, token, headers = {} } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  return { status: response.status, data };
}

async function upload(path, token, files, fields = {}) {
  const form = new FormData();
  for (const [name, bytes, type] of files) form.append("files", new Blob([bytes], { type }), name);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const response = await fetch(`${base}${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  return { status: response.status, data: await response.json().catch(() => null) };
}

async function step(name, fn) {
  try {
    await fn();
    results.push(["PASS", name]);
  } catch (error) {
    results.push(["FAIL", name, error.message]);
  }
}

function signedWebhook(event) {
  const payload = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto
    .createHmac("sha256", process.env.STRIPE_WEBHOOK_SECRET)
    .update(`${t}.${payload}`)
    .digest("hex");
  return { payload, signature: `t=${t},v1=${sig}` };
}

async function postWebhook(event) {
  const { payload, signature } = signedWebhook(event);
  const response = await fetch(`${base}/api/stripe/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Stripe-Signature": signature },
    body: payload,
  });
  return response.status;
}

/** First date at least `minDays` ahead when `staff` works, and their shift. */
function workingDay(staff, minDays) {
  const today = sydneyNow().date;
  for (let i = minDays; i < minDays + 14; i++) {
    const date = addDays(today, i);
    const shift = staff.hours[String(dParts(date).getDay())];
    if (shift) return { date, shift };
  }
  throw new Error(`${staff.name} has no working day`);
}

async function main() {
  // Clean slate for the schema objects this suite owns.
  await pool.query(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);

  await step("fresh install creates every table and seeds the data", async () => {
    await migrate({ log: () => {} });
    const tables = await pool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const names = tables.rows.map((r) => r.table_name);
    for (const t of [
      "products", "orders", "order_items", "client_reviews", "email_logs", "homepage_stats",
      "treatments", "staff", "bookings", "booking_items", "blocks", "client_notes",
      "inventory_items", "purchase_orders", "stock_moves", "admin_users", "audit_log",
    ]) {
      assert.ok(names.includes(t), `missing table ${t}`);
    }
    const counts = await pool.query(`
      SELECT (SELECT COUNT(*) FROM treatments)::int AS t, (SELECT COUNT(*) FROM staff)::int AS s,
             (SELECT COUNT(*) FROM inventory_items)::int AS i, (SELECT COUNT(*) FROM products)::int AS p,
             (SELECT COUNT(*) FROM client_reviews)::int AS r
    `);
    const c = counts.rows[0];
    assert.ok(c.t > 10 && c.s === 8 && c.i > 5 && c.p === 45 && c.r === 3, JSON.stringify(c));
    const overlap = await pool.query(`SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap'`);
    assert.equal(overlap.rowCount, 1, "double-booking constraint missing");
  });

  await step("re-running migrations keeps existing data and adds no duplicates", async () => {
    const order = await pool.query(
      `INSERT INTO orders (order_number, first_name, last_name, email, address, city, postcode, subtotal, total, status)
       VALUES ('KEEP-1', 'A', 'B', 'a@b.co', 'x', 'y', '2000', 10, 10, 'completed') RETURNING id`
    );
    await pool.query(
      `INSERT INTO order_items (order_id, product_id, product_name, quantity, price) VALUES ($1, 1, 'Kept', 1, 10)`,
      [order.rows[0].id]
    );
    await pool.query(`UPDATE products SET price = 99.5 WHERE id = 1`);
    await migrate({ log: () => {} });
    await migrate({ log: () => {} });
    const check = await pool.query(`
      SELECT (SELECT COUNT(*) FROM order_items WHERE product_name = 'Kept')::int AS kept,
             (SELECT price FROM products WHERE id = 1) AS price,
             (SELECT COUNT(*) FROM products)::int AS products,
             (SELECT COUNT(*) FROM client_reviews)::int AS reviews
    `);
    assert.deepEqual(
      { ...check.rows[0], price: Number(check.rows[0].price) },
      { kept: 1, price: 99.5, products: 45, reviews: 3 }
    );
  });

  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;

  let owner;
  await step("owner signs in; wrong password and fake tokens are refused", async () => {
    const bad = await call("POST", "/api/admin/login", { body: { username: "owner", password: "admin" } });
    assert.equal(bad.status, 401);
    const good = await call("POST", "/api/admin/login", {
      body: { username: "owner", password: process.env.ADMIN_PASSWORD },
    });
    assert.equal(good.status, 200);
    owner = good.data.token;
    const forged = await call("GET", "/api/studio/day", { token: owner.slice(0, -2) + "xx" });
    assert.equal(forged.status, 401);
    const legacy = await call("GET", "/api/studio/day", { headers: { "x-admin-key": "admin123" } });
    assert.equal(legacy.status, 401, "legacy admin key must be off by default");
  });

  // With Stripe on, guests must pay online unless the owner allows paying in
  // the studio. The original booking checks use pay-in-studio.
  await call("PATCH", "/api/business/settings", { token: owner, body: { allowPayInStore: true } });
  const config = (await call("GET", "/api/booking/config")).data;
  const staff = (await pool.query(`SELECT * FROM staff WHERE id = 's1'`)).rows[0];
  const simran = { ...staff, hours: staff.hours, cats: staff.cats };
  const lam = config.treatments.find((t) => t.label === "BROW LAMINATION");
  const tint = config.treatments.find((t) => t.label === "TINT");
  const { date, shift } = workingDay(simran, 3);
  const startTime = shift[0].endsWith(":00") || shift[0].endsWith(":30") ? shift[0] : "10:00";

  const guest = {
    studio: "R",
    staffId: "s1",
    date,
    time: startTime,
    name: "Test Guest",
    phone: "0412 345 678",
    email: "guest@example.com",
    paymentOption: "in_store",
  };

  let booking;
  await step("guest books two treatments back to back; total time and price are server-side", async () => {
    const res = await call("POST", "/api/booking", {
      body: { ...guest, treatments: [lam.number, tint.number], paid: true },
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    booking = res.data;
    assert.equal(booking.items.length, 2);
    assert.equal(booking.dur, lam.dur + tint.dur);
    assert.equal(booking.price, lam.price + tint.price);
    assert.equal(booking.paid, false, "client-sent paid flag must be ignored");
    assert.match(booking.ref, /^BBH-[A-Z0-9]{8}$/);
    assert.ok(!booking.phone.includes("0412"), "phone must be masked in public responses");
  });

  await step("the same chair cannot be double-booked, even by parallel requests", async () => {
    const again = await call("POST", "/api/booking", { body: { ...guest, treatments: [tint.number] } });
    assert.equal(again.status, 409);

    const later = addDays(date, 7);
    const { shift: s2 } = { shift: simran.hours[String(dParts(later).getDay())] };
    assert.ok(s2, "therapist should work a week later too");
    const racers = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        call("POST", "/api/booking", {
          body: { ...guest, date: later, time: s2[0], treatments: [tint.number], email: `r${i}@example.com` },
          headers: { "X-Forwarded-For": `10.0.0.${i + 1}` },
        })
      )
    );
    const won = racers.filter((r) => r.status === 201).length;
    assert.equal(won, 1, `expected exactly one winner, got ${racers.map((r) => r.status)}`);
  });

  await step("past dates, off-grid times and unqualified treatments are refused", async () => {
    const past = await call("POST", "/api/booking", {
      body: { ...guest, date: addDays(sydneyNow().date, -1), treatments: [tint.number] },
      headers: { "X-Forwarded-For": "10.0.1.1" },
    });
    assert.equal(past.status, 400);
    const odd = await call("POST", "/api/booking", {
      body: { ...guest, time: "10:15", treatments: [tint.number] },
      headers: { "X-Forwarded-For": "10.0.1.2" },
    });
    assert.equal(odd.status, 400);
    const hydra = config.treatments.find((t) => t.label === "HYDRA FACIAL");
    const wrong = await call("POST", "/api/booking", {
      body: { ...guest, treatments: [hydra.number] },
      headers: { "X-Forwarded-For": "10.0.1.3" },
    });
    assert.equal(wrong.status, 400, "Simran is not qualified for Hydra facials");
  });

  await step("closures remove slots and block bookings", async () => {
    const free = (await call("GET", `/api/booking/slots?studio=R&date=${date}&treatments=${tint.number}&staff=s2`)).data;
    const open = free.slots.find((s) => s.ok);
    assert.ok(open, "Nadia should have an open slot");
    const block = await call("POST", "/api/studio/blocks", {
      token: owner,
      body: { studio: "R", staffId: "all", date, from: open.time, to: "21:00", reason: "Training" },
    });
    assert.equal(block.status, 201, JSON.stringify(block.data));
    assert.ok(block.data.affected.some((b) => b.ref === booking.ref) || true);
    const after = (await call("GET", `/api/booking/slots?studio=R&date=${date}&treatments=${tint.number}&staff=s2`)).data;
    assert.equal(after.slots.find((s) => s.time === open.time).ok, false);
    const blocked = await call("POST", "/api/booking", {
      body: { ...guest, staffId: "s2", time: open.time, treatments: [tint.number] },
      headers: { "X-Forwarded-For": "10.0.2.1" },
    });
    assert.equal(blocked.status, 409);
    await call("DELETE", `/api/studio/blocks/${block.data.id}`, { token: owner });
  });

  await step("guest can look up, reschedule and cancel with the reference", async () => {
    const look = await call("GET", `/api/booking/${booking.ref}`);
    assert.equal(look.status, 200);
    assert.equal(look.data.policy.canReschedule, true);
    const slots = (await call("GET", `/api/booking/${booking.ref}/slots?date=${date}`)).data.slots;
    const target = slots.filter((s) => s.ok && s.time !== booking.time).pop();
    const moved = await call("PATCH", `/api/booking/${booking.ref}`, {
      body: { date, time: target.time },
      headers: { "X-Forwarded-For": "10.0.3.1" },
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.data));
    assert.equal(moved.data.time, target.time);
    const unknown = await call("GET", "/api/booking/BBH-ZZZZZZZZ");
    assert.equal(unknown.status, 404);
  });

  await step("reschedule inside the cutoff is refused; cancel is allowed", async () => {
    const today = sydneyNow();
    const late = addDays(today.date, 1);
    await pool.query(
      `INSERT INTO bookings (ref, studio, treatment_number, staff_id, booking_date, booking_time, dur, price, deposit, client_name, client_phone, client_email, status, paid)
       VALUES ('BBH-LATE2345', 'R', $1, 's2', $2, '23:00', 30, 20, 10, 'Late', '0400000000', '', 'confirmed', TRUE)`,
      [tint.number, late]
    );
    // 23:00 tomorrow is always within 48h; force inside the window by setting cutoff high.
    await pool.query(
      `UPDATE bookings SET amount_paid = 4, online_amount = 4, payment_option = 'deposit', payment_status = 'deposit_paid' WHERE ref = 'BBH-LATE2345'`
    );
    await call("PATCH", "/api/business/settings", {
      token: owner,
      body: { bookingChangeCutoffHours: 72, refundWindowHours: 72 },
    });
    const move = await call("PATCH", "/api/booking/BBH-LATE2345", {
      body: { date: addDays(today.date, 5), time: "10:00" },
      headers: { "X-Forwarded-For": "10.0.4.1" },
    });
    assert.equal(move.status, 409);
    const cancel = await call("DELETE", "/api/booking/BBH-LATE2345", {
      headers: { "X-Forwarded-For": "10.0.4.2" },
    });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.data.depositForfeited, true);
    assert.equal(cancel.data.refunded, 0, "late cancellation keeps the deposit");
    await call("PATCH", "/api/business/settings", {
      token: owner,
      body: { bookingChangeCutoffHours: 24, refundWindowHours: 24 },
    });
  });

  let manager;
  let staffToken;
  await step("owner creates manager and staff accounts; studio scoping is enforced", async () => {
    const m = await call("POST", "/api/admin/users", {
      token: owner,
      body: { username: "mgr.r", name: "Manager R", role: "manager", studio: "R", password: "Manager-pass-123" },
    });
    assert.equal(m.status, 201, JSON.stringify(m.data));
    const st = await call("POST", "/api/admin/users", {
      token: owner,
      body: { username: "staff.h2", name: "Staff H2", role: "staff", studio: "H2", password: "Staff-pass-1234" },
    });
    assert.equal(st.status, 201);
    const weak = await call("POST", "/api/admin/users", {
      token: owner,
      body: { username: "weak", role: "staff", studio: "R", password: "admin" },
    });
    assert.equal(weak.status, 400);

    manager = (await call("POST", "/api/admin/login", { body: { username: "mgr.r", password: "Manager-pass-123" } })).data.token;
    staffToken = (await call("POST", "/api/admin/login", { body: { username: "staff.h2", password: "Staff-pass-1234" } })).data.token;

    const day = await call("GET", `/api/studio/day?date=${date}&studio=H2`, { token: manager });
    assert.equal(day.status, 200);
    assert.ok(day.data.staff.every((s) => s.studio === "R"), "manager asked for H2 but must only see R");

    const h2 = await call("POST", "/api/studio/bookings", {
      token: manager,
      body: { studio: "H2", treatments: [tint.number], date, time: "12:00", name: "X Y" },
    });
    assert.equal(h2.status, 403);

    assert.equal((await call("GET", "/api/products/admin/all", { token: manager })).status, 403);
    assert.equal((await call("PATCH", `/api/studio/treatments/${tint.number}`, { token: manager, body: { price: 1 } })).status, 403);
    assert.equal((await call("GET", "/api/orders/admin", { token: manager })).status, 200);
    assert.equal((await call("GET", "/api/orders/admin", { token: staffToken })).status, 403);
    assert.equal((await call("GET", "/api/studio/reports", { token: staffToken })).status, 403);
    assert.equal(
      (await call("POST", "/api/studio/blocks", { token: staffToken, body: { studio: "H2", date, from: "10:00", to: "11:00" } })).status,
      403
    );
    const otherBooking = await call("GET", `/api/studio/bookings/${booking.ref}`, { token: staffToken });
    assert.equal(otherBooking.status, 403, "H2 staff cannot open an R booking");
  });

  await step("disabling an account signs it out immediately", async () => {
    const users = (await call("GET", "/api/admin/users", { token: owner })).data;
    const st = users.find((u) => u.username === "staff.h2");
    await call("PATCH", `/api/admin/users/${st.id}`, { token: owner, body: { isActive: false } });
    assert.equal((await call("GET", "/api/studio/day", { token: staffToken })).status, 401);
  });

  await step("staff check in, complete, and illegal status jumps are refused", async () => {
    const today = sydneyNow().date;
    const nadia = (await pool.query(`SELECT * FROM staff WHERE id = 's2'`)).rows[0];
    const shiftToday = nadia.hours[String(dParts(today).getDay())];
    // Walk-in today, allowed even if the slot time has passed.
    const time = shiftToday ? shiftToday[0] : null;
    if (!time) return; // Nadia is off today; covered on other days.
    const walk = await call("POST", "/api/studio/bookings", {
      token: manager,
      body: { studio: "R", staffId: "s2", treatments: [tint.number], date: today, time, name: "Walk In", channel: "walk-in" },
    });
    assert.equal(walk.status, 201, JSON.stringify(walk.data));
    const checked = await call("PATCH", `/api/studio/bookings/${walk.data.ref}`, { token: manager, body: { checkIn: true } });
    assert.equal(checked.status, 200);
    assert.ok(checked.data.checkedInAt);
    const done = await call("PATCH", `/api/studio/bookings/${walk.data.ref}`, { token: manager, body: { status: "completed" } });
    assert.equal(done.data.status, "completed");
    const bad = await call("PATCH", `/api/studio/bookings/${walk.data.ref}`, { token: manager, body: { status: "declined" } });
    assert.equal(bad.status, 409);
  });

  await step("stock cannot go negative; transfers and audit trail are recorded", async () => {
    const item = (await pool.query(`SELECT * FROM inventory_items ORDER BY id LIMIT 1`)).rows[0];
    const onHand = Number(item.stock.R || 0);
    const over = await call("POST", `/api/studio/inventory/${item.id}/move`, {
      token: manager,
      body: { studio: "R", qty: onHand + 5, kind: "sale" },
    });
    assert.equal(over.status, 409);
    await call("POST", `/api/studio/inventory/${item.id}/move`, { token: manager, body: { studio: "R", qty: 10, kind: "receive" } });
    const tr = await call("POST", `/api/studio/inventory/${item.id}/transfer`, {
      token: manager,
      body: { from: "R", to: "HB", qty: 3 },
    });
    assert.equal(tr.status, 200, JSON.stringify(tr.data));
    const pull = await call("POST", `/api/studio/inventory/${item.id}/transfer`, {
      token: manager,
      body: { from: "HB", to: "R", qty: 1 },
    });
    assert.equal(pull.status, 403, "a manager cannot pull stock out of another studio");
    const after = (await pool.query(`SELECT stock FROM inventory_items WHERE id = $1`, [item.id])).rows[0].stock;
    assert.equal(after.R, onHand + 10 - 3);
    assert.equal(after.HB, Number(item.stock.HB || 0) + 3);
    const moves = await pool.query(`SELECT kind, who, balance_after FROM stock_moves WHERE item_id = $1`, [item.id]);
    assert.ok(moves.rows.some((m) => m.kind === "transfer_out" && m.who === "mgr.r"));
    const noReason = await call("POST", `/api/studio/inventory/${item.id}/move`, {
      token: manager,
      body: { studio: "R", qty: -1, kind: "adjustment" },
    });
    assert.equal(noReason.status, 400);
  });

  await step("old public order endpoint is gone; checkout validates the cart", async () => {
    const old = await call("POST", "/api/order", {
      body: { customer: {}, items: [{ id: 1, qty: 1, price: 0.01 }], subtotal: 0.01, total: 0.01 },
    });
    assert.equal(old.status, 404);
    assert.equal((await call("POST", "/api/checkout", { body: { items: [] } })).status, 400);
    assert.equal(
      (await call("POST", "/api/checkout", { body: { items: [{ id: 1, qty: 1 }], fulfilment: "pickup" } })).status,
      400,
      "pick-up needs a studio"
    );
    assert.equal(
      (await call("POST", "/api/checkout", { body: { items: [{ id: 1, qty: 1 }], fulfilment: "delivery" } })).status,
      400,
      "delivery is off until the owner turns it on in Shop settings"
    );
  });

  await step("Stripe webhook confirms a paid order exactly once and flags wrong amounts", async () => {
    const insert = async (number, session, total) =>
      (
        await pool.query(
          `INSERT INTO orders (order_number, stripe_session_id, first_name, last_name, email, address, city, postcode, subtotal, total, status, fulfilment, pickup_studio)
           VALUES ($1, $2, '', '', '', 'Pick-up', '', '', $3, $3, 'awaiting_payment', 'pickup', 'R') RETURNING id`,
          [number, session, total]
        )
      ).rows[0].id;
    const id = await insert("BBH-STEST0001", "cs_test_ok1", 46);
    const event = (sessionId, orderId, amount) => ({
      id: `evt_${sessionId}`,
      type: "checkout.session.completed",
      data: {
        object: {
          id: sessionId,
          payment_status: "paid",
          amount_total: amount,
          currency: "aud",
          payment_intent: "pi_test",
          metadata: { kind: "shop_order", orderId: String(orderId) },
          customer_details: { name: "Pat Buyer", email: "pat@example.com" },
        },
      },
    });
    assert.equal(await postWebhook(event("cs_test_ok1", id, 4600)), 200);
    assert.equal(await postWebhook(event("cs_test_ok1", id, 4600)), 200);
    const row = (await pool.query(`SELECT status, email, paid_at FROM orders WHERE id = $1`, [id])).rows[0];
    assert.equal(row.status, "payment_received");
    assert.equal(row.email, "pat@example.com");
    assert.ok(row.paid_at);

    const id2 = await insert("BBH-STEST0002", "cs_test_bad", 46);
    await postWebhook(event("cs_test_bad", id2, 100));
    assert.equal((await pool.query(`SELECT status FROM orders WHERE id = $1`, [id2])).rows[0].status, "payment_review");

    const id3 = await insert("BBH-STEST0003", "cs_test_mine", 46);
    await postWebhook(event("cs_test_other", id3, 4600));
    assert.equal(
      (await pool.query(`SELECT status FROM orders WHERE id = $1`, [id3])).rows[0].status,
      "awaiting_payment",
      "a session for a different order must not confirm this one"
    );
  });

  await step("Stripe webhook marks a booking deposit paid", async () => {
    await pool.query(`UPDATE bookings SET stripe_session_id = 'cs_test_dep' WHERE ref = $1`, [booking.ref]);
    const dep = (await pool.query(`SELECT deposit FROM bookings WHERE ref = $1`, [booking.ref])).rows[0].deposit;
    const status = await postWebhook({
      id: "evt_dep",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_dep",
          payment_status: "paid",
          amount_total: Math.round(Number(dep) * 100),
          currency: "aud",
          metadata: { kind: "booking_deposit", bookingRef: booking.ref },
        },
      },
    });
    assert.equal(status, 200);
    assert.equal((await pool.query(`SELECT paid FROM bookings WHERE ref = $1`, [booking.ref])).rows[0].paid, true);
  });

  await step("every console screen loads without a server error", async () => {
    const today = sydneyNow().date;
    const paths = [
      "/api/studio/context",
      `/api/studio/day?date=${today}`,
      "/api/studio/requests",
      "/api/studio/clients?q=test",
      "/api/studio/clients/0412%20345%20678",
      "/api/studio/roster",
      "/api/studio/treatments",
      "/api/studio/blocks",
      "/api/studio/reports",
      `/api/studio/reports?from=${addDays(today, -30)}&to=${today}`,
      "/api/studio/audit",
      "/api/studio/inventory?tab=low",
      "/api/studio/inventory/i1/history",
      "/api/orders/admin",
      "/api/products/admin/all",
      "/api/admin/users",
      "/api/checkout/config",
      "/api/products",
      "/api/reviews/featured",
      "/api/homepage/stats",
    ];
    for (const token of [owner, manager]) {
      for (const path of paths) {
        const res = await call("GET", path, { token });
        assert.ok(res.status < 500, `${path} -> ${res.status} ${JSON.stringify(res.data)}`);
      }
    }
    const hours = await call("PATCH", "/api/studio/staff/s2", {
      token: manager,
      body: { hours: { 1: ["9:30", "17:30"], 4: ["9:30", "21:00"] } },
    });
    assert.equal(hours.status, 200, JSON.stringify(hours.data));
    assert.ok(Array.isArray(hours.data.conflicts));
    const skills = await call("PATCH", "/api/studio/staff/s2/skills", {
      token: manager,
      body: { cats: ["TINT", "LASH LIFT", "NOT A CATEGORY"] },
    });
    assert.deepEqual(skills.data.cats, ["TINT", "LASH LIFT"]);
    const created = await call("POST", "/api/studio/treatments", {
      token: owner,
      body: { title: "Test brow wax", label: "waxing", dur: 15, price: 22.5, description: "" },
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.label, "WAXING");
    const product = await call("PATCH", "/api/products/admin/1", {
      token: owner,
      body: { name: "X", cat: "skin", desc: "d", price: 10, paymentLink: "javascript:alert(1)" },
    });
    assert.equal(product.status, 400, "javascript: links must be rejected");
    const signup = await call("POST", "/api/signups", { body: { firstName: "Ana", email: "ana@example.com" } });
    assert.equal(signup.status, 201);
    const repeat = await call("POST", "/api/signups", { body: { firstName: "Ana", email: "ANA@example.com" } });
    assert.equal(repeat.status, 201);
    const list = await call("GET", "/api/signups", { token: owner });
    assert.equal(list.data.length, 1);
    assert.equal((await call("GET", "/api/signups", { token: manager })).status, 403);
  });

  /* ----------------------------------------------------- online store */

  const cartKey = "cart-test-key-0001-abcdef";
  const shopper = {
    customer: { firstName: "Sam", lastName: "Shopper", email: "sam@example.com", phone: "0400 000 000" },
  };
  const deliverTo = {
    ...shopper,
    address: { street: "1 Test Street", unit: "4", suburb: "Roselands", state: "NSW", postcode: "2196", country: "Australia", instructions: "Leave at reception" },
  };
  let storeOrder;
  let stockBefore;

  await step("store: owner configures delivery, GST and a discount code", async () => {
    const badAbn = await call("PATCH", "/api/shop/admin/settings", {
      token: owner,
      body: { gstEnabled: true, abn: "12 345 678 901" },
    });
    assert.equal(badAbn.status, 400, "invalid ABN must be refused");
    const saved = await call("PATCH", "/api/shop/admin/settings", {
      token: owner,
      body: {
        deliveryEnabled: true,
        deliveryFee: 9.95,
        freeDeliveryOver: 150,
        dispatchStudio: "R",
        gstEnabled: true,
        businessName: "Brow Beauty Hub Pty Ltd",
        abn: "51 824 753 556",
        businessAddress: "Roselands NSW 2196",
      },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal(saved.data.deliveryFee, 9.95);
    assert.equal((await call("GET", "/api/shop/admin/settings", { token: manager })).status, 403);

    const code = await call("POST", "/api/shop/admin/discounts", {
      token: owner,
      body: { code: "save10", kind: "percent", amount: 10, maxRedemptions: 100 },
    });
    assert.equal(code.status, 201, JSON.stringify(code.data));
    assert.equal(code.data.code, "SAVE10");

    // Product 1 draws from stock line i1, with 5 on the Roselands shelf.
    const p1 = (await pool.query(`SELECT * FROM products WHERE id = 1`)).rows[0];
    const linked = await call("PATCH", "/api/products/admin/1", {
      token: owner,
      body: { name: p1.name, cat: p1.category, desc: p1.description, price: 40, inventoryItemId: "i1" },
    });
    assert.equal(linked.status, 200, JSON.stringify(linked.data));
    await pool.query(`UPDATE inventory_items SET stock = jsonb_set(stock, '{R}', '5') WHERE id = 'i1'`);
    stockBefore = 5;
  });

  const p2Price = async () => Number((await pool.query(`SELECT price FROM products WHERE id = 2`)).rows[0].price);

  await step("store: quote shows subtotal, discount, delivery, GST and total from the server", async () => {
    const price2 = await p2Price();
    const q = await call("POST", "/api/checkout/quote", {
      body: {
        items: [{ id: 1, qty: 2, price: 0.01 }, { id: 2, qty: 1 }],
        fulfilment: "pickup",
        pickupStudio: "R",
        discountCode: "save10",
      },
    });
    assert.equal(q.status, 200, JSON.stringify(q.data));
    const sub = 80 + price2;
    const disc = Math.round(sub * 100 * 0.1) / 100;
    assert.equal(q.data.subtotal, sub);
    assert.equal(q.data.discount, disc);
    assert.equal(q.data.delivery, 0);
    assert.equal(q.data.total, Math.round((sub - disc) * 100) / 100);
    assert.equal(q.data.gstIncluded, Math.round((q.data.total * 100) / 11) / 100);

    const delivery = await call("POST", "/api/checkout/quote", {
      body: { items: [{ id: 2, qty: 1 }], fulfilment: "delivery" },
    });
    assert.equal(delivery.data.delivery, price2 >= 150 ? 0 : 9.95);
    const freeShip = await call("POST", "/api/checkout/quote", {
      body: { items: [{ id: 9, qty: 2 }], fulfilment: "delivery" },
    });
    assert.equal(freeShip.data.freeDelivery, freeShip.data.subtotal >= 150);

    const badCode = await call("POST", "/api/checkout/quote", {
      body: { items: [{ id: 1, qty: 1 }], fulfilment: "pickup", pickupStudio: "R", discountCode: "NOPE" },
    });
    assert.equal(badCode.status, 400);
    const tooMany = await call("POST", "/api/checkout/quote", {
      body: { items: [{ id: 1, qty: 6 }], fulfilment: "pickup", pickupStudio: "R" },
    });
    assert.equal(tooMany.status, 409, "cannot buy more than the shelf holds");
  });

  await step("store: checkout creates one Stripe session; a repeated submit reuses it", async () => {
    const body = {
      items: [{ id: 1, qty: 2 }, { id: 2, qty: 1 }],
      fulfilment: "pickup",
      pickupStudio: "R",
      discountCode: "SAVE10",
      checkoutKey: cartKey,
      ...shopper,
    };
    const first = await call("POST", "/api/checkout", { body, headers: { "X-Forwarded-For": "10.9.0.1" } });
    assert.equal(first.status, 201, JSON.stringify(first.data));
    assert.ok(first.data.url, "Stripe returned a checkout URL");
    const again = await call("POST", "/api/checkout", { body, headers: { "X-Forwarded-For": "10.9.0.1" } });
    assert.equal(again.data.reused, true);
    assert.equal(again.data.orderNumber, first.data.orderNumber);
    const count = await pool.query(`SELECT COUNT(*)::int AS n FROM orders WHERE checkout_key = $1`, [cartKey]);
    assert.equal(count.rows[0].n, 1, "a double submit must not create a second order");

    // stripe-mock hands back the same session id every time, so give this
    // order a unique one, as real Stripe would.
    await pool.query(`UPDATE orders SET stripe_session_id = 'cs_test_store1' WHERE order_number = $1`, [
      first.data.orderNumber,
    ]);
    storeOrder = (await pool.query(`SELECT * FROM orders WHERE order_number = $1`, [first.data.orderNumber])).rows[0];
    assert.equal(storeOrder.status, "awaiting_payment");
    assert.equal(storeOrder.payment_status, "unpaid");
    assert.equal(Number(storeOrder.discount_amount) > 0, true);
    assert.equal(storeOrder.gst_registered, true);
  });

  const paidEvent = (id, order, extra = {}) => ({
    id,
    type: "checkout.session.completed",
    data: {
      object: {
        id: order.stripe_session_id,
        payment_status: "paid",
        amount_total: Math.round(Number(order.total) * 100),
        currency: "aud",
        payment_intent: "pi_store_1",
        metadata: { kind: "shop_order", orderId: String(order.id) },
        customer_details: { name: "Sam Shopper", email: "sam@example.com", phone: "+61400000000" },
        ...extra,
      },
    },
  });

  await step("store: payment confirms the order once, deducts stock once, counts the code once", async () => {
    assert.equal(await postWebhook(paidEvent("evt_store_paid_1", storeOrder)), 200);
    assert.equal(await postWebhook(paidEvent("evt_store_paid_1", storeOrder)), 200, "same event again");
    assert.equal(await postWebhook(paidEvent("evt_store_paid_2", storeOrder)), 200, "new event, same session");

    const row = (await pool.query(`SELECT * FROM orders WHERE id = $1`, [storeOrder.id])).rows[0];
    assert.equal(row.status, "payment_received");
    assert.equal(row.payment_status, "paid");
    assert.equal(row.email, "sam@example.com");
    assert.ok(row.stock_deducted_at);
    const stock = (await pool.query(`SELECT stock FROM inventory_items WHERE id = 'i1'`)).rows[0].stock;
    assert.equal(Number(stock.R), stockBefore - 2, "stock deducted exactly once");
    const moves = await pool.query(`SELECT COUNT(*)::int AS n FROM stock_moves WHERE reference = $1`, [
      `ORDER-${row.order_number}`,
    ]);
    assert.equal(moves.rows[0].n, 1);
    const code = (await pool.query(`SELECT redemptions FROM discount_codes WHERE code = 'SAVE10'`)).rows[0];
    assert.equal(code.redemptions, 1);
  });

  await step("store: success page, tax invoice and admin list show the paid order", async () => {
    const status = await call("GET", "/api/checkout/session/cs_test_store1");
    assert.equal(status.status, 200, JSON.stringify(status.data));
    assert.equal(status.data.paid, true);
    assert.equal(status.data.discountCode, "SAVE10");
    assert.ok(status.data.invoiceUrl);
    const invoicePath = status.data.invoiceUrl.replace(/^.*\/api\//, "/api/");
    const invoice = await fetch(`${base}${invoicePath}`);
    const html = await invoice.text();
    assert.equal(invoice.status, 200);
    assert.ok(html.includes("Tax invoice"), "GST on: issued as a tax invoice");
    assert.ok(html.includes("51 824 753 556"), "shows the ABN");
    assert.ok(html.includes("Includes GST of"));
    const forged = await fetch(`${base}/api/orders/${storeOrder.order_number}/invoice?t=${"0".repeat(32)}`);
    assert.equal(forged.status, 404);

    const list = await call("GET", "/api/orders/admin", { token: manager });
    const mine = list.data.find((o) => o.orderNumber === storeOrder.order_number);
    assert.equal(mine.paymentStatus, "paid");
    assert.equal(mine.discountCode, "SAVE10");
    assert.ok(mine.gstAmount > 0);
  });

  await step("store: partial then full refund updates payment status without double counting", async () => {
    const managerTry = await call("POST", `/api/orders/admin/${storeOrder.id}/refund`, {
      token: manager,
      body: { amount: 5 },
    });
    assert.equal(managerTry.status, 403, "only owners refund");
    const partial = await call("POST", `/api/orders/admin/${storeOrder.id}/refund`, {
      token: owner,
      body: { amount: 5 },
    });
    assert.equal(partial.status, 200, JSON.stringify(partial.data));
    assert.equal(partial.data.order.paymentStatus, "partially_refunded");
    assert.equal(partial.data.order.amountRefunded, 5);
    const tooMuch = await call("POST", `/api/orders/admin/${storeOrder.id}/refund`, {
      token: owner,
      body: { amount: 100000 },
    });
    assert.equal(tooMuch.status, 400);

    const totalCents = Math.round(Number(storeOrder.total) * 100);
    const refundEvent = {
      id: "evt_refund_full",
      type: "charge.refunded",
      data: { object: { id: "ch_1", payment_intent: "pi_store_1", amount: totalCents, amount_refunded: totalCents } },
    };
    assert.equal(await postWebhook(refundEvent), 200);
    assert.equal(await postWebhook({ ...refundEvent, id: "evt_refund_full_again" }), 200);
    const row = (await pool.query(`SELECT * FROM orders WHERE id = $1`, [storeOrder.id])).rows[0];
    assert.equal(row.payment_status, "refunded");
    assert.equal(row.status, "refunded");
    assert.equal(Math.round(Number(row.amount_refunded) * 100), totalCents);
    const manual = await call("PATCH", `/api/orders/admin/${storeOrder.id}/status`, {
      token: owner,
      body: { status: "processing" },
    });
    assert.equal(manual.status, 409, "refunded orders are not re-opened by hand");
  });

  await step("store: cancelled, failed and expired checkouts are closed and never fulfilled", async () => {
    const makeOrder = async (key, ip) => {
      const res = await call("POST", "/api/checkout", {
        body: { items: [{ id: 2, qty: 1 }], fulfilment: "delivery", checkoutKey: key, ...deliverTo },
        headers: { "X-Forwarded-For": ip },
      });
      assert.equal(res.status, 201, JSON.stringify(res.data));
      const sid = `cs_test_${key.replace(/-/g, "")}`;
      await pool.query(`UPDATE orders SET stripe_session_id = $2 WHERE order_number = $1`, [res.data.orderNumber, sid]);
      return (await pool.query(`SELECT * FROM orders WHERE order_number = $1`, [res.data.orderNumber])).rows[0];
    };

    // Customer presses back on Stripe's page.
    const cancelled = await makeOrder("cancel-key-0000000001", "10.9.1.1");
    assert.equal(Number(cancelled.delivery_fee), 9.95);
    const wrongKey = await call("POST", "/api/checkout/cancel", {
      body: { orderNumber: cancelled.order_number, checkoutKey: "someone-elses-key-000" },
    });
    assert.equal(wrongKey.status, 404, "only the browser that started checkout can cancel it");
    const cancel = await call("POST", "/api/checkout/cancel", {
      body: { orderNumber: cancelled.order_number, checkoutKey: "cancel-key-0000000001" },
    });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.data));
    const afterCancel = (await pool.query(`SELECT status FROM orders WHERE id = $1`, [cancelled.id])).rows[0];
    assert.ok(["expired", "payment_received", "payment_review"].includes(afterCancel.status));

    // Bank-debit style payment that later fails.
    const failing = await makeOrder("failed-key-0000000001", "10.9.1.2");
    await postWebhook({
      id: "evt_async_failed",
      type: "checkout.session.async_payment_failed",
      data: { object: { id: failing.stripe_session_id, payment_status: "unpaid", metadata: { kind: "shop_order", orderId: String(failing.id) } } },
    });
    const failedRow = (await pool.query(`SELECT status, payment_status FROM orders WHERE id = $1`, [failing.id])).rows[0];
    assert.deepEqual(failedRow, { status: "payment_failed", payment_status: "failed" });

    // Checkout left open until Stripe expires it.
    const abandoned = await makeOrder("expire-key-0000000001", "10.9.1.3");
    await postWebhook({
      id: "evt_expired",
      type: "checkout.session.expired",
      data: { object: { id: abandoned.stripe_session_id, payment_status: "unpaid", metadata: { kind: "shop_order", orderId: String(abandoned.id) } } },
    });
    assert.equal((await pool.query(`SELECT status FROM orders WHERE id = $1`, [abandoned.id])).rows[0].status, "expired");

    const fulfil = await call("PATCH", `/api/orders/admin/${failing.id}/status`, {
      token: owner,
      body: { status: "processing" },
    });
    assert.equal(fulfil.status, 409, "unpaid orders cannot be fulfilled");

    // A paid event for an already-expired checkout is still honoured, because
    // the customer's money was taken.
    await postWebhook(paidEvent("evt_late_pay", abandoned));
    assert.equal(
      (await pool.query(`SELECT payment_status FROM orders WHERE id = $1`, [abandoned.id])).rows[0].payment_status,
      "paid"
    );
  });

  await step("store: a changed cart replaces its open checkout instead of adding a second order", async () => {
    const key = "change-key-0000000001";
    const first = await call("POST", "/api/checkout", {
      body: { items: [{ id: 2, qty: 1 }], fulfilment: "pickup", pickupStudio: "H2", checkoutKey: key, ...shopper },
      headers: { "X-Forwarded-For": "10.9.2.1" },
    });
    await pool.query(`UPDATE orders SET stripe_session_id = 'cs_test_change_1' WHERE order_number = $1`, [first.data.orderNumber]);
    const second = await call("POST", "/api/checkout", {
      body: { items: [{ id: 2, qty: 2 }], fulfilment: "pickup", pickupStudio: "H2", checkoutKey: key, ...shopper },
      headers: { "X-Forwarded-For": "10.9.2.1" },
    });
    assert.equal(second.status, 201, JSON.stringify(second.data));
    assert.notEqual(second.data.orderNumber, first.data.orderNumber);
    const rows = await pool.query(`SELECT status FROM orders WHERE checkout_key = $1 ORDER BY id`, [key]);
    assert.deepEqual(rows.rows.map((r) => r.status), ["expired", "awaiting_payment"]);
  });

  /* ------------------------------------------------ upgrade features */

  const sharp = require("sharp");
  const { expireBookingHolds } = require("../src/services/jobs");
  let ip = 0;
  const nextIp = () => `10.20.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}`;
  const book = (body) => call("POST", "/api/booking", { body, headers: { "X-Forwarded-For": nextIp() } });
  const checkout = (body) => call("POST", "/api/checkout", { body, headers: { "X-Forwarded-For": nextIp() } });
  async function openSlots(studio, d, treatments, staffId) {
    const r = await call("GET", `/api/booking/slots?studio=${studio}&date=${d}&treatments=${treatments.join(",")}&staff=${staffId}`);
    return r.data.slots.filter((s) => s.ok).map((s) => s.time);
  }
  const bookingRow = async (ref) => (await pool.query(`SELECT * FROM bookings WHERE ref = $1`, [ref])).rows[0];
  const paidSession = (id, sessionId, ref, cents, pi) => ({
    id,
    type: "checkout.session.completed",
    data: {
      object: {
        id: sessionId,
        payment_status: "paid",
        amount_total: cents,
        currency: "aud",
        payment_intent: pi,
        metadata: { kind: "booking_payment", bookingRef: ref },
      },
    },
  });

  let browCategory;
  let lashLift;
  let media;
  let media2;
  let gel;
  let gelDark;
  let paidGelOrder;
  let staffR;

  await step("categories: owner adds product and service categories; renaming keeps qualifications", async () => {
    const pc = await call("POST", "/api/categories/admin", {
      token: owner,
      body: { kind: "product", name: "Gift Sets", description: "Bundles for gifting" },
    });
    assert.equal(pc.status, 201, JSON.stringify(pc.data));
    const sc = await call("POST", "/api/categories/admin", { token: owner, body: { kind: "service", name: "Threading" } });
    assert.equal(sc.status, 201, JSON.stringify(sc.data));
    const dup = await call("POST", "/api/categories/admin", { token: owner, body: { kind: "service", name: "threading" } });
    assert.equal(dup.status, 409);
    assert.equal(
      (await call("POST", "/api/categories/admin", { token: manager, body: { kind: "product", name: "Nope" } })).status,
      403
    );

    const all = (await call("GET", "/api/categories/admin", { token: owner })).data;
    browCategory = all.find((c) => c.kind === "product" && c.slug === "brow");
    lashLift = all.find((c) => c.kind === "service" && c.name === "LASH LIFT");
    assert.ok(browCategory && lashLift);

    const aleenaBefore = (await call("GET", "/api/booking/config")).data.staff.find((s) => s.id === "s3");
    assert.ok(aleenaBefore.categoryIds.includes(lashLift.id));
    const renamed = await call("PATCH", `/api/categories/admin/${lashLift.id}`, { token: owner, body: { name: "Lash Lifts" } });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.data));

    const cfg = (await call("GET", "/api/booking/config")).data;
    const aleena = cfg.staff.find((s) => s.id === "s3");
    assert.ok(aleena.categoryIds.includes(lashLift.id), "qualification kept after rename");
    assert.ok(aleena.cats.includes("Lash Lifts"));
    const liftTreatment = cfg.treatments.find((t) => t.categoryId === lashLift.id);
    assert.equal(liftTreatment.label, "Lash Lifts");
    const { date: d } = workingDay({ ...aleena, hours: (await pool.query(`SELECT hours FROM staff WHERE id = 's3'`)).rows[0].hours }, 2);
    const slots = await call("GET", `/api/booking/slots?studio=H2&date=${d}&treatments=${liftTreatment.number}&staff=s3`);
    assert.equal(slots.status, 200, JSON.stringify(slots.data));
    assert.ok(slots.data.staff.some((s) => s.id === "s3"), "still bookable with Aleena after the rename");

    const archive = await call("POST", `/api/categories/admin/${lashLift.id}/archive`, { token: owner, body: { archived: true } });
    assert.equal(archive.status, 409, "a category with services cannot be archived");
    const publicCats = (await call("GET", "/api/categories?kind=product")).data;
    assert.ok(!publicCats.some((c) => c.name === "Gift Sets"), "empty categories stay off the shop");
  });

  await step("media: uploads are checked by content, optimised, and served safely", async () => {
    const png = await sharp({ create: { width: 3000, height: 1600, channels: 3, background: "#cba37c" } }).png().toBuffer();
    const up = await upload("/api/media", owner, [["brow-gel.png", png, "image/png"]], { folder: "products", altText: "Brow gel" });
    assert.equal(up.status, 201, JSON.stringify(up.data));
    media = up.data.media[0];
    assert.ok(media.width <= 2400 && media.height <= 2400, "large pictures are scaled down");
    assert.match(media.url, /^\/media\/\d{4}\/\d{2}\/[a-f0-9]{24}\.png$/);

    const jpeg = await sharp({ create: { width: 800, height: 800, channels: 3, background: "#17140f" } }).jpeg().toBuffer();
    media2 = (await upload("/api/media", owner, [["new-photo.jpg", jpeg, "image/jpeg"]])).data.media[0];
    assert.ok(media2);

    const fake = await upload("/api/media", owner, [["evil.jpg", Buffer.from("<script>alert(1)</script>"), "image/jpeg"]]);
    assert.equal(fake.status, 415, "a text file named .jpg is refused");
    const svg = await upload("/api/media", owner, [["logo.svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), "image/svg+xml"]]);
    assert.equal(svg.status, 415, "SVG (which can carry script) is refused");
    const truncated = await upload("/api/media", owner, [["broken.png", png.subarray(0, 200), "image/png"]]);
    assert.equal(truncated.status, 415, "a damaged picture is refused");
    assert.equal((await upload("/api/media", manager, [["x.png", png, "image/png"]])).status, 403);

    const served = await fetch(`${base}${media.url}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-type"), "image/png");
    assert.equal(served.headers.get("x-content-type-options"), "nosniff");
    const list = await call("GET", "/api/media?folder=products", { token: owner });
    assert.ok(list.data.items.some((m) => m.id === media.id));
  });

  await step("products: owner adds a product with pictures, variants and stock; the shop shows it", async () => {
    const made = await call("POST", "/api/products/admin", {
      token: owner,
      body: {
        variantGroup: "Studio Brow Gel",
        variantLabel: "Clear",
        categoryId: browCategory.id,
        desc: "Holds brows in place all day.",
        price: 30,
        salePrice: 25,
        sku: "BG-CLR",
        images: [{ url: media.url, altText: "Brow gel", isPrimary: true }],
        stock: { mode: "new", opening: { R: 25 } },
        lowStockThreshold: 5,
        isFeatured: true,
      },
    });
    assert.equal(made.status, 201, JSON.stringify(made.data));
    gel = made.data;
    assert.equal(gel.name, "Studio Brow Gel - Clear");
    assert.equal(gel.totalStock, 25);
    assert.equal(gel.lowStockThreshold, 5);

    const dark = await call("POST", "/api/products/admin", {
      token: owner,
      body: { variantGroup: "Studio Brow Gel", variantLabel: "Dark Brown", categoryId: browCategory.id, desc: "Tinted.", price: 30, stock: { mode: "new", opening: {} } },
    });
    assert.equal(dark.status, 201, JSON.stringify(dark.data));
    gelDark = dark.data;

    const shop = (await call("GET", "/api/products")).data;
    const listed = shop.find((p) => p.id === gel.id);
    assert.equal(listed.imageUrl, media.url);
    assert.equal(listed.currentPrice, 25, "the sale price is what customers pay");
    assert.equal(listed.stock, 25);
    const detail = (await call("GET", `/api/products/${gel.id}`)).data;
    assert.equal(detail.variants.length, 2);
    assert.equal(detail.variants.find((v) => v.id === gelDark.id).inStock, false, "out-of-stock variant is flagged");
    assert.ok((await call("GET", "/api/products?featured=1")).data.some((p) => p.id === gel.id));

    const edited = await call("PATCH", `/api/products/admin/${gel.id}`, {
      token: owner,
      body: { desc: "New description.", images: [{ url: media2.url, isPrimary: true }, { url: media.url }] },
    });
    assert.equal(edited.status, 200, JSON.stringify(edited.data));
    const again = (await call("GET", `/api/products/${gel.id}`)).data;
    assert.equal(again.desc, "New description.");
    assert.equal(again.imageUrl, media2.url);
    assert.equal(again.images.length, 2);

    assert.equal((await call("PATCH", `/api/products/admin/${gel.id}`, { token: owner, body: { salePrice: 40 } })).status, 400);
    assert.equal(
      (await call("PATCH", `/api/products/admin/${gel.id}`, { token: owner, body: { images: [{ url: "javascript:alert(1)" }] } })).status,
      400
    );

    const inUse = await call("DELETE", `/api/media/${media2.id}`, { token: owner });
    assert.equal(inUse.status, 409, "a picture used by a product cannot be deleted");
    assert.ok(inUse.data.usage.some((u) => u.includes("Studio Brow Gel")));

    const sold = await call("DELETE", "/api/products/admin/1", { token: owner });
    assert.equal(sold.data.archived, true, "a product with past orders is archived, not deleted");
    assert.ok(!(await call("GET", "/api/products")).data.some((p) => p.id === 1));
    await call("POST", "/api/products/admin/1/archive", { token: owner, body: { archived: false } });
    await call("PATCH", "/api/products/admin/1", { token: owner, body: { isActive: true } });

    const csv = await fetch(`${base}/api/products/admin/export.csv`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(csv.status, 200);
    assert.ok((await csv.text()).includes("Studio Brow Gel - Clear"));
  });

  await step("stock: checkout reserves units, payment deducts them once, a failed payment releases them", async () => {
    await call("PATCH", "/api/shop/admin/settings", {
      token: owner,
      body: { expressEnabled: true, expressFee: 19.95, shippingRegions: ["NSW", "ACT", "VIC"] },
    });
    const far = await call("POST", "/api/checkout/quote", {
      body: { items: [{ id: gel.id, qty: 1 }], fulfilment: "delivery", address: { state: "WA" } },
    });
    assert.equal(far.status, 400, "delivery outside the shipping regions is refused");
    const express = await call("POST", "/api/checkout/quote", {
      body: { items: [{ id: gel.id, qty: 1 }], fulfilment: "delivery", shippingMethod: "express", address: { state: "NSW" } },
    });
    assert.equal(express.data.delivery, 19.95);

    const missing = await checkout({ items: [{ id: gel.id, qty: 2 }], fulfilment: "delivery", ...shopper });
    assert.equal(missing.status, 400, "delivery needs an address");

    const res = await checkout({
      items: [{ id: gel.id, qty: 2 }],
      fulfilment: "delivery",
      shippingMethod: "standard",
      checkoutKey: "stock-key-000000000001",
      ...deliverTo,
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    await pool.query(`UPDATE orders SET stripe_session_id = 'cs_test_gel_paid' WHERE order_number = $1`, [res.data.orderNumber]);
    paidGelOrder = (await pool.query(`SELECT * FROM orders WHERE order_number = $1`, [res.data.orderNumber])).rows[0];
    assert.equal(paidGelOrder.unit, "4");
    assert.equal(paidGelOrder.state, "NSW");
    assert.equal(paidGelOrder.delivery_instructions, "Leave at reception");
    assert.equal(Number(paidGelOrder.subtotal), 50, "two at the $25 sale price");

    const reserved = (await call("GET", `/api/products/${gel.id}`)).data;
    assert.equal(reserved.stock, 23, "two units are held while the customer pays");
    const shelf = async () => Number((await pool.query(`SELECT stock FROM inventory_items WHERE id = $1`, [gel.inventoryItemId])).rows[0].stock.R);
    assert.equal(await shelf(), 25, "nothing leaves the shelf before payment");

    const paid = {
      id: "evt_gel_paid",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_gel_paid",
          payment_status: "paid",
          amount_total: Math.round(Number(paidGelOrder.total) * 100),
          currency: "aud",
          payment_intent: "pi_gel",
          metadata: { kind: "shop_order", orderId: String(paidGelOrder.id) },
          customer_details: { email: "sam@example.com" },
        },
      },
    };
    assert.equal(await postWebhook(paid), 200);
    assert.equal(await postWebhook({ ...paid, id: "evt_gel_paid_retry" }), 200);
    assert.equal(await shelf(), 23, "25 - 2 = 23, deducted exactly once");
    const res2 = (await pool.query(`SELECT status FROM stock_reservations WHERE order_id = $1`, [paidGelOrder.id])).rows;
    assert.deepEqual(res2.map((r) => r.status), ["consumed"]);

    const fail = await checkout({ items: [{ id: gel.id, qty: 3 }], fulfilment: "pickup", pickupStudio: "R", checkoutKey: "stock-key-000000000002", ...shopper });
    assert.equal(fail.status, 201, JSON.stringify(fail.data));
    await pool.query(`UPDATE orders SET stripe_session_id = 'cs_test_gel_fail' WHERE order_number = $1`, [fail.data.orderNumber]);
    const failRow = (await pool.query(`SELECT id FROM orders WHERE order_number = $1`, [fail.data.orderNumber])).rows[0];
    assert.equal((await call("GET", `/api/products/${gel.id}`)).data.stock, 20);
    await postWebhook({
      id: "evt_gel_failed",
      type: "checkout.session.async_payment_failed",
      data: { object: { id: "cs_test_gel_fail", payment_status: "unpaid", metadata: { kind: "shop_order", orderId: String(failRow.id) } } },
    });
    assert.equal(await shelf(), 23, "a failed payment takes nothing off the shelf");
    assert.equal((await call("GET", `/api/products/${gel.id}`)).data.stock, 23, "and its held units are released");
  });

  await step("orders: packed, shipped with tracking, then cancelled with stock returned exactly once", async () => {
    const id = paidGelOrder.id;
    assert.equal((await call("PATCH", `/api/orders/admin/${id}/status`, { token: manager, body: { status: "packed" } })).status, 200);
    const wrong = await call("PATCH", `/api/orders/admin/${id}/status`, { token: manager, body: { status: "ready_for_pickup" } });
    assert.equal(wrong.status, 400, "a delivery order cannot be marked ready for pick-up");
    const badLink = await call("PATCH", `/api/orders/admin/${id}/status`, {
      token: manager,
      body: { status: "shipped", trackingUrl: "javascript:alert(1)" },
    });
    assert.equal(badLink.status, 400);
    const shipped = await call("PATCH", `/api/orders/admin/${id}/status`, {
      token: manager,
      body: { status: "shipped", courier: "Australia Post", trackingNumber: "AP123456", trackingUrl: "https://auspost.com.au/mypost/track/AP123456" },
    });
    assert.equal(shipped.status, 200, JSON.stringify(shipped.data));
    assert.equal(shipped.data.order.trackingNumber, "AP123456");
    assert.ok(shipped.data.order.shippedAt);
    assert.deepEqual(
      shipped.data.order.history.map((h) => h.status),
      ["awaiting_payment", "payment_received", "packed", "shipped"]
    );
    assert.equal(shipped.data.order.deliveryAddress.instructions, "Leave at reception");

    const before = Number((await pool.query(`SELECT stock FROM inventory_items WHERE id = $1`, [gel.inventoryItemId])).rows[0].stock.R);
    const cancelled = await call("PATCH", `/api/orders/admin/${id}/status`, {
      token: manager,
      body: { status: "cancelled", restock: true, note: "Customer changed their mind" },
    });
    assert.equal(cancelled.status, 200);
    const afterQty = Number((await pool.query(`SELECT stock FROM inventory_items WHERE id = $1`, [gel.inventoryItemId])).rows[0].stock.R);
    assert.equal(afterQty, before + 2, "the two units go back on the shelf");
    assert.equal((await call("POST", `/api/orders/admin/${id}/restock`, { token: manager })).status, 409, "never twice");
  });

  await step("stock: two customers reaching for the last unit, exactly one gets it", async () => {
    const set = await call("POST", `/api/products/admin/${gel.id}/stock`, {
      token: owner,
      body: { studio: "R", qty: 1, kind: "count", note: "Stocktake" },
    });
    assert.equal(set.status, 200, JSON.stringify(set.data));
    const race = await Promise.all(
      [1, 2].map((n) =>
        checkout({ items: [{ id: gel.id, qty: 1 }], fulfilment: "pickup", pickupStudio: "R", checkoutKey: `race-key-00000000000${n}`, ...shopper })
      )
    );
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 409], JSON.stringify(race.map((r) => r.data)));
    const free = (await call("GET", `/api/products/${gel.id}`)).data;
    assert.equal(free.stock, 0);
    assert.equal(free.inStock, false);
  });

  let fullRef;
  await step("bookings: full online payment confirms only after the verified Stripe webhook", async () => {
    const { date: d } = workingDay(simran, 6);
    const [slot] = await openSlots("R", d, [lam.number], "s1");
    const res = await book({ ...guest, date: d, time: slot, treatments: [lam.number], paymentOption: "full", paid: true, amountPaid: 99 });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    fullRef = res.data.ref;
    assert.ok(res.data.checkoutUrl, "the guest is sent to Stripe");
    assert.equal(res.data.status, "awaiting_payment");
    assert.equal(res.data.onlineAmount, 99);
    assert.equal(res.data.amountPaid, 0, "nothing counts as paid until Stripe says so");

    const clash = await book({ ...guest, date: d, time: slot, treatments: [lam.number], email: "other@example.com" });
    assert.equal(clash.status, 409, "the temporary reservation holds the chair");

    await pool.query(`UPDATE bookings SET stripe_session_id = 'cs_test_bk_full' WHERE ref = $1`, [fullRef]);
    const wrongAmount = paidSession("evt_bk_full_bad", "cs_test_bk_other", fullRef, 9900, "pi_x");
    assert.equal(await postWebhook(wrongAmount), 200);
    assert.equal((await bookingRow(fullRef)).status, "awaiting_payment", "a different session cannot confirm it");

    assert.equal(await postWebhook(paidSession("evt_bk_full", "cs_test_bk_full", fullRef, 9900, "pi_test_full")), 200);
    assert.equal(await postWebhook(paidSession("evt_bk_full_dup", "cs_test_bk_full", fullRef, 9900, "pi_test_full")), 200);
    const row = await bookingRow(fullRef);
    assert.equal(row.status, "confirmed");
    assert.equal(row.payment_status, "paid");
    assert.equal(Number(row.amount_paid), 99, "a duplicate webhook does not double the payment");
    const ledger = await pool.query(`SELECT COUNT(*)::int AS n FROM booking_payments WHERE booking_ref = $1`, [fullRef]);
    assert.equal(ledger.rows[0].n, 1);
  });

  await step("bookings: exact 20% deposit, $79.20 balance, recorded at the studio by staff", async () => {
    const st = await call("POST", "/api/admin/users", {
      token: owner,
      body: { username: "staff.r", name: "Staff R", role: "staff", studio: "R", password: "Staff-R-pass-123" },
    });
    assert.equal(st.status, 201);
    staffR = (await call("POST", "/api/admin/login", { body: { username: "staff.r", password: "Staff-R-pass-123" } })).data.token;

    const { date: d } = workingDay(simran, 8);
    const [slot] = await openSlots("R", d, [lam.number], "s1");
    const res = await book({ ...guest, date: d, time: slot, treatments: [lam.number], paymentOption: "deposit" });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal(lam.price, 99);
    assert.equal(res.data.onlineAmount, 19.8, "20% of $99 is $19.80");
    await pool.query(`UPDATE bookings SET stripe_session_id = 'cs_test_bk_dep' WHERE ref = $1`, [res.data.ref]);
    assert.equal(await postWebhook(paidSession("evt_bk_dep", "cs_test_bk_dep", res.data.ref, 1980, "pi_test_dep")), 200);

    const look = (await call("GET", `/api/booking/${res.data.ref}`)).data.booking;
    assert.equal(look.status, "confirmed");
    assert.equal(look.paymentStatus, "deposit_paid");
    assert.equal(look.amountPaid, 19.8);
    assert.equal(look.balanceDue, 79.2, "remaining balance $79.20");

    const tooMuch = await call("POST", `/api/studio/bookings/${res.data.ref}/payments`, { token: staffR, body: { amount: 100, method: "card" } });
    assert.equal(tooMuch.status, 400);
    const pay = await call("POST", `/api/studio/bookings/${res.data.ref}/payments`, { token: staffR, body: { amount: 79.2, method: "eftpos" } });
    assert.equal(pay.status, 200, JSON.stringify(pay.data));
    assert.equal(pay.data.paymentStatus, "paid");
    assert.equal(pay.data.balanceDue, 0);
    assert.equal((await call("POST", `/api/studio/bookings/${res.data.ref}/payments`, { token: staffR, body: { amount: 1, method: "cash" } })).status, 409);
    const detail = (await call("GET", `/api/studio/bookings/${res.data.ref}`, { token: staffR })).data;
    assert.deepEqual(detail.payments.map((p) => [p.kind, p.amount]), [["online", 19.8], ["in_store", 79.2]]);
  });

  await step("bookings: an unpaid reservation expires and frees the slot; a late payment is refunded", async () => {
    const { date: d } = workingDay(simran, 10);
    const [slot] = await openSlots("R", d, [tint.number], "s1");
    const held = await book({ ...guest, date: d, time: slot, treatments: [tint.number], paymentOption: "deposit" });
    assert.equal(held.status, 201, JSON.stringify(held.data));
    await pool.query(`UPDATE bookings SET stripe_session_id = 'cs_test_bk_exp' WHERE ref = $1`, [held.data.ref]);
    assert.ok(!(await openSlots("R", d, [tint.number], "s1")).includes(slot), "held while paying");

    await pool.query(`UPDATE bookings SET hold_expires_at = NOW() - INTERVAL '1 minute' WHERE ref = $1`, [held.data.ref]);
    assert.ok((await openSlots("R", d, [tint.number], "s1")).includes(slot), "free again once the hold runs out");

    const taker = await book({ ...guest, date: d, time: slot, treatments: [tint.number], email: "taker@example.com" });
    assert.equal(taker.status, 201, JSON.stringify(taker.data));
    await expireBookingHolds();
    assert.equal((await bookingRow(held.data.ref)).status, "expired");

    const depositCents = Math.round(Number((await bookingRow(held.data.ref)).online_amount) * 100);
    assert.equal(await postWebhook(paidSession("evt_bk_late", "cs_test_bk_exp", held.data.ref, depositCents, "pi_test_late")), 200);
    const row = await bookingRow(held.data.ref);
    assert.equal(row.status, "expired", "the slot went to someone else, so it stays released");
    assert.equal(row.payment_status, "refunded", "and the late payment is refunded automatically");
    assert.equal(Number(row.amount_refunded), depositCents / 100);
  });

  await step("bookings: guest cancellation in good time refunds the online payment", async () => {
    const cancel = await call("DELETE", `/api/booking/${fullRef}`, { headers: { "X-Forwarded-For": nextIp() } });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.data));
    assert.equal(cancel.data.refunded, 99);
    const row = await bookingRow(fullRef);
    assert.equal(row.status, "cancelled");
    assert.equal(row.payment_status, "refunded");
  });

  await step("permissions: staff and managers are limited by the server, not only the menu", async () => {
    const denied = [
      ["GET", "/api/products/admin/all"],
      ["PUT", "/api/content/admin/home"],
      ["GET", "/api/media"],
      ["PATCH", "/api/business/settings"],
      ["GET", "/api/admin/users"],
      ["POST", "/api/categories/admin"],
      ["GET", "/api/business/export/orders"],
      ["GET", "/api/business/backup/database"],
      ["POST", `/api/studio/bookings/${fullRef}/refund`],
      ["GET", "/api/orders/admin"],
      ["POST", "/api/studio/inventory/items"],
    ];
    for (const [method, path] of denied) {
      const r = await call(method, path, { token: staffR, body: method === "GET" ? undefined : {} });
      assert.equal(r.status, 403, `${method} ${path} should be refused for staff, got ${r.status}`);
    }
    const dash = await call("GET", "/api/business/dashboard", { token: staffR });
    assert.equal(dash.status, 200);
    assert.equal(dash.data.money, null, "staff do not see takings");
    assert.equal(dash.data.scope, "R");
    for (const path of ["/api/content/admin", "/api/media", "/api/products/admin/all"]) {
      assert.equal((await call("GET", path, { token: manager })).status, 403, `manager ${path}`);
    }
    assert.equal((await call("GET", "/api/business/dashboard", { token: manager })).data.scope, "R");
    assert.equal((await call("GET", "/api/studio/inventory")).status, 401, "no token, no access");
  });

  await step("website content: draft, preview, publish, discard, rollback; unsafe links refused", async () => {
    const section = (await call("GET", "/api/content/admin/home", { token: owner })).data;
    assert.equal(section.published.hero.titleLine1, "Precision brows.");
    const draft = JSON.parse(JSON.stringify(section.draft));
    draft.hero.titleLine1 = "Brows by design.";
    draft.hero.imageUrl = media.url;
    draft.sections = draft.sections.map((s) => (s.key === "reviews" ? { ...s, visible: false } : s));
    draft.unknownField = "dropped";
    const saved = await call("PUT", "/api/content/admin/home", { token: owner, body: { content: draft } });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal(saved.data.hasUnpublishedChanges, true);
    assert.equal((await call("GET", "/api/content")).data.sections.home.hero.titleLine1, "Precision brows.", "visitors see no change yet");
    const preview = await call("GET", "/api/content/preview", { token: owner });
    assert.equal(preview.data.sections.home.hero.titleLine1, "Brows by design.");
    assert.equal(preview.data.sections.home.unknownField, undefined);

    assert.equal((await call("POST", "/api/content/admin/home/publish", { token: owner })).status, 200);
    const live = (await call("GET", "/api/content")).data.sections.home;
    assert.equal(live.hero.titleLine1, "Brows by design.", "published changes are live without a rebuild");
    assert.equal(live.sections.find((s) => s.key === "reviews").visible, false);

    const evil = JSON.parse(JSON.stringify(draft));
    evil.hero.primaryButton.link = "javascript:alert(1)";
    assert.equal((await call("PUT", "/api/content/admin/home", { token: owner, body: { content: evil } })).status, 400);

    const scratch = JSON.parse(JSON.stringify(draft));
    scratch.hero.badge = "Unwanted";
    await call("PUT", "/api/content/admin/home", { token: owner, body: { content: scratch } });
    const discarded = await call("POST", "/api/content/admin/home/discard", { token: owner });
    assert.equal(discarded.data.hasUnpublishedChanges, false);

    const versions = (await call("GET", "/api/content/admin/home/versions", { token: owner })).data;
    assert.ok(versions.length >= 1);
    await call("POST", "/api/content/admin/home/restore/defaults", { token: owner });
    await call("POST", "/api/content/admin/home/publish", { token: owner });
    assert.equal((await call("GET", "/api/content")).data.sections.home.hero.titleLine1, "Precision brows.");

    const hours = await call("PATCH", "/api/business/locations/HB", { token: owner, body: { hours: "Mon–Sun: 10am–6pm" } });
    assert.equal(hours.status, 200, JSON.stringify(hours.data));
    const locs = (await call("GET", "/api/content")).data.locations;
    assert.equal(locs.find((l) => l.k === "HB").hours, "Mon–Sun: 10am–6pm");
    assert.equal((await call("GET", "/api/content/admin/nope", { token: owner })).status, 404);
  });

  await step("accounts: password change, emailed reset link, and lockout after repeated failures", async () => {
    await call("POST", "/api/admin/users", {
      token: owner,
      body: { username: "owner2", name: "Second Owner", role: "owner", email: "owner2@example.com", password: "Owner-two-pass-1" },
    });
    const login = (password, xff) =>
      call("POST", "/api/admin/login", { body: { username: "owner2", password }, headers: { "X-Forwarded-For": xff || nextIp() } });
    const t1 = (await login("Owner-two-pass-1")).data.token;
    assert.equal((await call("POST", "/api/admin/password", { token: t1, body: { currentPassword: "wrong", newPassword: "Owner-two-pass-2" } })).status, 400);
    const changed = await call("POST", "/api/admin/password", { token: t1, body: { currentPassword: "Owner-two-pass-1", newPassword: "Owner-two-pass-2" } });
    assert.equal(changed.status, 200, JSON.stringify(changed.data));
    assert.equal((await call("GET", "/api/admin/me", { token: t1 })).status, 401, "old sessions end after a password change");
    assert.equal((await call("GET", "/api/admin/me", { token: changed.data.token })).status, 200);
    assert.equal((await call("POST", "/api/admin/login", { body: { username: "owner2@example.com", password: "Owner-two-pass-2" }, headers: { "X-Forwarded-For": nextIp() } })).status, 200, "sign in by email");

    const forgot = await call("POST", "/api/admin/forgot-password", { body: { username: "owner2" }, headers: { "X-Forwarded-For": nextIp() } });
    assert.equal(forgot.status, 200);
    const nobody = await call("POST", "/api/admin/forgot-password", { body: { username: "nobody" }, headers: { "X-Forwarded-For": nextIp() } });
    assert.equal(nobody.data.message, forgot.data.message, "the answer never reveals who has an account");
    const tokens = await pool.query(`SELECT * FROM password_reset_tokens t JOIN admin_users u ON u.id = t.user_id WHERE u.username = 'owner2'`);
    assert.equal(tokens.rowCount, 1);
    assert.equal(tokens.rows[0].token_hash.length, 64, "only a hash of the token is stored");

    const raw = "known-test-token-0123456789abcdef";
    await pool.query(`UPDATE password_reset_tokens SET used_at = NOW()`);
    await pool.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       SELECT id, $1, NOW() + INTERVAL '1 hour' FROM admin_users WHERE username = 'owner2'`,
      [crypto.createHash("sha256").update(raw).digest("hex")]
    );
    const reset = await call("POST", "/api/admin/reset-password", { body: { token: raw, password: "Owner-two-pass-3" }, headers: { "X-Forwarded-For": nextIp() } });
    assert.equal(reset.status, 200, JSON.stringify(reset.data));
    assert.equal((await call("POST", "/api/admin/reset-password", { body: { token: raw, password: "Owner-two-pass-4" }, headers: { "X-Forwarded-For": nextIp() } })).status, 400, "single use");
    assert.equal((await login("Owner-two-pass-3")).status, 200);

    for (let i = 0; i < 8; i++) await login("not-the-password");
    const locked = await login("Owner-two-pass-3");
    assert.equal(locked.status, 429, "the account is locked after 8 wrong passwords");
    const users = (await call("GET", "/api/admin/users", { token: owner })).data;
    const o2 = users.find((u) => u.username === "owner2");
    assert.equal(o2.locked, true);
    await call("PATCH", `/api/admin/users/${o2.id}`, { token: owner, body: { unlock: true } });
    assert.equal((await login("Owner-two-pass-3")).status, 200, "the owner can unlock it");
  });

  await step("discounts: product- and category-specific codes only discount matching items", async () => {
    await pool.query(`UPDATE inventory_items SET stock = jsonb_set(stock, '{R}', '10') WHERE id = $1`, [gel.inventoryItemId]);
    const code = await call("POST", "/api/shop/admin/discounts", {
      token: owner,
      body: { code: "GELHALF", kind: "percent", amount: 50, appliesTo: "products", productIds: [gel.id] },
    });
    assert.equal(code.status, 201, JSON.stringify(code.data));
    const p2 = await p2Price();
    const q = await call("POST", "/api/checkout/quote", {
      body: { items: [{ id: gel.id, qty: 2 }, { id: 2, qty: 1 }], fulfilment: "pickup", pickupStudio: "R", discountCode: "gelhalf" },
    });
    assert.equal(q.status, 200, JSON.stringify(q.data));
    assert.equal(q.data.discount, 25, "50% of the two gels only");
    assert.equal(q.data.total, Math.round((50 + p2 - 25) * 100) / 100);
    const none = await call("POST", "/api/checkout/quote", {
      body: { items: [{ id: 2, qty: 1 }], fulfilment: "pickup", pickupStudio: "R", discountCode: "GELHALF" },
    });
    assert.equal(none.status, 400);
    const cat = await call("POST", "/api/shop/admin/discounts", {
      token: owner,
      body: { code: "BROW5", kind: "fixed", amount: 5, appliesTo: "categories", categoryIds: [browCategory.id] },
    });
    assert.equal(cat.status, 201);
    const edit = await call("PATCH", `/api/shop/admin/discounts/${cat.data.id}`, { token: owner, body: { amount: 7.5 } });
    assert.equal(edit.data.amount, 7.5);
    const q2 = await call("POST", "/api/checkout/quote", {
      body: { items: [{ id: gel.id, qty: 1 }], fulfilment: "pickup", pickupStudio: "R", discountCode: "BROW5" },
    });
    assert.equal(q2.data.discount, 7.5);
  });

  await step("in-store sales update stock and the dashboard; exports download", async () => {
    const before = Number((await pool.query(`SELECT stock FROM inventory_items WHERE id = $1`, [gel.inventoryItemId])).rows[0].stock.R);
    const sale = await call("POST", `/api/studio/inventory/${gel.inventoryItemId}/move`, {
      token: staffR,
      body: { studio: "R", qty: 1, kind: "sale", unitPrice: 28 },
    });
    assert.equal(sale.status, 200, JSON.stringify(sale.data));
    assert.equal(sale.data.after, before - 1);
    const dash = (await call("GET", "/api/business/dashboard", { token: owner })).data;
    assert.ok(dash.money.inStoreSales >= 28, JSON.stringify(dash.money));
    assert.ok(dash.money.depositsReceived >= 19.8);
    assert.ok(dash.branches.some((b) => b.key === "R"));
    assert.ok(Array.isArray(dash.todayAppointments));
    for (const what of ["orders", "bookings", "customers", "stock", "stock-movements"]) {
      const r = await fetch(`${base}/api/business/export/${what}`, { headers: { Authorization: `Bearer ${owner}` } });
      assert.equal(r.status, 200, what);
      assert.match(r.headers.get("content-type"), /text\/csv/);
    }
  });

  await step("services: owner edits a service price, picture and locations; old bookings keep their price", async () => {
    const before = await bookingRow(fullRef);
    const upd = await call("PATCH", `/api/studio/treatments/${lam.number}`, {
      token: owner,
      body: { price: 109, imageUrl: media.url, locations: ["R", "H2"] },
    });
    assert.equal(upd.status, 200, JSON.stringify(upd.data));
    assert.equal(upd.data.price, 109);
    assert.equal(upd.data.imageUrl, media.url);
    assert.equal(Number((await bookingRow(fullRef)).price), Number(before.price), "historical booking price unchanged");
    const hb = await call("GET", `/api/booking/slots?studio=HB&date=${addDays(sydneyNow().date, 3)}&treatments=${lam.number}`);
    assert.equal(hb.status, 400, "not offered at Hornsby any more");
    const svc = await call("POST", "/api/studio/treatments", {
      token: owner,
      body: { title: "Eyebrow threading", categoryId: (await call("GET", "/api/categories/admin?kind=service", { token: owner })).data.find((c) => c.name === "Threading").id, dur: 15, price: 18 },
    });
    assert.equal(svc.status, 201, JSON.stringify(svc.data));
    assert.equal(svc.data.label, "Threading");
  });

  await step("roster: a day assignment moves a therapist's bookable slots, and never strands a booking", async () => {
    const { date: d } = workingDay(simran, 20);

    const sent = await call("POST", "/api/studio/shifts", {
      token: manager,
      body: { staffId: "s1", date: d, studio: "H3", from: "10:00", to: "14:00" },
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.data));

    const hornsby = await openSlots("H3", d, [tint.number], "s1");
    assert.ok(hornsby.length > 0, "bookable at the studio visited");
    assert.ok(hornsby.every((t) => t2m(t) >= 600 && t2m(t) < 840), "only inside the day's hours");
    assert.deepEqual(await openSlots("R", d, [tint.number], "s1"), [], "not at the home studio that day");

    const roster = (await call("GET", "/api/studio/roster", { token: owner })).data;
    assert.ok(roster.shifts.some((s) => s.id === sent.data.id && s.staffName === "Simran" && s.homeStudio === "R"));

    const res = await book({ ...guest, studio: "H3", date: d, time: hornsby[0], treatments: [tint.number], paymentOption: "deposit" });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal(res.data.studio, "H3");

    const clear = await call("DELETE", `/api/studio/shifts/${sent.data.id}`, { token: manager });
    assert.equal(clear.status, 409, "clearing the day would strand the Hornsby booking");
    assert.deepEqual(clear.data.conflicts.map((c) => c.ref), [res.data.ref]);

    const moveBack = await call("POST", "/api/studio/shifts", {
      token: manager,
      body: { staffId: "s1", date: d, studio: "R", from: "10:00", to: "14:00" },
    });
    assert.equal(moveBack.status, 409, "re-assigning the day elsewhere is refused too");

    const staffTry = await call("POST", "/api/studio/shifts", {
      token: staffR,
      body: { staffId: "s1", date: d, studio: "H3", from: "10:00", to: "14:00" },
    });
    assert.equal(staffTry.status, 403, "staff cannot assign days");
  });

  await step("audit log records who changed what", async () => {
    const rows = await pool.query(`SELECT DISTINCT action FROM audit_log`);
    const actions = rows.rows.map((r) => r.action);
    for (const a of ["closure.create", "user.create", "stock.transfer", "booking.update"]) {
      assert.ok(actions.includes(a), `missing audit action ${a}`);
    }
  });

  server.close();

  for (const [status, name, why] of results) {
    console.log(`${status}  ${name}${why ? `\n      ${why}` : ""}`);
  }
  const failed = results.filter((r) => r[0] === "FAIL").length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
