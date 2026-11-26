const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  getConfig,
  getSlots,
  createBooking,
  lookupBooking,
  getMoveSlots,
  moveBooking,
  cancelBooking,
  startDepositCheckout,
} = require("../controllers/bookingController");

const router = express.Router();

const limiter = (max, windowMinutes, error) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error },
  });

// Writing is far cheaper to abuse than reading: a script could otherwise hold
// every chair in the diary, or cancel other people's bookings.
const writeLimiter = limiter(12, 60, "Too many booking changes. Please call the studio.");

// The reference code is the guest's only credential, so looking codes up is
// throttled hard enough to make guessing them pointless.
const lookupLimiter = limiter(40, 15, "Too many lookups. Please wait a few minutes.");

router.get("/config", getConfig);
router.get("/slots", getSlots);
router.post("/", writeLimiter, createBooking);

router.get("/:ref", lookupLimiter, lookupBooking);
router.get("/:ref/slots", lookupLimiter, getMoveSlots);
router.post("/:ref/deposit", writeLimiter, startDepositCheckout);
router.patch("/:ref", writeLimiter, moveBooking);
router.delete("/:ref", writeLimiter, cancelBooking);

module.exports = router;
