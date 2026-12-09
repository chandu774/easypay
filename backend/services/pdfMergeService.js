const fs = require('fs/promises')
const path = require('path')
const { PDFDocument } = require('pdf-lib')
const AppError = require('../utils/AppError')

async function mergePdfFiles(files, outputPath, { maxUploadSizeBytes, maxPageCount }) {
  if (!Array.isArray(files) || files.length < 2) {
    throw new AppError('Select at least two PDF files to merge', 400, 'INVALID_FILE_COUNT')
  }
  if (files.some((file) =>
    path.extname(file.originalname).toLowerCase() !== '.pdf' || file.mimetype !== 'application/pdf')) {
    throw new AppError('Multiple-file uploads can only contain PDFs', 400, 'MULTIPLE_FILES_MUST_BE_PDF')
  }

  const totalUploadBytes = files.reduce((total, file) => total + file.size, 0)
  if (totalUploadBytes > maxUploadSizeBytes) {
    throw new AppError(
      `The selected PDFs exceed the combined ${Math.round(maxUploadSizeBytes / 1024 / 1024)} MB upload limit`,
      400,
      'FILE_TOO_LARGE',
    )
  }

  const mergedPdf = await PDFDocument.create()
  let totalPages = 0

  for (const file of files) {
    const bytes = await fs.readFile(file.path)
    if (!bytes.subarray(0, 5).toString('latin1').startsWith('%PDF-')) {
      throw new AppError('One of the selected files is not a valid PDF', 400, 'INVALID_PDF')
    }

    let sourcePdf
    try {
      sourcePdf = await PDFDocument.load(bytes, { updateMetadata: false })
    } catch (error) {
      if (/encrypt|password/i.test(error.message)) {
        throw new AppError('Password-protected PDFs are not supported', 400, 'PASSWORD_PROTECTED_PDF')
      }
      throw new AppError('One of the selected PDFs is corrupted or unsupported', 400, 'INVALID_PDF')
    }

    const pageCount = sourcePdf.getPageCount()
    if (pageCount < 1) throw new AppError('A selected PDF contains no pages', 400, 'EMPTY_PDF')
    totalPages += pageCount
    if (totalPages > maxPageCount) {
      throw new AppError(
        `The merged PDF exceeds the ${maxPageCount}-page limit`,
        400,
        'PAGE_LIMIT_EXCEEDED',
      )
    }

    try {
      const pages = await mergedPdf.copyPages(sourcePdf, sourcePdf.getPageIndices())
      pages.forEach((page) => mergedPdf.addPage(page))
    } catch {
      throw new AppError('A selected PDF could not be merged because it uses unsupported features', 400, 'PDF_MERGE_FAILED')
    }
  }

  const mergedBytes = await mergedPdf.save()
  if (mergedBytes.length > maxUploadSizeBytes) {
    throw new AppError('The merged PDF exceeds the configured file-size limit', 400, 'FILE_TOO_LARGE')
  }
  await fs.writeFile(outputPath, mergedBytes, { flag: 'wx' })
  return { numberOfPages: totalPages }
}

module.exports = { mergePdfFiles }
