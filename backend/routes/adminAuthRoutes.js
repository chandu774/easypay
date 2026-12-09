const express = require('express')
const rateLimit = require('express-rate-limit')
const { login, me } = require('../controllers/adminAuthController')
const { requireAdmin } = require('../middleware/auth')

const router = express.Router()
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many login attempts. Try again later.' } },
})

router.post('/login', loginLimiter, login)
router.get('/me', requireAdmin, me)

module.exports = router
