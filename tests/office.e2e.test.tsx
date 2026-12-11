/** The office overview (≥ 1024 px): figure tiles, jobs with progress, "Needs you", and one chart of money agreed per month. */
import { describe, it, expect, afterEach, afterAll, beforeAll, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/react'
import App from '../src/App'
import { db, meta, wipeLocal } from '../src/lib/db'
import type { DiaryEntry, Job } from '../src/lib/types'
import { doneMark } from '../src/lib/siteDone'

const click = (el: Element) => fireEvent.click(el)
const wide = (on: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width') ? !on : false, media: q, addEventListener() {}, removeEventListener() {} }))
const job = (o: Partial<Job> = {}): Job => ({ id: 'ja', name: 'Ash Grove Road', client: 'Example Council', address: '4 Ash Grove Road', contractRef: '', poNumber: 'PO1', contractValue: 10000, uplift1: 0, uplift2: 0, workType: 'PPR', status: 'Active', photoId: null, createdAt: 1, ...o }) as Job
const line = (id: string, rate: number, valuationId: string | null) => ({ id, jobId: 'ja', code: id, description: 'Line ' + id, room: 'Front', qty: 1, unit: 'nr', rate, valuationId, order: 1, createdAt: 1 })
const now = Date.now()
const tile = (label: string) => screen.getByText(label).closest('.kit-tile') as HTMLElement
const todo = (o: Partial<DiaryEntry> = {}) => ({ id: 't1', jobId: 'ja', date: '2020-01-02', type: 'todo', note: 'Meet Sam about the bathroom', labour: null, weather: '', mediaId: null, originalMediaId: null, room: '', voId: null, createdAt: 1, ...o }) as DiaryEntry

beforeAll(() => { vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 }))) })
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 }))); history.replaceState(null, '', '/'); await wipeLocal() })
afterAll(() => { vi.unstubAllGlobals() })

async function seed() {
  await db.putJob(job())
  await db.putJob(job({ id: 'jc', name: 'Old Finished Job', status: 'Complete', createdAt: 0 }))   // not Active: still listed, no crash
  await db.putScope(line('s1', 1000, 'v1')); await db.putScope(line('s2', 500, 'v2')); await db.putScope(line('s3', 250, null))
  await db.putValuation({ id: 'v1', jobId: 'ja', number: 1, status: 'Issued', createdAt: 1, issuedAt: now, review: { sentAt: now, rounds: 1, agreedAt: now }, invoiceNumber: 'INV1', invoiceDate: now, paidAt: now, paidAmount: 1000 })
  await db.putValuation({ id: 'v2', jobId: 'ja', number: 2, status: 'Issued', createdAt: 2, issuedAt: now, review: { sentAt: now, rounds: 1, agreedAt: now } })
}

