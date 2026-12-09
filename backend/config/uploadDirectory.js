const fs = require('fs')
const path = require('path')

const uploadDirectory = path.resolve(
  process.env.UPLOAD_DIRECTORY || path.join(__dirname, '..', 'uploads'),
)

fs.mkdirSync(uploadDirectory, { recursive: true, mode: 0o700 })

module.exports = uploadDirectory
