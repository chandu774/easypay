import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BadgeIndianRupee,
  CloudUpload,
  Printer,
  ShieldCheck,
} from 'lucide-react'
import { getApiError, getPublicSettings } from '../services/api'
import { formatBytes } from '../services/pdfUtils'

export default function StudentHome() {
  const [settings, setSettings] = useState(null)
  const [settingsError, setSettingsError] = useState('')

  useEffect(() => {
    let active = true
    getPublicSettings()
      .then((value) => { if (active) setSettings(value) })
      .catch((error) => { if (active) setSettingsError(getApiError(error)) })
    return () => { active = false }
  }, [])

  const printerStatus = settings?.printerStatus || 'unknown'
  const printerStatusBadge = {
    online: 'Printer online',
    offline: 'Printer offline',
    busy: 'Printer busy',
    error: 'Printer attention',
    unknown: 'Printer checking',
  }[printerStatus] || 'Printer checking'

  const priceUnit = settings?.pricingUnit === 'sheet' ? 'sheet' : 'side'

  return (
    <div className="flex min-h-screen flex-col bg-[#f6f9ff] text-slate-900">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5" aria-label="PrintEase home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-blue-600 text-white shadow-sm">
              <Printer size={19} strokeWidth={2.2} />
            </span>
            <span>
              <span className="block text-base font-bold leading-tight">PrintEase</span>
              <span className="block text-[11px] font-medium text-slate-500">Library Printing</span>
            </span>
          </Link>

          <div className="flex items-center gap-3">
            <Link to="/admin/login" className="text-xs font-semibold text-slate-500 hover:text-slate-800">
              Admin
            </Link>
            <Link
              to="/print"
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 sm:text-sm"
            >
              Print now <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        <div className="text-center">
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold ${
            printerStatus === 'online'
              ? 'bg-emerald-50 text-emerald-700'
              : printerStatus === 'offline' || printerStatus === 'error'
                ? 'bg-rose-50 text-rose-700'
                : 'bg-slate-100 text-slate-600'
          }`}>
            <span className={`h-2 w-2 rounded-full ${
              printerStatus === 'online' ? 'bg-emerald-500' : printerStatus === 'offline' || printerStatus === 'error' ? 'bg-rose-500' : 'bg-slate-400'
            }`} />
            {printerStatusBadge}
          </span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-950 sm:text-5xl">
            Upload, pay, and print.
          </h1>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-slate-600 sm:text-base">
            Send your PDF, image, or document from your phone or laptop, review the pages, and start printing in seconds.
          </p>
        </div>

        <Link
          to="/print"
          className="group mt-8 block rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-[0_20px_50px_rgba(37,99,235,.08)] transition hover:-translate-y-0.5 hover:border-blue-300 sm:p-10"
        >
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-blue-600 transition group-hover:bg-blue-600 group-hover:text-white">
            <CloudUpload size={28} />
          </span>
          <p className="mt-4 text-lg font-bold text-slate-900">Choose document to print</p>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            {settings
              ? `PDF, JPG, PNG, DOC, DOCX, XLSX, PPTX · Up to ${formatBytes(settings.maxUploadSizeBytes)} · Max ${settings.maxPageCount} pages`
              : 'Loading supported formats and limits…'}
          </p>
          <span className="mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-bold text-white shadow-md shadow-blue-100 group-hover:bg-blue-700">
            Start printing <ArrowRight size={16} />
          </span>

          <div className="mt-6 grid grid-cols-3 gap-2 border-t border-slate-100 pt-5 text-xs">
            <div className="rounded-xl bg-slate-50 px-2 py-2.5">
              <p className="font-semibold text-slate-400">Rate</p>
              <p className="mt-0.5 font-bold text-slate-800">
                {settings ? `₹${settings.pricePerPage} / ${priceUnit}` : '—'}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 px-2 py-2.5">
              <p className="font-semibold text-slate-400">Mode</p>
              <p className="mt-0.5 font-bold text-slate-800">
                {settings ? (settings.duplexAvailable ? 'Duplex ready' : 'Single-sided') : '—'}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 px-2 py-2.5">
              <p className="font-semibold text-slate-400">Copies</p>
              <p className="mt-0.5 font-bold text-slate-800">
                {settings ? `Up to ${settings.maxCopies}` : '—'}
              </p>
            </div>
          </div>
        </Link>

        {settingsError && (
          <p role="status" className="mt-4 text-center text-xs font-medium text-amber-700">
            {settingsError}
          </p>
        )}

        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-slate-500">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck size={14} className="text-blue-600" /> Private document preview</span>
          <span className="inline-flex items-center gap-1.5"><BadgeIndianRupee size={14} className="text-blue-600" /> Instant checkout</span>
          <span className="inline-flex items-center gap-1.5"><Printer size={14} className="text-blue-600" /> Live queue tracking</span>
        </div>
      </main>
    </div>
  )
}
