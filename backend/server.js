require('dotenv').config()

const fs = require('fs')
const path = require('path')
const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const rateLimit = require('express-rate-limit')
const mongoose = require('mongoose')
const { connectDatabase } = require('./config/database')
const jobsRoutes = require('./routes/jobsRoutes')
const paymentsRoutes = require('./routes/paymentsRoutes')
const agentRoutes = require('./routes/agentRoutes')
const adminRoutes = require('./routes/adminRoutes')
const adminAuthRoutes = require('./routes/adminAuthRoutes')
const { seedAdminAccount } = require('./services/adminAuthService')
const { startDocumentCleanup } = require('./services/documentCleanupService')
const { handleWebhook } = require('./controllers/paymentsController')
const { notFound, errorHandler } = require('./middleware/errorHandler')

const app = express()
const port = Number(process.env.PORT || 5000)
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false)

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
      frameSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
      connectSrc: [
        "'self'",
        'https://api.razorpay.com',
        'https://checkout.razorpay.com',
        'https://lumberjack.razorpay.com',
        'https://lumberjack-cx.razorpay.com',
      ],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://*.razorpay.com'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      workerSrc: ["'self'", 'blob:'],
    },
  },
}))
app.use(cors({
  origin: process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(',').map((item) => item.trim()) : 'http://localhost:5173',
  methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Job-Token'],
}))

const webhookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
})
app.post('/api/payments/webhook', express.raw({ type: '*/*', limit: '1mb' }), webhookLimiter, handleWebhook)
app.use(express.json({ limit: '1mb' }))
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 200,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
}))

app.get('/api/health/live', (req, res) => {
  res.json({ success: true, data: { status: 'ok', timestamp: new Date().toISOString() } })
})

app.get('/api/health', (req, res) => {
  const databaseStates = ['disconnected', 'connected', 'connecting', 'disconnecting']
  const ready = mongoose.connection.readyState === 1
  res.status(ready ? 200 : 503).json({
    success: ready,
    data: {
      status: ready ? 'ok' : 'degraded',
      database: databaseStates[mongoose.connection.readyState] || 'unknown',
      timestamp: new Date().toISOString(),
    },
  })
})

app.use('/api/jobs', jobsRoutes)
app.use('/api/payments', paymentsRoutes)
app.use('/api/agent', agentRoutes)
app.use('/api/admin-auth', adminAuthRoutes)
app.use('/api/admin', adminRoutes)

const frontendDistDir = path.resolve(__dirname, '..', 'frontend', 'dist')
if (fs.existsSync(path.join(frontendDistDir, 'index.html'))) {
  app.use(express.static(frontendDistDir))
  app.use((req, res, next) => {
    if (req.path.startsWith('/api') || !['GET', 'HEAD'].includes(req.method)) return next()
    res.sendFile(path.join(frontendDistDir, 'index.html'))
  })
}

app.use(notFound)
app.use(errorHandler)

async function start() {
  try {
    await connectDatabase()
    if (mongoose.connection.readyState === 1) {
      await seedAdminAccount()
      startDocumentCleanup()
    }
  } catch (error) {
    console.error(`MongoDB connection failed: ${error.message}`)
  }

  app.listen(port, () => {
    console.log(`E-Way to Print backend listening on http://localhost:${port}`)
  })
}

if (require.main === module) {
  start()
}

module.exports = { app, start }
