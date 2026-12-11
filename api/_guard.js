/**
 * Shared gate for the AI readers. Before anything is sent to the AI:
 *  - the request must carry the caller's Mastor sign-in token,
 *  - the caller must belong to a company,
 *  - the company's plan must include this AI and have allowance left (metered at real cost in the
 *    database, see supabase/schema.sql v8 ai_check; everyday Clerk questions under a daily fair-use count),
 *  - the upload must be a sensible size.
 * One call to the database's ai_check() does the first three: Supabase checks the token, the function
 * finds the company and its plan, counts the use and, for an allowance read, reserves a "hold" in the ledger.
 * Nothing runs without that reservation (fail closed), and nothing runs without the server key: after the
 * read, settle() turns the hold into what it really cost, using SUPABASE_SECRET_KEY, never the user's token.
 * Questions to Clerk have no hold; record() writes their cost for the firm.
 * (Files starting with "_" in /api are not routes on Vercel.)
 */
export const SB_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://susecnvepvwmqhziferf.supabase.co'
export const SB_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_BrmA2y4zsAablFTqNCWvPA_thOHgiGf'
/** API keys from Vercel, with any stray spaces, quotes or line breaks from copy-and-paste removed. */
export const envKey = name => (process.env[name] || '').trim().replace(/^["']|["']$/g, '').trim()
export const anthropicKey = () => envKey('ANTHROPIC_API_KEY')
export const geminiKey = () => envKey('GEMINI_API_KEY')
/** Supabase's server ("secret") key: the only thing that may settle or record AI costs. Never sent to a browser. */
export const serverKey = () => envKey('SUPABASE_SECRET_KEY')
import { NO_PLAN_CODE, NO_PLAN_LINE } from './_noplan.js'
export const OFF = 'AI is switched off until setup is finished.'

/** Clerk's models: everyday questions on the fast, low-cost one; once a conversation opens a document
 *  (a PO, the client's pack), the rest of it on the most capable. Either can be changed in Vercel. */
export const CLERK_MODEL = process.env.ANTHROPIC_AGENT_MODEL || 'claude-haiku-5-5'
export const CLERK_DOC_MODEL = process.env.ANTHROPIC_AGENT_DOC_MODEL || 'claude-opus-5-5'

export const MAX_BODY_CHARS = 4_400_000 // Vercel refuses request bodies over 4.5 MB anyway

/** What each kind of AI is called when a plan doesn't include it. */
const FEATURE = { site: 'Reading site captures', vo: 'The VO ticket reader', ask: 'Clerk', ask_doc: 'Clerk', media: 'Voice and video through the Claude connector', pack: 'Reading the client’s pack', boq: 'Reading scanned schedules' }

/** Kinds that must come back with a hold to settle. */
const HELD = new Set(['site', 'pack', 'boq', 'vo', 'ask_doc', 'media'])

const rpc = (fn, token, body) => fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
  method: 'POST', headers: { apikey: SB_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}),
})
const missing = (r, e) => r.status === 404 || e?.code === 'PGRST202'

/**
 * May this firm use this AI now? { ok: true, company, plan, lane, hold } or { ok: false, status, error } in plain words.
 * Kinds: site, pack, boq, vo, ask_doc, media (the allowance, with a hold to settle); ask, check (fair use, no hold);
 * collect (sign-in only). Fails closed: if the database can't answer, nothing is read.
 */
