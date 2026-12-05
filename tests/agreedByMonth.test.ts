import { agreedByMonth } from '../src/lib/agreedByMonth'
import { portfolio } from '../src/lib/portfolio'
import type { Job, ScopeItem, Valuation } from '../src/lib/types'
let pass = 0, fail = 0
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m) }
const job: Job = { id: 'A', name: 'A', client: '', address: '', contractRef: '', poNumber: 'P', contractValue: 0, uplift1: 0, uplift2: 0, workType: 'PPR', status: 'Active', photoId: null, createdAt: 0 }
const s = (id: string, qty: number, rate: number, valuationId: string): ScopeItem => ({ id, jobId: 'A', code: '', description: '', room: 'K', qty, unit: 'nr', rate, valuationId, order: 1, createdAt: 0 })
const at = (y: number, m: number, d: number) => new Date(y, m, d, 12).getTime()
const scope = [s('1', 1, 1000, 'v1'), s('2', 1, 2500.5, 'v2'), s('3', 1, 700, 'v3'), s('4', 1, 90, 'v4')]
const vals: Valuation[] = [
  { id: 'v1', jobId: 'A', number: 1, status: 'Issued', createdAt: 0, issuedAt: at(2026, 11, 2), review: { sentAt: 0, rounds: 1, agreedAt: at(2026, 11, 8) } },
  { id: 'v2', jobId: 'A', number: 2, status: 'Issued', createdAt: 0, issuedAt: at(2027, 0, 3), review: { sentAt: 0, rounds: 1, agreedAt: at(2027, 0, 9) } },
  { id: 'v3', jobId: 'A', number: 3, status: 'Issued', createdAt: 0, issuedAt: at(2027, 0, 10), review: { sentAt: 0, rounds: 1 } },   // issued, not agreed
  { id: 'v4', jobId: 'A', number: 4, status: 'Open', createdAt: 0, issuedAt: null },
]
const r = agreedByMonth([job], scope, [], vals, 3, new Date(2027, 0, 15))
ok(JSON.stringify(r) === JSON.stringify([{ month: '2026-11', agreed: 0 }, { month: '2026-12', agreed: 1000 }, { month: '2027-01', agreed: 2500.5 }]), `window Nov→Jan, only agreed ones — got ${JSON.stringify(r)}`)
const old: Valuation = { id: 'v5', jobId: 'A', number: 5, status: 'Issued', createdAt: 0, issuedAt: at(2026, 11, 20), invoiceNumber: 'INV1', invoiceDate: at(2027, 0, 5) }   // pre-review: counts when invoiced, as the year tile does
const all = [...vals, old], sc = [...scope, s('5', 1, 50, 'v5')]
const r2 = agreedByMonth([job], sc, [], all, 3, new Date(2027, 0, 15))
ok(r2[1].agreed === 1000 && r2[2].agreed === 2550.5, 'an invoiced valuation with no review counts in its invoice month')
// agreed in December, invoiced in January: the month it was agreed, in the chart and in the tile
const dj: Valuation = { id: 'v6', jobId: 'A', number: 6, status: 'Issued', createdAt: 0, issuedAt: at(2026, 11, 3), review: { sentAt: 0, rounds: 1, agreedAt: at(2026, 11, 28) }, invoiceNumber: 'INV2', invoiceDate: at(2027, 0, 4) }
const all2 = [...all, dj], sc2 = [...sc, s('6', 1, 10, 'v6')]
const now = new Date(2027, 0, 15), r3 = agreedByMonth([job], sc2, [], all2, 3, now)
ok(r3[1].agreed === 1010, 'agreed in Dec, invoiced in Jan: counts in Dec')
const thisYear = r3.filter(m => m.month.startsWith('2027')).reduce((t, m) => t + m.agreed, 0)
ok(Math.abs(thisYear - portfolio([job], sc2, [], all2, now).certifiedThisYear) < 0.005, 'this year’s bars add up exactly to certifiedThisYear')
ok(agreedByMonth([job], scope, [], vals, 2, new Date(2027, 0, 15)).length === 2, 'window length follows months')
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
