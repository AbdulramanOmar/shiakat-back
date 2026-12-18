const Order = require("../models/Order");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);

const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";

// Create Stripe Checkout Session
const createCheckoutSession = async (req, res) => {
  try {
    const { orderId } = req.body;

    const order = await Order.findById(orderId).populate("items.product", "title image price");

    if (!order) {
      return res.status(404).json({ message: "الطلب غير موجود" });
    }

    // Verify the order belongs to the user
    if (order.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "غير مصرح لك بهذا الطلب" });
    }

    // Check if already paid
    if (order.paymentStatus === "paid") {
      return res.status(400).json({ message: "تم دفع هذا الطلب مسبقاً" });
    }

    // Build line items for Stripe (only include valid http/https image URLs)
    let totalCents = 0;
    const line_items = order.items.map((item) => {
      const unitAmount = Math.round(Number(item.price) * 100);
      totalCents += unitAmount * item.quantity;
      const imgUrl = item.product?.image;
      const validImages =
        typeof imgUrl === "string" && /^https?:\/\//i.test(imgUrl) ? [imgUrl] : [];

      return {
        price_data: {
          currency: "usd",
          product_data: {
            name: item.product?.title || "منتج",
            images: validImages,
          },
          unit_amount: unitAmount,
        },
        quantity: item.quantity,
      };
    });

    if (totalCents < 50) {
      return res.status(400).json({
        message: "الحد الأدنى للدفع الإلكتروني عبر Stripe هو 0.50 دولار",
      });
    }

    // Create Stripe Checkout Session
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      line_items,
      metadata: {
        orderId: order._id.toString(),
        userId: req.user._id.toString(),
      },
      success_url: `${FRONTEND_URL}/checkout/success?orderId=${order._id}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${FRONTEND_URL}/checkout/cancel?orderId=${order._id}`,
    });

    // Save stripe session ID and ensure paymentMethod reflects stripe
    order.stripeSessionId = session.id;
    order.paymentMethod = "stripe";
    await order.save();

    res.json({ url: session.url, sessionId: session.id });
  } catch (error) {
    console.error("Stripe checkout error:", error);
    res.status(500).json({
      message: "تعذر إنشاء جلسة الدفع عبر Stripe",
      error: error.message,
    });
  }
};

// Verify payment by checking Stripe session directly (no webhook needed)
const verifyPayment = async (req, res) => {
  try {
    const { sessionId } = req.body;

    if (!sessionId) {
      return res.status(400).json({ message: "معرف جلسة الدفع مطلوب" });
    }

    // Retrieve session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (!session) {
      return res.status(404).json({ message: "جلسة الدفع غير موجودة" });
    }

    const orderId = session.metadata?.orderId;
    const order = await Order.findById(orderId);

    if (!order) {
      return res.status(404).json({ message: "الطلب غير موجود" });
    }

    // Ensure the order belongs to the requesting user (or admin/staff)
    const isStaff = req.user.role === "admin" || req.user.role === "staff";
    if (!isStaff && order.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "غير مصرح لك بالتحقق من هذا الطلب" });
    }

    // Check if payment was successful
    if (session.payment_status === "paid") {
      // Only update if not already paid (idempotent)
      if (order.paymentStatus !== "paid") {
        order.paymentStatus = "paid";
        if (order.status === "pending") {
          order.status = "processing";
        }
        order.paymentId = session.payment_intent;
        order.stripeSessionId = session.id;
        order.paymentMethod = "stripe";
        await order.save();
      }

      return res.json({
        success: true,
        orderId: order._id,
        paymentStatus: "paid",
        status: order.status,
        paymentId: order.paymentId || session.payment_intent,
        totalAmount: order.totalAmount,
      });
    } else {
      return res.json({
        success: false,
        orderId: order._id,
        paymentStatus: session.payment_status,
        status: order.status,
        totalAmount: order.totalAmount,
      });
    }
  } catch (error) {
    console.error("Payment verification error:", error);
    res.status(500).json({ message: "خطأ أثناء التحقق من الدفع", error: error.message });
  }
};

// Get payment status for an order
const getPaymentStatus = async (req, res) => {
  try {
    const order = await Order.findById(req.params.orderId);

    if (!order) {
      return res.status(404).json({ message: "الطلب غير موجود" });
    }

    const isStaff = req.user.role === "admin" || req.user.role === "staff";
    if (!isStaff && order.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "غير مصرح لك بالوصول لهذا الطلب" });
    }

    res.json({
      orderId: order._id,
      paymentStatus: order.paymentStatus,
      status: order.status,
      paymentId: order.paymentId,
      paymentMethod: order.paymentMethod || "stripe",
      totalAmount: order.totalAmount,
    });
  } catch (error) {
    res.status(500).json({ message: "Error getting payment status", error: error.message });
  }
};

// Get all payments (Admin) - from orders with payment data
const getAllPayments = async (req, res) => {
  try {
    const { page = 1, limit = 20, status, paymentMethod } = req.query;

    const filter = {};
    if (status) {
      filter.paymentStatus = status;
    }
    if (paymentMethod) {
      filter.paymentMethod = paymentMethod;
    }

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.max(1, Math.min(50, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    const [orders, total, summaryAgg] = await Promise.all([
      Order.find(filter)
        .populate("user", "name email")
        .select("user totalAmount paymentStatus paymentId paymentMethod stripeSessionId createdAt status")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      Order.countDocuments(filter),
      Order.aggregate([
        {
          $group: {
            _id: null,
            totalTransactions: { $sum: 1 },
            paidCount: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] },
            },
            pendingCount: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "pending"] }, 1, 0] },
            },
            failedCount: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "failed"] }, 1, 0] },
            },
            cashCount: {
              $sum: { $cond: [{ $eq: ["$paymentMethod", "cash"] }, 1, 0] },
            },
            totalRevenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
              },
            },
          },
        },
      ]),
    ]);

    const summary = summaryAgg[0] || {
      totalTransactions: 0,
      paidCount: 0,
      pendingCount: 0,
      failedCount: 0,
      cashCount: 0,
      totalRevenue: 0,
    };

    const payments = orders.map((order) => ({
      _id: order._id,
      orderId: order._id,
      customer: order.user?.name || "غير معروف",
      email: order.user?.email || "",
      amount: order.totalAmount,
      paymentStatus: order.paymentStatus,
      paymentId: order.paymentId || "—",
      paymentMethod: order.paymentMethod || "stripe",
      orderStatus: order.status,
      createdAt: order.createdAt,
    }));

    res.json({
      payments,
      totalPayments: total,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
      summary: {
        ...summary,
        totalRevenue: Math.round((summary.totalRevenue || 0) * 100) / 100,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Error fetching payments", error: error.message });
  }
};

module.exports = {
  createCheckoutSession,
  verifyPayment,
  getPaymentStatus,
  getAllPayments,
};
