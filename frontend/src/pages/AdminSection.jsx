import { useCallback, useEffect, useState } from 'react'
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

const token = () => sessionStorage.getItem('ewp-admin-token')

function PageTitle({ title, description, action }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><h1 className="text-2xl font-bold tracking-tight">{title}</h1><p className="mt-1 text-sm text-slate-500">{description}</p></div>
      {action}
    </div>
  )
}

function ErrorState({ error, onRetry }) {
  if (!error) return null
  return <div role="alert" className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"><span>{error}</span>{onRetry && <button onClick={onRetry} className="shrink-0 underline">Retry</button>}</div>
}

function Loading({ label = 'Loading data…' }) {
  return <div className="grid min-h-44 place-items-center text-sm font-semibold text-slate-400">{label}</div>
}

function Empty({ text }) {
  return <div className="p-10 text-center text-sm text-slate-400">{text}</div>
}

function Dashboard() {
  const [data, setData] = useState(null)
  const [notifications, setNotifications] = useState([])
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      setError('')
      const [metrics, alerts] = await Promise.all([
        adminGet(token(), 'dashboard'),
        adminGet(token(), 'notifications'),
      ])
      setData(metrics)
      setNotifications(alerts.slice(0, 4))
    } catch (requestError) { setError(getApiError(requestError)) }
  }, [])
  useEffect(() => { load() }, [load])

  if (!data && !error) return <Loading />
  const cards = [
    { label: 'Total print jobs', value: data?.totalJobs ?? '—', icon: FileText, color: 'blue' },
    { label: 'Completed', value: data?.completedJobs ?? '—', icon: CheckCircle2, color: 'emerald' },
    { label: 'Pending', value: data?.pendingJobs ?? '—', icon: Clock3, color: 'amber' },
    { label: 'Failed', value: data?.failedJobs ?? '—', icon: XCircle, color: 'red' },
    { label: 'Verified revenue', value: `₹${Number(data?.verifiedRevenue || 0).toFixed(2)}`, icon: CircleDollarSign, color: 'violet' },
    { label: "Today's revenue", value: `₹${Number(data?.todayRevenue || 0).toFixed(2)}`, icon: CircleDollarSign, color: 'cyan' },
    { label: 'Pages printed', value: data?.totalPagesPrinted ?? '—', icon: Printer, color: 'indigo' },
    { label: 'Queue length', value: data?.queueLength ?? '—', icon: Clock3, color: 'orange' },
    { label: 'Jobs today / 7d / month', value: `${data?.dailyJobs ?? 0} / ${data?.weeklyJobs ?? 0} / ${data?.monthlyJobs ?? 0}`, icon: FileText, color: 'blue' },
    { label: 'Verified revenue · 7d / month', value: `₹${Number(data?.weeklyRevenue || 0).toFixed(0)} / ₹${Number(data?.monthlyRevenue || 0).toFixed(0)}`, icon: CircleDollarSign, color: 'emerald' },
  ]
  const colors = {
    blue: 'bg-blue-50 text-blue-700', emerald: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700', red: 'bg-red-50 text-red-700',
    violet: 'bg-violet-50 text-violet-700', cyan: 'bg-cyan-50 text-cyan-700',
    indigo: 'bg-indigo-50 text-indigo-700', orange: 'bg-orange-50 text-orange-700',
  }
  return (
    <>
      <PageTitle title="Dashboard overview" description="Live library printing and payment metrics" action={<button onClick={load} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold"><RefreshCw size={15} /> Refresh</button>} />
      <ErrorState error={error} onRetry={load} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className={`grid h-10 w-10 place-items-center rounded-xl ${colors[card.color]}`}><card.icon size={19} /></div><p className="mt-4 text-sm font-medium text-slate-500">{card.label}</p><p className="mt-1 text-2xl font-bold">{card.value}</p></div>)}
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_.8fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold">Printer & agent availability</h2>
          {!data?.agents?.length ? <Empty text="No Print Agent has registered yet." /> : data.agents.map((agent) => <div key={agent.agentId} className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4"><div><p className="font-bold">{agent.printerName || 'Printer not configured'}</p><p className="text-xs text-slate-500">Agent {agent.agentId} · Last heartbeat {agent.lastHeartbeatAt ? new Date(agent.lastHeartbeatAt).toLocaleString() : 'never'}</p></div><div className="flex gap-2 text-xs font-bold"><span className={`rounded-full px-3 py-1 ${agent.status === 'online' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>Agent {agent.status}</span><span className="rounded-full bg-slate-200 px-3 py-1 text-slate-700">Printer {agent.printerStatus}</span></div></div>)}
          <div className="mt-4 flex items-center justify-between text-sm"><span className="text-slate-500">Queue</span><strong>{data?.queuePaused ? 'Paused' : 'Running'} · {data?.queueLength || 0} jobs</strong></div>
          {(data?.reviewCount || 0) > 0 && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">{data.reviewCount} job(s) need physical-outcome review.</p>}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between"><h2 className="font-bold">Recent alerts</h2><Link to="/admin/notifications" className="text-xs font-bold text-blue-600">View all</Link></div>
          {!notifications.length ? <Empty text="No active alerts." /> : <div className="mt-3 space-y-3">{notifications.map((item, index) => <div key={`${item.type}-${item.reference || index}`} className="rounded-lg border border-slate-100 p-3"><p className="text-sm font-semibold">{item.title}</p><p className="mt-1 text-xs text-slate-400">{item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}</p></div>)}</div>}
        </div>
      </div>
    </>
  )
}

function Jobs() {
  const [data, setData] = useState([])
  const [pagination, setPagination] = useState(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    try {
      setError('')
      const result = await adminGet(token(), 'jobs', { search: search || undefined, status: status || undefined, from: from || undefined, to: to || undefined })
      setData(result.data)
      setPagination(result.pagination)
    } catch (requestError) { setError(getApiError(requestError)) }
  }, [search, status, from, to])
  useEffect(() => { load() }, [load])

  async function action(jobId, action, confirmText) {
    if (!window.confirm(confirmText)) return
    setBusy(true)
    try { await adminPost(token(), `jobs/${encodeURIComponent(jobId)}/${action}`, {}); await load() }
    catch (requestError) { setError(getApiError(requestError)) }
    finally { setBusy(false) }
  }
  async function review(job, decision) {
    const reason = window.prompt(decision === 'completed' ? 'Confirm you physically checked that this job printed:' : 'Confirm printer was checked and it is safe to retry:')
    if (!reason?.trim()) return
    setBusy(true)
    try { await adminPost(token(), `jobs/${encodeURIComponent(job.jobId)}/complete-review`, { decision, reason }); await load() }
    catch (requestError) { setError(getApiError(requestError)) }
    finally { setBusy(false) }
  }

  return (
    <>
      <PageTitle title="Print jobs" description={`${pagination?.total ?? 0} jobs · Retry is blocked when physical submission is uncertain`} />
      <ErrorState error={error} onRetry={load} />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search job ID or document" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm" /></label>
        <select value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"><option value="">All statuses</option>{['PAYMENT_VERIFIED','QUEUED','CLAIMED','DOWNLOADING','PROCESSING','SUBMITTING_TO_PRINTER','SUBMITTED_TO_PRINTER','PRINTING','COMPLETED','FAILED','NEEDS_ADMIN_REVIEW','CANCELLED','Awaiting Payment','Payment Pending'].map((value) => <option key={value}>{value}</option>)}</select>
        <input aria-label="From date" type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"/>
        <input aria-label="To date" type="date" value={to} onChange={(event) => setTo(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"/>
        <a href="/api/admin/jobs/export.csv" onClick={async (event) => { event.preventDefault(); try { const file = await adminDownload(token(), 'jobs/export.csv', { from: from || undefined, to: to || undefined }); const url = URL.createObjectURL(file); const link = document.createElement('a'); link.href = url; link.download = 'ewp-jobs.csv'; link.click(); URL.revokeObjectURL(url) } catch (e) { setError(getApiError(e)) } }} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold"><ArrowDownToLine size={16} /> CSV</a>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500">        <tr>{['Job / document','Student','Selected pages','Copies','Amount','Payment','Print status','Created','Actions'].map((x) => <th key={x} className="px-4 py-3">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">
          {data.map((job) => <tr key={job.jobId} className="hover:bg-slate-50/70">
            <td className="px-4 py-3"><button onClick={() => setSelected(selected?.jobId === job.jobId ? null : job)} className="font-bold text-blue-700">{job.jobId}</button><p className="max-w-44 truncate text-xs text-slate-500">{job.originalFilename}</p></td>
            <td className="px-4 py-3">{job.user?.name || job.user?.identifier || job.user?.email || '—'}</td>
            <td className="px-4 py-3">{job.selectedPages?.join(', ') || '—'}</td><td className="px-4 py-3">{job.copies}</td><td className="px-4 py-3">₹{Number(job.totalPrice).toFixed(2)}</td>
            <td className="px-4 py-3">{job.paymentStatus}</td><td className="px-4 py-3"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold">{job.printStatus}</span></td><td className="whitespace-nowrap px-4 py-3 text-xs">{new Date(job.createdAt).toLocaleString()}</td>
            <td className="px-4 py-3"><div className="flex gap-2">{job.printStatus === 'FAILED' && <button disabled={busy} onClick={() => action(job.jobId,'retry','Retry this failed job? Confirm it was not physically submitted.')} className="text-xs font-bold text-blue-700">Retry</button>}{job.printStatus === 'NEEDS_ADMIN_REVIEW' && <><button disabled={busy} onClick={() => review(job,'completed')} className="text-xs font-bold text-emerald-700">Confirm done</button><button disabled={busy} onClick={() => review(job,'retry')} className="text-xs font-bold text-amber-700">Review & retry</button></>}{!['COMPLETED','Completed','CANCELLED','Cancelled','SUBMITTED_TO_PRINTER','PRINTING'].includes(job.printStatus) && <button disabled={busy} onClick={() => action(job.jobId,'cancel','Cancel this job? This does not alter its payment record.')} className="text-xs font-bold text-red-600">Cancel</button>}</div></td>
          </tr>)}
        </tbody></table>
        {!data.length && <Empty text="No matching print jobs." />}
      </div>
      {pagination && <p className="mt-3 text-xs text-slate-500">Page {pagination.page} of {Math.max(1,pagination.pages)} · showing up to {pagination.limit} jobs</p>}
      {selected && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4" onClick={() => setSelected(null)}><div onClick={(event) => event.stopPropagation()} className="max-h-[85vh] w-full max-w-2xl overflow-auto rounded-2xl bg-white p-5"><div className="flex justify-between"><h2 className="font-bold">Job {selected.jobId}</h2><button onClick={() => setSelected(null)} aria-label="Close"><X size={18}/></button></div><pre className="mt-4 overflow-auto rounded-xl bg-slate-50 p-4 text-xs">{JSON.stringify(selected,null,2)}</pre>{selected.errorDetails?.message && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{selected.errorDetails.message}</p>}</div></div>}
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
  const load = useCallback(async () => {
    try { const result = await adminGet(token(), 'payments', { search: search || undefined, status: status || undefined, from: from || undefined, to: to || undefined }); setData(result.data); setError('') }
    catch (requestError) { setError(getApiError(requestError)) }
  }, [search,status,from,to])
  useEffect(() => { load() }, [load])
  async function showDetails(id) {
    try { setDetail(await adminGet(token(), `payments/${encodeURIComponent(id)}`)) }
    catch (requestError) { setError(getApiError(requestError)) }
  }
  return <>
    <PageTitle title="Payments" description="Demo payments are labeled simulated and excluded from verified revenue." />
    <ErrorState error={error} onRetry={load}/>
    <div className="mb-4 flex flex-col gap-3 sm:flex-row"><label className="relative flex-1"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17}/><input value={search} onChange={(event)=>setSearch(event.target.value)} placeholder="Search merchant order, transaction, or job" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm"/></label><select value={status} onChange={(event)=>setStatus(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"><option value="">All statuses</option>{['verified','simulated','pending','failed','cancelled','expired'].map((x)=><option key={x}>{x}</option>)}</select><input aria-label="Payments from date" type="date" value={from} onChange={(event)=>setFrom(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"/><input aria-label="Payments to date" type="date" value={to} onChange={(event)=>setTo(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"/><a href="/api/admin/payments/export.csv" onClick={async(event)=>{event.preventDefault();try{const file=await adminDownload(token(),'payments/export.csv',{from:from||undefined,to:to||undefined});const url=URL.createObjectURL(file);const link=document.createElement('a');link.href=url;link.download='ewp-payments.csv';link.click();URL.revokeObjectURL(url)}catch(ex){setError(getApiError(ex))}}} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold"><ArrowDownToLine size={16}/> CSV</a></div>
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{['Merchant order','Transaction','Print job','Amount','Status','Verification','Created'].map((x)=><th key={x} className="px-4 py-3">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{data.map((item)=><tr key={item.merchantOrderId}><td className="px-4 py-3"><button className="font-bold text-blue-700" onClick={()=>showDetails(item.merchantOrderId)}>{item.merchantOrderId}</button></td><td className="px-4 py-3">{item.transactionId||'—'}</td><td className="px-4 py-3">{item.job?.jobId?<Link className="text-blue-700" to="/admin/jobs">{item.job.jobId}</Link>:'—'}</td><td className="px-4 py-3">₹{Number(item.amount).toFixed(2)}</td><td className="px-4 py-3">{item.status}</td><td className="px-4 py-3">{item.verificationStatus}</td><td className="whitespace-nowrap px-4 py-3 text-xs">{new Date(item.createdAt).toLocaleString()}</td></tr>)}</tbody></table>{!data.length&&<Empty text="No matching payment records."/ >}</div>
    {detail&&<div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4" onClick={()=>setDetail(null)}><div onClick={(e)=>e.stopPropagation()} className="w-full max-w-lg rounded-2xl bg-white p-5"><div className="flex justify-between"><h2 className="font-bold">Payment details</h2><button onClick={()=>setDetail(null)} aria-label="Close"><X size={18}/></button></div><pre className="mt-4 overflow-auto rounded-xl bg-slate-50 p-4 text-xs">{JSON.stringify(detail,null,2)}</pre></div></div>}
  </>
}

function PrinterPage() {
  const [data,setData]=useState(null)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const [printerName,setPrinterName]=useState('')
  const [busy,setBusy]=useState(false)
  const load=useCallback(async()=>{try{setData(await adminGet(token(),'printer'));setError('')}catch(e){setError(getApiError(e))}},[])
  useEffect(()=>{load()},[load])
  async function toggle(){setBusy(true);try{const result=await adminPost(token(),`queue/${data.queuePaused?'resume':'pause'}`);setData((v)=>({...v,queuePaused:result.queuePaused}))}catch(e){setError(getApiError(e))}finally{setBusy(false)}}
  async function configure(event){event.preventDefault();setBusy(true);try{await adminPut(token(),'printer/configure',{printerName});await load()}catch(e){setError(getApiError(e))}finally{setBusy(false)}}
  async function testConnection(){setBusy(true);setError('');setMessage('');try{await adminPost(token(),'printer/test');setMessage('Printer test requested. The Windows agent will report its result on the next heartbeat.')}catch(e){setError(getApiError(e))}finally{setBusy(false)}}
  return <>
    <PageTitle title="Printer & queue" description="Health reflects the latest Windows agent heartbeat and driver status." action={<button onClick={load} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold"><RefreshCw size={15}/> Refresh</button>}/>
    <ErrorState error={error} onRetry={load}/>
    {message&&<p className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{message}</p>}
    {!data?<Loading/>:<>
      <div className="grid gap-4 sm:grid-cols-3"><Metric label="Queue" value={data.queuePaused?'Paused':'Running'} icon={Printer}/><Metric label="Jobs waiting / active" value={data.queueLength} icon={Clock3}/><Metric label="Agents connected" value={data.agents.filter((a)=>a.status==='online').length} icon={CheckCircle2}/></div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex items-center justify-between"><h2 className="font-bold">Print Agent & printer</h2><span className={`rounded-full px-3 py-1 text-xs font-bold ${data.agents.some((a)=>a.status==='online')?'bg-emerald-50 text-emerald-700':'bg-red-50 text-red-700'}`}>{data.agents.some((a)=>a.status==='online')?'Agent online':'Agent offline'}</span></div>
          {!data.agents.length?<Empty text="No agent has registered. Install and configure it on the library Windows computer."/>:data.agents.map((agent)=><div key={agent.agentId} className="mt-4 rounded-xl bg-slate-50 p-4"><p className="font-bold">{agent.printerName||'No printer configured'}</p><p className="mt-1 text-sm text-slate-500">{agent.name} · {agent.agentId}</p><p className="mt-2 text-sm">Printer status: <b>{agent.printerStatus}</b></p><p className="text-xs text-slate-500">Last heartbeat: {agent.lastHeartbeatAt?new Date(agent.lastHeartbeatAt).toLocaleString():'Never'}</p><p className="text-xs text-slate-500">Current job: {agent.currentJobId||'None reported'}</p><p className="mt-2 text-xs text-slate-500">Last printer test: {agent.lastPrinterTestAt?`${new Date(agent.lastPrinterTestAt).toLocaleString()} · ${agent.lastPrinterTestResult?.status}: ${agent.lastPrinterTestResult?.message}`:'Not tested'}</p></div>)}
          <form onSubmit={configure} className="mt-4 flex gap-2"><input required value={printerName} onChange={(e)=>setPrinterName(e.target.value)} placeholder="Exact installed Windows printer name" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"/><button disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white">Save</button></form>
          <p className="mt-2 text-xs text-slate-400">This sends the selected name to the agent; physical availability is not tested from the web server.</p>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold">Queue controls</h2><p className="mt-2 text-sm text-slate-500">Pause prevents the agent from receiving new jobs. Active spooler submissions are not interrupted.</p><button disabled={busy} onClick={toggle} className="mt-5 rounded-xl border border-blue-600 px-4 py-2.5 text-sm font-bold text-blue-700">{data.queuePaused?'Resume queue':'Pause queue'}</button><button disabled={busy||!data.agents.some((a)=>a.status==='online')} onClick={testConnection} className="ml-3 mt-5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold disabled:opacity-50">Test printer connection</button><p className="mt-5 text-xs leading-5 text-slate-400">A successful spooler submission is not proof of physical output. Review uncertain jobs before confirming completion or retrying.</p></section>
      </div>
      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold">Recent errors</h2>{data.recentErrors?.length?<div className="mt-3 divide-y divide-slate-100">{data.recentErrors.map((item)=><div key={item.jobId} className="py-3"><p className="font-semibold text-red-700">{item.jobId} · {item.errorDetails?.code}</p><p className="mt-1 text-sm text-slate-600">{item.errorDetails?.message}</p></div>)}</div>:<Empty text="No recorded printer errors."/>}<p className="mt-2 text-xs text-slate-400">Last successful spooler submission: {data.lastSuccessfulSubmission?`${data.lastSuccessfulSubmission.jobId} at ${new Date(data.lastSuccessfulSubmission.submittedAt).toLocaleString()}`:'No submissions recorded'}</p></section>
      <p className="mt-3 text-xs text-slate-400">Printer testing opens the configured Windows printer through the agent. It cannot confirm paper availability or physical output unless the driver reports it.</p>
    </>}
  </>
}

function Metric({label,value,icon:Icon}){return <div className="rounded-2xl border border-slate-200 bg-white p-5"><Icon size={18} className="text-blue-600"/><p className="mt-3 text-sm text-slate-500">{label}</p><p className="mt-1 text-xl font-bold">{value}</p></div>}

function SettingsPage(){
  const [settings,setSettings]=useState(null);const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false)
  const load=useCallback(async()=>{try{setSettings(await adminGet(token(),'settings'));setError('')}catch(e){setError(getApiError(e))}},[])
  useEffect(()=>{load()},[load])
  async function save(event){event.preventDefault();setBusy(true);setError('');setMessage('');try{const body={...settings,maxUploadSizeBytes:Number(settings.maxUploadSizeBytes),pricePerPage:Number(settings.pricePerPage),maxPageCount:Number(settings.maxPageCount),maxCopies:Number(settings.maxCopies),fileRetentionDays:Number(settings.fileRetentionDays),queuePollingIntervalSeconds:Number(settings.queuePollingIntervalSeconds)};setSettings(await adminPut(token(),'settings',body));setMessage('Settings saved and recorded in the audit log.')}catch(e){setError(getApiError(e))}finally{setBusy(false)}}
  if(!settings&&!error)return <Loading/>
  const set=(key,value)=>setSettings((current)=>({...current,[key]:value}))
  return <><PageTitle title="System settings" description="Changes are validated, persisted, and audit logged."/><ErrorState error={error} onRetry={load}/>{settings&&<form onSubmit={save} className="rounded-2xl border border-slate-200 bg-white p-5 md:p-7"><div className="grid gap-5 sm:grid-cols-2">
    <Field label="Price per unit (₹)"><input type="number" min="0" max="100000" step="0.01" value={settings.pricePerPage} onChange={(e)=>set('pricePerPage',e.target.value)} className="setting-input"/></Field>
    <Field label="Pricing unit"><select value={settings.pricingUnit||'printed_side'} onChange={(e)=>set('pricingUnit',e.target.value)} className="setting-input"><option value="printed_side">Printed side</option><option value="sheet">Physical sheet</option></select></Field>
    <Field label="Maximum upload size (MB)"><input type="number" min="0.001" max="100" step="0.1" value={Number(settings.maxUploadSizeBytes)/1048576} onChange={(e)=>set('maxUploadSizeBytes',Math.round(Number(e.target.value)*1048576))} className="setting-input"/></Field>
    <Field label="Maximum PDF pages"><input type="number" min="1" max="2000" value={settings.maxPageCount} onChange={(e)=>set('maxPageCount',e.target.value)} className="setting-input"/></Field>
    <Field label="Maximum copies"><input type="number" min="1" max="100" value={settings.maxCopies} onChange={(e)=>set('maxCopies',e.target.value)} className="setting-input"/></Field>
    <Field label="File retention (days)"><input type="number" min="1" max="365" value={settings.fileRetentionDays} onChange={(e)=>set('fileRetentionDays',e.target.value)} className="setting-input"/></Field>
    <Field label="Queue polling interval (seconds)"><input type="number" min="5" max="300" value={settings.queuePollingIntervalSeconds} onChange={(e)=>set('queuePollingIntervalSeconds',e.target.value)} className="setting-input"/></Field>
    <Field label="Default orientation"><select value={settings.defaultOrientation} onChange={(e)=>set('defaultOrientation',e.target.value)} className="setting-input"><option value="preserve">Preserve original</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></Field>
    <Field label="Student QR destination URL"><input type="url" required value={settings.studentPortalUrl} onChange={(e)=>set('studentPortalUrl',e.target.value)} className="setting-input"/></Field>
  </div><label className="mt-5 flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm"><input type="checkbox" checked={Boolean(settings.duplexAvailable)} onChange={(e)=>set('duplexAvailable',e.target.checked)} className="mt-1" /><span><b>Duplex printing is available</b><span className="mt-1 block text-xs text-slate-500">Cannot be enabled unless verified printer capability is reported by an agent.</span></span></label>
  {message&&<p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{message}</p>}<button disabled={busy} className="mt-5 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white">{busy?'Saving…':'Save settings'}</button></form>}</>
}
function Field({label,children}){return <label className="block text-sm font-semibold">{label}{children}</label>}

function Reports(){
 const [data,setData]=useState(null);const [error,setError]=useState('');const [range,setRange]=useState(30)
 const load=useCallback(async()=>{try{const from=new Date(Date.now()-(range-1)*86400000).toISOString();setData(await adminGet(token(),'analytics',{from}));setError('')}catch(e){setError(getApiError(e))}},[range])
 useEffect(()=>{load()},[load])
 return <> <PageTitle title="Analytics & reports" description="Daily jobs and verified revenue derived from MongoDB records." action={<select value={range} onChange={(e)=>setRange(Number(e.target.value))} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last 12 months</option></select>}/><ErrorState error={error} onRetry={load}/>{!data?<Loading/>:<><div className="grid gap-5 xl:grid-cols-2"><ChartCard title="Daily print jobs"><ResponsiveContainer width="100%" height={280}><BarChart data={data.jobsByDay}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="_id" tick={{fontSize:10}}/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="jobs" fill="#2563eb" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></ChartCard><ChartCard title="Daily verified revenue (₹)"><ResponsiveContainer width="100%" height={280}><BarChart data={data.revenueByDay}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="date" tick={{fontSize:10}}/><YAxis/><Tooltip formatter={(value)=>`₹${Number(value).toFixed(2)}`}/><Bar dataKey="revenue" fill="#059669" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></ChartCard></div><div className="mt-5 grid gap-5 xl:grid-cols-2"><ChartCard title="Job state breakdown"><ResponsiveContainer width="100%" height={280}><PieChart><Pie data={data.statusTotals} dataKey="count" nameKey="_id" outerRadius={95} label>{data.statusTotals.map((item,index)=><Cell key={item._id} fill={['#2563eb','#059669','#f59e0b','#ef4444','#7c3aed','#0891b2'][index%6]}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer></ChartCard><ChartCard title="Print submission hours (India time)"><div className="space-y-3 pt-2">{data.activeHours.map((item)=><div key={item.hour} className="flex items-center gap-3 text-sm"><span className="w-16 text-slate-500">{String(item.hour).padStart(2,'0')}:00</span><div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-500" style={{width:`${Math.max(5,item.jobs/Math.max(...data.activeHours.map((x)=>x.jobs))*100)}%`}}/></div><b>{item.jobs}</b></div>)}</div></ChartCard></div><div className="mt-5 flex flex-wrap gap-3"><CsvButton type="jobs" setError={setError}/><CsvButton type="payments" setError={setError}/></div></>}</>
}
function ChartCard({title,children}){return <section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="mb-4 font-bold">{title}</h2>{children}</section>}
function CsvButton({type,setError}){return <button onClick={async()=>{try{const file=await adminDownload(token(),`${type}/export.csv`);const url=URL.createObjectURL(file);const link=document.createElement('a');link.href=url;link.download=`ewp-${type}.csv`;link.click();URL.revokeObjectURL(url)}catch(e){setError(getApiError(e))}}} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold"><ArrowDownToLine size={16}/> Export {type} CSV</button>}

function QrCode(){
 const [data,setData]=useState(null);const [error,setError]=useState('')
 const load=useCallback(async()=>{try{setData(await adminGet(token(),'qr-code'));setError('')}catch(e){setError(getApiError(e))}},[])
 useEffect(()=>{load()},[load])
 return <><PageTitle title="Library access QR code" description="This code points only to the public student printing page."/><ErrorState error={error} onRetry={load}/>{!data?<Loading/>:<div className="max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center"><img src={data.dataUrl} alt="QR code for student printing homepage" className="mx-auto w-72 max-w-full"/><p className="mt-4 break-all text-sm font-semibold text-slate-700">{data.url}</p><div className="mt-5 flex justify-center gap-3"><a download="e-way-to-print-library-qr.png" href={data.dataUrl} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white">Download QR</a><button onClick={()=>window.print()} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold">Print</button><Link to="/admin/settings" className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold">Change URL</Link></div></div>}</>
}

function Notifications(){
 const [items,setItems]=useState(null);const [error,setError]=useState('')
 const load=useCallback(async()=>{try{setItems(await adminGet(token(),'notifications'));setError('')}catch(e){setError(getApiError(e))}},[])
 useEffect(()=>{load()},[load])
 return <><PageTitle title="Notifications" description="Operational alerts generated from agent, payment, and job state."/><ErrorState error={error} onRetry={load}/>{!items?<Loading/>:items.length===0?<Empty text="No active notifications. Everything looks good."/>:<div className="space-y-3">{items.map((item,index)=><div key={`${item.type}-${item.reference}-${index}`} className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4"><AlertTriangle size={18} className={item.severity==='error'?'text-red-600':'text-amber-600'}/><div><p className="font-bold">{item.title}</p>{item.message&&<p className="mt-1 text-sm text-slate-600">{item.message}</p>}<p className="mt-1 text-xs text-slate-400">{item.reference} {item.createdAt?`· ${new Date(item.createdAt).toLocaleString()}`:''}</p></div></div>)}</div>}</>
}

export default function AdminSection({section}){
 if(section==='dashboard')return <Dashboard/>
 if(section==='jobs')return <Jobs/>
 if(section==='payments')return <Payments/>
 if(section==='printer')return <PrinterPage/>
 if(section==='settings')return <SettingsPage/>
 if(section==='reports')return <Reports/>
 if(section==='qr')return <QrCode/>
 if(section==='notifications')return <Notifications/>
 return <Empty text="Admin page not found."/>
}
