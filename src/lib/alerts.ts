/**
 * "Action needed" on a job: what is wrong, what is owed and what to do next. Pure, so the job home screen
 * and the Claude connector say exactly the same thing.
 */
import type { DiaryEntry, Job, ScopeItem, Valuation, Variation, WorkOrder } from './types'
import { money, ukDate } from './format'
import { amending, lineValue, pennies, reviewStage, upliftAmounts, valRef, valTotals } from './valuation'
import { dueAt, valCourt, voCourt, VO_CHASE_AMBER } from './chase'
import { lastText, siteDaysSince, valRhythm, weekText } from './rhythm'
import { dayKey, fromKey } from './dates'

/** stop = red (overdue or missing) · warn = yellow (needs doing) · do = the next step */
export type AlertKind = 'stop' | 'warn' | 'do'
/** Where the alert is dealt with in the app. */
export type AlertPlace = 'gap' | 'setup' | 'vals' | 'vos' | 'scope' | 'diary'
/**
 * `text` is the short trade term a builder knows on sight ("No PO", "BoQ over PO"); `info` is one plain-English
 * sentence for anyone who doesn't — what it means and what to do (the app's (i), and what Claude reads);
 * `hint` is the next step with its figures. `deadline` alerts also go on the week across all jobs (office only):
 * money overdue, a review or VO late with the client, the valuation week.
 */
/** Where each kind of alert is dealt with in the job (its tab). */
export const ALERT_TAB: Record<AlertPlace, string> = { vals: 'vals', vos: 'scope', scope: 'scope', gap: 'home', setup: 'home', diary: 'diary' }
export interface JobAlert { kind: AlertKind; text: string; info: string; hint: string; place: AlertPlace; site?: boolean; deadline?: boolean }
export interface PoGap { withUplifts: number; diff: number; needed: number }

export const isOverdue = (o: WorkOrder, now = Date.now()) => o.status === 'open' && o.dueAt != null && o.dueAt < now

