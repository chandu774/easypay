const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const mongoose = require('mongoose')
const request = require('supertest')
const { app } = require('../server')
const PrintJob = require('../models/PrintJob')
const Payment = require('../models/Payment')
const Settings = require('../models/Settings')
const razorpayService = require('../services/razorpayService')

function signPayment(orderId, paymentId, secret) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex')
}

function signWebhook(rawBody, secret) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex')
}

test('Razorpay Test Mode rejects missing credentials and live keys', () => {
  const prevId = process.env.RAZORPAY_KEY_ID
  const prevSecret = process.env.RAZORPAY_KEY_SECRET
  try {
    delete process.env.RAZORPAY_KEY_ID
    delete process.env.RAZORPAY_KEY_SECRET
    assert.throws(() => razorpayService.getRazorpayConfig(), /not configured/i)

    process.env.RAZORPAY_KEY_ID = 'rzp_live_1234567890'
    process.env.RAZORPAY_KEY_SECRET = 'live_secret_value'
    assert.throws(() => razorpayService.getRazorpayConfig(), /Test Mode/i)

    process.env.RAZORPAY_KEY_ID = 'rzp_test_1234567890'
    process.env.RAZORPAY_KEY_SECRET = 'test_secret_value'
    assert.equal(razorpayService.getRazorpayConfig().keyId, 'rzp_test_1234567890')
  } finally {
    if (prevId === undefined) delete process.env.RAZORPAY_KEY_ID
    else process.env.RAZORPAY_KEY_ID = prevId
    if (prevSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET
    else process.env.RAZORPAY_KEY_SECRET = prevSecret
  }
})

test('Razorpay order, verify, duplicate protection, tampering, ownership, and webhook security checks', async (t) => {
  const prevId = process.env.RAZORPAY_KEY_ID
  const prevSecret = process.env.RAZORPAY_KEY_SECRET
  const prevWebhook = process.env.RAZORPAY_WEBHOOK_SECRET
  const prevReadyState = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState')

  process.env.RAZORPAY_KEY_ID = 'rzp_test_unit12345'
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_unit_12345'
  process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_webhook_secret_unit_12345'

  const tokenA = 'student-token-owner-A'
  const tokenAHash = crypto.createHash('sha256').update(tokenA).digest('hex')
  const tokenB = 'student-token-attacker-B'

  const booking = {
    _id: new mongoose.Types.ObjectId(),
    jobId: 'EWP-RZP001',
    accessTokenHash: tokenAHash,
    selectedPages: [1, 2, 3],
    copies: 2,
    duplex: false,
    pricePerPage: 2,
    totalPrice: 12,
    paymentStatus: 'PENDING',
    paymentProvider: 'RAZORPAY',
    razorpayOrderId: null,
    razorpayPaymentId: null,
    paymentAmount: 1200,
    paymentCurrency: 'INR',
    paymentVerifiedAt: null,
    printStatus: 'Awaiting Payment',
    statusAudit: [],
    async save() { return this },
  }

  const payments = []
  let orderCounter = 0

  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 })

  t.mock.method(Settings, 'findOne', async () => ({
    pricePerPage: 2,
    pricingUnit: 'printed_side',
    maxUploadSizeBytes: 25 * 1024 * 1024,
    maxPageCount: 50,
    maxCopies: 20,
    duplexAvailable: false,
    fileRetentionDays: 7,
  }))

  t.mock.method(mongoose, 'startSession', async () => ({
    async withTransaction(fn) { return fn() },
    async endSession() {},
  }))

  t.mock.method(PrintJob, 'findOne', (query) => {
    let result = null
    if (query?.jobId === booking.jobId) result = booking
    if (query?.razorpayOrderId && query.razorpayOrderId === booking.razorpayOrderId) result = booking
    const wrapper = {
      select() { return wrapper },
      then(resolve, reject) { return Promise.resolve(result).then(resolve, reject) },
    }
    return wrapper
  })

  t.mock.method(PrintJob, 'findById', (id) => {
    const result = String(id) === String(booking._id) ? booking : null
    const wrapper = {
      session() { return wrapper },
      select() { return wrapper },
      then(resolve, reject) { return Promise.resolve(result).then(resolve, reject) },
    }
    return wrapper
  })

  t.mock.method(PrintJob, 'findOneAndUpdate', async (filter, update) => {
    if (String(filter?._id) !== String(booking._id)) return null
    if (filter?.paymentStatus?.$nin?.includes(booking.paymentStatus)) return null
    if (update?.$set) Object.assign(booking, update.$set)
    if (update?.$push?.statusAudit) booking.statusAudit.push(update.$push.statusAudit)
    return booking
  })

  t.mock.method(PrintJob, 'updateOne', async (filter, update) => {
    if (String(filter?._id) !== String(booking._id)) return { matchedCount: 0 }
    if (filter?.paymentStatus?.$nin?.includes(booking.paymentStatus)) return { matchedCount: 0 }
    if (update?.$set) Object.assign(booking, update.$set)
    return { matchedCount: 1 }
  })

  t.mock.method(Payment, 'findOne', async (query) => {
    if (query?.razorpayOrderId) {
      return payments.find((p) => p.razorpayOrderId === query.razorpayOrderId && (!query.jobId || String(p.jobId) === String(query.jobId))) || null
    }
    if (query?.jobId && query?.status === 'pending') {
      return payments.find((p) => String(p.jobId) === String(query.jobId) && p.status === 'pending') || null
    }
    return null
  })

  t.mock.method(Payment, 'findById', (id) => {
    const found = payments.find((p) => String(p._id) === String(id)) || null
    const wrapper = {
      session() { return wrapper },
      then(resolve, reject) { return Promise.resolve(found).then(resolve, reject) },
    }
    return wrapper
  })

  t.mock.method(Payment, 'create', async (docs) => {
    const list = Array.isArray(docs) ? docs : [docs]
    for (const item of list) {
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        ...item,
        webhook: item.webhook || { processed: false, deliveryCount: 0, processedEventIds: [] },
        async save() { return this },
      }
      payments.push(doc)
    }
    return list
  })

  t.mock.method(razorpayService, 'createRazorpayOrder', async ({ amountPaise, currency, receipt }) => {
    orderCounter += 1
    return { id: `order_test_${orderCounter}`, amount: amountPaise, currency, receipt }
  })

  let mockedFetchResponse = {
    id: 'pay_test_1',
    order_id: 'order_test_1',
    amount: 1200,
    currency: 'INR',
    status: 'captured',
    method: 'upi',
  }
  t.mock.method(razorpayService, 'fetchRazorpayPayment', async () => mockedFetchResponse)

  try {
    // 10. Student attempts to access another student's booking
    const hijackOrder = await request(app)
      .post('/api/payments/create-order')
      .set('X-Job-Token', tokenB)
      .send({ bookingId: booking.jobId })
    assert.equal(hijackOrder.status, 404)
    assert.equal(hijackOrder.body.error.code, 'JOB_ACCESS_DENIED')

    // 7. Wrong booking ID
    const wrongBooking = await request(app)
      .post('/api/payments/create-order')
      .set('X-Job-Token', tokenA)
      .send({ bookingId: 'EWP-DOES-NOT-EXIST' })
    assert.equal(wrongBooking.status, 404)

    // Create order (booking owner)
    const createRes = await request(app)
      .post('/api/payments/create-order')
      .set('X-Job-Token', tokenA)
      .send({ bookingId: booking.jobId })
    assert.equal(createRes.status, 201)
    assert.equal(createRes.body.data.orderId, 'order_test_1')
    assert.equal(createRes.body.data.amount, 1200)
    assert.equal(createRes.body.data.keyId, 'rzp_test_unit12345')
    assert.equal(booking.razorpayOrderId, 'order_test_1')
    assert.equal(booking.paymentStatus, 'PENDING')

    // 4. Retry pending payment reuses existing order without duplicating booking or order
    const retryRes = await request(app)
      .post('/api/payments/create-order')
      .set('X-Job-Token', tokenA)
      .send({ bookingId: booking.jobId })
    assert.equal(retryRes.status, 200)
    assert.equal(retryRes.body.duplicate, true)
    assert.equal(retryRes.body.data.orderId, 'order_test_1')
    assert.equal(orderCounter, 1)

    // 6. Invalid signature rejected
    const badSig = await request(app)
      .post('/api/payments/verify')
      .set('X-Job-Token', tokenA)
      .send({
        bookingId: booking.jobId,
        razorpay_order_id: 'order_test_1',
        razorpay_payment_id: 'pay_test_1',
        razorpay_signature: 'deadbeef'.repeat(8),
      })
    assert.equal(badSig.status, 400)
    assert.equal(badSig.body.error.code, 'INVALID_PAYMENT_SIGNATURE')
    assert.equal(booking.paymentStatus, 'PENDING')

    // 8. Wrong payment amount rejected
    mockedFetchResponse = {
      id: 'pay_test_1',
      order_id: 'order_test_1',
      amount: 100, // tampered!
      currency: 'INR',
      status: 'captured',
    }
    const badAmt = await request(app)
      .post('/api/payments/verify')
      .set('X-Job-Token', tokenA)
      .send({
        bookingId: booking.jobId,
        razorpay_order_id: 'order_test_1',
        razorpay_payment_id: 'pay_test_1',
        razorpay_signature: signPayment('order_test_1', 'pay_test_1', process.env.RAZORPAY_KEY_SECRET),
      })
    assert.equal(badAmt.status, 400)
    assert.equal(badAmt.body.error.code, 'AMOUNT_MISMATCH')
    assert.equal(booking.paymentStatus, 'PENDING')

    // 2. Failed test payment status from Razorpay API
    mockedFetchResponse = {
      id: 'pay_test_fail',
      order_id: 'order_test_1',
      amount: 1200,
      currency: 'INR',
      status: 'failed',
      error_description: 'Test card declined',
    }
    const failedVerify = await request(app)
      .post('/api/payments/verify')
      .set('X-Job-Token', tokenA)
      .send({
        bookingId: booking.jobId,
        razorpay_order_id: 'order_test_1',
        razorpay_payment_id: 'pay_test_fail',
        razorpay_signature: signPayment('order_test_1', 'pay_test_fail', process.env.RAZORPAY_KEY_SECRET),
      })
    assert.equal(failedVerify.status, 400)
    assert.equal(failedVerify.body.error.code, 'PAYMENT_NOT_CAPTURED')
    assert.equal(booking.paymentStatus, 'FAILED')

    // 4b. Retry after FAILED creates a new order on the SAME booking (no duplicate booking)
    const retryAfterFail = await request(app)
      .post('/api/payments/create-order')
      .set('X-Job-Token', tokenA)
      .send({ bookingId: booking.jobId })
    assert.equal(retryAfterFail.status, 201)
    assert.equal(retryAfterFail.body.data.orderId, 'order_test_2')
    assert.equal(payments.length, 2)
    assert.equal(payments[0].status, 'failed')
    assert.equal(payments[1].status, 'pending')

    // 1. Successful test payment
    mockedFetchResponse = {
      id: 'pay_test_ok',
      order_id: 'order_test_2',
      amount: 1200,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
    }
    const okVerify = await request(app)
      .post('/api/payments/verify')
      .set('X-Job-Token', tokenA)
      .send({
        bookingId: booking.jobId,
        razorpay_order_id: 'order_test_2',
        razorpay_payment_id: 'pay_test_ok',
        razorpay_signature: signPayment('order_test_2', 'pay_test_ok', process.env.RAZORPAY_KEY_SECRET),
      })
    assert.equal(okVerify.status, 200)
    assert.equal(okVerify.body.data.paymentStatus, 'PAID')
    assert.equal(okVerify.body.data.printStatus, 'QUEUED')
    assert.equal(okVerify.body.data.razorpayPaymentId, 'pay_test_ok')

    // 5. Duplicate verification request is idempotent and does not re-queue
    booking.printStatus = 'COMPLETED'
    const dupVerify = await request(app)
      .post('/api/payments/verify')
      .set('X-Job-Token', tokenA)
      .send({
        bookingId: booking.jobId,
        razorpay_order_id: 'order_test_2',
        razorpay_payment_id: 'pay_test_ok',
        razorpay_signature: signPayment('order_test_2', 'pay_test_ok', process.env.RAZORPAY_KEY_SECRET),
      })
    assert.equal(dupVerify.status, 200)
    assert.equal(dupVerify.body.duplicate, true)
    assert.equal(booking.printStatus, 'COMPLETED')

    // 9. Webhook signature validation & duplicate webhook idempotency
    const rawCaptured = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_test_ok',
            order_id: 'order_test_2',
            amount: 1200,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    })

    const badWebhook = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', 'invalid')
      .send(rawCaptured)
    assert.equal(badWebhook.status, 400)
    assert.equal(badWebhook.body.error.code, 'INVALID_WEBHOOK_SIGNATURE')

    const validWebhook = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Event-Id', 'evt_unit_1')
      .set('X-Razorpay-Signature', signWebhook(rawCaptured, process.env.RAZORPAY_WEBHOOK_SECRET))
      .send(rawCaptured)
    assert.equal(validWebhook.status, 200, JSON.stringify(validWebhook.body))
    assert.equal(validWebhook.body.duplicate, true)
    assert.equal(booking.printStatus, 'COMPLETED')

    const dupWebhook = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Event-Id', 'evt_unit_1')
      .set('X-Razorpay-Signature', signWebhook(rawCaptured, process.env.RAZORPAY_WEBHOOK_SECRET))
      .send(rawCaptured)
    assert.equal(dupWebhook.status, 200)
    assert.equal(dupWebhook.body.duplicate, true)

    // Late payment.failed webhook never downgrades PAID booking
    const rawFailed = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_test_late_fail',
            order_id: 'order_test_2',
            amount: 1200,
            currency: 'INR',
            status: 'failed',
            error_description: 'Late failure event',
          },
        },
      },
    })
    const lateFailWebhook = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Event-Id', 'evt_unit_2')
      .set('X-Razorpay-Signature', signWebhook(rawFailed, process.env.RAZORPAY_WEBHOOK_SECRET))
      .send(rawFailed)
    assert.equal(lateFailWebhook.status, 200)
    assert.equal(booking.paymentStatus, 'PAID')
  } finally {
    if (prevReadyState) Object.defineProperty(mongoose.connection, 'readyState', prevReadyState)
    if (prevId === undefined) delete process.env.RAZORPAY_KEY_ID
    else process.env.RAZORPAY_KEY_ID = prevId
    if (prevSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET
    else process.env.RAZORPAY_KEY_SECRET = prevSecret
    if (prevWebhook === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET
    else process.env.RAZORPAY_WEBHOOK_SECRET = prevWebhook
  }
})
