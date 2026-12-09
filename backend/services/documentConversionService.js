const fs = require('fs/promises')
const os = require('os')
const path = require('path')
const { promisify } = require('util')
const { execFile } = require('child_process')
const { pathToFileURL } = require('url')
const { PDFDocument } = require('pdf-lib')
const AppError = require('../utils/AppError')

const execFileAsync = promisify(execFile)
const officeExtensions = new Set(['.doc', '.docx', '.xlsx', '.pptx'])
const officeSignatures = {
  '.doc': Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  '.docx': Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  '.xlsx': Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  '.pptx': Buffer.from([0x50, 0x4b, 0x03, 0x04]),
}

async function convertImageToPdf(sourcePath, outputPath, extension) {
  const bytes = await fs.readFile(sourcePath)
  const pdf = await PDFDocument.create()
  let image
  try {
    if (extension === '.png') image = await pdf.embedPng(bytes)
    else image = await pdf.embedJpg(bytes)
  } catch {
    throw new AppError('The uploaded image is invalid or unsupported', 400, 'INVALID_IMAGE')
  }

  const pageWidth = 595.28
  const pageHeight = 841.89
  const scale = Math.min(pageWidth / image.width, pageHeight / image.height)
  const width = image.width * scale
  const height = image.height * scale
  const page = pdf.addPage([pageWidth, pageHeight])
  page.drawImage(image, {
    x: (pageWidth - width) / 2,
    y: (pageHeight - height) / 2,
    width,
    height,
  })
  await fs.writeFile(outputPath, await pdf.save())
}

async function convertOfficeToPdf(sourcePath, outputPath, extension) {
  const signature = officeSignatures[extension]
  const header = Buffer.alloc(signature.length)
  const fileHandle = await fs.open(sourcePath, 'r')
  try {
    await fileHandle.read(header, 0, header.length, 0)
  } finally {
    await fileHandle.close()
  }
  if (!header.equals(signature)) {
    throw new AppError('The uploaded Office document is invalid', 400, 'INVALID_OFFICE_DOCUMENT')
  }

  const executable = process.env.LIBREOFFICE_PATH || 'soffice'
  const tempDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'ewp-convert-'))
  const convertedPath = path.join(
    tempDirectory,
    `${path.basename(sourcePath, extension)}.pdf`,
  )
  const profileDirectory = path.join(tempDirectory, 'profile')

  try {
    await execFileAsync(executable, [
      `-env:UserInstallation=${pathToFileURL(profileDirectory).href}`,
      '--headless',
      '--nologo',
      '--nodefault',
      '--nofirststartwizard',
      '--convert-to',
      'pdf',
      '--outdir',
      tempDirectory,
      sourcePath,
    ], { timeout: 90000, windowsHide: true, maxBuffer: 1024 * 1024 })
    await fs.copyFile(convertedPath, outputPath)
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new AppError(
        'Office document conversion is unavailable. Install LibreOffice on the backend host or set LIBREOFFICE_PATH.',
        503,
        'DOCUMENT_CONVERSION_UNAVAILABLE',
      )
    }
    if (error.killed || error.signal === 'SIGTERM') {
      throw new AppError('Office document conversion timed out', 400, 'DOCUMENT_CONVERSION_TIMEOUT')
    }
    throw new AppError('The Office document is invalid or could not be converted', 400, 'DOCUMENT_CONVERSION_FAILED')
  } finally {
    await fs.rm(tempDirectory, { recursive: true, force: true })
  }
}

async function convertDocumentToPdf({ sourcePath, outputPath, extension }) {
  if (extension === '.pdf') {
    const bytes = await fs.readFile(sourcePath)
    if (!bytes.subarray(0, 5).toString('latin1').startsWith('%PDF-')) {
      throw new AppError('The uploaded file is not a valid PDF', 400, 'INVALID_PDF')
    }
    if (sourcePath !== outputPath) await fs.rename(sourcePath, outputPath)
    return
  }

  if (['.jpg', '.jpeg', '.png'].includes(extension)) {
    await convertImageToPdf(sourcePath, outputPath, extension === '.jpeg' ? '.jpg' : extension)
    return
  }

  if (officeExtensions.has(extension)) {
    await convertOfficeToPdf(sourcePath, outputPath, extension)
    return
  }

  throw new AppError('Unsupported document format', 400, 'INVALID_FILE_TYPE')
}

module.exports = { convertDocumentToPdf }
