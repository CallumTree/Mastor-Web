/** The job's first tab is the meeting view: a ring and three figures you can show a client, then what needs you. */
import { describe, it, expect, afterAll, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import App from '../src/App'
import { db, meta, wipeLocal } from '../src/lib/db'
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
})
