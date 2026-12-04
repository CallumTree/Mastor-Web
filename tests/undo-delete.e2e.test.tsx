/** Deletes are one tap and come back with Undo: a whole job returns with its scope, VOs, valuations, diary and photos. */
import { describe, it, expect, afterAll, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import App from '../src/App'
import { db, wipeLocal } from '../src/lib/db'
import type { Job } from '../src/lib/types'

vi.mock('../src/lib/sync', async orig => ({ ...(await orig<typeof import('../src/lib/sync')>()), currentCompany: () => 'c1', settle: async () => {} }))
afterAll(async () => { cleanup(); await wipeLocal() })
const click = (el: Element) => fireEvent.click(el)

describe('delete with Undo', () => {
  it('deleting a job is one tap; Undo brings back the job and everything on it', async () => {
    const job: Job = { id: 'ju', name: 'Undo Close', client: 'Example Council', address: '', contractRef: '', poNumber: 'PO1', contractValue: 0, uplift1: 0, uplift2: 0, workType: 'PPR', status: 'Active', photoId: null, createdAt: 1 } as Job
    await db.putJob(job)
    await db.putScope({ id: 'u1', jobId: 'ju', code: 'A1', description: 'Paint', room: '', qty: 2, unit: 'SM', rate: 10, valuationId: null, order: 1, createdAt: 1 })
    await db.putVariation({ id: 'uv', jobId: 'ju', number: 1, description: 'Extra', room: '', qty: 1, unit: 'NO', rate: 5, code: '', reason: '', clientRef: '', status: 'Identified', photoIds: ['ph1'], dateRaised: 1 })
    await db.putPhoto('ph1', new Blob(['x']))
    await db.putDiary({ id: 'ud', jobId: 'ju', date: '2026-12-01', type: 'note', note: 'Kept', labour: null, weather: '', mediaId: null, originalMediaId: null, room: '', voId: null, createdAt: 1 })
    await db.put('costs', { id: 'uc', jobId: 'ju', date: '2026-12-01', what: 'Skip', amount: 200 } as never)

    render(<App />)
    click(await screen.findByRole('button', { name: /Undo Close/ }))
    click(await screen.findByRole('button', { name: 'Job setup' }))
    click(await screen.findByRole('button', { name: 'Delete this job' }))
    await waitFor(async () => expect((await db.jobs()).some(j => j.id === 'ju')).toBe(false))
    expect((await db.scope('ju')).length).toBe(0)

    click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await db.jobs()).some(j => j.id === 'ju')).toBe(true))
    expect((await db.scope('ju')).map(s => s.id)).toEqual(['u1'])
    expect((await db.variations('ju')).map(v => v.photoIds)).toEqual([['ph1']])
    expect((await db.diary('ju')).map(d => d.note)).toEqual(['Kept'])
    expect((await db.list('costs', 'ju')).length).toBe(1)
    expect(await db.photo('ph1')).toBeTruthy()   // the VO's photo was held back, not deleted
    expect(await screen.findByRole('button', { name: /Undo Close/ })).toBeTruthy()
  })
})
