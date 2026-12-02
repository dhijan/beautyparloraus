// Must load first: it reads .env and pins the process to Sydney time.
require("./config/env");

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

const productRoutes = require("./routes/productRoutes");
const orderRoutes = require("./routes/orderRoutes");
const reviewRoutes = require("./routes/reviewRoutes");
const { notFound, errorHandler } = require("./middleware/errorMiddleware");
const adminRoutes = require("./routes/adminRoutes");
const homepageRoutes = require("./routes/homepageRoutes");
const bookingRoutes = require("./routes/bookingRoutes");
const studioRoutes = require("./routes/studioRoutes");
const signupRoutes = require("./routes/signupRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const mediaRoutes = require("./routes/mediaRoutes");
const contentRoutes = require("./routes/contentRoutes");
const businessRoutes = require("./routes/businessRoutes");
const mediaStorage = require("./services/mediaStorage");
const pool = require("./config/db");

const { stripeWebhook } = require("./controllers/orderController");

const app = express();

// One proxy hop (Nginx in Docker) so rate limits key on the real client IP.
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS || 1));
app.disable("x-powered-by");

app.use(helmet());

// Before express.json() and the rate limiter on purpose: Stripe signs the raw
// request bytes, and its delivery retries must not be throttled.
app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  stripeWebhook
);

// Uploaded pictures and videos (local storage). File names are random and
// never reused, so browsers may cache them for a year. nosniff stops a file
// ever being treated as anything but its stored type.
app.use(
  "/media",
  helmet.crossOriginResourcePolicy({ policy: "cross-origin" }),
  express.static(mediaStorage.MEDIA_DIR, {
    index: false,
    dotfiles: "deny",
    fallthrough: false,
    immutable: true,
    maxAge: "365d",
    setHeaders: (res) => {
      res.set("X-Content-Type-Options", "nosniff");
      // No scripts can ever run from an uploaded file; the browser's own
      // picture and video viewer may still style itself.
      res.set("Content-Security-Policy", "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
    },
  })
);

// FRONTEND_URL takes a comma-separated list so the built app and a local Vite
// dev server can both talk to the same API without editing this file.
const allowedOrigins = (process.env.FRONTEND_URL || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// Website content sections can be a few hundred kilobytes of text.
app.use(express.json({ limit: "1mb" }));

app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.RATE_LIMIT_MAX || 900),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: "Too many requests. Please try again later.",
    },
  })
);

app.get("/", (req, res) => {
  res.json({
    message: "Brow Beauty Hub API is running",
  });
});

// Used by Docker and uptime monitors: the database answers and uploads can be
// saved.
app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    await mediaStorage.checkWritable();
    res.json({ ok: true });
  } catch (error) {
    res.status(503).json({ ok: false, error: "Not ready" });
  }
});

app.use("/api/admin", adminRoutes);
app.use("/api/booking", bookingRoutes);
app.use("/api/studio", studioRoutes);
app.use("/api/products", productRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/media", mediaRoutes);
app.use("/api/content", contentRoutes);
app.use("/api/business", businessRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/homepage", homepageRoutes);
app.use("/api/signups", signupRoutes);
app.use("/api", orderRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
