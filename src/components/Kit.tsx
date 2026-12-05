/** The kit: panels, figure tiles, the progress bar and ring, and the glow layer. Office and meeting screens only; site screens stay flat. */
import { useId, type CSSProperties, type ReactNode } from 'react'

export type Lit = 'cyan' | 'violet' | 'teal' | 'copper' | 'gold'

const clampPct = (pct: number) => (Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0)

export function Panel({ lit, children, className }: { lit?: Lit; children: ReactNode; className?: string }) {
  return <section className={['kit-panel', lit && `kit-lit-${lit}`, className].filter(Boolean).join(' ')}>{children}</section>
}

/** `compact`: 14px padding and a ~22px value that shrinks to fit its cell (full pence, never cut); `row`: label and value on one line. */
export function FigureTile({ label, value, note, lit, compact, row }: { label: string; value: string; note?: string; lit?: Lit; compact?: boolean; row?: boolean }) {
  return (
    <Panel lit={lit} className={['kit-tile', compact && 'kit-tile-compact', row && 'kit-tile-row'].filter(Boolean).join(' ')}>
      <div className="kit-tile-label">{label}</div>
      <div className="kit-tile-value mono" style={compact ? { '--len': value.length } as CSSProperties : undefined}>{value}</div>
      {note && <div className="kit-tile-note">{note}</div>}
    </Panel>
  )
}

export function ProgressBar({ pct, glow, label }: { pct: number; glow?: boolean; label: string }) {
  const p = clampPct(pct)
  return (
    <div className="kit-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p)}>
      <span className={glow ? 'kit-bar-fill kit-glow-on' : 'kit-bar-fill'} style={{ width: `${p}%` }} />
    </div>
  )
}

const R = 88
const C = 2 * Math.PI * R

/** `centre`: the figure in the middle of the ring ("35%" over "agreed", or "3 of 7" over "lines done"). Flat text: no shadow, no glow behind it. */
export function ProgressRing({ pct, caption, glow = true, centre }: { pct: number; caption: string; glow?: boolean; centre?: { big: string; small: string } }) {
  const p = clampPct(pct)
  const id = useId()
  const ring = (
    <svg className="kit-ring" width="220" height="220" viewBox="0 0 220 220" role="img" aria-label={`${Math.round(p)}% ${caption}`}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" className="kit-ring-stop-a" /><stop offset="1" className="kit-ring-stop-b" /></linearGradient>
      </defs>
      <circle className="kit-ring-track" cx="110" cy="110" r={R} fill="none" strokeWidth="14" />
      <circle className={glow ? 'kit-ring-arc kit-glow-on' : 'kit-ring-arc'} cx="110" cy="110" r={R} fill="none" stroke={`url(#${id})`} strokeWidth="14"
        strokeLinecap="round" strokeDasharray={`${(C * p) / 100} ${C}`} transform="rotate(-90 110 110)" />
    </svg>
  )
  if (!centre) return ring
  return (
    <div className="kit-ring-box">
      {ring}
      <div className="kit-ring-centre"><span className="kit-ring-big mono" style={{ '--len': centre.big.length } as CSSProperties}>{centre.big}</span><span className="kit-ring-small">{centre.small}</span></div>
    </div>
  )
}

/** The beam and the horizon glow. Its parent must carry the `kit-glow-host` class (relative + isolated), which keeps the glow beneath all content, positioned or not. Panels are opaque, so no text sits on the glow. */
/** `beam`: the beam alone, centred and short, for a band above a ring (the meeting view): no wash, haze or horizon, so nothing lights text. */
export function GlowLayer({ beam }: { beam?: boolean } = {}) {
  return (
    <div className={beam ? 'kit-glow kit-glow-beamonly' : 'kit-glow'} aria-hidden="true">
      {!beam && <div className="kit-glow-wash" />}
      <div className="kit-glow-beam" />
      {!beam && <div className="kit-glow-haze" />}
      {!beam && <div className="kit-glow-horizon" />}
    </div>
  )
}
