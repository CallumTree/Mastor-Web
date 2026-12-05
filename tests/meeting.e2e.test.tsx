/** The job's first tab is the meeting view: a ring and three figures you can show a client, then what needs you. */
import { describe, it, expect, afterAll, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import App from '../src/App'
import { db, meta, wipeLocal } from '../src/lib/db'
import { portfolio } from '../src/lib/portfolio'
import { money } from '../src/lib/format'
import type { Job } from '../src/lib/types'

vi.mock('../src/lib/sync', async orig => ({ ...(await orig<typeof import('../src/lib/sync')>()), currentCompany: () => 'c1', settle: async () => {} }))
afterAll(async () => { cleanup(); await wipeLocal() })
const click = (el: Element) => fireEvent.click(el)
const job = (o: Partial<Job>): Job => ({ id: 'm1', name: 'Meeting Close', client: 'Example Council', address: '', contractRef: '', poNumber: 'PO1', contractValue: 0, uplift1: 0, uplift2: 0, workType: 'PPR', status: 'Active', photoId: null, createdAt: 1, ...o }) as Job
const line = (id: string, jobId: string, rate: number, valuationId: string | null, order: number) =>
  ({ id, jobId, code: id, description: 'Line ' + id, room: '', qty: 1, unit: 'NO', rate, valuationId, order, createdAt: 1 })

describe('meeting view', () => {
  it('shows the ring and the three figures to the penny', async () => {
    await db.putJob(job({ contractValue: 40159.68 }))
    await db.putScope(line('a', 'm1', 14113.09, 'val1', 1))
    await db.putScope(line('b', 'm1', 26046.59, null, 2))
    await db.putValuation({ id: 'val1', jobId: 'm1', number: 1, status: 'Issued', createdAt: 1, issuedAt: 2 } as never)   // issued before reviews existed: agreed
    render(<App />)
    click(await screen.findByRole('button', { name: /Meeting Close/ }))
    expect(await screen.findByRole('img', { name: '35% agreed' })).toBeTruthy()
    const head = screen.getByTestId('meeting-head')
    expect(within(head).getByText('£40,159.68')).toBeTruthy()
    expect(within(head).getByText('£14,113.09')).toBeTruthy()
    expect(within(head).getByText('£26,046.59')).toBeTruthy()
    expect(screen.getAllByRole('button').some(b => b.closest('nav') && b.textContent === 'Job')).toBe(true)
    cleanup(); await wipeLocal()
  })

  it('still to claim matches the dashboard when an open valuation holds ticked lines', async () => {
    const j = job({ id: 'm4', name: 'Open Close', contractValue: 1000 })
    const scope = [line('e', 'm4', 100, 'v4a', 1), line('f', 'm4', 250, 'v4b', 2), line('g', 'm4', 650, null, 3)]
    const vals = [{ id: 'v4a', jobId: 'm4', number: 1, status: 'Issued', createdAt: 1, issuedAt: 2 }, { id: 'v4b', jobId: 'm4', number: 2, status: 'Open', createdAt: 3, issuedAt: null }] as never[]
    await db.putJob(j); for (const s of scope) await db.putScope(s); for (const v of vals) await db.putValuation(v)
    const want = portfolio([j], scope, [], vals).jobs[0].remaining
    expect(want).toBe(650)   // 1000 - 100 agreed - 250 in the open valuation
    render(<App />)
    click(await screen.findByRole('button', { name: /Open Close/ }))
    await screen.findByRole('img', { name: '10% agreed' })
    expect(within(screen.getByTestId('meeting-head')).getByText(money(want))).toBeTruthy()
    cleanup(); await wipeLocal()
  })

  it('a late works order alert opens to show which order', async () => {
    await db.putJob(job({ id: 'm5', name: 'Late Close', kind: 'orders' } as never))
    await db.put('orders', { id: 'o1', jobId: 'm5', ref: 'ORD-4471', address: '9 Mill Lane', priority: 'Urgent', raisedAt: 1, dueAt: 2, status: 'open', completedAt: null, note: '', beforeIds: [], afterIds: [], signedBy: '', createdAt: 1 } as never)
    render(<App />)
    click(await screen.findByRole('button', { name: /Late Close/ }))
    const head = await screen.findByTestId('meeting-head')
    expect(within(head).queryByText(/ORD-4471/)).toBeNull()
    const row = (await within(head).findByText(/order.*overdue/i)).closest('.kit-alert') as HTMLElement
    click(within(row).getByRole('button', { name: /^What “.+” means$/ }))
    expect(within(head).getByText(/ORD-4471 9 Mill Lane/)).toBeTruthy()
    cleanup(); await wipeLocal()
  })

  it('a brand-new job is 0% with dashes, never NaN', async () => {
    await db.putJob(job({ id: 'm2', name: 'Fresh Close' }))
    render(<App />)
    click(await screen.findByRole('button', { name: /Fresh Close/ }))
    expect(await screen.findByRole('img', { name: '0% agreed' })).toBeTruthy()
    const head = screen.getByTestId('meeting-head')
    expect(within(head).getAllByText('—')).toHaveLength(3)
    expect(head.textContent).not.toMatch(/NaN/)
    cleanup(); await wipeLocal()
  })

  it('an operative sees no money: the ring counts lines done', async () => {
    await db.putJob(job({ id: 'm3', name: 'Ops Close', contractValue: 1000 }))
    await db.putScope(line('c', 'm3', 100, 'v3', 1))
    await db.putScope(line('d', 'm3', 100, null, 2))
    await meta.set('company', { id: 'c', name: 'Example Builders', user: 'u', role: 'operative' })
    render(<App />)
    click(await screen.findByRole('button', { name: /Ops Close/ }))
    expect(await screen.findByRole('img', { name: '50% done' })).toBeTruthy()
    expect(screen.getByTestId('meeting-head').textContent).not.toMatch(/£/)
  })
  it('an operative with an accepted PO gap and a site alert sees the alert, and no £ anywhere', async () => {
    cleanup(); await wipeLocal()
    await db.putJob(job({ id: 'm6', name: 'Gap Close', contractValue: 120, poGapAccepted: { diff: -20, at: 1, note: 'agreed on site' } } as never))
    await db.putScope(line('h', 'm6', 100, null, 1))
    await db.putVariation({ id: 'vo6', jobId: 'm6', number: 1, description: 'Extra post', room: 'Rear', qty: null, unit: 'NO', rate: null, code: '', reason: '', clientRef: '', status: 'Identified', photoIds: [], dateRaised: 1, valuationId: null })
    await meta.set('company', { id: 'c', name: 'Example Builders', user: 'u', role: 'operative' })
    render(<App />)
    click(await screen.findByRole('button', { name: /Gap Close/ }))
    const head = await screen.findByTestId('meeting-head')
    expect(within(head).getByText('1 VO not measured')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/£/)
    expect(screen.queryByText(/PO difference/)).toBeNull()
    cleanup(); await wipeLocal()
  })
})
