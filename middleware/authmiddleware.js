const jwt = require("jsonwebtoken");
const User = require("../models/User");

const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    // التحقق من وجود التوكن وصيغته الصحيحة
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res
        .status(401)
        .json({ message: "Unauthorized: No token provided" });
    }

    const token = authHeader.split(" ")[1];

    // تحقق من صحة التوكن
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // التحقق من وجود المستخدم في قاعدة البيانات (في حالة تم حذف حسابه)
    const currentUser = await User.findById(decoded.id);
    if (!currentUser) {
      return res.status(401).json({ message: "User no longer exists" });
    }

    // حفظ المستخدم داخل req
    req.user = currentUser;

    next(); // السماح بالوصول
  } catch (error) {
    return res.status(401).json({
      message: "Token is invalid or expired",
      error: error.message,
    });
  }
};

module.exports = protect;
