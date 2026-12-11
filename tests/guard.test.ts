// Every AI read is reserved first (ai_check → a hold) and settled by the server with its own key (ai_settle),
// never the user's sign-in. No reservation, no AI; no server key, no AI. Whatever happens after the hold, it is settled.
import boq from '../api/parse-boq.js'
import vo from '../api/parse-vo.js'
import pack from '../api/read-pack.js'
import read from '../api/read-site.js'
import { aiCheck, guard, settle, record } from '../api/_guard.js'
import { siteMedia } from '../server/mcp/media'
let pass = 0, fail = 0
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m) }

process.env.ANTHROPIC_API_KEY = 'ak'
process.env.GEMINI_API_KEY = 'gk'
process.env.SUPABASE_SECRET_KEY = 'sb_secret_test'
delete process.env.SITE_READ_NOW

type Reply = { status: number; body: unknown }
let check: Reply = { status: 200, body: { company: 'c1', plan: 'pilot', lane: 'normal', hold: 77 } }
let claude: Reply | 'throw' = { status: 200, body: {} }
let batchStatus = 'ended'
let batchResult: unknown = null
let aiCalls = 0, checkAuth = ''
let settles: { headers: Record<string, string>; body: any }[] = []
let records: any[] = []
let batchReq: any = null
let geminiFails = false
const usage = { input_tokens: 10_000, output_tokens: 2_000 }
const good = () => ({ model: 'claude-sonnet-5', content: [{ type: 'text', text: '{"ref":""}' }], stop_reason: 'end_turn', usage })
const answer = { model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 20_000, output_tokens: 1_000 }, content: [{ type: 'text', text: JSON.stringify({ suggestions: [] }) }] }
globalThis.fetch = (async (url: string, init: any = {}) => {
  const u = String(url)
  if (u.includes('/rest/v1/rpc/ai_check')) { checkAuth = init.headers.authorization; return new Response(JSON.stringify(check.body), { status: check.status }) }
  if (u.includes('/rest/v1/rpc/ai_settle')) { settles.push({ headers: init.headers, body: JSON.parse(init.body) }); return new Response(null, { status: 204 }) }
  if (u.includes('/rest/v1/rpc/ai_record')) { records.push({ headers: init.headers, body: JSON.parse(init.body) }); return new Response(null, { status: 204 }) }
  if (u.includes('/rest/v1/rpc/ai_spend') || u.includes('/rest/v1/rpc/use_ai')) throw new Error('the old routes must not be used')
  if (u.includes('/storage/v1/object/photos/')) return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/wav' } })
  if (u.includes('generativelanguage') && geminiFails) return new Response(JSON.stringify({ error: { message: 'down' } }), { status: 500 })
  if (u.includes('generativelanguage')) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Number four front is painted.' }] } }], usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 200 } }), { status: 200 })
  if (u.endsWith('/v1/messages/batches')) { aiCalls++; batchReq = JSON.parse(init.body); return claude === 'throw' ? Promise.reject(new Error('offline')) : new Response(JSON.stringify(claude.body), { status: claude.status }) }
  if (u.endsWith('/v1/messages/batches/msgbatch_abc123')) return new Response(JSON.stringify({ processing_status: batchStatus }), { status: 200 })
  if (u.endsWith('/v1/messages/batches/msgbatch_abc123/results')) return new Response(JSON.stringify({ custom_id: batchReq?.requests?.[0]?.custom_id ?? 'site-c1_77_200', result: batchResult }), { status: 200 })
  aiCalls++
  if (claude === 'throw') throw new Error('offline')
  return new Response(JSON.stringify(claude.body), { status: claude.status })
}) as typeof fetch

const call = async (h: any, body: unknown, token: string | undefined = 'usertok') => {
  const out = { status: 0, json: null as any }
  const res = { status(s: number) { out.status = s; return res }, json(j: unknown) { out.json = j; return res } }
  await h({ method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body } as never, res as never)
  return out
}
const doc = { kind: 'text', text: 'CODE QTY RATE' }
const reset = () => { aiCalls = 0; settles = []; records = []; batchReq = null }

