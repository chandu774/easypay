const express = require('express')
const PrintJob = require('../models/PrintJob')
const Agent = require('../models/Agent')
const PrinterLease = require('../models/PrinterLease')
const Settings = require('../models/Settings')
const { requireAdmin } = require('../middleware/auth')
const AppError = require('../utils/AppError')
const adminController = require('../controllers/adminController')
const AuditLog = require('../models/AuditLog')
const { getSettings } = require('../services/settingsService')

const router = express.Router()
router.use(requireAdmin)

router.get('/dashboard', adminController.dashboard)
router.get('/jobs/export.csv', (req, res, next) => {
  req.params.type = 'jobs'
  adminController.exportCsv(req, res, next)
})
router.get('/payments/export.csv', (req, res, next) => {
  req.params.type = 'payments'
  adminController.exportCsv(req, res, next)
})
router.get('/jobs', adminController.listJobs)
router.get('/jobs/:jobId', adminController.jobDetails)
router.get('/payments', adminController.listPayments)
router.get('/payments/:merchantOrderId', adminController.paymentDetails)
router.get('/analytics', adminController.analytics)
router.get('/settings', adminController.getSettings)
router.put('/settings', adminController.updateSettings)
router.get('/qr-code', adminController.getQrCode)
router.get('/notifications', adminController.getNotifications)
router.get('/audit-logs', adminController.listAuditLogs)
router.put('/printer/configure', adminController.configurePrinter)
router.post('/printer/test', adminController.requestPrinterTest)

router.get('/printer', async (req, res, next) => {
  try {
    const [agents, settings] = await Promise.all([Agent.find().sort({ lastHeartbeatAt: -1 }), Settings.findOne()])
    const now = new Date()
    const freshMs = 2 * 60 * 1000
    const queueLength = await PrintJob.countDocuments({ printStatus: { $in: ['QUEUED', 'CLAIMED', 'DOWNLOADING', 'PROCESSING', 'SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING'] } })
    const recentErrors = await PrintJob.find({ errorDetails: { $exists: true, $ne: null } })
      .select('jobId errorDetails updatedAt')
      .sort({ updatedAt: -1 })
      .limit(10)
    const lastSuccessfulSubmission = await PrintJob.findOne({ submittedAt: { $ne: null } }).select('jobId submittedAt').sort({ submittedAt: -1 })
    res.json({
      success: true,
      data: {
        agents: agents.map((agent) => ({
          agentId: agent.agentId,
          name: agent.name,
          status: agent.lastHeartbeatAt && now - agent.lastHeartbeatAt < freshMs ? 'online' : 'offline',
          printerName: agent.printerName,
          requestedPrinterName: agent.requestedPrinterName || null,
          availablePrinters: Array.isArray(agent.availablePrinters) ? agent.availablePrinters : [],
          printerStatus: agent.lastHeartbeatAt && now - agent.lastHeartbeatAt < freshMs ? agent.printerStatus : 'unknown',
          lastHeartbeatAt: agent.lastHeartbeatAt,
          currentJobId: agent.currentJobId,
          lastPrinterTestAt: agent.lastPrinterTestAt,
          lastPrinterTestResult: agent.lastPrinterTestResult,
        })),
        queuePaused: Boolean(settings?.queuePaused),
        queueLength,
        recentErrors,
        lastSuccessfulSubmission,
      },
    })
  } catch (error) {
    next(error)
  }
})

router.post('/queue/pause', async (req, res, next) => {
  try {
    const settings = await getSettings()
    settings.queuePaused = true
    await settings.save()
    await AuditLog.create({ actorId: req.admin.id, actorRole: req.admin.role, action: 'queue.paused', targetType: 'Settings', targetId: String(settings._id) })
    res.json({ success: true, data: { queuePaused: true } })
  } catch (error) {
    next(error)
  }
})

router.post('/queue/resume', async (req, res, next) => {
  try {
    const settings = await getSettings()
    settings.queuePaused = false
    await settings.save()
    await AuditLog.create({ actorId: req.admin.id, actorRole: req.admin.role, action: 'queue.resumed', targetType: 'Settings', targetId: String(settings._id) })
    res.json({ success: true, data: { queuePaused: false } })
  } catch (error) {
    next(error)
  }
})

router.post('/jobs/:jobId/cancel', async (req, res, next) => {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 1000) : 'Cancelled by administrator'
    const currentJob = await PrintJob.findOne({ jobId: req.params.jobId }).select('printStatus paymentStatus claimedBy')
    if (!currentJob) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND')
    const job = await PrintJob.findOneAndUpdate({
      jobId: req.params.jobId,
      paymentStatus: { $in: ['unpaid', 'PENDING', 'FAILED', 'failed', 'cancelled', 'expired'] },
      claimedBy: null,
      printStatus: {
        $eq: currentJob.printStatus,
        $in: ['Awaiting Payment', 'FAILED', 'Failed'],
      },
      $nor: [{ 'statusAudit.to': { $in: ['SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING', 'NEEDS_ADMIN_REVIEW'] } }],
    }, {
      $set: { printStatus: 'CANCELLED', cancellationReason: reason },
      $push: { statusAudit: { from: currentJob.printStatus, to: 'CANCELLED', actor: 'admin', reason } },
    }, { returnDocument: 'after' })
    if (!job) throw new AppError('Job not found or cannot be cancelled safely', 409, 'JOB_NOT_CANCELLABLE')
    await AuditLog.create({
      actorId: req.admin.id,
      actorRole: req.admin.role,
      action: 'job.cancelled',
      targetType: 'PrintJob',
      targetId: job.jobId,
      details: { reason },
    })
    res.json({ success: true, data: { jobId: job.jobId, printStatus: job.printStatus } })
  } catch (error) {
    next(error)
  }
})

