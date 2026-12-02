// Fast checks that need no database or network.
//   npm test

const assert = require("node:assert/strict");

process.env.ADMIN_JWT_SECRET = "unit-test-secret-unit-test-secret-1234";

const schedule = require("../src/utils/schedule");
const { parseCart } = require("../src/controllers/orderController");
const { maskPhone, maskEmail } = require("../src/controllers/bookingController");
const { escapeHtml, orderReceivedTemplate } = require("../src/utils/emailTemplates");
const { hashPassword, verifyPassword, passwordProblem } = require("../src/utils/password");
const { toCents } = require("../src/utils/stripe");
const { parseTreatmentList, checkWhen } = require("../src/services/bookingService");
const { loadSql } = require("../src/db/migrate");
const path = require("path");

async function main() {
  /* Sydney time */
  assert.equal(process.env.TZ, "Australia/Sydney", "process must run on Sydney time");

  // 1:30am AEST on the morning daylight saving starts (4 Oct 2026).
  assert.deepEqual(schedule.sydneyNow(new Date("2026-10-03T15:30:00Z")), {
    date: "2026-10-04",
    minutes: 90,
  });
  // 10am AEDT is 23:00 UTC the day before, so it is zero minutes away.
  assert.equal(schedule.minutesUntil("2026-10-04", "10:00", new Date("2026-10-03T23:00:00Z")), 0);
  // ...and 10am AEST in winter is 00:00 UTC.
  assert.equal(schedule.minutesUntil("2026-07-01", "10:00", new Date("2026-07-01T00:00:00Z")), 0);

  assert.equal(schedule.isRealDate("2026-02-29"), false);
  assert.equal(schedule.isRealDate("2028-02-29"), true);
  assert.equal(schedule.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(schedule.normaliseTime("09:30:00"), "9:30");
  assert.equal(schedule.normaliseTime("25:00"), null);

  /* references */
  for (let i = 0; i < 200; i++) {
    const ref = schedule.makeRef();
    assert.match(ref, /^BBH-[A-HJ-NP-Z2-9]{8}$/);
    assert.ok(schedule.REF_RE.test(ref));
  }
  assert.ok(schedule.REF_RE.test("BBH-UWH99"), "legacy 5-character refs stay valid");
  assert.ok(!schedule.REF_RE.test("BBH-1; DROP"));

  /* booking input */
  assert.deepEqual(parseTreatmentList("01, 05,01"), ["01", "05"]);
  assert.deepEqual(parseTreatmentList(["03"]), ["03"]);
  assert.throws(() => checkWhen("2000-01-01", "10:00"), /already passed/);
  assert.throws(() => checkWhen("2099-01-01", "10:00"), /days ahead/);
  assert.throws(() => checkWhen("not-a-date", "10:00"), /valid date/);
  const tomorrow = schedule.addDays(schedule.sydneyNow().date, 1);
  assert.throws(() => checkWhen(tomorrow, "10:15"), /listed start times/);
  assert.deepEqual(checkWhen(tomorrow, "10:30"), { date: tomorrow, time: "10:30" });

  /* privacy */
  assert.equal(maskPhone("0412 345 678"), "•••• ••• 678");
  assert.equal(maskEmail("amelia@example.com"), "a•••@example.com");

  /* cart parsing never trusts client prices */
  assert.deepEqual(parseCart([{ id: 3, qty: 1, price: 0.01 }, { id: 3, qty: 2 }]), {
    lines: [{ id: 3, qty: 3 }],
  });
  assert.ok(parseCart([]).error);
  assert.ok(parseCart([{ id: 1, qty: 0 }]).error);
  assert.ok(parseCart([{ id: 1, qty: 11 }]).error);
  assert.ok(parseCart([{ id: "x", qty: 1 }]).error);
  assert.equal(toCents(12.1), 1210);
  assert.equal(toCents(19.99), 1999);

  /* email escaping */
  assert.equal(escapeHtml(`<img src=x onerror="alert(1)">`), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  const html = orderReceivedTemplate({
    orderNumber: "BBH-S1",
    customer: { firstName: "<script>x</script>" },
    items: [{ name: "<b>Gel</b>", qty: 1, price: 10 }],
    total: 10,
  }).html;
  assert.ok(!html.includes("<script>"), "customer name must be escaped");
  assert.ok(!html.includes("<b>Gel</b>"), "product name must be escaped");

  /* passwords */
  const hash = await hashPassword("Correct horse 42");
  assert.ok(await verifyPassword("Correct horse 42", hash));
  assert.ok(!(await verifyPassword("wrong password 42", hash)));
  assert.ok(!(await verifyPassword("anything", "plain-text")));
  assert.ok(passwordProblem("admin"));
  assert.equal(passwordProblem("salon-hub-2026"), null);

  /* migrations are non-destructive */
  const sql = loadSql(path.join(__dirname, "..", "src", "db", "schema.sql"));
  assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS bookings"), "salon.sql must be inlined");
  assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS admin_users"), "migrations.sql must be inlined");
  assert.ok(!/^\s*DROP\s+TABLE/im.test(sql), "schema must not drop tables");
  assert.ok(!/^\s*(DELETE|TRUNCATE)\b/im.test(sql), "schema must not delete rows");
  const products = loadSql(path.join(__dirname, "..", "src", "db", "products.sql"));
  assert.ok(!/^\s*(DELETE|TRUNCATE|ALTER SEQUENCE)\b/im.test(products), "product seed must be insert-only");

  // Every email renders, carries the reference, and escapes customer text.
  {
    const { bookingTemplate, SUBJECTS } = require("../src/utils/bookingEmails");
    const t = require("../src/utils/emailTemplates");
    const booking = {
      ref: "BBH-ABCD2345", studio: "R", date: "2026-12-10", time: "10:00", dur: 40, price: 99,
      amountPaid: 19.8, amountRefunded: 0, balanceDue: 79.2, status: "confirmed",
      name: "<script>alert(1)</script> Ann", email: "a@example.com",
      items: [{ title: "Brow <b>Lamination</b>", dur: 40, price: 99 }],
    };
    for (const kind of Object.keys(SUBJECTS)) {
      const email = bookingTemplate(kind, booking, { refundCents: 1980, forfeitedCents: 0 });
      assert.ok(email.subject.includes("BBH-ABCD2345"), kind);
      assert.ok(!email.html.includes("<script>alert"), `${kind} must escape the name`);
      assert.ok(email.html.includes("&lt;b&gt;Lamination"), `${kind} must escape treatment titles`);
    }
    assert.ok(bookingTemplate("deposit_paid", booking).html.includes("$79.20"), "balance shown");
    const order = {
      id: 1, orderNumber: "BBH-SORDER01", customer: { firstName: "<i>Sam</i>", email: "s@example.com" },
      items: [{ name: "Gel", qty: 2, price: 25 }], subtotal: 50, discountAmount: 0, deliveryFee: 9.95,
      total: 59.95, gstRegistered: false, fulfilment: "delivery", shippingMethod: "standard", shippingEta: "3–7 business days",
      deliveryAddress: { street: "1 King St", unit: "4", suburb: "Newtown", state: "NSW", postcode: "2042", country: "Australia", instructions: "" },
      status: "shipped", courier: "Australia Post", trackingNumber: "AP123", trackingUrl: "https://auspost.com.au/t/AP123",
      paymentStatus: "paid", amountRefunded: 0,
    };
    const received = t.orderReceivedTemplate(order, { settings: { businessName: "Brow Beauty Hub", abn: "" }, invoiceUrl: "https://x/inv" });
    assert.ok(received.subject.includes("BBH-SORDER01") && received.html.includes("4/1 King St"));
    assert.ok(!received.html.includes("<i>Sam</i>"), "order names escaped");
    const shipped = t.orderStatusTemplate(order);
    assert.ok(shipped.html.includes("AP123") && shipped.html.includes("Australia Post") && shipped.html.includes("Track your parcel"));
    assert.ok(t.orderRefundTemplate({ ...order, amountRefunded: 59.95, paymentStatus: "refunded" }).html.includes("$59.95"));
    assert.ok(t.passwordResetTemplate({ name: "Ann", link: "https://x/reset?token=abc", minutes: 60 }).html.includes("reset?token=abc"));
    console.log("email templates OK");
  }

  console.log("unit tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
