import { JobForm } from './screens/JobForm'
import { NewJob } from './screens/NewJob'
import { BoqImport } from './screens/BoqImport'
import { VoImport } from './screens/VoImport'
import { OrderSheet } from './screens/Orders'
import { CreateInvoiceSheet, SettingsSheet } from './screens/Settings'
import { Admin } from './screens/Admin'
import { FOUNDER_EVENT } from './components/FounderCode'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { blankSettings, type CompanySettings, type Cost, type Dayworks, type DiaryEntry, type Job, type JobDocument, type ScopeItem, type SiteSuggestion, type Valuation, type Variation, type WorkOrder } from './lib/types'
import { lastJob, lastTab, setPlace, startJob } from './lib/place'
import { db, nextVoNumber, rates, uid } from './lib/db'
import { dayKey } from './lib/dates'
import { buildDayworksPdf, dayworksVariation, dwRef } from './lib/dayworks'
import { accountsCsv, invoiceRows, periods } from './lib/accounts'
import { buildEvidence, evidenceFileName, orderEvidence, schemeEvidence } from './lib/evidence'
import { AccessContext, accessFor } from './lib/access'
import { claimMany, claimTarget, deleteOpenValuation, ensureOpenValuation, isPriced, issueValuation, lockedIn, markAgreed, reviewStage, toggleScope, toggleVariation, valRef } from './lib/valuation'
import { JobsList } from './screens/JobsList'
import { OfficeOverview } from './screens/OfficeOverview'
import { useWide } from './lib/useWide'
import type { SetupStep } from './components/Setup'
import { newNote } from './screens/Notes'
import { fetchPhoto, onRemoteChange } from './lib/sync'
import { decide, priceFromSor, voFromSuggestion } from './lib/siteRead'
import { autoRead, autoReadStopped, resetAutoRead } from './lib/autoRead'
import { SyncBadge } from './components/SyncBadge'
import { keepStorage, makeBackup, downloadBackup, restoreBackup } from './lib/backup'
import { JobView } from './screens/JobView'
import { EditVariation, LogVariation } from './screens/Variations'
import { buildVoRegister, registerFileName } from './lib/voRegister'
import { ScopeForm } from './screens/Scope'
import { savePhoto, saveVideo, saveVoice, saveImageBlob } from './lib/photos'
import { buildCertificate, certificateFileName, shareOrDownload } from './lib/certificate'
import { meta } from './lib/db'
import type { ParsedLine } from './lib/boq'
import type { PackResult } from './lib/packIntake'
import { schemeStreet } from './lib/packJob'
import { tell } from './components/Problem'
import { UndoBar } from './components/Undo'
import { offerUndo } from './lib/undo'
import { voRef } from './lib/format'
import { allocateInvoiceNo, buildInvoice, invoiceAmounts, invoiceFileName, jobMissingForInvoice, missingForInvoice } from './lib/invoice'
import { money } from './lib/format'
import { ALERT_TAB, jobAlerts } from './lib/alerts'
import { lastText, siteDaysSince, valRhythm, weekText } from './lib/rhythm'
import type { WeekAlert } from './screens/Plan'
import { addDays } from './lib/dates'

/**
 * Mastor's own deadlines for the week across all jobs: money overdue, a review or VO late with the client,
 * the valuation week — and, a few days ahead, the valuation week coming on any job with work to claim.
 */

function weekAlerts(jobs: Job[], scope: ScopeItem[], vos: Variation[], vals: Valuation[], orders: WorkOrder[], diary: DiaryEntry[], siteOnly = false): WeekAlert[] {
  const today = dayKey()
  return jobs.filter(j => j.status !== 'Complete').flatMap(j => {
    const of = <T extends { jobId: string }>(xs: T[]) => xs.filter(x => x.jobId === j.id)
    const jv = of(vals), jd = of(diary)
    const own: WeekAlert[] = jobAlerts(j, of(scope), of(vos), jv, of(orders), Date.now(), jd).alerts.filter(a => (siteOnly ? a.site : a.deadline))   // no money: the site's own alerts, as on the job's Home
      .map(a => ({ jobId: j.id, text: a.text, info: a.info, hint: a.hint, kind: a.kind, tab: ALERT_TAB[a.place], site: a.site }))
    const r = valRhythm(j, jv, { diary: jd, today })
    const work = r && (of(scope).some(i => jv.some(v => v.status === 'Open' && v.id === i.valuationId)) || of(vos).some(x => jv.some(v => v.status === 'Open' && v.id === x.valuationId)) || siteDaysSince(r, jd, j.id) > 0)
    const coming = r && work && r.from > today && r.from <= addDays(today, 7)
      ? [{ jobId: j.id, date: r.from, text: `${valRef(r.next)} · valuation week`, hint: lastText(r), tab: 'vals',
        info: `The monthly claim (${valRef(r.next)}) goes in ${weekText(r)}. Tick in the work done so it's ready to send.` }] : []
    return siteOnly ? own : [...own, ...coming]
  })
}
import { Splash } from './components/Splash'
import { Field } from './components/Ui'

// Screens only some people open, some of the time: each loads when first opened (all are kept on the phone by the
// service worker, so they still open with no signal). The site, scope, diary and valuations screens load up front.
const RatesSheet = lazy(() => import('./screens/Rates').then(m => ({ default: m.RatesSheet })))
const TeamSheet = lazy(() => import('./screens/Team').then(m => ({ default: m.TeamSheet })))
const RateCheckSheet = lazy(() => import('./screens/RateCheck').then(m => ({ default: m.RateCheckSheet })))
const CostsSheet = lazy(() => import('./screens/Costs').then(m => ({ default: m.CostsSheet })))
const DayworksSheet = lazy(() => import('./screens/Dayworks').then(m => ({ default: m.DayworksSheet })))
const Dashboard = lazy(() => import('./screens/Dashboard').then(m => ({ default: m.Dashboard })))
const HelpSheet = lazy(() => import('./screens/Help').then(m => ({ default: m.HelpSheet })))

/**
 * What a read pack adds to a job: its lines into scope, the files kept with the job, the addresses and contract ref
 * where the job has none, the PCI's ticked facts as notes and its ticked missing work as unpriced VOs.
 */
