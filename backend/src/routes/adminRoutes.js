const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  loginAdmin,
  getAdminProfile,
  changeOwnPassword,
  forgotPassword,
  resetPassword,
  listUsers,
  createUser,
  updateUser,
  getSecurityStatus,
} = require("../controllers/adminController");
const adminAuth = require("../middleware/adminAuth");
const { requireRole } = adminAuth;

const router = express.Router();

const limiter = (max, minutes, error, extra = {}) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error },
    ...extra,
  });

// Slows password guessing: ten failed attempts per address per 15 minutes.
// Each account is also locked after repeated failures (adminController).
const loginLimiter = limiter(10, 15, "Too many sign-in attempts. Please wait 15 minutes and try again.", {
  skipSuccessfulRequests: true,
});
const resetLimiter = limiter(5, 60, "Too many password reset requests. Please try again in an hour.");

router.post("/login", loginLimiter, loginAdmin);
router.post("/forgot-password", resetLimiter, forgotPassword);
router.post("/reset-password", resetLimiter, resetPassword);

router.get("/me", adminAuth, getAdminProfile);
router.post("/password", adminAuth, loginLimiter, changeOwnPassword);

// User Management: owners only.
router.get("/users", adminAuth, requireRole("owner"), listUsers);
router.post("/users", adminAuth, requireRole("owner"), createUser);
router.patch("/users/:id", adminAuth, requireRole("owner"), updateUser);
router.get("/security", adminAuth, requireRole("owner"), getSecurityStatus);

module.exports = router;
