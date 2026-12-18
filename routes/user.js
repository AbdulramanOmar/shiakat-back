const express = require("express");
const router = express.Router();

const {
  getUsers,
  getUserDetails,
  addStaff,
  deleteUser,
  getProfile
} = require("../controllers/userController");

const protect = require("../middleware/authmiddleware");
const admin = require("../middleware/adminMiddleware");

// User profile route (any authenticated user)
router.get("/profile", protect, getProfile);

// Admin staff & users management routes
router.get("/", protect, admin, getUsers);
router.get("/:id/details", protect, admin, getUserDetails);
router.post("/staff", protect, admin, addStaff);
router.delete("/:id", protect, admin, deleteUser);

module.exports = router;
