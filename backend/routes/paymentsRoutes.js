const express = require('express')
const rateLimit = require('express-rate-limit')
const {
  createOrder,
  verifyPayment,
  getPaymentStatus,
} = require('../controllers/paymentsController')

const router = express.Router()

const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many payment requests. Try again later.' } },
})

router.post('/create-order', paymentLimiter, createOrder)
router.post('/verify', paymentLimiter, verifyPayment)
router.get('/status/:merchantOrderId', paymentLimiter, getPaymentStatus)

module.exports = router
