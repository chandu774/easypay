const crypto = require('crypto')
const mongoose = require('mongoose')
const PrintJob = require('../models/PrintJob')
const Payment = require('../models/Payment')
const AppError = require('../utils/AppError')
const { getSettings } = require('../services/settingsService')
const razorpayService = require('../services/razorpayService')

const preQueueStates = ['Uploaded', 'Awaiting Payment', 'Payment Pending', 'Payment Verified', 'Waiting in Queue']
const prePaymentStates = ['Awaiting Payment', 'Payment Pending', 'Uploaded']
const paidStatuses = new Set(['PAID', 'verified'])

function ensureDatabase() {
  if (mongoose.connection.readyState !== 1) {
    throw new AppError('Database is unavailable.', 503, 'DATABASE_UNAVAILABLE')
  }
}

async function findAuthorizedJob(bookingId, accessToken) {
  if (!accessToken) throw new AppError('Job access token required', 401, 'UNAUTHORIZED')
  const hash = crypto.createHash('sha256').update(accessToken).digest('hex')
  const job = await PrintJob.findOne({ jobId: bookingId }).select('+accessTokenHash')
  if (!job || job.accessTokenHash !== hash) {
    throw new AppError('Booking not found or access denied', 404, 'JOB_ACCESS_DENIED')
  }
  return job
}

function rupeesToPaise(amount) {
  return Math.round(Number(amount) * 100)
}

function paiseToRupees(amount) {
  return Number(amount) / 100
}

function calculateJobAmountPaise(job, settings) {
  const printedUnits = settings.pricingUnit === 'sheet' && job.duplex
    ? Math.ceil((job.selectedPages.length * job.copies) / 2)
    : job.selectedPages.length * job.copies
  return rupeesToPaise(printedUnits * settings.pricePerPage)
}

function getPaymentJobState(printStatus, paymentStatus, normalizedStatus) {
  if (paidStatuses.has(paymentStatus) && !paidStatuses.has(normalizedStatus)) {
    return { paymentStatus, printStatus }
  }
  if (paidStatuses.has(normalizedStatus)) {
    return {
      paymentStatus: 'PAID',
      printStatus: preQueueStates.includes(printStatus) ? 'QUEUED' : printStatus,
    }
  }
  const nextPrintStatus = prePaymentStates.includes(printStatus)
    ? normalizedStatus === 'PENDING' ? 'Payment Pending' : 'Awaiting Payment'
    : printStatus
  return { paymentStatus: normalizedStatus, printStatus: nextPrintStatus }
}

