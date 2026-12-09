const mongoose = require('mongoose')

async function connectDatabase() {
  if (!process.env.MONGODB_URI) {
    console.warn('MONGODB_URI is not configured. Database-backed features are unavailable.')
    return false
  }

  await mongoose.connect(process.env.MONGODB_URI)
  console.log('MongoDB Atlas connected')
  return true
}

module.exports = { connectDatabase }
