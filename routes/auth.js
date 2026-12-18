const express = require("express");
const router = express.Router();

const {
  registerUser,
  loginUser,
  loginWithGoogle,
} = require("../controllers/authController");

// Routes for user authentication
router.post("/register", registerUser);         // Register a new user
router.post("/login", loginUser);               // Login with email & password
router.post("/google", loginWithGoogle);        // Login with Google

module.exports = router;    