// Brings any database (empty or in use) up to the current schema, then loads
// starter data into tables that are still empty.
//
// Runs automatically when the API starts (set AUTO_MIGRATE=false to opt out),
// and by hand with:
//
//   npm run db:setup      schema + migrations + starter data
//   npm run db:migrate    schema + migrations only
//   npm run db:status     list applied and pending migrations
//
// Order of work, all under one advisory lock so two API containers starting at
// once cannot race:
//
//   1. schema.sql         the original baseline. Idempotent and additive, so it
//                         is safe on a brand-new and on a years-old database.
//   2. legacy seed        starter rows (menu, roster, catalogue) into EMPTY
//                         tables only, in the original shape.
//   3. migrations/NNN_*   versioned upgrades, each applied exactly once inside
//                         its own transaction and recorded in
//                         schema_migrations. A fresh install therefore walks
//                         exactly the same upgrade path as an existing site.
//   4. content defaults   any website content section that does not exist yet.
//
// Nothing here drops tables or deletes business rows.

require("../config/env");

const fs = require("fs");
const path = require("path");
const pool = require("../config/db");
const { TREATMENTS, STAFF, INVENTORY } = require("./salon-data");
const { CONTENT_DEFAULTS } = require("./content-defaults");

const DB_DIR = __dirname;
const MIGRATIONS_DIR = path.join(DB_DIR, "migrations");
const LOCK_ID = 727274;

/** Reads a psql script and inlines its `\ir file.sql` includes. */
function loadSql(file, seen = new Set()) {
  const full = path.resolve(file);

  if (seen.has(full)) return "";
  seen.add(full);

  return fs
    .readFileSync(full, "utf8")
    .split(/\r?\n/)
    .map((line) => {
      const include = line.match(/^\s*\\ir\s+(\S+)\s*$/);
      return include
        ? loadSql(path.resolve(path.dirname(full), include[1]), seen)
        : line;
    })
    .join("\n");
}

async function isEmpty(client, table) {
  const result = await client.query(`SELECT EXISTS (SELECT 1 FROM ${table}) AS has`);
  return !result.rows[0].has;
}

async function seedSalon(client, log) {
  if (await isEmpty(client, "treatments")) {
    for (const t of TREATMENTS) {
      await client.query(
        `
        INSERT INTO treatments (number, label, title, dur, price, description)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (number) DO NOTHING
        `,
        [t.number, t.label, t.title, t.dur, t.price, t.description]
      );
    }
    log(`Seeded ${TREATMENTS.length} treatments.`);
  }

  // The roster and opening stock are starting points. Set SEED_SALON_DATA=false
  // to start a production database without them.
  if (process.env.SEED_SALON_DATA === "false") return;

  if (await isEmpty(client, "staff")) {
    for (const s of STAFF) {
      await client.query(
        `
        INSERT INTO staff (id, name, role, studio, cats, hours)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (id) DO NOTHING
        `,
        [s.id, s.name, s.role, s.studio, JSON.stringify(s.cats), JSON.stringify(s.hours)]
      );
    }
    log(`Seeded ${STAFF.length} therapists.`);
  }

  if (await isEmpty(client, "inventory_items")) {
    for (const i of INVENTORY) {
      await client.query(
        `
        INSERT INTO inventory_items (id, name, cat, sku, unit, cost, retail, par, supplier, stock)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (id) DO NOTHING
        `,
        [i.id, i.name, i.cat, i.sku, i.unit, i.cost, i.retail, i.par, i.supplier, JSON.stringify(i.stock)]
      );
    }
    log(`Seeded ${INVENTORY.length} stock items.`);
  }
}

/** Migration files in apply order: 001_name.sql or 001_name.js. */
function listMigrations() {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.(sql|js)$/.test(f))
    .sort()
    .map((file) => ({ id: file.replace(/\.(sql|js)$/, ""), file }));
}

async function ensureMigrationTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id VARCHAR(120) PRIMARY KEY,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

async function appliedMigrations(client) {
  const result = await client.query(`SELECT id FROM schema_migrations`);
  return new Set(result.rows.map((r) => r.id));
}

/** Applies each pending migration in its own transaction. */
async function runMigrations(client, log) {
  await ensureMigrationTable(client);
  const done = await appliedMigrations(client);
  const pending = listMigrations().filter((m) => !done.has(m.id));

  for (const migration of pending) {
    const full = path.join(MIGRATIONS_DIR, migration.file);
    await client.query("BEGIN");
    try {
      if (migration.file.endsWith(".sql")) {
        await client.query(fs.readFileSync(full, "utf8"));
      } else {
        // eslint-disable-next-line global-require
        const mod = require(full);
        await mod.up(client, { log });
      }
      await client.query(`INSERT INTO schema_migrations (id) VALUES ($1)`, [migration.id]);
      await client.query("COMMIT");
      log(`Applied migration ${migration.id}.`);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      error.message = `Migration ${migration.id} failed: ${error.message}`;
      throw error;
    }
  }

  return pending.length;
}

/** Adds any website content section that does not exist yet. Never overwrites. */
async function seedContent(client, log) {
  let added = 0;
  for (const [key, value] of Object.entries(CONTENT_DEFAULTS)) {
    const result = await client.query(
      `
      INSERT INTO site_content (key, draft, published, published_at, published_by, updated_by)
      VALUES ($1, $2, $2, NOW(), 'setup', 'setup')
      ON CONFLICT (key) DO NOTHING
      `,
      [key, JSON.stringify(value)]
    );
    added += result.rowCount;
  }
  if (added) log(`Added ${added} website content section(s).`);
}

/**
 * @param {{ seed?: boolean, log?: (msg: string) => void }} options
 */
async function migrate({ seed = true, log = console.log } = {}) {
  const client = await pool.connect();

  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);

    await client.query(loadSql(path.join(DB_DIR, "schema.sql")));

    if (seed) {
      await client.query(loadSql(path.join(DB_DIR, "seed.sql")));

      if (await isEmpty(client, "products")) {
        await client.query(loadSql(path.join(DB_DIR, "products.sql")));
        log("Seeded the product catalogue.");
      }

      await seedSalon(client, log);
    }

    const applied = await runMigrations(client, log);
    if (!applied) log("Database schema is up to date.");

    await seedContent(client, log);
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]).catch(() => {});
    client.release();
  }
}

async function status() {
  const client = await pool.connect();
  try {
    await ensureMigrationTable(client);
    const done = await appliedMigrations(client);
    for (const m of listMigrations()) {
      console.log(`${done.has(m.id) ? "applied" : "PENDING"}  ${m.id}`);
    }
  } finally {
    client.release();
  }
}

module.exports = { migrate, loadSql, listMigrations };

if (require.main === module) {
  const job = process.argv.includes("--status")
    ? status()
    : migrate({ seed: !process.argv.includes("--no-seed") });

  job
    .then(() => console.log("Done."))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
