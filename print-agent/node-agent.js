const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { createRequire } = require('node:module')

const execFileAsync = promisify(execFile)
const backendRequire = createRequire(path.resolve(__dirname, '..', 'backend', 'package.json'))
const dotenv = backendRequire('dotenv')
const { PDFDocument, degrees } = backendRequire('pdf-lib')

dotenv.config({ path: path.join(__dirname, '.env') })

const BACKEND_URL = (process.env.BACKEND_URL || 'http://localhost:5000').replace(/\/+$/, '')
const AGENT_ID = process.env.AGENT_ID || ''
const AGENT_TOKEN = process.env.AGENT_TOKEN || ''
const CONFIGURED_PRINTER = (process.env.PRINTER_NAME || '').trim()
const SUMATRA_PATH = process.env.SUMATRA_PATH || 'C:\\Program Files\\SumatraPDF\\SumatraPDF.exe'
const POLL_INTERVAL_MS = Math.max(3000, Number(process.env.POLL_INTERVAL_SECONDS || 10) * 1000)
const TEMP_DIR = path.resolve(__dirname, process.env.TEMP_DIRECTORY || 'temp')
const OUTPUT_DIR = path.join(__dirname, 'output')

const VIRTUAL_PRINTERS = new Set([
  'Microsoft Print to PDF',
  'Microsoft XPS Document Writer',
  'OneNote (Desktop)',
  'OneNote (Desktop) - Protected',
  'Fax',
])

let activePrinterName = CONFIGURED_PRINTER
let requestedPrinterName = ''

function validateConfig() {
  if (!AGENT_ID || !AGENT_TOKEN) {
    throw new Error('AGENT_ID and AGENT_TOKEN must be configured in print-agent/.env')
  }
  if (AGENT_TOKEN.length < 32) {
    throw new Error('AGENT_TOKEN must contain at least 32 characters')
  }
  const parsed = new URL(BACKEND_URL)
  const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname.toLowerCase())
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('BACKEND_URL must use HTTPS except for local loopback development')
  }
}

async function apiRequest(method, apiPath, body) {
  const headers = {
    'X-Agent-Id': AGENT_ID,
    'X-Agent-Token': AGENT_TOKEN,
    Accept: 'application/json',
  }
  const init = { method, headers, redirect: 'manual' }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  const res = await fetch(`${BACKEND_URL}${apiPath}`, init)
  if (res.status >= 300 && res.status < 400) {
    throw new Error('Backend redirected agent request; check BACKEND_URL')
  }
  if (!res.ok) {
    let message = await res.text()
    try {
      message = JSON.parse(message)?.error?.message || message
    } catch {}
    throw new Error(`API ${res.status}: ${message}`)
  }
  const contentType = res.headers.get('content-type') || ''
  if (contentType.startsWith('application/pdf')) {
    return Buffer.from(await res.arrayBuffer())
  }
  return res.json()
}

function normalizePrinterStatus(raw, workOffline = false) {
  if (workOffline) return 'offline'
  const text = String(raw || '').toLowerCase()
  if (text === 'normal' || text === '0' || text === 'idle' || text === 'powersave' || text === 'warmingup' || text === 'waiting') return 'online'
  if (text.includes('print') || text.includes('busy') || text.includes('processing')) return 'busy'
  if (text.includes('error') || text.includes('paper') || text.includes('jam') || text.includes('toner') || text.includes('door') || text.includes('intervention') || text.includes('memory')) return 'error'
  if (text.includes('offline') || text.includes('paused') || text.includes('notavailable') || text.includes('deletion')) return 'offline'
  return text ? 'online' : 'unknown'
}

async function discoverWindowsPrinters() {
  try {
    const psScript = '$wmi = @{}; Get-CimInstance Win32_Printer -ErrorAction SilentlyContinue | ForEach-Object { $wmi[$_.Name] = [bool]$_.WorkOffline }; @(Get-Printer | ForEach-Object { [PSCustomObject]@{ name=$_.Name; driverName=$_.DriverName; portName=$_.PortName; rawStatus=$_.PrinterStatus.ToString(); isDefault=[bool]$_.Default; workOffline=([bool]$wmi[$_.Name]) } }) | ConvertTo-Json -Compress'
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-Command', psScript],
      { timeout: 10000, windowsHide: true },
    )
    const trimmed = stdout.trim()
    if (!trimmed) return []
    const parsed = JSON.parse(trimmed)
    const rows = Array.isArray(parsed) ? parsed : [parsed]
    return rows
      .filter((row) => row && typeof row.name === 'string' && row.name.trim())
      .map((row) => {
        const name = row.name.trim()
        const isVirtual = VIRTUAL_PRINTERS.has(name) || /OneNote|Print to PDF|XPS|Fax/i.test(name)
        return {
          name,
          driverName: String(row.driverName || ''),
          portName: String(row.portName || ''),
          status: normalizePrinterStatus(row.rawStatus, Boolean(row.workOffline)),
          rawStatus: row.workOffline ? 'WorkOffline' : String(row.rawStatus || ''),
          isDefault: Boolean(row.isDefault),
          isVirtual,
        }
      })
  } catch (error) {
    console.warn('[PrintAgent] Printer discovery warning:', error.message)
    return []
  }
}

