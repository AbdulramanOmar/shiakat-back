const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
dotenv.config(); // يجب استدعاؤه قبل أي require يستخدم env

const connectDB = require("./DB/DBCoonect");
const routerProducts = require("./routes/products");
const routerAuth = require("./routes/auth");
const routerUsers = require("./routes/user");
const routerOrders = require("./routes/orders");
const routerPayments = require("./routes/payments");
const routerDashboard = require("./routes/dashboard");

const app = express();

// Middleware
app.use(cors());
app.use(express.json()); // لتحليل body بصيغة JSON

// Routes
app.use("/api/products", routerProducts); // مسارات المنتجات
app.use("/api/auth", routerAuth);       // مسارات التسجيل وتسجيل الدخول
app.use("/api/users", routerUsers);    // مسارات المستخدمين
app.use("/api/orders", routerOrders);    // مسارات الطلبات
app.use("/api/payments", routerPayments); // مسارات المدفوعات
app.use("/api/dashboard", routerDashboard); // إحصائيات لوحة التحكم

// تشغيل الخادم وربط قاعدة البيانات
const PORT = process.env.PORT || 5000;

app.listen(PORT, async () => {
  try {
    await connectDB();
    console.log(`✅ Server running on port ${PORT} and connected to DB`);
  } catch (error) {
    console.error("❌ Error connecting to DB:", error.message);
    process.exit(1); // للخروج من التطبيق في حال فشل الاتصال
  }
});
