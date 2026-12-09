import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Clock3, Printer, RefreshCw } from 'lucide-react'
import { getApiError, getJobStatus } from '../services/api'

const terminalStates = new Set(['COMPLETED', 'FAILED', 'NEEDS_ADMIN_REVIEW', 'CANCELLED', 'Completed', 'Failed'])

function formatEstimate(minutes) {
  if (minutes < 60) return `About ${minutes} min`
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  return remainingMinutes ? `About ${hours} hr ${remainingMinutes} min` : `About ${hours} hr`
}

function statusLabel(status) {
  return String(status || 'Checking queue').replaceAll('_', ' ')
}

export default function PrintQueue() {
  const [searchParams] = useSearchParams()
  const jobId = searchParams.get('jobId')
  const merchantOrderId = searchParams.get('merchantOrderId')
  const accessToken = merchantOrderId
    ? sessionStorage.getItem(`ewp-payment-token:${merchantOrderId}`)
    : null
  const [job, setJob] = useState(null)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const refresh = useCallback(async () => {
    if (!jobId || !accessToken) return
    setRefreshing(true)
    try {
      setJob(await getJobStatus(jobId, accessToken))
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setRefreshing(false)
    }
  }, [jobId, accessToken])

  useEffect(() => {
    if (!jobId || !accessToken || terminalStates.has(job?.printStatus)) return undefined
    let active = true
    async function load() {
      try {
        const result = await getJobStatus(jobId, accessToken)
        if (active) {
          setJob(result)
          setError('')
        }
      } catch (requestError) {
        if (active) setError(getApiError(requestError))
      }
    }
    load()
    const timer = window.setInterval(load, 5000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [jobId, accessToken, job?.printStatus])

  const accessError = !jobId || !accessToken
    ? 'This browser session cannot access this print job. Return to the payment confirmation link on the same device.'
    : ''
  const queued = job?.printStatus === 'QUEUED'
  const completed = ['COMPLETED', 'Completed'].includes(job?.printStatus)
  const needsReview = job?.printStatus === 'NEEDS_ADMIN_REVIEW'
  const failed = ['FAILED', 'Failed'].includes(job?.printStatus)
  const estimate = job?.estimatedCompletionMinutes

  return (
    <main className="min-h-screen bg-[#f6f9ff] px-4 py-10 text-slate-900 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <header className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-600 text-white"><Printer size={21} /></span>
          <div><p className="text-sm font-bold text-slate-500">E-Way to Print</p><h1 className="text-2xl font-bold">Your print queue</h1></div>
        </header>

        <section className="mt-7 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Live job status</p>
              <p className="mt-1 text-lg font-bold">{job?.originalFilename || 'Loading your print job…'}</p>
              {job?.jobId && <p className="mt-1 text-xs text-slate-500">Reference: {job.jobId}</p>}
            </div>
            <button type="button" onClick={refresh} disabled={refreshing} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold disabled:opacity-50">
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>

          {(error || accessError) && <div role="alert" className="m-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle size={17} className="mr-2 inline" />{error || accessError}</div>}

          {job && (
            <div className="p-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-500">Status</p><p className="mt-2 font-bold text-blue-800">{statusLabel(job.printStatus)}</p></div>
                <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-500">Queue position</p><p className="mt-2 font-bold">{queued && job.queuePosition ? `#${job.queuePosition}` : queued ? 'Checking…' : '—'}</p></div>
                <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs font-semibold text-slate-500">Estimated completion</p><p className="mt-2 font-bold">{queued && job.queuePaused ? 'Queue paused' : Number.isFinite(estimate) ? formatEstimate(estimate) : queued ? 'Not available yet' : '—'}</p></div>
              </div>

              {queued && job.queuePaused && <p className="mt-4 text-sm text-amber-800">The library has paused new print jobs. Your position is saved; the time estimate will return when printing resumes.</p>}
              {queued && !job.queuePaused && !Number.isFinite(estimate) && <p className="mt-4 text-sm text-slate-600">A time estimate will appear after the printer has completed jobs with confirmed completion times.</p>}
              {queued && Number.isFinite(estimate) && <p className="mt-4 text-sm text-slate-500">Estimate is based on recent completed jobs and may change as the queue moves.</p>}
              {job.studentStatusMessage && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{job.studentStatusMessage}</p>}
              {needsReview && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Library staff are checking the printer outcome. Please do not submit this job again.</p>}
              {failed && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">The library could not complete this job. Contact staff and share the reference above.</p>}
              {completed && <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17} className="mr-2 inline" />Library staff confirmed physical completion.</p>}
              {queued && <p className="mt-4 flex items-center gap-2 text-sm text-slate-500"><Clock3 size={16} />This page refreshes automatically every 5 seconds.</p>}
            </div>
          )}
        </section>

        <div className="mt-5 flex flex-wrap gap-3">
          <Link to="/" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700">Back to home</Link>
          <Link to="/print" className="rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white">Start another print job</Link>
        </div>
      </div>
    </main>
  )
}
