const fs = require('fs/promises')
const { createReadStream } = require('fs')
const path = require('path')
const crypto = require('crypto')
const mongoose = require('mongoose')
const { PDFDocument } = require('pdf-lib')
const PrintJob = require('../models/PrintJob')
const Agent = require('../models/Agent')
const AppError = require('../utils/AppError')
const { getSettings } = require('../services/settingsService')
const { parsePageSelection } = require('../utils/pageSelection')
const { estimateCompletionMinutes } = require('../utils/queueEstimate')
const { convertDocumentToPdf } = require('../services/documentConversionService')
const { mergePdfFiles } = require('../services/pdfMergeService')
const uploadDirectory = require('../config/uploadDirectory')

function ensureDatabase() {
  if (mongoose.connection.readyState !== 1) {
    throw new AppError('Database is unavailable. Configure MONGODB_URI and restart the backend.', 503, 'DATABASE_UNAVAILABLE')
  }
}

function toJobResponse(job) {
  return {
    jobId: job.jobId,
    originalFilename: job.originalFilename,
    documentIdentifier: job.documentIdentifier,
    numberOfPages: job.numberOfPages,
    selectedPages: job.selectedPages,
    copies: job.copies,
    orientation: job.orientation,
    duplex: job.duplex,
    pricePerPage: job.pricePerPage,
    totalPrice: job.totalPrice,
    paymentStatus: job.paymentStatus,
    paymentProvider: job.paymentProvider || 'RAZORPAY',
    razorpayOrderId: job.razorpayOrderId || null,
    razorpayPaymentId: job.razorpayPaymentId || null,
    paymentAmount: job.paymentAmount ?? Math.round(Number(job.totalPrice || 0) * 100),
    paymentCurrency: job.paymentCurrency || 'INR',
    paymentVerifiedAt: job.paymentVerifiedAt || null,
    printStatus: job.printStatus,
    studentStatusMessage: ['FAILED', 'Failed'].includes(job.printStatus)
      ? 'The library could not complete this job. Contact the librarian and provide your job ID.'
      : job.printStatus === 'NEEDS_ADMIN_REVIEW'
        ? 'The printer outcome is being checked by library staff.'
        : null,
    statusAudit: job.statusAudit?.slice(-10) || [],
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  }
}

async function getPublicSettings(req, res, next) {
  try {
    ensureDatabase()
    const [settings, agent] = await Promise.all([
      getSettings(),
      Agent.findOne().sort({ lastHeartbeatAt: -1 }).select('printerStatus lastHeartbeatAt capabilities.duplex'),
    ])
    const agentFresh = agent?.lastHeartbeatAt &&
      Date.now() - agent.lastHeartbeatAt.getTime() < 2 * 60 * 1000
    const duplexAvailable = Boolean(settings.duplexAvailable &&
      agentFresh &&
      agent.printerStatus === 'online' &&
      agent.capabilities?.duplex === true)
    res.json({
      success: true,
      data: {
        maxUploadSizeBytes: settings.maxUploadSizeBytes,
        maxPageCount: settings.maxPageCount,
        maxCopies: settings.maxCopies,
        supportedFileTypes: ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx', 'xlsx', 'pptx'],
        pricePerPage: settings.pricePerPage,
        pricingUnit: settings.pricingUnit,
        duplexAvailable,
        defaultOrientation: settings.defaultOrientation,
        printerStatus: agentFresh ? agent.printerStatus : 'unknown',
        razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        razorpayTestMode: String(process.env.RAZORPAY_KEY_ID || '').trim().startsWith('rzp_test_'),
      },
    })
  } catch (error) {
    next(error)
  }
}

