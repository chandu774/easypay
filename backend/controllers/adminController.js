const fs = require('fs/promises')
const path = require('path')
const mongoose = require('mongoose')
const QRCode = require('qrcode')
require('../models/User')
require('../models/Printer')
const PrintJob = require('../models/PrintJob')
const Payment = require('../models/Payment')
const Agent = require('../models/Agent')
const Settings = require('../models/Settings')
const AuditLog = require('../models/AuditLog')
const AppError = require('../utils/AppError')
const { getSettings: getOrCreateSettings } = require('../services/settingsService')

const terminal = ['COMPLETED', 'Completed']
const queueStates = ['PAYMENT_VERIFIED', 'QUEUED', 'CLAIMED', 'DOWNLOADING', 'PROCESSING', 'SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING', 'Waiting in Queue']
const pendingStates = [...queueStates, 'NEEDS_ADMIN_REVIEW', 'Payment Pending']
const jobProjection = 'jobId originalFilename user numberOfPages selectedPages copies orientation duplex pricePerPage totalPrice paymentStatus paymentProvider razorpayOrderId razorpayPaymentId paymentAmount paymentCurrency paymentVerifiedAt printStatus queuePosition createdAt updatedAt claimedBy submittedAt completedAt errorDetails cancellationReason statusAudit fileDeletedAt'

function assertDatabase() {
  if (mongoose.connection.readyState !== 1) throw new AppError('Database is unavailable', 503, 'DATABASE_UNAVAILABLE')
}

function parseDate(value, label) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new AppError(`Invalid ${label} date`, 400, 'INVALID_DATE')
  if (label === 'to' && /^\d{4}-\d{2}-\d{2}$/.test(String(value))) date.setHours(23, 59, 59, 999)
  return date
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function pagination(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1)
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 25))
  return { page, limit, skip: (page - 1) * limit }
}

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

function sendCsv(res, filename, headers, rows) {
  const body = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.send(`\uFEFF${body}`)
}