// ---- fail closed
claude = { status: 200, body: good() }
for (const [status, body] of [[404, { code: 'PGRST202', message: 'Could not find the function' }], [500, { message: 'boom' }]] as const) {
  reset(); check = { status, body }
  const r = await call(boq, doc)
  ok(r.status === 503 && aiCalls === 0 && settles.length === 0, `ai_check answers ${status}: no AI request is made`)
}
check = { status: 200, body: { company: 'c1', plan: 'pilot', lane: 'normal', hold: 77 } }

// ---- no server key: nothing runs unmetered
{
  const saved = process.env.SUPABASE_SECRET_KEY; delete process.env.SUPABASE_SECRET_KEY
  reset()
  const r = await call(boq, doc)
  ok(r.status === 503 && /AI is switched off until setup is finished/.test(r.json.error) && aiCalls === 0 && !checkAuth.includes('sb_secret'), 'no SUPABASE_SECRET_KEY: refused 503, the AI is never called')
  const c = await aiCheck('usertok', 'collect')
  ok(!c.ok && c.status === 503, 'the same for collecting a read')
  process.env.SUPABASE_SECRET_KEY = saved
}

// ---- reservation with the user's token, settlement with the server key
reset()
let r = await call(boq, doc)
ok(r.status === 200 && checkAuth === 'Bearer usertok', 'the check runs as the signed-in user')
// 10,000 in + 2,000 out on Sonnet = 3.2 credits
ok(settles.length === 1 && settles[0].body.p_hold === 77 && Math.abs(settles[0].body.p_credits - 3.2) < 0.001 && settles[0].body.p_model === 'claude-sonnet-5', 'a good read settles its hold at the real cost')
ok(settles[0].headers.apikey === 'sb_secret_test' && settles[0].headers.authorization === undefined && !JSON.stringify(settles[0].headers).includes('usertok'), 'settle sends the server key on apikey only (a secret key isn’t a JWT), never the user’s token')
ok(settles[0].body.p_ref == null, 'a one-shot read settles with no ref')

// ---- every failure settles at 0
reset(); claude = { status: 500, body: { error: { message: 'overloaded' } } }
r = await call(boq, doc)
ok(r.status === 502 && settles.length === 1 && settles[0].body.p_hold === 77 && settles[0].body.p_credits === 0 && settles[0].body.p_ref == null, 'an AI error settles the hold at 0')
reset(); claude = 'throw'
r = await call(vo, { kind: 'pdf', data: 'JVBER' })
ok(r.status === 502 && settles.length === 1 && settles[0].body.p_credits === 0, 'a network failure settles the hold at 0')
reset(); claude = { status: 200, body: { ...good(), content: [{ type: 'text', text: 'x' }], stop_reason: 'max_tokens' } }
r = await call(boq, doc)
ok(settles.length === 1 && settles[0].body.p_hold === 77, 'a read that came back cut short still settles its hold')
claude = { status: 200, body: good() }

// ---- an allowance read must come with a hold: the old database (no holds) runs nothing
for (const kind of ['site', 'pack', 'boq', 'vo', 'ask_doc', 'media']) {
  check = { status: 200, body: { company: 'c1', plan: 'pilot', lane: 'normal' } }
  const x = await aiCheck('usertok', kind)
  ok(!x.ok && x.status === 503 && /database update is run/.test(x.error), `${kind} with no hold: refused`)
}
check = { status: 200, body: { company: 'c1', plan: 'pilot', lane: 'normal' } }
ok((await aiCheck('usertok', 'ask')).ok && (await aiCheck('usertok', 'collect')).ok, 'ask and collect need no hold')
check = { status: 200, body: { company: 'c1', plan: 'pilot', lane: 'normal', hold: 77 } }

