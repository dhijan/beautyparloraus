// Upgrade test: an existing Brow Beauty Hub database, built by the ORIGINAL
// code (before this upgrade) and filled with representative business data, is
// migrated by the current code. Nothing may be lost or changed except where
// the upgrade deliberately maps old values to new ones.
//
// The starting database is tests/fixtures/legacy-v1.sql: a pg_dump of a
// database created by the previous release's migrate.js, plus orders in every
// old status, paid deposits, stock movements, accounts, notes and edits.
//
//   npm run test:upgrade        (uses the same disposable TEST_DB_* database)

const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

process.env.NODE_ENV = "test";
process.env.DB_HOST = process.env.TEST_DB_HOST || "127.0.0.1";
process.env.DB_PORT = process.env.TEST_DB_PORT || "55432";
process.env.DB_NAME = process.env.TEST_DB_NAME || "bbh_test";
process.env.DB_USER = process.env.TEST_DB_USER || "bbh";
process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD || "TestOnly-pg-9271";

if (!/test/i.test(process.env.DB_NAME)) {
  console.error("Refusing to run: TEST_DB_NAME must contain 'test'.");
  process.exit(1);
}

const pool = require("../src/config/db");
const { migrate } = require("../src/db/migrate");

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(["PASS", name]);
  } catch (error) {
    results.push(["FAIL", name, error.message]);
  }
}

async function loadFixture() {
  const sql = fs
    .readFileSync(path.join(__dirname, "fixtures", "legacy-v1.sql"), "utf8")
    .split(/\r?\n/)
    .filter((line) => !line.startsWith("\\")) // psql-only commands
    .join("\n");
  const client = await pool.connect();
  try {
    await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await client.query(sql);
  } finally {
    // pg_dump clears search_path for its session; never reuse this connection.
    client.release(true);
  }
}

