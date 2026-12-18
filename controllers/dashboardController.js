const Order = require("../models/Order");
const Product = require("../models/Products");
const User = require("../models/User");

const getDashboardStats = async (req, res) => {
  try {
    // Run all queries in parallel
    const [
      totalOrders,
      totalProducts,
      totalUsers,
      paidOrders,
      recentOrders,
      recentPaidOrders,
      monthlyData,
    ] = await Promise.all([
      Order.countDocuments(),
      Product.countDocuments(),
      User.countDocuments({ role: { $nin: ["admin", "staff"] } }),
      Order.find({ paymentStatus: "paid" }).select("totalAmount"),
      Order.find()
        .populate("user", "name email")
        .select("user totalAmount status paymentStatus createdAt")
        .sort({ createdAt: -1 })
        .limit(7),
      Order.find({ paymentStatus: "paid" })
        .populate("user", "name email")
        .select("user totalAmount paymentMethod paymentId createdAt")
        .sort({ createdAt: -1 })
        .limit(6),
      // Monthly orders & paid revenue aggregation for chart (last 6 months)
      Order.aggregate([
        { $match: { status: { $ne: "cancelled" } } },
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            revenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
              },
            },
            orders: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": -1, "_id.month": -1 } },
        { $limit: 6 },
      ]),
    ]);

    // Calculate total revenue
    const totalRevenue =
      Math.round(
        paidOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0) * 100
      ) / 100;

    // Count orders by status
    const [pendingOrders, processingOrders, deliveredOrders] = await Promise.all([
      Order.countDocuments({ status: "pending" }),
      Order.countDocuments({ status: "processing" }),
      Order.countDocuments({ status: "delivered" }),
    ]);

    // Format monthly data for chart
    const monthNames = [
      "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
      "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
    ];

    const chartData = monthlyData
      .map((m) => ({
        month: monthNames[m._id.month - 1],
        revenue: Math.round(m.revenue * 100) / 100,
        orders: m.orders,
      }))
      .reverse();

    // Format recent orders
    const formattedOrders = recentOrders.map((order) => ({
      id: order._id.toString().slice(-6).toUpperCase(),
      customer: order.user?.name || "—",
      total: order.totalAmount,
      status: order.status,
      paymentStatus: order.paymentStatus,
      date: order.createdAt,
    }));

    // Format recent payments
    const formattedPayments = recentPaidOrders.map((order) => ({
      id: order._id.toString().slice(-6).toUpperCase(),
      customer: order.user?.name || "—",
      amount: order.totalAmount,
      method: order.paymentMethod || "stripe",
      date: order.createdAt,
    }));

    // Top products (most ordered)
    const topProducts = await Order.aggregate([
      { $match: { status: { $ne: "cancelled" } } },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.product",
          unitsSold: { $sum: "$items.quantity" },
        },
      },
      { $sort: { unitsSold: -1 } },
      { $limit: 5 },
      {
        $lookup: {
          from: "products",
          localField: "_id",
          foreignField: "_id",
          as: "product",
        },
      },
      { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          product: { $ifNull: ["$product.title", "منتج محذوف"] },
          image: { $ifNull: ["$product.image", "/shop.png"] },
          id: { $toString: "$_id" },
          unitsSold: 1,
        },
      },
    ]);

    res.json({
      stats: {
        totalRevenue,
        totalOrders,
        totalProducts,
        totalUsers,
        pendingOrders,
        processingOrders,
        deliveredOrders,
      },
      chartData,
      recentOrders: formattedOrders,
      recentPayments: formattedPayments,
      topProducts,
    });
  } catch (error) {
    console.error("Dashboard stats error:", error);
    res.status(500).json({ message: "Error fetching dashboard stats", error: error.message });
  }
};

module.exports = { getDashboardStats };
