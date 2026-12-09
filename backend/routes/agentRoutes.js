const express = require('express')
const rateLimit = require('express-rate-limit')
const { requireAgent } = require('../middleware/agentAuth')
const {
  register,
  heartbeat,
  nextJob,
  claimJob,
  downloadJob,
  renewJobLease,
  updateStatus,
  reportError,
} = require('../controllers/agentController')

const router = express.Router()
const limiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
})

router.use(limiter)
router.post('/register', register)
router.post('/heartbeat', requireAgent, heartbeat)
router.get('/jobs/next', requireAgent, nextJob)
router.post('/jobs/:jobId/claim', requireAgent, claimJob)
router.get('/jobs/:jobId/download', requireAgent, downloadJob)
router.post('/jobs/:jobId/lease', requireAgent, renewJobLease)
router.post('/jobs/:jobId/status', requireAgent, updateStatus)
router.post('/jobs/:jobId/error', requireAgent, reportError)

module.exports = router
