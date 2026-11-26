const express = require("express");
const rateLimit = require("express-rate-limit");
const pool = require("../config/db");
const adminAuth = require("../middleware/adminAuth");

const router = express.Router();

const limiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sign-ups from this connection. Please try later." },
});

// Public: stores the name and email from the discount popup. A repeat email
// is accepted silently, so the form never reveals who is already signed up.
router.post("/", limiter, async (req, res, next) => {
  try {
    const firstName = String(req.body?.firstName || "").trim().slice(0, 80);
    const email = String(req.body?.email || "").trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) {
      return res.status(400).json({ error: "Enter a valid email address" });
    }

    await pool.query(
      `INSERT INTO newsletter_signups (first_name, email) VALUES ($1, $2)
       ON CONFLICT (email) DO NOTHING`,
      [firstName, email]
    );

    res.status(201).json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// Owners: the list to send discount codes to.
router.get("/", adminAuth, adminAuth.requireRole("owner"), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT first_name, email, created_at FROM newsletter_signups ORDER BY created_at DESC LIMIT 2000`
    );
    res.json(
      result.rows.map((r) => ({ firstName: r.first_name, email: r.email, createdAt: r.created_at }))
    );
  } catch (error) {
    next(error);
  }
});

module.exports = router;
