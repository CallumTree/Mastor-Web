/**
 * Alert words: every alert is a short trade term (fits one line) plus one plain-English sentence in `info` that says
 * what it means and what to do, for someone who doesn't know the jargon. Every branch of jobAlerts is triggered here.
 */
import { jobAlerts, type JobAlert } from '../src/lib/alerts'
import { askChanges, markAgreed } from '../src/lib/valuation'
import { money, ukDate } from '../src/lib/format'
import type { DiaryEntry, Job, ScopeItem, Valuation, Variation, WorkOrder } from '../src/lib/types'
let pass = 0, fail = 0
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m) }

const DAY = 86_400_000
const at = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime() }
const job = (p: Partial<Job> = {}): Job => ({ id: 'j', name: 'No. 18', client: 'Example Council', address: '', contractRef: '', poNumber: 'P1', contractValue: 0, uplift1: 0, uplift2: 0, workType: 'PPR', status: 'Active', photoId: null, createdAt: at('2026-08-01'), ...p })
const line = (id: string, rate: number, valuationId: string | null = null, orderId?: string): ScopeItem => ({ id, jobId: 'j', code: '', description: 'Kitchen', room: '', qty: 1, unit: 'nr', rate, valuationId, order: 1, createdAt: 0, ...(orderId ? { orderId } : {}) })
const val = (id: string, number: number, p: Partial<Valuation> = {}): Valuation => ({ id, jobId: 'j', number, status: 'Issued', createdAt: 0, issuedAt: null, ...p })
const vo = (number: number, p: Partial<Variation> = {}): Variation => ({ id: 'o' + number, jobId: 'j', number, description: '', room: '', qty: 2, unit: 'm', rate: 50, code: '', reason: '', clientRef: '', status: 'Identified', photoIds: [], dateRaised: 0, valuationId: null, ...p })
const todo = (date: string, note: string): DiaryEntry => ({ id: 't' + date, jobId: 'j', date, type: 'todo', note, labour: null, weather: '', mediaId: null, originalMediaId: null, room: '', voId: null, createdAt: 1 })
const site = (date: string): DiaryEntry => ({ id: 'd' + date, jobId: 'j', date, type: 'day', note: '', labour: 3, weather: 'Dry', mediaId: null, originalMediaId: null, room: '', voId: null, createdAt: 1 })
const order = (id: string, p: Partial<WorkOrder> = {}): WorkOrder => ({ id, jobId: 'j', ref: 'WO' + id, address: '1 High St', priority: 'Routine', raisedAt: 0, dueAt: null, status: 'open', completedAt: null, note: '', beforeIds: [], afterIds: [], ...p } as WorkOrder)

const all: JobAlert[] = []
const run = (j: Job, scope: ScopeItem[], vos: Variation[], vals: Valuation[], orders: WorkOrder[], today: string, diary: DiaryEntry[] = []) => {
  const a = jobAlerts(j, scope, vos, vals, orders, at(today), diary).alerts
  all.push(...a)
  return a
}
const find = (as: JobAlert[], text: string) => as.find(a => a.text === text)

// 1 · the messy job, 20 Nov: no PO number, BoQ over the PO, VAL I unpaid, VAL II open and late, VOs in every state, a late to-do
const s1 = [line('a', 500, 'v1'), line('b', 1200, 'v2')]
const v1 = val('v1', 1, { issuedAt: at('2026-09-01') })   // before the review step: terms run from issue → due 1 Oct
const v2 = val('v2', 2, { status: 'Open' })
const vos1 = [vo(1, { rate: null, qty: null }), vo(2, { submittedAt: at('2026-11-05') }), vo(3)]
const a1 = run(job({ poNumber: '', contractValue: 1000 }), s1, vos1, [v1, v2], [], '2026-11-20', [todo('2026-11-10', 'Order skip')])
ok(find(a1, 'No PO')?.info === "No order number from the council yet. They won't pay an invoice without it, so add it before the next claim.", 'No PO: says what it means and what to do')
ok(find(a1, 'BoQ over PO')?.info === `The priced work list (BoQ) comes to ${money(1700)} with uplifts, but the council's order (PO) is ${money(1000)}. Ask them to raise the order, or accept the gap.`, 'BoQ over PO: both figures, and the way out')
ok(find(a1, 'BoQ over PO')?.hint.includes(money(700)) === true, 'BoQ over PO: the £ difference stays in the hint')
ok(find(a1, 'Valuation late')?.info === `Nothing claimed since ${ukDate(at('2026-09-01'))}, and this month's claim should have gone in by ${ukDate(at('2026-10-07'))}: VAL II already has 1 line worth ${money(1200)} ticked in, so check it and send it to the client now.`, 'Valuation late: last claim, the missed deadline in the past, and what is already ticked in to send')
ok(find(a1, 'VAL I payment overdue')?.info.includes(money(500)) === true, 'Payment overdue: which valuation and how much')
ok(find(a1, 'VO waiting 15 days')?.info.startsWith('A variation (extra work outside the original order) was sent to the client 15 days ago') === true, 'VO waiting: says how long, and what a VO is')
ok(!!find(a1, '1 VO not sent') && !!find(a1, '1 VO unpriced') && !!find(a1, '1 VO not measured'), 'VOs not sent / unpriced / not measured')
ok(!!find(a1, '1 to-do late') && find(a1, '1 to-do late')?.hint.includes('Order skip') === true, 'late to-do')

