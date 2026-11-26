// Brings any database (empty or in use) up to the current schema, then loads
// starter data into tables that are still empty.
//
// Runs automatically when the API starts (set AUTO_MIGRATE=false to opt out),
// and by hand with:
//
//   npm run db:setup
//
// Every SQL file it runs is idempotent and additive. It never drops tables or
// deletes rows, so it is safe against a production database. This replaces
// the Docker initdb mounts, which skipped salon.sql (schema.sql pulls it in
// with \ir, and that file was never mounted into the container) and only ever
// ran on a brand-new volume.

require("../config/env");

const fs = require("fs");
const path = require("path");
const pool = require("../config/db");
const { TREATMENTS, STAFF, INVENTORY } = require("./salon-data");

const DB_DIR = __dirname;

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
        [
          i.id,
          i.name,
          i.cat,
          i.sku,
          i.unit,
          i.cost,
          i.retail,
          i.par,
          i.supplier,
          JSON.stringify(i.stock),
        ]
      );
    }
    log(`Seeded ${INVENTORY.length} stock items.`);
  }
}

/**
 * @param {{ seed?: boolean, log?: (msg: string) => void }} options
 */
async function migrate({ seed = true, log = console.log } = {}) {
  const client = await pool.connect();

  try {
    // One migration at a time, even with several API containers starting.
    await client.query("SELECT pg_advisory_lock(727274)");

    await client.query(loadSql(path.join(DB_DIR, "schema.sql")));
    log("Database schema is up to date.");

    if (seed) {
      await client.query(loadSql(path.join(DB_DIR, "seed.sql")));

      if (await isEmpty(client, "products")) {
        await client.query(loadSql(path.join(DB_DIR, "products.sql")));
        log("Seeded the product catalogue.");
      }

      await seedSalon(client, log);
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(727274)").catch(() => {});
    client.release();
  }
}

module.exports = { migrate, loadSql };

if (require.main === module) {
  migrate({ seed: !process.argv.includes("--no-seed") })
    .then(() => console.log("Done."))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