router.post('/jobs/:jobId/retry', async (req, res, next) => {
  try {
    const job = await PrintJob.findOneAndUpdate({
      jobId: req.params.jobId,
      printStatus: 'FAILED',
      paymentStatus: { $in: ['PAID', 'verified'] },
      $nor: [{ 'statusAudit.to': { $in: ['SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING', 'NEEDS_ADMIN_REVIEW'] } }],
    }, {
      $set: { printStatus: 'QUEUED', claimedBy: null, claimedAt: null, leaseExpiresAt: null },
      $push: { statusAudit: { from: 'FAILED', to: 'QUEUED', actor: 'admin', reason: 'Administrator approved retry' } },
    }, { returnDocument: 'after' })
    if (!job) throw new AppError('Only verified failed jobs with no uncertain printer submission can be retried', 409, 'JOB_NOT_RETRYABLE')
    await AuditLog.create({
      actorId: req.admin.id,
      actorRole: req.admin.role,
      action: 'job.retry_queued',
      targetType: 'PrintJob',
      targetId: job.jobId,
    })
    res.json({ success: true, data: { jobId: job.jobId, printStatus: job.printStatus } })
  } catch (error) {
    next(error)
  }
})

router.post('/jobs/:jobId/complete-review', async (req, res, next) => {
  try {
    const decision = req.body?.decision
    if (!['completed', 'retry'].includes(decision)) {
      throw new AppError('Decision must be completed or retry', 400, 'INVALID_REVIEW_DECISION')
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 1000) : ''
    if (reason.length < 8) throw new AppError('Provide a review note of at least 8 characters', 400, 'REVIEW_REASON_REQUIRED')
    const nextStatus = decision === 'completed' ? 'COMPLETED' : 'QUEUED'
    const job = await PrintJob.findOneAndUpdate({
      jobId: req.params.jobId,
      printStatus: 'NEEDS_ADMIN_REVIEW',
      paymentStatus: { $in: ['PAID', 'verified'] },
    }, {
      $set: decision === 'completed'
        ? { printStatus: nextStatus, completedAt: new Date() }
        : { printStatus: nextStatus, claimedBy: null, claimedAt: null, leaseExpiresAt: null },
      $push: {
        statusAudit: {
          from: 'NEEDS_ADMIN_REVIEW',
          to: nextStatus,
          actor: 'admin',
          reason,
        },
      },
    }, { returnDocument: 'after' })
    if (!job) throw new AppError('Job is no longer awaiting review or is not eligible', 409, 'JOB_NOT_IN_REVIEW')
    await AuditLog.create({
      actorId: req.admin.id,
      actorRole: req.admin.role,
      action: `job.review_${decision}`,
      targetType: 'PrintJob',
      targetId: job.jobId,
      details: { reason },
    })
    res.json({ success: true, data: { jobId: job.jobId, printStatus: job.printStatus } })
  } catch (error) {
    next(error)
  }
})

router.post('/jobs/:jobId/complete', async (req, res, next) => {
  try {
    const note = typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 1000)
      : 'Marked completed by administrator'
    const currentJob = await PrintJob.findOne({ jobId: req.params.jobId }).select('printStatus paymentStatus')
    if (!currentJob) throw new AppError('Job not found', 404, 'JOB_NOT_FOUND')
    if (!['PAID', 'verified'].includes(currentJob.paymentStatus)) {
      throw new AppError('Only paid jobs can be marked completed', 409, 'JOB_NOT_PAID')
    }
    const completable = ['QUEUED', 'CLAIMED', 'DOWNLOADING', 'PROCESSING', 'SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING', 'NEEDS_ADMIN_REVIEW']
    if (!completable.includes(currentJob.printStatus)) {
      throw new AppError(`Cannot mark job completed from status ${currentJob.printStatus}`, 409, 'JOB_NOT_COMPLETABLE')
    }
    const job = await PrintJob.findOneAndUpdate(
      { _id: currentJob._id, printStatus: currentJob.printStatus },
      {
        $set: {
          printStatus: 'COMPLETED',
          completedAt: new Date(),
          claimedBy: null,
          claimedAt: null,
          leaseExpiresAt: null,
        },
        $push: {
          statusAudit: {
            from: currentJob.printStatus,
            to: 'COMPLETED',
            actor: 'admin',
            reason: note,
          },
        },
      },
      { returnDocument: 'after' },
    )
    if (!job) throw new AppError('Job state changed concurrently; refresh and retry', 409, 'JOB_STATE_CONFLICT')
    await PrinterLease.deleteMany({ jobId: job.jobId })
    await AuditLog.create({
      actorId: req.admin.id,
      actorRole: req.admin.role,
      action: 'job.completed',
      targetType: 'PrintJob',
      targetId: job.jobId,
      details: { reason: note },
    })
    res.json({ success: true, data: { jobId: job.jobId, printStatus: job.printStatus } })
  } catch (error) {
    next(error)
  }
})

module.exports = router
