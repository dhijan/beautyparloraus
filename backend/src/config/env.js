// Loads environment variables once and pins the process to Sydney time.
//
// Every branch is in NSW, and appointments are stored as wall-clock DATE + TIME,
// so "today", "now" and "has this slot passed" must be answered in
// Australia/Sydney — including across daylight saving changes — no matter what
// timezone the server or container happens to run in (Docker defaults to UTC).
const path = require("path");

// The .env lives at the repo root, next to docker-compose.yml. A missing file
// is a no-op and real environment variables still win, so this is safe in Docker.
require("dotenv").config({
  path: path.resolve(__dirname, "..", "..", "..", ".env"),
  quiet: true,
});
require("dotenv").config({ quiet: true });

const BUSINESS_TZ = process.env.BUSINESS_TIMEZONE || "Australia/Sydney";

// Node re-reads TZ when it changes, so this applies to every Date created after.
process.env.TZ = BUSINESS_TZ;

const isProduction = process.env.NODE_ENV === "production";

module.exports = { BUSINESS_TZ, isProduction };
