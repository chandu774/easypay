import axios from 'axios'

const api = axios.create({
  baseURL: '/api',
  timeout: 120000,
})

export async function uploadPdf(files, onUploadProgress) {
  const formData = new FormData()
  const selectedFiles = Array.isArray(files) ? files : [files]
  if (selectedFiles.length > 1) {
    selectedFiles.forEach((file) => formData.append('documents', file))
  } else if (selectedFiles[0]) {
    formData.append('document', selectedFiles[0])
  }

  const response = await api.post('/jobs/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress,
  })
  return response.data.data
}

export async function getPublicSettings() {
  const response = await api.get('/jobs/settings/public')
  return response.data.data
}

export async function updateJobSettings(jobId, accessToken, settings) {
  const response = await api.put(`/jobs/${jobId}/settings`, settings, {
    headers: { 'X-Job-Token': accessToken },
  })
  return response.data.data
}

export async function createRazorpayOrder(bookingId, accessToken) {
  const response = await api.post('/payments/create-order', { bookingId }, {
    headers: { 'X-Job-Token': accessToken },
  })
  return response.data.data
}

export async function verifyRazorpayPayment(payload, accessToken) {
  const response = await api.post('/payments/verify', payload, {
    headers: { 'X-Job-Token': accessToken },
  })
  return response.data.data
}

export async function getPaymentStatus(merchantOrderId, accessToken) {
  const response = await api.get(`/payments/status/${encodeURIComponent(merchantOrderId)}`, {
    headers: { 'X-Job-Token': accessToken },
  })
  return response.data.data
}

export async function getJobStatus(jobId, accessToken) {
  const response = await api.get(`/jobs/${encodeURIComponent(jobId)}`, {
    headers: { 'X-Job-Token': accessToken },
  })
  return response.data.data
}

export async function getJobPreview(jobId, accessToken) {
  const response = await api.get(`/jobs/${encodeURIComponent(jobId)}/preview`, {
    headers: { 'X-Job-Token': accessToken },
    responseType: 'blob',
  })
  return response.data
}

export async function adminLogin(username, password) {
  const response = await api.post('/admin-auth/login', { username, password })
  return response.data.data
}

export async function adminMe(token) {
  const response = await api.get('/admin-auth/me', { headers: { Authorization: `Bearer ${token}` } })
  return response.data.data.admin
}

export async function adminGet(token, path, params) {
  const response = await api.get(`/admin/${path}`, { params, headers: { Authorization: `Bearer ${token}` } })
  return response.data.data
}

export async function adminPost(token, path, body = {}) {
  const response = await api.post(`/admin/${path}`, body, { headers: { Authorization: `Bearer ${token}` } })
  return response.data.data
}

export async function adminPut(token, path, body) {
  const response = await api.put(`/admin/${path}`, body, { headers: { Authorization: `Bearer ${token}` } })
  return response.data.data
}

export async function adminDownload(token, path, params) {
  const response = await api.get(`/admin/${path}`, {
    params,
    responseType: 'blob',
    headers: { Authorization: `Bearer ${token}` },
  })
  return response.data
}

export function getApiError(error) {
  return error.response?.data?.error?.message
    || (error.code === 'ECONNABORTED' ? 'The upload timed out. Try again.' : null)
    || 'Unable to connect to the print server.'
}
