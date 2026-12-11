import { useEffect, useState } from 'react'
import { authHeader } from '../lib/supabase'
import { Sheet, Field } from '../components/Ui'
import { Panel } from '../components/Kit'
import { ukDate } from '../lib/format'

interface Company { id: string; name: string; plan: string; created_at: string; members: number; ai_uses: number }

const PLANS = ['none', 'pilot', 'mercury', 'minerva']
const label = (p: string) => (p === 'none' ? 'No plan' : p[0].toUpperCase() + p.slice(1))

const post = async (body: Record<string, unknown>) => {
  const r = await fetch('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json', ...(await authHeader()) }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  return { ok: r.ok, d }
}

/**
 * Mastor's admin page, at /app?admin=1: every company with its plan, and founder codes. It shows only if the
 * server says this person is the admin (api/admin.js); for anyone else, or offline, it renders nothing at all.
 */
export function Admin({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<Company[] | null>(null)
  const [note, setNote] = useState<{ text: string; undo?: () => void } | null>(null)
  const [firm, setFirm] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    post({ action: 'companies' }).then(({ ok, d }) => { if (live && ok && Array.isArray(d)) setRows(d) }, () => {})
    return () => { live = false }
  }, [])
  if (!rows) return null

  const setPlan = async (c: Company, plan: string, from = c.plan) => {
    setRows(l => l && l.map(x => (x.id === c.id ? { ...x, plan } : x)))
    const back = () => setRows(l => l && l.map(x => (x.id === c.id ? { ...x, plan: from } : x)))
    let res: Awaited<ReturnType<typeof post>>
    try { res = await post({ action: 'set_plan', company: c.id, plan }) } catch { back(); setNote({ text: 'Couldn’t reach the server — nothing changed.' }); return }
    if (!res.ok) { back(); setNote({ text: res.d.error || 'Couldn’t change the plan. Try again.' }); return }
    setNote({ text: plan === 'none' ? `${c.name} is now off AI (no plan).` : `${c.name} is now on ${label(plan)}.`, undo: () => { void setPlan(c, from, plan) } })
  }
  const make = async () => {
    setBusy(true); setNote(null)
    try {
      const { ok, d } = await post({ action: 'make_code', firm: firm.trim() })
      if (ok && d.code) setCode(d.code); else setNote({ text: d.error || 'Couldn’t make a code. Try again.' })
    } catch { setNote({ text: 'Couldn’t reach the server. Try again.' }) } finally { setBusy(false) }
  }
  const copy = async () => { try { await navigator.clipboard.writeText(code!); setNote({ text: 'Copied.' }) } catch { setNote({ text: 'Couldn’t copy. Select the code instead.' }) } }

  return (
    <Sheet onClose={onClose} label="Admin" keepsWork className="admin">
      <div className="stack">
        <h2 className="label bracket">Admin</h2>
        <h3 className="label sec">Founder code</h3>
        <div className="hint">One code, one company. Give it to the firm; it moves them to the pilot.</div>
        <Field label="Firm name"><input value={firm} onChange={e => setFirm(e.target.value)} placeholder="Who it’s for" /></Field>
        <button className="btn btn-secondary" disabled={busy} onClick={() => { void make() }}>Make code</button>
        {code && <Panel className="pad"><div className="row"><b className="mono grow" style={{ letterSpacing: '0.12em', fontSize: 20 }}>{code}</b><button className="btn btn-secondary" onClick={() => { void copy() }}>Copy</button></div></Panel>}
        {note && <div className="flag" role="status">{note.text}{note.undo && <> <button className="btn btn-ghost" onClick={note.undo}>Undo</button></>}</div>}

        <h3 className="label sec">Companies · {rows.length}</h3>
        <div style={{ overflowX: 'auto' }}>
          <table className="mono" aria-label="Companies">
            <thead><tr><th>Name</th><th>Plan</th><th>Created</th><th>Members</th><th>AI uses this month</th></tr></thead>
            <tbody>
              {rows.map(c => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>
                    <select aria-label={`Plan for ${c.name}`} value={c.plan} onChange={e => { void setPlan(c, e.target.value) }}>
                      {(PLANS.includes(c.plan) ? PLANS : [...PLANS, c.plan]).map(p => <option key={p} value={p}>{label(p)}</option>)}
                    </select>
                  </td>
                  <td>{ukDate(Date.parse(c.created_at))}</td>
                  <td>{c.members}</td>
                  <td>{c.ai_uses}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Sheet>
  )
}
