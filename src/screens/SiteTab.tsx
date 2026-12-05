/**
 * The site screen: capture first. One thumb, in the rain: the job you're on, Tap to talk (tap again to stop), Photo and Dayworks, then the
 * one thing site needs to know, then More for the rest. No money, no charts; flat and high-contrast for sunlight. The
 * talk button's aura is the only light on it (kit classes; no glow layer, no lit panels, no motion).
 */
import { useState } from 'react'
import { AlertList, type AlertItem } from '../components/AlertRow'
import { IconCamera, IconClock, IconMic } from '../components/Icons'
import type { JobAlert } from '../lib/alerts'
import type { Job } from '../lib/types'

/** A More option: a button, or (Video) a file picker. */
export interface MoreItem { label: string; onClick?: () => void; file?: { accept: string; onFile: (f: File) => void } }

export function SiteTab({ job, alerts, onVoice, onPhoto, onDayworks, onJobs, onOpenJob, onOpenAlert, more, error }: {
  job: Job; alerts: JobAlert[]
  onVoice: () => void; onPhoto: (f: File) => void; onDayworks: () => void
  /** "Change": back to the jobs list */
  onJobs: () => void
  /** the job's name: the job itself, on its meeting view */
  onOpenJob: () => void
  onOpenAlert?: (a: JobAlert) => void
  more: MoreItem[]
  /** a capture that didn't save, and why */
  error?: string | null
}) {
  const [moreOpen, setMoreOpen] = useState(false)
  // site sees only the site alerts, and only one of them: the first that stops work, else the first. One line, not a list to read
  const forSite = alerts.filter(a => a.site)
  const first = forSite.find(a => a.kind === 'stop') ?? forSite[0]
  const items: AlertItem[] = first ? [{ id: `${first.place}-${alerts.indexOf(first)}`, text: first.text, info: first.info, hint: first.hint, tone: first.kind }] : []
  return (
    <div className="site">
      {/* the job's name opens the job (its meeting view, one tap); Change goes back to the list for another job */}
      <div className="site-job kit-ctl">
        <button type="button" className="site-job-open" onClick={onOpenJob}>
          <span className="site-job-name">{job.name}</span>
          {(job.address || job.client) && <span className="site-job-sub">{job.address || job.client}</span>}
        </button>
        <button type="button" className="site-job-change" onClick={onJobs}>Change</button>
      </div>

      <div className="site-talk">
        <div className="site-talk-core">
          <div className="kit-talk-aura" aria-hidden="true" />
          <button type="button" className="kit-talk" aria-label="Tap to talk" onClick={onVoice}>
            <IconMic size={44} />
            <span>Tap to talk</span>
          </button>
        </div>
        <p className="site-talk-say">Say what’s done, what’s extra and what you need. Mastor sorts the rest.</p>
      </div>

      <div className="site-pair">
        <label className="site-btn kit-ctl"><IconCamera size={22} /> Photo
          <input type="file" className="sr-only" accept="image/*" capture="environment" aria-label="Photo"
            onChange={e => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = '' }} /></label>
        <button type="button" className="site-btn kit-ctl" onClick={onDayworks}><IconClock size={22} /> Dayworks</button>
      </div>
      {error && <div className="flag" style={{ marginTop: 12 }}>{error}</div>}

      {items.length > 0 && <div className="site-alert kit-ctl"><AlertList hintLine alerts={items} onOpen={onOpenAlert && (() => onOpenAlert(first!))} /></div>}

      <button type="button" className="site-more kit-ctl" aria-expanded={moreOpen} onClick={() => setMoreOpen(o => !o)}>More</button>
      {moreOpen && (
        <div className="site-more-grid">
          {more.map(m => m.file
            ? <label key={m.label} className="site-btn kit-ctl">{m.label}
                <input type="file" className="sr-only" accept={m.file.accept} capture="environment" aria-label={m.label}
                  onChange={e => { const f = e.target.files?.[0]; if (f) m.file!.onFile(f); e.target.value = '' }} /></label>
            : <button key={m.label} type="button" className="site-btn kit-ctl" onClick={() => { setMoreOpen(false); m.onClick?.() }}>{m.label}</button>)}
        </div>
      )}
    </div>
  )
}
