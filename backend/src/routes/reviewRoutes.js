const express = require("express");

const {
  getReviews,
  getFeaturedReviews,
  getAdminReviews,
  createReview,
  updateReview,
  deleteReview,
} = require("../controllers/reviewController");

const adminAuth = require("../middleware/adminAuth");

// Website content is company-wide: owners only.
const owners = [adminAuth, adminAuth.requireRole("owner")];

const router = express.Router();

router.get("/admin/all", ...owners, getAdminReviews);
router.post("/admin", ...owners, createReview);
router.patch("/admin/:id", ...owners, updateReview);
router.delete("/admin/:id", ...owners, deleteReview);

router.get("/featured", getFeaturedReviews);
router.get("/", getReviews);

module.exports = router;