describe('office overview', () => {
  it('lit tiles from portfolio(), jobs with progress, Needs you through alerts, the chart and New job', async () => {
    wide(true)
    await seed()
    await db.putDiary(todo())
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(within(tile('Total job value')).getByText('£10,000.00')).toBeTruthy()    // portfolio().revised
    expect(within(tile('Agreed this year')).getByText('£1,500.00')).toBeTruthy()    // portfolio().certifiedThisYear
    expect(within(tile('Paid this year')).getByText('£1,000.00')).toBeTruthy()      // portfolio().paidThisYear
    expect(within(tile('Owed to you')).getByText('£700.00')).toBeTruthy()           // portfolio().owed: v1 £1,200 with VAT less £1,000 paid, v2 £500
    expect(document.querySelector('.kit-off-hero')!.textContent).toBe('£8,500.00 still to claim')                // portfolio().pipeline
    // the job row: a button with a progress bar of what's claimed
    const bar = within(screen.getByRole('button', { name: /^Ash Grove Road/ })).getByRole('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('15')
    expect(screen.getByText('£1,500.00 of £10,000.00 · 15%')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Old Finished Job/ })).toBeTruthy()
    // Needs you: Mastor's own alerts as (i) rows, to-dos from the week; the jobs list is replaced
    expect(screen.getByRole('heading', { name: /Needs you/ })).toBeTruthy()
    expect(screen.getByText('Meet Sam about the bathroom')).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Mastor' })).toBeNull()
    // the chart: one image with its figures in a table
    const chart = screen.getByRole('img', { name: 'Money agreed per month' })
    expect(chart.querySelectorAll('rect.kit-chart-bar').length).toBe(1)
    const rows = within(screen.getByRole('table', { name: 'Money agreed per month', hidden: true })).getAllByRole('row', { hidden: true })
    expect(rows.length).toBe(13)
    expect(rows[12].textContent).toContain('£1,500.00')
    // New job is in the header, with the by-hand door beside it
    expect(screen.getByLabelText('New job: choose the client’s files')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Set it up by hand' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Money across all jobs' })).toBeTruthy()
    // the job opens
    click(screen.getByRole('button', { name: /^Ash Grove Road/ }))
    await waitFor(() => expect(screen.queryByText('Total job value')).toBeNull())
  })

  it('a to-do ticks off from Needs you, and the (i) on an alert opens its reason with the next step', async () => {
    wide(true)
    await db.putJob(job())
    await db.putScope(line('s1', 1000, 'v1'))
    await db.putValuation({ id: 'v1', jobId: 'ja', number: 1, status: 'Issued', createdAt: 1, issuedAt: new Date(2020, 0, 2).getTime(), review: { sentAt: new Date(2020, 0, 2).getTime(), rounds: 1 } })   // sent long ago, no answer
    await db.putDiary(todo())
    render(<App />)
    await screen.findByRole('button', { name: 'Done: Meet Sam about the bathroom' })
    click(screen.getByRole('button', { name: 'Done: Meet Sam about the bathroom' }))
    await waitFor(async () => expect((await db.diary('ja'))[0].doneAt).toBeTruthy())
    const i = await screen.findAllByRole('button', { name: /^What “.+” means$/ })
    click(i[0])
    expect(await screen.findByText(/Next:/)).toBeTruthy()
  })

  it('an operative sees the jobs with lines done: no £ and no chart', async () => {
    wide(true)
    await seed()
    await meta.set('company', { id: 'c', name: 'Example Builders', user: 'u', role: 'operative' })
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(document.body.textContent).not.toMatch(/£/)
    expect(screen.queryByRole('img', { name: 'Money across all jobs' })).toBeNull()
    expect(screen.queryByRole('img', { name: 'Money agreed per month' })).toBeNull()
    expect(screen.queryByText('Total job value')).toBeNull()
    expect(screen.queryByLabelText('New job: choose the client’s files')).toBeNull()
    expect(screen.getByText('2 of 3 lines done · 67%')).toBeTruthy()
  })

  it('an operative keeps the site alerts on the wide screen, with no £', async () => {
    wide(true)
    await seed()
    await db.putVariation({ id: 'vo1', jobId: 'ja', number: 1, description: 'Extra post', room: 'Rear', qty: null, unit: 'NO', rate: null, code: '', reason: '', clientRef: '', status: 'Identified', photoIds: [], dateRaised: 1, valuationId: null })
    await meta.set('company', { id: 'c', name: 'Example Builders', user: 'u', role: 'operative' })
    render(<App />)
    expect(await screen.findByText('1 VO not measured')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/£/)
    click(screen.getAllByRole('button', { name: /^What “.+” means$/ })[0])
    expect(document.body.textContent).not.toMatch(/£/)
  })

  it('with no jobs: an empty state and New job, no tiles or chart', async () => {
    wide(true)
    render(<App />)
    await screen.findByRole('button', { name: 'Set it up by hand' })
    expect(screen.getByText(/No jobs yet/)).toBeTruthy()
    expect(screen.getByLabelText('New job: choose the client’s files')).toBeTruthy()
    expect(screen.queryByText('Total job value')).toBeNull()
    expect(screen.queryByRole('img', { name: 'Money agreed per month' })).toBeNull()
  })

  it('a phone keeps the jobs list', async () => {
    wide(false)
    await seed()
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(screen.queryByText('Total job value')).toBeNull()
    expect(screen.queryByRole('img', { name: 'Money agreed per month' })).toBeNull()
  })
  it('the share agreed counts live jobs on both sides, so a finished job can never push it past 100%', async () => {
    wide(true)
    await seed()   // live job: £10,000, £1,500 agreed
    // a finished job with £20,000 agreed: the old sum put it over the live jobs' value (215%)
    await db.putJob(job({ id: 'jd', name: 'Done Job', status: 'Complete', contractValue: 20000, createdAt: 0 }))
    await db.putScope({ ...line('d1', 20000, 'vd'), jobId: 'jd' })
    await db.putValuation({ id: 'vd', jobId: 'jd', number: 1, status: 'Issued', createdAt: 1, issuedAt: now, review: { sentAt: now, rounds: 1, agreedAt: now } })
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(within(tile('Total job value')).getByText('15% agreed or with the client')).toBeTruthy()
  })

  it('lines done agree with the meeting view: a line marked done on site counts on both', async () => {
    wide(true)
    await seed()   // s1, s2 in valuations; s3 not
    await db.putDiary(doneMark(job(), line('s3', 250, null) as never))
    await meta.set('company', { id: 'c', name: 'Example Builders', user: 'u', role: 'operative' })
    render(<App />)
    expect(await screen.findByText('3 of 3 lines done · 100%')).toBeTruthy()
    click(screen.getByRole('button', { name: /^Ash Grove Road/ }))
    const head = await screen.findByTestId('meeting-head')
    expect(within(head).getByRole('img', { name: '100% done' })).toBeTruthy()
    expect(head.textContent).toMatch(/3 of 3/)
  })
  it('Needs you carries each live job’s own money alerts, each with its (i); an operative gets none of them', async () => {
    wide(true)
    await seed()   // VAL II agreed, not yet invoiced
    await db.putJob(job({ poNumber: '' }))
    await db.putVariation({ id: 'vo1', jobId: 'ja', number: 1, description: 'Extra post', room: 'Rear', qty: 2, unit: 'NO', rate: null, code: '', reason: '', clientRef: '', status: 'Identified', photoIds: [], dateRaised: 1, valuationId: null })
    render(<App />)
    const needs = (await screen.findByRole('heading', { name: /Needs you/ })).closest('section') as HTMLElement
    for (const t of ['No PO', '1 VO unpriced', 'VAL II agreed · invoice it']) {
      expect(within(needs).getByText(t)).toBeTruthy()
      expect(within(needs).getByRole('button', { name: `What “${t}” means` })).toBeTruthy()
    }
    expect(within(screen.getByRole('button', { name: /^Ash Grove Road/ })).getByText(/need(s)? you$/)).toBeTruthy()   // the row says how many, not the jargon
    cleanup()
    await meta.set('company', { id: 'c', name: 'Example Builders', user: 'u', role: 'operative' })
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(screen.queryByText('No PO')).toBeNull()
    expect(screen.queryByText('1 VO unpriced')).toBeNull()
  })
})
