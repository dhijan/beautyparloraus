const express = require("express");
const c = require("../controllers/contentController");
const adminAuth = require("../middleware/adminAuth");

const owners = [adminAuth, adminAuth.requireRole("owner")];
const router = express.Router();

// Public: what visitors see.
router.get("/", c.getPublishedContent);
// Signed-in owners and managers: the site with unpublished drafts, for Preview.
router.get("/preview", adminAuth, adminAuth.requireRole("owner", "manager"), c.getPreviewContent);

router.get("/admin", ...owners, c.listSections);
router.get("/admin/:key", ...owners, c.getSection);
router.put("/admin/:key", ...owners, c.saveDraft);
router.post("/admin/:key/publish", ...owners, c.publishSection);
router.post("/admin/:key/discard", ...owners, c.discardDraft);
router.get("/admin/:key/versions", ...owners, c.listVersions);
router.post("/admin/:key/restore/:versionId", ...owners, c.restoreVersion);

module.exports = router;
