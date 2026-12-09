const mongoose = require('mongoose')

const settingsSchema = new mongoose.Schema({
  pricePerPage: { type: Number, required: true, default: 1, min: 0 },
  pricingUnit: { type: String, enum: ['printed_side', 'sheet'], default: 'printed_side' },
  maxUploadSizeBytes: { type: Number, required: true, default: 25 * 1024 * 1024, min: 1 },
  maxPageCount: { type: Number, required: true, default: 50, min: 1 },
  maxCopies: { type: Number, required: true, default: 10, min: 1 },
  duplexAvailable: { type: Boolean, default: false },
  fileRetentionDays: { type: Number, required: true, default: 7, min: 1 },
  queuePaused: { type: Boolean, default: false },
  defaultOrientation: { type: String, enum: ['preserve', 'portrait', 'landscape'], default: 'preserve' },
  queuePollingIntervalSeconds: { type: Number, default: 10, min: 5, max: 300 },
  studentPortalUrl: { type: String, default: 'http://localhost:5173/' },
}, { timestamps: true })

module.exports = mongoose.model('Settings', settingsSchema)