// ---- unusable answers that used tokens are still paid for at their real usage
for (const [why, reply] of [['a refusal', { ...good(), stop_reason: 'refusal', content: [] }], ['a cut-short answer', { ...good(), stop_reason: 'max_tokens' }], ['an answer that isn’t JSON', { ...good(), content: [{ type: 'text', text: 'not json' }] }]] as const) {
  reset(); claude = { status: 200, body: reply }
  const x = await call(pack, { docs: [{ name: 'pci.pdf', text: 'x'.repeat(100) }], scope: '' })
  ok(x.status === 502 && settles.length === 1 && settles[0].body.p_hold === 77 && settles[0].body.p_credits > 0 && settles[0].body.p_ref == null, `read-pack, ${why}: settles at the tokens used`)
}
reset(); claude = { status: 200, body: { ...answer, stop_reason: 'refusal', content: [] } }
process.env.SITE_READ_NOW = '1'
r = await call(read, { companyId: 'c1', items: [{ key: 'M1', kind: 'voice', mediaId: 'v1', date: '2026-10-17' }], lines: [], vos: [] })
delete process.env.SITE_READ_NOW
ok(r.status === 502 && settles.length === 1 && Math.abs(settles[0].body.p_credits - 8.2) < 0.001, 'read-site at once, declined: real usage plus transcription')
claude = { status: 200, body: good() }

// ---- no hold (fair-use kinds): nothing to settle
reset()
await settle(null, 'm', 5)
ok(settles.length === 0, 'settle with no hold does nothing')
await record('c1', 'ask', 'claude-haiku-5-5', 0.4)
ok(records.length === 1 && records[0].body.p_company === 'c1' && records[0].body.p_kind === 'ask' && records[0].headers.apikey === 'sb_secret_test', 'record writes an ask cost with the server key')

