const mongoose = require('mongoose')

const auditLogSchema = new mongoose.Schema({
  actorId: { type: String, required: true },
  actorRole: { type: String, required: true },
  action: { type: String, required: true, maxlength: 120 },
  targetType: { type: String, maxlength: 80 },
  targetId: { type: String, maxlength: 160 },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now, index: true },
})

module.exports = mongoose.model('AuditLog', auditLogSchema)
