/**
 * Tell the server when the app breaks (it lands in Vercel's runtime errors), and keep the last few
 * errors in memory for Help → Report a problem. Reporting must never be the thing that breaks:
 * it skips quietly when offline or signed out, drops repeats, and swallows its own failures.
 */
import { authHeader } from './supabase'
import { onSyncStatus, type SyncStatus } from './sync'

/** Lone surrogates (half an emoji) make encodeURIComponent throw; swap each for the replacement character. */
export function wellFormed(s: string): string {
  let o = ''
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { o += s[i] + s[i + 1]; i++ }
    else o += c >= 0xd800 && c <= 0xdfff ? '\ufffd' : s[i]
  }
  return o
}
// a real email: no / or : in the local part, a TLD, and nothing path- or port-like after it (so Safari frames like fn@https://host/a.js:1:2 survive)
const EMAIL = /[^\s@/:()<>,;'"]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?![\w/-]|\.\w|:\d)/g
const ASSET_AFTER = /^\.(?:m?js|css|map|png|svg|woff2?)\b/
/** Emails and secrets out of error text (same rules as api/report-error.js, so the mailto matches what the server logs). */
export function redact(s: string): string {
  return s
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(/\bBearer\s+[\w.~+/=-]+/gi, 'Bearer [token]')
    .replace(EMAIL, '[email]')
    .replace(/[A-Za-z0-9_-]{32,}/g, (m, off: number, all: string) => ASSET_AFTER.test(all.slice(off + m.length)) ? m : '[token]')
}
const clean = (v: unknown, max: number) => wellFormed(redact(wellFormed(String(v ?? ''))).slice(0, max))

export interface ReportedError { message: string; stack: string; where: string; at: number }

export const RELEASE: string = (import.meta.env?.VITE_RELEASE as string | undefined) || 'dev'
const recent: ReportedError[] = []
const lastSeen = new Map<string, number>()
const sent: number[] = []   // when this session's reports went out: at most 20 a minute, whatever the text
let inside = false   // set only while deciding, so an error raised by reporting itself can't re-enter

/** The last 5 errors this session (memory only, never stored). */
export const recentErrors = (): ReportedError[] => recent.slice()

/** Where sync stands right now: changes waiting and when it last got through. */
export function syncSummary(): { pending: number; lastSync: string } {
  let s: SyncStatus = { state: 'idle', pending: 0 }
  try { onSyncStatus(x => { s = x })() } catch { /* sync not started */ }
  return { pending: s.pending, lastSync: s.at ? new Date(s.at).toISOString() : 'not yet this session' }
}

export async function reportError(err: unknown, where: string): Promise<void> {
  if (inside) return
  let auth: Record<string, string>, payload: string
  inside = true
  try {
    const e = err as { name?: string; message?: unknown; stack?: unknown } | null
    if (e?.name === 'AbortError') return
    const message = clean(e?.message ?? err ?? 'Unknown error', 500)
    const now = Date.now()
    const seen = lastSeen.get(message)
    if (seen !== undefined && now - seen < 10_000) return
    lastSeen.set(message, now)
    if (lastSeen.size > 50) for (const [k, t] of lastSeen) if (now - t >= 10_000) lastSeen.delete(k)
    const stack = clean(e?.stack, 4096)
    recent.push({ message, stack, where, at: now }); if (recent.length > 5) recent.shift()
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    while (sent.length && now - sent[0] >= 60_000) sent.shift()
    if (sent.length >= 20) return
    sent.push(now)
    payload = JSON.stringify({ message, stack, release: RELEASE, where })
  } catch { return } finally { inside = false }
  try {
    auth = await authHeader()
    if (!auth.authorization) return
    await fetch('/api/report-error', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', ...auth }, body: payload })
  } catch { /* reporting never throws */ }
}

let installed = false
/** Report errors nothing else caught: a script error, or a promise that failed with nobody waiting on it. */
export function installErrorReporting() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('error', ev => {
    if (!ev.error && /^script error\.?$/i.test(ev.message)) return   // a cross-origin script: the browser hides the details, so there is nothing to act on
    void reportError(ev.error ?? new Error(ev.message), 'window')
  })
  window.addEventListener('unhandledrejection', ev => { void reportError(ev.reason, 'promise') })
}
