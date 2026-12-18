const express = require("express");
const router = express.Router();
const {
  createCheckoutSession,
  verifyPayment,
  getPaymentStatus,
  getAllPayments,
} = require("../controllers/paymentController");
const protect = require("../middleware/authmiddleware");
const isAdmin = require("../middleware/adminMiddleware");

// Create Stripe Checkout Session (protected)
router.post("/create-checkout-session", protect, createCheckoutSession);

// Verify payment after Stripe redirect (protected)
router.post("/verify", protect, verifyPayment);

// Get payment status for an order (protected)
router.get("/status/:orderId", protect, getPaymentStatus);

// Get all payments - Admin (protected + admin)
router.get("/", protect, isAdmin, getAllPayments);

module.exports = router;
