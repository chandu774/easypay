const Settings = require('../models/Settings')

async function getSettings() {
  let settings = await Settings.findOne()
  if (!settings) {
    settings = await Settings.create({
      pricePerPage: Number(process.env.PRICE_PER_PAGE || 1),
      maxUploadSizeBytes: Number(process.env.MAX_UPLOAD_SIZE_MB || 25) * 1024 * 1024,
      maxPageCount: Number(process.env.MAX_PAGE_COUNT || 50),
      maxCopies: Number(process.env.MAX_COPIES || 10),
      duplexAvailable: process.env.DUPLEX_AVAILABLE === 'true',
      fileRetentionDays: Number(process.env.FILE_RETENTION_DAYS || 7),
    })
  }
  return settings
}

module.exports = { getSettings }
