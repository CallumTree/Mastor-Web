/**
 * Is this signed-in person Mastor's admin? Their email must be in Vercel env ADMIN_EMAILS
 * (comma-separated, any case). Supabase says whose token it is: the email is never taken from the request.
 * Nothing set means nobody is admin.
 * (Files starting with "_" in /api are not routes on Vercel.)
 */
import { SB_URL, SB_KEY } from './_guard.js'

export async function isAdmin(token) {
  const allowed = String(process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean)
  if (!allowed.length || !token) return false
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, authorization: `Bearer ${token}` } })
    if (!r.ok) return false
    const email = String((await r.json().catch(() => ({})))?.email || '').trim().toLowerCase()
    return !!email && allowed.includes(email)
  } catch { return false }
}
