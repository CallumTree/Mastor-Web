import { Sheet } from '../components/Ui'
import { RELEASE, recentErrors, syncSummary, wellFormed } from '../lib/report'

/** Mastor's own support inbox, set at build time (VITE_SUPPORT_EMAIL) once the mailbox exists. Empty: the support line isn't shown. */
export const SUPPORT_EMAIL: string = String(import.meta.env?.VITE_SUPPORT_EMAIL ?? '').trim()

/** A ready-to-send email: what Mastor version, how sync stands, and the latest errors, so there's something to go on.
 *  Newest errors first; the oldest are dropped until the whole link fits what phones' mail apps accept. */
export function reportLink(): string {
  const { pending, lastSync } = syncSummary()
  const errs = recentErrors().slice().reverse()
  const build = (n: number) => {
    const body = wellFormed([
      'What happened (a line or two):', '', '',
      '---- details, please leave in ----',
      `Mastor version: ${RELEASE}`,
      `Changes waiting to sync: ${pending}`,
      `Last sync: ${lastSync}`,
      n ? 'Latest errors (newest first):' : 'No errors seen this session.',
      ...errs.slice(0, n).map(e => wellFormed(`- ${new Date(e.at).toISOString()} ${e.message.slice(0, 200)}`)),
    ].join('\n'))
    return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Mastor: a problem')}&body=${encodeURIComponent(body)}`
  }
  let n = errs.length, url = build(n)
  while (n > 0 && url.length > 1800) url = build(--n)
  return url
}

const MONTH: [string, string, string][] = [
  ['I', 'Start the job from the client’s pack', 'New job, then choose the files they sent: the schedule, works orders, PCI or surveys. Every line is read for you to check before anything is saved. No pack? Set it up by hand.'],
  ['II', 'Scope is the list of work, house by house', 'Each house shows its lines and its variations together. Spot extra work? Add VO at the top of Scope. The client sent a VO ticket or schedule? Import, then VOs.'],
  ['III', 'On site, use the + key', 'A photo, video, voice note, note or dayworks sheet goes into today’s diary. Mastor reads it against the job’s scope and lines up what’s done and what’s extra for you to approve in Vals, under From site.'],
  ['IV', 'Tick work into the open valuation', 'In Scope, tick a line or a priced VO when it’s done. Untick it to send it back. Nothing is claimed until you tick it or approve it.'],
  ['V', 'Valuation week: the first week of the month', 'In Vals, send the open valuation for the client’s review; the certificate PDF is ready to send. When they agree, create the invoice. Mark it paid when the money lands.'],
  ['VI', 'Ask Clerk', 'Clerk, in each job’s header, answers questions about the job with its own figures, and proposes changes as a card you approve with Do it.'],
]

/** A month in Mastor, in six plain steps, and where to get help. */
export function HelpSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet onClose={onClose} label="How Mastor works">
      <div className="stack">
        <h2 className="label bracket">How Mastor works</h2>
        <p className="muted t-note">A month on a job, start to paid.</p>
        <ol className="help-steps">
          {MONTH.map(([n, t, d]) => (
            <li key={n}><span className="ref-roman help-n" aria-hidden="true">{n}</span><div><b>{t}</b><p>{d}</p></div></li>
          ))}
        </ol>
        <div className="hint">Your data is yours: Settings → Backup saves everything to one file at any time. Take one each week and keep it somewhere safe.</div>
        {SUPPORT_EMAIL && (
          <div className="t-note">
            Stuck? Email <b className="mono">{SUPPORT_EMAIL}</b> and we’ll reply by the next working day.{' '}
            <a className="linkish" href={reportLink()}>Report a problem</a>
          </div>
        )}
      </div>
    </Sheet>
  )
}
