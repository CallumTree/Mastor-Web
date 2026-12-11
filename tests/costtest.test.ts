// Admin gate and the AI cost test: scoring a site read, who may run it, and what a run reports.
import fixture from '../api/_site-fixture.js'
import { isAdmin } from '../api/_admin.js'
import costTest, { scoreSite } from '../api/cost-test.js'
let pass = 0, fail = 0
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m) }

// ---- scoreSite
const exp = [
  { key: 'M1', complete: ['L1'], vo: 0, mustNotComplete: [] },
  { key: 'M3', complete: [], vo: 1, mustNotComplete: [] },
  { key: 'M4', complete: [], vo: 0, mustNotComplete: ['L2'] },
  { key: 'M7', complete: [], vo: 0, mustNotComplete: [] },
]
const sug = (item: string, kind: string, lines: string[] = []) => ({ item, kind, lines })
let s = scoreSite(exp, [sug('M1', 'complete', ['L1']), sug('M3', 'vo'), sug('M4', 'note')])
ok(s.falseCompletes === 0 && s.found === 2 && s.expected === 2, 'a perfect read: both found, no false completes')
s = scoreSite(exp, [sug('M4', 'complete', ['L2'])])
ok(s.falseCompletes === 1 && s.found === 0 && s.expected === 2, 'completing a "half done" line is a false complete')
s = scoreSite(exp, [sug('M1', 'complete', ['L1']), sug('M1', 'complete', ['L1']), sug('M3', 'vo'), sug('M3', 'vo')])
ok(s.found === 2, 'repeating a suggestion does not count twice')
s = scoreSite(exp, [sug('M1', 'note'), sug('M3', 'note'), sug('M4', 'note')])
ok(s.falseCompletes === 0 && s.found === 0, 'notes are ignored')
s = scoreSite(exp, [sug('M7', 'complete', ['L5'])])
ok(s.falseCompletes === 1, 'a complete on a note-only capture is a false complete')
s = scoreSite(exp, [sug('M1', 'complete', ['L1', 'L9'])])
ok(s.falseCompletes === 1 && s.found === 1, 'an extra line completed beyond the expected ones is a false complete')
s = scoreSite(exp, [])
ok(s.falseCompletes === 0 && s.found === 0 && s.expected === 2, 'nothing suggested: nothing found, nothing false')

// ---- the fixture
const f = fixture as any
ok(f.captures.length === 8 && f.scope.length === 13, '8 captures against 13 scope lines')
ok(f.scope[10].text.replace('No. 5', '') === f.scope[12].text.replace('No. 3', '') && f.captures[5].expected.mustNotComplete.join() === 'L11,L13', 'the two-house case: the same door in No. 3 and No. 5, neither may be completed')
const keys = new Set(f.scope.map((l: any) => l.key))
ok(f.captures.every((c: any) => [...c.expected.complete, ...c.expected.mustNotComplete].every((k: string) => keys.has(k))), 'every expected line is a real scope line')
ok(f.captures.filter((c: any) => c.expected.mustNotComplete.length).length === 3, 'three must-not-complete cases: half done, tomorrow, two houses')
ok(!/\b[A-Z]{1,2}\d{1,2}[A-Z]? ?\d[A-Z]{2}\b|\b(Road|Street|Avenue|Close|Lane|Drive)\b/.test(JSON.stringify(f)), 'no postcodes or street names in the fixture')

// ---- isAdmin
const realFetch = globalThis.fetch
let calls: { url: string; headers: any }[] = []
const mockUser = (email: string | null, status = 200) => {
  calls = []
  globalThis.fetch = (async (url: any, init: any) => { calls.push({ url: String(url), headers: init?.headers }); return new Response(JSON.stringify(email ? { email } : {}), { status }) }) as any
}
process.env.ADMIN_EMAILS = ''
mockUser('boss@example.com')
ok(!(await isAdmin('tok')), 'empty ADMIN_EMAILS: nobody is admin')
delete process.env.ADMIN_EMAILS
ok(!(await isAdmin('tok')), 'missing ADMIN_EMAILS: nobody is admin')
process.env.ADMIN_EMAILS = ' Boss@Example.com , other@example.com '
mockUser('boss@example.com')
ok(await isAdmin('tok'), 'listed email (trimmed, any case) is admin')
ok(calls[0].url.endsWith('/auth/v1/user') && calls[0].headers.authorization === 'Bearer tok' && !!calls[0].headers.apikey, 'asks Supabase who the token belongs to')
mockUser('stranger@example.com')
ok(!(await isAdmin('tok')), 'unlisted email is not admin')
mockUser(null, 401)
ok(!(await isAdmin('tok')), 'an expired token is not admin')
ok(!(await isAdmin('')), 'no token is not admin')
globalThis.fetch = (async () => { throw new Error('down') }) as any
ok(!(await isAdmin('tok')), 'Supabase unreachable: not admin')

