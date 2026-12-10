import { useEffect, useState } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Bell,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Printer,
  QrCode,
  Settings,
  X,
} from 'lucide-react'
import { adminGet, adminMe, getApiError } from '../services/api'

const navigation = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, exact: true },
  { to: '/admin/jobs', label: 'Print jobs', icon: FileText },
  { to: '/admin/payments', label: 'Payments', icon: CreditCard },
  { to: '/admin/printer', label: 'Printer & queue', icon: Printer },
  { to: '/admin/reports', label: 'Analytics', icon: BarChart3 },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
  { to: '/admin/qr', label: 'Library QR code', icon: QrCode },
  { to: '/admin/notifications', label: 'Notifications', icon: Bell },
]

export default function AdminLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const [admin, setAdmin] = useState(null)
  const [verified, setVerified] = useState(false)
  const [error, setError] = useState('')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const token = sessionStorage.getItem('ewp-admin-token')

  useEffect(() => {
    let active = true
    async function verify() {
      if (!token) {
        if (active) setVerified(true)
        return
      }
      try {
        const [profile, notifications] = await Promise.all([
          adminMe(token),
          adminGet(token, 'notifications'),
        ])
        if (active) {
          setAdmin(profile)
          setUnread(notifications.length)
        }
      } catch (requestError) {
        if (active) {
          setError(getApiError(requestError))
          sessionStorage.removeItem('ewp-admin-token')
          sessionStorage.removeItem('ewp-admin-user')
        }
      } finally {
        if (active) setVerified(true)
      }
    }
    verify()
    return () => { active = false }
  }, [token])

  if (!verified) return <div className="grid min-h-screen place-items-center text-sm font-semibold text-slate-500">Verifying administrator session…</div>
  if (!token || !admin) return <Navigate to="/admin/login" replace state={{ from: location.pathname, message: error }} />

  function logout() {
    sessionStorage.removeItem('ewp-admin-token')
    sessionStorage.removeItem('ewp-admin-user')
    navigate('/admin/login', { replace: true })
  }

  return (
    <div className="min-h-screen bg-[#f6f9ff] text-slate-900">
      {mobileOpen && <button aria-label="Close navigation" onClick={() => setMobileOpen(false)} className="fixed inset-0 z-30 bg-slate-950/30 lg:hidden" />}
      <aside className={`no-print fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-blue-600 text-white"><Printer size={18} /></span>
            <span><b className="block text-sm">PrintEase</b><small className="text-[11px] text-slate-500">Admin console</small></span>
          </Link>
          <button className="lg:hidden" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-5">
          {navigation.map((item) => {
            const active = item.exact ? location.pathname === item.to : location.pathname.startsWith(item.to)
            return (
              <Link key={item.to} to={item.to} onClick={() => setMobileOpen(false)} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold ${active ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-50'}`}>
                <item.icon size={18} /> {item.label}
                {item.label === 'Notifications' && unread > 0 && <span className="ml-auto rounded-full bg-red-100 px-2 py-0.5 text-[10px] text-red-700">{unread}</span>}
              </Link>
            )
          })}
        </nav>
        <div className="border-t border-slate-100 p-4">
          <p className="truncate text-sm font-bold">{admin.username}</p>
          <p className="text-xs text-slate-500">Administrator</p>
          <button onClick={logout} className="mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold text-slate-600 hover:bg-slate-50"><LogOut size={16} /> Sign out</button>
        </div>
      </aside>
      <div className="lg:pl-64">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur md:px-7">
          <button onClick={() => setMobileOpen(true)} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 lg:hidden" aria-label="Open menu"><Menu size={18} /></button>
          <p className="hidden text-sm font-bold text-slate-700 sm:block">Library operations</p>
          <Link to="/admin/notifications" className="relative grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-600"><Bell size={17} />{unread > 0 && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500" />}</Link>
        </header>
        <main className="mx-auto max-w-[1440px] p-4 md:p-7"><Outlet /></main>
      </div>
    </div>
  )
}
