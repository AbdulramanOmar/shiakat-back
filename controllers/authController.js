const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { OAuth2Client } = require('google-auth-library');
const jwt = require('jsonwebtoken');

const GOOGLE_CLIENT_ID =
  process.env.GOOGLE_CLIENT_ID ||
  "212652291373-fgi34ih1j55a1kt71p96c4ljv2rtafk9.apps.googleusercontent.com";

const client = new OAuth2Client(GOOGLE_CLIENT_ID);

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const findUserByEmail = (email) => {
  const normalized = email.trim();
  return User.findOne({
    email: { $regex: new RegExp(`^${escapeRegex(normalized)}$`, "i") },
  });
};

const buildAuthResponse = (user, message) => {
  const role = user.role || "user";
  const token = jwt.sign(
    { id: user._id, email: user.email, name: user.name, role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );

  return {
    message,
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role,
    },
    token,
  };
};

const registerUser = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    // تحقق من الحقول المطلوبة
    if (!name || !email || !password) {
      return res.status(400).json({ message: "جميع الحقول مطلوبة" });
    }

    const trimmedEmail = email.trim().toLowerCase();

    // التأكد من أن الإيميل غير مستخدم
    const existingUser = await findUserByEmail(trimmedEmail);
    if (existingUser) {
      return res.status(409).json({ message: "البريد الإلكتروني مسجل مسبقاً" });
    }

    // تشفير كلمة المرور
    const hashedPassword = await bcrypt.hash(password, 10);

    // إنشاء المستخدم
    const user = await User.create({
      name: name.trim(),
      email: trimmedEmail,
      password: hashedPassword,
    });

    return res.status(201).json(buildAuthResponse(user, "تم إنشاء الحساب بنجاح"));
  } catch (error) {
    return res.status(500).json({
      message: "حدث خطأ في الخادم أثناء إنشاء الحساب",
      error: error.message,
    });
  }
};

const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    // تحقق من الحقول
    if (!email || !password) {
      return res
        .status(400)
        .json({ message: "البريد الإلكتروني وكلمة المرور مطلوبان" });
    }

    // البحث عن المستخدم
    const user = await findUserByEmail(email);
    if (!user) {
      return res.status(404).json({ message: "المستخدم غير موجود" });
    }

    // في حال تم إنشاء الحساب عبر Google بدون كلمة مرور
    if (!user.password) {
      return res.status(400).json({
        message: "هذا الحساب مسجل عبر Google، يرجى تسجيل الدخول باستخدام Google",
      });
    }

    // مقارنة كلمة المرور
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "بيانات الدخول غير صحيحة" });
    }

    return res.status(200).json(buildAuthResponse(user, "تم تسجيل الدخول بنجاح"));
  } catch (error) {
    return res.status(500).json({
      message: "حدث خطأ في الخادم أثناء تسجيل الدخول",
      error: error.message,
    });
  }
};

const loginWithGoogle = async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) {
      return res.status(400).json({ message: "رمز Google مطلوب" });
    }

    const ticket = await client.verifyIdToken({
      idToken: token,
      audience: GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();

    if (!payload.email_verified) {
      return res.status(400).json({ message: "البريد الإلكتروني غير موثق من Google" });
    }

    let user = await findUserByEmail(payload.email);

    if (!user) {
      user = await User.create({
        name: payload.name,
        email: payload.email.toLowerCase(),
        password: null,
      });
    }

    return res.status(200).json(buildAuthResponse(user, "تم تسجيل الدخول عبر Google بنجاح"));
  } catch (error) {
    return res.status(500).json({
      message: "حدث خطأ أثناء تسجيل الدخول عبر Google",
      error: error.message,
    });
  }
};

module.exports = {
  registerUser,
  loginUser,
  loginWithGoogle,
};  