import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  FileText,
  Printer,
  RefreshCw,
  Search,
  X,
  XCircle,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  adminDownload,
  adminGet,
  adminPost,
  adminPut,
  getApiError,
} from '../services/api'

const getToken = () => sessionStorage.getItem('ewp-admin-token')

const EDITABLE_SETTINGS_KEYS = [
  'pricePerPage',
  'pricingUnit',
  'maxUploadSizeBytes',
  'maxPageCount',
  'maxCopies',
  'fileRetentionDays',
  'duplexAvailable',
  'defaultOrientation',
  'queuePollingIntervalSeconds',
  'studentPortalUrl',
]

function PageTitle({ title, description, action }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950">{title}</h1>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      {action}
    </div>
  )
}

function ErrorState({ error, onRetry }) {
  if (!error) return null
  return (
    <div role="alert" className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
      <span>{error}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="shrink-0 underline">
          Retry
        </button>
      )}
    </div>
  )
}

function Loading({ label = 'Loading data…' }) {
  return <div className="grid min-h-44 place-items-center text-sm font-semibold text-slate-400">{label}</div>
}

function Empty({ text }) {
  return <div className="p-10 text-center text-sm text-slate-400">{text}</div>
}

function Metric({ label, value, icon: Icon }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <Icon size={18} className="text-blue-600" />
      <p className="mt-3 text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
    </div>
  )
}

function Field({ label, children }) {
  return (
    <label className="block text-sm font-semibold text-slate-700">
      {label}
      {children}
    </label>
  )
}

function ChartCard({ title, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="mb-4 font-bold">{title}</h2>
      {children}
    </section>
  )
}

