const {
  StandardCheckoutClient,
  StandardCheckoutPayRequest,
  Env,
} = require('@phonepe-pg/pg-sdk-node')
const AppError = require('../utils/AppError')

function getPhonePeClient() {
  const clientId = process.env.PHONEPE_CLIENT_ID
  const clientSecret = process.env.PHONEPE_CLIENT_SECRET
  const clientVersion = Number(process.env.PHONEPE_CLIENT_VERSION)
  const environmentName = String(process.env.PHONEPE_ENV || 'SANDBOX').toUpperCase()

  if (!clientId || !clientSecret || !Number.isInteger(clientVersion) || clientVersion < 1) {
    throw new AppError(
      'PhonePe credentials are not configured. Set PHONEPE_CLIENT_ID, PHONEPE_CLIENT_SECRET, and PHONEPE_CLIENT_VERSION.',
      503,
      'PHONEPE_NOT_CONFIGURED',
    )
  }
  if (!['SANDBOX', 'PRODUCTION'].includes(environmentName)) {
    throw new AppError('PHONEPE_ENV must be SANDBOX or PRODUCTION.', 503, 'PHONEPE_CONFIG_INVALID')
  }
  if (environmentName === 'PRODUCTION') {
    let redirectUrl
    try {
      redirectUrl = new URL(process.env.PHONEPE_REDIRECT_URL)
    } catch {
      throw new AppError('PHONEPE_REDIRECT_URL must be an HTTPS URL in production.', 503, 'PHONEPE_CONFIG_INVALID')
    }
    if (redirectUrl.protocol !== 'https:' || redirectUrl.username || redirectUrl.password) {
      throw new AppError('PHONEPE_REDIRECT_URL must be an HTTPS URL without embedded credentials.', 503, 'PHONEPE_CONFIG_INVALID')
    }
  }

  return StandardCheckoutClient.getInstance(
    clientId,
    clientSecret,
    clientVersion,
    environmentName === 'PRODUCTION' ? Env.PRODUCTION : Env.SANDBOX,
  )
}

async function createCheckoutOrder({ merchantOrderId, amountPaise, redirectUrl }) {
  const client = getPhonePeClient()
  const request = StandardCheckoutPayRequest.builder()
    .merchantOrderId(merchantOrderId)
    .amount(amountPaise)
    .redirectUrl(redirectUrl)
    .message('E-Way to Print library printing')
    .build()

  return client.pay(request)
}

async function getCheckoutOrderStatus(merchantOrderId) {
  const client = getPhonePeClient()
  return client.getOrderStatus(merchantOrderId, true)
}

function validateCheckoutCallback(authorization, responseBody) {
  if (!process.env.PHONEPE_CALLBACK_USERNAME || !process.env.PHONEPE_CALLBACK_PASSWORD) {
    throw new AppError(
      'PhonePe callback credentials are not configured.',
      503,
      'PHONEPE_CALLBACK_NOT_CONFIGURED',
    )
  }
  if (!authorization) {
    throw new AppError('Missing PhonePe callback authorization', 400, 'INVALID_WEBHOOK')
  }

  const client = getPhonePeClient()
  return client.validateCallback(
    process.env.PHONEPE_CALLBACK_USERNAME,
    process.env.PHONEPE_CALLBACK_PASSWORD,
    authorization,
    responseBody,
  )
}

module.exports = {
  createCheckoutOrder,
  getCheckoutOrderStatus,
  validateCheckoutCallback,
}