function resolvePrinterSelection(printers) {
  const preferredName = requestedPrinterName || (CONFIGURED_PRINTER && CONFIGURED_PRINTER.toUpperCase() !== 'AUTO' ? CONFIGURED_PRINTER : '')
  if (preferredName) {
    const match = printers.find((p) => p.name === preferredName)
    if (match) {
      return {
        printerName: match.name,
        printerStatus: match.status,
        detail: `Configured printer "${match.name}" (${match.rawStatus || match.status})`,
      }
    }
    return {
      printerName: preferredName,
      printerStatus: 'offline',
      detail: `Configured printer "${preferredName}" is not currently installed on this laptop`,
    }
  }

  // Auto-detect: prefer online physical/USB/network printers connected to the laptop
  const physicalOnlineDefault = printers.find((p) => !p.isVirtual && p.isDefault && p.status === 'online')
  const physicalOnline = printers.find((p) => !p.isVirtual && p.status === 'online')
  const virtualPdfFallback = printers.find((p) => p.name === 'Microsoft Print to PDF' && p.status === 'online')
  const anyOnline = printers.find((p) => p.status === 'online')
  const anyPhysical = printers.find((p) => !p.isVirtual)

  const chosen = physicalOnlineDefault || physicalOnline || virtualPdfFallback || anyOnline || anyPhysical
  if (!chosen) {
    return {
      printerName: '',
      printerStatus: 'offline',
      detail: 'No printers found on this laptop',
    }
  }
  return {
    printerName: chosen.name,
    printerStatus: chosen.status,
    detail: `Auto-selected "${chosen.name}" on ${chosen.portName || 'Windows'} (${chosen.rawStatus || chosen.status})`,
  }
}

async function buildProcessedPdf(sourceBytes, destinationPath, job) {
  if (!sourceBytes.subarray(0, 5).toString('latin1').startsWith('%PDF-')) {
    throw new Error('Downloaded document is not a valid PDF')
  }
  const srcDoc = await PDFDocument.load(sourceBytes, { updateMetadata: false })
  const outDoc = await PDFDocument.create()
  const totalPages = srcDoc.getPageCount()
  const selectedPages = Array.isArray(job.selectedPages) && job.selectedPages.length
    ? job.selectedPages
    : Array.from({ length: totalPages }, (_, i) => i + 1)

  if (selectedPages.some((p) => p < 1 || p > totalPages)) {
    throw new Error('Selected pages exceed document page count')
  }

  const copies = Math.max(1, Number(job.copies || 1))
  const indices = selectedPages.map((p) => p - 1)
  for (let c = 0; c < copies; c += 1) {
    const copied = await outDoc.copyPages(srcDoc, indices)
    for (const page of copied) {
      const { width, height } = page.getSize()
      if (job.orientation === 'portrait' && width > height) {
        page.setRotation(degrees((page.getRotation().angle + 90) % 360))
      } else if (job.orientation === 'landscape' && height > width) {
        page.setRotation(degrees((page.getRotation().angle + 90) % 360))
      }
      outDoc.addPage(page)
    }
  }
  await fsp.writeFile(destinationPath, await outDoc.save())
}

async function submitToPrinter(processedPath, job, targetPrinter) {
  if (VIRTUAL_PRINTERS.has(targetPrinter)) {
    await fsp.mkdir(OUTPUT_DIR, { recursive: true })
    const outPath = path.join(OUTPUT_DIR, `${job.jobId}-printed.pdf`)
    await fsp.copyFile(processedPath, outPath)
    return `Virtual spool output saved for "${targetPrinter}" at ${outPath}`
  }

  if (!fs.existsSync(SUMATRA_PATH)) {
    throw new Error(`SumatraPDF not found at "${SUMATRA_PATH}"`)
  }
  const settings = ['noscale', 'paper=A4', 'monochrome', job.duplex ? 'duplexlong' : 'simplex']
  if (job.orientation === 'portrait' || job.orientation === 'landscape') {
    settings.push(job.orientation)
  }
  await execFileAsync(
    SUMATRA_PATH,
    ['-print-to', targetPrinter, '-silent', '-print-settings', settings.join(','), processedPath],
    { timeout: 60000, windowsHide: true },
  )
  return `Submitted to Windows spooler on "${targetPrinter}" via SumatraPDF`
}