async function savePack(job: Job, jobScope: ScopeItem[], lines: ParsedLine[], pack: PackResult) {
  let order = jobScope.reduce((m, s) => Math.max(m, s.order), 0)
  for (const l of lines) {
    await db.putScope({ id: uid(), jobId: job.id, code: l.code, description: l.description, room: l.room, qty: l.qty, unit: l.unit, rate: l.rate, valuationId: null, order: ++order, createdAt: Date.now(), property: l.property || undefined, workstream: l.workstream || undefined, hours: l.hours, contract: l.contract })
  }
  // the pack itself stays with the job, so every line can be traced back to the page it came from
  if (pack.files.length > 1) for (const f of pack.files) {
    const fileId = uid(); await db.putPhoto(fileId, f.file)
    await db.put('docs', { id: uid(), jobId: job.id, name: f.file.name.replace(/\.[^.]+$/, ''), kind: 'Client pack', fileId, type: f.file.type || 'application/octet-stream', size: f.file.size, addedAt: Date.now() })
  }
  const street = schemeStreet(pack.addresses)
  const next = { ...job, contractRef: job.contractRef || pack.ref, address: job.address || street || '', properties: Object.keys(pack.addresses).length ? { ...job.properties, ...pack.addresses } : job.properties }
  if (next.contractRef !== job.contractRef || next.address !== job.address || next.properties !== job.properties) await db.putJob(next)
  // what the PCI and surveys say: ticked facts → job notes, ticked missing work → unpriced VOs, each with its quote
  const from = (x: { document: string; page: number | null; quote: string }) => `${x.document.replace(/\.[^.]+$/, '')}${x.page ? `, p. ${x.page}` : ''}: “${x.quote}”`
  const today = dayKey()
  for (const x of pack.facts?.facts.filter(f => f.include) ?? [])
    await db.putDiary({ id: uid(), jobId: job.id, date: today, type: 'note', note: `${x.text}${x.properties.length ? ` (no${x.properties.length > 1 ? 's' : ''}. ${x.properties.join(', ')})` : ''}\n— ${from(x)}`, labour: null, weather: '', mediaId: null, originalMediaId: null, room: '', voId: null, category: x.category, pinned: x.category === 'H&S', createdAt: Date.now() })
  for (const x of pack.facts?.extras.filter(e => e.include) ?? [])
    await db.putVariation({ id: uid(), jobId: job.id, number: await nextVoNumber(job.id), description: x.text, room: x.properties.length > 1 ? `Nos. ${x.properties.join(', ')}` : '', property: x.properties.length === 1 ? x.properties[0] : undefined, qty: null, unit: '', rate: null, code: '', reason: `${x.why ? x.why + ' ' : ''}— ${from(x)}`, clientRef: '', status: 'Identified', photoIds: [], dateRaised: Date.now(), valuationId: null })
}

