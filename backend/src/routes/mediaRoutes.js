const express = require("express");
const rateLimit = require("express-rate-limit");
const m = require("../controllers/mediaController");
const adminAuth = require("../middleware/adminAuth");

// Pictures and videos are part of the website: owners manage them.
const owners = [adminAuth, adminAuth.requireRole("owner")];
const uploads = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many uploads. Please wait a few minutes." },
});

const router = express.Router();

router.get("/", ...owners, m.listMedia);
router.post("/", ...owners, uploads, m.receive("files", true), m.uploadMedia);
router.get("/:id", ...owners, m.getMediaUsage);
router.patch("/:id", ...owners, m.updateMedia);
router.post("/:id/replace", ...owners, uploads, m.receive("file", false), m.replaceMedia);
router.delete("/:id", ...owners, m.deleteMedia);

module.exports = router;
