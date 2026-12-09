const multer = require('multer')

function notFound(req, res) {
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Endpoint not found' } })
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error)

  let statusCode = error.statusCode || error.status || 500
  let code = error.code || 'INTERNAL_ERROR'
  let message = error.statusCode ? error.message : 'An unexpected error occurred'

  if (error instanceof multer.MulterError) {
    statusCode = 400
    code = 'UPLOAD_ERROR'
    message = error.code === 'LIMIT_FILE_SIZE'
      ? 'The uploaded file exceeds the configured size limit'
      : 'The file could not be uploaded'
  }

  if (process.env.NODE_ENV !== 'test' && statusCode >= 500) {
    console.error(`${error.name || 'Error'}: ${error.message || 'Unexpected error'}`)
  }

  res.status(statusCode).json({
    success: false,
    error: { code, message },
  })
}

module.exports = { notFound, errorHandler }
