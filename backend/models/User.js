const mongoose = require('mongoose')

const userSchema = new mongoose.Schema({
  name: { type: String, trim: true, maxlength: 100 },
  identifier: { type: String, trim: true, maxlength: 100 },
  email: { type: String, trim: true, lowercase: true, maxlength: 254 },
  role: { type: String, enum: ['student', 'admin'], default: 'student', required: true },
}, { timestamps: true })

userSchema.index({ email: 1 }, { unique: true, sparse: true })
userSchema.index({ identifier: 1 }, { unique: true, sparse: true })

module.exports = mongoose.model('User', userSchema)
