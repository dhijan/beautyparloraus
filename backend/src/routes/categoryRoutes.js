const express = require("express");
const c = require("../controllers/categoryController");
const adminAuth = require("../middleware/adminAuth");

const owners = [adminAuth, adminAuth.requireRole("owner")];
const router = express.Router();

router.get("/", c.listCategories);
router.get("/admin", adminAuth, adminAuth.requireRole("owner", "manager"), c.listAdminCategories);
router.post("/admin", ...owners, c.createCategory);
router.post("/admin/reorder", ...owners, c.reorderCategories);
router.patch("/admin/:id", ...owners, c.updateCategory);
router.post("/admin/:id/archive", ...owners, c.archiveCategory);
router.post("/admin/:id/move", ...owners, c.moveItems);
router.delete("/admin/:id", ...owners, c.deleteCategory);

module.exports = router;