const snapshot = async () =>
  (
    await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM products)::int AS products,
        (SELECT COUNT(*) FROM orders)::int AS orders,
        (SELECT COUNT(*) FROM order_items)::int AS order_items,
        (SELECT COUNT(*) FROM bookings)::int AS bookings,
        (SELECT COUNT(*) FROM booking_items)::int AS booking_items,
        (SELECT COUNT(*) FROM treatments)::int AS treatments,
        (SELECT COUNT(*) FROM staff)::int AS staff,
        (SELECT COUNT(*) FROM inventory_items)::int AS inventory_items,
        (SELECT COUNT(*) FROM stock_moves)::int AS stock_moves,
        (SELECT COUNT(*) FROM client_reviews)::int AS reviews,
        (SELECT COUNT(*) FROM client_notes)::int AS notes,
        (SELECT COUNT(*) FROM blocks)::int AS blocks,
        (SELECT COUNT(*) FROM admin_users)::int AS admin_users,
        (SELECT COUNT(*) FROM audit_log)::int AS audit_log,
        (SELECT COUNT(*) FROM discount_codes)::int AS discount_codes,
        (SELECT COALESCE(SUM(total), 0)::text FROM orders) AS order_totals,
        (SELECT COALESCE(SUM(price), 0)::text FROM bookings) AS booking_totals,
        (SELECT md5(string_agg(id::text || name || COALESCE(price::text, '-'), ',' ORDER BY id)) FROM products) AS product_hash,
        (SELECT md5(string_agg(number || title || price::text || dur::text, ',' ORDER BY number)) FROM treatments) AS menu_hash,
        (SELECT md5(string_agg(id || stock::text, ',' ORDER BY id)) FROM inventory_items) AS stock_hash,
        (SELECT md5(string_agg(review_text, ',' ORDER BY id)) FROM client_reviews) AS review_hash
    `)
  ).rows[0];

async function main() {
  let before;

  await step("the original database loads with its business data", async () => {
    await loadFixture();
    before = await snapshot();
    assert.ok(before.orders >= 5 && before.bookings >= 5, JSON.stringify(before));
    const tables = await pool.query(`SELECT to_regclass('public.locations') AS l, to_regclass('public.schema_migrations') AS m`);
    assert.equal(tables.rows[0].l, null, "fixture predates the upgrade");
    assert.equal(tables.rows[0].m, null);
  });

  await step("migrating keeps every row and every value", async () => {
    await migrate({ log: () => {} });
    const after = await snapshot();
    assert.deepEqual(after, before);
  });

  await step("running the upgrade again changes nothing", async () => {
    await migrate({ log: () => {} });
    assert.deepEqual(await snapshot(), before);
    const applied = await pool.query(`SELECT COUNT(*)::int AS n FROM schema_migrations`);
    const files = fs.readdirSync(path.join(__dirname, "..", "src", "db", "migrations")).filter((f) => /^\d{3}_/.test(f));
    assert.equal(applied.rows[0].n, files.length);
  });

  await step("old order statuses map to the new status list", async () => {
    const rows = await pool.query(`SELECT order_number, status, shipping_method, fulfil_studio FROM orders ORDER BY order_number`);
    const by = Object.fromEntries(rows.rows.map((r) => [r.order_number, r]));
    assert.equal(by["BBH-SLEGACY01"].status, "payment_received", "confirmed -> payment_received");
    assert.equal(by["BBH-SLEGACY02"].status, "ready_for_pickup", "ready -> ready_for_pickup");
    assert.equal(by["BBH-SLEGACY03"].status, "delivered", "completed delivery -> delivered");
    assert.equal(by["BBH-SLEGACY04"].status, "collected", "completed pick-up -> collected");
    assert.equal(by["BBH-SLEGACY05"].status, "expired", "unchanged");
    assert.equal(by["BBH-SLEGACY01"].shipping_method, "standard");
    assert.equal(by["BBH-SLEGACY02"].fulfil_studio, "R");
  });

  await step("paid deposits carry over as deposit payments", async () => {
    const b = (await pool.query(`SELECT * FROM bookings WHERE ref = 'BBH-LEGA0001'`)).rows[0];
    assert.equal(b.payment_status, "deposit_paid");
    assert.equal(Number(b.amount_paid), 20);
    assert.equal(b.payment_option, "deposit");
    const unpaid = (await pool.query(`SELECT payment_status, payment_option FROM bookings WHERE ref = 'BBH-LEGA0002'`)).rows[0];
    assert.deepEqual(unpaid, { payment_status: "unpaid", payment_option: "in_store" });
    const old = (await pool.query(`SELECT status FROM bookings WHERE ref = 'BBH-OLD05'`)).rows[0];
    assert.equal(old.status, "completed", "5-character legacy references survive");
  });

  await step("locations, categories and staff qualifications are created from existing data", async () => {
    const locs = await pool.query(`SELECT key FROM locations ORDER BY display_order`);
    assert.deepEqual(locs.rows.map((r) => r.key), ["R", "H2", "H3", "HB"], "existing location ids are preserved");
    const noCat = await pool.query(`SELECT COUNT(*)::int AS n FROM products WHERE category_id IS NULL`);
    assert.equal(noCat.rows[0].n, 0);
    const noSvc = await pool.query(`SELECT COUNT(*)::int AS n FROM treatments WHERE category_id IS NULL`);
    assert.equal(noSvc.rows[0].n, 0);
    const staff = await pool.query(`SELECT id, cats, category_ids FROM staff`);
    for (const s of staff.rows) {
      assert.equal(s.category_ids.length, s.cats.length, `${s.id} keeps every qualification`);
    }
    const repriced = (await pool.query(`SELECT price, inventory_item_id FROM products WHERE id = 5`)).rows[0];
    assert.deepEqual({ price: Number(repriced.price), item: repriced.inventory_item_id }, { price: 61.5, item: "i1" });
    const edited = (await pool.query(`SELECT price FROM treatments WHERE number = '03'`)).rows[0];
    assert.equal(Number(edited.price), 105, "owner's menu price edits are kept");
    const stat = (await pool.query(`SELECT stat_value FROM homepage_stats WHERE display_order = 1`)).rows[0];
    assert.equal(stat.stat_value, "6000");
  });

  await step("the double-booking guarantee now also covers payment holds", async () => {
    const def = await pool.query(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'bookings_no_overlap'`
    );
    assert.match(def.rows[0].def, /awaiting_payment/);
  });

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
