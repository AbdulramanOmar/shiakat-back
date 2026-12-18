const mongoose = require("mongoose");

 const connectDB = async () => {
  await mongoose.connect(process.env.MONGO_URL);
  return console.log("DB is Good man");
};

module.exports = connectDB ;