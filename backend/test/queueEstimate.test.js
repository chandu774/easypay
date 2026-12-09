const test = require('node:test')
const assert = require('node:assert/strict')
const {
  estimateCompletionMinutes,
  medianCompletedDurationSeconds,
} = require('../utils/queueEstimate')

test('queue completion estimate uses recent median job duration and jobs ahead', () => {
  const completedJobs = [
    { submittedAt: '2026-12-01T10:00:00Z', completedAt: '2026-12-01T10:02:00Z' },
    { submittedAt: '2026-12-02T10:00:00Z', completedAt: '2026-12-02T10:04:00Z' },
    { submittedAt: '2026-12-03T10:00:00Z', completedAt: '2026-12-03T10:03:00Z' },
  ]

  assert.equal(medianCompletedDurationSeconds(completedJobs), 180)
  assert.equal(estimateCompletionMinutes({
    queuePosition: 3,
    activeJobCount: 1,
    completedJobs,
    queuePaused: false,
  }), 12)
})

test('queue estimate is unavailable without valid history or while paused', () => {
  assert.equal(estimateCompletionMinutes({
    queuePosition: 1,
    activeJobCount: 0,
    completedJobs: [],
    queuePaused: false,
  }), null)
  assert.equal(estimateCompletionMinutes({
    queuePosition: 1,
    activeJobCount: 0,
    completedJobs: [{ submittedAt: 'invalid', completedAt: 'invalid' }],
    queuePaused: false,
  }), null)
  assert.equal(estimateCompletionMinutes({
    queuePosition: 1,
    activeJobCount: 0,
    completedJobs: [{ submittedAt: '2026-12-01T10:00:00Z', completedAt: '2026-12-01T10:03:00Z' }],
    queuePaused: true,
  }), null)
})
