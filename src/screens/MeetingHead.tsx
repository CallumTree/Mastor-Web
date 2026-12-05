/** The job at a glance, for showing a client across a table: the ring, three figures, then what needs you (each with its (i)). */
import { AlertList, type AlertItem } from '../components/AlertRow'
import { FigureTile, GlowLayer, ProgressRing } from '../components/Kit'
import { money as gbp } from '../lib/format'
import type { JobAlert } from '../lib/alerts'
import { doneMarks } from '../lib/siteDone'
import { portfolio } from '../lib/portfolio'
import type { DiaryEntry, Job, ScopeItem, Valuation, Variation } from '../lib/types'

const alertId = (a: JobAlert, i: number) => `${a.place}-${i}`

export function MeetingHead({ job, scope, vos, vals, money, alerts, onOpenAlert, diary = [] }: {
  job: Job; scope: ScopeItem[]; vos: Variation[]; vals: Valuation[]; money: boolean
  alerts: JobAlert[]; onOpenAlert: (a: JobAlert) => void; diary?: DiaryEntry[]
}) {
  // the same figures as the Dashboard (portfolio), so the two screens always agree
  const f = portfolio([job], scope, vos, vals).jobs[0]
  const worth = f.revised, agreed = f.certified, withClient = f.withClient, toClaim = f.remaining
  const marks = doneMarks(diary)
  const doneLines = scope.filter(i => i.valuationId || marks.has(i.id)).length
  const pct = money ? (worth > 0 ? (agreed / worth) * 100 : 0) : (scope.length ? (doneLines / scope.length) * 100 : 0)
  const fig = (n: number) => (worth > 0 ? gbp(n) : '—')
  const items: AlertItem[] = alerts.map((a, i) => ({ id: alertId(a, i), text: a.text, info: a.info, hint: a.hint, tone: a.kind }))
  return (
    <div data-testid="meeting-head" className="kit-glow-host meeting-head">
      <GlowLayer />
      <div className="meeting-ring"><ProgressRing pct={pct} caption={money ? 'agreed' : 'done'} /></div>
      {money
        ? <div className="meeting-tiles">
            <FigureTile label="Job value" value={fig(worth)} note="with variations, excl. VAT" />
            <FigureTile label="Agreed" value={fig(agreed)} lit="cyan" note={withClient > 0 ? `+ ${gbp(withClient)} with client` : undefined} />
            <FigureTile label="Still to claim" value={fig(toClaim)} />
          </div>
        : <p className="meeting-lines">{doneLines} of {scope.length} lines done</p>}
      <h2 className="sec-h">{items.length ? `Needs you · ${items.length}` : 'All clear'}</h2>
      {items.length > 0 && <AlertList alerts={items} onOpen={id => { const i = items.findIndex(x => x.id === id); if (i >= 0) onOpenAlert(alerts[i]) }} />}
    </div>
  )
}
