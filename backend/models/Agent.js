const mongoose = require('mongoose')

const agentSchema = new mongoose.Schema({
  agentId: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  tokenHash: { type: String, required: true, select: false },
  status: { type: String, enum: ['online', 'offline', 'unknown'], default: 'unknown' },
  printerName: { type: String, trim: true, maxlength: 255 },
  requestedPrinterName: { type: String, trim: true, maxlength: 255 },
  availablePrinters: { type: [mongoose.Schema.Types.Mixed], default: [] },
  currentJobId: { type: String, default: null },
  capabilities: {
    duplex: { type: Boolean, default: false },
  },
  printerStatus: { type: String, enum: ['online', 'offline', 'busy', 'error', 'unknown'], default: 'unknown' },
  lastHeartbeatAt: Date,
  printerTestRequested: { type: Boolean, default: false },
  lastPrinterTestAt: Date,
  lastPrinterTestResult: { type: mongoose.Schema.Types.Mixed, default: null },
  registeredAt: { type: Date, default: Date.now },
}, { timestamps: true })

module.exports = mongoose.model('Agent', agentSchema)