async function processJob(job, targetPrinter) {
  const jobId = job.jobId
  const jobTempDir = await fsp.mkdtemp(path.join(TEMP_DIR, 'ewp-'))
  let spoolerAttempted = false
  try {
    await apiRequest('POST', `/api/agent/jobs/${encodeURIComponent(jobId)}/claim`)
    await apiRequest('POST', `/api/agent/jobs/${encodeURIComponent(jobId)}/status`, {
      status: 'DOWNLOADING',
      reason: 'Downloading authorized PDF',
    })
    const pdfBuffer = await apiRequest('GET', `/api/agent/jobs/${encodeURIComponent(jobId)}/download`)

    await apiRequest('POST', `/api/agent/jobs/${encodeURIComponent(jobId)}/status`, {
      status: 'PROCESSING',
      reason: 'Applying page range, copies, and orientation',
    })
    const processedPath = path.join(jobTempDir, `${jobId}-processed.pdf`)
    await buildProcessedPdf(pdfBuffer, processedPath, job)

    await apiRequest('POST', `/api/agent/jobs/${encodeURIComponent(jobId)}/status`, {
      status: 'SUBMITTING_TO_PRINTER',
      reason: `Submitting to printer "${targetPrinter}"`,
    })
    spoolerAttempted = true
    const spoolDetail = await submitToPrinter(processedPath, job, targetPrinter)

    await apiRequest('POST', `/api/agent/jobs/${encodeURIComponent(jobId)}/status`, {
      status: 'SUBMITTED_TO_PRINTER',
      reason: spoolDetail,
    })
    await apiRequest('POST', `/api/agent/jobs/${encodeURIComponent(jobId)}/status`, {
      status: 'NEEDS_ADMIN_REVIEW',
      reason: `${spoolDetail}. Awaiting physical printout confirmation.`,
    })
    console.log(`[PrintAgent] Job ${jobId}: ${spoolDetail}`)
  } catch (error) {
    console.error(`[PrintAgent] Job ${jobId} error:`, error.message)
    try {
      if (spoolerAttempted) {
        await apiRequest('POST', `/api/agent/jobs/${encodeURIComponent(jobId)}/status`, {
          status: 'NEEDS_ADMIN_REVIEW',
          reason: `Spooler outcome uncertain: ${error.message}`,
        })
      } else {
        await apiRequest('POST', `/api/agent/jobs/${encodeURIComponent(jobId)}/error`, {
          code: 'PRINT_AGENT_ERROR',
          message: error.message,
        })
      }
    } catch (reportError) {
      console.error(`[PrintAgent] Failed to report error for ${jobId}:`, reportError.message)
    }
  } finally {
    await fsp.rm(jobTempDir, { recursive: true, force: true }).catch(() => {})
  }
}

async function registerWithRetry() {
  while (true) {
    try {
      const printers = await discoverWindowsPrinters()
      const initial = resolvePrinterSelection(printers)
      activePrinterName = initial.printerName
      const reg = await apiRequest('POST', '/api/agent/register', {
        agentId: AGENT_ID,
        name: 'Laptop Windows Print Agent',
        printerName: activePrinterName,
        availablePrinters: printers,
      })
      requestedPrinterName = reg?.data?.printerName || ''
      const resolved = resolvePrinterSelection(printers)
      activePrinterName = resolved.printerName
      console.log(`[PrintAgent] Registered ${AGENT_ID}. ${resolved.detail}`)
      return
    } catch (error) {
      console.warn('[PrintAgent] Waiting for backend to register:', error.message)
      await new Promise((resolve) => setTimeout(resolve, 3000))
    }
  }
}

async function main() {
  validateConfig()
  await fsp.mkdir(TEMP_DIR, { recursive: true })
  await registerWithRetry()

  let pollMs = POLL_INTERVAL_MS
  while (true) {
    try {
      const printers = await discoverWindowsPrinters()
      const selection = resolvePrinterSelection(printers)
      if (selection.printerName !== activePrinterName) {
        console.log(`[PrintAgent] Active printer changed: ${selection.detail}`)
      }
      activePrinterName = selection.printerName

      const hb = await apiRequest('POST', '/api/agent/heartbeat', {
        printerName: activePrinterName,
        printerStatus: selection.printerStatus,
        availablePrinters: printers,
        capabilities: { duplex: false },
      })

      requestedPrinterName = hb?.data?.printerName || ''
      const updatedSelection = resolvePrinterSelection(printers)
      activePrinterName = updatedSelection.printerName

      if (hb?.data?.printerTestRequested) {
        await apiRequest('POST', '/api/agent/heartbeat', {
          printerName: activePrinterName,
          printerStatus: updatedSelection.printerStatus,
          availablePrinters: printers,
          capabilities: { duplex: false },
          printerTestResult: {
            status: updatedSelection.printerStatus,
            message: updatedSelection.detail,
          },
        })
      }

      if (updatedSelection.printerStatus === 'online' && activePrinterName) {
        const next = await apiRequest('GET', '/api/agent/jobs/next')
        if (next?.pollIntervalSeconds) {
          pollMs = Math.max(3000, Number(next.pollIntervalSeconds) * 1000)
        }
        if (next?.data) {
          await processJob(next.data, activePrinterName)
          continue
        }
      }
    } catch (error) {
      console.warn('[PrintAgent] Loop warning:', error.message)
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs))
  }
}

main().catch((error) => {
  console.error('[PrintAgent] Fatal error:', error.message)
  process.exit(1)
})
