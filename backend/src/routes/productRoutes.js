const express = require("express");
const {
  getProducts,
  getProductById,
  getAdminProducts,
  createProduct,
  updateProduct,
  setArchived,
  deleteProduct,
  setProductStock,
  exportProducts,
} = require("../controllers/productController");
const adminAuth = require("../middleware/adminAuth");
const { requireRole } = adminAuth;

// The catalogue and its prices are company-wide: owners only.
const owners = [adminAuth, requireRole("owner")];
const managers = [adminAuth, requireRole("owner", "manager")];

const router = express.Router();

router.get("/", getProducts);
router.get("/admin/all", ...owners, getAdminProducts);
router.get("/admin/export.csv", ...managers, exportProducts);
router.get("/:id", getProductById);

router.post("/admin", ...owners, createProduct);
router.patch("/admin/:id", ...owners, updateProduct);
router.post("/admin/:id/archive", ...owners, setArchived);
router.post("/admin/:id/stock", ...owners, setProductStock);
router.delete("/admin/:id", ...owners, deleteProduct);

module.exports = router;
