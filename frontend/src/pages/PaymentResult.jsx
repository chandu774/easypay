import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Clock3, CircleX, LoaderCircle, Printer } from 'lucide-react'
import { getApiError, getPaymentStatus } from '../services/api'

export default function PaymentResult() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const orderId = searchParams.get('orderId') || searchParams.get('merchantOrderId')
  const jobId = searchParams.get('jobId') || sessionStorage.getItem('ewp-current-job')
  const [status, setStatus] = useState('checking')
  const [details, setDetails] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false

    async function verify() {
      if (!orderId) {
        setStatus('failed')
        setError('No order ID was returned.')
        return
      }
      const accessToken = sessionStorage.getItem(`ewp-payment-token:${orderId}`)
      if (!accessToken) {
        setStatus('failed')
        setError('This browser session cannot authorize payment verification.')
        return
      }

      try {
        const result = await getPaymentStatus(orderId, accessToken)
        if (cancelled) return
        setDetails(result)
        const normalized = ['PAID', 'verified'].includes(result.paymentStatus)
          ? 'verified'
          : result.paymentStatus === 'FAILED'
            ? 'failed'
            : 'pending'
        setStatus(normalized)
        setError('')
      } catch (verificationError) {
        if (cancelled) return
        setStatus('failed')
        setError(getApiError(verificationError))
      }
    }

    verify()
    return () => { cancelled = true }
  }, [orderId])

  useEffect(() => {
    if (status !== 'verified' || !jobId || !orderId) return
    const query = new URLSearchParams({ jobId, merchantOrderId: orderId })
    navigate(`/queue?${query.toString()}`, { replace: true })
  }, [status, jobId, orderId, navigate])

  const content = {
    checking: {
      icon: LoaderCircle,
      iconClass: 'animate-spin text-blue-600',
      title: 'Checking payment status',
      text: 'Fetching payment status from the server…',
    },
    verified: {
      icon: CheckCircle2,
      iconClass: 'text-emerald-600',
      title: 'Payment verified',
      text: 'Your booking is marked PAID and queued for printing.',
    },
    pending: {
      icon: Clock3,
      iconClass: 'text-amber-600',
      title: 'Payment pending',
      text: 'Razorpay has not confirmed capture yet. You can return to checkout to retry.',
    },
    failed: {
      icon: CircleX,
      iconClass: 'text-red-600',
      title: 'Payment failed',
      text: error || 'The payment was not completed. You may safely retry.',
    },
  }[status]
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
          <div className="mt-5 rounded-xl bg-slate-50 p-4 text-left text-sm">
            <div className="flex justify-between"><span className="text-slate-500">Amount</span><span className="font-bold">₹{details.amount}</span></div>
            <div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Order</span><span className="max-w-[220px] truncate font-mono font-bold">{details.orderId}</span></div>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3">
          {status !== 'verified' && (
            <Link to="/print" className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white">
              Return to print workspace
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
