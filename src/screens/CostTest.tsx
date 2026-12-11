import { useState } from 'react'
import { authHeader } from '../lib/supabase'

type Kind = 'pack' | 'boq' | 'vo'
interface Doc { kind: Kind; name: string; base64: string }
interface Row { job: string; model: string; inTokens: number; outTokens: number; pence: number; score?: { falseCompletes: number; found: number; expected: number }; note?: string; error?: string }

const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5']
const KINDS: { kind: Kind; label: string }[] = [{ kind: 'pack', label: 'Client pack' }, { kind: 'boq', label: 'Full spec sheet' }, { kind: 'vo', label: 'VO ticket' }]

const toBase64 = (f: File) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1] ?? '')
  r.onerror = () => no(r.error)
  r.readAsDataURL(f)
})

/** Admin-only (Settings, with ?costtest=1 in the address): what each AI job costs on each model. PDFs stay in this page's memory. */
export function CostTest() {
  const [docs, setDocs] = useState<Doc[]>([])
  const [models, setModels] = useState<string[]>(MODELS)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const attach = async (kind: Kind, f: File | undefined) => {
    if (!f) return
    const base64 = await toBase64(f)
    setDocs(d => [...d.filter(x => x.kind !== kind), { kind, name: f.name, base64 }])
  }
  const run = async () => {
    setBusy(true); setRows(null); setMsg(null)
    try {
      const r = await fetch('/api/cost-test', { method: 'POST', headers: { 'content-type': 'application/json', ...(await authHeader()) }, body: JSON.stringify({ docs, models }) })
      const d = await r.json().catch(() => ({}))
      if (r.ok && Array.isArray(d.rows)) setRows(d.rows)
      else setMsg(r.status === 404 ? 'The cost test is switched off. Add COST_TEST=1 in Vercel and redeploy.' : r.status === 403 ? 'Only the admin can run this.' : d.error || `The server answered ${r.status}.`)
    } catch { setMsg('Couldn’t reach the server — check signal and try again.') } finally { setBusy(false) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(rows, null, 2)); setMsg('Copied.') } catch { setMsg('Couldn’t copy — select the table instead.') }
  }

  return (
    <>
      <h3 className="label bracket sec">AI cost test</h3>
      <div className="hint">Runs each AI job on each model and shows what it really cost. Attach the PDFs (kept in this page only, nothing is saved), keep them under 3MB in all.</div>
      <div className="stack">
        {KINDS.map(k => {
          const d = docs.find(x => x.kind === k.kind)
          return <label key={k.kind} className="hint" data-keep-clean>{k.label}: {d ? d.name : 'none'} <input type="file" accept="application/pdf" aria-label={k.label} onChange={e => attach(k.kind, e.target.files?.[0])} /></label>
        })}
        <div className="chips" role="group" aria-label="Models">
          {MODELS.map(m => <button key={m} className={'chip' + (models.includes(m) ? ' on' : '')} aria-pressed={models.includes(m)} onClick={() => setModels(l => l.includes(m) ? l.filter(x => x !== m) : [...l, m])}>{m.replace('claude-', '')}</button>)}
        </div>
        <button className="btn btn-secondary" disabled={busy || !models.length} onClick={run}>{busy ? 'Running… this takes a minute or two' : 'Run the test'}</button>
      </div>
      {msg && <div className="hint" role="status">{msg}</div>}
      {rows && <>
        <table className="mono" aria-label="Cost test results"><thead><tr><th>Job</th><th>Model</th><th>In</th><th>Out</th><th>Cost</th><th>Read</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>
            <td>{r.job}</td><td>{r.model.replace('claude-', '')}</td><td>{r.inTokens}</td><td>{r.outTokens}</td><td>{r.pence.toFixed(2)}p</td>
            <td>{r.error ?? ((r.score ? `${r.score.found}/${r.score.expected} found, ${r.score.falseCompletes} false` : '') + (r.note ? ` (${r.note})` : ''))}</td>
          </tr>)}</tbody></table>
        <div className="hint">Pack read uses the PDF directly; production sends extracted text, so real pack costs may be a little lower.</div>
        <button className="btn btn-secondary" onClick={copy}>Copy results</button>
      </>}
    </>
  )
}
