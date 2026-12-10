const mongoose = require('mongoose')

const paymentSchema = new mongoose.Schema({
  jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintJob', required: true },
  provider: { type: String, enum: ['RAZORPAY', 'PHONEPE', 'DEMO'], default: 'RAZORPAY' },
  merchantOrderId: { type: String, required: true, unique: true, trim: true },
  razorpayOrderId: { type: String, trim: true, index: true, sparse: true },
  razorpayPaymentId: { type: String, trim: true, default: null },
  razorpaySignatureVerified: { type: Boolean, default: false },
  transactionId: { type: String, trim: true },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, required: true, default: 'INR', enum: ['INR'] },
  status: {
    type: String,
    enum: ['unpaid', 'pending', 'verified', 'simulated', 'failed', 'cancelled', 'expired'],
    default: 'unpaid',
  },
  verificationStatus: {
    type: String,
    enum: ['not_started', 'pending', 'verified', 'simulated', 'failed', 'cancelled', 'amount_mismatch', 'invalid_callback'],
    default: 'not_started',
  },
  failureReason: { type: String, default: null },
  verifiedAt: Date,
  verification: { type: mongoose.Schema.Types.Mixed, default: {} },
  webhook: {
    processed: { type: Boolean, default: false },
    processedAt: Date,
    deliveryCount: { type: Number, default: 0 },
    lastOrderId: String,
    lastReceivedAt: Date,
    processedEventIds: { type: [String], default: [] },
  },
  checkoutUrl: { type: String, select: false },
}, { timestamps: true })

paymentSchema.index({ jobId: 1, status: 1 })
paymentSchema.index({ status: 1, verificationStatus: 1, verifiedAt: -1 })
paymentSchema.index(
  { jobId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'pending' },
  },
)

module.exports = mongoose.model('Payment', paymentSchema)
