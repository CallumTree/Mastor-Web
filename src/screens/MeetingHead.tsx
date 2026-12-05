/** The job at a glance, for showing a client across a table: the ring, three figures, then what needs you (each with its (i)). */
import { AlertList, type AlertItem } from '../components/AlertRow'
import { FigureTile, GlowLayer, ProgressRing } from '../components/Kit'
import { money as gbp } from '../lib/format'
import type { JobAlert } from '../lib/alerts'
import { linesDone } from '../lib/siteDone'
import { portfolio } from '../lib/portfolio'
import type { DiaryEntry, Job, ScopeItem, Valuation, Variation } from '../lib/types'

const alertId = (a: JobAlert, i: number) => `${a.place}-${i}`

/**
 * Compact so the first alert sits above the dock on a 390 × 844 phone: the ring (its figure in the middle), Job value
 * on one line, Agreed and Still to claim two-up, all to the penny. The beam is a short band above the ring, clipped
 * there, so no light sits behind any text.
 */
export function MeetingHead({ job, scope, vos, vals, money, alerts, onOpenAlert, diary = [] }: {
  job: Job; scope: ScopeItem[]; vos: Variation[]; vals: Valuation[]; money: boolean
  alerts: JobAlert[]; onOpenAlert: (a: JobAlert) => void; diary?: DiaryEntry[]
}) {
  // the same figures as the Dashboard (portfolio), so the two screens always agree
  const f = portfolio([job], scope, vos, vals).jobs[0]
  const worth = f.revised, agreed = f.certified, withClient = f.withClient, toClaim = f.remaining
  const doneLines = linesDone(scope, diary)   // the same count as the office overview
  const pct = money ? (worth > 0 ? (agreed / worth) * 100 : 0) : (scope.length ? (doneLines / scope.length) * 100 : 0)
  const fig = (n: number) => (worth > 0 ? gbp(n) : '—')
  const items: AlertItem[] = alerts.map((a, i) => ({ id: alertId(a, i), text: a.text, info: a.info, hint: a.hint, tone: a.kind }))
  const centre = money ? { big: `${Math.round(Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0)}%`, small: 'agreed' } : { big: `${doneLines} of ${scope.length}`, small: 'lines done' }
  return (
    <div data-testid="meeting-head" className="meeting-head">
      <div className="meeting-ring">
        <div className="kit-glow-host kit-ring-band"><GlowLayer beam /></div>
        <ProgressRing pct={pct} caption={money ? 'agreed' : 'done'} centre={centre} />
      </div>
      {money && <div className="meeting-figs">
        <FigureTile compact row label="Job value" value={fig(worth)} />
        <div className="meeting-two">
          <FigureTile compact label="Agreed" value={fig(agreed)} lit="cyan" note={withClient > 0 ? `+ ${gbp(withClient)} with client` : undefined} />
          <FigureTile compact label="Still to claim" value={fig(toClaim)} />
        </div>
        <p className="meeting-cap">With variations and uplifts, excl. VAT.</p>
      </div>}
      <h2 className="sec-h">{items.length ? `Needs you · ${items.length}` : 'All clear'}</h2>
      {items.length > 0 && <AlertList alerts={items} onOpen={id => { const i = items.findIndex(x => x.id === id); if (i >= 0) onOpenAlert(alerts[i]) }} />}
    </div>
  )
}
