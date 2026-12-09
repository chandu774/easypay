const bcrypt = require('bcryptjs')
const AdminUser = require('../models/AdminUser')
const AppError = require('../utils/AppError')

async function seedAdminAccount() {
  const username = process.env.ADMIN_BOOTSTRAP_USERNAME?.trim().toLowerCase()
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD
  if (!username || !password) {
    console.warn('Admin bootstrap credentials are not configured; admin login remains unavailable.')
    return
  }
  if (password.length < 12) {
    console.warn('Admin bootstrap password must be at least 12 characters; admin account was not seeded.')
    return
  }

  const existing = await AdminUser.exists({ username })
  if (existing) return

  const passwordHash = await bcrypt.hash(password, 12)
  await AdminUser.create({ username, passwordHash, role: 'admin' })
  console.log('Initial admin account created from bootstrap configuration')
}

function assertJwtConfiguration() {
  if (!process.env.ADMIN_JWT_SECRET || process.env.ADMIN_JWT_SECRET.length < 32) {
    throw new AppError('Admin authentication is not configured securely', 503, 'ADMIN_AUTH_NOT_CONFIGURED')
  }
}

module.exports = { seedAdminAccount, assertJwtConfiguration }