async function uploadJob(req, res, next) {
  const singleFiles = req.files?.document || []
  const batchFiles = req.files?.documents || []
  if (singleFiles.length && batchFiles.length) {
    const uploaded = [...singleFiles, ...batchFiles]
    await Promise.all(uploaded.map((file) => fs.unlink(file.path).catch(() => {})))
    return next(new AppError('Upload one document or a batch of PDFs, not both', 400, 'INVALID_UPLOAD_FIELDS'))
  }
  const uploadedFiles = singleFiles.length ? singleFiles : batchFiles
  if (!uploadedFiles.length) return next(new AppError('A supported document file is required', 400, 'MISSING_FILE'))
  if (uploadedFiles.length > 1 && uploadedFiles.some((file) => path.extname(file.originalname).toLowerCase() !== '.pdf')) {
    await Promise.all(uploadedFiles.map((file) => fs.unlink(file.path).catch(() => {})))
    return next(new AppError('Multiple-file uploads can only contain PDFs', 400, 'MULTIPLE_FILES_MUST_BE_PDF'))
  }

  const isMergedBatch = uploadedFiles.length > 1
  const sourceFile = uploadedFiles[0]
  const extension = path.extname(sourceFile.originalname).toLowerCase()
  const documentIdentifier = isMergedBatch
    ? crypto.randomUUID()
    : path.basename(sourceFile.filename, extension)
  const pdfPath = path.join(uploadDirectory, `${documentIdentifier}.pdf`)
  let jobCreated = false
  try {
    ensureDatabase()
    const settings = await getSettings()
    const totalUploadSize = uploadedFiles.reduce((total, file) => total + file.size, 0)
    if (totalUploadSize > settings.maxUploadSizeBytes) {
      throw new AppError(
        `The selected document${uploadedFiles.length > 1 ? 's exceed' : ' exceeds'} the ${Math.round(settings.maxUploadSizeBytes / 1024 / 1024)} MB upload limit`,
        400,
        'FILE_TOO_LARGE',
      )
    }

    if (isMergedBatch) {
      await mergePdfFiles(uploadedFiles, pdfPath, {
        maxUploadSizeBytes: settings.maxUploadSizeBytes,
        maxPageCount: settings.maxPageCount,
      })
    } else {
      await convertDocumentToPdf({ sourcePath: sourceFile.path, outputPath: pdfPath, extension })
    }
    const bytes = await fs.readFile(pdfPath)
    if (bytes.length > settings.maxUploadSizeBytes) {
      throw new AppError('The converted PDF exceeds the configured file-size limit', 400, 'FILE_TOO_LARGE')
    }

    let document
    try {
      document = await PDFDocument.load(bytes, { updateMetadata: false })
    } catch (error) {
      if (/encrypt|password/i.test(error.message)) {
        throw new AppError('Password-protected PDFs are not supported', 400, 'PASSWORD_PROTECTED_PDF')
      }
      throw new AppError('The uploaded PDF is corrupted or unsupported', 400, 'INVALID_PDF')
    }

    const numberOfPages = document.getPageCount()
    if (numberOfPages < 1) throw new AppError('The PDF contains no pages', 400, 'EMPTY_PDF')
    if (numberOfPages > settings.maxPageCount) {
      throw new AppError(
        `The PDF exceeds the ${settings.maxPageCount}-page limit`,
        400,
        'PAGE_LIMIT_EXCEEDED',
      )
    }

    const jobId = `EWP-${crypto.randomBytes(6).toString('hex').toUpperCase()}`
    const accessToken = crypto.randomBytes(32).toString('hex')
    const accessTokenHash = crypto.createHash('sha256').update(accessToken).digest('hex')

    const selectedPages = Array.from({ length: numberOfPages }, (_, index) => index + 1)
    const originalFilename = uploadedFiles
      .map((file) => file.originalname.split(/[\\/]/).pop())
      .join(', ')
      .slice(0, 255)
    const job = await PrintJob.create({
      jobId,
      accessTokenHash,
      originalFilename,
      documentIdentifier,
      storedFilePath: pdfPath,
      mimeType: 'application/pdf',
      numberOfPages,
      selectedPages,
      copies: 1,
      orientation: settings.defaultOrientation || 'preserve',
      duplex: false,
      pricePerPage: settings.pricePerPage,
      totalPrice: numberOfPages * settings.pricePerPage,
      paymentStatus: 'PENDING',
      paymentProvider: 'RAZORPAY',
      paymentAmount: Math.round(numberOfPages * settings.pricePerPage * 100),
      paymentCurrency: 'INR',
      printStatus: 'Awaiting Payment',
    })
    jobCreated = true
    await Promise.all(uploadedFiles
      .filter((file) => file.path !== pdfPath)
      .map((file) => fs.unlink(file.path).catch(() => {})))

    res.status(201).json({
      success: true,
      data: {
        ...toJobResponse(job),
        accessToken,
      },
    })
  } catch (error) {
    if (!jobCreated) {
      await Promise.all(uploadedFiles.map((file) => fs.unlink(file.path).catch(() => {})))
      await fs.unlink(pdfPath).catch(() => {})
    }
    next(error)
  }
}

