import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BadgeIndianRupee,
  CircleCheck,
  Clock3,
  CloudUpload,
  Printer,
  ShieldCheck,
  Upload,
  WalletCards,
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
  const printerStatusLabel = {
    online: 'Printer online',
    offline: 'Printer offline',
    busy: 'Printer busy',
    error: 'Printer error',
    unknown: 'Printer status unknown',
  }[printerStatus] || 'Printer status unknown'
  const printerStatusBadge = {
    online: 'Printer online',
    offline: 'Offline',
    busy: 'Busy',
    error: 'Attention',
    unknown: 'Status unknown',
  }[printerStatus] || 'Status unknown'
  const priceUnit = settings?.pricingUnit === 'sheet' ? 'per sheet' : 'per printed side'
  const serviceDetails = [
    { label: 'Copies', value: settings ? `${settings.maxCopies} max` : '—' },
    {
      label: 'Print mode',
      value: settings ? settings.duplexAvailable ? 'Duplex available' : 'Single-sided only' : 'Checking',
    },
    { label: 'Pricing', value: settings ? `₹${settings.pricePerPage} ${settings.pricingUnit === 'sheet' ? '/ sheet' : '/ side'}` : '—' },
  ]

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,#eef5ff_0%,#f9fbff_30%,#f7faff_100%)] text-slate-900">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 md:px-8">
          <Link to="/" className="flex items-center gap-3" aria-label="E-Way to Print home">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-600 text-white shadow-lg shadow-blue-200">
              <Printer size={21} strokeWidth={2.3} />
            </span>
            <span>
              <span className="block text-base font-bold leading-tight">E-Way to Print</span>
              <span className="block text-xs font-medium text-slate-500">Library Printing</span>
            </span>
          </Link>
          <nav className="hidden items-center gap-7 text-sm font-semibold text-slate-600 md:flex">
            <a href="#how-it-works" className="hover:text-blue-600">How it works</a>
            <a href="#pricing" className="hover:text-blue-600">Pricing</a>
            <a href="#help" className="hover:text-blue-600">Help</a>
          </nav>
          <Link
            to="/print"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-100 transition hover:bg-blue-700 sm:gap-2 sm:px-4 sm:text-sm"
          >
            <span className="hidden sm:inline">Start printing</span>
            <span className="sm:hidden">Start</span>
            <ArrowRight size={16} />
          </Link>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-12 md:px-8 md:py-20 lg:grid-cols-[1.05fr_.95fr]">
          <div>
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-white/80 px-3 py-1.5 text-xs font-bold text-blue-700 shadow-sm">
              <CircleCheck size={14} /> Library printing, made easy
            </div>
            <h1 className="max-w-xl text-4xl font-bold leading-[1.08] tracking-tight text-slate-950 md:text-6xl">
              Your documents,
              <span className="block text-blue-600">ready to print.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-slate-600 md:text-lg">
              Send a file from your device, preview every page, choose your print settings, and follow its status from one simple place.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                to="/print"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-4 text-sm font-bold text-white shadow-lg shadow-blue-200 transition hover:-translate-y-0.5 hover:bg-blue-700"
              >
                <Upload size={18} /> Start a print job <ArrowRight size={16} />
              </Link>
              <a
                href="#how-it-works"
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-4 text-sm font-bold text-slate-700 shadow-sm transition hover:border-blue-200"
              >
                How it works
              </a>
            </div>
            <div className="mt-7 flex flex-wrap gap-x-6 gap-y-3 text-xs font-semibold text-slate-500">
              <span className="flex items-center gap-2"><ShieldCheck size={16} className="text-blue-600" /> Private document preview</span>
              <span className="flex items-center gap-2">
                <BadgeIndianRupee size={16} className="text-blue-600" />
                {settings ? `₹${settings.pricePerPage} ${priceUnit}` : 'Pricing loads from library settings'}
              </span>
              <span className="flex items-center gap-2"><Clock3 size={16} className="text-blue-600" /> Job status updates</span>
            </div>
          </div>

          <div className="relative">
            <div className="absolute -inset-4 rounded-[32px] bg-blue-100/60 blur-2xl" />
            <Link
              to="/print"
              aria-label="Start a print job by choosing a supported document"
              className="group relative block rounded-[24px] border border-slate-200 bg-white p-5 shadow-[0_24px_60px_rgba(37,99,235,.12)] transition duration-200 hover:-translate-y-1 hover:shadow-[0_28px_70px_rgba(37,99,235,.18)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 md:p-7"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Print service</p>
                  <p className="mt-1 text-lg font-bold">Quick start</p>
                </div>
                <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                  printerStatus === 'online'
                    ? 'bg-emerald-50 text-emerald-700'
                    : printerStatus === 'offline' || printerStatus === 'error'
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-slate-100 text-slate-600'
                } shrink-0 whitespace-nowrap`} aria-label={printerStatusLabel}>
                  {printerStatusBadge}
                </span>
              </div>
              <div className="my-5 rounded-2xl border-2 border-dashed border-blue-200 bg-gradient-to-br from-blue-50 to-indigo-50 px-5 py-9 text-center transition group-hover:border-blue-400">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white text-blue-600 shadow-sm ring-1 ring-blue-100">
                  <CloudUpload size={28} />
                </span>
                <p className="mt-4 font-bold text-slate-800">Choose a document to get started</p>
                <p className="mt-1 text-sm text-slate-500">
                  {settings
                    ? `PDF, JPG, PNG, DOC, DOCX, XLSX, PPTX · Up to ${formatBytes(settings.maxUploadSizeBytes)}`
                    : 'Supported formats and limits load from library settings'}
                </p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-blue-700">
                  Open print setup <ArrowRight size={15} className="transition group-hover:translate-x-1" />
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {serviceDetails.map((detail) => (
                  <div key={detail.label} className="rounded-lg bg-slate-50 px-2 py-3 text-center">
                    <p className="text-[11px] font-semibold text-slate-500">{detail.label}</p>
                    <p className="mt-1 text-xs font-bold text-slate-800">{detail.value}</p>
                  </div>
                ))}
              </div>
              {settingsError && (
                <p role="status" className="mt-4 text-xs text-amber-700">
                  Live library settings are unavailable. {settingsError}
                </p>
              )}
            </Link>
          </div>
        </section>

        <section id="how-it-works" className="border-y border-slate-200 bg-white">
          <div className="mx-auto max-w-7xl px-5 py-14 md:px-8">
            <div className="mx-auto max-w-xl text-center">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600">Simple process</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight">From document to printed pages</h2>
            </div>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {[
                { icon: Upload, title: '1. Upload', text: 'Choose a PDF, image, or Office document from your device.' },
                { icon: WalletCards, title: '2. Review & pay', text: 'Preview the pages, choose your settings, and complete checkout.' },
                { icon: Printer, title: '3. Track & collect', text: 'Follow your job status and collect your pages from the library.' },
              ].map((step) => (
                <div key={step.title} className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:border-blue-200 hover:shadow-lg">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-50 text-blue-600 transition group-hover:bg-blue-600 group-hover:text-white">
                    <step.icon size={21} />
                  </span>
                  <h3 className="mt-5 text-lg font-bold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-500">{step.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="mx-auto max-w-7xl px-5 py-14 md:px-8">
          <div className="grid items-center gap-6 rounded-3xl bg-slate-950 px-6 py-8 text-white md:grid-cols-[1fr_auto] md:px-10">
            <div>
              <p className="text-sm font-bold text-blue-300">Transparent pricing</p>
              <h2 className="mt-2 text-2xl font-bold md:text-3xl">No hidden print charges</h2>
              <p className="mt-2 text-sm text-slate-300">Your final total is calculated from the pages and copies you select.</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 px-8 py-5 text-center">
              <p className="text-4xl font-bold">{settings ? `₹${settings.pricePerPage}` : '—'}</p>
              <p className="mt-1 text-xs font-bold uppercase tracking-wider text-slate-400">{settings ? priceUnit : 'price unavailable'}</p>
            </div>
          </div>
        </section>
      </main>

      <footer id="help" className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-7 text-sm text-slate-500 md:flex-row md:items-center md:justify-between md:px-8">
          <p>© 2026 E-Way to Print</p>
          <p>Library help desk · Printing support</p>
        </div>
      </footer>
    </div>
  )
}
