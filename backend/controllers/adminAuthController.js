const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const AdminUser = require('../models/AdminUser')
const AppError = require('../utils/AppError')
const { assertJwtConfiguration } = require('../services/adminAuthService')

async function login(req, res, next) {
  try {
    if (mongoose.connection.readyState !== 1) {
      throw new AppError('Database is unavailable', 503, 'DATABASE_UNAVAILABLE')
    }
    assertJwtConfiguration()

    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : ''
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    if (!username || !password || username.length > 254 || password.length > 1024) {
      throw new AppError('Enter a valid username and password', 400, 'INVALID_CREDENTIALS')
    }

    const user = await AdminUser.findOne({ username }).select('+passwordHash')
    const valid = user ? await bcrypt.compare(password, user.passwordHash) : false
    if (!valid || user.role !== 'admin') {
      throw new AppError('Username or password is incorrect', 401, 'INVALID_CREDENTIALS')
    }

    user.lastLoginAt = new Date()
    await user.save()
    const token = jwt.sign(
      { username: user.username, role: user.role },
      process.env.ADMIN_JWT_SECRET,
      { subject: String(user._id), expiresIn: '8h', issuer: 'e-way-to-print' },
    )
    res.json({
      success: true,
      data: {
        token,
        expiresIn: 28800,
        admin: { id: String(user._id), username: user.username, role: user.role },
      },
    })
  } catch (error) {
    next(error)
  }
}

function me(req, res) {
  res.json({ success: true, data: { admin: req.admin } })
}

module.exports = { login, me }
