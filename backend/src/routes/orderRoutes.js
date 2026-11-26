const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  getCheckoutConfig,
  createCheckout,
  getCheckoutStatus,
  getAdminOrders,
  updateOrderStatus,
  notifyOrderStatus,
} = require("../controllers/orderController");
const adminAuth = require("../middleware/adminAuth");
const { requireRole } = adminAuth;

const router = express.Router();

const checkoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many checkout attempts. Please wait a few minutes." },
});

// Public cart checkout. The old POST /api/order, which stored whatever
// prices and totals the browser sent, has been removed.
router.get("/checkout/config", getCheckoutConfig);
router.post("/checkout", checkoutLimiter, createCheckout);
router.get("/checkout/session/:sessionId", getCheckoutStatus);

const shopManagers = [adminAuth, requireRole("owner", "manager")];

router.get("/orders/admin", ...shopManagers, getAdminOrders);
router.patch("/orders/admin/:id/status", ...shopManagers, updateOrderStatus);
router.post("/orders/admin/:id/notify", ...shopManagers, notifyOrderStatus);

module.exports = router;