// ---- messages
const says = async (e: unknown, re: RegExp, status: number, m: string) => { check = { status: 400, body: e }; reset(); const x = await call(boq, doc); ok(x.status === status && re.test(x.json.error) && aiCalls === 0, m) }
await says({ code: 'P0001', message: 'ai_plan', hint: 'none' }, /^AI reading switches on when you join as a founder or choose a plan\. Everything else works as normal\.$/, 403, 'plan none: the founder message, exactly')
await says({ code: 'P0001', message: 'ai_daily_reads', hint: '40' }, /^That's the most AI reading for one day\. It starts again at midnight\.$/, 429, 'daily reads: the midnight message, exactly')
await says({ code: 'P0001', message: 'ai_plan', hint: 'mercury' }, /isn’t on your plan/, 403, 'a plan without this AI: still says so')
check = { status: 200, body: { company: 'c1', plan: 'pilot', lane: 'normal', hold: 77 } }
const g = await guard({ headers: { authorization: 'Bearer t' }, body: {} } as never, { status() { return this }, json() { return this } } as never, 'boq') as any
ok(g.hold === 77 && g.company === 'c1', 'guard hands back the hold')

// ---- read-site: the hold travels in the batch, collect settles it
const body = { companyId: 'c1', items: [{ key: 'M1', kind: 'voice', mediaId: 'v1', date: '2026-10-17' }], lines: [{ key: 'L1', text: 'Paint', claimed: false }], vos: [] }
reset(); claude = { status: 200, body: { id: 'msgbatch_abc123' } }
r = await call(read, body)
const cid = batchReq?.requests?.[0]?.custom_id as string
ok(r.status === 200 && r.json.pending === 'msgbatch_abc123' && /^site-c1_77_/.test(cid) && cid.length <= 64 && /^[A-Za-z0-9_-]+$/.test(cid), 'the batch request carries the firm and the hold in its custom_id')
ok(settles.length === 0, 'a batch sent is not settled yet: its hold stays until collected')
batchStatus = 'ended'; batchResult = { type: 'succeeded', message: answer }
reset2()
function reset2() { settles = []; records = [] }
r = await call(read, { collect: 'msgbatch_abc123' })
// Opus at half price 4 credits + Gemini 2,000 in/200 out = 0.2
ok(r.status === 200 && settles.length === 1 && settles[0].body.p_hold === 77 && settles[0].body.p_ref === 'msgbatch_abc123' && Math.abs(settles[0].body.p_credits - 4.2) < 0.001, 'collect settles the hold with the batch id, Claude and transcription together')
ok(settles[0].headers.apikey === 'sb_secret_test', 'collect settles with the server key')
for (const res of [{ type: 'expired' }, { type: 'errored' }, { type: 'canceled' }]) {
  reset2(); batchResult = res
  r = await call(read, { collect: 'msgbatch_abc123' })
  ok(r.json.again === true && settles.length === 1 && settles[0].body.p_hold === 77 && Math.abs(settles[0].body.p_credits - 0.2) < 0.001 && settles[0].body.p_ref == null, `a batch that ${res.type}: only the transcription is charged, with no ref`)
}
// a batch with no transcription settles at exactly 0
reset2(); batchReq = { requests: [{ custom_id: 'site-c1_77_0' }] }; batchResult = { type: 'expired' }
r = await call(read, { collect: 'msgbatch_abc123' })
ok(settles.length === 1 && settles[0].body.p_credits === 0 && settles[0].body.p_ref == null, 'an expired batch with nothing transcribed: settled at 0')
// a read the reader couldn't use is not charged for Claude
reset2(); batchReq = { requests: [{ custom_id: 'site-c1_77_0' }] }; batchResult = { type: 'succeeded', message: { ...answer, stop_reason: 'refusal', content: [] } }
r = await call(read, { collect: 'msgbatch_abc123' })
ok(/declined/.test(r.json.error) && settles.length === 1 && Math.abs(settles[0].body.p_credits - 4) < 0.001 && settles[0].body.p_ref === 'msgbatch_abc123', 'a declined batch that ran is still paid for at its real usage, once per batch')
// someone else's batch settles nothing
reset2(); batchReq = { requests: [{ custom_id: 'site-c9_77_0' }] }; batchResult = { type: 'succeeded', message: answer }
r = await call(read, { collect: 'msgbatch_abc123' })
ok(r.status === 404 && settles.length === 0, 'another firm’s batch: refused, nothing settled')

// ---- read-site: Claude's submit fails after the transcription was paid for: the transcription is charged, nothing else
reset(); claude = { status: 500, body: { error: { message: 'down' } } }
r = await call(read, body)
ok(r.status === 502 && settles.length === 1 && settles[0].body.p_hold === 77 && Math.abs(settles[0].body.p_credits - 0.2) < 0.001 && settles[0].body.p_ref == null, 'batch refused after transcribing: the hold settles at the transcription cost only')
reset(); claude = 'throw'
r = await call(read, body)
ok(settles.length === 1 && Math.abs(settles[0].body.p_credits - 0.2) < 0.001, 'batch submit fails to connect: same')

// ---- read-site at once (SITE_READ_NOW): one settle with both
process.env.SITE_READ_NOW = '1'
reset(); claude = { status: 200, body: answer }
r = await call(read, body)
// full-price Opus 8 credits + 0.2
ok(r.status === 200 && settles.length === 1 && settles[0].body.p_hold === 77 && Math.abs(settles[0].body.p_credits - 8.2) < 0.001, 'read at once: one settle, Claude plus transcription')
reset(); claude = { status: 500, body: { error: { message: 'down' } } }
r = await call(read, body)
ok(r.status === 502 && settles.length === 1 && Math.abs(settles[0].body.p_credits - 0.2) < 0.001, 'read at once and the AI fails: transcription only')
delete process.env.SITE_READ_NOW

// ---- Claude's connector: a voice note reserves 'media' and settles it, failed or not
{
  const ctx = { token: 'usertok', companyId: 'c1' } as never
  const entry = { id: 'd1', type: 'voice', date: '2026-10-17', mediaId: 'v1' } as never
  reset(); check = { status: 200, body: { company: 'c1', plan: 'pilot', lane: 'normal', hold: 55 } }
  await siteMedia(ctx, [entry], ['d1'])
  ok(settles.length === 1 && settles[0].body.p_hold === 55 && Math.abs(settles[0].body.p_credits - 0.2) < 0.001 && settles[0].headers.apikey === 'sb_secret_test', 'a voice note through the connector settles its hold at the transcription cost')
  reset(); geminiFails = true
  await siteMedia(ctx, [entry], ['d1'])
  ok(settles.length === 1 && settles[0].body.p_hold === 55 && settles[0].body.p_credits === 0, 'and at 0 when the transcription fails')
  geminiFails = false
  reset(); check = { status: 400, body: { code: 'P0001', message: 'ai_plan', hint: 'none' } }
  const out = await siteMedia(ctx, [entry], ['d1']) as { text?: string }[]
  ok(settles.length === 0 && /founder or choose a plan/.test(out[0].text ?? ''), 'plan none: nothing transcribed, nothing to settle, and it says why')
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
