/**
 * Tell the server when the app breaks (it lands in Vercel's runtime errors), and keep the last few
 * errors in memory for Help → Report a problem. Reporting must never be the thing that breaks:
 * it skips quietly when offline or signed out, drops repeats, and swallows its own failures.
 */
import { authHeader } from './supabase'
import { onSyncStatus, type SyncStatus } from './sync'

export interface ReportedError { message: string; stack: string; where: string; at: number }

export const RELEASE: string = (import.meta.env?.VITE_RELEASE as string | undefined) || 'dev'
const recent: ReportedError[] = []
const lastSeen = new Map<string, number>()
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
    const message = String(e?.message ?? err ?? 'Unknown error').slice(0, 500)
    const now = Date.now()
    const seen = lastSeen.get(message)
    if (seen !== undefined && now - seen < 10_000) return
    lastSeen.set(message, now)
    if (lastSeen.size > 50) for (const [k, t] of lastSeen) if (now - t >= 10_000) lastSeen.delete(k)
    const stack = String(e?.stack ?? '').slice(0, 4096)
    recent.push({ message, stack, where, at: now }); if (recent.length > 5) recent.shift()
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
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
  window.addEventListener('error', ev => { void reportError(ev.error ?? new Error(ev.message), 'window') })
  window.addEventListener('unhandledrejection', ev => { void reportError(ev.reason, 'promise') })
}
