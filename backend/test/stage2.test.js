const test = require('node:test')
const assert = require('node:assert/strict')
const request = require('supertest')
const { app } = require('../server')
const { parsePageSelection } = require('../utils/pageSelection')

test('health endpoint reports service status', async () => {
  const mongoose = require('mongoose')
  const response = await request(app).get('/api/health')
  const ready = mongoose.connection.readyState === 1
  assert.equal(response.status, ready ? 200 : 503)
  assert.equal(response.body.success, ready)
  assert.equal(response.body.data.status, ready ? 'ok' : 'degraded')
})

test('liveness endpoint remains available when MongoDB is disconnected', async () => {
  const response = await request(app).get('/api/health/live')
  assert.equal(response.status, 200)
  assert.equal(response.body.data.status, 'ok')
})

test('unknown API endpoints use centralized 404 handling', async () => {
  const response = await request(app).get('/api/not-a-route')
  assert.equal(response.status, 404)
  assert.equal(response.body.error.code, 'NOT_FOUND')
})

test('page ranges are parsed and deduplicated', () => {
  assert.deepEqual(parsePageSelection('1-5, 2,4,7-9', 10), [1, 2, 3, 4, 5, 7, 8, 9])
})

test('invalid page ranges are rejected', () => {
  assert.throws(() => parsePageSelection('12-15', 10), /Invalid page range/)
})

test('payment create-order endpoint requires a booking ID', async () => {
  const response = await request(app).post('/api/payments/create-order').send({})
  assert.equal(response.status, 400)
  assert.equal(response.body.error.code, 'INVALID_REQUEST')
})

test('agent endpoints reject missing credentials', async () => {
  const response = await request(app).get('/api/agent/jobs/next')
  assert.equal(response.status, 401)
  assert.equal(response.body.error.code, 'UNAUTHORIZED')
})
