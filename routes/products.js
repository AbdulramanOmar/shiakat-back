const express = require("express");
const router = express.Router();
const protect = require("../middleware/authmiddleware");
const admin = require("../middleware/adminMiddleware");
const uploadProductImages = require("../middleware/upload");

const {
  getProducts,
  getFilterOptions,
  getHomeSections,
  getProductById,
  addProduct,
  updateProduct,
  deleteProduct,
  addProductReview,
} = require("../controllers/productsController");

// Public routes
router.get("/", getProducts);
router.get("/filters", getFilterOptions);
router.get("/home-sections", getHomeSections);
router.get("/:id", getProductById);
router.post("/:id/reviews", protect, addProductReview);

// Admin routes
router.post("/", uploadProductImages, addProduct);
router.put("/:id", protect, admin, uploadProductImages, updateProduct);
router.delete("/:id", protect, admin, deleteProduct);

module.exports = router;