async function getJob(req, res, next) {
  try {
    const job = req.printJob
    let queuePosition = null
    let estimatedCompletionMinutes = null
    let queuePaused = false
    if (['PAID', 'verified'].includes(job.paymentStatus) && job.printStatus === 'QUEUED') {
      const activePrintStates = ['CLAIMED', 'DOWNLOADING', 'PROCESSING', 'SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING']
      const sampleCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
      const [ahead, activeJobCount, completedJobs, settings] = await Promise.all([
        PrintJob.countDocuments({
          paymentStatus: { $in: ['PAID', 'verified'] },
          printStatus: 'QUEUED',
          $or: [
            { createdAt: { $lt: job.createdAt } },
            { createdAt: job.createdAt, _id: { $lt: job._id } },
          ],
        }),
        PrintJob.countDocuments({
          paymentStatus: { $in: ['PAID', 'verified'] },
          printStatus: { $in: activePrintStates },
        }),
        PrintJob.find({
          paymentStatus: { $in: ['PAID', 'verified'] },
          printStatus: { $in: ['COMPLETED', 'Completed'] },
          submittedAt: { $ne: null },
          completedAt: { $gte: sampleCutoff, $lte: new Date() },
        })
          .select('submittedAt completedAt')
          .sort({ completedAt: -1 })
          .limit(20)
          .lean(),
        getSettings(),
      ])
      queuePosition = ahead + 1
      queuePaused = settings.queuePaused
      estimatedCompletionMinutes = estimateCompletionMinutes({
        queuePosition,
        activeJobCount,
        completedJobs,
        queuePaused,
      })
    }
    res.json({
      success: true,
      data: {
        ...toJobResponse(job),
        queuePosition,
        queuePaused,
        estimatedCompletionMinutes,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function getJobPreview(req, res, next) {
  try {
    const job = req.printJob
    if (!job.storedFilePath || job.fileDeletedAt) {
      throw new AppError('The document preview is no longer available', 404, 'DOCUMENT_NOT_FOUND')
    }
    res.type('application/pdf')
    res.setHeader('Content-Disposition', 'inline; filename="print-preview.pdf"')
    res.setHeader('Cache-Control', 'private, no-store')
    const stream = createReadStream(job.storedFilePath)
    stream.on('error', next)
    stream.pipe(res)
  } catch (error) {
    next(error)
  }
}

async function listJobs(req, res) {
  ensureDatabase()
  const page = Math.max(1, Number(req.query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20))
  const filter = {}
  if (req.query.paymentStatus) filter.paymentStatus = req.query.paymentStatus
  if (req.query.printStatus) filter.printStatus = req.query.printStatus

  const [jobs, total] = await Promise.all([
    PrintJob.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    PrintJob.countDocuments(filter),
  ])

  res.json({
    success: true,
    data: jobs.map(toJobResponse),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  })
}

async function updateSettings(req, res, next) {
  try {
    ensureDatabase()
    const settings = await getSettings()
    const job = req.printJob
    const { selectedPages, pageSelection, copies, orientation, duplex } = req.body

    if (['PAID', 'verified'].includes(job.paymentStatus)) {
      throw new AppError('Print settings cannot be changed after payment has been verified', 409, 'SETTINGS_LOCKED')
    }
    if (copies === undefined && !selectedPages && !pageSelection && orientation === undefined && duplex === undefined) {
      throw new AppError('At least one print setting is required', 400, 'NO_SETTINGS')
    }
    if (copies !== undefined) {
      if (!Number.isInteger(copies) || copies < 1 || copies > settings.maxCopies) {
        throw new AppError(`Copies must be between 1 and ${settings.maxCopies}`, 400, 'INVALID_COPIES')
      }
      job.copies = copies
    }
    if (orientation !== undefined) {
      if (!['preserve', 'portrait', 'landscape'].includes(orientation)) {
        throw new AppError('Invalid orientation', 400, 'INVALID_ORIENTATION')
      }
      job.orientation = orientation
    }
    if (duplex !== undefined) {
      if (typeof duplex !== 'boolean') throw new AppError('Duplex must be true or false', 400, 'INVALID_DUPLEX')
      if (duplex) {
        const duplexAgent = await Agent.findOne({
          printerStatus: 'online',
          'capabilities.duplex': true,
          lastHeartbeatAt: { $gte: new Date(Date.now() - 2 * 60 * 1000) },
        })
        if (!settings.duplexAvailable || !duplexAgent) {
          throw new AppError('Double-sided printing is not confirmed by the active printer', 400, 'DUPLEX_UNAVAILABLE')
        }
      }
      job.duplex = duplex
    }

    if (selectedPages !== undefined || pageSelection !== undefined) {
      let parsed
      if (pageSelection === 'all') {
        parsed = Array.from({ length: job.numberOfPages }, (_, index) => index + 1)
      } else {
      try {
        parsed = parsePageSelection(
          pageSelection !== undefined ? pageSelection : selectedPages,
          job.numberOfPages,
        )
      } catch (error) {
        throw new AppError(error.message, 400, 'INVALID_PAGE_SELECTION')
      }
      }
      job.selectedPages = parsed
    }

    const totalPrintedPages = settings.pricingUnit === 'sheet' && job.duplex
      ? Math.ceil(job.selectedPages.length * job.copies / 2)
      : job.selectedPages.length * job.copies
    job.pricePerPage = settings.pricePerPage
    job.totalPrice = totalPrintedPages * settings.pricePerPage
    job.paymentAmount = Math.round(job.totalPrice * 100)
    await job.save()

    res.json({ success: true, data: toJobResponse(job) })
  } catch (error) {
    next(error)
  }
}

module.exports = { getPublicSettings, uploadJob, getJob, getJobPreview, listJobs, updateSettings }
