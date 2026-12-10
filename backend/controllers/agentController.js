const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const mongoose = require('mongoose')
const Agent = require('../models/Agent')
const PrintJob = require('../models/PrintJob')
const PrinterLease = require('../models/PrinterLease')
const Settings = require('../models/Settings')
const uploadDirectory = require('../config/uploadDirectory')
const AppError = require('../utils/AppError')

const printerLeaseKey = 'single-printer'
const activeJobStates = ['CLAIMED', 'DOWNLOADING', 'PROCESSING', 'SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING']
const transitions = {
  DOWNLOADING: ['CLAIMED'],
  PROCESSING: ['DOWNLOADING'],
  SUBMITTING_TO_PRINTER: ['PROCESSING'],
  SUBMITTED_TO_PRINTER: ['SUBMITTING_TO_PRINTER'],
  PRINTING: ['SUBMITTED_TO_PRINTER'],
  NEEDS_ADMIN_REVIEW: ['SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING'],
}

function ensureDatabase() {
  if (mongoose.connection.readyState !== 1) throw new AppError('Database unavailable', 503, 'DATABASE_UNAVAILABLE')
}

function getLeaseSeconds() {
  const leaseSeconds = Number(process.env.AGENT_LEASE_SECONDS || 600)
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 30 || leaseSeconds > 3600) {
    throw new AppError('AGENT_LEASE_SECONDS must be an integer between 30 and 3600', 503, 'AGENT_CONFIG_INVALID')
  }
  return leaseSeconds
}

function appendAudit(job, to, actor, agentId, reason) {
  job.statusAudit.push({
    from: job.printStatus,
    to,
    actor,
    agentId,
    reason,
    timestamp: new Date(),
  })
}

function sanitizeAvailablePrinters(list) {
  if (!Array.isArray(list)) return undefined
  return list
    .slice(0, 30)
    .filter((item) => item && typeof item.name === 'string' && item.name.trim())
    .map((item) => ({
      name: item.name.trim().slice(0, 255),
      driverName: typeof item.driverName === 'string' ? item.driverName.slice(0, 255) : '',
      portName: typeof item.portName === 'string' ? item.portName.slice(0, 255) : '',
      status: typeof item.status === 'string' ? item.status.slice(0, 30) : 'unknown',
      isDefault: Boolean(item.isDefault),
      isVirtual: Boolean(item.isVirtual),
    }))
}

async function register(req, res, next) {
  try {
    ensureDatabase()
    const { agentId, name, printerName, availablePrinters } = req.body || {}
    const token = req.header('X-Agent-Token')
    const configuredToken = process.env.AGENT_TOKEN
    const suppliedHash = token ? crypto.createHash('sha256').update(token).digest() : null
    const configuredHash = configuredToken ? crypto.createHash('sha256').update(configuredToken).digest() : null
    if (!configuredHash || configuredToken.length < 32) {
      throw new AppError('Agent authentication is not configured securely', 503, 'AGENT_NOT_CONFIGURED')
    }
    if (!suppliedHash || !crypto.timingSafeEqual(suppliedHash, configuredHash)) {
      throw new AppError('Invalid or missing agent token', 401, 'UNAUTHORIZED')
    }
    getLeaseSeconds()
    if (!/^[A-Za-z0-9._-]{3,100}$/.test(agentId || '') || typeof name !== 'string' || !name.trim() || name.length > 100) {
      throw new AppError('Invalid agent registration', 400, 'INVALID_AGENT')
    }

    const initialPrinterName = typeof printerName === 'string' ? printerName.slice(0, 255) : ''
    const normalizedName = name.trim()
    const sanitizedPrinters = sanitizeAvailablePrinters(availablePrinters)
    const setFields = {
      name: normalizedName,
      tokenHash: suppliedHash.toString('hex'),
      status: 'online',
      lastHeartbeatAt: new Date(),
    }
    if (initialPrinterName) setFields.printerName = initialPrinterName
    if (sanitizedPrinters) setFields.availablePrinters = sanitizedPrinters

    const agent = await Agent.findOneAndUpdate(
      { agentId },
      {
        $set: setFields,
        $setOnInsert: {
          requestedPrinterName: '',
        },
      },
      {
        upsert: true,
        returnDocument: 'after',
        setDefaultsOnInsert: true,
      },
    )

    res.json({
      success: true,
      data: {
        agentId: agent.agentId,
        name: agent.name,
        printerName: agent.requestedPrinterName || null,
        leaseSeconds: Number(process.env.AGENT_LEASE_SECONDS || 600),
      },
    })
  } catch (error) {
    next(error)
  }
}

