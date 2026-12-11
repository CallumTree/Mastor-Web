// The admin route: only an admin gets in, codes are 10 characters from a 32-letter alphabet with no 0/O/1/I,
// plans can only be set to plans that exist, and the server key goes on the `apikey` header only.
import admin from '../api/admin.js'
let pass = 0, fail = 0
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m) }

process.env.ADMIN_EMAILS = 'boss@example.co.uk'
process.env.SUPABASE_SECRET_KEY = 'sb_secret_test'
const CO = '11111111-2222-4333-8444-555555555555'
let who = 'boss@example.co.uk'
let known = new Set(['none', 'pilot', 'mercury', 'minerva', 'jupiter'])
const inserted: { code: string; firm: string | null }[] = []
const patched: { url: string; body: any }[] = []
let seen: { url: string; headers: Record<string, string> }[] = []
let conflictOnce = false
globalThis.fetch = (async (url: string, init: any = {}) => {
  const u = String(url), h = init.headers ?? {}
  seen.push({ url: u, headers: h })
  if (u.includes('/auth/v1/user')) return h.authorization === 'Bearer good' ? new Response(JSON.stringify({ email: who }), { status: 200 }) : new Response('{}', { status: 401 })
  if (u.includes('/rest/v1/companies') && (init.method ?? 'GET') === 'GET') return new Response(JSON.stringify([{ id: CO, name: 'Example Builders', plan: 'none', created_at: '2026-12-01T09:00:00Z' }]), { status: 200 })
  if (u.includes('/rest/v1/memberships')) return new Response(JSON.stringify([{ company_id: CO }, { company_id: CO }, { company_id: 'other' }]), { status: 200 })
  if (u.includes('/rest/v1/ai_ledger')) return new Response(JSON.stringify([{ company_id: CO }, { company_id: CO }, { company_id: CO }]), { status: 200 })
  if (u.includes('/rest/v1/plan_limits')) { const p = decodeURIComponent(u.split('plan=eq.')[1] ?? '').split('&')[0]; return new Response(JSON.stringify(known.has(p) ? [{ plan: p }] : []), { status: 200 }) }
  if (u.includes('/rest/v1/founder_codes') && init.method === 'POST') {
    if (conflictOnce) { conflictOnce = false; return new Response('{}', { status: 409 }) }
    inserted.push(JSON.parse(init.body)); return new Response(null, { status: 201 })
  }
  if (u.includes('/rest/v1/companies') && init.method === 'PATCH') { patched.push({ url: u, body: JSON.parse(init.body) }); return new Response(JSON.stringify([{ id: CO }]), { status: 200 }) }
  return new Response('{}', { status: 404 })
}) as typeof fetch

const call = async (body: unknown, token?: string, method = 'POST') => {
  const out = { status: 0, json: null as any }
  const res = { status(s: number) { out.status = s; return res }, json(j: unknown) { out.json = j; return res } }
  await admin({ method, headers: token ? { authorization: `Bearer ${token}` } : {}, body } as never, res as never)
  return out
}

let r = await call({ action: 'companies' })
ok(r.status === 403, 'no sign-in: 403')
r = await call({ action: 'companies' }, 'stranger')
ok(r.status === 403, 'a token Supabase does not know: 403')
who = 'someone@else.com'
r = await call({ action: 'companies' }, 'good')
ok(r.status === 403 && !seen.some(s => s.url.includes('/rest/v1/')), 'signed in but not on the list: 403, and nothing in the database was touched')
who = 'BOSS@Example.co.uk'
r = await call({ action: 'companies' }, 'good', 'GET')
ok(r.status === 405, 'GET: refused')

seen = []
r = await call({ action: 'companies' }, 'good')
ok(r.status === 200 && r.json.length === 1, 'admin: companies listed')
ok(JSON.stringify(r.json[0]) === JSON.stringify({ id: CO, name: 'Example Builders', plan: 'none', created_at: '2026-12-01T09:00:00Z', members: 2, ai_uses: 3 }), 'each company carries its members and this month’s AI uses')
const rest = seen.filter(s => s.url.includes('/rest/v1/'))
ok(rest.length >= 3 && rest.every(s => s.headers.apikey === 'sb_secret_test' && !('authorization' in s.headers) && !('Authorization' in s.headers)), 'the server key goes on apikey only, never Authorization')

ok(rest.filter(x => /memberships|ai_ledger/.test(x.url)).every(x => /order=/.test(x.url)), 'paged reads are ordered, so pages are stable')

r = await call({ action: 'make_code', firm: ' Example Builders ' }, 'good')
ok(r.status === 200 && /^[A-HJ-NP-Z2-9]{10}$/.test(r.json.code), 'make_code: 10 characters from A–Z and 2–9, no 0/O/1/I')
ok(inserted.length === 1 && inserted[0].code === r.json.code && inserted[0].firm === 'Example Builders', 'the code is stored with the firm name, trimmed')
const many = new Set<string>(); let bad = 0
for (let i = 0; i < 300; i++) { const x = await call({ action: 'make_code', firm: '' }, 'good'); if (!/^[A-HJ-NP-Z2-9]{10}$/.test(x.json.code)) bad++; many.add(x.json.code) }
ok(bad === 0 && many.size === 300, '300 codes: all well-formed, none repeated')
ok(inserted.at(-1)!.firm === null, 'no firm name stored as null')
conflictOnce = true
r = await call({ action: 'make_code', firm: 'X' }, 'good')
ok(r.status === 200 && /^[A-HJ-NP-Z2-9]{10}$/.test(r.json.code), 'a clash on insert makes another code')

patched.length = 0
r = await call({ action: 'set_plan', company: CO, plan: 'minerva' }, 'good')
ok(r.status === 200 && patched.length === 1 && patched[0].body.plan === 'minerva' && patched[0].url.includes(`id=eq.${CO}`), 'set_plan: that company moves to that plan')
patched.length = 0
r = await call({ action: 'set_plan', company: CO, plan: 'platinum' }, 'good')
ok(r.status === 400 && patched.length === 0, 'set_plan: a plan that isn’t in plan_limits is refused')
r = await call({ action: 'set_plan', company: 'x&plan=eq.none', plan: 'pilot' }, 'good')
ok(r.status === 400 && patched.length === 0, 'set_plan: a company id that isn’t an id is refused')
r = await call({ action: 'nope' }, 'good')
ok(r.status === 400, 'unknown action: 400')
delete process.env.SUPABASE_SECRET_KEY
r = await call({ action: 'companies' }, 'good')
ok(r.status === 503, 'no server key: 503, nothing runs')

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
