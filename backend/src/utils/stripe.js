// One Stripe client for the whole API, or null when payments are off.
//
// Outside production only test keys are accepted, so a development or staging
// machine can never take a real payment by accident.

const { isProduction } = require("../config/env");

let client;

function getStripe() {
  if (client !== undefined) return client;

  const key = process.env.STRIPE_SECRET_KEY || "";

  if (!key) {
    client = null;
  } else if (!isProduction && !/^(sk|rk)_test_/.test(key)) {
    console.error("[stripe] Ignoring a non-test Stripe key outside production.");
    client = null;
  } else if (!isProduction && process.env.STRIPE_MOCK_URL) {
    // Automated tests only: Stripe's official mock server (stripe/stripe-mock),
    // which validates every request against Stripe's API definition.
    const mock = new URL(process.env.STRIPE_MOCK_URL);
    client = require("stripe")(key, {
      host: mock.hostname,
      port: Number(mock.port),
      protocol: mock.protocol.replace(":", ""),
    });
  } else {
    client = require("stripe")(key);
  }

  return client;
}

const stripeEnabled = () => Boolean(getStripe());

/** Dollars to cents without floating-point drift ($12.10 -> 1210). */
const toCents = (amount) => Math.round(Number(amount) * 100);

/** Where Stripe sends the customer back to: the first FRONTEND_URL. */
const siteUrl = () =>
  (process.env.PUBLIC_SITE_URL || process.env.FRONTEND_URL || "http://localhost:5173")
    .split(",")[0]
    .trim()
    .replace(/\/$/, "");

module.exports = { getStripe, stripeEnabled, toCents, siteUrl };
