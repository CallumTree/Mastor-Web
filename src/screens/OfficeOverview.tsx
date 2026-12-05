import { useMemo } from 'react'
import { Wordmark } from '../components/Wordmark'
import { WORK_LABEL, type DiaryEntry, type Job, type ScopeItem, type Valuation, type Variation, type WorkOrder } from '../lib/types'
import { money } from '../lib/format'
import { IconChart, IconCog, IconPlus } from '../components/Icons'
import { SyncBadge } from '../components/SyncBadge'
import { SetupList, type SetupStep } from '../components/Setup'
import { AlertList, type AlertItem } from '../components/AlertRow'
import { FigureTile, GlowLayer, Panel, ProgressBar, type Lit } from '../components/Kit'
import { WeekLine, type WeekAlert } from './Plan'
import { portfolio } from '../lib/portfolio'
import { agreedByMonth } from '../lib/agreedByMonth'
import { linesDone } from '../lib/siteDone'
import { ALERT_TAB, jobAlerts } from '../lib/alerts'

const monthName = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5)) - 1, 1).toLocaleDateString('en-GB', { month: 'short' })
const monthLong = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5)) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

/** Money agreed per month, as bars. The picture is one labelled image; the same figures sit beside it as a table for screen readers. */
function AgreedChart({ data }: { data: { month: string; agreed: number }[] }) {
  const max = Math.max(...data.map(d => d.agreed), 1)
  const W = 720, H = 236, top = 40, base = H - 28, slot = W / data.length, bw = Math.min(34, slot - 12)
  // full pence on every label; where two months side by side both have a bar, every other label sits a line higher so they never overlap
  const lift = (i: number) => i % 2 === 1 && ((data[i - 1]?.agreed ?? 0) > 0 || (data[i + 1]?.agreed ?? 0) > 0)
  return (
    <figure className="kit-off-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Money agreed per month" preserveAspectRatio="xMidYMid meet">
        <line className="kit-chart-base" x1="0" x2={W} y1={base} y2={base} />
        {data.map((d, i) => {
          const h = d.agreed > 0 ? Math.max(3, ((base - top) * d.agreed) / max) : 0
          const x = i * slot + (slot - bw) / 2
          return (
            <g key={d.month}>
              {h > 0 && <rect className="kit-chart-bar" x={x} y={base - h} width={bw} height={h} rx="3" />}
              {h > 0 && <text className="kit-chart-val mono" x={x + bw / 2} y={base - h - 10 - (lift(i) ? 16 : 0)} textAnchor="middle">{money(d.agreed)}</text>}
              <text className="kit-chart-mon" x={x + bw / 2} y={H - 8} textAnchor="middle">{monthName(d.month)}</text>
            </g>
          )
        })}
      </svg>
      <table className="sr-only">
        <caption>Money agreed per month</caption>
        <thead><tr><th>Month</th><th>Agreed</th></tr></thead>
        <tbody>{data.map(d => <tr key={d.month}><th>{monthLong(d.month)}</th><td className="mono">{money(d.agreed)}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}

/**
 * The office overview (laptop, ≥ 1024 px): figure tiles, every job with its progress, what needs you, and one chart
 * (money agreed per month across jobs). Replaces the jobs list on a wide screen. Figures come from portfolio(), the
 * same as the Dashboard and the meeting view, so they always agree. Without money (operatives) no £ and no chart:
 * jobs show how many lines are done instead.
 */
export function OfficeOverview({ jobs, scope, vos, vals, orders = [], diary = [], alerts, setup, money: m, onOpenJob, onNew, onByHand, onDashboard, onSettings, onToggle }: {
  jobs: Job[]; scope: ScopeItem[]; vos: Variation[]; vals: Valuation[]; orders?: WorkOrder[]; diary?: DiaryEntry[]
  /** Mastor's own week/deadline items (office only) */
  alerts: WeekAlert[]
  /** a new firm's first steps, until they're done (office only) */
  setup?: SetupStep[]
  /** may this person see money? */
  money: boolean
  /** open a job (on a tab, from a "Needs you" row) */
  onOpenJob: (j: Job, tab?: string) => void
  onNew: (files: File[]) => void; onByHand: () => void; onDashboard: () => void; onSettings: () => void
  /** tick a to-do off from the week */
  onToggle?: (e: DiaryEntry) => void
}) {
  const now = useMemo(() => new Date(), [])
  const p = useMemo(() => portfolio(jobs, scope, vos, vals, now), [jobs, scope, vos, vals, now])
  const chart = useMemo(() => agreedByMonth(jobs, scope, vos, vals, 12, now), [jobs, scope, vos, vals, now])
  const sorted = [...jobs].sort((a, b) => (a.status === b.status ? b.createdAt - a.createdAt : a.status === 'Active' ? -1 : 1))
  const name = (id: string) => jobs.find(j => j.id === id)?.name ?? ''
  // Needs you: every live job's own alerts (as on its meeting view: No PO, BoQ over PO, VOs unpriced, agreed — invoice it…),
  // then the week's items those don't already say (the valuation week coming). Without money: the site's alerts only.
  const order = { stop: 0, warn: 1, do: 2 } as const
  const own: WeekAlert[] = jobs.filter(j => j.status !== 'Complete').flatMap(j => {
    const of = <T extends { jobId: string }>(xs: T[]) => xs.filter(x => x.jobId === j.id)
    return jobAlerts(j, of(scope), of(vos), of(vals), of(orders), now.getTime(), of(diary)).alerts.filter(a => m || a.site)
      .map(a => ({ jobId: j.id, text: a.text, info: a.info, hint: a.hint, kind: a.kind, tab: ALERT_TAB[a.place], site: a.site }))
  })
  const merged = [...own, ...alerts.filter(a => (m || a.site) && !own.some(o => o.jobId === a.jobId && o.text === a.text))]
    .map((a, i) => ({ a, i })).sort((x, y) => order[x.a.kind ?? 'do'] - order[y.a.kind ?? 'do'] || x.i - y.i).map(x => x.a)
  const needs: AlertItem[] = merged.map((a, i) => ({ id: `w${i}`, job: name(a.jobId), text: a.text.replace(/ — /g, ' · '), info: a.info, hint: a.hint, tone: a.kind ?? 'do' }))
  const open = (id: string) => { const a = merged[Number(id.slice(1))]; const j = a && jobs.find(x => x.id === a.jobId); if (j) onOpenJob(j, a.tab) }
  const needN = (id: string) => merged.filter(a => a.jobId === id).length
  const activeN = p.active
  // one job set for both halves of the share (live jobs), so it can never pass 100%
  const live = p.jobs.filter(x => x.job.status === 'Active')
  const liveAgreed = live.reduce((t, x) => t + x.certified + x.withClient, 0)
  const tiles: { label: string; value: string; note?: string; lit: Lit }[] = [
    { lit: 'cyan', label: 'Total job value', value: money(p.revised), note: p.revised > 0 ? `${Math.round((liveAgreed / p.revised) * 100)}% agreed or with the client` : undefined },   // portfolio().revised
    { lit: 'violet', label: 'Agreed this year', value: money(p.certifiedThisYear), note: 'agreed by clients' },   // portfolio().certifiedThisYear
    { lit: 'teal', label: 'Paid this year', value: money(p.paidThisYear), note: 'as received' },   // portfolio().paidThisYear
    { lit: 'copper', label: 'Owed to you', value: money(p.owed), note: p.overdueCount ? `${p.overdueCount} overdue · chase on the dashboard` : 'nothing overdue' },   // portfolio().owed
  ]
  const week = <WeekLine jobs={jobs} entries={diary} onToggle={onToggle} onOpen={(id, tab) => { const j = jobs.find(x => x.id === id); if (j) onOpenJob(j, tab) }} />

  return (
    <main className="cover kit-glow-host kit-office">
      <GlowLayer />
      <header className="kit-off-head">
        <h1 className="sr-only">Mastor · your jobs</h1>
        <Wordmark />
        <div className="kit-off-sync"><SyncBadge /></div>
        <div className="kit-off-actions">
          {m && <>
            {/* New job is the file picker: what the client sent is how a job starts. No pack yet: by hand, beside it */}
            <label className="btn btn-primary"><IconPlus /> New job
              <input type="file" className="sr-only" multiple aria-label="New job: choose the client’s files" accept=".pdf,.xlsx,.xlsm,.xls,.docx,.doc,.csv,.txt,application/pdf"
                onChange={e => { const f = [...(e.target.files ?? [])]; if (f.length) onNew(f); e.target.value = '' }} />
            </label>
            <button className="linkish tap new-hand" onClick={onByHand}>Set it up by hand</button>
            {sorted.length > 0 && <button onClick={onDashboard} aria-label="Money across all jobs" className="icon-btn on-dark"><IconChart size={22} /></button>}
          </>}
          <button onClick={onSettings} aria-label="Settings" className="icon-btn on-dark"><IconCog size={22} /></button>
        </div>
      </header>

      <div className="kit-off-body">
        {m && sorted.length > 0 && <>
          <p className="kit-off-hero"><span className="mono">{money(p.pipeline)}</span> still to claim</p>
          <p className="kit-off-sub">Across {activeN} live job{activeN === 1 ? '' : 's'}.{p.unpricedVos > 0 && ` ${p.unpricedVos} unpriced VO${p.unpricedVos === 1 ? '' : 's'} not counted until priced.`}</p>
          <div className="kit-off-tiles">{tiles.map(t => <FigureTile key={t.label} {...t} />)}</div>
        </>}

        <div className="kit-off-cols">
          <Panel className="kit-off-jobs">
            <h2 className="kit-off-h">Jobs</h2>
            {sorted.length === 0 && <p className="kit-off-empty">{m ? 'No jobs yet. Add your first job to get started.' : 'No jobs yet. The office adds them; they’ll be here when they do.'}</p>}
            <section aria-label="Jobs">
              {sorted.map(j => {
                const f = p.jobs.find(x => x.job.id === j.id)
                if (!f) return null
                const lines = scope.filter(s => s.jobId === j.id)
                const done = linesDone(lines, diary.filter(e => e.jobId === j.id))   // the same count as the meeting view
                const claimed = f.certified + f.withClient + f.inValuation
                const pct = m ? (f.revised > 0 ? (claimed / f.revised) * 100 : 0) : (lines.length ? (done / lines.length) * 100 : 0)
                return (
                  <button key={j.id} className="kit-off-job" onClick={() => onOpenJob(j)}>
                    <span className="kit-off-jname"><b>{j.name}</b><small>{[j.client, j.contractRef || WORK_LABEL[j.workType] || j.workType].filter(Boolean).join(' · ')}</small></span>
                    <span className="kit-off-jbar">
                      <ProgressBar pct={pct} glow={pct > 0} label={`${j.name}: ${m ? 'claimed' : 'lines done'}`} />
                      <small className="mono">{m
                        ? (claimed > 0 ? `${money(claimed)} of ${money(f.revised)} · ${Math.round(pct)}%` : `${money(0)} of ${money(f.revised)} · not started`)
                        : (lines.length ? `${done} of ${lines.length} lines done · ${Math.round(pct)}%` : 'no lines yet')}</small>
                    </span>
                    <span className="kit-off-jneeds">
                      {/* what's wrong is in Needs you, each with its (i): the row only says how many */}
                      {needN(j.id) > 0 && <span className="kit-off-jcount">{needN(j.id)} need{needN(j.id) === 1 ? 's' : ''} you</span>}
                      {j.kind === 'orders' && <span className="kit-off-jorders">{orders.filter(o => o.jobId === j.id && o.status === 'open').length} open orders</span>}
                      {j.status !== 'Active' && <span className="badge b-quiet">{j.status}</span>}
                    </span>
                  </button>
                )
              })}
            </section>
          </Panel>

          <Panel lit="gold" className="kit-off-needs">
            <h2 className="kit-off-h">Needs you{needs.length > 0 && <span className="kit-off-count mono">{needs.length}</span>}</h2>
            {needs.length > 0 && <AlertList alerts={needs} onOpen={open} />}
            {week}
            {needs.length === 0 && !diary.some(e => e.type === 'todo' || e.type === 'event') && <p className="kit-off-empty">Nothing needs you right now.</p>}
          </Panel>
        </div>

        {/* a new firm's first steps: under the jobs and Needs you, so neither is pushed below the fold */}
        {m && setup && <SetupList steps={setup} />}

        {m && sorted.length > 0 && (
          <Panel className="kit-off-chartp">
            <h2 className="kit-off-h">Money agreed per month</h2>
            <AgreedChart data={chart} />
          </Panel>
        )}
      </div>
    </main>
  )
}
