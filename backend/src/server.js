const { isProduction } = require("./config/env");
const { checkConfig } = require("./config/configCheck");
const app = require("./app");
const pool = require("./config/db");
const { migrate } = require("./db/migrate");
const { loadLocations } = require("./services/locationService");
const { loadBusinessSettings } = require("./services/settingsService");
const { startJobs, stopJobs } = require("./services/jobs");

const PORT = process.env.PORT || 5000;

async function connectWithRetry(attempts = 20) {
  for (let i = 1; i <= attempts; i++) {
    try {
      await pool.query("SELECT NOW()");
      return;
    } catch (error) {
      if (i === attempts) throw error;
      console.log(`Waiting for PostgreSQL (${i}/${attempts})...`);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

async function startServer() {
  if (!checkConfig({ isProduction })) {
    process.exit(1);
  }

  try {
    await connectWithRetry();
    console.log("PostgreSQL connected successfully");
  } catch (error) {
    console.error("Could not connect to PostgreSQL");
    console.error(error.message);
    process.exit(1);
  }

  // Versioned migrations run once each; the baseline schema is additive and
  // idempotent (see db/migrate.js). Existing data is never dropped.
  if (process.env.AUTO_MIGRATE !== "false") {
    try {
      await migrate({ seed: process.env.AUTO_SEED !== "false" });
    } catch (error) {
      console.error("Database migration failed:", error.message);
      process.exit(1);
    }
  }

  await loadLocations();
  await loadBusinessSettings();

  const server = app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT} (timezone ${process.env.TZ})`);
  });

  if (process.env.DISABLE_JOBS !== "true") startJobs();

  const shutdown = () => {
    stopJobs();
    server.close(() => pool.end().finally(() => process.exit(0)));
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

startServer();
