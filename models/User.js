const mongoose = require("mongoose");

const UserSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: false },
  role: { type: String, enum: ['user', 'admin', 'staff'], default: 'user' }
}, { timestamps: true });


const UserModule = mongoose.model("User" , UserSchema)
module.exports = UserModule