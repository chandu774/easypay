const fs = require('fs/promises')
const mongoose = require('mongoose')
const PrintJob = require('../models/PrintJob')
const Settings = require('../models/Settings')
const AuditLog = require('../models/AuditLog')
const uploadsDirectory = require('../config/uploadDirectory')

async function cleanupExpiredDocuments() {
  if (mongoose.connection.readyState !== 1) return { deleted: 0 }
  const settings = await Settings.findOne()
  const retentionDays = settings?.fileRetentionDays || Number(process.env.FILE_RETENTION_DAYS || 7)
  const cutoff = new Date(Date.now() - retentionDays * 86400000)
  const eligible = await PrintJob.find({
    storedFilePath: { $exists: true, $ne: null },
    fileDeletedAt: null,
    $or: [
      { printStatus: { $in: ['COMPLETED', 'Completed'] }, completedAt: { $lte: cutoff } },
      {
        paymentStatus: { $in: ['unpaid', 'PENDING', 'FAILED', 'failed', 'cancelled', 'expired'] },
        printStatus: { $in: ['Awaiting Payment', 'FAILED', 'Failed', 'CANCELLED', 'Cancelled'] },
        createdAt: { $lte: cutoff },
      },
    ],
  }).select('+storedFilePath')

  let deleted = 0
  for (const job of eligible) {
    const resolved = path.resolve(job.storedFilePath)
    if (path.dirname(resolved) !== uploadsDirectory) {
      console.error(`Skipped cleanup for job ${job.jobId}: stored file path is outside uploads`)
      continue
    }

    try {
      await fs.unlink(resolved)
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error(`Document cleanup failed for job ${job.jobId}: ${error.message}`)
        continue
      }
    }
    job.storedFilePath = null
    job.fileDeletedAt = new Date()
    await job.save()
    await AuditLog.create({
      actorId: 'system',
      actorRole: 'system',
      action: 'document.deleted',
      targetType: 'PrintJob',
      targetId: job.jobId,
      details: { reason: 'retention_policy', retentionDays },
    })
    deleted += 1
  }
  return { deleted }
}

function startDocumentCleanup() {
  const timer = setInterval(() => {
    cleanupExpiredDocuments().catch((error) => {
      console.error(`Scheduled document cleanup failed: ${error.message}`)
    })
  }, 6 * 60 * 60 * 1000)
  timer.unref()
  setTimeout(() => {
    cleanupExpiredDocuments().catch((error) => {
      console.error(`Initial document cleanup failed: ${error.message}`)
    })
  }, 60 * 1000).unref()
}

module.exports = { cleanupExpiredDocuments, startDocumentCleanup }
