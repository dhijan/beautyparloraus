const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  getCheckoutConfig,
  postQuote,
  createCheckout,
  cancelCheckout,
  getCheckoutStatus,
  getInvoice,
  getAdminOrders,
  updateOrderStatus,
  refundOrder,
  notifyOrderStatus,
  updateOrderNotes,
  restockOrder,
} = require("../controllers/orderController");
const {
  readSettings,
  saveSettings,
  listDiscounts,
  createDiscount,
  setDiscountActive,
  listStockItems,
} = require("../controllers/shopAdminController");
const adminAuth = require("../middleware/adminAuth");
const { requireRole } = adminAuth;

const router = express.Router();

const limiter = (max, minutes, error) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error },
  });

const checkoutLimiter = limiter(20, 15, "Too many checkout attempts. Please wait a few minutes.");
// Quotes run as the cart changes and also check discount codes, so they are
// generous for shoppers but stop anyone guessing codes by brute force.
const quoteLimiter = limiter(120, 15, "Too many cart updates. Please wait a few minutes.");

// Public store checkout. Prices always come from the database.
router.get("/checkout/config", getCheckoutConfig);
router.post("/checkout/quote", quoteLimiter, postQuote);
router.post("/checkout", checkoutLimiter, createCheckout);
router.post("/checkout/cancel", checkoutLimiter, cancelCheckout);
router.get("/checkout/session/:sessionId", getCheckoutStatus);
router.get("/orders/:orderNumber/invoice", getInvoice);

const shopManagers = [adminAuth, requireRole("owner", "manager")];
const owners = [adminAuth, requireRole("owner")];

router.get("/orders/admin", ...shopManagers, getAdminOrders);
router.patch("/orders/admin/:id/status", ...shopManagers, updateOrderStatus);
router.post("/orders/admin/:id/notify", ...shopManagers, notifyOrderStatus);
router.patch("/orders/admin/:id/notes", ...shopManagers, updateOrderNotes);
router.post("/orders/admin/:id/restock", ...shopManagers, restockOrder);
router.post("/orders/admin/:id/refund", ...owners, refundOrder);

router.get("/shop/admin/settings", ...owners, readSettings);
router.patch("/shop/admin/settings", ...owners, saveSettings);
router.get("/shop/admin/discounts", ...owners, listDiscounts);
router.post("/shop/admin/discounts", ...owners, createDiscount);
router.patch("/shop/admin/discounts/:id", ...owners, setDiscountActive);
router.get("/shop/admin/stock-items", ...owners, listStockItems);

module.exports = router;
