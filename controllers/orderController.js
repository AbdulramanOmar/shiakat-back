const Order = require("../models/Order");
const Product = require("../models/Products");
const User = require("../models/User");

// Create a new order
const createOrder = async (req, res) => {
  try {
    const { items, shippingAddress, paymentMethod } = req.body;
    const userId = req.user._id;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "السلة فارغة، يرجى إضافة منتجات أولاً" });
    }

    if (
      !shippingAddress ||
      !shippingAddress.street?.trim() ||
      !shippingAddress.city?.trim() ||
      !shippingAddress.postalCode?.trim() ||
      !shippingAddress.country?.trim()
    ) {
      return res.status(400).json({ message: "يرجى إدخال عنوان الشحن كاملاً" });
    }

    const validPaymentMethod = paymentMethod === "cash" ? "cash" : "stripe";

    // Validate items and calculate total
    let totalAmount = 0;
    const validatedItems = [];

    for (const item of items) {
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty < 1) {
        return res.status(400).json({ message: "كمية المنتج غير صالحة" });
      }

      const product = await Product.findById(item.product);
      if (!product) {
        return res.status(404).json({ message: `المنتج غير موجود: ${item.product}` });
      }

      const discount = Math.max(0, Math.min(100, Number(product.discount) || 0));
      const price = Math.round(product.price * (1 - discount / 100) * 100) / 100;
      totalAmount += price * qty;

      const fallbackSize =
        Array.isArray(product.sizes) && product.sizes.length > 0
          ? product.sizes[0]
          : product.size;

      validatedItems.push({
        product: product._id,
        quantity: qty,
        price,
        color: item.color || product.color,
        size: item.size || fallbackSize,
      });
    }

    totalAmount = Math.round(totalAmount * 100) / 100;

    const order = new Order({
      user: userId,
      items: validatedItems,
      totalAmount,
      shippingAddress: {
        street: shippingAddress.street.trim(),
        city: shippingAddress.city.trim(),
        postalCode: shippingAddress.postalCode.trim(),
        country: shippingAddress.country.trim(),
      },
      paymentMethod: validPaymentMethod,
      paymentStatus: "pending",
    });

    const savedOrder = await order.save();

    res.status(201).json(savedOrder);
  } catch (error) {
    res.status(500).json({ message: "Error creating order", error: error.message });
  }
};

// Get logged-in user's orders
const getMyOrders = async (req, res) => {
  try {
    const orders = await Order.find({ user: req.user._id })
      .populate("items.product", "title image price")
      .sort({ createdAt: -1 });
    res.json(orders);
  } catch (error) {
    res.status(500).json({ message: "Error fetching orders", error: error.message });
  }
};

// Get all orders (Admin) with filters & pagination
const getAllOrders = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 10,
      status,
      paymentStatus,
      paymentMethod,
      search,
    } = req.query;

    const filter = {};

    if (status) {
      filter.status = status;
    }

    if (paymentStatus) {
      filter.paymentStatus = paymentStatus;
    }

    if (paymentMethod) {
      filter.paymentMethod = paymentMethod;
    }

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.max(1, Math.min(50, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    let query = Order.find(filter)
      .populate("user", "name email")
      .populate("items.product", "title image price")
      .sort({ createdAt: -1 });

    // If search is provided, we need to handle it after populate
    let orders;
    let totalOrders;

    if (search) {
      // Search by order ID or customer name
      const allOrders = await Order.find(filter)
        .populate("user", "name email")
        .populate("items.product", "title image price")
        .sort({ createdAt: -1 });

      const filtered = allOrders.filter((order) => {
        const matchId = order._id.toString().toLowerCase().includes(search.toLowerCase());
        const matchName = order.user?.name?.toLowerCase().includes(search.toLowerCase());
        const matchEmail = order.user?.email?.toLowerCase().includes(search.toLowerCase());
        return matchId || matchName || matchEmail;
      });

      totalOrders = filtered.length;
      orders = filtered.slice(skip, skip + limitNum);
    } else {
      [orders, totalOrders] = await Promise.all([
        query.skip(skip).limit(limitNum),
        Order.countDocuments(filter),
      ]);
    }

    const totalPages = Math.ceil(totalOrders / limitNum);

    res.json({
      orders,
      totalOrders,
      totalPages,
      currentPage: pageNum,
    });
  } catch (error) {
    res.status(500).json({ message: "Error fetching all orders", error: error.message });
  }
};

// Update order status (Admin)
const updateOrderStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const allowedStatuses = ["pending", "processing", "shipped", "delivered", "cancelled"];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ message: "حالة الطلب غير صالحة" });
    }

    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    order.status = status;
    const updatedOrder = await order.save();

    // Re-populate for response
    await updatedOrder.populate("user", "name email");
    await updatedOrder.populate("items.product", "title image price");

    res.json(updatedOrder);
  } catch (error) {
    res.status(500).json({ message: "Error updating order status", error: error.message });
  }
};

// Update payment status (Admin) - useful for Cash on Delivery & reconciliation
const updatePaymentStatus = async (req, res) => {
  try {
    const { paymentStatus } = req.body;
    const allowedStatuses = ["pending", "paid", "failed"];
    if (!allowedStatuses.includes(paymentStatus)) {
      return res.status(400).json({ message: "حالة الدفع غير صالحة" });
    }

    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    order.paymentStatus = paymentStatus;
    const updatedOrder = await order.save();

    await updatedOrder.populate("user", "name email");
    await updatedOrder.populate("items.product", "title image price");

    res.json(updatedOrder);
  } catch (error) {
    res.status(500).json({ message: "Error updating payment status", error: error.message });
  }
};

module.exports = {
  createOrder,
  getMyOrders,
  getAllOrders,
  updateOrderStatus,
  updatePaymentStatus,
};
