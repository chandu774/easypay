import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import * as pdfjsLib from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  ArrowLeft,
  Check,
  CreditCard,
  FileText,
  Printer,
  Settings2,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react'
import PdfViewer from '../components/PdfViewer'
import { formatBytes, parsePageSelection } from '../services/pdfUtils'
import { createPayment, getApiError, getJobPreview, getJobStatus, getPublicSettings, updateJobSettings, uploadPdf } from '../services/api'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc

function formatPrintStatus(job) {
  if (job?.printStatus === 'QUEUED') {
    return job.queuePosition ? `In print queue · position ${job.queuePosition}` : 'In print queue'
  }
  return job?.printStatus?.replaceAll('_', ' ').replaceAll('  ', ' ') || 'Awaiting Payment'
}

export default function PrintWorkspace() {
  const inputRef = useRef(null)
  const [file, setFile] = useState(null)
  const [files, setFiles] = useState([])
  const [pendingFiles, setPendingFiles] = useState([])
  const [pdf, setPdf] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [pageMode, setPageMode] = useState('all')
  const [customPages, setCustomPages] = useState('')
  const [copies, setCopies] = useState(1)
  const [orientation, setOrientation] = useState('preserve')
  const [sides, setSides] = useState('single')
  const [job, setJob] = useState(null)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [savingSettings, setSavingSettings] = useState(false)
  const [successMessage, setSuccessMessage] = useState('')
  const [paymentLoading, setPaymentLoading] = useState(false)
  const [settingsSaved, setSettingsSaved] = useState(false)
  const [limits, setLimits] = useState(null)

  useEffect(() => {
    let active = true
    getPublicSettings()
      .then((value) => { if (active) setLimits(value) })
      .catch((cause) => { if (active) setError(getApiError(cause)) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!job?.jobId || !job?.accessToken) return undefined
    let active = true
    async function refreshStatus() {
      try {
        const updated = await getJobStatus(job.jobId, job.accessToken)
        if (active) setJob((current) => ({ ...current, ...updated }))
      } catch {
        // The next status refresh will retry; the previous result remains visible.
      }
    }
    refreshStatus()
    const timer = window.setInterval(refreshStatus, 5000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [job?.jobId, job?.accessToken])

  async function loadPdf(selectedInput) {
    setError('')
    setPdf(null)

    const selectedFiles = Array.isArray(selectedInput)
      ? selectedInput
      : selectedInput
        ? [selectedInput]
        : []
    if (!selectedFiles.length) return
    if (!limits) {
      setError('Print settings are unavailable. Refresh the page and try again.')
      return
    }
    if (selectedFiles.length > 10) {
      setError('Select no more than 10 PDFs at a time.')
      return
    }
    if (selectedFiles.length > 1 && selectedFiles.some((selectedFile) =>
      selectedFile.name.split('.').pop()?.toLowerCase() !== 'pdf' || selectedFile.type !== 'application/pdf')) {
      setError('To merge multiple documents, select PDF files only. Other supported formats can be uploaded one at a time.')
      return
    }
    const selectedFile = selectedFiles[0]
    const extension = selectedFile.name.split('.').pop()?.toLowerCase()
    const supportedExtensions = ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx', 'xlsx', 'pptx']
    if (!supportedExtensions.includes(extension)) {
      setError('Supported formats: PDF, JPG, PNG, DOC, DOCX, XLSX, and PPTX.')
      return
    }
    const totalUploadSize = selectedFiles.reduce((total, item) => total + item.size, 0)
    if (totalUploadSize > limits.maxUploadSizeBytes) {
      setError(`The selected file${selectedFiles.length > 1 ? 's exceed' : ' is larger than'} the ${Math.ceil(limits.maxUploadSizeBytes / 1024 / 1024)} MB upload limit.`)
      return
    }

    setLoading(true)
    setPendingFiles(selectedFiles)
    setUploadProgress(0)
    try {
      setSuccessMessage('')
      const createdJob = await uploadPdf(selectedFiles, (event) => {
        if (event.total) setUploadProgress(Math.round((event.loaded * 100) / event.total))
      })
      setJob(createdJob)
      setFile(selectedFile)
      setFiles(selectedFiles)
      setPendingFiles([])
      setOrientation(createdJob.orientation || limits.defaultOrientation || 'preserve')
      setSettingsSaved(true)
      setSuccessMessage(`${selectedFiles.length > 1 ? `${selectedFiles.length} PDFs merged` : selectedFile.name} uploaded. Preparing preview…`)
      const preview = await getJobPreview(createdJob.jobId, createdJob.accessToken)
      const data = await preview.arrayBuffer()
      const document = await pdfjsLib.getDocument({ data }).promise
      if (document.numPages !== createdJob.numberOfPages) {
        await document.destroy()
        throw new Error('The preview page count did not match the saved print job.')
      }
      setPdf(document)
      setSuccessMessage('Document uploaded and converted. Preview is ready.')
    } catch (cause) {
      setPendingFiles([])
      if (cause?.name === 'PasswordException') {
        setError('This PDF is password-protected. Remove the password and try again.')
      } else {
        setError(cause?.response ? getApiError(cause) : cause?.message || getApiError(cause))
      }
    } finally {
      setLoading(false)
    }
  }

  function removeFile() {
    setFile(null)
    setFiles([])
    setPendingFiles([])
    setPdf(null)
    setError('')
    setJob(null)
    setUploadProgress(0)
    setSuccessMessage('')
    setSettingsSaved(false)
    setCustomPages('')
    setPageMode('all')
    setCopies(1)
    setOrientation(limits?.defaultOrientation || 'preserve')
    setSides('single')
    if (inputRef.current) inputRef.current.value = ''
  }

  async function persistSettings() {
    const updated = await updateJobSettings(job.jobId, job.accessToken, {
      pageSelection: pageMode === 'custom' ? customPages : 'all',
      copies,
      orientation,
      duplex: sides === 'duplex',
    })
    setJob((current) => ({ ...current, ...updated }))
    setSettingsSaved(true)
    return updated
  }

  async function saveSettingsAndContinue() {
    if (!job) return
    setSavingSettings(true)
    setError('')
    setSuccessMessage('')
    try {
      const updated = await persistSettings()
      setSuccessMessage(`Settings saved. ₹${updated.totalPrice} is due. Choose Pay Now to continue.`)
    } catch (settingsError) {
      setError(getApiError(settingsError))
    } finally {
      setSavingSettings(false)
    }
  }

  async function payNow() {
    if (!job?.jobId || !job?.accessToken) return
    setPaymentLoading(true)
    setError('')
    try {
      if (!settingsSaved) await persistSettings()
      const payment = await createPayment(job.jobId, job.accessToken)
      sessionStorage.setItem(`ewp-payment-token:${payment.merchantOrderId}`, job.accessToken)
      sessionStorage.setItem('ewp-current-job', job.jobId)
      window.location.assign(payment.checkoutUrl)
    } catch (paymentError) {
      setError(getApiError(paymentError))
      setPaymentLoading(false)
    }
  }

  let selectedPages = []
  let selectionError = ''
  if (pdf) {
    if (pageMode === 'all') {
      selectedPages = Array.from({ length: pdf.numPages }, (_, index) => index + 1)
    } else {
      try {
        selectedPages = parsePageSelection(customPages, pdf.numPages)
        if (selectedPages.length === 0) selectionError = 'Enter at least one valid page.'
      } catch (cause) {
        selectionError = cause.message
      }
    }
  }

  const printedSides = selectedPages.length * copies
  const pricingUnits = limits?.pricingUnit === 'sheet' && sides === 'duplex'
    ? Math.ceil(selectedPages.length * copies / 2)
    : printedSides
  const totalPrice = pricingUnits * (job?.pricePerPage ?? limits?.pricePerPage ?? 0)
  const settingsLocked = Boolean(job && job.paymentStatus !== 'unpaid')
  const settingsDisabled = !pdf || loading || settingsLocked
  const workflowStep = !job ? 1 : !pdf || !settingsSaved ? 2 : 3
  const workflowSteps = [
    { title: 'Upload files', detail: 'Choose one document or PDFs', icon: Upload },
    { title: 'Preview & settings', detail: 'Check pages and print options', icon: Settings2 },
    { title: 'Pay & track', detail: 'Pay once and follow the queue', icon: CreditCard },
  ]

  return (
    <div className="min-h-screen bg-[#f6f9ff] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 md:px-6">
          <div className="flex items-center gap-3">
            <Link to="/" className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Back home">
              <ArrowLeft size={20} />
            </Link>
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-blue-600 text-white">
              <Printer size={18} />
            </span>
            <div>
              <p className="text-sm font-bold leading-tight">E-Way to Print</p>
              <p className="text-[11px] font-medium text-slate-500">New print request</p>
            </div>
          </div>
          <div className="hidden items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 sm:flex">
            <ShieldCheck size={14} /> Secure workflow
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] p-3 md:p-6">
        <ol aria-label="Print workflow" className="mb-5 grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:gap-4 sm:p-4">
          {workflowSteps.map((step, index) => {
            const stepNumber = index + 1
            const complete = stepNumber < workflowStep
            const active = stepNumber === workflowStep
            const StepIcon = step.icon
            return (
              <li key={step.title} aria-current={active ? 'step' : undefined} className="flex min-w-0 items-center gap-2 sm:gap-3">
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${complete ? 'bg-emerald-100 text-emerald-700' : active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-400'}`}>
                  {complete ? <Check size={17} /> : <StepIcon size={16} />}
                </span>
                <span className="min-w-0">
                  <span className={`block truncate text-xs font-bold sm:text-sm ${active ? 'text-blue-700' : complete ? 'text-emerald-700' : 'text-slate-400'}`}>{step.title}</span>
                  <span className="hidden truncate text-xs text-slate-400 md:block">{step.detail}</span>
                </span>
              </li>
            )
          })}
        </ol>

        {error && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</div>}
        {successMessage && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{successMessage}</div>}

        <div className="grid min-h-[calc(100vh-112px)] gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section className="flex min-h-[620px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            {!file ? (
              <div className="flex flex-1 items-center justify-center p-5 md:p-10">
                <div
                  onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => {
                    event.preventDefault()
                    setDragging(false)
                    loadPdf(Array.from(event.dataTransfer.files || []))
                  }}
                  className={`w-full max-w-2xl rounded-2xl border-2 border-dashed p-8 text-center transition md:p-14 ${
                    dragging ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-slate-50/50'
                  }`}
                >
                  <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-blue-600 text-white shadow-lg shadow-blue-200">
                    {loading ? <span className="h-6 w-6 animate-spin rounded-full border-2 border-white border-t-transparent" /> : <Upload size={27} />}
                  </span>
                  <h1 className="mt-5 text-2xl font-bold">Upload a document to print</h1>
                  <p className="mt-2 text-sm text-slate-500">Choose one supported document, or select multiple PDFs to merge</p>
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    disabled={loading || !limits}
                    className="mt-6 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow-md shadow-blue-100 hover:bg-blue-700 disabled:opacity-60"
                  >
                    {loading ? 'Uploading and converting…' : 'Choose document(s)'}
                  </button>
                  <p className="mt-4 text-xs font-medium text-slate-400">One supported document, or merge up to 10 PDFs · Combined limit {limits ? `${Math.ceil(limits.maxUploadSizeBytes / 1024 / 1024)} MB · ${limits.maxPageCount} pages` : 'loading library settings…'}</p>
                  {loading && pendingFiles.length > 0 && (
                    <div role="status" className="mx-auto mt-6 max-w-md rounded-xl border border-blue-100 bg-white p-4 text-left shadow-sm">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-slate-800">{uploadProgress < 100 ? 'Uploading your files' : 'Preparing your preview'}</p>
                          <p className="mt-1 text-xs text-slate-500">{pendingFiles.length} file{pendingFiles.length === 1 ? '' : 's'} · {formatBytes(pendingFiles.reduce((total, item) => total + item.size, 0))}</p>
                        </div>
                        <span className="text-sm font-bold text-blue-700">{uploadProgress}%</span>
                      </div>
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-blue-100">
                        <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${uploadProgress}%` }} />
                      </div>
                      <p className="mt-2 text-xs text-slate-500">{uploadProgress < 100 ? 'Keep this page open while the upload finishes.' : 'Validating files and creating your print preview…'}</p>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-red-50 text-red-600">
                      <FileText size={18} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{files.length > 1 ? `${files.length} PDFs merged` : file.name}</p>
                      <p className="text-xs text-slate-500">{formatBytes(files.reduce((total, selectedFile) => total + selectedFile.size, 0))} · {pdf?.numPages} pages</p>
                      {files.length > 1 && <p title={files.map((selectedFile) => selectedFile.name).join(' → ')} className="mt-1 truncate text-xs text-slate-500">{files.map((selectedFile) => selectedFile.name).join(' → ')}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {uploadProgress > 0 && uploadProgress < 100 && (
                      <span className="text-xs font-bold text-blue-600">{uploadProgress}% uploaded</span>
                    )}
                    {job && (
                      <span className="hidden rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 sm:inline">
                        Saved
                      </span>
                    )}
                    <button type="button" onClick={removeFile} className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Remove document">
                      <X size={18} />
                    </button>
                  </div>
                </div>
                {loading && !pdf && (
                  <div role="status" className="grid flex-1 place-items-center p-8 text-center">
                    <div>
                      <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
                      <p className="mt-4 text-sm font-bold text-slate-700">Preparing your secure PDF preview…</p>
                      <p className="mt-1 text-xs text-slate-500">Print settings will unlock when the preview is ready.</p>
                    </div>
                  </div>
                )}
                {pdf && <PdfViewer key={job?.jobId || `${file.name}-${file.size}`} pdf={pdf} orientation={orientation} />}
              </>
            )}

            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xlsx,.pptx,application/pdf,image/jpeg,image/png,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation"
              multiple
              className="hidden"
              onChange={(event) => loadPdf(Array.from(event.target.files || []))}
            />
          </section>

          <aside className="h-fit rounded-2xl border border-slate-200 bg-white shadow-sm lg:sticky lg:top-6">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold">Print settings</h2>
              <p className="mt-1 text-xs text-slate-500">{pdf ? 'Review your preview and choose how it prints.' : 'Upload a document to unlock print settings.'}</p>
              {job && (
                <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600">
                  Status: {formatPrintStatus(job)}
                </p>
              )}
              {job?.studentStatusMessage && <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">{job.studentStatusMessage}</p>}
              {job?.printStatus === 'COMPLETED' && <p role="status" className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">Library staff confirmed this job as physically completed.</p>}
            </div>

            <div className="space-y-5 p-5">
              {!pdf && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
                  <p className="text-sm font-bold text-slate-700">Preview first, then customize</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">Page selection, copies, orientation, and pricing will be available after your document is uploaded and validated.</p>
                </div>
              )}
              <fieldset>
                <legend className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Pages</legend>
                <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1">
                  {['all', 'custom'].map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => { setPageMode(mode); setSettingsSaved(false) }}
                      disabled={settingsDisabled}
                      className={`rounded-md px-3 py-2 text-sm font-bold ${pageMode === mode ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500'}`}
                    >
                      {mode === 'all' ? 'All pages' : 'Custom'}
                    </button>
                  ))}
                </div>
                {pageMode === 'custom' && (
                  <div className="mt-3">
                    <input
                      value={customPages}
                      onChange={(event) => { setCustomPages(event.target.value); setSettingsSaved(false) }}
                      placeholder="e.g. 1-5, 7, 9"
                      disabled={settingsDisabled}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
                    />
                    {selectionError && <p className="mt-1.5 text-xs font-semibold text-red-600">{selectionError}</p>}
                  </div>
                )}
              </fieldset>

              <div className="grid grid-cols-2 gap-3">
                <label>
                  <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500">Copies</span>
                  <select value={copies} onChange={(event) => { setCopies(Number(event.target.value)); setSettingsSaved(false) }} disabled={settingsDisabled} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold outline-none focus:border-blue-500">
                    {Array.from({ length: limits?.maxCopies || 1 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
                  </select>
                </label>
                <label>
                  <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500">Orientation</span>
                  <select value={orientation} onChange={(event) => { setOrientation(event.target.value); setSettingsSaved(false) }} disabled={settingsDisabled} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold outline-none focus:border-blue-500">
                    <option value="preserve">Preserve</option>
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </label>
              </div>

              <fieldset>
                <legend className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Printing mode</legend>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { setSides('single'); setSettingsSaved(false) }} disabled={settingsDisabled} className={`rounded-lg border px-3 py-2.5 text-sm font-bold ${sides === 'single' ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600'}`}>
                    Single-sided
                  </button>
                  <button type="button" onClick={() => { setSides('duplex'); setSettingsSaved(false) }} disabled={!limits?.duplexAvailable || settingsDisabled} title={limits?.duplexAvailable ? 'Double-sided printing' : 'Duplex availability is not confirmed by the library'} className={`rounded-lg border px-3 py-2.5 text-sm font-bold ${sides === 'duplex' ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600'} disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400`}>
                    Double-sided
                  </button>
                </div>
                <p className="mt-2 text-xs text-slate-400">
                  Black & white · A4
                  {!limits?.duplexAvailable && ' · Duplex unavailable until printer confirmation'}
                </p>
              </fieldset>

              <div className="rounded-xl bg-slate-50 p-4">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Selected pages</span>
                  <span className="font-bold">{pdf ? selectedPages.length : '—'}</span>
                </div>
                <div className="mt-2 flex justify-between text-sm">
                  <span className="text-slate-500">Copies</span>
                  <span className="font-bold">{copies}</span>
                </div>
                <div className="mt-3 flex items-end justify-between border-t border-slate-200 pt-3">
                  <span className="text-sm font-bold">{settingsSaved ? 'Total' : 'Estimate'}</span>
                  <span className="text-2xl font-bold text-blue-700">{pdf ? `₹${totalPrice}` : '—'}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={!pdf || !job || settingsLocked || settingsSaved || selectedPages.length === 0 || Boolean(selectionError) || savingSettings || paymentLoading}
                onClick={saveSettingsAndContinue}
                className="w-full rounded-xl bg-blue-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-100 hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
              >
                {savingSettings ? 'Saving settings…' : !pdf ? 'Upload a document first' : settingsSaved ? 'Settings saved' : 'Save settings'}
              </button>
              {job && (
                <>
                  <button
                    type="button"
                    disabled={!pdf || paymentLoading || savingSettings || Boolean(selectionError) || selectedPages.length === 0 || job.paymentStatus === 'verified'}
                    onClick={payNow}
                    className="w-full rounded-xl border border-blue-600 bg-white py-3.5 text-sm font-bold text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {paymentLoading ? 'Preparing checkout…' : `Pay Now · ₹${totalPrice}`}
                  </button>
                  {!settingsSaved && <p className="text-center text-xs text-slate-500">Your current print settings will be saved before checkout.</p>}
                </>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  )
}
