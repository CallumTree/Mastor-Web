/**
 * Where you are in the app (the open job and its tab), kept in the address and on this phone. A reload, an update, or
 * the phone dropping the app in the background brings you back to the same job and tab; so does opening the installed
 * app cold (it starts at /app, with no address to come back to). Opening a job lands on the tab you last used in it.
 * The address is replaced rather than added to, so the back button isn't filled with tabs.
 */
import { isWide } from './wide'

export type PlaceKey = 'job' | 'tab'

const KEY = 'mastor.place'
/** job: where this phone was (none on the jobs list); last: the last job opened, kept when you go back to the list.
 *  Saved before `last` existed: the job it was in, else the job whose tab was set most recently (tabs run oldest first). */
interface Saved { job: string | null; last: string | null; tabs: Record<string, string> }
const saved = (): Saved => {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && typeof s === 'object') return { job: s.job ?? null, last: s.last ?? s.job ?? Object.keys(s.tabs ?? {}).slice(-1)[0] ?? null, tabs: s.tabs ?? {} } } catch { /* private window: the address only */ }
  return { job: null, last: null, tabs: {} }
}

export const placeParam = (k: PlaceKey) => new URLSearchParams(location.search).get(k)

/** The job to open with: the one in the address, else the one this phone was last in (none if it was on the jobs list).
 *  Opened cold on a phone, that job opens on its site tab (capture first); the office's wide screen opens the tab last
 *  used in it. A job that's since been deleted isn't found, and the jobs list shows instead (App). */
export function startJob() {
  const q = new URLSearchParams(location.search)
  if (q.has('job')) return q.get('job')
  const job = saved().job
  if (job) setPlace({ job, tab: isWide() ? lastTab(job) : 'site' })
  return job
}
/** The last job opened on this phone (a phone's Site tab opens it), or null if none ever was. It may since have been deleted. */
export const lastJob = () => saved().last

/** The tab last used in a job on this phone, or null (Home). */
export const lastTab = (job: string) => { const t = saved().tabs[job]; return t && t !== 'home' ? t : null }

export function setPlace(p: Partial<Record<PlaceKey, string | null>>) {
  const u = new URL(location.href)
  for (const [k, v] of Object.entries(p)) { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k) }
  if (u.href !== location.href) history.replaceState(history.state, '', u)
  try {
    const s = saved(), job = u.searchParams.get('job'), tab = u.searchParams.get('tab') ?? 'home'
    s.job = job
    if (job) s.last = job
    // Clerk isn't a place to come back to, nor is the site tab (a phone opens on it anyway): the tab before it is kept,
    // so the job still opens where it was left from the jobs list, or on the office's wide screen
    if (job && tab !== 'ask' && tab !== 'site') { delete s.tabs[job]; s.tabs[job] = tab }
    const keep = Object.entries(s.tabs).slice(-50)
    localStorage.setItem(KEY, JSON.stringify({ job: s.job, last: s.last, tabs: Object.fromEntries(keep) }))
  } catch { /* storage refused: the address still holds it */ }
}
/** Sign-out: forget where this phone was. */
export function forgetPlace() { try { localStorage.removeItem(KEY) } catch { /* nothing kept */ } }
