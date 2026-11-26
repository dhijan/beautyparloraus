const { types, Pool } = require("pg");
const { BUSINESS_TZ } = require("./env");

// DATE columns come back as plain "yyyy-mm-dd" strings. Turning them into a JS
// Date at local midnight is what made dates drift by a day whenever the server
// and the database disagreed about the timezone.
types.setTypeParser(1082, (value) => value);

const pool = new Pool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || "beauty_parlour_db",
  user: process.env.DB_USER || "beauty_user",
  password: process.env.DB_PASSWORD || "beauty",
  max: Number(process.env.DB_POOL_MAX || 10),
  // CURRENT_DATE, NOW() and TIMESTAMP defaults follow the session timezone, so
  // run every session on Sydney time to match the application.
  options: `-c timezone=${BUSINESS_TZ}`,
});

pool.on("error", (error) => {
  // An idle client dropping its connection must not crash the server.
  console.error("PostgreSQL pool error:", error.message);
});

module.exports = pool;
