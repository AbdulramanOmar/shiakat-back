const Product = require("../models/Products");
const Order = require("../models/Order");
const cloudinary = require("../config/cloudinary");

// Helper: Upload buffer to Cloudinary
const uploadToCloudinary = (buffer, folder = "products") => {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: "image" },
      (error, result) => {
        if (error) reject(error);
        else resolve(result);
      }
    );
    stream.end(buffer);
  });
};

// Helper: Delete image from Cloudinary by URL
const deleteFromCloudinary = async (imageUrl) => {
  try {
    if (!imageUrl) return;
    // Extract public_id from URL
    const parts = imageUrl.split("/");
    const folderAndFile = parts.slice(parts.indexOf("products")).join("/");
    const publicId = folderAndFile.replace(/\.[^/.]+$/, ""); // remove extension
    await cloudinary.uploader.destroy(publicId);
  } catch (error) {
    console.error("Error deleting from Cloudinary:", error.message);
  }
};

// Get all products with pagination & filters
const getProducts = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 12,
      search,
      color,
      size,
      category,
      hasDiscount,
      minPrice,
      maxPrice,
      sortBy = "createdAt",
      sortOrder = "desc",
    } = req.query;

    // Build filter object
    const filter = {};

    if (search) {
      filter.title = { $regex: search, $options: "i" };
    }

    if (color) {
      filter.color = color;
    }

    if (category) {
      filter.category = category;
    }

    if (hasDiscount === "true") {
      filter.discount = { $gt: 0 };
    }

    if (size) {
      filter.$or = [{ sizes: size }, { size: size }];
    }

    if (minPrice || maxPrice) {
      filter.price = {};
      if (minPrice) filter.price.$gte = Number(minPrice);
      if (maxPrice) filter.price.$lte = Number(maxPrice);
    }

    // Build sort object
    const sort = {};
    sort[sortBy] = sortOrder === "asc" ? 1 : -1;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.max(1, Math.min(50, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    const [products, totalProducts] = await Promise.all([
      Product.find(filter).sort(sort).skip(skip).limit(limitNum),
      Product.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(totalProducts / limitNum);

    return res.status(200).json({
      products,
      totalProducts,
      totalPages,
      currentPage: pageNum,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Server error while fetching products",
      error: error.message,
    });
  }
};

// Get unique filter values (colors, sizes, categories, price range)
const getFilterOptions = async (req, res) => {
  try {
    const [colors, singleSizes, multiSizes, rawCategories, priceRange] = await Promise.all([
      Product.distinct("color"),
      Product.distinct("size"),
      Product.distinct("sizes"),
      Product.distinct("category"),
      Product.aggregate([
        {
          $group: {
            _id: null,
            minPrice: { $min: "$price" },
            maxPrice: { $max: "$price" },
          },
        },
      ]),
    ]);

    const sizes = Array.from(
      new Set(
        [...singleSizes, ...multiSizes]
          .map((s) => (typeof s === "string" ? s.trim() : ""))
          .filter(Boolean)
      )
    );

    const defaultCategories = ["الكلاسيكية", "الرسمية", "الكاجوال", "الرياضية"];
    const categories = Array.from(
      new Set([
        ...defaultCategories,
        ...rawCategories.map((c) => (typeof c === "string" ? c.trim() : "")).filter(Boolean),
      ])
    );

    return res.status(200).json({
      colors,
      sizes,
      categories,
      minPrice: priceRange[0]?.minPrice || 0,
      maxPrice: priceRange[0]?.maxPrice || 1000,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Server error while fetching filter options",
      error: error.message,
    });
  }
};

// Get curated real homepage sections: bestSellers, highestRated, newArrivals, specialOffers, categoryCounts
const getHomeSections = async (req, res) => {
  try {
    const [salesAgg, highestRated, newArrivals, specialOffers, categoryAgg] = await Promise.all([
      Order.aggregate([
        { $match: { status: { $ne: "cancelled" } } },
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.product",
            soldCount: { $sum: "$items.quantity" },
          },
        },
        { $sort: { soldCount: -1 } },
        { $limit: 8 },
        {
          $lookup: {
            from: "products",
            localField: "_id",
            foreignField: "_id",
            as: "product",
          },
        },
        { $unwind: "$product" },
      ]),
      Product.find().sort({ review: -1, createdAt: -1 }).limit(8).lean(),
      Product.find().sort({ createdAt: -1 }).limit(8).lean(),
      Product.find({ discount: { $gt: 0 } }).sort({ discount: -1, createdAt: -1 }).limit(8).lean(),
      Product.aggregate([
        {
          $group: {
            _id: { $ifNull: ["$category", "الكلاسيكية"] },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const bestSellers = salesAgg.map((entry) => ({
      ...entry.product,
      soldCount: entry.soldCount,
    }));

    // If fewer than 4 products have orders yet, fill remaining slots with highest-rated/newest without duplicates
    if (bestSellers.length < 4) {
      const existingIds = new Set(bestSellers.map((p) => String(p._id)));
      for (const candidate of [...highestRated, ...newArrivals]) {
        if (bestSellers.length >= 4) break;
        if (!existingIds.has(String(candidate._id))) {
          existingIds.add(String(candidate._id));
          bestSellers.push({ ...candidate, soldCount: 0 });
        }
      }
    }

    const categoryCounts = {};
    for (const item of categoryAgg) {
      if (item._id) {
        categoryCounts[item._id] = item.count;
      }
    }

    return res.status(200).json({
      bestSellers,
      highestRated,
      newArrivals,
      specialOffers,
      categoryCounts,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Server error while fetching home sections",
      error: error.message,
    });
  }
};

// Get a single product by ID
const getProductById = async (req, res) => {
  const { id } = req.params;

  try {
    const product = await Product.findById(id);
    if (!product) return res.status(404).json({ message: "Product not found" });

    return res.status(200).json(product);
  } catch (error) {
    return res.status(500).json({
      message: "Server error while fetching the product",
      error: error.message,
    });
  }
};

// Helper: Parse JSON array field safely and filter valid items
const parseArrayField = (value) => {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return Array.isArray(parsed) ? parsed : null;
};

const sanitizeFaq = (raw) => {
  const arr = parseArrayField(raw);
  if (!arr) return null;
  return arr
    .map((item) => ({
      question: String(item?.question || "").trim(),
      answer: String(item?.answer || "").trim(),
    }))
    .filter((item) => item.question && item.answer);
};

const sanitizeSpecifications = (raw) => {
  const arr = parseArrayField(raw);
  if (!arr) return null;
  return arr
    .map((item) => ({
      key: String(item?.key || "").trim(),
      value: String(item?.value || "").trim(),
    }))
    .filter((item) => item.key && item.value);
};

const sanitizeSizes = (rawSizes, fallbackSize) => {
  let list = [];
  if (rawSizes !== undefined && rawSizes !== null) {
    const parsed = parseArrayField(rawSizes);
    if (parsed) {
      list = parsed;
    } else if (typeof rawSizes === "string") {
      list = rawSizes.split(",");
    }
  } else if (fallbackSize) {
    list = [fallbackSize];
  }

  return Array.from(
    new Set(
      list
        .map((s) => String(s || "").trim())
        .filter(Boolean)
    )
  );
};

// Add a new product with image upload
const addProduct = async (req, res) => {
  try {
    const { title, description, price, discount, color, category, size, sizes, faq, specifications } = req.body;

    const parsedSizes = sanitizeSizes(sizes, size);
    if (parsedSizes.length === 0) {
      return res.status(400).json({ message: "يرجى تحديد مقاس واحد على الأقل للمنتج" });
    }

    // Upload main image
    let mainImageUrl = "";
    if (req.files && req.files.image && req.files.image[0]) {
      const result = await uploadToCloudinary(req.files.image[0].buffer);
      mainImageUrl = result.secure_url;
    } else if (req.body.image) {
      // If image URL is sent directly (fallback)
      mainImageUrl = req.body.image;
    } else {
      return res.status(400).json({ message: "Main product image is required" });
    }

    // Upload additional images
    const additionalImages = [];
    if (req.files && req.files.images) {
      for (const file of req.files.images) {
        const result = await uploadToCloudinary(file.buffer);
        additionalImages.push(result.secure_url);
      }
    }

    const parsedFaq = sanitizeFaq(faq) || [];
    const parsedSpecifications = sanitizeSpecifications(specifications) || [];

    const newProduct = new Product({
      title,
      description,
      price: Number(price),
      discount: Number(discount) || 0,
      color,
      category: (category && category.trim()) || "الكلاسيكية",
      size: parsedSizes[0],
      sizes: parsedSizes,
      image: mainImageUrl,
      images: additionalImages,
      faq: parsedFaq,
      specifications: parsedSpecifications,
    });

    const savedProduct = await newProduct.save();
    return res.status(201).json(savedProduct);
  } catch (error) {
    return res.status(500).json({
      message: "Server error while adding product",
      error: error.message,
    });
  }
};

// Update a product
const updateProduct = async (req, res) => {
  const { id } = req.params;

  try {
    const existingProduct = await Product.findById(id);
    if (!existingProduct) {
      return res.status(404).json({ message: "Product not found" });
    }

    const updates = { ...req.body };

    // Handle sizes update (supports both sizes array and legacy single size)
    if (updates.sizes !== undefined || updates.size !== undefined) {
      const parsedSizes = sanitizeSizes(updates.sizes, updates.size);
      if (parsedSizes.length === 0) {
        return res.status(400).json({ message: "يرجى تحديد مقاس واحد على الأقل للمنتج" });
      }
      updates.sizes = parsedSizes;
      updates.size = parsedSizes[0];
    }

    // Handle main image update
    if (req.files && req.files.image && req.files.image[0]) {
      // Delete old image from Cloudinary
      await deleteFromCloudinary(existingProduct.image);
      // Upload new image
      const result = await uploadToCloudinary(req.files.image[0].buffer);
      updates.image = result.secure_url;
    }

    // Handle additional images update
    if (req.files && req.files.images && req.files.images.length > 0) {
      // Delete old additional images from Cloudinary
      for (const oldImg of existingProduct.images) {
        await deleteFromCloudinary(oldImg);
      }
      // Upload new additional images
      const additionalImages = [];
      for (const file of req.files.images) {
        const result = await uploadToCloudinary(file.buffer);
        additionalImages.push(result.secure_url);
      }
      updates.images = additionalImages;
    }

    // Parse and sanitize JSON array fields
    if (updates.faq !== undefined) {
      const parsedFaq = sanitizeFaq(updates.faq);
      if (parsedFaq !== null) {
        updates.faq = parsedFaq;
      } else {
        delete updates.faq;
      }
    }
    if (updates.specifications !== undefined) {
      const parsedSpecs = sanitizeSpecifications(updates.specifications);
      if (parsedSpecs !== null) {
        updates.specifications = parsedSpecs;
      } else {
        delete updates.specifications;
      }
    }

    // Convert numeric fields
    if (updates.price !== undefined) updates.price = Number(updates.price);
    if (updates.discount !== undefined) updates.discount = Number(updates.discount);

    const updatedProduct = await Product.findByIdAndUpdate(id, updates, {
      new: true,
      runValidators: true,
    });

    return res.status(200).json(updatedProduct);
  } catch (error) {
    return res.status(500).json({
      message: "Server error while updating product",
      error: error.message,
    });
  }
};

// Delete a product
const deleteProduct = async (req, res) => {
  const { id } = req.params;

  try {
    const product = await Product.findById(id);
    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    // Delete main image from Cloudinary
    await deleteFromCloudinary(product.image);

    // Delete additional images from Cloudinary
    for (const img of product.images) {
      await deleteFromCloudinary(img);
    }

    await Product.findByIdAndDelete(id);

    return res.status(200).json({ message: "Product deleted", deletedProduct: product });
  } catch (error) {
    return res.status(500).json({
      message: "Server error while deleting product",
      error: error.message,
    });
  }
};

// @desc    Create new review
// @route   POST /api/products/:id/reviews
// @access  Private
const addProductReview = async (req, res) => {
  try {
    const { rating, comment } = req.body;

    const product = await Product.findById(req.params.id);

    if (product) {
      // Check if user already reviewed
      const alreadyReviewed = product.reviews.find(
        (r) => r.user.toString() === req.user.name.toString()
      );

      if (alreadyReviewed) {
        return res.status(400).json({ message: "لقد قمت بتقييم هذا المنتج مسبقاً" });
      }

      const review = {
        user: req.user.name,
        rating: Number(rating),
        comment,
      };

      product.reviews.push(review);

      product.review =
        product.reviews.reduce((acc, item) => item.rating + acc, 0) /
        product.reviews.length;

      await product.save();
      res.status(201).json({ message: "تم إضافة التقييم بنجاح" });
    } else {
      res.status(404).json({ message: "المنتج غير موجود" });
    }
  } catch (error) {
    res.status(500).json({ message: "لم نتمكن من إضافة التقييم", error: error.message });
  }
};

module.exports = {
  getProducts,
  getFilterOptions,
  getHomeSections,
  getProductById,
  addProduct,
  updateProduct,
  deleteProduct,
  addProductReview,
};
