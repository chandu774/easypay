const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const PrintJob = require('../models/PrintJob')
const AppError = require('../utils/AppError')
const { assertJwtConfiguration } = require('../services/adminAuthService')

function requireAdmin(req, res, next) {
  const authorization = req.header('Authorization') || ''
  const match = authorization.match(/^Bearer\s+(.+)$/i)
  if (!match) {
    return next(new AppError('Admin authentication required', 401, 'UNAUTHORIZED'))
  }
  try {
    assertJwtConfiguration()
  } catch (error) {
    return next(error)
  }
  try {
    const claims = jwt.verify(match[1], process.env.ADMIN_JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: 'e-way-to-print',
    })
    if (claims.role !== 'admin' || !claims.sub) {
      return next(new AppError('Administrator role required', 403, 'FORBIDDEN'))
    }
    req.admin = { id: claims.sub, username: claims.username, role: claims.role }
    next()
  } catch {
    return next(new AppError('Admin session is invalid or expired', 401, 'UNAUTHORIZED'))
  }
}

async function requireJobAccess(req, res, next) {
  const token = req.header('X-Job-Token')
  if (!token) return next(new AppError('Job access token required', 401, 'UNAUTHORIZED'))

  const suppliedHash = crypto.createHash('sha256').update(token).digest('hex')
  const job = await PrintJob.findOne({ jobId: req.params.jobId }).select('+accessTokenHash +storedFilePath')
  if (!job || job.accessTokenHash !== suppliedHash) {
    return next(new AppError('Job not found or access denied', 404, 'JOB_ACCESS_DENIED'))
  }

  req.printJob = job
  next()
}

module.exports = { requireAdmin, requireJobAccess }
