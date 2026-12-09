const crypto = require('crypto')
const mongoose = require('mongoose')
const PrintJob = require('../models/PrintJob')
const Payment = require('../models/Payment')
const AppError = require('../utils/AppError')
const { getSettings } = require('../services/settingsService')
const {
  createCheckoutOrder,
  getCheckoutOrderStatus,
  validateCheckoutCallback,
} = require('../services/phonePeService')

const preQueueStates = ['Uploaded', 'Awaiting Payment', 'Payment Pending', 'Payment Verified', 'Waiting in Queue']
const prePaymentStates = ['Awaiting Payment', 'Payment Pending', 'Uploaded']

function ensureDatabase() {
  if (mongoose.connection.readyState !== 1) {
    throw new AppError('Database is unavailable.', 503, 'DATABASE_UNAVAILABLE')
  }
}

async function findAuthorizedJob(jobId, accessToken) {
  if (!accessToken) throw new AppError('Job access token required', 401, 'UNAUTHORIZED')
  const hash = crypto.createHash('sha256').update(accessToken).digest('hex')
  const job = await PrintJob.findOne({ jobId }).select('+accessTokenHash')
  if (!job || job.accessTokenHash !== hash) {
    throw new AppError('Job not found or access denied', 404, 'JOB_ACCESS_DENIED')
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
    ? Math.ceil(job.selectedPages.length * job.copies / 2)
    : job.selectedPages.length * job.copies
  return rupeesToPaise(printedUnits * settings.pricePerPage)
}

function normalizePhonePeState(state) {
  const value = String(state || '').toUpperCase()
  if (value === 'COMPLETED' || value === 'SUCCESS' || value === 'SUCCEEDED') return 'verified'
  if (value === 'FAILED' || value === 'FAILURE') return 'failed'
  if (value === 'CANCELLED' || value === 'CANCELED') return 'cancelled'
  if (value === 'EXPIRED') return 'expired'
  return 'pending'
}

function isDemoPaymentEnabled() {
  return process.env.NODE_ENV !== 'production' &&
    String(process.env.DEMO_PAYMENT_ENABLED || 'true').toLowerCase() !== 'false'
}

function getPaymentJobState(printStatus, paymentStatus, normalizedStatus) {
  if (paymentStatus === 'verified' && normalizedStatus !== 'verified') {
    return { paymentStatus, printStatus }
  }
  if (normalizedStatus === 'verified') {
    return {
      paymentStatus: 'verified',
      printStatus: preQueueStates.includes(printStatus) ? 'QUEUED' : printStatus,
    }
  }
  const nextPrintStatus = prePaymentStates.includes(printStatus)
    ? normalizedStatus === 'pending' ? 'Payment Pending' : 'Awaiting Payment'
    : printStatus
  return { paymentStatus: normalizedStatus, printStatus: nextPrintStatus }
}

async function applyAuthoritativeStatus(payment, status, verification, transactionId, webhookMetadata) {
  const normalized = normalizePhonePeState(status)
  const session = await mongoose.startSession()
  let result
  try {
    await session.withTransaction(async () => {
      const currentPayment = await Payment.findById(payment._id).session(session)
      if (!currentPayment) throw new AppError('Payment order not found', 404, 'PAYMENT_NOT_FOUND')
      const job = await PrintJob.findById(currentPayment.jobId).session(session)
      if (!job) throw new AppError('The associated print job no longer exists', 404, 'JOB_NOT_FOUND')

      if (webhookMetadata) {
        currentPayment.webhook = {
          ...(currentPayment.webhook?.toObject?.() || currentPayment.webhook || {}),
          ...webhookMetadata,
          deliveryCount: (currentPayment.webhook?.deliveryCount || 0) + 1,
          processed: true,
          processedAt: new Date(),
        }
      }

      if (currentPayment.status === 'verified' && normalized !== 'verified') {
        if (webhookMetadata) await currentPayment.save({ session })
        result = { payment: currentPayment, job }
        return
      }

      if (currentPayment.status !== 'verified') {
        currentPayment.status = normalized
        currentPayment.verificationStatus = normalized === 'verified'
          ? 'verified'
          : normalized === 'failed'
            ? 'failed'
            : normalized === 'cancelled'
              ? 'cancelled'
              : normalized === 'expired'
                ? 'failed'
                : 'pending'
        currentPayment.verification = verification
        if (transactionId) currentPayment.transactionId = transactionId
        if (normalized === 'verified' && !currentPayment.verifiedAt) currentPayment.verifiedAt = new Date()
      } else if (transactionId && !currentPayment.transactionId) {
        currentPayment.transactionId = transactionId
      }

      const previousPrintStatus = job.printStatus
      const nextState = getPaymentJobState(job.printStatus, currentPayment.status, normalized)
      job.paymentStatus = nextState.paymentStatus
      job.printStatus = nextState.printStatus

      if (job.printStatus !== previousPrintStatus) {
        job.statusAudit.push({
          from: previousPrintStatus,
          to: job.printStatus,
          actor: 'system',
          reason: normalized === 'verified'
            ? 'Authoritative PhonePe verification confirmed'
            : `Authoritative PhonePe status: ${normalized}`,
        })
      }
      await currentPayment.save({ session })
      await job.save({ session })
      result = { payment: currentPayment, job }
    })
    return result
  } finally {
    await session.endSession()
  }
}

async function createPayment(req, res, next) {
  try {
    const { jobId } = req.body
    if (!jobId) throw new AppError('jobId is required', 400, 'INVALID_REQUEST')
    ensureDatabase()

    const accessToken = req.header('X-Job-Token')
    const job = await findAuthorizedJob(jobId, accessToken)
    if (job.paymentStatus === 'verified') {
      throw new AppError('This job is already paid', 409, 'JOB_ALREADY_PAID')
    }
    if (!['Uploaded', 'Awaiting Payment', 'Payment Pending'].includes(job.printStatus)) {
      throw new AppError('This job is not eligible for payment', 409, 'JOB_NOT_ELIGIBLE')
    }

    const existing = await Payment.findOne({
      jobId: job._id,
      status: { $in: ['pending', 'unpaid'] },
    }).select('+checkoutUrl')
    if (existing) {
      if (!existing.checkoutUrl) {
        throw new AppError(
          'A payment order is still being reconciled. Please contact the librarian before retrying.',
          409,
          'PAYMENT_ORDER_PENDING',
        )
      }
      return res.json({
        success: true,
        data: {
          merchantOrderId: existing.merchantOrderId,
          amount: paiseToRupees(existing.amount),
          currency: existing.currency,
          status: existing.status,
          checkoutUrl: existing.checkoutUrl,
        },
        duplicate: true,
      })
    }

    const settings = await getSettings()
    const amountPaise = calculateJobAmountPaise(job, settings)
    if (amountPaise <= 0) throw new AppError('The calculated payment amount is invalid', 400, 'INVALID_AMOUNT')

    const merchantOrderId = `EWP-${crypto.randomUUID().replace(/-/g, '').toUpperCase()}`
    if (isDemoPaymentEnabled()) {
      const transactionId = `DEMO-${crypto.randomBytes(8).toString('hex').toUpperCase()}`
      const session = await mongoose.startSession()
      try {
        await session.withTransaction(async () => {
          const reservation = await PrintJob.updateOne(
            {
              _id: job._id,
              paymentStatus: { $in: ['unpaid', 'failed', 'cancelled', 'expired'] },
              printStatus: { $in: ['Uploaded', 'Awaiting Payment', 'Payment Pending'] },
            },
            {
              $set: {
                paymentStatus: 'verified',
                printStatus: 'QUEUED',
                pricePerPage: settings.pricePerPage,
                totalPrice: paiseToRupees(amountPaise),
              },
              $push: {
                statusAudit: {
                  from: job.printStatus,
                  to: 'QUEUED',
                  actor: 'system',
                  reason: 'Developer demo payment simulated successfully',
                },
              },
            },
            { session },
          )
          if (reservation.matchedCount !== 1) {
            throw new AppError('This job already has a payment attempt or is no longer eligible', 409, 'PAYMENT_ATTEMPT_CONFLICT')
          }
          await Payment.create([{
            jobId: job._id,
            merchantOrderId,
            transactionId,
            amount: amountPaise,
            currency: 'INR',
            status: 'simulated',
            verificationStatus: 'simulated',
            verifiedAt: new Date(),
            verification: {
              mode: 'demo',
              simulated: true,
              checkedAt: new Date(),
            },
          }], { session })
        })
      } finally {
        await session.endSession()
      }

      const frontendBase = process.env.PHONEPE_REDIRECT_URL || 'http://localhost:5173/payment-result'
      const checkoutUrl = `${frontendBase}${frontendBase.includes('?') ? '&' : '?'}merchantOrderId=${encodeURIComponent(merchantOrderId)}&jobId=${encodeURIComponent(job.jobId)}&demo=success`
      return res.status(201).json({
        success: true,
        data: {
          merchantOrderId,
          amount: paiseToRupees(amountPaise),
          currency: 'INR',
          status: 'verified',
          verificationStatus: 'simulated',
          checkoutUrl,
          demo: true,
        },
        duplicate: false,
      })
    }

    const redirectBase = process.env.PHONEPE_REDIRECT_URL || 'http://localhost:5173/payment-result'
    const separator = redirectBase.includes('?') ? '&' : '?'
    const redirectUrl = `${redirectBase}${separator}merchantOrderId=${encodeURIComponent(merchantOrderId)}&jobId=${encodeURIComponent(job.jobId)}`

    const session = await mongoose.startSession()
    let payment
    try {
      await session.withTransaction(async () => {
        const reservedJob = await PrintJob.findOneAndUpdate(
          {
            _id: job._id,
            paymentStatus: { $in: ['unpaid', 'failed', 'cancelled', 'expired'] },
            printStatus: job.printStatus,
          },
          {
            $set: {
              paymentStatus: 'pending',
              printStatus: 'Payment Pending',
              pricePerPage: settings.pricePerPage,
              totalPrice: paiseToRupees(amountPaise),
            },
            $push: {
              statusAudit: {
                from: job.printStatus,
                to: 'Payment Pending',
                actor: 'system',
                reason: 'Payment order reserved before contacting PhonePe',
              },
            },
          },
          { returnDocument: 'after', session },
        )
        if (!reservedJob) {
          throw new AppError('This job already has a payment attempt or is no longer eligible', 409, 'PAYMENT_ATTEMPT_CONFLICT')
        }

        payment = new Payment({
          jobId: job._id,
          merchantOrderId,
          amount: amountPaise,
          currency: 'INR',
          status: 'pending',
          verificationStatus: 'pending',
        })
        await payment.save({ session })
      })
    } finally {
      await session.endSession()
    }

    let phonePeResponse
    try {
      phonePeResponse = await createCheckoutOrder({ merchantOrderId, amountPaise, redirectUrl })
      if (!phonePeResponse?.redirectUrl) {
        throw new AppError('PhonePe did not return a checkout URL', 502, 'PHONEPE_INVALID_ORDER_RESPONSE')
      }
    } catch (error) {
      if (['PHONEPE_NOT_CONFIGURED', 'PHONEPE_CONFIG_INVALID'].includes(error.code)) {
        const rollbackSession = await mongoose.startSession()
        try {
          await rollbackSession.withTransaction(async () => {
            await Payment.updateOne(
              { _id: payment._id, status: 'pending' },
              {
                $set: {
                  status: 'failed',
                  verificationStatus: 'failed',
                  verification: { configurationError: error.code },
                },
              },
              { session: rollbackSession },
            )
            await PrintJob.updateOne(
              { _id: job._id, paymentStatus: 'pending', printStatus: 'Payment Pending' },
              {
                $set: { paymentStatus: 'failed', printStatus: 'Awaiting Payment' },
                $push: {
                  statusAudit: {
                    from: 'Payment Pending',
                    to: 'Awaiting Payment',
                    actor: 'system',
                    reason: 'Payment provider credentials are not configured',
                  },
                },
              },
              { session: rollbackSession },
            )
          })
        } finally {
          await rollbackSession.endSession()
        }
        throw error
      }
      if (error instanceof AppError) throw error
      throw new AppError(
        'PhonePe could not confirm order creation. Do not retry until the librarian checks the payment record.',
        503,
        'PAYMENT_ORDER_UNCONFIRMED',
      )
    }

    await Payment.findByIdAndUpdate(payment._id, {
      $set: {
        verification: {
          providerOrderId: phonePeResponse.orderId,
          state: phonePeResponse.state,
          expireAt: phonePeResponse.expireAt,
        },
        checkoutUrl: phonePeResponse.redirectUrl,
      },
    })

    res.status(201).json({
      success: true,
      data: {
        merchantOrderId,
        amount: paiseToRupees(amountPaise),
        currency: 'INR',
        status: 'pending',
        checkoutUrl: phonePeResponse.redirectUrl,
      },
      duplicate: false,
    })
  } catch (error) {
    next(error)
  }
}

async function getPaymentStatus(req, res, next) {
  try {
    ensureDatabase()
    const { merchantOrderId } = req.params
    if (!merchantOrderId) throw new AppError('Merchant order ID is required', 400, 'INVALID_REQUEST')

    const payment = await Payment.findOne({ merchantOrderId }).select('+checkoutUrl')
    if (!payment) throw new AppError('Payment order not found', 404, 'PAYMENT_NOT_FOUND')

    const accessToken = req.header('X-Job-Token')
    const associatedJob = await PrintJob.findById(payment.jobId).select('jobId')
    if (!associatedJob) throw new AppError('Associated print job not found', 404, 'JOB_NOT_FOUND')
    await findAuthorizedJob(associatedJob.jobId, accessToken)

    if (isDemoPaymentEnabled() && payment.verification?.mode === 'demo') {
      return res.json({
        success: true,
        data: {
          merchantOrderId,
          transactionId: payment.transactionId || null,
          amount: paiseToRupees(payment.amount),
          currency: payment.currency,
          status: 'verified',
          verificationStatus: 'simulated',
          demo: true,
        },
      })
    }

    const phonePeStatus = await getCheckoutOrderStatus(merchantOrderId)
    if (typeof phonePeStatus.orderId !== 'string' || !phonePeStatus.orderId) {
      throw new AppError('PhonePe returned an invalid provider order ID', 502, 'PROVIDER_ORDER_MISMATCH')
    }
    const expectedProviderOrderId = payment.verification?.providerOrderId
    if (expectedProviderOrderId && phonePeStatus.orderId !== expectedProviderOrderId) {
      throw new AppError('PhonePe returned a different provider order ID', 502, 'PROVIDER_ORDER_MISMATCH')
    }
    if (phonePeStatus.merchantOrderId && phonePeStatus.merchantOrderId !== merchantOrderId) {
      throw new AppError('PhonePe returned an incorrect merchant order ID', 502, 'MERCHANT_ORDER_MISMATCH')
    }
    if (Number(phonePeStatus.amount) !== Number(payment.amount)) {
      payment.verificationStatus = 'amount_mismatch'
      payment.verification = {
        ...(payment.verification || {}),
        authoritativeAmount: phonePeStatus.amount,
        mismatch: true,
        checkedAt: new Date(),
      }
      await payment.save()
      throw new AppError('PhonePe payment amount does not match the print job amount', 502, 'AMOUNT_MISMATCH')
    }

    const details = Array.isArray(phonePeStatus.paymentDetails) ? phonePeStatus.paymentDetails : []
    const transactionId = details.find((detail) => detail?.transactionId)?.transactionId
    const updated = await applyAuthoritativeStatus(payment, phonePeStatus.state, {
      ...(payment.verification || {}),
      authoritativeState: phonePeStatus.state,
      authoritativeAmount: phonePeStatus.amount,
      checkedAt: new Date(),
      providerOrderId: phonePeStatus.orderId,
    }, transactionId)

    res.json({
      success: true,
      data: {
        merchantOrderId,
        transactionId: updated.payment.transactionId || null,
        amount: paiseToRupees(updated.payment.amount),
        currency: updated.payment.currency,
        status: updated.payment.status,
        verificationStatus: updated.payment.verificationStatus,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function handleWebhook(req, res, next) {
  try {
    ensureDatabase()
    const rawBody = req.body instanceof Buffer ? req.body.toString('utf8') : JSON.stringify(req.body)
    const callback = validateCheckoutCallback(req.header('authorization'), rawBody)
    const payload = callback.payload
    const merchantOrderId = payload.merchantOrderId || payload.originalMerchantOrderId

    if (!merchantOrderId) throw new AppError('Webhook has no merchant order ID', 400, 'INVALID_WEBHOOK')
    const payment = await Payment.findOne({ merchantOrderId })
    if (!payment) throw new AppError('Unknown merchant order ID', 404, 'PAYMENT_NOT_FOUND')
    if (payload.orderId && payment.verification?.providerOrderId &&
      payload.orderId !== payment.verification.providerOrderId) {
      throw new AppError('Webhook provider order ID does not match', 400, 'PROVIDER_ORDER_MISMATCH')
    }

    if (Number(payload.amount) !== Number(payment.amount)) {
      payment.verificationStatus = 'amount_mismatch'
      payment.verification = {
        ...(payment.verification || {}),
        webhookAmount: payload.amount,
        mismatch: true,
        receivedAt: new Date(),
      }
      await payment.save()
      throw new AppError('Webhook amount does not match', 400, 'AMOUNT_MISMATCH')
    }

    const details = Array.isArray(payload.paymentDetails) ? payload.paymentDetails : []
    const transactionId = details.find((detail) => detail?.transactionId)?.transactionId

    await applyAuthoritativeStatus(payment, payload.state, {
      ...(payment.verification || {}),
      webhookState: payload.state,
      webhookAmount: payload.amount,
      webhookOrderId: payload.orderId,
      webhookReceivedAt: new Date(),
    }, transactionId, {
      lastOrderId: payload.orderId,
      lastReceivedAt: new Date(),
    })

    res.json({ success: true, received: true })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  createPayment,
  getPaymentStatus,
  handleWebhook,
  getPaymentJobState,
  isDemoPaymentEnabled,
}
