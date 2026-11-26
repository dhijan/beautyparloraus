const { isProduction } = require("./config/env");
const { checkConfig } = require("./config/configCheck");
const app = require("./app");
const pool = require("./config/db");
const { migrate } = require("./db/migrate");

const PORT = process.env.PORT || 5000;

async function startServer() {
  if (!checkConfig({ isProduction })) {
    process.exit(1);
  }

  try {
    await pool.query("SELECT NOW()");
    console.log("PostgreSQL connected successfully");
  } catch (error) {
    console.error("Could not connect to PostgreSQL");
    console.error(error.message);
    process.exit(1);
  }

  // Schema changes are additive and idempotent (see db/migrate.js), so a fresh
  // database is built and an existing one is brought up to date on every start.
  if (process.env.AUTO_MIGRATE !== "false") {
    try {
      await migrate({ seed: process.env.AUTO_SEED !== "false" });
    } catch (error) {
      console.error("Database migration failed:", error.message);
      process.exit(1);
    }
  }

  const server = app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT} (timezone ${process.env.TZ})`);
  });

  const shutdown = () => {
    server.close(() => pool.end().finally(() => process.exit(0)));
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

startServer();
