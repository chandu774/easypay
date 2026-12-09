const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs/promises')
const os = require('os')
const path = require('path')
const { PDFDocument } = require('pdf-lib')
const AppError = require('../utils/AppError')
const { fileFilter } = require('../middleware/upload')
const { convertDocumentToPdf } = require('../services/documentConversionService')
const { mergePdfFiles } = require('../services/pdfMergeService')

async function writePdf(filePath, pageSizes) {
  const document = await PDFDocument.create()
  pageSizes.forEach(([width, height]) => document.addPage([width, height]))
  await fs.writeFile(filePath, await document.save())
}

test('PNG documents are converted into a one-page A4 PDF', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ewp-image-test-'))
  const sourcePath = path.join(directory, 'image.png')
  const outputPath = path.join(directory, 'converted.pdf')
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
    'base64',
  )
  try {
    await fs.writeFile(sourcePath, png)
    await convertDocumentToPdf({ sourcePath, outputPath, extension: '.png' })
    const pdf = await PDFDocument.load(await fs.readFile(outputPath))
    assert.equal(pdf.getPageCount(), 1)
    assert.ok(pdf.getPage(0).getWidth() > 590)
    assert.ok(pdf.getPage(0).getHeight() > 840)
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
})

test('Office conversion fails explicitly when LibreOffice is unavailable', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ewp-office-test-'))
  const sourcePath = path.join(directory, 'report.docx')
  const outputPath = path.join(directory, 'report.pdf')
  const previousLibreOfficePath = process.env.LIBREOFFICE_PATH
  try {
    await fs.writeFile(sourcePath, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]))
    process.env.LIBREOFFICE_PATH = path.join(directory, 'missing-soffice.exe')
    await assert.rejects(
      convertDocumentToPdf({ sourcePath, outputPath, extension: '.docx' }),
      (error) => error instanceof AppError && error.code === 'DOCUMENT_CONVERSION_UNAVAILABLE',
    )
  } finally {
    if (previousLibreOfficePath === undefined) delete process.env.LIBREOFFICE_PATH
    else process.env.LIBREOFFICE_PATH = previousLibreOfficePath
    await fs.rm(directory, { recursive: true, force: true })
  }
})

test('legacy Word documents are validated and converted through LibreOffice', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ewp-doc-test-'))
  const sourcePath = path.join(directory, 'report.doc')
  const outputPath = path.join(directory, 'report.pdf')
  const previousLibreOfficePath = process.env.LIBREOFFICE_PATH
  const signature = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  try {
    await fs.writeFile(sourcePath, 'not a Word document')
    await assert.rejects(
      convertDocumentToPdf({ sourcePath, outputPath, extension: '.doc' }),
      (error) => error instanceof AppError && error.code === 'INVALID_OFFICE_DOCUMENT',
    )

    await fs.writeFile(sourcePath, Buffer.concat([signature, Buffer.alloc(32)]))
    process.env.LIBREOFFICE_PATH = path.join(directory, 'missing-soffice.exe')
    await assert.rejects(
      convertDocumentToPdf({ sourcePath, outputPath, extension: '.doc' }),
      (error) => error instanceof AppError && error.code === 'DOCUMENT_CONVERSION_UNAVAILABLE',
    )
  } finally {
    if (previousLibreOfficePath === undefined) delete process.env.LIBREOFFICE_PATH
    else process.env.LIBREOFFICE_PATH = previousLibreOfficePath
    await fs.rm(directory, { recursive: true, force: true })
  }
})

test('legacy Word MIME type is accepted only with the .doc extension', async () => {
  const wordFile = { originalname: 'report.doc', mimetype: 'application/msword' }
  const wrongExtension = { originalname: 'report.txt', mimetype: 'application/msword' }
  fileFilter({}, wordFile, (error, accepted) => {
    assert.equal(error, null)
    assert.equal(accepted, true)
  })
  fileFilter({}, wrongExtension, (error) => {
    assert.equal(error.code, 'INVALID_FILE_TYPE')
  })
})

