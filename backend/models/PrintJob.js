const mongoose = require('mongoose')

const printJobSchema = new mongoose.Schema({
  jobId: { type: String, required: true, unique: true, index: true },
  accessTokenHash: { type: String, required: true, select: false },
  originalFilename: { type: String, required: true, maxlength: 255 },
  documentIdentifier: { type: String, required: true, unique: true },
  storedFilePath: { type: String, select: false },
  mimeType: { type: String, default: 'application/pdf' },
  numberOfPages: { type: Number, required: true, min: 1 },
  selectedPages: { type: [Number], default: [] },
  copies: { type: Number, required: true, default: 1, min: 1 },
  orientation: {
    type: String,
    enum: ['preserve', 'portrait', 'landscape'],
    default: 'preserve',
  },
  duplex: { type: Boolean, default: false },
  pricePerPage: { type: Number, required: true, min: 0 },
  totalPrice: { type: Number, required: true, min: 0 },
  paymentStatus: {
    type: String,
    enum: ['unpaid', 'PENDING', 'PAID', 'FAILED', 'pending', 'verified', 'failed', 'cancelled', 'expired'],
    default: 'PENDING',
  },
  paymentProvider: {
    type: String,
    enum: ['RAZORPAY', 'PHONEPE', 'DEMO'],
    default: 'RAZORPAY',
  },
  razorpayOrderId: { type: String, index: true, default: null },
  razorpayPaymentId: { type: String, default: null },
  paymentAmount: { type: Number, min: 0, default: null },
  paymentCurrency: { type: String, default: 'INR' },
  paymentVerifiedAt: { type: Date, default: null },
  printStatus: {
    type: String,
    enum: [
      'Uploaded', 'Awaiting Payment', 'Payment Pending', 'Payment Verified',
      'Waiting in Queue', 'QUEUED', 'CLAIMED', 'DOWNLOADING', 'PROCESSING',
      'SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING', 'COMPLETED', 'FAILED',
      'NEEDS_ADMIN_REVIEW', 'CANCELLED', 'Processing', 'Submitted to Printer',
      'Printing', 'Completed', 'Failed', 'Cancelled',
    ],
    default: 'Awaiting Payment',
  },
  queuePosition: { type: Number, default: null },
  claimedBy: { type: String, default: null },
  claimedAt: Date,
  leaseExpiresAt: Date,
  submittedAt: Date,
  completedAt: Date,
  fileDeletedAt: Date,
  cancellationReason: { type: String, maxlength: 1000 },
  errorDetails: {
    code: String,
    message: String,
    occurredAt: Date,
  },
  statusAudit: [{
    from: String,
    to: { type: String, required: true },
    actor: { type: String, enum: ['system', 'agent', 'admin', 'student'], default: 'system' },
    agentId: String,
    reason: String,
    timestamp: { type: Date, default: Date.now },
  }],
  printer: { type: mongoose.Schema.Types.ObjectId, ref: 'Printer', default: null },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true })

printJobSchema.index({ paymentStatus: 1, printStatus: 1, createdAt: -1 })

module.exports = mongoose.model('PrintJob', printJobSchema)