// 2 · BoQ under the PO; and an accepted gap that has since changed
const a2 = run(job({ contractValue: 2000 }), [line('a', 1000)], [], [], [], '2026-08-10')
ok(!!find(a2, 'BoQ under PO') && find(a2, 'BoQ under PO')?.info.includes(money(2000)) === true, 'BoQ under PO')
const a2b = run(job({ contractValue: 2000, poGapAccepted: { diff: -500, note: '', at: at('2026-08-02') } }), [line('a', 1000)], [], [], [], '2026-08-10')
ok(!!find(a2b, 'PO gap changed'), 'accepted gap that changed')

// 3 · the client's review and payment
const sentOn = (k: string, n = 1) => val('v' + n, n, { issuedAt: at(k), review: { sentAt: at(k), rounds: 1 } })
const s3 = [line('a', 1000, 'v1')]
ok(!!find(run(job(), s3, [], [askChanges(sentOn('2026-11-03'), 'Wet room', at('2026-11-05'))], [], '2026-11-06'), 'VAL I changes asked'), 'changes asked')
ok(find(run(job(), s3, [], [sentOn('2026-10-20')], [], '2026-11-06'), 'VAL I waiting 17 days')?.kind === 'stop', 'review late')
ok(find(run(job(), s3, [], [sentOn('2026-10-29')], [], '2026-11-06'), 'VAL I waiting 8 days')?.kind === 'warn', 'review due')
const agreed = markAgreed(sentOn('2026-11-03'), at('2026-11-05'))
ok(find(run(job(), s3, [], [agreed], [], '2026-11-06'), 'VAL I agreed — invoice it')?.info.includes(money(1000)) === true, 'agreed: invoice it')
const invoiced = { ...agreed, invoiceNumber: 'TS-1', invoiceDate: at('2026-10-10') }
ok(!!find(run(job(), s3, [], [invoiced], [], '2026-11-06'), 'VAL I payment due soon'), 'payment due soon')

// 4 · the valuation week
const paid = val('v1', 1, { issuedAt: at('2026-10-03'), review: { sentAt: at('2026-10-03'), rounds: 1, agreedAt: at('2026-10-04') }, invoiceNumber: 'TS-1', invoiceDate: at('2026-10-05'), paidAt: at('2026-10-20'), paidAmount: 1200 })   // £1,000 + VAT
const s4 = [line('a', 1000, 'v1'), line('b', 400, 'v2')]
const open = val('v2', 2, { status: 'Open' })
ok(find(run(job(), s4, [], [paid, open], [], '2026-11-03'), 'VAL II ready to send')?.info.includes(money(400)) === true, 'valuation week, lines ticked in')
ok(!!find(run(job({ status: 'Complete' }), s4, [], [paid, open], [], '2026-11-20'), 'VAL II ready'), 'finished job: ready whenever')
const s4b = [line('a', 1000, 'v1'), line('b', 400)]
ok(!!find(run(job(), s4b, [], [paid], [], '2026-11-03', [site('2026-10-15')]), 'Valuation week'), 'valuation week, nothing ticked in')
ok(find(run(job(), s4b, [], [paid], [], '2026-11-20', [site('2026-10-15')]), 'Valuation late')?.info.includes('nothing is ticked in for VAL II') === true, 'valuation late, nothing ticked in')

// two unpaid valuations on one job: each alert names its own
const two = run(job(), [line('a', 500, 'v1'), line('b', 300, 'v2')], [], [val('v1', 1, { issuedAt: at('2026-09-01') }), val('v2', 2, { issuedAt: at('2026-09-10') })], [], '2026-11-20')
  .filter(a => a.text.endsWith('payment overdue')).map(a => a.text)
ok(two.length === 2 && two[0] !== two[1] && two.includes('VAL I payment overdue') && two.includes('VAL II payment overdue'), 'two overdue valuations read differently')

// 5 · orders jobs and empty jobs
const oj = job({ kind: 'orders' })
const os = [order('1', { dueAt: at('2026-11-01') }), order('2', { status: 'complete', completedAt: at('2026-11-02') })]
const a5 = run(oj, [line('x', 100, null, '2')], [], [], os, '2026-11-10')
ok(!!find(a5, '1 order overdue') && !!find(a5, '1 order needs photos') && !!find(a5, '1 order not claimed'), 'orders: overdue, photos, not claimed')
ok(!!find(run(oj, [], [], [], [], '2026-11-10'), 'No orders yet'), 'no orders yet')
ok(!!find(run(job(), [], [], [], [], '2026-08-10'), 'No scope yet'), 'no scope yet')

// every alert: a short term that fits, and one plain sentence
const lateOnes = all.filter(a => a.text === 'Valuation late')
ok(lateOnes.length >= 2 && lateOnes.every(a => a.info.includes('should have gone in by') && !a.info.includes('goes in by')), 'a late valuation says the deadline in the past')
const bad = all.filter(a => !(typeof a.info === 'string' && a.info.length > 20 && a.info.endsWith('.') && a.text.length <= 28 && a.info !== a.text))
ok(all.length >= 24 && bad.length === 0, `every alert (${all.length}) has a short term and a sentence${bad.length ? ' — not: ' + bad.map(a => a.text).join(', ') : ''}`)
ok(!all.some(a => /^(PO|BoQ|VO|VAL|SoR)$/.test(a.text)), 'no alert is a bare abbreviation')
const texts = new Set(all.map(a => a.text))
console.log('  terms: ' + [...texts].join(' | '))

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
