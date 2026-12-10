const test = require('node:test')
const assert = require('node:assert/strict')
const { getPaymentJobState } = require('../controllers/paymentsController')

test('duplicate verified payment never requeues completed or uncertain print jobs', () => {
  for (const printStatus of ['COMPLETED', 'NEEDS_ADMIN_REVIEW', 'SUBMITTED_TO_PRINTER', 'CANCELLED', 'FAILED']) {
    assert.deepEqual(
      getPaymentJobState(printStatus, 'PAID', 'PAID'),
      { paymentStatus: 'PAID', printStatus },
    )
  }
})

test('payment verification queues only jobs that have not entered print processing', () => {
  assert.deepEqual(
    getPaymentJobState('Payment Pending', 'PENDING', 'PAID'),
    { paymentStatus: 'PAID', printStatus: 'QUEUED' },
  )
  assert.deepEqual(
    getPaymentJobState('QUEUED', 'PENDING', 'PAID'),
    { paymentStatus: 'PAID', printStatus: 'QUEUED' },
  )
})

test('later non-success provider responses cannot downgrade a paid booking', () => {
  assert.deepEqual(
    getPaymentJobState('COMPLETED', 'PAID', 'FAILED'),
    { paymentStatus: 'PAID', printStatus: 'COMPLETED' },
  )
})
