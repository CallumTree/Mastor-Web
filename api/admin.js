/**
 * POST /api/admin — Mastor's admin page. Admin only (the signed-in email is in Vercel env ADMIN_EMAILS, checked by
 * Supabase from the token: api/_admin.js). Everything here reads and writes with the server key, which goes on the
 * `apikey` header only (Supabase secret keys aren't JWTs), and never reaches a browser.
 *   { action: 'companies' }            → [{ id, name, plan, created_at, members, ai_uses }]   (ai_uses = this month)
 *   { action: 'make_code', firm }      → { code }   10 characters from A–Z and 2–9 without 0/O/1/I, single use
 *   { action: 'set_plan', company, plan } → { ok: true }   the plan must exist in plan_limits
 */
import { randomInt } from 'node:crypto'
import { SB_URL, serverKey, bearer } from './_guard.js'
import { isAdmin } from './_admin.js'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'   // 32: no I, O, 0 or 1
const CODE_LENGTH = 10
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PLAN = /^[a-z][a-z0-9_]{0,30}$/

export const makeCode = () => Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')

const rest = (path, init = {}) => fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: serverKey(), 'content-type': 'application/json', ...(init.headers ?? {}) } })

/** Every row of a read, a page at a time (the database answers 1,000 at most per request). */
async function all(path) {
  const rows = []
  for (let from = 0; from < 50_000; from += 1000) {
    const r = await rest(path, { headers: { range: `${from}-${from + 999}`, 'range-unit': 'items' } })
    if (!r.ok) throw new Error(`${path.split('?')[0]} ${r.status}`)
    const page = await r.json()
    rows.push(...page)
    if (page.length < 1000) break
  }
  return rows
}

const tally = rows => { const m = new Map(); for (const r of rows) m.set(r.company_id, (m.get(r.company_id) ?? 0) + 1); return m }

async function companies() {
  const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0)
  const [cos, members, uses] = await Promise.all([
    all('companies?select=id,name,plan,created_at&order=created_at.desc'),
    all('memberships?select=company_id&order=company_id,user_id'),
    all(`ai_ledger?select=company_id&held=eq.false&at=gte.${start.toISOString()}&order=id`),
  ])
  const m = tally(members), u = tally(uses)
  return cos.map(c => ({ id: c.id, name: c.name, plan: c.plan, created_at: c.created_at, members: m.get(c.id) ?? 0, ai_uses: u.get(c.id) ?? 0 }))
}

async function newCode(firm) {
  const name = String(firm ?? '').trim().slice(0, 80) || null
  for (let i = 0; i < 5; i++) {
    const code = makeCode()
    const r = await rest('founder_codes', { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify({ code, firm: name }) })
    if (r.ok) return code
    if (r.status !== 409) throw new Error(`founder_codes ${r.status}`)
  }
  throw new Error('no free code')
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  if (!(await isAdmin(bearer(req)))) return res.status(403).json({ error: 'Not allowed.' })
  if (!serverKey()) return res.status(503).json({ error: 'The server key isn’t set up (SUPABASE_SECRET_KEY in Vercel).' })
  const b = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body) } catch { return {} } })() : (req.body ?? {})
  try {
    if (b.action === 'companies') return res.status(200).json(await companies())
    if (b.action === 'make_code') return res.status(200).json({ code: await newCode(b.firm) })
    if (b.action === 'set_plan') {
      const company = String(b.company ?? ''), plan = String(b.plan ?? '')
      if (!UUID.test(company)) return res.status(400).json({ error: 'That isn’t a company.' })
      if (!PLAN.test(plan)) return res.status(400).json({ error: 'That plan doesn’t exist.' })
      const known = await rest(`plan_limits?select=plan&plan=eq.${encodeURIComponent(plan)}`)
      if (!known.ok || !(await known.json().catch(() => [])).length) return res.status(400).json({ error: 'That plan doesn’t exist.' })
      const r = await rest(`companies?id=eq.${company}`, { method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify({ plan }) })
      if (!r.ok) return res.status(502).json({ error: 'The database wouldn’t change the plan.' })
      if (!(await r.json().catch(() => [])).length) return res.status(404).json({ error: 'No such company.' })
      return res.status(200).json({ ok: true })
    }
    return res.status(400).json({ error: 'Unknown action.' })
  } catch (e) {
    console.warn('admin', e?.message)
    return res.status(502).json({ error: 'The database didn’t answer. Try again.' })
  }
}
