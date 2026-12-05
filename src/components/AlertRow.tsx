/** "Needs you" rows: one line each, with an (i) that opens the plain-English why. One open at a time. */
import { useId, useState } from 'react'

export interface AlertItem { id: string; job?: string; text: string; info: string; hint?: string; tone: 'stop' | 'warn' | 'do' }

/** `hintLine`: the next step shows on the row itself, as a second line (the site tab's one alert: what's late, at a glance). */
export function AlertList({ alerts, onOpen, hintLine }: { alerts: AlertItem[]; onOpen?: (id: string) => void; hintLine?: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  const base = useId()
  return (
    <div className="kit-alerts">
      {alerts.map(a => {
        const isOpen = open === a.id
        const infoId = `${base}-${a.id}-info`
        const body = (
          <>
            {a.job && <span className="kit-alert-job">{a.job}</span>}
            <span className="kit-alert-text">{a.text}</span>
            {hintLine && a.hint && <span className="kit-alert-sub">{a.hint}</span>}
          </>
        )
        return (
          <div key={a.id} className={`kit-alert kit-alert-${a.tone}`}>
            <div className="kit-alert-line">
              {onOpen
                ? <button type="button" className="kit-alert-main" aria-label={a.job ? `${a.text}, ${a.job}` : undefined} onClick={() => onOpen(a.id)}>{body}</button>
                : <div className="kit-alert-main">{body}</div>}
              <button type="button" className="kit-alert-i" aria-label={`What “${a.text}” means`} aria-expanded={isOpen} aria-controls={infoId}
                onClick={() => setOpen(isOpen ? null : a.id)}>i</button>
            </div>
            {/* always in the page, so the (i)'s aria-controls points at it; its words only while open */}
            <p id={infoId} className="kit-alert-info" hidden={!isOpen}>{isOpen && <>{a.info}{a.hint && !hintLine && <span className="kit-alert-hint">Next: {a.hint}</span>}</>}</p>
          </div>
        )
      })}
    </div>
  )
}
