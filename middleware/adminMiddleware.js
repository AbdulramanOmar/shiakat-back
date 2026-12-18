const admin = (req, res, next) => {
  if (req.user && (req.user.role === "admin" || req.user.role === "staff")) {
    next();
  } else {
    res.status(403).json({ message: "Not authorized as an admin/staff" });
  }
};

module.exports = admin;
