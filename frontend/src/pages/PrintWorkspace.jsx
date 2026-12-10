import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import * as pdfjsLib from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  AlertTriangle,
  ArrowLeft,
  CreditCard,
  FileText,
  LoaderCircle,
  Printer,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react'
import PdfViewer from '../components/PdfViewer'
import RazorpayCheckoutCard from '../components/RazorpayCheckoutCard'
import { formatBytes, parsePageSelection } from '../services/pdfUtils'
import {
  createRazorpayOrder,
  getApiError,
  getJobPreview,
  getJobStatus,
  getPublicSettings,
  updateJobSettings,
  uploadPdf,
  verifyRazorpayPayment,
} from '../services/api'
import { loadRazorpayCheckout } from '../services/razorpayCheckout'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc

function formatPrintStatus(job) {
  if (job?.printStatus === 'QUEUED') {
    return job.queuePosition ? `Queued · Position #${job.queuePosition}` : 'Queued for printing'
  }
  return job?.printStatus?.replaceAll('_', ' ').replaceAll('  ', ' ') || 'Awaiting Payment'
}

function isPaidStatus(paymentStatus) {
  return ['PAID', 'verified'].includes(paymentStatus)
}

export default function PrintWorkspace() {
  const inputRef = useRef(null)
  const paymentLockRef = useRef(false)
  const [file, setFile] = useState(null)
  const [files, setFiles] = useState([])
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
  const [settingsSaved, setSettingsSaved] = useState(false)
  const [limits, setLimits] = useState(null)

  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [paymentBusyState, setPaymentBusyState] = useState('idle') // idle | creating | checkout | verifying
  const [paymentError, setPaymentError] = useState('')
  const [dismissMessage, setDismissMessage] = useState('')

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
        // Retry on next interval
      }
    }
    refreshStatus()
    const intervalMs = isPaidStatus(job.paymentStatus) ? 2000 : 5000
    const timer = window.setInterval(refreshStatus, intervalMs)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [job?.jobId, job?.accessToken, job?.paymentStatus])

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
      setError('To merge multiple documents, select PDF files only.')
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
      setError(`The selected file${selectedFiles.length > 1 ? 's exceed' : ' exceeds'} the ${Math.ceil(limits.maxUploadSizeBytes / 1024 / 1024)} MB limit.`)
      return
    }

    setLoading(true)
    setUploadProgress(0)
    try {
      const createdJob = await uploadPdf(selectedFiles, (event) => {
        if (event.total) setUploadProgress(Math.round((event.loaded * 100) / event.total))
      })
      setJob(createdJob)
      setFile(selectedFile)
      setFiles(selectedFiles)
      setOrientation(createdJob.orientation || limits.defaultOrientation || 'preserve')
      setSettingsSaved(true)
      setCheckoutOpen(false)
      setPaymentBusyState('idle')
      setPaymentError('')
      setDismissMessage('')

      const preview = await getJobPreview(createdJob.jobId, createdJob.accessToken)
      const data = await preview.arrayBuffer()
      const document = await pdfjsLib.getDocument({ data }).promise
      if (document.numPages !== createdJob.numberOfPages) {
        await document.destroy()
        throw new Error('The preview page count did not match the saved print job.')
      }
      setPdf(document)
    } catch (cause) {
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
    setPdf(null)
    setError('')
    setJob(null)
    setUploadProgress(0)
    setSettingsSaved(false)
    setCustomPages('')
    setPageMode('all')
    setCopies(1)
    setOrientation(limits?.defaultOrientation || 'preserve')
    setSides('single')
    setCheckoutOpen(false)
    setPaymentBusyState('idle')
    setPaymentError('')
    setDismissMessage('')
    paymentLockRef.current = false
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

  async function startRazorpayCheckout() {
    if (!job?.jobId || !job?.accessToken || paymentLockRef.current) return
    if (isPaidStatus(job.paymentStatus)) return

    paymentLockRef.current = true
    setCheckoutOpen(true)
    setPaymentError('')
    setDismissMessage('')
    setPaymentBusyState('creating')

    try {
      const latestJob = settingsSaved ? job : await persistSettings()
      const order = await createRazorpayOrder(latestJob.jobId, job.accessToken)

      setJob((current) => ({
        ...current,
        paymentStatus: 'PENDING',
        razorpayOrderId: order.orderId,
        paymentAmount: order.amount,
        paymentCurrency: order.currency,
      }))

      sessionStorage.setItem(`ewp-payment-token:${order.orderId}`, job.accessToken)
      sessionStorage.setItem('ewp-current-job', job.jobId)

      const Razorpay = await loadRazorpayCheckout()
      const checkoutKey = import.meta.env.VITE_RAZORPAY_KEY_ID || order.keyId
      if (!checkoutKey || !String(checkoutKey).startsWith('rzp_test_')) {
        throw new Error('Razorpay Test Mode Key ID is missing or invalid.')
      }

      setPaymentBusyState('checkout')
      let callbackHandled = false

      const rzp = new Razorpay({
        key: checkoutKey,
        amount: order.amount,
        currency: order.currency,
        name: 'PrintEase',
        description: `Print booking ${order.bookingId}`,
        order_id: order.orderId,
        notes: {
          bookingId: order.bookingId,
        },
        theme: {
          color: '#2563eb',
        },
        modal: {
          ondismiss: () => {
            if (callbackHandled) return
            paymentLockRef.current = false
            setPaymentBusyState('idle')
            setDismissMessage('Checkout was closed before payment completed. Your booking is saved — click Retry Payment to continue.')
          },
        },
        handler: async (response) => {
          callbackHandled = true
          setPaymentBusyState('verifying')
          setPaymentError('')
          setDismissMessage('')
          try {
            const verified = await verifyRazorpayPayment(
              {
                bookingId: order.bookingId,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              },
              job.accessToken,
            )
            setJob((current) => ({
              ...current,
              paymentStatus: verified.paymentStatus,
              printStatus: verified.printStatus,
              razorpayOrderId: verified.razorpayOrderId,
              razorpayPaymentId: verified.razorpayPaymentId,
              paymentAmount: verified.paymentAmount,
              paymentCurrency: verified.paymentCurrency,
              paymentVerifiedAt: verified.paymentVerifiedAt,
            }))
            setPaymentBusyState('idle')
          } catch (verifyError) {
            setPaymentError(getApiError(verifyError))
            setPaymentBusyState('idle')
          } finally {
            paymentLockRef.current = false
          }
        },
      })

      rzp.on('payment.failed', (failureEvent) => {
        callbackHandled = true
        paymentLockRef.current = false
        setPaymentBusyState('idle')
        const description = failureEvent?.error?.description || 'Payment failed in Razorpay Checkout.'
        setJob((current) => (current ? { ...current, paymentStatus: 'FAILED' } : current))
        setPaymentError(`${description} You can safely retry payment.`)
      })

      rzp.open()
    } catch (cause) {
      paymentLockRef.current = false
      setPaymentBusyState('idle')
      setPaymentError(cause?.response ? getApiError(cause) : cause?.message || 'Unable to start Razorpay checkout.')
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
  const settingsLocked = Boolean(job && isPaidStatus(job.paymentStatus))
  const settingsDisabled = !pdf || loading || settingsLocked || paymentBusyState !== 'idle'
  const showCheckoutView = Boolean(job && (checkoutOpen || isPaidStatus(job.paymentStatus)))

  return (
    <div className="min-h-screen bg-[#f6f9ff] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-4 md:px-6">
          <div className="flex items-center gap-3">
            <Link to="/" className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Back home">
              <ArrowLeft size={19} />
            </Link>
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-blue-600 text-white">
              <Printer size={17} />
            </span>
            <p className="text-sm font-bold">PrintEase</p>
          </div>
          {job && (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
              {formatPrintStatus(job)}
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] p-3 md:p-6">
        {error && (
          <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {error}
          </div>
        )}

        <div className="grid min-h-[calc(100vh-96px)] gap-4 lg:grid-cols-[minmax(0,1fr)_390px]">
          <section className="flex min-h-[540px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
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
                  className={`w-full max-w-xl rounded-2xl border-2 border-dashed p-8 text-center transition md:p-12 ${
                    dragging ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-slate-50/50'
                  }`}
                >
                  <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-600 text-white shadow-md shadow-blue-200">
                    {loading ? <span className="h-6 w-6 animate-spin rounded-full border-2 border-white border-t-transparent" /> : <Upload size={24} />}
                  </span>
                  <h1 className="mt-4 text-xl font-bold sm:text-2xl">Upload document</h1>
                  <p className="mt-1.5 text-sm text-slate-500">PDF, image, or Office file (or up to 10 PDFs)</p>
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    disabled={loading || !limits}
                    className="mt-5 min-h-[48px] rounded-xl bg-blue-600 px-6 py-3 text-sm font-bold text-white shadow-md shadow-blue-100 hover:bg-blue-700 disabled:opacity-60"
                  >
                    {loading ? `Uploading (${uploadProgress}%)…` : 'Choose file(s)'}
                  </button>
                  <p className="mt-3 text-xs text-slate-400">
                    {limits ? `Max ${Math.ceil(limits.maxUploadSizeBytes / 1024 / 1024)} MB · ${limits.maxPageCount} pages` : 'Loading limits…'}
                  </p>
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
                      <p className="text-xs text-slate-500">
                        {formatBytes(files.reduce((total, selectedFile) => total + selectedFile.size, 0))} · {pdf?.numPages || '…'} pages
                      </p>
                    </div>
                  </div>
                  <button type="button" onClick={removeFile} className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Remove document">
                    <X size={18} />
                  </button>
                </div>
                {loading && !pdf && (
                  <div role="status" className="grid flex-1 place-items-center p-8 text-center">
                    <div>
                      <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
                      <p className="mt-3 text-sm font-bold text-slate-700">Preparing preview…</p>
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
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold">{showCheckoutView ? 'Checkout' : 'Print settings'}</h2>
                {job && (
                  <span className="font-mono text-xs font-bold text-slate-500">{job.jobId}</span>
                )}
              </div>
              {job?.studentStatusMessage && (
                <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                  {job.studentStatusMessage}
                </p>
              )}
              {job?.printStatus === 'COMPLETED' && (
                <p role="status" className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                  Print completed. Collect your pages at the desk.
                </p>
              )}
            </div>

            {showCheckoutView && job ? (
              <div className="p-5">
                <RazorpayCheckoutCard
                  job={job}
                  totalPrice={job.totalPrice ?? totalPrice}
                  selectedPagesCount={selectedPages.length || job.selectedPages?.length || job.numberOfPages}
                  copies={copies}
                  orientation={orientation}
                  sides={sides}
                  busyState={paymentBusyState}
                  paymentError={paymentError}
                  dismissMessage={dismissMessage}
                  onPayNow={startRazorpayCheckout}
                  onEditSettings={!isPaidStatus(job.paymentStatus) ? () => setCheckoutOpen(false) : undefined}
                />
              </div>
            ) : (
              <div className="space-y-5 p-5">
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
                  <legend className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Sides</legend>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => { setSides('single'); setSettingsSaved(false) }} disabled={settingsDisabled} className={`rounded-lg border px-3 py-2.5 text-sm font-bold ${sides === 'single' ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600'}`}>
                      Single-sided
                    </button>
                    <button type="button" onClick={() => { setSides('duplex'); setSettingsSaved(false) }} disabled={!limits?.duplexAvailable || settingsDisabled} className={`rounded-lg border px-3 py-2.5 text-sm font-bold ${sides === 'duplex' ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600'} disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400`}>
                      Double-sided
                    </button>
                  </div>
                </fieldset>

                <div className="rounded-xl bg-slate-50 p-4">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-500">Pages × Copies</span>
                    <span className="font-bold">{pdf ? `${selectedPages.length} × ${copies}` : '—'}</span>
                  </div>
                  <div className="mt-2.5 flex items-end justify-between border-t border-slate-200 pt-2.5">
                    <span className="text-sm font-bold">Total</span>
                    <span className="text-2xl font-bold text-blue-700">{pdf ? `₹${totalPrice}` : '—'}</span>
                  </div>
                </div>

                {limits && !limits.razorpayConfigured && (
                  <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
                    <p className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle size={14} /> Razorpay Test Mode not configured
                    </p>
                    <p className="mt-1">Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env to enable payments.</p>
                  </div>
                )}

                <button
                  type="button"
                  disabled={!pdf || !job || paymentBusyState !== 'idle' || Boolean(selectionError) || selectedPages.length === 0 || isPaidStatus(job.paymentStatus)}
                  onClick={startRazorpayCheckout}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-100 hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
                >
                  {paymentBusyState === 'creating' ? (
                    <>
                      <LoaderCircle size={16} className="animate-spin" /> Creating order…
                    </>
                  ) : !pdf ? (
                    'Upload a document first'
                  ) : (
                    <>
                      <CreditCard size={16} /> Pay Now · ₹{totalPrice}
                    </>
                  )}
                </button>

                <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-500">
                  <ShieldCheck size={13} className="text-blue-600" /> Razorpay Test Mode · No real charges
                </p>
              </div>
            )}
          </aside>
        </div>
      </main>
    </div>
  )
}
