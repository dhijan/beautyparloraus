const express = require("express");
const {
  getProducts,
  getProductById,
  getAdminProducts,
  createProduct,
  updateProduct,
  deleteProduct,
} = require("../controllers/productController");
const adminAuth = require("../middleware/adminAuth");
const { requireRole } = adminAuth;

// The catalogue and its prices are company-wide: owners only.
const owners = [adminAuth, requireRole("owner")];

const router = express.Router();

router.get("/", getProducts);
router.get("/admin/all", ...owners, getAdminProducts);
router.get("/:id", getProductById);

router.post("/admin", ...owners, createProduct);
router.patch("/admin/:id", ...owners, updateProduct);
router.delete("/admin/:id", ...owners, deleteProduct);

module.exports = router;