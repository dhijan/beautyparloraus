// Startup checks for configuration that is unsafe to run with. In production a
// problem stops the server; in development it is printed as a warning.

const WEAK_PASSWORDS = new Set([
  "admin",
  "admin123",
  "password",
  "password123",
  "beauty",
  "change_this_database_password",
]);

const looksDefault = (value) =>
  !value || /change_this|changeme|example|placeholder/i.test(String(value));

function checkConfig({ isProduction }) {
  const problems = [];
  const warnings = [];

  const jwtSecret = process.env.ADMIN_JWT_SECRET || "";
  if (!jwtSecret) {
    problems.push("ADMIN_JWT_SECRET is not set. Console sign-in will not work.");
  } else if (looksDefault(jwtSecret) || jwtSecret.length < 32) {
    problems.push("ADMIN_JWT_SECRET must be a random value of at least 32 characters.");
  }

  const envPassword = process.env.ADMIN_PASSWORD || "";
  if (envPassword) {
    if (
      WEAK_PASSWORDS.has(envPassword.toLowerCase()) ||
      looksDefault(envPassword) ||
      envPassword.length < 12
    ) {
      problems.push(
        "ADMIN_PASSWORD is a default or weak password. Use 12+ characters, or leave it empty to turn off the .env sign-in once named accounts exist."
      );
    }
  }

  const dbPassword = process.env.DB_PASSWORD || "";
  if (WEAK_PASSWORDS.has(dbPassword.toLowerCase()) || looksDefault(dbPassword)) {
    problems.push("DB_PASSWORD is a default value.");
  }

  if (process.env.ALLOW_LEGACY_ADMIN_KEY === "true") {
    warnings.push("ALLOW_LEGACY_ADMIN_KEY is on. The shared admin key is ignored in production.");
  }

  const stripeKey = process.env.STRIPE_SECRET_KEY || "";
  if (/^(sk|rk)_live_/.test(stripeKey) && !isProduction) {
    problems.push(
      "A LIVE Stripe key is configured outside production. Use a test key (sk_test_...) for development."
    );
  }
  if (isProduction && stripeKey && !process.env.STRIPE_WEBHOOK_SECRET) {
    problems.push("STRIPE_WEBHOOK_SECRET is required when Stripe is enabled.");
  }

  const { storageConfigProblem } = require("../services/mediaStorage");
  const storageProblem = storageConfigProblem();
  if (storageProblem) problems.push(storageProblem);

  if (isProduction && process.env.EMAIL_ENABLED !== "true") {
    warnings.push("EMAIL_ENABLED is not true: customers will not receive booking or order emails.");
  }

  const origins = process.env.FRONTEND_URL || "";
  if (isProduction && /localhost|127\.0\.0\.1/.test(origins)) {
    warnings.push("FRONTEND_URL still points at localhost.");
  }

  warnings.forEach((w) => console.warn(`[config] ${w}`));

  if (problems.length === 0) return true;

  problems.forEach((p) => console.error(`[config] ${p}`));

  if (isProduction) {
    console.error("[config] Refusing to start in production with unsafe settings.");
    return false;
  }

  console.warn("[config] Continuing because NODE_ENV is not production.");
  return true;
}

module.exports = { checkConfig };
