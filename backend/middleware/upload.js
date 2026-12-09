const path = require('path')
const crypto = require('crypto')
const multer = require('multer')
const uploadDirectory = require('../config/uploadDirectory')
const AppError = require('../utils/AppError')

const storage = multer.diskStorage({
  destination: uploadDirectory,
  filename: (req, file, callback) => {
    const identifier = crypto.randomUUID()
    callback(null, `${identifier}${path.extname(file.originalname).toLowerCase()}`)
  },
})

const acceptedMimeTypes = {
  '.pdf': ['application/pdf'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.doc': ['application/msword'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.pptx': ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
}

function fileFilter(req, file, callback) {
  const extension = path.extname(file.originalname).toLowerCase()
  if (!acceptedMimeTypes[extension] || !acceptedMimeTypes[extension].includes(file.mimetype)) {
    return callback(new AppError(
      'Supported formats are PDF, JPG, PNG, DOC, DOCX, XLSX, and PPTX',
      400,
      'INVALID_FILE_TYPE',
    ))
  }
  callback(null, true)
}

function createUploadMiddleware(maxBytes) {
  return multer({
    storage,
    fileFilter,
    limits: { fileSize: maxBytes, files: 10 },
  }).fields([
    { name: 'document', maxCount: 1 },
    { name: 'documents', maxCount: 10 },
  ])
}

module.exports = { createUploadMiddleware, fileFilter }
