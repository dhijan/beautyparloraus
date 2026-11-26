const express = require("express");

const {
  getHomepageStats,
  getAdminHomepageStats,
  createHomepageStat,
  updateHomepageStat,
  deleteHomepageStat,
} = require("../controllers/homepageController");

const adminAuth = require("../middleware/adminAuth");

// Website content is company-wide: owners only.
const owners = [adminAuth, adminAuth.requireRole("owner")];

const router = express.Router();

router.get("/stats/admin/all", ...owners, getAdminHomepageStats);
router.post("/stats/admin", ...owners, createHomepageStat);
router.patch("/stats/admin/:id", ...owners, updateHomepageStat);
router.delete("/stats/admin/:id", ...owners, deleteHomepageStat);

router.get("/stats", getHomepageStats);

module.exports = router;