/** `site` alerts are the ones an operative sees; the rest are about money, the PO or the client. */
export function jobAlerts(job: Job, scope: ScopeItem[], vos: Variation[], vals: Valuation[], orders: WorkOrder[], now = Date.now(), diary?: DiaryEntry[]) {
  const alerts: JobAlert[] = []
  const n = (k: number, one: string, many = one + 's') => `${k} ${k === 1 ? one : many}`
  const day = (k: string) => ukDate(fromKey(k).getTime())
  const live = vos.filter(v => v.status !== 'Rejected')
  const unpriced = live.filter(v => v.rate == null).length
  const unmeasured = live.filter(v => v.qty == null).length
  const open = vals.find(v => v.status === 'Open')
  const fixing = vals.find(amending)
  const openTotals = open ? valTotals(job, open.id, scope, vos) : null

  // Uplifts must turn the BoQ into the PO's all-in figure. A known, accepted difference becomes a note;
  // if the difference changes after it was accepted, it's flagged again.
  const scopeBase = scope.reduce((t, i) => t + lineValue(i.qty, i.rate), 0)
  let poNote: string | null = null
  let gap: PoGap | null = null
  if (scopeBase > 0 && job.contractValue > 0) {
    const withUplifts = upliftAmounts(pennies(scopeBase), job.uplift1, job.uplift2).gross
    const diff = pennies(withUplifts - job.contractValue)
    if (Math.abs(diff) / job.contractValue > 0.0005) {
      gap = { withUplifts, diff, needed: (job.contractValue / scopeBase - 1) * 100 }
      const acc = job.poGapAccepted
      if (acc && Math.abs(acc.diff - diff) < 0.01) poNote = `PO difference of ${money(Math.abs(diff))} accepted ${ukDate(acc.at)}${acc.note ? ` — ${acc.note}` : ''}`
      else alerts.push({ kind: 'stop', place: 'gap', text: acc ? 'PO gap changed' : diff > 0 ? 'BoQ over PO' : 'BoQ under PO',
        info: acc ? `You accepted a ${money(Math.abs(acc.diff))} difference between the priced work list (BoQ) and the client's order (PO), but it's now ${money(Math.abs(diff))}. Check what changed, then accept the new gap or fix it.`
          : diff > 0 ? `The priced work list (BoQ) comes to ${money(withUplifts)} with uplifts, but the client's order (PO) is ${money(job.contractValue)}. Ask them to raise the order, or accept the gap.`
          : `The priced work list (BoQ) comes to ${money(withUplifts)} with uplifts, but the client's order (PO) is ${money(job.contractValue)}. Check nothing is missing from the BoQ, or accept the gap.`,
        hint: `BoQ ${money(scopeBase)} + ${job.uplift1}% + ${job.uplift2}% = ${money(withUplifts)}; PO is ${money(job.contractValue)} (${diff > 0 ? 'over' : 'under'} by ${money(Math.abs(diff))}). Tap to review or accept.` })
    }
  }
  for (const v of vals.filter(x => x.status === 'Issued')) {
    const c = valCourt(v, job, scope, vos, now), ref = valRef(v.number), stage = reviewStage(v)
    if (stage === 'changes') alerts.push({ kind: 'warn', place: 'vals', text: `${ref} changes asked`,
      info: `The client wants changes to ${ref} before they agree it. Make the changes and send it to them again.`, hint: v.review?.changes ? `“${v.review.changes}” · amend it and send it again` : 'Amend it and send it again' })
    else if (stage === 'review') {
      const info = `${ref} went to the client ${c.days} days ago and they haven't agreed it yet. Chase them, as it can't be invoiced until they do.`
      if (c.tone === 'late') alerts.push({ kind: 'stop', place: 'vals', deadline: true, text: `${ref} waiting ${c.days} days`, info, hint: 'Not agreed yet · chase for agreement' })
      else if (c.tone === 'due') alerts.push({ kind: 'warn', place: 'vals', text: `${ref} waiting ${c.days} days`, info, hint: 'Chase for agreement' })
    }
    else if (c.tone === 'late') alerts.push({ kind: 'stop', place: 'vals', deadline: true, text: `${ref} payment overdue`,
      info: `The client should have paid ${money(c.owed)} for ${ref} by ${ukDate(dueAt(v, job)!)}. Chase them for payment.`, hint: `${c.text} · ${ref} ${money(c.owed)} · chase the client` })
    else if (c.tone === 'due' && c.who === 'us') alerts.push({ kind: 'do', place: 'vals', text: `${ref} agreed — invoice it`,
      info: `The client has agreed ${ref}, so the ${money(c.owed)} can be invoiced now. Create the invoice and send it to accounts.`, hint: `${ref} ${money(c.owed)} · send it to accounts` })
    else if (c.tone === 'due') alerts.push({ kind: 'warn', place: 'vals', text: `${ref} payment due soon`,
      info: `The client is due to pay ${money(c.owed)} for ${ref} by ${ukDate(dueAt(v, job)!)}. Nothing to do yet, but chase them if it doesn't arrive.`, hint: `${c.text} · ${ref} ${money(c.owed)}` })
  }
  const waiting = vos.filter(v => { const c = voCourt(v, vals, now); return c.who === 'client' && (c.days ?? 0) >= VO_CHASE_AMBER })
  const voLate = waiting.some(v => voCourt(v, vals, now).tone === 'late')
  if (waiting.length) {
    const longest = Math.max(...waiting.map(v => voCourt(v, vals, now).days ?? 0))
    alerts.push({ kind: voLate ? 'stop' : 'warn', place: 'vos', deadline: voLate || undefined,
      text: waiting.length === 1 ? `VO waiting ${longest} days` : `${waiting.length} VOs waiting ${longest} days`,
      info: `${waiting.length === 1 ? 'A variation (extra work outside the original order) was' : `${waiting.length} variations (extra work outside the original order) were`} sent to the client ${waiting.length === 1 ? '' : 'up to '}${longest} days ago with no go-ahead back. Chase them for an instruction, so the work is agreed before it's claimed.`,
      hint: 'Chase for an instruction' })
  }
  const toSend = vos.filter(v => voCourt(v, vals, now).text.startsWith('Send')).length
  if (toSend) alerts.push({ kind: 'warn', place: 'vos', text: `${n(toSend, 'VO')} not sent`,
    info: `${toSend === 1 ? "A priced variation (extra work outside the original order) hasn't" : `${toSend} priced variations (extra work outside the original order) haven't`} been sent to the client yet. Send ${toSend === 1 ? 'it' : 'them'} so they can give the go-ahead.`,
    hint: 'Send for instruction so the clock starts' })
  if (!job.poNumber) alerts.push({ kind: 'stop', place: 'setup', text: 'No PO',
    info: "No order number from the client yet. They won't pay an invoice without it, so add it before the next claim.", hint: 'Invoices will be rejected without it' })
  if (unpriced) alerts.push({ kind: 'warn', place: 'vos', text: `${n(unpriced, 'VO')} unpriced`,
    info: `${unpriced === 1 ? 'A variation (extra work outside the original order) has' : `${unpriced} variations (extra work outside the original order) have`} no rate yet, so ${unpriced === 1 ? 'it' : 'they'} can't be claimed. Add the code and rate from the schedule of rates.`,
    hint: 'Add SoR code and rate so they can be claimed' })
  if (unmeasured) alerts.push({ kind: 'warn', place: 'vos', text: `${n(unmeasured, 'VO')} not measured`,
    info: `${unmeasured === 1 ? 'A variation (extra work outside the original order) has' : `${unmeasured} variations (extra work outside the original order) have`} no quantity yet, so ${unmeasured === 1 ? 'it' : 'they'} can't be priced or claimed. Measure ${unmeasured === 1 ? 'it' : 'them'} on site.`,
    hint: 'Measure on site', site: true })
  // The valuation week: the open valuation comes up in the first week of the month, not every time a line is ticked
  const r = valRhythm(job, vals, { now, diary })
  const lines = (n: number) => `${n} line${n === 1 ? '' : 's'}`
  if (fixing) { /* being amended: its own alert says so */ }
  else if (!r) { if (open && openTotals && openTotals.lines > 0) alerts.push({ kind: 'do', place: 'vals', text: `${valRef(open.number)} ready`,
    info: `${valRef(open.number)}, this job's claim for work done, has ${lines(openTotals.lines)} worth ${money(openTotals.gross)} ticked in. Check it and send it to the client for review.`,
    hint: `${money(openTotals.gross)} · ${lines(openTotals.lines)} — check it and send it for review` }) }
  else if (r.state === 'due' || r.state === 'late') {
    const due = r.state === 'due', ref = valRef(r.next)
    // late: the week has passed, so the deadline is said in the past
    const missed = `Nothing claimed since ${day(r.since)}, and this month's claim should have gone in by ${day(r.until)}`
    if (open && openTotals && openTotals.lines > 0) alerts.push({ kind: due ? 'do' : 'warn', place: 'vals', deadline: true,
      text: due ? `${ref} ready to send` : 'Valuation late',
      info: due ? `It's valuation week, when the monthly claim goes in: ${ref} has ${money(openTotals.gross)} ticked in. Check it and send it to the client by ${day(r.until)}.`
        : `${missed}: ${ref} already has ${lines(openTotals.lines)} worth ${money(openTotals.gross)} ticked in, so check it and send it to the client now.`,
      hint: `${due ? `${money(openTotals.gross)} · ${lines(openTotals.lines)}` : `${ref} ${money(openTotals.gross)} ready · was due ${weekText(r)}`} · ${lastText(r)}` })
    else if (diary) {
      const k = siteDaysSince(r, diary, job.id)
      if (k) alerts.push({ kind: due ? 'do' : 'warn', place: 'scope', deadline: true,
        text: due ? 'Valuation week' : 'Valuation late',
        info: due ? `It's valuation week, when the monthly claim goes in, but nothing is ticked in for ${ref} yet. Tick in the work done since ${day(r.since)} and send it by ${day(r.until)}.`
          : `${missed}, but nothing is ticked in for ${ref} yet. Tick in the work done and send it to the client.`,
        hint: `${n(k, 'site day')} since ${r.last ? lastText(r).replace(/^last one /, '') : 'the start'}${due ? '' : ` · was due ${weekText(r)}`}` })
    }
  }
  if (job.kind === 'orders') {
    const late = orders.filter(o => isOverdue(o, now))
    if (late.length) alerts.push({ kind: 'stop', place: 'scope', site: true, text: `${n(late.length, 'order')} overdue`,
      info: `${late.length === 1 ? 'A works order from the client is' : `${late.length} works orders from the client are`} past the date they wanted ${late.length === 1 ? 'it' : 'them'} done by. Finish ${late.length === 1 ? 'it' : 'them'}, or tell the client when ${late.length === 1 ? 'it' : 'they'} will be.`, hint: late.slice(0, 3).map(o => `${o.ref} ${o.address}`).join(' · ') })
    const noPhotos = orders.filter(o => o.status === 'complete' && !o.afterIds.length).length
    if (noPhotos) alerts.push({ kind: 'warn', place: 'scope', site: true, text: `${n(noPhotos, 'order')} need${noPhotos === 1 ? 's' : ''} photos`,
      info: `${noPhotos === 1 ? 'A finished works order has' : `${noPhotos} finished works orders have`} no photos of the work after it was done. Clients usually ask for them before they pay, so take them on site.`, hint: 'Clients usually ask for them before paying' })
    const ready = orders.filter(o => o.status === 'complete' && scope.some(i => i.orderId === o.id && !i.valuationId && i.qty != null && i.rate != null)).length
    if (ready) alerts.push({ kind: 'warn', place: 'scope', text: `${n(ready, 'order')} not claimed`,
      info: `${ready === 1 ? "A finished works order hasn't" : `${ready} finished works orders haven't`} been put in a valuation (the monthly claim) yet. Claim ${ready === 1 ? 'it' : 'them'} in this month's valuation to get paid.`, hint: 'Claim them into this month’s valuation' })
    if (!orders.length) alerts.push({ kind: 'warn', place: 'scope', site: true, text: 'No orders yet',
      info: 'This job has no works orders on it yet. Add each one as the client sends it, so the work can be tracked and claimed.', hint: 'Add each works order as it comes in' })
  } else if (scope.length === 0) alerts.push({ kind: 'warn', place: 'scope', site: true, text: 'No scope yet',
    info: 'This job has no list of the work to do (the scope) yet. Add the items from the works order, so progress can be ticked off and claimed.', hint: 'Add the works order items' })
  // a to-do past its day is late for everyone on the job, site included: Home never says "all clear" over one
  const today = dayKey(new Date(now))
  const lateTodos = (diary ?? []).filter(e => e.type === 'todo' && !e.doneAt && !!e.date && e.date < today).sort((a, b) => a.date.localeCompare(b.date))
  if (lateTodos.length) alerts.push({ kind: 'stop', place: 'diary', site: true, text: `${n(lateTodos.length, 'to-do')} late`,
    info: `${lateTodos.length === 1 ? 'A to-do on this job is' : `${lateTodos.length} to-dos on this job are`} past the day ${lateTodos.length === 1 ? 'it was' : 'they were'} set for. Do ${lateTodos.length === 1 ? 'it' : 'them'} and tick ${lateTodos.length === 1 ? 'it' : 'them'} off, or move ${lateTodos.length === 1 ? 'it' : 'them'} to a new day.`,
    hint: lateTodos.slice(0, 2).map(e => e.note).join(' · ') + (lateTodos.length > 2 ? ` · + ${lateTodos.length - 2} more` : '') })
  return { alerts, gap, poNote }
}
