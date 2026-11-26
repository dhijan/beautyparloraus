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

// FRONTEND_URL takes a comma-separated list so the built app and a local Vite
// dev server can both talk to the same API without editing this file.
const allowedOrigins = (process.env.FRONTEND_URL || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    methods: ["GET", "POST", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json({ limit: "100kb" }));

app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.RATE_LIMIT_MAX || 600),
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

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

app.use("/api/admin", adminRoutes);
app.use("/api/booking", bookingRoutes);
app.use("/api/studio", studioRoutes);
app.use("/api/products", productRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/homepage", homepageRoutes);
app.use("/api/signups", signupRoutes);
app.use("/api", orderRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
