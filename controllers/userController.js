const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Order = require("../models/Order");

// إظهار المستخدمين أو الموظفين للمدير مع دعم الفلترة والبحث
const getUsers = async (req, res) => {
  try {
    const { type, search } = req.query;
    const filter = {};

    if (type === "staff") {
      filter.role = { $in: ["admin", "staff"] };
    } else if (type === "users") {
      filter.role = { $nin: ["admin", "staff"] };
    }

    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter.$or = [{ name: regex }, { email: regex }];
    }

    const users = await User.find(filter)
      .select("-password")
      .sort({ createdAt: -1 })
      .lean();

    if (type === "users" && users.length > 0) {
      const userIds = users.map((u) => u._id);
      const orderStats = await Order.aggregate([
        { $match: { user: { $in: userIds } } },
        {
          $group: {
            _id: "$user",
            ordersCount: { $sum: 1 },
            totalSpent: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
              },
            },
            lastOrderAt: { $max: "$createdAt" },
          },
        },
      ]);

      const statsMap = new Map(
        orderStats.map((item) => [item._id.toString(), item])
      );

      const enrichedUsers = users.map((u) => {
        const stat = statsMap.get(u._id.toString());
        return {
          ...u,
          role: u.role || "user",
          ordersCount: stat?.ordersCount || 0,
          totalSpent: Math.round((stat?.totalSpent || 0) * 100) / 100,
          lastOrderAt: stat?.lastOrderAt || null,
        };
      });

      return res.json(enrichedUsers);
    }

    res.json(
      users.map((u) => ({
        ...u,
        role: u.role || "user",
      }))
    );
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// جلب تفاصيل مستخدم محدد مع طلباته وإحصائياته
const getUserDetails = async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select("-password").lean();
    if (!user) {
      return res.status(404).json({ message: "المستخدم غير موجود" });
    }

    const orders = await Order.find({ user: user._id })
      .populate("items.product", "title image price")
      .sort({ createdAt: -1 })
      .lean();

    const totalOrders = orders.length;
    const paidOrders = orders.filter((o) => o.paymentStatus === "paid").length;
    const deliveredOrders = orders.filter((o) => o.status === "delivered").length;
    const totalSpent =
      Math.round(
        orders
          .filter((o) => o.paymentStatus === "paid")
          .reduce((sum, o) => sum + (o.totalAmount || 0), 0) * 100
      ) / 100;

    const lastShippingAddress =
      orders.find((o) => o.shippingAddress)?.shippingAddress || null;

    res.json({
      user: {
        ...user,
        role: user.role || "user",
      },
      stats: {
        totalOrders,
        paidOrders,
        deliveredOrders,
        totalSpent,
      },
      lastShippingAddress,
      orders,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// إضافة موظف (Staff)
const addStaff = async (req, res) => {
  try {
    const { name, email, password, role } = req.body;
    
    // فقط الادمن الحقيقي يقدر يضيف (وليس staff)
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Only admin can add staff" });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({ message: "Email is already registered." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const userRole = role === "admin" ? "admin" : "staff";

    const user = await User.create({
      name,
      email,
      password: hashedPassword,
      role: userRole
    });

    res.status(201).json({
      message: "Staff member added successfully",
      user: { id: user._id, name: user.name, email: user.email, role: user.role }
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// حذف مستخدم/موظف
const deleteUser = async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Only admin can delete users" });
    }
    
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    if (user.role === "admin") {
      return res.status(400).json({ message: "Cannot delete an admin" });
    }

    await User.findByIdAndDelete(req.params.id);
    res.json({ message: "User deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// جلب بيانات الملف الشخصي للمستخدم الحالي
const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("-password");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

module.exports = {
  getUsers,
  getUserDetails,
  addStaff,
  deleteUser,
  getProfile
};
