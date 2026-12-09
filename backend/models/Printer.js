const mongoose = require('mongoose')

const printerSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, unique: true },
  capabilities: {
    paperSize: { type: String, default: 'A4' },
    color: { type: Boolean, default: false },
    duplex: { type: Boolean, default: false },
  },
  connection: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: {
    type: String,
    enum: ['online', 'offline', 'busy', 'error', 'unknown'],
    default: 'unknown',
  },
  lastCheckedAt: Date,
}, { timestamps: true })

module.exports = mongoose.model('Printer', printerSchema)
