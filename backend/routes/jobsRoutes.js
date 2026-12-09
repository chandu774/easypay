const express = require('express')
const rateLimit = require('express-rate-limit')
const { getPublicSettings, uploadJob, getJob, getJobPreview, listJobs, updateSettings } = require('../controllers/jobsController')
const { createUploadMiddleware } = require('../middleware/upload')
const { getSettings } = require('../services/settingsService')
const { requireAdmin, requireJobAccess } = require('../middleware/auth')

const router = express.Router()
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many upload requests. Try again later.' } },
})

router.post('/upload', uploadLimiter, (req, res, next) => {
  getSettings()
    .then((settings) => {
      createUploadMiddleware(settings.maxUploadSizeBytes)(req, res, (error) => {
        if (error) return next(error)
        uploadJob(req, res, next)
      })
    })
    .catch(next)
})
router.get('/settings/public', getPublicSettings)
router.get('/', requireAdmin, listJobs)
router.get('/:jobId/preview', requireJobAccess, getJobPreview)
router.get('/:jobId', requireJobAccess, getJob)
router.put('/:jobId/settings', requireJobAccess, updateSettings)

module.exports = router