function CsvButton({ type, setError }) {
  async function download() {
    try {
      const file = await adminDownload(getToken(), `${type}/export.csv`)
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = `ewp-${type}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(getApiError(requestError))
    }
  }

  return (
    <button
      type="button"
      onClick={download}
      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold hover:bg-slate-50"
    >
      <ArrowDownToLine size={16} /> Export {type} CSV
    </button>
  )
}

function Dashboard() {
  const [data, setData] = useState(null)
  const [notifications, setNotifications] = useState([])
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    async function fetchDashboard() {
      try {
        const [metrics, alerts] = await Promise.all([
          adminGet(getToken(), 'dashboard'),
          adminGet(getToken(), 'notifications'),
        ])
        if (active) {
          setData(metrics)
          setNotifications(alerts.slice(0, 4))
          setError('')
        }
      } catch (requestError) {
        if (active) setError(getApiError(requestError))
      }
    }
    fetchDashboard()
    return () => { active = false }
  }, [reloadTick])

  const reload = () => setReloadTick((v) => v + 1)
  if (!data && !error) return <Loading />

  const cards = [
    { label: 'Total print jobs', value: data?.totalJobs ?? '—', icon: FileText, color: 'blue' },
    { label: 'Completed', value: data?.completedJobs ?? '—', icon: CheckCircle2, color: 'emerald' },
    { label: 'Pending / Queued', value: data?.pendingJobs ?? '—', icon: Clock3, color: 'amber' },
    { label: 'Failed', value: data?.failedJobs ?? '—', icon: XCircle, color: 'red' },
    { label: 'Verified revenue', value: `₹${Number(data?.verifiedRevenue || 0).toFixed(2)}`, icon: CircleDollarSign, color: 'violet' },
    { label: 'Demo revenue (simulated)', value: `₹${Number(data?.demoRevenue || 0).toFixed(2)}`, icon: CircleDollarSign, color: 'cyan' },
    { label: 'Pages printed', value: data?.totalPagesPrinted ?? '—', icon: Printer, color: 'indigo' },
    { label: 'Queue length', value: data?.queueLength ?? '—', icon: Clock3, color: 'orange' },
  ]
  const colors = {
    blue: 'bg-blue-50 text-blue-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700',
    red: 'bg-red-50 text-red-700',
    violet: 'bg-violet-50 text-violet-700',
    cyan: 'bg-cyan-50 text-cyan-700',
    indigo: 'bg-indigo-50 text-indigo-700',
    orange: 'bg-orange-50 text-orange-700',
  }

  return (
    <>
      <PageTitle
        title="Dashboard overview"
        description="Live library printing, queue, and payment metrics"
        action={(
          <button
            type="button"
            onClick={reload}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold hover:bg-slate-50"
          >
            <RefreshCw size={15} /> Refresh
          </button>
        )}
      />
      <ErrorState error={error} onRetry={reload} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className={`grid h-10 w-10 place-items-center rounded-xl ${colors[card.color]}`}>
              <card.icon size={19} />
            </div>
            <p className="mt-4 text-sm font-medium text-slate-500">{card.label}</p>
            <p className="mt-1 text-2xl font-bold">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_.8fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold">Printer &amp; agent availability</h2>
          {!data?.agents?.length ? (
            <Empty text="No Print Agent has registered yet." />
          ) : (
            data.agents.map((agent) => (
              <div key={agent.agentId} className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4">
                <div>
                  <p className="font-bold">{agent.printerName || 'Printer not configured'}</p>
                  <p className="text-xs text-slate-500">
                    Agent {agent.agentId} · Last heartbeat {agent.lastHeartbeatAt ? new Date(agent.lastHeartbeatAt).toLocaleString() : 'never'}
                  </p>
                </div>
                <div className="flex gap-2 text-xs font-bold">
                  <span className={`rounded-full px-3 py-1 ${agent.status === 'online' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                    Agent {agent.status}
                  </span>
                  <span className="rounded-full bg-slate-200 px-3 py-1 text-slate-700">
                    Printer {agent.printerStatus}
                  </span>
                </div>
              </div>
            ))
          )}
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-slate-500">Queue</span>
            <strong>{data?.queuePaused ? 'Paused' : 'Running'} · {data?.queueLength || 0} jobs</strong>
          </div>
          {(data?.reviewCount || 0) > 0 && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
              {data.reviewCount} job(s) need physical-outcome review.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">Recent alerts</h2>
            <Link to="/admin/notifications" className="text-xs font-bold text-blue-600">View all</Link>
          </div>
          {!notifications.length ? (
            <Empty text="No active alerts." />
          ) : (
            <div className="mt-3 space-y-3">
              {notifications.map((item, index) => (
                <div key={`${item.type}-${item.reference || index}`} className="rounded-lg border border-slate-100 p-3">
                  <p className="text-sm font-semibold">{item.title}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    {item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

const COMPLETABLE_STATES = new Set([
  'QUEUED',
  'CLAIMED',
  'DOWNLOADING',
  'PROCESSING',
  'SUBMITTING_TO_PRINTER',
  'SUBMITTED_TO_PRINTER',
  'PRINTING',
])

function normalizePaymentBadge(status) {
  const value = String(status || 'PENDING').toUpperCase()
  if (value === 'PAID' || value === 'VERIFIED' || value === 'SIMULATED') {
    return { label: 'PAID', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
  }
  if (value === 'FAILED' || value === 'CANCELLED' || value === 'EXPIRED') {
    return { label: 'FAILED', classes: 'bg-red-50 text-red-700 border-red-200' }
  }
  return { label: 'PENDING', classes: 'bg-amber-50 text-amber-800 border-amber-200' }
}

function isJobPaid(job) {
  return ['PAID', 'verified'].includes(job?.paymentStatus)
}

function isJobCancellable(job) {
  return ['unpaid', 'PENDING', 'FAILED', 'failed', 'cancelled', 'expired'].includes(job.paymentStatus) &&
    ['Awaiting Payment', 'FAILED', 'Failed'].includes(job.printStatus)
}

function Jobs() {
  const [data, setData] = useState([])
  const [pagination, setPagination] = useState(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selected, setSelected] = useState(null)
  const [reviewModal, setReviewModal] = useState(null)
  const [reviewReason, setReviewReason] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    async function fetchJobs() {
      try {
        const result = await adminGet(getToken(), 'jobs', {
          search: search || undefined,
          status: status || undefined,
          from: from || undefined,
          to: to || undefined,
        })
        if (active) {
          setData(result.data)
          setPagination(result.pagination)
          setError('')
        }
      } catch (requestError) {
        if (active) setError(getApiError(requestError))
      }
    }
    fetchJobs()
    return () => { active = false }
  }, [search, status, from, to, reloadTick])

  const reload = () => setReloadTick((v) => v + 1)

  async function runJobAction(jobId, actionName, body = {}) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await adminPost(getToken(), `jobs/${encodeURIComponent(jobId)}/${actionName}`, body)
      setMessage(`Job ${result.jobId} updated to ${result.printStatus}.`)
      reload()
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setBusy(false)
    }
  }

  async function submitReview(event) {
    event.preventDefault()
    if (!reviewModal) return
    await runJobAction(reviewModal.job.jobId, 'complete-review', {
      decision: reviewModal.decision,
      reason: reviewReason,
    })
    setReviewModal(null)
    setReviewReason('')
  }

  async function exportJobsCsv() {
    try {
      const file = await adminDownload(getToken(), 'jobs/export.csv', {
        from: from || undefined,
        to: to || undefined,
      })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = 'ewp-jobs.csv'
      link.click()
      URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(getApiError(requestError))
    }
  }

  return (
    <>
      <PageTitle
        title="Print jobs"
        description={`${pagination?.total ?? 0} total jobs · Confirm physical completion or manage queue items`}
        action={(
          <button
            type="button"
            onClick={reload}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold hover:bg-slate-50"
          >
            <RefreshCw size={15} /> Refresh
          </button>
        )}
      />
      <ErrorState error={error} onRetry={reload} />
      {message && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
          {message}
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search job ID or document"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm"
          />
        </label>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
        >
          <option value="">All statuses</option>
          {[
            'QUEUED', 'CLAIMED', 'DOWNLOADING', 'PROCESSING',
            'SUBMITTING_TO_PRINTER', 'SUBMITTED_TO_PRINTER', 'PRINTING',
            'COMPLETED', 'FAILED', 'NEEDS_ADMIN_REVIEW', 'CANCELLED',
            'Awaiting Payment', 'Payment Pending',
          ].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <input aria-label="From date" type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
        <input aria-label="To date" type="date" value={to} onChange={(event) => setTo(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
        <button
          type="button"
          onClick={exportJobsCsv}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold hover:bg-slate-50"
        >
          <ArrowDownToLine size={16} /> CSV
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[1060px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              {['Booking / document', 'Student', 'Print details', 'Amount', 'Payment status', 'Razorpay Payment ID', 'Payment time', 'Print status', 'Actions'].map((h) => (
                <th key={h} className="px-4 py-3">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((job) => {
              const payBadge = normalizePaymentBadge(job.paymentStatus)
              const studentLabel = job.user?.name || job.user?.identifier || job.user?.email || 'Guest student'
              return (
                <tr key={job.jobId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => setSelected(job)} className="font-bold text-blue-700 hover:underline">
                      {job.jobId}
                    </button>
                    <p className="max-w-44 truncate text-xs text-slate-500">{job.originalFilename}</p>
                  </td>
                  <td className="px-4 py-3 text-xs font-medium text-slate-700">{studentLabel}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {job.selectedPages?.length || job.numberOfPages}p × {job.copies} · {job.orientation} · {job.duplex ? 'Duplex' : 'Single'}
                  </td>
                  <td className="px-4 py-3 font-semibold">₹{Number(job.totalPrice).toFixed(2)}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${payBadge.classes}`}>
                      {payBadge.label}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">{job.razorpayPaymentId || '—'}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                    {job.paymentVerifiedAt ? new Date(job.paymentVerifiedAt).toLocaleString() : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold">{job.printStatus}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      {COMPLETABLE_STATES.has(job.printStatus) && isJobPaid(job) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runJobAction(job.jobId, 'complete', { reason: 'Confirmed completed by administrator' })}
                          className="text-xs font-bold text-emerald-700 hover:underline disabled:opacity-50"
                        >
                          Mark completed
                        </button>
                      )}
                      {job.printStatus === 'FAILED' && isJobPaid(job) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runJobAction(job.jobId, 'retry')}
                          className="text-xs font-bold text-blue-700 hover:underline disabled:opacity-50"
                        >
                          Retry
                        </button>
                      )}
                      {job.printStatus === 'NEEDS_ADMIN_REVIEW' && isJobPaid(job) && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setReviewModal({ job, decision: 'completed' })
                              setReviewReason('Verified physical printout at library printer')
                            }}
                            className="text-xs font-bold text-emerald-700 hover:underline disabled:opacity-50"
                          >
                            Confirm done
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setReviewModal({ job, decision: 'retry' })
                              setReviewReason('Printer checked and cleared for safe retry')
                            }}
                            className="text-xs font-bold text-amber-700 hover:underline disabled:opacity-50"
                          >
                            Review &amp; retry
                          </button>
                        </>
                      )}
                      {isJobCancellable(job) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runJobAction(job.jobId, 'cancel', { reason: 'Cancelled by administrator' })}
                          className="text-xs font-bold text-red-600 hover:underline disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!data.length && <Empty text="No matching print jobs." />}
      </div>

      {pagination && (
        <p className="mt-3 text-xs text-slate-500">
          Page {pagination.page} of {Math.max(1, pagination.pages)} · showing up to {pagination.limit} jobs
        </p>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4" onClick={() => setSelected(null)}>
          <div onClick={(event) => event.stopPropagation()} className="max-h-[85vh] w-full max-w-xl overflow-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold">Job {selected.jobId}</h2>
                <p className="text-xs text-slate-500">{selected.originalFilename}</p>
              </div>
              <button type="button" onClick={() => setSelected(null)} aria-label="Close"><X size={18} /></button>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Print status</dt><dd className="mt-1 font-bold">{selected.printStatus}</dd></div>
              <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Payment status</dt><dd className="mt-1 font-bold">{normalizePaymentBadge(selected.paymentStatus).label}</dd></div>
              <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Razorpay Order ID</dt><dd className="mt-1 font-mono text-xs font-bold">{selected.razorpayOrderId || '—'}</dd></div>
              <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Razorpay Payment ID</dt><dd className="mt-1 font-mono text-xs font-bold">{selected.razorpayPaymentId || '—'}</dd></div>
              <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Selected pages</dt><dd className="mt-1 font-bold">{selected.selectedPages?.join(', ') || '—'}</dd></div>
              <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Copies &amp; amount</dt><dd className="mt-1 font-bold">{selected.copies} · ₹{Number(selected.totalPrice).toFixed(2)}</dd></div>
              <div className="col-span-2 rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Payment verified at</dt><dd className="mt-1 font-semibold">{selected.paymentVerifiedAt ? new Date(selected.paymentVerifiedAt).toLocaleString() : 'Not verified'}</dd></div>
            </dl>
            {selected.errorDetails?.message && (
              <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{selected.errorDetails.message}</p>
            )}
            {selected.statusAudit?.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Status history</p>
                <ul className="mt-2 space-y-2 text-xs">
                  {selected.statusAudit.map((entry, idx) => (
                    <li key={idx} className="rounded-lg border border-slate-100 px-3 py-2">
                      <span className="font-bold">{entry.to}</span>
                      {entry.reason ? ` · ${entry.reason}` : ''}
                      <span className="block text-slate-400">{entry.actor} · {entry.timestamp ? new Date(entry.timestamp).toLocaleString() : ''}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {reviewModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4" onClick={() => setReviewModal(null)}>
          <form onSubmit={submitReview} onClick={(event) => event.stopPropagation()} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">
                {reviewModal.decision === 'completed' ? 'Confirm physical printout' : 'Approve safe job retry'}
              </h2>
              <button type="button" onClick={() => setReviewModal(null)} aria-label="Close"><X size={18} /></button>
            </div>
            <p className="mt-2 text-xs text-slate-500">Job {reviewModal.job.jobId} · {reviewModal.job.originalFilename}</p>
            <label className="mt-4 block text-sm font-semibold">
              Review note (min 8 characters)
              <textarea
                required
                minLength={8}
                rows={3}
                value={reviewReason}
                onChange={(event) => setReviewReason(event.target.value)}
                className="setting-input"
              />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setReviewModal(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold">Cancel</button>
              <button disabled={busy} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                {busy ? 'Saving…' : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}

function Payments() {
  const [data, setData] = useState([])
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    async function fetchPayments() {
      try {
        const result = await adminGet(getToken(), 'payments', {
          search: search || undefined,
          status: status || undefined,
          from: from || undefined,
          to: to || undefined,
        })
        if (active) {
          setData(result.data)
          setError('')
        }
      } catch (requestError) {
        if (active) setError(getApiError(requestError))
      }
    }
    fetchPayments()
    return () => { active = false }
  }, [search, status, from, to, reloadTick])

  const reload = () => setReloadTick((v) => v + 1)

  async function showDetails(id) {
    try {
      setDetail(await adminGet(getToken(), `payments/${encodeURIComponent(id)}`))
    } catch (requestError) {
      setError(getApiError(requestError))
    }
  }

  async function exportPaymentsCsv() {
    try {
      const file = await adminDownload(getToken(), 'payments/export.csv', {
        from: from || undefined,
        to: to || undefined,
      })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = 'ewp-payments.csv'
      link.click()
      URL.revokeObjectURL(url)
    } catch (requestError) {
      setError(getApiError(requestError))
    }
  }

  return (
    <>
      <PageTitle
        title="Payments"
        description="Demo payments are labeled simulated and tracked separately from verified PhonePe revenue."
        action={(
          <button
            type="button"
            onClick={reload}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold hover:bg-slate-50"
          >
            <RefreshCw size={15} /> Refresh
          </button>
        )}
      />
      <ErrorState error={error} onRetry={reload} />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search merchant order, transaction, or job"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm"
          />
        </label>
        <select value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
          <option value="">All statuses</option>
          {['verified', 'simulated', 'pending', 'failed', 'cancelled', 'expired'].map((x) => (
            <option key={x} value={x}>{x}</option>
          ))}
        </select>
        <input aria-label="Payments from date" type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
        <input aria-label="Payments to date" type="date" value={to} onChange={(event) => setTo(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
        <button
          type="button"
          onClick={exportPaymentsCsv}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold hover:bg-slate-50"
        >
          <ArrowDownToLine size={16} /> CSV
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[850px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              {['Merchant order', 'Transaction', 'Print job', 'Amount', 'Status', 'Verification', 'Created'].map((x) => (
                <th key={x} className="px-4 py-3">{x}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((item) => {
              const payBadge = normalizePaymentBadge(item.status)
              return (
                <tr key={item.merchantOrderId}>
                  <td className="px-4 py-3">
                    <button type="button" className="font-mono text-xs font-bold text-blue-700 hover:underline" onClick={() => showDetails(item.merchantOrderId)}>
                      {item.razorpayOrderId || item.merchantOrderId}
                    </button>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{item.razorpayPaymentId || item.transactionId || '—'}</td>
                  <td className="px-4 py-3">{item.job?.jobId ? <Link className="font-semibold text-blue-700" to="/admin/jobs">{item.job.jobId}</Link> : '—'}</td>
                  <td className="px-4 py-3 font-semibold">₹{Number(item.amount).toFixed(2)}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${payBadge.classes}`}>
                      {payBadge.label}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs">{item.verificationStatus}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs">{new Date(item.verifiedAt || item.createdAt).toLocaleString()}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!data.length && <Empty text="No matching payment records." />}
      </div>

      {detail && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4" onClick={() => setDetail(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="font-bold">Payment details</h2>
              <button type="button" onClick={() => setDetail(null)} aria-label="Close"><X size={18} /></button>
            </div>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Order ID</dt><dd className="font-mono text-xs font-bold">{detail.merchantOrderId}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Transaction ID</dt><dd className="font-mono text-xs font-bold">{detail.transactionId || '—'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Amount</dt><dd className="font-bold">₹{Number(detail.amount).toFixed(2)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Status</dt><dd className="font-bold">{detail.status} ({detail.verificationStatus})</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Job</dt><dd className="font-semibold">{detail.job?.jobId || '—'}</dd></div>
              {detail.verification?.demoReference && (
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Demo Ref</dt><dd className="font-mono text-xs">{detail.verification.demoReference}</dd></div>
              )}
            </dl>
          </div>
        </div>
      )}
    </>
  )
}

function PrinterPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [printerName, setPrinterName] = useState('')
  const [busy, setBusy] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    async function fetchPrinter() {
      try {
        const result = await adminGet(getToken(), 'printer')
        if (active) {
          setData(result)
          setPrinterName((prev) => prev || result.agents?.[0]?.printerName || '')
          setError('')
        }
      } catch (requestError) {
        if (active) setError(getApiError(requestError))
      }
    }
    fetchPrinter()
    return () => { active = false }
  }, [reloadTick])

  const reload = () => setReloadTick((v) => v + 1)

  async function toggle() {
    setBusy(true)
    try {
      const result = await adminPost(getToken(), `queue/${data.queuePaused ? 'resume' : 'pause'}`)
      setData((v) => ({ ...v, queuePaused: result.queuePaused }))
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setBusy(false)
    }
  }

  async function configure(event) {
    event.preventDefault()
    await selectPrinter(printerName)
  }

  async function selectPrinter(nameToUse) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await adminPut(getToken(), 'printer/configure', { printerName: nameToUse })
      setMessage(nameToUse === 'AUTO'
        ? 'Switched to automatic connected-printer detection.'
        : `Selected "${nameToUse}". The print agent will apply this on its next heartbeat.`)
      reload()
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setBusy(false)
    }
  }

  async function testConnection() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await adminPost(getToken(), 'printer/test')
      setMessage('Printer test requested. The print agent will report its result on the next heartbeat.')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageTitle
        title="Printer & queue"
        description="Health reflects the latest local print agent heartbeat and printer status."
        action={(
          <button
            type="button"
            onClick={reload}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold hover:bg-slate-50"
          >
            <RefreshCw size={15} /> Refresh
          </button>
        )}
      />
      <ErrorState error={error} onRetry={reload} />
      {message && <p className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{message}</p>}

      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Metric label="Queue" value={data.queuePaused ? 'Paused' : 'Running'} icon={Printer} />
            <Metric label="Jobs waiting / active" value={data.queueLength} icon={Clock3} />
            <Metric label="Agents connected" value={data.agents.filter((a) => a.status === 'online').length} icon={CheckCircle2} />
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-bold">Print Agent &amp; printer</h2>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${data.agents.some((a) => a.status === 'online') ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                  {data.agents.some((a) => a.status === 'online') ? 'Agent online' : 'Agent offline'}
                </span>
              </div>
              {!data.agents.length ? (
                <Empty text="No agent has registered yet. Start the local print agent to process queued jobs." />
              ) : (
                data.agents.map((agent) => (
                  <div key={agent.agentId} className="mt-4 rounded-xl bg-slate-50 p-4">
                    <p className="font-bold">{agent.printerName || 'No printer configured'}</p>
                    <p className="mt-1 text-sm text-slate-500">{agent.name} · {agent.agentId}</p>
                    <p className="mt-2 text-sm">Printer status: <b>{agent.printerStatus}</b></p>
                    <p className="text-xs text-slate-500">Last heartbeat: {agent.lastHeartbeatAt ? new Date(agent.lastHeartbeatAt).toLocaleString() : 'Never'}</p>
                    <p className="text-xs text-slate-500">Current job: {agent.currentJobId || 'None reported'}</p>
                  </div>
                ))
              )}
              <form onSubmit={configure} className="mt-4 flex flex-wrap gap-2">
                <input
                  required
                  value={printerName}
                  onChange={(e) => setPrinterName(e.target.value)}
                  placeholder="Exact installed Windows printer name (e.g. Canon LBP2900)"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
                <button disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                  Save
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => selectPrinter('AUTO')}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Auto-detect
                </button>
              </form>
              {data.agents?.[0]?.availablePrinters?.length > 0 && (
                <div className="mt-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Printers detected on laptop
                  </p>
                  <div className="mt-2 space-y-2">
                    {data.agents[0].availablePrinters.map((item) => {
                      const isActive = data.agents[0].printerName === item.name
                      return (
                        <div key={item.name} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-xs">
                          <div className="min-w-0">
                            <p className="truncate font-bold text-slate-800">
                              {item.name} {item.isVirtual ? '(Virtual)' : '(Physical/USB)'}
                            </p>
                            <p className="truncate text-slate-500">
                              {item.portName || 'Windows'} · {item.driverName || 'Driver'} · Status: <b>{item.status}</b>
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busy || isActive}
                            onClick={() => selectPrinter(item.name)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-bold ${isActive ? 'bg-emerald-100 text-emerald-700' : 'border border-blue-200 bg-white text-blue-700 hover:bg-blue-50'}`}
                          >
                            {isActive ? 'Active' : 'Use printer'}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="font-bold">Queue controls</h2>
              <p className="mt-2 text-sm text-slate-500">Pause prevents the agent from claiming new jobs.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={toggle}
                  className="rounded-xl border border-blue-600 px-4 py-2.5 text-sm font-bold text-blue-700 hover:bg-blue-50"
                >
                  {data.queuePaused ? 'Resume queue' : 'Pause queue'}
                </button>
                <button
                  type="button"
                  disabled={busy || !data.agents.some((a) => a.status === 'online')}
                  onClick={testConnection}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold disabled:opacity-50"
                >
                  Test printer connection
                </button>
              </div>
            </section>
          </div>

          <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold">Recent errors</h2>
            {data.recentErrors?.length ? (
              <div className="mt-3 divide-y divide-slate-100">
                {data.recentErrors.map((item) => (
                  <div key={item.jobId} className="py-3">
                    <p className="font-semibold text-red-700">{item.jobId} · {item.errorDetails?.code}</p>
                    <p className="mt-1 text-sm text-slate-600">{item.errorDetails?.message}</p>
                  </div>
                ))}
              </div>
            ) : (
              <Empty text="No recorded printer errors." />
            )}
          </section>
        </>
      )}
    </>
  )
}

function SettingsPage() {
  const [settings, setSettings] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    async function fetchSettings() {
      try {
        const result = await adminGet(getToken(), 'settings')
        if (active) {
          setSettings(result)
          setError('')
        }
      } catch (requestError) {
        if (active) setError(getApiError(requestError))
      }
    }
    fetchSettings()
    return () => { active = false }
  }, [reloadTick])

  const reload = () => setReloadTick((v) => v + 1)

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const payload = {}
      for (const key of EDITABLE_SETTINGS_KEYS) {
        if (settings[key] !== undefined) {
          payload[key] = settings[key]
        }
      }
      payload.pricePerPage = Number(payload.pricePerPage)
      payload.maxUploadSizeBytes = Number(payload.maxUploadSizeBytes)
      payload.maxPageCount = Number(payload.maxPageCount)
      payload.maxCopies = Number(payload.maxCopies)
      payload.fileRetentionDays = Number(payload.fileRetentionDays)
      payload.queuePollingIntervalSeconds = Number(payload.queuePollingIntervalSeconds)
      payload.duplexAvailable = Boolean(payload.duplexAvailable)

      const updated = await adminPut(getToken(), 'settings', payload)
      setSettings(updated)
      setMessage('Settings saved and recorded in the audit log.')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setBusy(false)
    }
  }

  if (!settings && !error) return <Loading />
  const set = (key, value) => setSettings((current) => ({ ...current, [key]: value }))

  return (
    <>
      <PageTitle title="System settings" description="Changes are validated, persisted in MongoDB, and audit logged." />
      <ErrorState error={error} onRetry={reload} />
      {settings && (
        <form onSubmit={save} className="rounded-2xl border border-slate-200 bg-white p-5 md:p-7">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Price per unit (₹)">
              <input type="number" min="0" max="100000" step="0.01" value={settings.pricePerPage} onChange={(e) => set('pricePerPage', e.target.value)} className="setting-input" />
            </Field>
            <Field label="Pricing unit">
              <select value={settings.pricingUnit || 'printed_side'} onChange={(e) => set('pricingUnit', e.target.value)} className="setting-input">
                <option value="printed_side">Printed side</option>
                <option value="sheet">Physical sheet</option>
              </select>
            </Field>
            <Field label="Maximum upload size (MB)">
              <input type="number" min="0.1" max="100" step="0.1" value={Number((Number(settings.maxUploadSizeBytes) / 1048576).toFixed(2))} onChange={(e) => set('maxUploadSizeBytes', Math.round(Number(e.target.value) * 1048576))} className="setting-input" />
            </Field>
            <Field label="Maximum PDF pages">
              <input type="number" min="1" max="2000" value={settings.maxPageCount} onChange={(e) => set('maxPageCount', e.target.value)} className="setting-input" />
            </Field>
            <Field label="Maximum copies">
              <input type="number" min="1" max="100" value={settings.maxCopies} onChange={(e) => set('maxCopies', e.target.value)} className="setting-input" />
            </Field>
            <Field label="File retention (days)">
              <input type="number" min="1" max="365" value={settings.fileRetentionDays} onChange={(e) => set('fileRetentionDays', e.target.value)} className="setting-input" />
            </Field>
            <Field label="Queue polling interval (seconds)">
              <input type="number" min="5" max="300" value={settings.queuePollingIntervalSeconds} onChange={(e) => set('queuePollingIntervalSeconds', e.target.value)} className="setting-input" />
            </Field>
            <Field label="Default orientation">
              <select value={settings.defaultOrientation} onChange={(e) => set('defaultOrientation', e.target.value)} className="setting-input">
                <option value="preserve">Preserve original</option>
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </Field>
            <Field label="Student QR destination URL">
              <input type="url" required value={settings.studentPortalUrl} onChange={(e) => set('studentPortalUrl', e.target.value)} className="setting-input" />
            </Field>
          </div>

          <label className="mt-5 flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm">
            <input type="checkbox" checked={Boolean(settings.duplexAvailable)} onChange={(e) => set('duplexAvailable', e.target.checked)} className="mt-1" />
            <span>
              <b>Duplex printing is available</b>
              <span className="mt-1 block text-xs text-slate-500">Requires an online print agent confirming driver duplex capability.</span>
            </span>
          </label>

          {message && <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{message}</p>}
          <button disabled={busy} className="mt-5 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">
            {busy ? 'Saving…' : 'Save settings'}
          </button>
        </form>
      )}
    </>
  )
}

function Reports() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [range, setRange] = useState(30)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    async function fetchAnalytics() {
      try {
        const from = new Date(Date.now() - (range - 1) * 86400000).toISOString()
        const result = await adminGet(getToken(), 'analytics', { from })
        if (active) {
          setData(result)
          setError('')
        }
      } catch (requestError) {
        if (active) setError(getApiError(requestError))
      }
    }
    fetchAnalytics()
    return () => { active = false }
  }, [range, reloadTick])

  const reload = () => setReloadTick((v) => v + 1)
  const maxActiveHourJobs = data?.activeHours?.length
    ? Math.max(...data.activeHours.map((x) => x.jobs))
    : 1

  return (
    <>
      <PageTitle
        title="Analytics & reports"
        description="Daily jobs and verified revenue derived from MongoDB records."
        action={(
          <select value={range} onChange={(e) => setRange(Number(e.target.value))} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={365}>Last 12 months</option>
          </select>
        )}
      />
      <ErrorState error={error} onRetry={reload} />
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-5 xl:grid-cols-2">
            <ChartCard title="Daily print jobs">
              {data.jobsByDay?.length ? (
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={data.jobsByDay}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="_id" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="jobs" fill="#2563eb" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Empty text="No jobs in this date range." />
              )}
            </ChartCard>

            <ChartCard title="Daily verified revenue (₹)">
              {data.revenueByDay?.length ? (
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={data.revenueByDay}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                    <YAxis />
                    <Tooltip formatter={(value) => `₹${Number(value).toFixed(2)}`} />
                    <Bar dataKey="revenue" fill="#059669" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Empty text="No non-demo verified revenue in this date range." />
              )}
            </ChartCard>
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-2">
            <ChartCard title="Job state breakdown">
              {data.statusTotals?.length ? (
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart>
                    <Pie data={data.statusTotals} dataKey="count" nameKey="_id" outerRadius={95} label>
                      {data.statusTotals.map((item, index) => (
                        <Cell key={item._id} fill={['#2563eb', '#059669', '#f59e0b', '#ef4444', '#7c3aed', '#0891b2'][index % 6]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <Empty text="No job status data in this date range." />
              )}
            </ChartCard>

            <ChartCard title="Print submission hours (India time)">
              {data.activeHours?.length ? (
                <div className="space-y-3 pt-2">
                  {data.activeHours.map((item) => (
                    <div key={item.hour} className="flex items-center gap-3 text-sm">
                      <span className="w-16 text-slate-500">{String(item.hour).padStart(2, '0')}:00</span>
                      <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-blue-500" style={{ width: `${Math.max(5, (item.jobs / maxActiveHourJobs) * 100)}%` }} />
                      </div>
                      <b>{item.jobs}</b>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty text="No spooler submissions recorded in this date range." />
              )}
            </ChartCard>
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <CsvButton type="jobs" setError={setError} />
            <CsvButton type="payments" setError={setError} />
          </div>
        </>
      )}
    </>
  )
}

function QrCodePage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    async function fetchQr() {
      try {
        const result = await adminGet(getToken(), 'qr-code')
        if (active) {
          setData(result)
          setError('')
        }
      } catch (requestError) {
        if (active) setError(getApiError(requestError))
      }
    }
    fetchQr()
    return () => { active = false }
  }, [reloadTick])

  const reload = () => setReloadTick((v) => v + 1)

  return (
    <>
      <PageTitle title="Library access QR code" description="Points only to the public student printing page." />
      <ErrorState error={error} onRetry={reload} />
      {!data ? (
        <Loading />
      ) : (
        <div className="max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center">
          <img src={data.dataUrl} alt="QR code for student printing homepage" className="mx-auto w-72 max-w-full" />
          <p className="mt-4 break-all text-sm font-semibold text-slate-700">{data.url}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <a download="printease-library-qr.png" href={data.dataUrl} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white">Download QR</a>
            <button type="button" onClick={() => window.print()} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold">Print</button>
            <Link to="/admin/settings" className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold">Change URL</Link>
          </div>
        </div>
      )}
    </>
  )
}

function Notifications() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    async function fetchNotifications() {
      try {
        const result = await adminGet(getToken(), 'notifications')
        if (active) {
          setItems(result)
          setError('')
        }
      } catch (requestError) {
        if (active) setError(getApiError(requestError))
      }
    }
    fetchNotifications()
    return () => { active = false }
  }, [reloadTick])

  const reload = () => setReloadTick((v) => v + 1)

  return (
    <>
      <PageTitle title="Notifications" description="Operational alerts generated from agent, payment, and job state." />
      <ErrorState error={error} onRetry={reload} />
      {!items ? (
        <Loading />
      ) : items.length === 0 ? (
        <Empty text="No active notifications. Everything looks good." />
      ) : (
        <div className="space-y-3">
          {items.map((item, index) => (
            <div key={`${item.type}-${item.reference}-${index}`} className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <AlertTriangle size={18} className={item.severity === 'error' ? 'text-red-600' : 'text-amber-600'} />
              <div>
                <p className="font-bold">{item.title}</p>
                {item.message && <p className="mt-1 text-sm text-slate-600">{item.message}</p>}
                <p className="mt-1 text-xs text-slate-400">
                  {item.reference} {item.createdAt ? `· ${new Date(item.createdAt).toLocaleString()}` : ''}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

export default function AdminSection({ section }) {
  if (section === 'dashboard') return <Dashboard />
  if (section === 'jobs') return <Jobs />
  if (section === 'payments') return <Payments />
  if (section === 'printer') return <PrinterPage />
  if (section === 'settings') return <SettingsPage />
  if (section === 'reports') return <Reports />
  if (section === 'qr') return <QrCodePage />
  if (section === 'notifications') return <Notifications />
  return <Empty text="Admin page not found." />
}
