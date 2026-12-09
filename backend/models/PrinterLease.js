const mongoose = require('mongoose')

const printerLeaseSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'single-printer' },
  agentId: { type: String, required: true },
  jobId: { type: String, required: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true })

module.exports = mongoose.model('PrinterLease', printerLeaseSchema)
