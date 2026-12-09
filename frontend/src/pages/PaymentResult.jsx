import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Clock3, CircleX, LoaderCircle, Printer } from 'lucide-react'
import { getApiError, getPaymentStatus } from '../services/api'

export default function PaymentResult() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const merchantOrderId = searchParams.get('merchantOrderId')
  const jobId = searchParams.get('jobId') || sessionStorage.getItem('ewp-current-job')
  const isDemo = searchParams.get('demo') === 'success'
  const [status, setStatus] = useState('checking')
  const [details, setDetails] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false

    async function verify() {
      if (!merchantOrderId) {
        setStatus('failed')
        setError('No merchant order ID was returned.')
        return
      }
      const accessToken = sessionStorage.getItem(`ewp-payment-token:${merchantOrderId}`)
      if (!accessToken) {
        setStatus('failed')
        setError('This browser session cannot authorize payment verification.')
        return
      }

      try {
        const result = await getPaymentStatus(merchantOrderId, accessToken)
        if (cancelled) return
        setDetails(result)
        setStatus(result.status)
        setError('')
      } catch (verificationError) {
        if (cancelled) return
        setStatus('failed')
        setError(getApiError(verificationError))
      }
    }

    verify()
    return () => { cancelled = true }
  }, [merchantOrderId])

  useEffect(() => {
    if (status !== 'verified' || !jobId || !merchantOrderId) return
    const query = new URLSearchParams({ jobId, merchantOrderId })
    navigate(`/queue?${query.toString()}`, { replace: true })
  }, [status, jobId, merchantOrderId, navigate])

  const content = {
    checking: {
      icon: LoaderCircle,
      iconClass: 'animate-spin text-blue-600',
      title: isDemo ? 'Completing demo payment' : 'Verifying payment',
      text: isDemo
        ? 'Simulating successful payment and authorizing the print queue...'
        : 'Checking the authoritative payment status with PhonePe...',
    },
    verified: {
      icon: CheckCircle2,
      iconClass: 'text-emerald-600',
      title: 'Payment successful',
      text: isDemo
        ? 'Demo payment simulated successfully. Your print job is now authorized and has entered the print queue.'
        : 'Your payment was verified. Your print job is authorized for the print queue.',
    },
    pending: {
      icon: Clock3,
      iconClass: 'text-amber-600',
      title: 'Payment pending',
      text: 'PhonePe has not confirmed this payment yet. It is safe to check again later.',
    },
    failed: {
      icon: CircleX,
      iconClass: 'text-red-600',
      title: 'Payment failed',
      text: error || 'The payment was not completed. You may safely retry.',
    },
    cancelled: {
      icon: CircleX,
      iconClass: 'text-slate-600',
      title: 'Payment cancelled',
      text: 'The checkout was cancelled. No print job has been authorized.',
    },
  }[status] || {
    icon: CircleX,
    iconClass: 'text-slate-600',
    title: 'Payment status unavailable',
    text: 'Please check the payment again.',
  }
  const Icon = content.icon

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f9ff] px-5">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-[0_24px_60px_rgba(37,99,235,.12)]">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-slate-50">
          <Icon size={34} className={content.iconClass} />
        </span>
        <h1 className="mt-5 text-2xl font-bold text-slate-950">{content.title}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">{content.text}</p>

        {details && (
          <div className="mt-5 rounded-xl bg-slate-50 p-4 text-left">
            {isDemo && (
              <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
                DEMO MODE — no real payment was charged
              </p>
            )}
            <div className="flex justify-between text-sm"><span className="text-slate-500">Amount</span><span className="font-bold">₹{details.amount}</span></div>
            <div className="mt-2 flex justify-between gap-3 text-sm"><span className="text-slate-500">Order</span><span className="max-w-[220px] truncate font-bold">{details.merchantOrderId}</span></div>
          </div>
        )}

        {status === 'verified' && jobId && (
          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-left">
            <p className="font-bold text-slate-800">Opening your live queue…</p>
            <p className="mt-2 text-sm text-blue-800">Your queue position and estimated completion time will update automatically.</p>
            <p className="mt-2 text-xs text-slate-500">Support reference: {jobId}</p>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3">
          {status === 'pending' && (
            <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white">
              Check again
            </button>
          )}
          {status === 'failed' && (
            <Link to="/print" className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white">
              Retry payment
            </Link>
          )}
          <Link to="/" className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700">
            <Printer size={16} /> Back to home
          </Link>
        </div>
      </div>
    </div>
  )
}