async function heartbeat(req, res, next) {
  try {
    ensureDatabase()
    const allowed = ['online', 'offline', 'busy', 'error', 'unknown']
    const printerStatus = allowed.includes(req.body?.printerStatus) ? req.body.printerStatus : 'unknown'
    req.agent.status = 'online'
    req.agent.printerStatus = printerStatus
    req.agent.printerName = typeof req.body?.printerName === 'string'
      ? req.body.printerName.slice(0, 255)
      : req.agent.printerName
    const sanitizedPrinters = sanitizeAvailablePrinters(req.body?.availablePrinters)
    if (sanitizedPrinters) {
      req.agent.availablePrinters = sanitizedPrinters
    }
    if (req.body?.capabilities && Object.prototype.hasOwnProperty.call(req.body.capabilities, 'duplex')) {
      req.agent.capabilities.duplex = req.body.capabilities.duplex === true
    }
    if (req.body?.printerTestResult && typeof req.body.printerTestResult === 'object') {
      req.agent.lastPrinterTestAt = new Date()
      req.agent.lastPrinterTestResult = {
        status: String(req.body.printerTestResult.status || 'unknown').slice(0, 30),
        message: String(req.body.printerTestResult.message || '').slice(0, 500),
      }
      req.agent.printerTestRequested = false
    }
    req.agent.lastHeartbeatAt = new Date()
    await req.agent.save()

    res.json({
      success: true,
      data: {
        receivedAt: new Date(),
        status: 'online',
        printerName: req.agent.requestedPrinterName || '',
        printerTestRequested: req.agent.printerTestRequested,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function nextJob(req, res, next) {
  try {
    ensureDatabase()
    const leaseSeconds = getLeaseSeconds()
    const settings = await Settings.findOne()
    if (settings?.queuePaused) {
      return res.json({ success: true, data: null, reason: 'QUEUE_PAUSED', pollIntervalSeconds: settings.queuePollingIntervalSeconds || 10 })
    }

    const now = new Date()
    await PrintJob.updateMany(
      {
        printStatus: 'CLAIMED',
        leaseExpiresAt: { $lte: now },
      },
      {
        $set: { printStatus: 'QUEUED', claimedBy: null, claimedAt: null, leaseExpiresAt: null },
        $push: {
          statusAudit: {
            from: 'CLAIMED',
            to: 'QUEUED',
            actor: 'system',
            agentId: req.agent.agentId,
            reason: 'Expired claim lease recovered',
          },
        },
      },
    )
    await PrintJob.updateMany(
      {
        printStatus: { $in: ['DOWNLOADING', 'PROCESSING'] },
        leaseExpiresAt: { $lte: now },
      },
      {
        $set: { printStatus: 'QUEUED', claimedBy: null, claimedAt: null, leaseExpiresAt: null },
        $push: {
          statusAudit: {
            from: 'PROCESSING',
            to: 'QUEUED',
            actor: 'system',
            reason: 'Expired pre-spool processing lease recovered',
          },
        },
      },
    )
    await PrintJob.updateMany(
      {
        printStatus: { $in: ['SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING'] },
        leaseExpiresAt: { $lte: now },
      },
      {
        $set: { printStatus: 'NEEDS_ADMIN_REVIEW', claimedBy: null, claimedAt: null, leaseExpiresAt: null },
        $push: {
          statusAudit: {
            from: 'SUBMITTING_TO_PRINTER',
            to: 'NEEDS_ADMIN_REVIEW',
            actor: 'system',
            reason: 'Agent lease expired after uncertain spooler submission',
          },
        },
      },
    )

    const activeLease = await PrinterLease.findOne({
      key: printerLeaseKey,
      expiresAt: { $gt: now },
    })
    if (activeLease) {
      return res.json({
        success: true,
        data: null,
        reason: 'PRINTER_BUSY',
        pollIntervalSeconds: settings?.queuePollingIntervalSeconds || 10,
      })
    }

    const job = await PrintJob.findOne({
      paymentStatus: { $in: ['PAID', 'verified'] },
      printStatus: { $in: ['QUEUED', 'PAYMENT_VERIFIED', 'Payment Verified', 'Waiting in Queue'] },
    }).sort({ createdAt: 1, _id: 1 }).select('+storedFilePath')

    if (!job) return res.json({ success: true, data: null, pollIntervalSeconds: settings?.queuePollingIntervalSeconds || 10 })
    res.json({
      success: true,
      data: {
        jobId: job.jobId,
        originalFilename: job.originalFilename,
        numberOfPages: job.numberOfPages,
        selectedPages: job.selectedPages,
        copies: job.copies,
        orientation: job.orientation,
        duplex: job.duplex,
        leaseSeconds,
        pollIntervalSeconds: settings?.queuePollingIntervalSeconds || 10,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function claimJob(req, res, next) {
  try {
    ensureDatabase()
    const leaseSeconds = getLeaseSeconds()
    const settings = await Settings.findOne().select('queuePaused')
    if (settings?.queuePaused) throw new AppError('The print queue is paused', 409, 'QUEUE_PAUSED')
    const now = new Date()
    const expiresAt = new Date(now.getTime() + leaseSeconds * 1000)
    const job = await PrintJob.findOneAndUpdate(
      {
        jobId: req.params.jobId,
        paymentStatus: { $in: ['PAID', 'verified'] },
        printStatus: { $in: ['QUEUED', 'PAYMENT_VERIFIED', 'Payment Verified', 'Waiting in Queue'] },
        $or: [{ claimedBy: null }, { leaseExpiresAt: { $lte: now } }],
      },
      {
        $set: {
          printStatus: 'CLAIMED',
          claimedBy: req.agent.agentId,
          claimedAt: now,
          leaseExpiresAt: expiresAt,
        },
        $push: {
          statusAudit: {
            from: 'QUEUED',
            to: 'CLAIMED',
            actor: 'agent',
            agentId: req.agent.agentId,
            reason: 'Job claimed atomically',
            timestamp: now,
          },
        },
      },
      { returnDocument: 'after' },
    ).select('+storedFilePath')

    if (!job) throw new AppError('Job is unavailable or already claimed', 409, 'JOB_CLAIM_CONFLICT')
    let lease
    try {
      lease = await PrinterLease.findOneAndUpdate(
        {
          key: printerLeaseKey,
          $or: [
            { expiresAt: { $lte: now } },
            { agentId: req.agent.agentId, jobId: job.jobId },
          ],
        },
        {
          $set: { agentId: req.agent.agentId, jobId: job.jobId, expiresAt },
        },
        { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true },
      )
    } catch (error) {
      if (error.code !== 11000) throw error
    }

    if (!lease) {
      await PrintJob.findOneAndUpdate(
        { _id: job._id, printStatus: 'CLAIMED', claimedBy: req.agent.agentId },
        {
          $set: { printStatus: 'QUEUED', claimedBy: null, claimedAt: null, leaseExpiresAt: null },
          $push: {
            statusAudit: {
              from: 'CLAIMED',
              to: 'QUEUED',
              actor: 'system',
              reason: 'Single-printer lease is held by another job',
            },
          },
        },
      )
      throw new AppError('Another agent currently holds the single-printer lease', 409, 'PRINTER_BUSY')
    }

    req.agent.currentJobId = job.jobId
    await req.agent.save()
    res.json({
      success: true,
      data: {
        jobId: job.jobId,
        leaseExpiresAt: expiresAt,
        downloadUrl: `/api/agent/jobs/${encodeURIComponent(job.jobId)}/download`,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function downloadJob(req, res, next) {
  try {
    ensureDatabase()
    const job = await PrintJob.findOne({
      jobId: req.params.jobId,
      paymentStatus: { $in: ['PAID', 'verified'] },
      claimedBy: req.agent.agentId,
      leaseExpiresAt: { $gt: new Date() },
    }).select('+storedFilePath')
    if (!job) throw new AppError('Authorized downloaded job not found or lease expired', 404, 'JOB_NOT_AVAILABLE')

    const filePath = path.resolve(job.storedFilePath)
    if (path.dirname(filePath) !== uploadDirectory) throw new AppError('Invalid document storage path', 500, 'INVALID_DOCUMENT_PATH')
    if (!fs.existsSync(filePath)) throw new AppError('Stored document is missing', 404, 'DOCUMENT_NOT_FOUND')

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', 'attachment')
    fs.createReadStream(filePath).on('error', next).pipe(res)
  } catch (error) {
    next(error)
  }
}

async function renewJobLease(req, res, next) {
  try {
    ensureDatabase()
    const leaseSeconds = getLeaseSeconds()
    const now = new Date()
    const expiresAt = new Date(now.getTime() + leaseSeconds * 1000)
    if (req.agent.currentJobId !== req.params.jobId) {
      throw new AppError('Job is not assigned to this agent', 409, 'JOB_LEASE_INVALID')
    }

    const session = await mongoose.startSession()
    let renewedJob
    try {
      await session.withTransaction(async () => {
        const lease = await PrinterLease.findOneAndUpdate(
          {
            key: printerLeaseKey,
            agentId: req.agent.agentId,
            jobId: req.params.jobId,
            expiresAt: { $gt: now },
          },
          { $set: { expiresAt } },
          { returnDocument: 'after', session },
        )
        if (!lease) throw new AppError('Single-printer lease expired', 409, 'JOB_LEASE_INVALID')

        renewedJob = await PrintJob.findOneAndUpdate(
          {
            jobId: req.params.jobId,
            claimedBy: req.agent.agentId,
            paymentStatus: { $in: ['PAID', 'verified'] },
            printStatus: { $in: activeJobStates },
            leaseExpiresAt: { $gt: now },
          },
          { $set: { leaseExpiresAt: expiresAt } },
          { returnDocument: 'after', session },
        )
        if (!renewedJob) throw new AppError('Job lease expired or is no longer active', 409, 'JOB_LEASE_INVALID')
      })
    } finally {
      await session.endSession()
    }
    res.json({ success: true, data: { jobId: renewedJob.jobId, leaseExpiresAt: expiresAt } })
  } catch (error) {
    next(error)
  }
}

async function updateStatus(req, res, next) {
  try {
    ensureDatabase()
    const to = req.body?.status
    if (to === 'COMPLETED') {
      throw new AppError('Agents cannot mark physical printing completed; require admin confirmation', 403, 'ADMIN_CONFIRMATION_REQUIRED')
    }
    if (!Object.prototype.hasOwnProperty.call(transitions, to)) {
      throw new AppError('Invalid print status', 400, 'INVALID_STATUS')
    }

    const now = new Date()
    const expiresAt = new Date(now.getTime() + getLeaseSeconds() * 1000)
    const session = await mongoose.startSession()
    let updatedJob
    try {
      await session.withTransaction(async () => {
        const job = await PrintJob.findOne({
          jobId: req.params.jobId,
          claimedBy: req.agent.agentId,
          leaseExpiresAt: { $gt: now },
          paymentStatus: { $in: ['PAID', 'verified'] },
        }).session(session)
        if (!job) throw new AppError('Job not available to this agent or lease expired', 409, 'JOB_LEASE_INVALID')
        if (!transitions[to].includes(job.printStatus)) {
          throw new AppError(`Invalid job status transition from ${job.printStatus} to ${to}`, 409, 'INVALID_STATUS_TRANSITION')
        }

        const lease = await PrinterLease.findOne({
          key: printerLeaseKey,
          agentId: req.agent.agentId,
          jobId: job.jobId,
          expiresAt: { $gt: now },
        }).session(session)
        if (!lease) throw new AppError('Single-printer lease is missing or expired', 409, 'JOB_LEASE_INVALID')

        appendAudit(
          job,
          to,
          'agent',
          req.agent.agentId,
          typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 1000) : undefined,
        )
        job.printStatus = to
        if (to === 'NEEDS_ADMIN_REVIEW') {
          job.claimedBy = null
          job.claimedAt = null
          job.leaseExpiresAt = null
          await PrinterLease.deleteOne({ _id: lease._id }, { session })
        } else {
          job.leaseExpiresAt = expiresAt
          lease.expiresAt = expiresAt
          await lease.save({ session })
        }
        if (to === 'SUBMITTED_TO_PRINTER') job.submittedAt = new Date()
        await job.save({ session })
        updatedJob = job
      })
    } finally {
      await session.endSession()
    }
    if (to === 'NEEDS_ADMIN_REVIEW') {
      req.agent.currentJobId = null
      await req.agent.save()
    }
    res.json({ success: true, data: { jobId: updatedJob.jobId, printStatus: updatedJob.printStatus } })
  } catch (error) {
    next(error)
  }
}

async function reportError(req, res, next) {
  try {
    ensureDatabase()
    const now = new Date()
    const session = await mongoose.startSession()
    let job
    try {
      await session.withTransaction(async () => {
        job = await PrintJob.findOne({
          jobId: req.params.jobId,
          claimedBy: req.agent.agentId,
          leaseExpiresAt: { $gt: now },
          paymentStatus: { $in: ['PAID', 'verified'] },
        }).session(session)
        if (!job) throw new AppError('Job not available to this agent or lease expired', 409, 'JOB_LEASE_INVALID')

        const uncertain = ['SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING'].includes(job.printStatus)
        const nextStatus = uncertain ? 'NEEDS_ADMIN_REVIEW' : 'FAILED'
        const lease = await PrinterLease.findOne({
          key: printerLeaseKey,
          agentId: req.agent.agentId,
          jobId: job.jobId,
          expiresAt: { $gt: now },
        }).session(session)
        if (!lease) throw new AppError('Single-printer lease is missing or expired', 409, 'JOB_LEASE_INVALID')

        appendAudit(
          job,
          nextStatus,
          'agent',
          req.agent.agentId,
          typeof req.body?.message === 'string' ? req.body.message.slice(0, 1000) : 'Printer error',
        )
        job.printStatus = nextStatus
        job.errorDetails = {
          code: typeof req.body?.code === 'string' ? req.body.code.slice(0, 100) : 'AGENT_ERROR',
          message: typeof req.body?.message === 'string' ? req.body.message.slice(0, 1000) : 'Printer or processing error',
          occurredAt: new Date(),
        }
        job.claimedBy = null
        job.claimedAt = null
        job.leaseExpiresAt = null
        await job.save({ session })
        await PrinterLease.deleteOne({ _id: lease._id }, { session })
      })
    } finally {
      await session.endSession()
    }
    req.agent.currentJobId = null
    await req.agent.save()
    res.json({ success: true, data: { jobId: job.jobId, printStatus: job.printStatus } })
  } catch (error) {
    next(error)
  }
}

module.exports = { register, heartbeat, nextJob, claimJob, downloadJob, renewJobLease, updateStatus, reportError }
