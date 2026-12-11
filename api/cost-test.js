/**
 * POST /api/cost-test — admin-only, switched off unless Vercel env COST_TEST=1. Measures what each AI job really costs on each
 * model, and how well each reads site captures, so plan prices and caps are set from real numbers.
 * Body: { docs?: [{ kind: 'pack'|'boq'|'vo', name, base64 }], models: ['claude-opus-5-5', 'claude-sonnet-5-5'] }
 * Returns: { rows: [{ job, model, inTokens, outTokens, pence, score?, error? }] }
 *  - site: the committed fixture's 8 captures read in one go, as read-site reads a day. Run at once here, but costed at batch price
 *    (production uses batch). Scored against the expected answers.
 *  - pack / boq / vo: each uploaded PDF read with that reader's own prompt, at full price. Nothing is stored.
 *  - clerk and transcription: worked out from typical sizes, not run.
 * Writes nothing to any company's records and nothing to the AI ledger.
 */
import { anthropicKey, envKey, bearer, MAX_BODY_CHARS, CLERK_MODEL } from './_guard.js'
import { isAdmin } from './_admin.js'
import { claudeCredits, geminiCredits } from './_cost.js'
import { SYSTEM as SITE_SYSTEM, SCHEMA as SITE_SCHEMA, GEMINI_MODEL, captureHead, transcriptBlock, scopeBlock } from './read-site.js'
import { PROMPT as PACK_PROMPT, SCHEMA as PACK_SCHEMA } from './read-pack.js'
import { PROMPT as BOQ_PROMPT } from './parse-boq.js'
import { PROMPT as VO_PROMPT } from './parse-vo.js'
import fixture from '../tests/cost-fixtures/site.json' with { type: 'json' }

export const config = { maxDuration: 300 }

const ANTHROPIC = 'https://api.anthropic.com/v1/messages'
/** What a Clerk question and a minute of voice note typically weigh. */
const CLERK_IN = 3000, CLERK_OUT = 400, AUDIO_TOKENS_PER_SEC = 32, CLIP_SECONDS = 60

/**
 * How well a site read did against the answers. A complete on a line that must not be completed is a false complete: the
 * costly error, because a person claims money on it. Notes are ignored. Repeats count once.
 * expected: [{ key (capture), complete: [line keys], vo: number, mustNotComplete: [line keys] }]
 * suggestions: [{ item (capture key), kind, lines }]
 */
export function scoreSite(expected, suggestions) {
  let falseCompletes = 0, found = 0, total = 0
  for (const e of expected || []) {
    total += e.complete.length + e.vo
    const mine = (suggestions || []).filter(s => s.item === e.key)
    const done = new Set(mine.filter(s => s.kind === 'complete').flatMap(s => s.lines || []))
    falseCompletes += e.mustNotComplete.filter(l => done.has(l)).length
    found += e.complete.filter(l => done.has(l)).length
    found += Math.min(e.vo, mine.filter(s => s.kind === 'vo').length)
  }
  return { falseCompletes, found, expected: total }
}

const usage = u => ({ inTokens: (u?.input_tokens || 0) + (u?.cache_creation_input_tokens || 0) + (u?.cache_read_input_tokens || 0), outTokens: u?.output_tokens || 0 })
const text = m => (m.content || []).filter(b => b.type === 'text').map(b => b.text).join('')

async function messages(key, params) {
  const r = await fetch(ANTHROPIC, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(params) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d?.error?.message || `AI request failed (${r.status})`)
  return d
}

