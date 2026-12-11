/**
 * /api/report-error: a break in the app, reported by the app, so it shows in Vercel's runtime errors.
 * POST { message, stack, release, where } — signed-in only (Supabase says whose token it is), 8 KB at most,
 * 20 a minute per person per instance. Writes one console.error line: { clientError: { message, stack, release, where, user } }.
 * The user id is the only personal data; email addresses are stripped from the text. Never throws.
 */
import { SB_URL, SB_KEY } from './_guard.js'

const MAX_BODY = 8 * 1024
const MAX_STACK = 4 * 1024
const PER_MINUTE = 20
const hits = new Map()   // user id → times (ms) of recent reports, per instance

// Keep personal data and secrets out of the log. (Kept in step with src/lib/report.ts, which does the same before storing.)
const wellFormed = s => { let o = ''; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c >= 0xd800 && c <= 0xdbff && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { o += s[i] + s[i + 1]; i++ } else o += c >= 0xd800 && c <= 0xdfff ? '\ufffd' : s[i] } return o }
// a real email: a local part with no / or :, a domain with a TLD and nothing path- or port-like after it. Safari/Firefox frames (fn@https://host/a.js:1:2) are not emails.
const EMAIL = /[^\s@/:()<>,;'"]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?![\w/-]|\.\w|:\d)/g
const redact = s => s
  .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
  .replace(/\bBearer\s+[\w.~+/=-]+/gi, 'Bearer [token]')
  .replace(EMAIL, '[email]')
  .replace(/[A-Za-z0-9_-]{32,}/g, (m, off, all) => /^\.(?:m?js|css|map|png|svg|woff2?)\b/.test(all.slice(off + m.length)) ? m : '[token]')
const clean = (v, max) => wellFormed(redact(wellFormed(String(v ?? ''))).slice(0, max))

async function whoIs(token) {
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, authorization: `Bearer ${token}` } })
    if (!r.ok) return null
    const id = String((await r.json().catch(() => ({})))?.id || '')
    return id || null
  } catch { return null }
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
    const header = String(req.headers?.authorization || '')
    const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
    const user = token ? await whoIs(token) : null
    if (!user) return res.status(401).json({ error: 'Sign in first' })

    const b = req.body
    const declared = Number(req.headers?.['content-length'])
    let size = 0
    try { size = typeof b === 'string' ? b.length : JSON.stringify(b ?? {}).length } catch { size = MAX_BODY + 1 }
    if (declared > MAX_BODY || size > MAX_BODY) return res.status(413).json({ error: 'Too big' })
    const body = typeof b === 'string' ? JSON.parse(b) : b
    if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Bad report' })

    const now = Date.now()
    const recent = (hits.get(user) || []).filter(t => now - t < 60_000)
    if (recent.length >= PER_MINUTE) { hits.set(user, recent); return res.status(429).json({ error: 'Slow down' }) }
    recent.push(now); hits.set(user, recent)
    if (hits.size > 500) for (const [k, v] of hits) if (!v.some(t => now - t < 60_000)) hits.delete(k)

    console.error(JSON.stringify({ clientError: {
      message: clean(body.message, 500), stack: clean(body.stack, MAX_STACK), release: clean(body.release, 40), where: clean(body.where, 80), user,
    } }))
    return res.status(200).json({ ok: true })
  } catch {
    try { return res.status(400).json({ error: 'Bad report' }) } catch { return undefined }
  }
}