test('unknown document extensions are rejected', async () => {
  await assert.rejects(
    convertDocumentToPdf({ sourcePath: 'unused', outputPath: 'unused', extension: '.exe' }),
    (error) => error instanceof AppError && error.code === 'INVALID_FILE_TYPE',
  )
})

test('multiple PDFs merge in selection order into one PDF', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ewp-merge-test-'))
  const firstPath = path.join(directory, 'first.pdf')
  const secondPath = path.join(directory, 'second.pdf')
  const outputPath = path.join(directory, 'merged.pdf')
  try {
    await writePdf(firstPath, [[300, 400], [310, 410]])
    await writePdf(secondPath, [[600, 700]])
    const files = await Promise.all([firstPath, secondPath].map(async (sourcePath) => ({
      path: sourcePath,
      originalname: path.basename(sourcePath),
      mimetype: 'application/pdf',
      size: (await fs.stat(sourcePath)).size,
    })))

    const result = await mergePdfFiles(files, outputPath, {
      maxUploadSizeBytes: 1024 * 1024,
      maxPageCount: 10,
    })
    const merged = await PDFDocument.load(await fs.readFile(outputPath))
    assert.equal(result.numberOfPages, 3)
    assert.equal(merged.getPageCount(), 3)
    assert.deepEqual(
      merged.getPages().map((page) => [page.getWidth(), page.getHeight()]),
      [[300, 400], [310, 410], [600, 700]],
    )
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
})

test('PDF merge enforces total upload size and combined page limits', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ewp-merge-limits-'))
  const firstPath = path.join(directory, 'first.pdf')
  const secondPath = path.join(directory, 'second.pdf')
  const outputPath = path.join(directory, 'merged.pdf')
  try {
    await writePdf(firstPath, [[300, 400], [310, 410]])
    await writePdf(secondPath, [[600, 700]])
    const files = await Promise.all([firstPath, secondPath].map(async (sourcePath) => ({
      path: sourcePath,
      originalname: path.basename(sourcePath),
      mimetype: 'application/pdf',
      size: (await fs.stat(sourcePath)).size,
    })))
    const totalSize = files.reduce((total, file) => total + file.size, 0)

    await assert.rejects(
      mergePdfFiles(files, outputPath, { maxUploadSizeBytes: totalSize - 1, maxPageCount: 10 }),
      (error) => error instanceof AppError && error.code === 'FILE_TOO_LARGE',
    )
    await assert.rejects(
      mergePdfFiles(files, outputPath, { maxUploadSizeBytes: totalSize, maxPageCount: 2 }),
      (error) => error instanceof AppError && error.code === 'PAGE_LIMIT_EXCEEDED',
    )
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
})

test('multiple-file merge rejects non-PDF inputs and corrupted PDFs', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ewp-merge-invalid-'))
  const validPath = path.join(directory, 'valid.pdf')
  const invalidPath = path.join(directory, 'invalid.pdf')
  const outputPath = path.join(directory, 'merged.pdf')
  try {
    await writePdf(validPath, [[300, 400]])
    await fs.writeFile(invalidPath, 'not a pdf')
    const validFile = { path: validPath, originalname: 'valid.pdf', mimetype: 'application/pdf', size: (await fs.stat(validPath)).size }
    const invalidFile = { path: invalidPath, originalname: 'invalid.pdf', mimetype: 'application/pdf', size: 9 }

    await assert.rejects(
      mergePdfFiles([
        validFile,
        { ...invalidFile, originalname: 'invalid.png', mimetype: 'image/png' },
      ], outputPath, { maxUploadSizeBytes: 1024 * 1024, maxPageCount: 10 }),
      (error) => error instanceof AppError && error.code === 'MULTIPLE_FILES_MUST_BE_PDF',
    )
    await assert.rejects(
      mergePdfFiles([validFile, invalidFile], outputPath, { maxUploadSizeBytes: 1024 * 1024, maxPageCount: 10 }),
      (error) => error instanceof AppError && error.code === 'INVALID_PDF',
    )
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
})
