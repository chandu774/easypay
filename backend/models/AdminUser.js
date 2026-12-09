const mongoose = require('mongoose')

const adminUserSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, trim: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['admin'], default: 'admin', required: true },
  lastLoginAt: Date,
}, { timestamps: true })

module.exports = mongoose.model('AdminUser', adminUserSchema)
