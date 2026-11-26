const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  loginAdmin,
  getAdminProfile,
  listUsers,
  createUser,
  updateUser,
} = require("../controllers/adminController");
const adminAuth = require("../middleware/adminAuth");
const { requireRole } = adminAuth;

const router = express.Router();

// Slows password guessing: ten failed attempts per address per 15 minutes.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Please wait 15 minutes and try again." },
});

router.post("/login", loginLimiter, loginAdmin);

router.get("/me", adminAuth, getAdminProfile);

// Staff accounts: owners only.
router.get("/users", adminAuth, requireRole("owner"), listUsers);
router.post("/users", adminAuth, requireRole("owner"), createUser);
router.patch("/users/:id", adminAuth, requireRole("owner"), updateUser);

module.exports = router;