async function createOrder(req, res, next) {
  try {
    const bookingId = req.body?.bookingId || req.body?.jobId
    if (!bookingId || typeof bookingId !== 'string') {
      throw new AppError('bookingId is required', 400, 'INVALID_REQUEST')
    }
    ensureDatabase()

    const { keyId } = razorpayService.getRazorpayConfig()
    const job = await findAuthorizedJob(bookingId.trim(), req.header('X-Job-Token'))

    if (paidStatuses.has(job.paymentStatus)) {
      throw new AppError('This booking is already paid', 409, 'JOB_ALREADY_PAID')
    }
    if (!['Uploaded', 'Awaiting Payment', 'Payment Pending'].includes(job.printStatus)) {
      throw new AppError('This booking is not eligible for payment', 409, 'JOB_NOT_ELIGIBLE')
    }

    const settings = await getSettings()
    const amountPaise = calculateJobAmountPaise(job, settings)
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new AppError('The calculated payment amount is invalid', 400, 'INVALID_AMOUNT')
    }

    const existingPending = await Payment.findOne({
      jobId: job._id,
      provider: 'RAZORPAY',
      status: 'pending',
    })

    if (
      existingPending &&
      existingPending.razorpayOrderId &&
      Number(existingPending.amount) === amountPaise &&
      job.razorpayOrderId === existingPending.razorpayOrderId &&
      job.paymentStatus === 'PENDING'
    ) {
      return res.status(200).json({
        success: true,
        duplicate: true,
        data: {
          bookingId: job.jobId,
          orderId: existingPending.razorpayOrderId,
          amount: amountPaise,
          amountInr: paiseToRupees(amountPaise),
          currency: 'INR',
          keyId,
          testMode: true,
        },
      })
    }

    if (existingPending) {
      existingPending.status = 'expired'
      existingPending.verificationStatus = 'cancelled'
      existingPending.failureReason = 'Superseded by retry or updated print settings'
      await existingPending.save()
    }

    let order
    try {
      order = await razorpayService.createRazorpayOrder({
        amountPaise,
        currency: 'INR',
        receipt: job.jobId,
        notes: {
          bookingId: job.jobId,
          mode: 'test',
        },
      })
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError(
        error?.error?.description || error?.message || 'Could not create Razorpay order. Try again.',
        502,
        'RAZORPAY_ORDER_FAILED',
      )
    }

    if (!order?.id) {
      throw new AppError('Razorpay did not return a valid order ID', 502, 'RAZORPAY_INVALID_ORDER')
    }

    const session = await mongoose.startSession()
    try {
      await session.withTransaction(async () => {
        const reservedJob = await PrintJob.findOneAndUpdate(
          {
            _id: job._id,
            paymentStatus: { $nin: ['PAID', 'verified'] },
            printStatus: { $in: ['Uploaded', 'Awaiting Payment', 'Payment Pending'] },
          },
          {
            $set: {
              paymentStatus: 'PENDING',
              paymentProvider: 'RAZORPAY',
              razorpayOrderId: order.id,
              paymentAmount: amountPaise,
              paymentCurrency: 'INR',
              pricePerPage: settings.pricePerPage,
              totalPrice: paiseToRupees(amountPaise),
              printStatus: 'Payment Pending',
            },
            $push: {
              statusAudit: {
                from: job.printStatus,
                to: 'Payment Pending',
                actor: 'system',
                reason: `Razorpay Test order ${order.id} created`,
              },
            },
          },
          { returnDocument: 'after', session },
        )
        if (!reservedJob) {
          throw new AppError('Booking is already paid or no longer eligible', 409, 'PAYMENT_ATTEMPT_CONFLICT')
        }

        await Payment.create([{
          jobId: job._id,
          provider: 'RAZORPAY',
          merchantOrderId: order.id,
          razorpayOrderId: order.id,
          amount: amountPaise,
          currency: 'INR',
          status: 'pending',
          verificationStatus: 'pending',
          verification: {
            mode: 'razorpay_test',
            createdAt: new Date(),
          },
        }], { session })
      })
    } finally {
      await session.endSession()
    }

    return res.status(201).json({
      success: true,
      duplicate: false,
      data: {
        bookingId: job.jobId,
        orderId: order.id,
        amount: amountPaise,
        amountInr: paiseToRupees(amountPaise),
        currency: 'INR',
        keyId,
        testMode: true,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function applyVerifiedRazorpayPayment({
  job,
  payment,
  razorpayOrderId,
  razorpayPaymentId,
  amountPaise,
  paymentDetails,
  signatureVerified,
  webhookMetadata,
  sourceLabel,
}) {
  const session = await mongoose.startSession()
  let result
  try {
    await session.withTransaction(async () => {
      const currentJob = await PrintJob.findById(job._id).session(session)
      const currentPayment = await Payment.findById(payment._id).session(session)
      if (!currentJob || !currentPayment) {
        throw new AppError('Booking or payment record no longer exists', 404, 'PAYMENT_NOT_FOUND')
      }

      if (webhookMetadata) {
        const existingEventIds = currentPayment.webhook?.processedEventIds || []
        const nextEventIds = webhookMetadata.eventId && !existingEventIds.includes(webhookMetadata.eventId)
          ? [...existingEventIds.slice(-49), webhookMetadata.eventId]
          : existingEventIds
        currentPayment.webhook = {
          ...(currentPayment.webhook?.toObject?.() || currentPayment.webhook || {}),
          processed: true,
          processedAt: new Date(),
          deliveryCount: (currentPayment.webhook?.deliveryCount || 0) + 1,
          lastOrderId: razorpayOrderId,
          lastReceivedAt: new Date(),
          processedEventIds: nextEventIds,
        }
      }

      if (paidStatuses.has(currentJob.paymentStatus)) {
        if (webhookMetadata) await currentPayment.save({ session })
        result = { job: currentJob, payment: currentPayment, duplicate: true }
        return
      }

      const now = new Date()
      const previousPrintStatus = currentJob.printStatus
      const nextPrintStatus = preQueueStates.includes(previousPrintStatus) ? 'QUEUED' : previousPrintStatus

      currentJob.paymentStatus = 'PAID'
      currentJob.paymentProvider = 'RAZORPAY'
      currentJob.razorpayOrderId = razorpayOrderId
      currentJob.razorpayPaymentId = razorpayPaymentId
      currentJob.paymentAmount = amountPaise
      currentJob.paymentCurrency = 'INR'
      currentJob.paymentVerifiedAt = now
      currentJob.totalPrice = paiseToRupees(amountPaise)
      currentJob.printStatus = nextPrintStatus

      if (nextPrintStatus !== previousPrintStatus) {
        currentJob.statusAudit.push({
          from: previousPrintStatus,
          to: nextPrintStatus,
          actor: 'system',
          reason: sourceLabel || `Razorpay Test payment ${razorpayPaymentId} verified and captured`,
        })
      }

      currentPayment.status = 'verified'
      currentPayment.verificationStatus = 'verified'
      currentPayment.transactionId = razorpayPaymentId
      currentPayment.razorpayPaymentId = razorpayPaymentId
      if (signatureVerified) currentPayment.razorpaySignatureVerified = true
      currentPayment.failureReason = null
      currentPayment.verifiedAt = currentPayment.verifiedAt || now
      currentPayment.verification = {
        ...(currentPayment.verification || {}),
        mode: 'razorpay_test',
        status: paymentDetails?.status || 'captured',
        method: paymentDetails?.method || null,
        authoritativeAmount: amountPaise,
        currency: 'INR',
        checkedAt: now,
      }

      await currentJob.save({ session })
      await currentPayment.save({ session })
      result = { job: currentJob, payment: currentPayment, duplicate: false }
    })
    return result
  } finally {
    await session.endSession()
  }
}

async function verifyPayment(req, res, next) {
  try {
    const {
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: razorpayPaymentId,
      razorpay_signature: razorpaySignature,
      bookingId,
    } = req.body || {}

    if (
      typeof bookingId !== 'string' || !bookingId.trim() ||
      typeof razorpayOrderId !== 'string' || !razorpayOrderId.trim() ||
      typeof razorpayPaymentId !== 'string' || !razorpayPaymentId.trim() ||
      typeof razorpaySignature !== 'string' || !razorpaySignature.trim()
    ) {
      throw new AppError(
        'bookingId, razorpay_order_id, razorpay_payment_id, and razorpay_signature are required',
        400,
        'INVALID_REQUEST',
      )
    }
    ensureDatabase()
    razorpayService.getRazorpayConfig()

    const job = await findAuthorizedJob(bookingId.trim(), req.header('X-Job-Token'))
    const payment = await Payment.findOne({
      jobId: job._id,
      razorpayOrderId: razorpayOrderId.trim(),
    })

    if (!payment || (job.razorpayOrderId && job.razorpayOrderId !== razorpayOrderId.trim())) {
      throw new AppError('Razorpay order ID does not match this booking', 400, 'ORDER_MISMATCH')
    }

    if (paidStatuses.has(job.paymentStatus)) {
      if (job.razorpayPaymentId === razorpayPaymentId.trim() || payment.razorpayPaymentId === razorpayPaymentId.trim()) {
        return res.status(200).json({
          success: true,
          duplicate: true,
          data: {
            bookingId: job.jobId,
            paymentStatus: 'PAID',
            printStatus: job.printStatus,
            razorpayOrderId: job.razorpayOrderId,
            razorpayPaymentId: job.razorpayPaymentId,
            amount: paiseToRupees(job.paymentAmount || payment.amount),
            paymentAmount: job.paymentAmount || payment.amount,
            paymentCurrency: job.paymentCurrency || 'INR',
            paymentVerifiedAt: job.paymentVerifiedAt,
          },
        })
      }
      throw new AppError('This booking is already paid', 409, 'JOB_ALREADY_PAID')
    }

    const validSignature = razorpayService.verifyPaymentSignature({
      orderId: razorpayOrderId.trim(),
      paymentId: razorpayPaymentId.trim(),
      signature: razorpaySignature.trim(),
    })

    if (!validSignature) {
      payment.verificationStatus = 'invalid_callback'
      payment.failureReason = 'Invalid Razorpay signature'
      await payment.save()
      throw new AppError('Payment signature verification failed', 400, 'INVALID_PAYMENT_SIGNATURE')
    }

    let rzpPayment
    try {
      rzpPayment = await razorpayService.fetchRazorpayPayment(razorpayPaymentId.trim())
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError(
        error?.error?.description || 'Could not verify payment status with Razorpay',
        502,
        'RAZORPAY_VERIFICATION_FAILED',
      )
    }

    if (rzpPayment?.order_id !== razorpayOrderId.trim()) {
      throw new AppError('Razorpay payment does not belong to the booking order', 400, 'ORDER_MISMATCH')
    }

    const expectedAmountPaise = Number(payment.amount)
    if (
      Number(rzpPayment?.amount) !== expectedAmountPaise ||
      String(rzpPayment?.currency || '').toUpperCase() !== 'INR'
    ) {
      payment.verificationStatus = 'amount_mismatch'
      payment.failureReason = `Amount/currency mismatch: expected ${expectedAmountPaise} INR`
      await payment.save()
      throw new AppError('Payment amount or currency does not match the booking total', 400, 'AMOUNT_MISMATCH')
    }

    if (rzpPayment?.status !== 'captured') {
      if (rzpPayment?.status === 'failed') {
        payment.status = 'failed'
        payment.verificationStatus = 'failed'
        payment.razorpayPaymentId = razorpayPaymentId.trim()
        payment.failureReason = rzpPayment.error_description || 'Payment failed'
        await payment.save()
        await PrintJob.updateOne(
          { _id: job._id, paymentStatus: { $nin: ['PAID', 'verified'] } },
          { $set: { paymentStatus: 'FAILED', razorpayPaymentId: razorpayPaymentId.trim() } },
        )
      }
      throw new AppError(
        `Payment is not captured (current status: ${rzpPayment?.status || 'unknown'})`,
        400,
        'PAYMENT_NOT_CAPTURED',
      )
    }

    const updated = await applyVerifiedRazorpayPayment({
      job,
      payment,
      razorpayOrderId: razorpayOrderId.trim(),
      razorpayPaymentId: razorpayPaymentId.trim(),
      amountPaise: expectedAmountPaise,
      paymentDetails: rzpPayment,
      signatureVerified: true,
      sourceLabel: 'Razorpay Test Mode payment verified and captured',
    })

    return res.status(200).json({
      success: true,
      duplicate: updated.duplicate,
      data: {
        bookingId: updated.job.jobId,
        paymentStatus: updated.job.paymentStatus,
        printStatus: updated.job.printStatus,
        razorpayOrderId: updated.job.razorpayOrderId,
        razorpayPaymentId: updated.job.razorpayPaymentId,
        amount: paiseToRupees(updated.job.paymentAmount || expectedAmountPaise),
        paymentAmount: updated.job.paymentAmount || expectedAmountPaise,
        paymentCurrency: updated.job.paymentCurrency || 'INR',
        paymentVerifiedAt: updated.job.paymentVerifiedAt,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function handleWebhook(req, res, next) {
  try {
    ensureDatabase()
    const rawBody = req.body instanceof Buffer
      ? req.body
      : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}), 'utf8')
    const signature = req.header('x-razorpay-signature')
    razorpayService.verifyWebhookSignature(rawBody, signature)

    let payload
    try {
      payload = JSON.parse(rawBody.toString('utf8'))
    } catch {
      throw new AppError('Malformed Razorpay webhook JSON', 400, 'INVALID_WEBHOOK_PAYLOAD')
    }

    const event = payload?.event
    const eventId = req.header('x-razorpay-event-id') || null
    if (!['payment.captured', 'payment.failed'].includes(event)) {
      return res.json({ success: true, ignored: true, event })
    }

    const paymentEntity = payload?.payload?.payment?.entity
    const razorpayOrderId = paymentEntity?.order_id
    const razorpayPaymentId = paymentEntity?.id
    if (!razorpayOrderId || !razorpayPaymentId) {
      throw new AppError('Webhook payload is missing order_id or payment id', 400, 'INVALID_WEBHOOK_PAYLOAD')
    }

    const payment = await Payment.findOne({ razorpayOrderId })
    if (!payment) {
      throw new AppError('Unknown Razorpay order ID', 404, 'PAYMENT_NOT_FOUND')
    }
    const job = await PrintJob.findById(payment.jobId)
    if (!job) {
      throw new AppError('Associated booking not found', 404, 'JOB_NOT_FOUND')
    }

    if (eventId && payment.webhook?.processedEventIds?.includes(eventId)) {
      return res.json({ success: true, duplicate: true, event })
    }

    if (event === 'payment.captured') {
      if (paymentEntity.status !== 'captured') {
        throw new AppError('Webhook payment.captured status is not captured', 400, 'INVALID_WEBHOOK_PAYLOAD')
      }
      if (
        Number(paymentEntity.amount) !== Number(payment.amount) ||
        String(paymentEntity.currency || '').toUpperCase() !== 'INR'
      ) {
        payment.verificationStatus = 'amount_mismatch'
        payment.failureReason = 'Webhook amount/currency mismatch'
        await payment.save()
        throw new AppError('Webhook payment amount does not match booking total', 400, 'AMOUNT_MISMATCH')
      }

      const result = await applyVerifiedRazorpayPayment({
        job,
        payment,
        razorpayOrderId,
        razorpayPaymentId,
        amountPaise: Number(payment.amount),
        paymentDetails: paymentEntity,
        signatureVerified: false,
        webhookMetadata: { eventId },
        sourceLabel: `Razorpay webhook payment.captured (${razorpayPaymentId})`,
      })
      return res.json({ success: true, duplicate: result.duplicate, event })
    }

    // event === 'payment.failed'
    const session = await mongoose.startSession()
    try {
      await session.withTransaction(async () => {
        const currentJob = await PrintJob.findById(job._id).session(session)
        const currentPayment = await Payment.findById(payment._id).session(session)
        if (!currentJob || !currentPayment) return

        const existingIds = currentPayment.webhook?.processedEventIds || []
        const nextIds = eventId && !existingIds.includes(eventId)
          ? [...existingIds.slice(-49), eventId]
          : existingIds
        currentPayment.webhook = {
          ...(currentPayment.webhook?.toObject?.() || currentPayment.webhook || {}),
          processed: true,
          processedAt: new Date(),
          deliveryCount: (currentPayment.webhook?.deliveryCount || 0) + 1,
          lastOrderId: razorpayOrderId,
          lastReceivedAt: new Date(),
          processedEventIds: nextIds,
        }

        if (paidStatuses.has(currentJob.paymentStatus) || currentPayment.status === 'verified') {
          await currentPayment.save({ session })
          return
        }

        const reason = paymentEntity.error_description || paymentEntity.error_reason || 'Razorpay payment failed'
        currentPayment.status = 'failed'
        currentPayment.verificationStatus = 'failed'
        currentPayment.razorpayPaymentId = razorpayPaymentId
        currentPayment.transactionId = razorpayPaymentId
        currentPayment.failureReason = String(reason).slice(0, 500)

        const previousPrintStatus = currentJob.printStatus
        currentJob.paymentStatus = 'FAILED'
        currentJob.razorpayPaymentId = razorpayPaymentId
        if (prePaymentStates.includes(previousPrintStatus)) {
          currentJob.printStatus = 'Awaiting Payment'
        }
        currentJob.statusAudit.push({
          from: previousPrintStatus,
          to: currentJob.printStatus,
          actor: 'system',
          reason: `Razorpay webhook payment.failed: ${currentPayment.failureReason}`,
        })

        await currentPayment.save({ session })
        await currentJob.save({ session })
      })
    } finally {
      await session.endSession()
    }

    return res.json({ success: true, received: true, event })
  } catch (error) {
    next(error)
  }
}

async function getPaymentStatus(req, res, next) {
  try {
    ensureDatabase()
    const { merchantOrderId } = req.params
    if (!merchantOrderId) throw new AppError('Order ID is required', 400, 'INVALID_REQUEST')

    const payment = await Payment.findOne({
      $or: [{ razorpayOrderId: merchantOrderId }, { merchantOrderId }],
    })
    if (!payment) throw new AppError('Payment order not found', 404, 'PAYMENT_NOT_FOUND')

    const associatedJob = await PrintJob.findById(payment.jobId).select('jobId paymentStatus printStatus razorpayPaymentId paymentVerifiedAt')
    if (!associatedJob) throw new AppError('Associated booking not found', 404, 'JOB_NOT_FOUND')
    await findAuthorizedJob(associatedJob.jobId, req.header('X-Job-Token'))

    res.json({
      success: true,
      data: {
        bookingId: associatedJob.jobId,
        orderId: payment.razorpayOrderId || payment.merchantOrderId,
        razorpayPaymentId: associatedJob.razorpayPaymentId || payment.razorpayPaymentId || null,
        amount: paiseToRupees(payment.amount),
        paymentAmount: payment.amount,
        currency: payment.currency,
        paymentStatus: associatedJob.paymentStatus,
        printStatus: associatedJob.printStatus,
        status: payment.status,
        verificationStatus: payment.verificationStatus,
        paymentVerifiedAt: associatedJob.paymentVerifiedAt || payment.verifiedAt || null,
      },
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  createOrder,
  verifyPayment,
  handleWebhook,
  getPaymentStatus,
  getPaymentJobState,
  calculateJobAmountPaise,
}