export default function App() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [vos, setVos] = useState<Variation[]>([])
  const [scope, setScope] = useState<ScopeItem[]>([])
  const [vals, setVals] = useState<Valuation[]>([])
  const [diary, setDiary] = useState<DiaryEntry[]>([])
  const [costs, setCosts] = useState<Cost[]>([])
  const [orders, setOrders] = useState<WorkOrder[]>([])
  const [dayworks, setDayworks] = useState<Dayworks[]>([])
  const [docs, setDocs] = useState<JobDocument[]>([])
  const [costsOpen, setCostsOpen] = useState(false)
  const [dwOpen, setDwOpen] = useState<'list' | 'new' | null>(null)
  const [orderOpen, setOrderOpen] = useState<WorkOrder | 'new' | null>(null)
  const [logFrom, setLogFrom] = useState<DiaryEntry | null>(null)
  const [settings, setSettings] = useState<CompanySettings | undefined>(undefined)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [ratesOpen, setRatesOpen] = useState(false)
  const [teamOpen, setTeamOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const [access, setAccess] = useState(accessFor(null))
  const [invoicing, setInvoicing] = useState<Valuation | null>(null)
  // the invoice that sent you to fill in missing details: saving them brings you back to it
  const [resumeInvoice, setResumeInvoice] = useState<Valuation | null>(null)
  const [companyName, setCompanyName] = useState('')
  const [voImport, setVoImport] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  // the open job is kept in the address, so a reload comes back to it (src/lib/place.ts)
  const [openId, setOpenIdState] = useState<string | null>(startJob)
  // a job opens on the tab you last used in it, unless something asks for a particular one (an alert: Vals)
  const setOpenId = (id: string | null, tab: string | null = null) => { setOpenIdState(id); setPlace({ job: id, tab: tab ?? (id ? lastTab(id) : null) }) }
  // a phone's bottom tabs away from a job: the list (Jobs) or the week (Plan); Site opens the last job used, on its
  // capture screen (none ever, or since deleted: the list)
  const [home, setHome] = useState<'jobs' | 'plan'>('jobs')
  const wide = useWide()   // the office (≥ 1024 px) gets the overview in place of the jobs list
  const toSite = () => { const id = lastJob(); if (id && jobs.some(j => j.id === id)) setOpenId(id, 'site'); else { setHome('jobs'); setOpenId(null) } }
  const toHome = (v: 'jobs' | 'plan') => { setHome(v); setOpenId(null) }
  const [jobForm, setJobForm] = useState<'new' | 'edit' | null>(null)
  const [newJob, setNewJob] = useState<boolean | File[]>(false)   // files: chosen with New job on the jobs list
  const [logging, setLogging] = useState(false)
  const [logHouse, setLogHouse] = useState<string | null>(null)   // Add VO from inside a house: that house, already picked
  const [editing, setEditing] = useState<Variation | null>(null)
  const [scopeForm, setScopeForm] = useState<ScopeItem | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const [ready, setReady] = useState(false)
  const [showDash, setShowDash] = useState(false)
  const [intro, setIntro] = useState(false)

  const books = settings?.rateBooks ?? []
  const reload = useCallback(async () => {
    const js = await db.jobs()
    const [v, s, va, di] = await Promise.all([
      Promise.all(js.map(j => db.variations(j.id))),
      Promise.all(js.map(j => db.scope(j.id))),
      Promise.all(js.map(j => db.valuations(j.id))),
      Promise.all(js.map(j => db.diary(j.id))),
    ])
    const [co_, or_, dw_, dc_] = await Promise.all([
      Promise.all(js.map(j => db.list('costs', j.id))), Promise.all(js.map(j => db.list('orders', j.id))),
      Promise.all(js.map(j => db.list('dayworks', j.id))), Promise.all(js.map(j => db.list('docs', j.id))),
    ])
    const [st, co] = await Promise.all([db.settings(), meta.get<{ role?: string; name?: string }>('company')])
    // every state set together after the last await, so the screen updates in one go
    setJobs(js); setVos(v.flat()); setScope(s.flat()); setVals(va.flat()); setDiary(di.flat()); setSettings(st)
    setCosts(co_.flat()); setOrders(or_.flat()); setDayworks(dw_.flat()); setDocs(dc_.flat())
    setAccess(a => (a.role === (co?.role ?? null) ? a : accessFor(co?.role))); setCompanyName(co?.name ?? ''); setReady(true)
  }, [])
  useEffect(() => { reload(); keepStorage() }, [reload])

  // ---- saving: the screen changes first, the device write follows, then only that job's records are re-read ----
  type Part = 'jobs' | 'scope' | 'vos' | 'vals' | 'diary' | 'costs' | 'orders' | 'dayworks' | 'docs'
  const refresh = useCallback(async (jobId: string, parts: Part[]) => {
    const swap = <T extends { jobId: string }>(fresh: T[]) => (all: T[]) => [...all.filter(x => x.jobId !== jobId), ...fresh]
    const got = await Promise.all(parts.map(async p => p === 'jobs' ? db.jobs() : p === 'scope' ? db.scope(jobId) : p === 'vos' ? db.variations(jobId) : p === 'vals' ? db.valuations(jobId)
      : p === 'diary' ? db.diary(jobId) : db.list(p, jobId)))
    parts.forEach((p, i) => {
      const rows = got[i] as never[]
      if (p === 'jobs') setJobs(rows); else if (p === 'scope') setScope(swap<ScopeItem>(rows)); else if (p === 'vos') setVos(swap<Variation>(rows)); else if (p === 'vals') setVals(swap<Valuation>(rows))
      else if (p === 'diary') setDiary(swap<DiaryEntry>(rows)); else if (p === 'costs') setCosts(swap<Cost>(rows)); else if (p === 'orders') setOrders(swap<WorkOrder>(rows))
      else if (p === 'dayworks') setDayworks(swap<Dayworks>(rows)); else setDocs(swap<JobDocument>(rows))
    })
  }, [])
  // writes run one after another (two quick ticks never race to open two valuations); the re-read waits until the last
  // one queued has landed, so a tick made meanwhile is never drawn back. A write that fails says so and the screen goes
  // back to what the device really holds.
  const queue = useRef({ chain: Promise.resolve() as Promise<unknown>, waiting: 0, dirty: new Map<string, Set<Part>>(), failed: false })
  const act = useCallback(<T,>(jobId: string, parts: Part[], write: () => Promise<T>, patch?: () => void): Promise<T | undefined> => {
    patch?.()
    const q = queue.current
    q.waiting++
    const mine = (q.dirty.get(jobId) ?? new Set<Part>()); parts.forEach(p => mine.add(p)); q.dirty.set(jobId, mine)
    const done = q.chain.then(write).then(r => r, e => { q.failed = true; tell(e, 'That didn’t save on this device. The screen shows what’s saved; try it again.'); return undefined })
    q.chain = done.then(async () => {
      if (--q.waiting) return
      const dirty = q.dirty, failed = q.failed
      q.dirty = new Map(); q.failed = false
      if (failed) await reload()
      else for (const [id, ps] of dirty) await refresh(id, [...ps])
    })
    return q.chain.then(() => done)
  }, [reload, refresh])
  // a job opens at its top, however far down the jobs screen it was tapped
  useEffect(() => { const el = document.scrollingElement; if (el) el.scrollTop = 0 }, [openId])
  // changes made on another device arrive → refresh what's on screen
  useEffect(() => onRemoteChange(() => { void reload() }), [reload])
  // site captures are read against the scope on their own, on the office's devices (src/lib/autoRead.ts)
  const [readNote, setReadNote] = useState<string | null>(null)
  useEffect(() => {
    if (!ready || !access.money) return
    const go = () => { void autoRead(async () => { setReadNote(autoReadStopped()); await reload() }) }
    go()
    const t = window.setInterval(go, 5 * 60_000)
    const seen = () => { if (document.visibilityState === 'visible') go() }
    document.addEventListener('visibilitychange', seen)
    // a founder code was accepted: reading starts again now, not at the next open
    const founder = () => { resetAutoRead(); setReadNote(null); go() }
    window.addEventListener(FOUNDER_EVENT, founder)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', seen); window.removeEventListener(FOUNDER_EVENT, founder) }
  }, [ready, access.money, diary.length, reload])
  // the admin page: /app?admin=1. It draws nothing unless the server says this person is the admin (src/screens/Admin.tsx)
  const [adminOpen, setAdminOpen] = useState(() => new URLSearchParams(location.search).get('admin') === '1')

  const job = jobs.find(j => j.id === openId) ?? null
  const jobVos = job ? vos.filter(v => v.jobId === job.id) : []
  const jobScope = job ? scope.filter(s => s.jobId === job.id) : []
  // the job's houses, for putting a VO at one: from its works orders' addresses and its scope lines
  const houses = job ? [...new Set([...Object.keys(job.properties ?? {}), ...jobScope.map(s => s.property ?? '').filter(Boolean)])]
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(k => ({ key: k, label: job.properties?.[k]?.split(',')[0] || `No. ${k}` })) : []
  const jobVals = job ? vals.filter(v => v.jobId === job.id) : []
  const jobDiary = job ? diary.filter(d => d.jobId === job.id) : []
  const jobCosts = job ? costs.filter(c => c.jobId === job.id) : []
  const jobOrders = job ? orders.filter(o => o.jobId === job.id) : []
  const jobDayworks = job ? dayworks.filter(d => d.jobId === job.id) : []
  const jobDocs = job ? docs.filter(d => d.jobId === job.id) : []
  /** A batch of ticks shown at once, when the valuation they go into is already open. */
  const tickNow = (items: ScopeItem[]) => () => {
    const to = claimTarget(jobVals)?.id; if (!to) return
    const ids = new Set(items.filter(i => !i.valuationId && isPriced(i)).map(i => i.id))
    setScope(all => all.map(x => (ids.has(x.id) ? { ...x, valuationId: to } : x)))
  }
  // ---- act, then Undo (lib/undo.ts): Mastor's own records change on the tap and can be taken back for a few seconds ----
  /** Tick a batch into the valuation; more than one line offers Undo, which unticks exactly those. */
  const claim = (jobId: string, items: ScopeItem[]) => {
    const live = items.filter(i => !i.valuationId && isPriced(i)); if (!live.length) return
    void act(jobId, ['scope', 'vals'], () => claimMany(live), tickNow(live))
    if (live.length > 1) offerUndo(`${live.length} lines ticked`, () => act(jobId, ['scope', 'vals'], () => db.putScopeMany(live.map(i => ({ ...i, valuationId: null })))))
  }
  /**
   * Approve or reject one site suggestion. Returns the entry as it now stands and how to take the decision back:
   * lines go back out of the valuation (and a valuation this opened, if it's left empty, goes), a VO it raised is
   * removed (the photo stays: it belongs to the diary), a note it saved is removed, the suggestion is open again.
   */
  const siteDecision = async (job: Job, given: DiaryEntry, s: SiteSuggestion, state: 'approved' | 'rejected') => {
    // always decide on the entry as saved now, never the copy the screen loaded: another decision may have changed it
    let e = (await db.diary(job.id)).find(d => d.id === given.id) ?? given
    const wasState = e.read?.suggestions.find(x => x.id === s.id)?.state ?? 'open'
    const undo: (() => Promise<unknown>)[] = []
    let setVo: string | null = null
    if (state === 'approved') {
      if (s.kind === 'complete') {
        const lines = (await db.scope(job.id)).filter(i => s.lineIds.includes(i.id) && !i.valuationId && isPriced(i))
        if (lines.length) {
          const hadTarget = !!claimTarget(await db.valuations(job.id))
          const v = await ensureOpenValuation(job.id)
          await db.putScopeMany(lines.map(i => ({ ...i, valuationId: v.id, evidence: [...new Set([...(i.evidence ?? []), e.id])] })))
          undo.push(async () => {
            // only lines still sitting in this valuation, and only while it hasn't been sent: a sent valuation is locked
            const vals = await db.valuations(job.id)
            const val = vals.find(x => x.id === v.id)
            if (!val || val.status !== 'Open') return
            const now = (await db.scope(job.id)).filter(i => i.valuationId === v.id)
            const back = lines.flatMap(o => { const c = now.find(i => i.id === o.id); return c ? [{ ...c, valuationId: o.valuationId ?? null, evidence: o.evidence }] : [] })
            if (back.length) await db.putScopeMany(back)
            if (!hadTarget && !(await db.scope(job.id)).some(i => i.valuationId === v.id) && !(await db.variations(job.id)).some(x => x.valuationId === v.id)) await db.deleteValuation(v.id)
          })
        }
      } else if (s.kind === 'vo') {
        const jobScope = await db.scope(job.id)
        const vo = priceFromSor(voFromSuggestion(s, e, job.id, await nextVoNumber(job.id)), { scope: jobScope, books, items: await rates.all() })
        await db.putVariation(vo)
        if (e.type === 'photo' && !e.voId) { e = { ...e, voId: vo.id }; setVo = vo.id }
        undo.push(async () => {
          // never take back a VO that has since been claimed in a valuation
          const now = (await db.variations(job.id)).find(x => x.id === vo.id)
          if (now && !now.valuationId) await db.deleteVariation(now, true)
        })
      } else {
        const note: DiaryEntry = { id: uid(), jobId: job.id, date: e.date, type: 'note', note: `${s.text}${s.quote ? `\n— on site: “${s.quote}”` : ''}`, labour: null, weather: '', mediaId: null, originalMediaId: null, room: s.room, voId: null, category: 'Site', createdAt: Date.now() }
        await db.putDiary(note)
        undo.push(() => db.deleteDiary(note, true))
      }
    }
    const entry = decide(e, s.id, state)
    await db.putDiary(entry)
    return { entry, undo: async () => {
      for (const u of undo.reverse()) await u()
      // put back only this suggestion (and the VO link this decision made), not the whole entry: later decisions stay
      const cur = (await db.diary(job.id)).find(d => d.id === e.id)
      if (!cur?.read) return
      await db.putDiary({ ...cur, voId: setVo && cur.voId === setVo ? null : cur.voId, read: { ...cur.read, suggestions: cur.read.suggestions.map(x => (x.id === s.id ? { ...x, state: wasState } : x)) } })
    } }
  }
  /** Remove scope lines; Undo puts them back as they were. */
  const removeLines = (jobId: string, items: ScopeItem[], said: string) => {
    if (!items.length) return
    const ids = new Set(items.map(i => i.id))
    void act(jobId, ['scope'], async () => { for (const id of ids) await db.deleteScope(id) }, () => setScope(all => all.filter(x => !ids.has(x.id))))
    offerUndo(said, () => act(jobId, ['scope'], () => db.putScopeMany(items)))
  }
  const DIARY_WORD: Record<DiaryEntry['type'], string> = { photo: 'Photo', video: 'Video', voice: 'Voice note', note: 'Note', day: 'Site day', todo: 'To-do', event: 'Key date', done: 'Done mark' }
  /** Delete a diary record (a photo, a note, a to-do, a key date and its to-dos' links). Its files go only once Undo closes. */
  const removeDiary = (e: DiaryEntry, linked: DiaryEntry[] = []) => {
    const media = [e.mediaId, e.originalMediaId].filter((x): x is string => !!x)
    const gone = act(e.jobId, ['diary'], async () => { await db.deleteDiary(e, true); for (const t of linked) await db.putDiary({ ...t, linkId: null }) },
      () => setDiary(all => all.filter(x => x.id !== e.id).map(x => (linked.some(t => t.id === x.id) ? { ...x, linkId: null } : x))))
    if (e.type === 'done') { void gone.then(() => db.dropMedia(media)); return gone }   // taking a Done mark back is its own undo
    offerUndo(`${DIARY_WORD[e.type]} deleted`, () => act(e.jobId, ['diary'], async () => { await db.putDiary(e); for (const t of linked) await db.putDiary(t) }), () => db.dropMedia(media))
    return gone
  }
  const removeVo = (v: Variation) => {
    void act(v.jobId, ['vos'], () => db.deleteVariation(v, true), () => setVos(all => all.filter(x => x.id !== v.id)))
    offerUndo(`${voRef(v.number)} deleted`, () => act(v.jobId, ['vos'], () => db.putVariation(v)), () => db.dropMedia(v.photoIds))
  }

  const setupSteps: SetupStep[] | undefined = access.money ? [
            { key: 'company', label: 'Your company details', hint: 'Name, address, VAT number and bank details: they go on every invoice.', done: !missingForInvoice(settings).length, onClick: () => setSettingsOpen(true) },
            { key: 'rates', label: 'Your schedule of rates', hint: 'Import the SoR you price from, so lines and VOs are checked against it.', done: books.length > 0, onClick: () => setRatesOpen(true), skip: 'We don’t use one' },
            ...(access.manage ? [{ key: 'team', label: 'Your team', hint: 'Directors, QSs, site managers and foremen: whoever runs the job.', done: false, onClick: () => setTeamOpen(true), skip: 'Just me for now' }] : []),
            { key: 'job', label: 'Your first job, from the client’s pack', hint: 'The schedule, works orders and surveys: every line read for you to check.', done: jobs.length > 0, onClick: () => setNewJob(true) },
          ] : undefined
  return (
    <AccessContext.Provider value={access}>
      {ready && job && <div className="banner"><SyncBadge dark /></div>}
      {!ready ? null : showDash && !job ? (
        <Suspense fallback={null}><Dashboard jobs={jobs} scope={scope} vos={vos} vals={vals} costs={costs} diary={diary} orders={orders} dayRate={settings?.labourDayRate} onBack={() => setShowDash(false)} onOpenJob={j => { setShowDash(false); setOpenId(j.id) }} /></Suspense>
      ) : job ? (
        <JobView job={job} vos={jobVos} scope={jobScope} vals={jobVals}
          onBack={() => setOpenId(null)} onJobs={() => toHome('jobs')} onPlan={() => toHome('plan')} onSetup={() => setJobForm('edit')} onUpdateJob={j => { void act(j.id, ['jobs'], () => db.putJob(j), () => setJobs(js => js.map(x => (x.id === j.id ? j : x)))) }}
          onLogVariation={h => { setLogHouse(h ?? null); setLogging(true) }} onEditVariation={setEditing}
          onToggleVo={v => { void act(job.id, ['vos', 'vals'], () => toggleVariation(v, jobVals), () => {
            // the tick shows at once when it's known where it goes; the first tick of a month opens the valuation first
            if (lockedIn(v, jobVals)) return
            const to = v.valuationId ? null : isPriced(v) && v.status !== 'Rejected' ? claimTarget(jobVals)?.id : undefined
            if (to !== undefined) setVos(all => all.map(x => (x.id === v.id ? { ...x, valuationId: to } : x)))
          }) }}
          onToggleScope={i => { void act(job.id, ['scope', 'vals'], () => toggleScope(i, jobVals), () => {
            if (lockedIn(i, jobVals)) return
            const to = i.valuationId ? null : isPriced(i) ? claimTarget(jobVals)?.id : undefined
            if (to !== undefined) setScope(all => all.map(x => (x.id === i.id ? { ...x, valuationId: to } : x)))
          }) }}
          onClaimMany={items => claim(job.id, items)}
          onClearUnclaimed={items => { const out = items.filter(i => !i.valuationId); removeLines(job.id, out, `${out.length} unclaimed line${out.length === 1 ? '' : 's'} cleared`) }}
          onDeleteScope={items => { const out = items.filter(i => !lockedIn(i, jobVals)); removeLines(job.id, out, `${out.length} scope line${out.length === 1 ? '' : 's'} deleted`) }}
          onAddScope={() => setScopeForm('new')} onEditScope={setScopeForm} onImportScope={() => setImporting(true)} onCheckRates={books.length ? () => setChecking(true) : undefined}
          onEvidence={async () => { const company = settings?.name || (await meta.get<{ name: string }>('company'))?.name; await shareOrDownload(await buildEvidence(schemeEvidence(job, jobScope, jobVals, jobDiary, company)), evidenceFileName(job, 'scheme')) }}
          onIssue={async v => (await act(job.id, ['vals', 'scope', 'vos'], () => issueValuation(v))) ?? v}
          // sent is Mastor's own record of it: for a few seconds it can be taken back (the PDF already saved stays saved)
          onUndoSend={before => offerUndo(`${valRef(before.number)} marked sent`, () => act(job.id, ['vals'], async () => {
            // only while it's still just sent: once agreed or invoiced, that record stands
            const now = (await db.valuations(job.id)).find(x => x.id === before.id)
            if (!now || reviewStage(now) !== 'review') { tell(new Error('moved on'), `${valRef(before.number)} has moved on since it was sent, so it stays sent.`); return }
            await db.putValuation(before)
          }))}
          onReview={(v, note) => { void act(job.id, ['vals', 'diary'], async () => { await db.putValuation({ ...v, byClaude: null }); if (note) await db.putDiary(newNote(job, note, 'Commercial')) }) }}
          onDeleteOpenVal={v => {
            const lines = jobScope.filter(i => i.valuationId === v.id), extras = jobVos.filter(x => x.valuationId === v.id)
            void act(job.id, ['vals', 'scope', 'vos'], () => deleteOpenValuation(v, jobScope, jobVos))
            offerUndo(`${valRef(v.number)} deleted: its lines are back in live`, () => act(job.id, ['vals', 'scope', 'vos'], async () => { await db.putValuation(v); await db.putScopeMany(lines); await db.putVariationMany(extras) }))
          }}
          onPaid={v => { void act(job.id, ['vals'], () => db.putValuation(v), () => setVals(all => all.map(x => (x.id === v.id ? v : x)))) }}
          onImportVo={() => setVoImport(true)}
          onVoRegister={async () => {
            const company = settings?.name || (await meta.get<{ name: string }>('company'))?.name
            await shareOrDownload(await buildVoRegister({ job, vos: jobVos, vals: jobVals, company }), registerFileName(job))
          }}
          onCreateInvoice={v => setInvoicing(v)}
          onInvoicePdf={async v => { if (!settings) return; await shareOrDownload(await buildInvoice({ job, val: v, scope: jobScope, vos: jobVos, settings }), invoiceFileName(job, v)) }}
          onCertificate={async v => {
            const company = (await meta.get<{ name: string }>('company'))?.name
            const blob = await buildCertificate({ job, val: v, vals: jobVals, scope: jobScope, vos: jobVos, company })
            await shareOrDownload(blob, certificateFileName(job, v))
          }}
          onDayworks={(fresh: boolean) => setDwOpen(fresh ? 'new' : 'list')}
          docs={jobDocs}
          onAddDoc={async (file, kind, name) => { const fileId = uid(); await db.putPhoto(fileId, file); await act(job.id, ['docs'], () => db.put('docs', { id: uid(), jobId: job.id, name, kind, fileId, type: file.type || 'application/octet-stream', size: file.size, addedAt: Date.now() })) }}
          onOpenDoc={async d => {
            const blob = (await db.photo(d.fileId)) ?? (await fetchPhoto(d.fileId))
            if (!blob) { tell(new Error('document not on this device'), 'That document isn’t on this device yet and couldn’t be fetched. Check the signal and try again.'); return }
            const ext = d.type === 'application/pdf' ? '.pdf' : ''
            await shareOrDownload(new Blob([blob], { type: d.type }), d.name.replace(/[^A-Za-z0-9 _.-]+/g, '_') + ext)
          }}
          onDeleteDoc={async d => { const ok = await act(job.id, ['docs'], async () => { await db.remove('docs', d); return true }, () => setDocs(all => all.filter(x => x.id !== d.id))); if (ok) offerUndo('Document removed', () => act(job.id, ['docs'], () => db.put('docs', d)), () => db.deletePhoto(d.fileId)) }}
          orders={jobOrders} onNewOrder={() => setOrderOpen('new')} onOpenOrder={setOrderOpen} onClaimOrders={lines => claim(job.id, lines)}
          diary={jobDiary} costs={jobCosts} dayRate={settings?.labourDayRate} onCosts={() => setCostsOpen(true)}
          onSaveDiary={async (e, markedUp) => {
            // mark-up saves a NEW image; the first original is always kept
            if (markedUp) { const id = await saveImageBlob(markedUp); e = { ...e, originalMediaId: e.originalMediaId ?? e.mediaId, mediaId: id } }
            const entry = e
            await act(job.id, ['diary'], () => db.putDiary(entry), () => setDiary(all => (all.some(x => x.id === entry.id) ? all.map(x => (x.id === entry.id ? entry : x)) : [...all, entry])))
          }}
          onDeleteDiary={(e, linked) => { void removeDiary(e, linked) }}
          onAddMedia={async (file, kind, date) => {
            const mediaId = kind === 'video' ? await saveVideo(file as File) : kind === 'voice' ? await saveVoice(file) : await savePhoto(file as File)
            const entry: DiaryEntry = { id: uid(), jobId: job.id, date, type: kind, note: '', labour: null, weather: '', mediaId, originalMediaId: null, room: '', voId: null, createdAt: Date.now() }
            await act(job.id, ['diary'], () => db.putDiary(entry), () => setDiary(all => [...all, entry]))
            return entry
          }}
          onRaiseVoFromPhoto={e => { setLogFrom(e); setLogging(true) }}
          onDecideSite={(e, s, state) => act(job.id, ['scope', 'vals', 'vos', 'diary'], () => siteDecision(job, e, s, state)).then(r => { if (!r) throw new Error('not saved') })}
          onApproveSite={items => act(job.id, ['scope', 'vals', 'vos', 'diary'], async () => {
            // one entry can carry several suggestions: each decision builds on the entry the last one left
            const cur = new Map<string, DiaryEntry>(), undos: (() => Promise<void>)[] = []
            for (const { entry, s } of items) {
              const r = await siteDecision(job, cur.get(entry.id) ?? entry, s, 'approved')
              cur.set(entry.id, r.entry); undos.push(r.undo)
            }
            offerUndo(`${items.length} approved from site`, () => act(job.id, ['scope', 'vals', 'vos', 'diary'], async () => { for (const u of undos.reverse()) await u() }))
            return true
          }).then(r => { if (!r) throw new Error('not saved') })}
          readNote={readNote} />
      ) : wide ? (
        <OfficeOverview jobs={jobs} scope={scope} vos={vos} vals={vals} orders={orders} diary={diary} money={access.money} setup={setupSteps}
          alerts={weekAlerts(jobs, scope, vos, vals, orders, diary, !access.money)} onOpenJob={(j, tab) => setOpenId(j.id, tab)}
          onToggle={async e => { const t = { ...e, doneAt: e.doneAt ? null : Date.now(), byClaude: null }; await act(e.jobId, ['diary'], () => db.putDiary(t), () => setDiary(all => all.map(x => (x.id === t.id ? t : x)))) }}
          onNew={files => setNewJob(files)} onByHand={() => setJobForm('new')} onDashboard={() => setShowDash(true)} onSettings={() => setSettingsOpen(true)} />
      ) : (
        <JobsList jobs={jobs} scope={scope} vos={vos} orders={orders} diary={diary} onOpen={j => setOpenId(j.id)} view={home} onView={setHome} onSite={toSite}
          setup={setupSteps}
          alerts={weekAlerts(jobs, scope, vos, vals, orders, diary)}
          onToggle={async e => { const t = { ...e, doneAt: e.doneAt ? null : Date.now(), byClaude: null }; await act(e.jobId, ['diary'], () => db.putDiary(t), () => setDiary(all => all.map(x => (x.id === t.id ? t : x)))) }} onOpenLine={(j, tab) => setOpenId(j.id, tab ?? 'diary')} onNew={files => setNewJob(files)} onByHand={() => setJobForm('new')} onDashboard={() => setShowDash(true)} onSettings={() => setSettingsOpen(true)} />
      )}

      <Suspense fallback={null}>
      {voImport && job && access.money && <VoImport job={job} vos={jobVos} houses={houses} onClose={() => setVoImport(false)}
        onApply={async (vo, dec, file) => {
          const isImage = file.type.startsWith('image/')
          const ref = vo.ref.trim()
          // with the client's reference the VOs are instructed; without one they wait, raised, for it
          const reason = ref ? `Client’s instruction ${ref}${vo.issuedBy ? ` (${vo.issuedBy})` : ''}${vo.date ? ` issued ${new Date(vo.date).toLocaleDateString('en-GB')}` : ''}`
            : `From the client’s VO document (${file.name})`
          for (const d of dec.filter(x => x.include)) {
            const l = vo.lines[d.line]
            // every VO keeps its own copy of the document (deleting one never deletes another's evidence)
            const copy = await saveImageBlob(file)
            const att = { id: copy, name: file.name, type: file.type || 'application/octet-stream' }
            const base = { ...(ref ? { clientRef: ref, status: 'Instructed' as const } : {}), qty: l.qty, unit: l.unit || 'item', rate: l.rate, code: l.code }
            if (d.target !== 'new') {
              const v = jobVos.find(x => x.id === d.target); if (!v) continue
              await db.putVariation({ ...v, ...base, code: l.code || v.code, reason: v.reason ? `${v.reason}\n${reason}` : reason,
                photoIds: isImage ? [...v.photoIds, copy] : v.photoIds, attachments: [...(v.attachments ?? []), att] })
            } else {
              await db.putVariation({ status: 'Identified', clientRef: '', ...base, id: uid(), jobId: job.id, number: await nextVoNumber(job.id), description: l.description, room: l.room !== 'General' ? l.room : '',
                property: d.property || undefined, reason, photoIds: isImage ? [copy] : [], dateRaised: vo.date ?? Date.now(), valuationId: null, attachments: [att] })
            }
          }
          setVoImport(false); await reload()
        }} />}
      {adminOpen && <Admin onClose={() => { setAdminOpen(false); const u = new URL(location.href); u.searchParams.delete('admin'); history.replaceState(history.state, '', u) }} />}
      {settingsOpen && <SettingsSheet settings={settings ?? (companyName ? { ...blankSettings(), name: companyName } : undefined)} onClose={() => { setSettingsOpen(false); setResumeInvoice(null) }}
        onSave={async s => { await db.putSettings(s); setSettingsOpen(false); await reload(); if (resumeInvoice) { setInvoicing(resumeInvoice); setResumeInvoice(null) } }}
        onBackup={async () => downloadBackup(await makeBackup())}
        onRestore={async text => { const r = await restoreBackup(text); await reload(); return r.jobs }}
        onPlayIntro={() => { setSettingsOpen(false); setIntro(true) }} onRates={() => { setSettingsOpen(false); setRatesOpen(true) }} onTeam={() => { setSettingsOpen(false); setTeamOpen(true) }}
        onHelp={() => { setSettingsOpen(false); setHelpOpen(true) }}
        onExportInvoices={async (format, period, code) => {
          const [from, to] = periods()[period]
          const rows = invoiceRows(jobs, vals, scope, vos, from, to)
          if (!rows.length) return 0
          await db.putSettings({ ...(settings ?? blankSettings()), accountsFormat: format, accountsCode: code, updatedAt: Date.now() })
          const a = document.createElement('a')
          a.href = URL.createObjectURL(new Blob([accountsCsv(rows, format, code)], { type: 'text/csv' }))
          a.download = `mastor-invoices-${format}-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 5000)
          return rows.length
        }} />}
      {orderOpen && job && <OrderSheet key={orderOpen === 'new' ? 'new' : orderOpen.id} job={job} order={orderOpen === 'new' ? undefined : orderOpen} scope={jobScope} vals={jobVals} books={books}
        onClose={() => setOrderOpen(null)}
        onEvidence={async o => { const company = settings?.name || (await meta.get<{ name: string }>('company'))?.name; await shareOrDownload(await buildEvidence(orderEvidence(job, o, jobScope, company)), evidenceFileName(job, `Order ${o.ref}`)) }}
        onSave={async (o, lines, removed) => {
          await db.put('orders', o)
          for (const l of lines) await db.putScope(l)
          for (const l of removed) if (!lockedIn(l, jobVals)) await db.deleteScope(l.id)
          setOrderOpen(null); await reload()
        }}
        onDelete={orderOpen !== 'new' ? async () => {
          const o = orderOpen as WorkOrder
          const lines = jobScope.filter(i => i.orderId === o.id)
          for (const l of lines) await db.deleteScope(l.id)
          await db.remove('orders', o); setOrderOpen(null); await reload()
          offerUndo('Order deleted', async () => { await db.put('orders', o); await db.putScopeMany(lines); await reload() })
        } : undefined} />}
      {dwOpen && job && <DayworksSheet job={job} sheets={jobDayworks} vos={jobVos} books={books} startNew={dwOpen === 'new'} onClose={() => setDwOpen(null)}
        onSave={async d => { await db.put('dayworks', d); await reload() }}
        onDelete={async d => { await db.remove('dayworks', d); await reload(); offerUndo('Dayworks sheet deleted', async () => { await db.put('dayworks', d); await reload() }) }}
        onPdf={async d => { const company = settings?.name || (await meta.get<{ name: string }>('company'))?.name; await shareOrDownload(await buildDayworksPdf(d, job, company, access.money), `${(job.contractRef || job.name).replace(/[^A-Za-z0-9-]+/g, '_')}_${dwRef(d.number).replace(' ', '')}.pdf`) }}
        onClaim={async d => {
          // claimed through a variation: one item at the sheet's total, kept in step if the sheet changes before it's valued
          const existing = jobVos.find(v => v.id === d.voId)
          const vo = dayworksVariation(d, job, existing?.number ?? await nextVoNumber(job.id), existing)
          await db.putVariation(vo); await db.put('dayworks', { ...d, voId: vo.id }); await reload()
        }} />}
      {costsOpen && job && access.money && <CostsSheet job={job} scope={jobScope} vos={jobVos} diary={jobDiary} costs={jobCosts} dayRate={settings?.labourDayRate}
        onClose={() => setCostsOpen(false)} onSave={async c => { await db.put('costs', c); await reload() }} onDelete={async c => { await db.remove('costs', c); await reload(); offerUndo('Cost deleted', async () => { await db.put('costs', c); await reload() }) }} />}
      {checking && job && access.money && <RateCheckSheet books={books} lines={jobScope} onClose={() => setChecking(false)} />}
      {helpOpen && <HelpSheet onClose={() => setHelpOpen(false)} />}
      {teamOpen && access.manage && <TeamSheet company={settings?.name ?? ''} onClose={() => setTeamOpen(false)} />}
      {ratesOpen && access.money && <RatesSheet books={books} onClose={() => setRatesOpen(false)}
        onAddBooks={async (added, items) => {
          // the book list goes in company settings (shared); then the lines, which sync as one file per book
          const s = (await db.settings()) ?? blankSettings()
          await db.putSettings({ ...s, rateBooks: [...(s.rateBooks ?? []), ...added], updatedAt: Date.now() })
          for (let i = 0; i < added.length; i++) await rates.put(added[i].id, items[i])
          await reload()
        }}
        onRemoveBook={async b => {
          const s = (await db.settings()) ?? blankSettings()
          await db.putSettings({ ...s, rateBooks: (s.rateBooks ?? []).filter(x => x.id !== b.id), updatedAt: Date.now() })
          const lines = (await rates.all()).filter(i => i.bookId === b.id)
          await rates.deleteBook(b.id); await reload()
          offerUndo(`${b.name} removed`, async () => {
            const now = (await db.settings()) ?? blankSettings()
            await db.putSettings({ ...now, rateBooks: [...(now.rateBooks ?? []), b], updatedAt: Date.now() })
            await rates.put(b.id, lines); await reload()
          })
        }} />}
      {intro && <Splash onDone={() => setIntro(false)} />}
      {invoicing && job && (() => {
        const rate = settings?.vatRate ?? 20
        const a = invoiceAmounts(job, invoicing, jobScope, jobVos, rate)
        const alloc = settings ? allocateInvoiceNo(settings, vals) : { number: '—', next: 1 }
        return <CreateInvoiceSheet number={alloc.number} net={money(a.net)} vat={money(a.vat)} total={money(a.total)} rate={rate} missing={missingForInvoice(settings)} jobMissing={jobMissingForInvoice(job)}
          onClose={() => setInvoicing(null)} onSettings={() => { setResumeInvoice(invoicing); setInvoicing(null); setSettingsOpen(true) }} onJobSetup={() => { setResumeInvoice(invoicing); setInvoicing(null); setJobForm('edit') }}
          agreeing={reviewStage(invoicing) === 'review' ? valRef(invoicing.number) : undefined}
          onAgreeOnly={async () => { await db.putValuation(markAgreed(invoicing)); setInvoicing(null); await reload() }}
          onCreate={async date => {
            // re-check against every invoice at the moment of creating, then move the sequence on
            const fresh = await db.settings(); if (!fresh) return
            const all = (await Promise.all((await db.jobs()).map(j => db.valuations(j.id)))).flat()
            const { number, next } = allocateInvoiceNo(fresh, all)
            // an invoice means the client agreed it
            const invoiced = { ...(invoicing.review ? markAgreed(invoicing) : invoicing), invoiceNumber: number, invoiceDate: date, invoiceVatRate: rate }
            await db.putValuation(invoiced)
            await db.putSettings({ ...fresh, nextInvoiceNumber: next, updatedAt: Date.now() })
            setInvoicing(null); await reload()
            // creating it hands over the PDF to send; it stays on the valuation's row to send again
            try { await shareOrDownload(await buildInvoice({ job, val: invoiced, scope: jobScope, vos: jobVos, settings: fresh }), invoiceFileName(job, invoiced)) } catch (e) { tell(e, `Invoice ${number} is made and saved, but its PDF didn’t open. It’s on ${valRef(invoiced.number)}’s row: tap the row, then Invoice PDF.`) }
          }} />
      })()}
      {/* the office's screens: an operative never reaches a figure, even through a stale button */}
      {newJob && access.money && <NewJob books={books} jobs={jobs} files={Array.isArray(newJob) ? newJob : undefined} onClose={() => setNewJob(false)} onByHand={() => { setNewJob(false); setJobForm('new') }}
        onCreate={async (j, lines, pack) => { await db.putJob(j); await savePack(j, [], lines, pack); setNewJob(false); await reload(); setOpenId(j.id) }} />}
      {jobForm && access.money && (
        <JobForm job={jobForm === 'edit' ? job ?? undefined : undefined} jobs={jobs} onClose={() => { setJobForm(null); setResumeInvoice(null) }}
          onSave={async j => { await db.putJob({ ...j, byClaude: null }); setJobForm(null); await reload(); setOpenId(j.id); if (resumeInvoice) { setInvoicing(resumeInvoice); setResumeInvoice(null) } }}
          onDelete={jobForm === 'edit' && job ? async () => {
            const j = job, id = job.id
            const snap = { vos: await db.variations(id), scope: await db.scope(id), vals: await db.valuations(id), diary: await db.diary(id),
              costs: await db.list('costs', id), orders: await db.list('orders', id), dayworks: await db.list('dayworks', id), docs: await db.list('docs', id) }
            await db.deleteJob(id, true); setJobForm(null); setOpenId(null); await reload()
            const media = [...snap.vos.flatMap(v => v.photoIds), ...snap.diary.flatMap(d => [d.mediaId, d.originalMediaId].filter((m): m is string => !!m)), ...snap.docs.map(d => d.fileId), ...snap.orders.flatMap(o => [...(o.beforeIds ?? []), ...(o.afterIds ?? [])]), ...(j.photoId ? [j.photoId] : [])]
            offerUndo(`${j.name} deleted`, async () => {
              await db.putJob(j); await db.putScopeMany(snap.scope)
              for (const v of snap.vals) await db.putValuation(v)
              for (const v of snap.vos) await db.putVariation(v)
              for (const d of snap.diary) await db.putDiary(d)
              for (const r of snap.costs) await db.put('costs', r)
              for (const r of snap.orders) await db.put('orders', r)
              for (const r of snap.dayworks) await db.put('dayworks', r)
              for (const r of snap.docs) await db.put('docs', r)
              await reload()
            }, () => db.dropMedia(media))
          } : undefined} />
      )}
      {logging && job && (
        <LogVariation houses={houses} onClose={() => { setLogging(false); setLogFrom(null); setLogHouse(null) }}
          initial={logFrom ? { description: logFrom.note, room: logFrom.room, photoIds: logFrom.mediaId ? [logFrom.mediaId] : [] } : logHouse ? { property: logHouse } : undefined}
          onSave={async data => {
            const id = uid()
            // The VO keeps its OWN copy of the diary photo — deleting one must never delete the other's evidence
            if (logFrom?.mediaId && data.photoIds.includes(logFrom.mediaId)) {
              const blob = await db.photo(logFrom.mediaId)
              if (blob) { const copy = await saveImageBlob(blob); data = { ...data, photoIds: data.photoIds.map(p => (p === logFrom.mediaId ? copy : p)) } }
            }
            await db.putVariation({ ...data, id, jobId: job.id, number: await nextVoNumber(job.id), valuationId: null })
            if (logFrom) await db.putDiary({ ...logFrom, voId: id })   // the photo now shows it's evidence for this VO
            await refresh(job.id, ['vos', 'diary']); setLogging(false); setLogFrom(null); setLogHouse(null)   // close once the new VO is on screen
          }} />
      )}
      {editing && (
        <EditVariation vo={editing} books={books} houses={houses} locked={!!lockedIn(editing, jobVals)} onClose={() => setEditing(null)}
          onSave={async v => {
            // A VO that loses its price can't stay in a valuation
            const stillPriced = v.qty != null && v.rate != null && v.status !== 'Rejected'
            await db.putVariation(stillPriced ? v : { ...v, valuationId: null }); setEditing(null); await reload()
          }}
          onDelete={() => { removeVo(editing); setEditing(null) }} />
      )}
      {importing && job && access.money && (
        <BoqImport job={job} existing={jobScope.length} books={books} onClose={() => setImporting(false)}
          onImport={async (lines, pack) => { await savePack(job, jobScope, lines, pack); setImporting(false); await reload()
          }} />
      )}
      {scopeForm && job && access.money && (
        <ScopeForm item={scopeForm === 'new' ? undefined : scopeForm} jobId={job.id} books={books}
          nextOrder={jobScope.reduce((m, s) => Math.max(m, s.order), 0) + 1}
          rooms={[...new Set(jobScope.map(s => s.room))]}
          props={[...new Set(jobScope.map(s => s.property).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))}
          streams={[...new Set(jobScope.map(s => s.workstream).filter((x): x is string => !!x))]}
          locked={scopeForm !== 'new' && !!lockedIn(scopeForm, jobVals)}
          onClose={() => setScopeForm(null)}
          onSave={async i => {
            const stillPriced = i.qty != null && i.rate != null
            await db.putScope(stillPriced ? i : { ...i, valuationId: null }); setScopeForm(null); await reload()
          }}
          onDelete={scopeForm !== 'new' ? () => { removeLines(job.id, [scopeForm as ScopeItem], 'Line deleted'); setScopeForm(null) } : undefined} />
      )}
      </Suspense>
      <UndoBar />
    </AccessContext.Provider>
  )
}