export async function aiCheck(token, kind) {
  if (!token) return { ok: false, status: 401, error: 'Sign in to Mastor to use document reading.' }
  if (!serverKey()) return { ok: false, status: 503, error: OFF }
  let r, e
  try {
    r = await rpc('ai_check', token, { p_kind: kind })
    if (r.ok) {
      const d = await r.json().catch(() => ({}))
      const hold = Number(d?.hold)
      // an allowance read with no hold means the database is the old one: refuse rather than read unmetered
      if (HELD.has(kind) && (d?.hold == null || !Number.isFinite(hold))) return { ok: false, status: 503, error: 'AI is switched off until the database update is run.' }
      return { ok: true, company: d?.company ?? null, plan: d?.plan ?? null, lane: d?.lane ?? 'normal', hold: d?.hold != null && Number.isFinite(hold) ? hold : null }
    }
    e = await r.json().catch(() => ({}))
  } catch {
    return { ok: false, status: 503, error: 'Couldn’t check your sign-in. Check signal and try again.' }
  }
  const msg = String(e?.message || ''), hint = /^\d+$/.test(String(e?.hint)) ? String(e.hint) : ''
  if (r.status === 401 || /jwt|not signed in/i.test(msg)) return { ok: false, status: 401, error: 'Your sign-in has expired — sign in again and retry.' }
  if (/no company/.test(msg)) return { ok: false, status: 403, error: 'Set up or join a company before reading documents.' }
  if (/ai_plan/.test(msg)) {
    if (e?.hint === 'none') return { ok: false, status: 403, error: NO_PLAN_LINE, code: NO_PLAN_CODE }
    return { ok: false, status: 403, error: `${FEATURE[kind] ?? 'This'} isn’t on your plan. It comes with Minerva and Jupiter.` }
  }
  if (/ai_month_reads/.test(msg)) return { ok: false, status: 429, error: `Your company has used this month’s ${hint || ''} document reads. They start again on the 1st, or enter the lines by hand.`.replace('  ', ' ') }
  if (/ai_month/.test(msg)) return { ok: false, status: 429, error: 'Your company has used this month’s AI allowance. AI reading starts again on the 1st; everything else carries on as normal.' }
  if (/ai_daily_credits/.test(msg)) return { ok: false, status: 429, error: 'Your company has done the most AI reading for one day. It starts again at midnight; everything else carries on as normal.' }
  if (/ai_daily_reads/.test(msg)) return { ok: false, status: 429, error: 'That\'s the most AI reading for one day. It starts again at midnight.' }
  if (/ai_daily_questions/.test(msg)) return { ok: false, status: 429, error: `Your company has asked Clerk ${hint || 'the most'} questions today, the most for one day. Clerk is back at midnight.` }
  if (missing(r, e)) return { ok: false, status: 503, error: 'Document reading is switched off until the database update is run (supabase/schema.sql).' }
  return { ok: false, status: 503, error: 'Couldn’t check your sign-in right now. Try again in a minute.' }
}

/** The caller's sign-in token from the request, or ''. */
export const bearer = req => { const a = String(req.headers?.authorization || ''); return a.startsWith('Bearer ') ? a.slice(7).trim() : '' }

/** Returns the check (truthy) when the request may go ahead; otherwise it has already answered the request and returns false. */
export async function guard(req, res, kind) {
  const token = bearer(req)
  if (!token) { res.status(401).json({ error: 'Sign in to Mastor to use document reading.' }); return false }
  const size = typeof req.body === 'string' ? req.body.length : JSON.stringify(req.body ?? '').length
  if (size > MAX_BODY_CHARS) { res.status(413).json({ error: 'That file is too big to read — try a smaller copy (under 3MB).' }); return false }
  const c = await aiCheck(token, kind)
  if (!c.ok) { res.status(c.status).json({ error: c.error, ...(c.code ? { code: c.code } : {}) }); return false }
  return c
}

/** A call to the database as the server (never as a user). Supabase secret keys (sb_secret_…) aren't JWTs: they go on `apikey` only. */
const asServer = (fn, body) => fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
  method: 'POST', headers: { apikey: serverKey(), 'content-type': 'application/json' }, body: JSON.stringify(body),
})
const clean = n => (Number.isFinite(n) && n > 0 ? Math.min(n, 10000) : 0)

/**
 * Settles a hold at what the read really cost (credits from api/_cost.js). Pass 0 when it failed. `ref` (a batch id)
 * makes it count once however often it's written. Does nothing without a hold. Never throws: a missed settle is logged
 * and the hold stays at its ceiling, which is the safe side.
 */
export async function settle(hold, model, credits, ref) {
  if (hold == null) return
  const cost = clean(credits)
  let outcome = 'ok'
  try {
    if (!serverKey()) throw new Error('no server key')
    const r = await asServer('ai_settle', { p_hold: hold, p_model: String(model || ''), p_credits: cost, p_ref: ref ?? null })
    if (!r.ok) { outcome = `failed ${r.status}`; console.warn('ai_settle', r.status, await r.text().catch(() => '')) }
  } catch (e) { outcome = `failed ${e?.message}`; console.warn('ai_settle', e?.message) }
  console.info(JSON.stringify({ ai: { hold, model, credits: cost, ...(ref ? { ref } : {}), settle: outcome } }))
}

/** Writes a cost that has no hold (Clerk's everyday questions, the setup check) for a named firm. Never throws. */
export async function record(company, kind, model, credits, ref) {
  const cost = clean(credits)
  if (!company || !cost) return
  let outcome = 'ok'
  try {
    if (!serverKey()) throw new Error('no server key')
    const r = await asServer('ai_record', { p_company: company, p_kind: kind, p_model: String(model || ''), p_credits: cost, p_ref: ref ?? null })
    if (!r.ok) { outcome = `failed ${r.status}`; console.warn('ai_record', r.status, await r.text().catch(() => '')) }
  } catch (e) { outcome = `failed ${e?.message}`; console.warn('ai_record', e?.message) }
  console.info(JSON.stringify({ ai: { kind, model, credits: cost, ...(ref ? { ref } : {}), record: outcome } }))
}