async function siteRow(key, model) {
  const captures = fixture.captures.map(c => ({ key: c.key, kind: 'voice', date: '2026-12-01', note: '' }))
  const content = [
    ...fixture.captures.map((c, i) => ({ type: 'text', text: transcriptBlock(captures[i], c.transcript) })),
    scopeBlock(fixture.scope, []),
  ]
  const m = await messages(key, { model, max_tokens: 16000, output_config: { effort: 'high', format: { type: 'json_schema', schema: SITE_SCHEMA } }, system: SITE_SYSTEM, messages: [{ role: 'user', content }] })
  let suggestions = [], error
  try { suggestions = JSON.parse(text(m)).suggestions || [] } catch { error = m.stop_reason === 'max_tokens' ? 'Ran out of room before finishing.' : 'The answer couldn’t be read.' }
  const expected = fixture.captures.map(c => ({ key: c.key, ...c.expected }))
  return { job: 'site', model: m.model || model, ...usage(m.usage), pence: claudeCredits(m.model || model, m.usage, { batch: true }), score: scoreSite(expected, suggestions), ...(error ? { error } : {}) }
}

async function docRow(key, model, doc) {
  const file = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: doc.base64 } }
  let params
  if (doc.kind === 'pack') {
    const scope = fixture.scope.map(l => l.text).join('\n')
    params = { model, max_tokens: 16000, output_config: { effort: 'high', format: { type: 'json_schema', schema: PACK_SCHEMA } }, system: PACK_PROMPT,
      messages: [{ role: 'user', content: [file, { type: 'text', text: `<scope>\n${scope}\n</scope>\n\nRead the documents above and return the facts and extras.` }] }] }
  } else if (doc.kind === 'boq') {
    params = { model, max_tokens: 32000, messages: [{ role: 'user', content: [file, { type: 'text', text: BOQ_PROMPT }] }] }
  } else {
    params = { model, max_tokens: 4000, messages: [{ role: 'user', content: [file, { type: 'text', text: VO_PROMPT }] }] }
  }
  const m = await messages(key, params)
  return { job: `${doc.kind}: ${doc.name}`, model: m.model || model, ...usage(m.usage), pence: claudeCredits(m.model || model, m.usage) }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
  if (process.env.COST_TEST !== '1') return res.status(404).json({ error: 'Not found.' })
  if (!(await isAdmin(bearer(req)))) return res.status(403).json({ error: 'Only Mastor’s admin can run the cost test.' })
  const key = anthropicKey()
  if (!key) return res.status(503).json({ error: 'AI is not set up yet — add ANTHROPIC_API_KEY in Vercel, then redeploy.' })
  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
  if ((typeof req.body === 'string' ? req.body.length : JSON.stringify(req.body ?? '').length) > MAX_BODY_CHARS) return res.status(413).json({ error: 'Those files are too big together — attach smaller copies, or run them in two goes (under 3MB in all).' })
  const models = [...new Set(Array.isArray(body?.models) ? body.models.map(String) : [])]
  if (!models.length || models.some(m => !/^claude-[a-z0-9.-]+$/.test(m))) return res.status(400).json({ error: 'Choose at least one Claude model.' })
  const docs = (Array.isArray(body?.docs) ? body.docs : []).filter(d => d && ['pack', 'boq', 'vo'].includes(d.kind) && d.base64)

  const jobs = models.flatMap(model => [{ job: 'site', model, run: () => siteRow(key, model) }, ...docs.map(d => ({ job: `${d.kind}: ${d.name}`, model, run: () => docRow(key, model, d) }))])
  const rows = await Promise.all(jobs.map(async j => { try { return await j.run() } catch (e) { return { job: j.job, model: j.model, inTokens: 0, outTokens: 0, pence: 0, error: e?.message || 'Failed.' } } }))
  rows.push({ job: 'clerk', model: CLERK_MODEL, inTokens: CLERK_IN, outTokens: CLERK_OUT, pence: claudeCredits(CLERK_MODEL, { input_tokens: CLERK_IN, output_tokens: CLERK_OUT }) })
  const audio = AUDIO_TOKENS_PER_SEC * CLIP_SECONDS
  rows.push({ job: 'transcription', model: GEMINI_MODEL, inTokens: audio, outTokens: 0, pence: geminiCredits({ promptTokenCount: audio }) })
  return res.status(200).json({ rows })
}
