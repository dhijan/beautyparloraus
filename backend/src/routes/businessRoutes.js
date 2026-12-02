const express = require("express");
const b = require("../controllers/businessController");
const adminAuth = require("../middleware/adminAuth");

const { requireRole } = adminAuth;
const router = express.Router();

router.use(adminAuth);

router.get("/dashboard", requireRole("owner", "manager", "staff"), b.getDashboard);

router.get("/locations", requireRole("owner", "manager"), b.listAdminLocations);
router.post("/locations", requireRole("owner"), b.createLocation);
router.patch("/locations/:key", requireRole("owner"), b.updateLocation);

router.get("/settings", requireRole("owner", "manager"), b.readBusinessSettings);
router.patch("/settings", requireRole("owner"), b.saveBusinessSettings);

router.get("/export/:what", requireRole("owner"), b.exportCsv);
router.get("/backup/database", requireRole("owner"), b.downloadDatabase);
router.get("/backup/media", requireRole("owner"), b.downloadMedia);

module.exports = router;
