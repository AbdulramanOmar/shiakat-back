const mongoose = require("mongoose");

const reviewSchema = new mongoose.Schema({
  user: { type: String, required: true },
  rating: { type: Number, required: true },
  comment: { type: String, required: true },
});

const faqSchema = new mongoose.Schema({
  question: { type: String, required: true },
  answer: { type: String, required: true },
});

const specificationSchema = new mongoose.Schema({
  key: { type: String, required: true },
  value: { type: String, required: true },
});

const productSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, required: true },
  price: { type: Number, required: true },
  discount: { type: Number, default: 0 }, // نسبة الخصم
  review: { type: Number, default: 0 }, // متوسط التقييم
  reviews: [reviewSchema], // المراجعات
  faq: [faqSchema], // الأسئلة الشائعة
  image: { type: String, required: true }, // رابط الصورة الرئيسية
  images: [{ type: String }], // 3 صور إضافية
  color: { type: String, required: true }, // اللون
  category: { type: String, default: "الكلاسيكية" }, // الفئة
  size: { type: String }, // الحجم الأساسي (للتوافق)
  sizes: [{ type: String }], // الأحجام المتاحة للمنتج
  specifications: [specificationSchema], // المواصفات
}, { timestamps: true });

const ProductModel = mongoose.model("Product", productSchema);
module.exports = ProductModel;