async function dashboard(req, res, next) {
  try {
    assertDatabase()
    const now = new Date()
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const [
      jobCounts,
      verifiedRevenue,
      todayRevenue,
      weekRevenue,
      monthRevenue,
      periodJobCounts,
      weekJobs,
      monthJobs,
      pagesPrinted,
      queueLength,
      agents,
      queuePaused,
      reviewCount,
      demoStats,
    ] = await Promise.all([
      PrintJob.aggregate([
        { $group: {
          _id: null,
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $in: ['$printStatus', terminal] }, 1, 0] } },
          pending: { $sum: { $cond: [{ $in: ['$printStatus', pendingStates] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $in: ['$printStatus', ['FAILED', 'Failed']] }, 1, 0] } },
        } },
      ]),
      Payment.aggregate([
        { $match: { status: 'verified', verificationStatus: 'verified', 'verification.mode': { $ne: 'demo' } } },
        { $group: { _id: null, amountPaise: { $sum: '$amount' } } },
      ]),
      Payment.aggregate([
        { $match: { status: 'verified', verificationStatus: 'verified', 'verification.mode': { $ne: 'demo' }, verifiedAt: { $gte: todayStart } } },
        { $group: { _id: null, amountPaise: { $sum: '$amount' } } },
      ]),
      Payment.aggregate([
        { $match: { status: 'verified', verificationStatus: 'verified', 'verification.mode': { $ne: 'demo' }, verifiedAt: { $gte: new Date(now.getTime() - 7 * 86400000) } } },
        { $group: { _id: null, amountPaise: { $sum: '$amount' } } },
      ]),
      Payment.aggregate([
        { $match: { status: 'verified', verificationStatus: 'verified', 'verification.mode': { $ne: 'demo' }, verifiedAt: { $gte: new Date(now.getFullYear(), now.getMonth(), 1) } } },
        { $group: { _id: null, amountPaise: { $sum: '$amount' } } },
      ]),
      PrintJob.countDocuments({ createdAt: { $gte: todayStart } }),
      PrintJob.countDocuments({ createdAt: { $gte: new Date(now.getTime() - 7 * 86400000) } }),
      PrintJob.countDocuments({ createdAt: { $gte: new Date(now.getFullYear(), now.getMonth(), 1) } }),
      PrintJob.aggregate([
        { $match: { printStatus: { $in: terminal } } },
        { $group: { _id: null, pages: { $sum: { $multiply: [{ $size: { $ifNull: ['$selectedPages', []] } }, { $ifNull: ['$copies', 1] }] } } } },
      ]),
      PrintJob.countDocuments({ printStatus: { $in: queueStates } }),
      Agent.find().select('agentId name status printerName printerStatus lastHeartbeatAt'),
      Settings.findOne().select('queuePaused'),
      PrintJob.countDocuments({ printStatus: 'NEEDS_ADMIN_REVIEW' }),
      Payment.aggregate([
        { $match: { status: 'simulated', verificationStatus: 'simulated' } },
        { $group: { _id: null, amountPaise: { $sum: '$amount' }, count: { $sum: 1 } } },
      ]),
    ])

    const agentFreshMs = 2 * 60 * 1000
    const mappedAgents = agents.map((agent) => ({
      agentId: agent.agentId,
      name: agent.name,
      status: agent.lastHeartbeatAt && now - agent.lastHeartbeatAt < agentFreshMs ? 'online' : 'offline',
      printerName: agent.printerName || null,
      printerStatus: agent.lastHeartbeatAt && now - agent.lastHeartbeatAt < agentFreshMs
        ? agent.printerStatus
        : 'unknown',
      lastHeartbeatAt: agent.lastHeartbeatAt || null,
    }))
    const counts = jobCounts[0] || { total: 0, completed: 0, pending: 0, failed: 0 }

    res.json({
      success: true,
      data: {
        totalJobs: counts.total,
        completedJobs: counts.completed,
        pendingJobs: counts.pending,
        failedJobs: counts.failed,
        verifiedRevenue: (verifiedRevenue[0]?.amountPaise || 0) / 100,
        todayRevenue: (todayRevenue[0]?.amountPaise || 0) / 100,
        weeklyRevenue: (weekRevenue[0]?.amountPaise || 0) / 100,
        monthlyRevenue: (monthRevenue[0]?.amountPaise || 0) / 100,
        demoRevenue: (demoStats[0]?.amountPaise || 0) / 100,
        demoPayments: demoStats[0]?.count || 0,
        dailyJobs: periodJobCounts,
        weeklyJobs: weekJobs,
        monthlyJobs: monthJobs,
        totalPagesPrinted: pagesPrinted[0]?.pages || 0,
        queueLength,
        reviewCount,
        queuePaused: Boolean(queuePaused?.queuePaused),
        agents: mappedAgents,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function listJobs(req, res, next) {
  try {
    assertDatabase()
    const { page, limit, skip } = pagination(req.query)
    const filter = {}
    if (req.query.status) filter.printStatus = req.query.status
    if (req.query.paymentStatus) filter.paymentStatus = req.query.paymentStatus
    const from = parseDate(req.query.from, 'from')
    const to = parseDate(req.query.to, 'to')
    if (from || to) {
      filter.createdAt = {}
      if (from) filter.createdAt.$gte = from
      if (to) filter.createdAt.$lte = to
    }
    if (req.query.search) {
      const regex = new RegExp(escapeRegex(String(req.query.search).slice(0, 100)), 'i')
      filter.$or = [{ jobId: regex }, { originalFilename: regex }]
    }
    const [jobs, total] = await Promise.all([
      PrintJob.find(filter).select(jobProjection).populate('user', 'name email identifier').sort({ createdAt: -1 }).skip(skip).limit(limit),
      PrintJob.countDocuments(filter),
    ])
    res.json({
      success: true,
      data: jobs,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    })
  } catch (error) {
    next(error)
  }
}

async function jobDetails(req, res, next) {
  try {
    assertDatabase()
    const job = await PrintJob.findOne({ jobId: req.params.jobId })
      .select(`${jobProjection} statusAudit`)
      .populate('user', 'name email identifier')
      .populate('printer', 'name status')
    if (!job) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND')
    res.json({ success: true, data: job })
  } catch (error) {
    next(error)
  }
}

async function listPayments(req, res, next) {
  try {
    assertDatabase()
    const { page, limit, skip } = pagination(req.query)
    const filter = {}
    if (req.query.status) filter.status = req.query.status
    if (req.query.verificationStatus) filter.verificationStatus = req.query.verificationStatus
    const from = parseDate(req.query.from, 'from')
    const to = parseDate(req.query.to, 'to')
    if (from || to) {
      filter.createdAt = {}
      if (from) filter.createdAt.$gte = from
      if (to) filter.createdAt.$lte = to
    }
    if (req.query.search) {
      const regex = new RegExp(escapeRegex(String(req.query.search).slice(0, 100)), 'i')
      const relatedJobs = await PrintJob.find({ jobId: regex }).select('_id')
      filter.$or = [{ merchantOrderId: regex }, { transactionId: regex }, { jobId: { $in: relatedJobs.map((job) => job._id) } }]
    }
    const [payments, total] = await Promise.all([
      Payment.find(filter).select('-verification').populate('jobId', 'jobId originalFilename printStatus').sort({ createdAt: -1 }).skip(skip).limit(limit),
      Payment.countDocuments(filter),
    ])
    res.json({
      success: true,
      data: payments.map((payment) => ({
        merchantOrderId: payment.merchantOrderId,
        provider: payment.provider || 'RAZORPAY',
        razorpayOrderId: payment.razorpayOrderId || null,
        razorpayPaymentId: payment.razorpayPaymentId || null,
        transactionId: payment.transactionId || payment.razorpayPaymentId || null,
        job: payment.jobId,
        amount: payment.amount / 100,
        currency: payment.currency,
        status: payment.status,
        verificationStatus: payment.verificationStatus,
        failureReason: payment.failureReason || null,
        verifiedAt: payment.verifiedAt || null,
        createdAt: payment.createdAt,
        updatedAt: payment.updatedAt,
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    })
  } catch (error) {
    next(error)
  }
}

async function paymentDetails(req, res, next) {
  try {
    assertDatabase()
    const payment = await Payment.findOne({ merchantOrderId: req.params.merchantOrderId })
      .populate('jobId', 'jobId originalFilename printStatus paymentStatus')
    if (!payment) throw new AppError('Payment not found', 404, 'PAYMENT_NOT_FOUND')
    res.json({
      success: true,
      data: {
        merchantOrderId: payment.merchantOrderId,
        provider: payment.provider || 'RAZORPAY',
        razorpayOrderId: payment.razorpayOrderId || null,
        razorpayPaymentId: payment.razorpayPaymentId || null,
        transactionId: payment.transactionId || payment.razorpayPaymentId || null,
        job: payment.jobId,
        amount: payment.amount / 100,
        currency: payment.currency,
        status: payment.status,
        verificationStatus: payment.verificationStatus,
        failureReason: payment.failureReason || null,
        verifiedAt: payment.verifiedAt || null,
        verification: payment.verification,
        webhook: payment.webhook,
        createdAt: payment.createdAt,
        updatedAt: payment.updatedAt,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function analytics(req, res, next) {
  try {
    assertDatabase()
    const now = new Date()
    const from = parseDate(req.query.from, 'from') || new Date(now.getTime() - 29 * 86400000)
    const to = parseDate(req.query.to, 'to') || now
    if (to < from || to - from > 366 * 86400000) {
      throw new AppError('Choose a valid date range no longer than 366 days', 400, 'INVALID_DATE_RANGE')
    }

    const [jobsByDay, revenueByDay, statusTotals, activeHours] = await Promise.all([
      PrintJob.aggregate([
        { $match: { createdAt: { $gte: from, $lte: to } } },
        { $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } },
          jobs: { $sum: 1 },
          completed: { $sum: { $cond: [{ $in: ['$printStatus', terminal] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $in: ['$printStatus', ['FAILED', 'Failed']] }, 1, 0] } },
        } },
        { $sort: { _id: 1 } },
      ]),
      Payment.aggregate([
        { $match: { status: 'verified', verificationStatus: 'verified', 'verification.mode': { $ne: 'demo' }, verifiedAt: { $gte: from, $lte: to } } },
        { $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$verifiedAt', timezone: 'Asia/Kolkata' } },
          amountPaise: { $sum: '$amount' },
        } },
        { $sort: { _id: 1 } },
      ]),
      PrintJob.aggregate([
        { $match: { createdAt: { $gte: from, $lte: to } } },
        { $group: { _id: '$printStatus', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      PrintJob.aggregate([
        { $match: { submittedAt: { $gte: from, $lte: to } } },
        { $group: {
          _id: { $hour: { date: '$submittedAt', timezone: 'Asia/Kolkata' } },
          jobs: { $sum: 1 },
        } },
        { $sort: { jobs: -1 } },
        { $limit: 5 },
      ]),
    ])

    res.json({
      success: true,
      data: {
        from,
        to,
        jobsByDay,
        revenueByDay: revenueByDay.map((item) => ({ date: item._id, revenue: item.amountPaise / 100 })),
        statusTotals,
        activeHours: activeHours.map((item) => ({ hour: item._id, jobs: item.jobs })),
      },
    })
  } catch (error) {
    next(error)
  }
}

async function exportCsv(req, res, next) {
  try {
    assertDatabase()
    const from = parseDate(req.query.from, 'from')
    const to = parseDate(req.query.to, 'to')
    const createdAt = {}
    if (from) createdAt.$gte = from
    if (to) createdAt.$lte = to
    const dateFilter = Object.keys(createdAt).length ? { createdAt } : {}

    if (req.params.type === 'jobs') {
      const jobs = await PrintJob.find(dateFilter).select(jobProjection).sort({ createdAt: -1 }).limit(10000).lean()
      return sendCsv(res, 'ewp-jobs.csv',
        ['jobId', 'document', 'pages', 'copies', 'amountINR', 'paymentStatus', 'printStatus', 'createdAt'],
        jobs.map((job) => [job.jobId, job.originalFilename, job.selectedPages.join(';'), job.copies, job.totalPrice, job.paymentStatus, job.printStatus, job.createdAt?.toISOString()]))
    }
    if (req.params.type === 'payments') {
      const payments = await Payment.find(dateFilter).populate('jobId', 'jobId').sort({ createdAt: -1 }).limit(10000).lean()
      return sendCsv(res, 'ewp-payments.csv',
        ['merchantOrderId', 'transactionId', 'jobId', 'amountINR', 'currency', 'status', 'verificationStatus', 'createdAt'],
        payments.map((payment) => [payment.merchantOrderId, payment.transactionId, payment.jobId?.jobId, payment.amount / 100, payment.currency, payment.status, payment.verificationStatus, payment.createdAt?.toISOString()]))
    }
    throw new AppError('CSV type must be jobs or payments', 400, 'INVALID_EXPORT_TYPE')
  } catch (error) {
    next(error)
  }
}

async function getSettings(req, res, next) {
  try {
    assertDatabase()
    const settings = await getOrCreateSettings()
    res.json({ success: true, data: settings })
  } catch (error) {
    next(error)
  }
}

async function updateSettings(req, res, next) {
  try {
    assertDatabase()
    const editable = [
      'pricePerPage', 'pricingUnit', 'maxUploadSizeBytes', 'maxPageCount', 'maxCopies',
      'fileRetentionDays', 'duplexAvailable', 'defaultOrientation',
      'queuePollingIntervalSeconds', 'studentPortalUrl',
    ]
    const inputKeys = Object.keys(req.body || {})
    if (!inputKeys.length || inputKeys.some((key) => !editable.includes(key))) {
      throw new AppError('Provide only supported settings', 400, 'INVALID_SETTINGS')
    }
    const settings = await getOrCreateSettings()
    const before = {}
    const after = {}
    for (const key of inputKeys) {
      const value = req.body[key]
      if (key === 'pricingUnit') {
        if (!['printed_side', 'sheet'].includes(value)) throw new AppError('Pricing unit must be printed_side or sheet', 400, 'INVALID_SETTINGS')
      } else if (key === 'duplexAvailable') {
        if (typeof value !== 'boolean') throw new AppError('Duplex availability must be true or false', 400, 'INVALID_SETTINGS')
        if (value) {
          const agentWithDuplex = await Agent.exists({
            'capabilities.duplex': true,
            printerStatus: 'online',
            lastHeartbeatAt: { $gte: new Date(Date.now() - 2 * 60 * 1000) },
          })
          if (!agentWithDuplex) throw new AppError('Duplex cannot be enabled until the online print agent confirms driver support', 409, 'DUPLEX_NOT_CONFIRMED')
        }
      } else if (key === 'defaultOrientation') {
        if (!['preserve', 'portrait', 'landscape'].includes(value)) throw new AppError('Invalid default orientation', 400, 'INVALID_SETTINGS')
      } else if (key === 'studentPortalUrl') {
        let url
        try { url = new URL(value) } catch { throw new AppError('Student portal URL must be a valid URL', 400, 'INVALID_SETTINGS') }
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || /\/admin(?:\/|$)/i.test(url.pathname)) {
          throw new AppError('QR destination must be a public student-facing HTTP(S) URL', 400, 'INVALID_SETTINGS')
        }
      } else {
        const numeric = Number(value)
        const ranges = {
          pricePerPage: [0, 100000],
          maxUploadSizeBytes: [1024, 100 * 1024 * 1024],
          maxPageCount: [1, 2000],
          maxCopies: [1, 100],
          fileRetentionDays: [1, 365],
          queuePollingIntervalSeconds: [5, 300],
        }
        const range = ranges[key]
        if (!range || !Number.isFinite(numeric) || numeric < range[0] || numeric > range[1] || !Number.isInteger(numeric) && key !== 'pricePerPage') {
          throw new AppError(`Invalid value for ${key}`, 400, 'INVALID_SETTINGS')
        }
      }
      before[key] = settings[key]
      settings[key] = value
      after[key] = value
    }
    await settings.save()
    await AuditLog.create({
      actorId: req.admin.id,
      actorRole: req.admin.role,
      action: 'settings.updated',
      targetType: 'Settings',
      targetId: String(settings._id),
      details: { before, after },
    })
    res.json({ success: true, data: settings })
  } catch (error) {
    next(error)
  }
}

async function getQrCode(req, res, next) {
  try {
    assertDatabase()
    const settings = await getOrCreateSettings()
    const url = settings.studentPortalUrl
    const dataUrl = await QRCode.toDataURL(url, { errorCorrectionLevel: 'H', margin: 2, width: 360 })
    res.json({ success: true, data: { url, dataUrl } })
  } catch (error) {
    next(error)
  }
}

async function getNotifications(req, res, next) {
  try {
    assertDatabase()
    const now = new Date()
    const offlineAfter = new Date(now.getTime() - 2 * 60 * 1000)
    const delayedPaymentBefore = new Date(now.getTime() - 10 * 60 * 1000)
    const [allAgents, failed, review, delayedPayments, settings] = await Promise.all([
      Agent.find().select('agentId name lastHeartbeatAt'),
      PrintJob.find({ printStatus: { $in: ['FAILED', 'Failed'] } }).select('jobId errorDetails updatedAt').sort({ updatedAt: -1 }).limit(10),
      PrintJob.find({ printStatus: 'NEEDS_ADMIN_REVIEW' }).select('jobId updatedAt').sort({ updatedAt: -1 }).limit(10),
      Payment.find({ status: 'pending', createdAt: { $lt: delayedPaymentBefore } }).select('merchantOrderId createdAt').sort({ createdAt: -1 }).limit(10),
      Settings.findOne().select('queuePaused'),
    ])
    const notifications = [
      ...(allAgents.length
        ? allAgents.filter((agent) => !agent.lastHeartbeatAt || agent.lastHeartbeatAt < offlineAfter)
          .map((agent) => ({ type: 'agent_offline', severity: 'warning', title: `Print Agent ${agent.name} is offline`, reference: agent.agentId, createdAt: agent.lastHeartbeatAt }))
        : [{ type: 'agent_offline', severity: 'warning', title: 'No Print Agent is registered', reference: 'agent', createdAt: now }]),
      ...failed.map((job) => ({ type: 'job_failed', severity: 'error', title: `Print job failed: ${job.jobId}`, message: job.errorDetails?.message || 'Review the print failure', reference: job.jobId, createdAt: job.updatedAt })),
      ...review.map((job) => ({ type: 'job_review', severity: 'warning', title: `Physical print outcome needs review: ${job.jobId}`, reference: job.jobId, createdAt: job.updatedAt })),
      ...delayedPayments.map((payment) => ({ type: 'payment_delayed', severity: 'warning', title: `Payment confirmation delayed: ${payment.merchantOrderId}`, reference: payment.merchantOrderId, createdAt: payment.createdAt })),
      ...(settings?.queuePaused ? [{ type: 'queue_paused', severity: 'info', title: 'Print queue is paused', createdAt: now }] : []),
    ]
    res.json({ success: true, data: notifications })
  } catch (error) {
    next(error)
  }
}

async function configurePrinter(req, res, next) {
  try {
    assertDatabase()
    const rawName = typeof req.body?.printerName === 'string' ? req.body.printerName.trim() : ''
    if (!rawName || rawName.length > 255) throw new AppError('A valid printer name is required', 400, 'INVALID_PRINTER')
    const printerName = rawName === 'AUTO' ? '' : rawName
    const agent = await Agent.findOne().sort({ lastHeartbeatAt: -1 })
    if (!agent) throw new AppError('No Print Agent is registered; cannot apply printer configuration', 409, 'AGENT_NOT_REGISTERED')
    const before = agent.requestedPrinterName
    agent.requestedPrinterName = printerName
    await agent.save()
    await AuditLog.create({
      actorId: req.admin.id,
      actorRole: req.admin.role,
      action: 'printer.configured',
      targetType: 'Agent',
      targetId: agent.agentId,
      details: { before, after: printerName || 'AUTO' },
    })
    res.json({ success: true, data: { printerName: printerName || 'AUTO', agentId: agent.agentId } })
  } catch (error) {
    next(error)
  }
}

async function requestPrinterTest(req, res, next) {
  try {
    assertDatabase()
    const agent = await Agent.findOne().sort({ lastHeartbeatAt: -1 })
    if (!agent || !agent.lastHeartbeatAt || Date.now() - agent.lastHeartbeatAt.getTime() > 2 * 60 * 1000) {
      throw new AppError('No online Print Agent is available to test the printer', 409, 'AGENT_OFFLINE')
    }
    agent.printerTestRequested = true
    await agent.save()
    await AuditLog.create({
      actorId: req.admin.id,
      actorRole: req.admin.role,
      action: 'printer.test_requested',
      targetType: 'Agent',
      targetId: agent.agentId,
    })
    res.json({ success: true, data: { accepted: true, agentId: agent.agentId } })
  } catch (error) {
    next(error)
  }
}

async function listAuditLogs(req, res, next) {
  try {
    assertDatabase()
    const { page, limit, skip } = pagination(req.query)
    const [logs, total] = await Promise.all([
      AuditLog.find().sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      AuditLog.countDocuments(),
    ])
    res.json({ success: true, data: logs, pagination: { page, limit, total, pages: Math.ceil(total / limit) } })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  dashboard,
  listJobs,
  jobDetails,
  listPayments,
  paymentDetails,
  analytics,
  exportCsv,
  getSettings,
  updateSettings,
  getQrCode,
  getNotifications,
  configurePrinter,
  requestPrinterTest,
  listAuditLogs,
}
