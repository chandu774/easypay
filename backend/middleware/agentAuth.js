const crypto = require('crypto')
const Agent = require('../models/Agent')
const AppError = require('../utils/AppError')

async function requireAgent(req, res, next) {
  try {
    const token = req.header('X-Agent-Token')
    const agentId = req.header('X-Agent-Id')
    if (!token || !agentId) throw new AppError('Agent authentication required', 401, 'UNAUTHORIZED')
    if (!process.env.AGENT_TOKEN || process.env.AGENT_TOKEN.length < 32) {
      throw new AppError('Agent authentication is not configured securely', 503, 'AGENT_NOT_CONFIGURED')
    }

    const supplied = crypto.createHash('sha256').update(token).digest()
    const configured = crypto.createHash('sha256').update(process.env.AGENT_TOKEN).digest()
    if (!crypto.timingSafeEqual(supplied, configured)) {
      throw new AppError('Invalid agent credentials', 401, 'UNAUTHORIZED')
    }

    const agent = await Agent.findOne({ agentId }).select('+tokenHash')
    if (!agent) throw new AppError('Agent is not registered', 401, 'AGENT_NOT_REGISTERED')
    const storedHash = Buffer.from(agent.tokenHash || '', 'hex')
    const suppliedHash = crypto.createHash('sha256').update(token).digest()
    if (storedHash.length !== suppliedHash.length || !crypto.timingSafeEqual(storedHash, suppliedHash)) {
      throw new AppError('Invalid agent credentials', 401, 'UNAUTHORIZED')
    }

    req.agent = agent
    next()
  } catch (error) {
    next(error)
  }
}

module.exports = { requireAgent }
