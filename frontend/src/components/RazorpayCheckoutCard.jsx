import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, CreditCard, LoaderCircle, ShieldCheck } from 'lucide-react'

function getStatusBadge(paymentStatus) {
  const normalized = String(paymentStatus || 'PENDING').toUpperCase()
  if (normalized === 'PAID' || normalized === 'VERIFIED') {
    return { label: 'PAID', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
  }
  if (normalized === 'FAILED' || normalized === 'CANCELLED' || normalized === 'EXPIRED') {
    return { label: 'FAILED', classes: 'bg-red-50 text-red-700 border-red-200' }
  }
  return { label: 'PENDING', classes: 'bg-amber-50 text-amber-800 border-amber-200' }
}

export default function RazorpayCheckoutCard({
  job,
  totalPrice,
  selectedPagesCount,
  copies,
  orientation,
  sides,
  busyState,
  paymentError,
  dismissMessage,
  onPayNow,
  onEditSettings,
}) {
  const badge = getStatusBadge(job?.paymentStatus)
  const isPaid = badge.label === 'PAID'
  const isBusy = busyState === 'creating' || busyState === 'checkout' || busyState === 'verifying'

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Booking ID</p>
            <p className="font-mono text-xs font-bold text-slate-900 sm:text-sm">{job.jobId}</p>
          </div>
          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${badge.classes}`}>
            {badge.label}
          </span>
        </div>

        <dl className="mt-3 space-y-1.5 text-xs sm:text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">Document</dt>
            <dd className="max-w-[200px] truncate font-semibold text-slate-800">{job.originalFilename}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">Print details</dt>
            <dd className="font-semibold text-slate-800">
              {selectedPagesCount}p × {copies} {copies === 1 ? 'copy' : 'copies'} · {orientation} · {sides === 'duplex' ? 'Duplex' : 'Single'}
            </dd>
          </div>
          <div className="flex justify-between gap-2 border-t border-slate-200 pt-2">
            <dt className="font-bold text-slate-900">Final amount</dt>
            <dd className="text-lg font-bold text-blue-700">₹{Number(totalPrice).toFixed(2)}</dd>
          </div>
        </dl>
      </div>

      {isPaid ? (
        <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-left">
          <div className="flex items-center gap-2 text-emerald-800">
            <CheckCircle2 size={20} className="shrink-0 text-emerald-600" />
            <div>
              <p className="text-sm font-bold">Payment verified (Test Mode)</p>
              <p className="text-xs text-emerald-700">Booking sent to the print queue.</p>
            </div>
          </div>

          <dl className="space-y-1.5 rounded-lg bg-white/90 p-3 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Razorpay Payment ID</dt>
              <dd className="font-mono font-bold text-slate-900">{job.razorpayPaymentId || '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Razorpay Order ID</dt>
              <dd className="font-mono font-semibold text-slate-700">{job.razorpayOrderId || '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Verified at</dt>
              <dd className="font-semibold text-slate-800">
                {job.paymentVerifiedAt ? new Date(job.paymentVerifiedAt).toLocaleString() : 'Just now'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Print status</dt>
              <dd className="font-bold text-blue-700">
                {job.printStatus === 'QUEUED' && job.queuePosition
                  ? `Queued · #${job.queuePosition}`
                  : String(job.printStatus || 'QUEUED').replaceAll('_', ' ')}
              </dd>
            </div>
          </dl>

          {job.razorpayOrderId && (
            <Link
              to={`/queue?jobId=${encodeURIComponent(job.jobId)}&merchantOrderId=${encodeURIComponent(job.razorpayOrderId)}`}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
            >
              Track live print queue
            </Link>
          )}
        </div>
      ) : (
        <>
          {paymentError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
              <p className="flex items-center gap-1.5 font-bold">
                <AlertTriangle size={14} /> Payment issue
              </p>
              <p className="mt-1">{paymentError}</p>
            </div>
          )}

          {dismissMessage && !paymentError && (
            <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
              {dismissMessage}
            </div>
          )}

          {busyState === 'verifying' && (
            <div role="status" className="flex items-center justify-center gap-2 rounded-xl bg-blue-50 px-3 py-2.5 text-xs font-bold text-blue-800">
              <LoaderCircle size={15} className="animate-spin" /> Verifying payment with Razorpay…
            </div>
          )}

          <button
            type="button"
            disabled={isBusy}
            onClick={onPayNow}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-100 hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
          >
            {busyState === 'creating' ? (
              <>
                <LoaderCircle size={16} className="animate-spin" /> Creating Razorpay order…
              </>
            ) : busyState === 'verifying' ? (
              <>
                <LoaderCircle size={16} className="animate-spin" /> Verifying payment…
              </>
            ) : busyState === 'checkout' ? (
              'Complete payment in Razorpay…'
            ) : badge.label === 'FAILED' || dismissMessage ? (
              <>
                <CreditCard size={16} /> Retry Payment · ₹{Number(totalPrice).toFixed(2)}
              </>
            ) : (
              <>
                <CreditCard size={16} /> Pay Now · ₹{Number(totalPrice).toFixed(2)}
              </>
            )}
          </button>

          <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-500">
            <ShieldCheck size={13} className="text-blue-600" /> Razorpay Test Mode · UPI, Cards &amp; Netbanking
          </p>

          {onEditSettings && !isBusy && (
            <button
              type="button"
              onClick={onEditSettings}
              className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Edit print settings
            </button>
          )}
        </>
      )}
    </div>
  )
}
