import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Plate } from './Sign'
import { Sheet, Field } from './Ui'

/** Sent once a code is accepted and its confirmation has been seen, so a stopped site reader starts again at once (App.tsx). */
export const FOUNDER_EVENT = 'mastor-founder'
const announce = () => window.dispatchEvent(new Event(FOUNDER_EVENT))

/** The line the server gives when the firm is on plan `none` (api/_guard.js). */
export const isNoPlan = (m?: string | null) => !!m && /switches on when you join as a founder/.test(m)

const WORDS: Record<string, string> = {
  code_invalid: 'That code isn’t valid',
  code_used: 'That code has already been used',
  already_on_plan: 'Your company already has AI on.',
}

/** Enter a founder code. One field, one button; on success it says so and nothing else. */
export function FounderCodeForm({ onDone }: { onDone?: () => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  if (done) return <div role="status"><Plate kind="ok">Founder AI is on</Plate></div>
  const go = async () => {
    setBusy(true); setMsg(null)
    try {
      const { error } = await supabase.rpc('redeem_founder_code', { p_code: code.trim().toUpperCase() })
      if (error) { setMsg(WORDS[Object.keys(WORDS).find(k => (error.message ?? '').includes(k)) ?? ''] ?? 'Couldn’t check that code. Check signal and try again.'); return }
      setDone(true); onDone?.()
    } catch { setMsg('Couldn’t check that code. Check signal and try again.') } finally { setBusy(false) }
  }
  return (
    <div className="stack">
      <Field label="Your code"><input value={code} onChange={e => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} className="mono" /></Field>
      <button className="btn btn-primary" disabled={busy || !code.trim()} onClick={() => { void go() }}>{busy ? 'Checking…' : 'Use code'}</button>
      {msg && <div className="flag" role="status">{msg}</div>}
    </div>
  )
}

/** Next to an AI-refused message: if it's the "no plan yet" line, offers to enter a founder code. Shows nothing for any other message. */
export function FounderCodeLink({ message }: { message?: string | null }) {
  const [open, setOpen] = useState(false)
  const redeemed = useRef(false)
  // reading restarts once the confirmation has been seen (closing the sheet) — not before, or this link would vanish under it
  const finish = () => { if (redeemed.current) { redeemed.current = false; announce() } }
  useEffect(() => finish, [])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!isNoPlan(message)) return null
  return (
    <>
      <button className="btn btn-secondary" onClick={() => setOpen(true)}>Enter founder code</button>
      {open && <Sheet onClose={() => { setOpen(false); finish() }} label="Founder code" keepsWork>
        <div className="stack">
          <h2 className="label bracket">Founder code</h2>
          <div className="hint">Enter the code you were given. It switches AI reading on for your whole company.</div>
          <FounderCodeForm onDone={() => { redeemed.current = true }} />
        </div>
      </Sheet>}
    </>
  )
}

/** Settings → Founder code. Only while the company is on plan `none`; gone once a code is accepted. */
export function FounderCodeRow({ onDone }: { onDone?: () => void }) {
  const [plan, setPlan] = useState<string | null>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    let live = true
    supabase.rpc('ai_month').then(({ data, error }) => { if (live && !error && data) setPlan((data as { plan?: string }).plan ?? null) }, () => {})
    return () => { live = false }
  }, [])
  if (plan !== 'none') return null
  return (
    <>
      {!on && <>
        <h3 className="label bracket sec">Founder code</h3>
        <div className="hint">AI reading switches on when you join as a founder or choose a plan. Everything else works as normal.</div>
      </>}
      <FounderCodeForm onDone={() => { setOn(true); onDone?.(); announce() }} />
    </>
  )
}
