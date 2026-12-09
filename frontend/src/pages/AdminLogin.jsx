import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Printer, ShieldCheck } from 'lucide-react'
import { adminLogin, getApiError } from '../services/api'

export default function AdminLogin() {
  const navigate = useNavigate()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(location.state?.message || '')
  const [busy, setBusy] = useState(false)

  if (sessionStorage.getItem('ewp-admin-token')) return <Navigate to="/admin" replace />

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = await adminLogin(username, password)
      sessionStorage.setItem('ewp-admin-token', result.token)
      sessionStorage.setItem('ewp-admin-user', JSON.stringify(result.admin))
      navigate('/admin', { replace: true })
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f9ff] px-5">
      <form onSubmit={submit} className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-xl shadow-blue-100/50">
        <Link to="/" className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-600 text-white"><Printer size={21} /></span>
          <span><strong className="block text-base">E-Way to Print</strong><small className="text-slate-500">Administrator sign in</small></span>
        </Link>
        <div className="mt-8 flex items-center gap-2 text-sm font-bold text-blue-700"><ShieldCheck size={17} /> Protected administrator access</div>
        <label className="mt-6 block text-sm font-semibold">Username
          <input autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 outline-none focus:border-blue-500" />
        </label>
        <label className="mt-4 block text-sm font-semibold">Password
          <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 outline-none focus:border-blue-500" />
        </label>
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
        <button disabled={busy} className="mt-6 w-full rounded-xl bg-blue-600 px-4 py-3.5 text-sm font-bold text-white disabled:opacity-60">
          {busy ? 'Signing in...' : 'Sign in'}
        </button>
        <p className="mt-4 text-xs leading-5 text-slate-400">Admin credentials must be configured by the system operator. Student accounts cannot access this dashboard.</p>
      </form>
    </div>
  )
}
