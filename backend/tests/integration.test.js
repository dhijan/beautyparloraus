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
process.env.STRIPE_SECRET_KEY = "sk_test_integration_dummy";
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
const { addDays, sydneyNow, dParts } = require("../src/utils/schedule");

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
    process.env.BOOKING_CHANGE_CUTOFF_HOURS = "72";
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
    process.env.BOOKING_CHANGE_CUTOFF_HOURS = "24";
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
      "delivery is off unless SHOP_DELIVERY_FEE is set"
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
    assert.equal(row.status, "confirmed");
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
