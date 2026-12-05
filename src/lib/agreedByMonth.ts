/** Money agreed per month across jobs: the office chart's data. Pure. */
import type { Job, ScopeItem, Valuation, Variation } from './types'
import { pennies, isCertified, valTotals } from './valuation'
import { certifiedAt } from './portfolio'

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

/**
 * Gross agreed per month, oldest first, for the `months` months ending with `now`'s (every month present, zero if none).
 * Same inclusion and month as portfolio()'s certified-this-year (isCertified, certifiedAt), so the chart's bars for this year add up to that tile.
 */
export function agreedByMonth(jobs: Job[], scope: ScopeItem[], vos: Variation[], vals: Valuation[], months = 12, now = new Date()): { month: string; agreed: number }[] {
  const out = Array.from({ length: months }, (_, i) => ({ month: key(new Date(now.getFullYear(), now.getMonth() - (months - 1 - i), 1)), agreed: 0 }))
  for (const v of vals) {
    if (!isCertified(v)) continue
    const at = certifiedAt(v)
    const job = jobs.find(j => j.id === v.jobId)
    if (!at || !job) continue
    const slot = out.find(m => m.month === key(new Date(at)))
    if (slot) slot.agreed = pennies(slot.agreed + valTotals(job, v.id, scope, vos).gross)
  }
  return out
}