// ---- the route
const call = async (method: string, token: string, body: any) => {
  let status = 0, out: any
  const res: any = { status(n: number) { status = n; return res }, json(o: any) { out = o; return res } }
  await costTest({ method, headers: token ? { authorization: 'Bearer ' + token } : {}, body } as any, res)
  return { status, out }
}
delete process.env.COST_TEST
ok((await call('POST', 'tok', { models: [] })).status === 404, 'switched off unless COST_TEST=1')
process.env.COST_TEST = '1'; process.env.ANTHROPIC_API_KEY = 'k'
mockUser('stranger@example.com')
ok((await call('POST', 'tok', { models: ['claude-sonnet-5-5'] })).status === 403, 'not admin: 403')
ok((await call('POST', '', { models: ['claude-sonnet-5-5'] })).status === 403, 'no sign-in: 403')

// an admin run, with the AI mocked: every model gets a site read, Clerk and transcription are computed
const sent: any[] = []
globalThis.fetch = (async (url: any, init: any) => {
  const u = String(url)
  if (u.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ email: 'boss@example.com' }))
  const b = JSON.parse(init.body); sent.push(b)
  const lines = f.captures.map((c: any) => c.expected).flatMap((e: any, i: number) => [
    ...e.complete.map((l: string) => ({ item: f.captures[i].key, kind: 'complete', lines: [l] })),
    ...(e.vo ? [{ item: f.captures[i].key, kind: 'vo', lines: [] }] : []),
    ...e.mustNotComplete.slice(0, b.model.includes('sonnet') ? 0 : 1).map((l: string) => ({ item: f.captures[i].key, kind: 'complete', lines: [l] })),
  ])
  return new Response(JSON.stringify({ model: b.model, stop_reason: 'end_turn', usage: { input_tokens: 4000, output_tokens: 800 }, content: [{ type: 'text', text: JSON.stringify({ suggestions: lines }) }] }))
}) as any
process.env.ADMIN_EMAILS = 'boss@example.com'
const r = await call('POST', 'tok', { models: ['claude-opus-5-5', 'claude-sonnet-5-5'] })
ok(r.status === 200 && Array.isArray(r.out.rows), 'admin run: 200 with rows')
const rows: any[] = r.out.rows
const op = rows.find(x => x.job === 'site' && x.model === 'claude-opus-5-5'), so = rows.find(x => x.job === 'site' && x.model === 'claude-sonnet-5-5')
ok(!!op && !!so && op.inTokens === 4000 && op.outTokens === 800, 'one site row per model with real token counts')
// Opus batch: (4000×4 + 800×20)/1e6 $ ×0.5 ×0.80 £ → 1.28p ; Sonnet: (4000×2 + 800×10)/1e6 ×0.5 ×0.8 → 0.64p
ok(Math.abs(op.pence - 1.28) < 0.001 && Math.abs(so.pence - 0.64) < 0.001, 'site cost is at batch price')
ok(op.score.falseCompletes > 0 && so.score.falseCompletes === 0 && so.score.found === 5 && so.score.expected === 5, 'site reads are scored')
const sr = sent.find(b => b.model === 'claude-opus-5-5')
ok(sr.output_config.effort === 'high' && sr.output_config.format.type === 'json_schema' && /M1/.test(JSON.stringify(sr.messages)) && /L1 \| Strip out/.test(JSON.stringify(sr.messages)), 'site read uses read-site’s request shape, capture keys and line keys')
ok(rows.some(x => x.job === 'clerk' && x.inTokens === 3000 && x.outTokens === 400) && rows.some(x => x.job === 'transcription' && x.inTokens === 1920), 'Clerk and transcription are computed, not run')
ok(sent.length === 2, 'only the two site reads hit the AI when no documents are attached')
// a model that refuses the effort setting is retried without it
globalThis.fetch = (async (url: any, init: any) => {
  if (String(url).endsWith('/auth/v1/user')) return new Response(JSON.stringify({ email: 'boss@example.com' }))
  const b = JSON.parse(init.body)
  if (b.output_config.effort) return new Response(JSON.stringify({ error: { message: 'output_config.effort is not supported for this model' } }), { status: 400 })
  return new Response(JSON.stringify({ model: b.model, stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'text', text: '{"suggestions":[]}' }] }))
}) as any
const nr = await call('POST', 'tok', { models: ['claude-sonnet-5-5'] })
const sr2 = nr.out.rows.find((x: any) => x.job === 'site')
ok(sr2.note === 'ran without effort' && sr2.inTokens === 1000 && !sr2.error, 'effort refused: retried without it, row says so')
globalThis.fetch = (async () => new Response(JSON.stringify({ email: 'boss@example.com' }))) as any
ok((await call('POST', 'tok', '{not json')).status === 400, 'a body that isn’t JSON: 400')
const bad = await call('POST', 'tok', { models: ['gpt-4'] })
ok(bad.status === 400, 'only Claude models are accepted')
globalThis.fetch = realFetch

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
