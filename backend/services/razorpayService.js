const crypto = require('crypto')
const Razorpay = require('razorpay')
const AppError = require('../utils/AppError')

function getRazorpayConfig() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim()
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim()
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim()

  if (!keyId || !keySecret) {
    throw new AppError(
      'Razorpay Test Mode credentials are not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
      503,
      'RAZORPAY_NOT_CONFIGURED',
    )
  }
  if (!keyId.startsWith('rzp_test_')) {
    throw new AppError(
      'Only Razorpay Test Mode credentials (rzp_test_*) are permitted.',
      503,
      'RAZORPAY_TEST_MODE_ONLY',
    )
  }
  return { keyId, keySecret, webhookSecret }
}

function getRazorpayClient() {
  const { keyId, keySecret } = getRazorpayConfig()
  return new Razorpay({ key_id: keyId, key_secret: keySecret })
}

async function createRazorpayOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new AppError('Order amount must be a positive integer in paise', 400, 'INVALID_AMOUNT')
  }
  const client = getRazorpayClient()
  return client.orders.create({
    amount: amountPaise,
    currency,
    receipt,
    notes,
  })
}

async function fetchRazorpayPayment(paymentId) {
  if (!paymentId || typeof paymentId !== 'string') {
    throw new AppError('Razorpay payment ID is required', 400, 'INVALID_PAYMENT_ID')
  }
  const client = getRazorpayClient()
  return client.payments.fetch(paymentId)
}

function timingSafeHexEquals(expectedHex, suppliedHex) {
  if (typeof expectedHex !== 'string' || typeof suppliedHex !== 'string') return false
  const normalizedExpected = expectedHex.trim().toLowerCase()
  const normalizedSupplied = suppliedHex.trim().toLowerCase()
  if (normalizedExpected.length !== normalizedSupplied.length || normalizedExpected.length === 0) {
    return false
  }
  return crypto.timingSafeEqual(
    Buffer.from(normalizedExpected, 'utf8'),
    Buffer.from(normalizedSupplied, 'utf8'),
  )
}

function verifyPaymentSignature({ orderId, paymentId, signature }) {
  const { keySecret } = getRazorpayConfig()
  if (!orderId || !paymentId || !signature) return false
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex')
  return timingSafeHexEquals(expected, signature)
}

function verifyWebhookSignature(rawBody, signature) {
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim()
  if (!webhookSecret) {
    throw new AppError(
      'Razorpay webhook secret is not configured. Set RAZORPAY_WEBHOOK_SECRET.',
      503,
      'RAZORPAY_WEBHOOK_NOT_CONFIGURED',
    )
  }
  if (!signature || typeof signature !== 'string') {
    throw new AppError('Missing Razorpay webhook signature', 400, 'INVALID_WEBHOOK_SIGNATURE')
  }
  const payload = rawBody instanceof Buffer ? rawBody : Buffer.from(String(rawBody || ''), 'utf8')
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(payload)
    .digest('hex')
  if (!timingSafeHexEquals(expected, signature)) {
    throw new AppError('Invalid Razorpay webhook signature', 400, 'INVALID_WEBHOOK_SIGNATURE')
  }
  return true
}

module.exports = {
  getRazorpayConfig,
  getRazorpayClient,
  createRazorpayOrder,
  fetchRazorpayPayment,
  verifyPaymentSignature,
  verifyWebhookSignature,
  timingSafeHexEquals,
}
