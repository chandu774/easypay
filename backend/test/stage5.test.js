const test = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const request = require('supertest')
const { app } = require('../server')
const { cleanupExpiredDocuments } = require('../services/documentCleanupService')

test('admin populate references are registered with Mongoose', () => {
  const mongoose = require('mongoose')
  assert.equal(mongoose.model('User').modelName, 'User')
  assert.equal(mongoose.model('Printer').modelName, 'Printer')
})

test('admin APIs reject missing credentials and non-admin JWTs', async () => {
  const previousSecret = process.env.ADMIN_JWT_SECRET
  process.env.ADMIN_JWT_SECRET = 'test-secret-with-at-least-thirty-two-characters'
  try {
    const missing = await request(app).get('/api/admin/dashboard')
    assert.equal(missing.status, 401)
    assert.equal(missing.body.error.code, 'UNAUTHORIZED')

    const studentToken = jwt.sign(
      { role: 'student', username: 'student' },
      process.env.ADMIN_JWT_SECRET,
      { subject: 'student-id', issuer: 'e-way-to-print' },
    )
    const forbidden = await request(app)
      .get('/api/admin/dashboard')
      .set('Authorization', `Bearer ${studentToken}`)
    assert.equal(forbidden.status, 403)
    assert.equal(forbidden.body.error.code, 'FORBIDDEN')

    const adminToken = jwt.sign(
      { role: 'admin', username: 'admin' },
      process.env.ADMIN_JWT_SECRET,
      { subject: 'admin-id', issuer: 'e-way-to-print' },
    )
    const identity = await request(app)
      .get('/api/admin-auth/me')
      .set('Authorization', `Bearer ${adminToken}`)
    assert.equal(identity.status, 200)
    assert.equal(identity.body.data.admin.role, 'admin')
  } finally {
    if (previousSecret === undefined) delete process.env.ADMIN_JWT_SECRET
    else process.env.ADMIN_JWT_SECRET = previousSecret
  }
})

test('admin API refuses requests when JWT configuration is too short', async () => {
  const previousSecret = process.env.ADMIN_JWT_SECRET
  const previousEnvironment = process.env.NODE_ENV
  process.env.ADMIN_JWT_SECRET = 'short'
  process.env.NODE_ENV = 'test'
  const token = jwt.sign({ role: 'admin' }, process.env.ADMIN_JWT_SECRET, { subject: 'admin-id' })
  try {
    const response = await request(app)
      .get('/api/admin/dashboard')
      .set('Authorization', `Bearer ${token}`)
    assert.equal(response.status, 503)
    assert.equal(response.body.error.code, 'ADMIN_AUTH_NOT_CONFIGURED')
  } finally {
    if (previousSecret === undefined) delete process.env.ADMIN_JWT_SECRET
    else process.env.ADMIN_JWT_SECRET = previousSecret
    if (previousEnvironment === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousEnvironment
  }
})

test('document cleanup is a safe no-op when MongoDB is disconnected', async () => {
  const mongoose = require('mongoose')
  if (mongoose.connection.readyState === 1) return
  assert.deepEqual(await cleanupExpiredDocuments(), { deleted: 0 })
})
