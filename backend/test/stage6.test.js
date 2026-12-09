const test = require('node:test')
const assert = require('node:assert/strict')
const { getPaymentJobState, isDemoPaymentEnabled } = require('../controllers/paymentsController')

test('simulated payment cannot be enabled in production', () => {
  const previousEnvironment = process.env.NODE_ENV
  const previousDemoSetting = process.env.DEMO_PAYMENT_ENABLED
  try {
    process.env.NODE_ENV = 'production'
    process.env.DEMO_PAYMENT_ENABLED = 'true'
    assert.equal(isDemoPaymentEnabled(), false)
    process.env.NODE_ENV = 'development'
    assert.equal(isDemoPaymentEnabled(), true)
    process.env.DEMO_PAYMENT_ENABLED = 'false'
    assert.equal(isDemoPaymentEnabled(), false)
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousEnvironment
    if (previousDemoSetting === undefined) delete process.env.DEMO_PAYMENT_ENABLED
    else process.env.DEMO_PAYMENT_ENABLED = previousDemoSetting
  }
})

test('duplicate verified payment never requeues completed or uncertain print jobs', () => {
  for (const printStatus of ['COMPLETED', 'NEEDS_ADMIN_REVIEW', 'SUBMITTED_TO_PRINTER', 'CANCELLED', 'FAILED']) {
    assert.deepEqual(
      getPaymentJobState(printStatus, 'verified', 'verified'),
      { paymentStatus: 'verified', printStatus },
    )
  }
})

test('payment verification queues only jobs that have not entered print processing', () => {
  assert.deepEqual(
    getPaymentJobState('Payment Pending', 'pending', 'verified'),
    { paymentStatus: 'verified', printStatus: 'QUEUED' },
  )
  assert.deepEqual(
    getPaymentJobState('QUEUED', 'pending', 'verified'),
    { paymentStatus: 'verified', printStatus: 'QUEUED' },
  )
})

test('later non-success provider responses cannot downgrade a verified payment', () => {
  assert.deepEqual(
    getPaymentJobState('COMPLETED', 'verified', 'failed'),
    { paymentStatus: 'verified', printStatus: 'COMPLETED' },
  )
})
