// /api/report-error: signed-in only, small, rate limited, and it logs one JSON line with the user id and no other personal data.
import handler from '../api/report-error.js'
let pass = 0, fail = 0
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m) }

const UID = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb'
globalThis.fetch = (async (url: string, init: any = {}) => {
  if (String(url).includes('/auth/v1/user')) return init.headers.authorization === 'Bearer good' ? new Response(JSON.stringify({ id: UID, email: 'someone@example.co.uk' }), { status: 200 }) : new Response('{}', { status: 401 })
  return new Response('{}', { status: 404 })
}) as typeof fetch

const logged: string[] = []
console.error = (...a: unknown[]) => { logged.push(a.map(String).join(' ')) }

const call = async (body: unknown, token?: string, method = 'POST', headers: Record<string, string> = {}) => {
  const out = { status: 0, json: null as any }
  const res = { status(s: number) { out.status = s; return res }, json(j: unknown) { out.json = j; return res }, end() { return res } }
  await handler({ method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body } as never, res as never)
  return out
}
const report = { message: 'bad row for someone@example.co.uk', stack: 'Error: bad row\n    at x', release: 'abc1234', where: 'render' }

let r = await call(report, undefined, 'GET', {})
ok(r.status === 405, 'GET: 405')
r = await call(report)
ok(r.status === 401, 'no token: 401')
r = await call(report, 'bad')
ok(r.status === 401, 'token Supabase refuses: 401')
ok(logged.length === 0, 'nothing logged for a refused request')

r = await call({ ...report, stack: 'x'.repeat(9000) }, 'good')
ok(r.status === 413, 'body over 8 KB: 413')
r = await call(report, 'good', 'POST', { 'content-length': '99999' })
ok(r.status === 413, 'content-length over 8 KB: 413')
ok(logged.length === 0, 'nothing logged for an oversize request')

r = await call({ ...report, stack: 'y'.repeat(6000) }, 'good')
ok(r.status === 200 && logged.length === 1, 'a good report: 200 and one log line')
const line = JSON.parse(logged[0]).clientError
ok(line.user === UID && line.release === 'abc1234' && line.where === 'render' && line.message.startsWith('bad row'), 'the line carries message, release, where and the user id')
ok(line.stack.length <= 4096, 'the stack is cut to 4 KB')
ok(!/someone@example/.test(logged[0]) && !/@/.test(logged[0]), 'no email in the log')
ok(Object.keys(line).sort().join() === 'message,release,stack,user,where', 'no other fields')

r = await call('not an object', 'good')
ok(r.status === 400, 'a body that is not an object: 400')

// 20 a minute per user: 1 already used above
for (let i = 0; i < 19; i++) r = await call(report, 'good')
ok(r.status === 200, 'the 20th in a minute still goes through')
r = await call(report, 'good')
ok(r.status === 429, 'the 21st in a minute: 429')

globalThis.fetch = (async () => { throw new Error('down') }) as typeof fetch
let threw = false
try { r = await call(report, 'good') } catch { threw = true }
ok(!threw && r.status === 401, 'Supabase unreachable: no throw, refused')

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
