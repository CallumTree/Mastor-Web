/** A phone's bottom tabs: Site · Jobs · Plan. Site is the last job's capture screen, Jobs the list, Plan the week. */
import { describe, it, expect, afterEach, afterAll, beforeAll, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import App from '../src/App'
import { db, meta, wipeLocal } from '../src/lib/db'
import type { DiaryEntry, Job } from '../src/lib/types'

const click = (el: Element) => fireEvent.click(el)
const job = (o: Partial<Job> = {}): Job => ({ id: 'ja', name: 'Ash Grove Road', client: 'Example Council', address: '4 Ash Grove Road', contractRef: '', poNumber: '', contractValue: 12500, uplift1: 0, uplift2: 0, workType: 'PPR', status: 'Active', photoId: null, createdAt: 1, ...o }) as Job
const todo = (o: Partial<DiaryEntry> = {}) => ({ id: 't1', jobId: 'ja', date: '2020-01-02', type: 'todo', note: 'Meet Sam about the bathroom', labour: null, weather: '', mediaId: null, originalMediaId: null, room: '', voId: null, createdAt: 1, ...o }) as DiaryEntry
const wide = (on: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width') ? !on : false, media: q, addEventListener() {}, removeEventListener() {} }))
const tabs = () => screen.queryByRole('navigation', { name: 'Mastor' })
const tab = (name: string) => within(tabs()!).getByRole('button', { name })
const current = () => within(tabs()!).getAllByRole('button').filter(b => b.getAttribute('aria-current') === 'page').map(b => b.textContent)
/** the job's own dock (Job · Diary · Scope · Vals around the capture key) */
const dock = () => document.querySelector<HTMLElement>('nav.nav')
const week = () => screen.queryByRole('region', { name: 'The week across all jobs' })

beforeAll(() => { vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 }))) })
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 }))); history.replaceState(null, '', '/'); await wipeLocal() })
afterAll(() => { vi.unstubAllGlobals() })

describe('phone tabs: Site · Jobs · Plan', () => {
  it('the jobs list has the tabs with Jobs current; the week line has moved to Plan', async () => {
    wide(false)
    await db.putJob(job())
    await db.putDiary(todo())
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(current()).toEqual(['Jobs'])
    expect(['Site', 'Jobs', 'Plan'].map(n => tab(n).textContent)).toEqual(['Site', 'Jobs', 'Plan'])
    expect(week()).toBeNull()

    click(tab('Plan'))
    const w = await screen.findByRole('region', { name: 'The week across all jobs' })
    expect(within(w).getByText('Meet Sam about the bathroom')).toBeTruthy()   // late, from 2020
    expect(current()).toEqual(['Plan'])
    expect(screen.queryByRole('button', { name: /^Ash Grove Road/ })).toBeNull()   // the list isn't on Plan

    click(tab('Jobs'))
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(week()).toBeNull()
  })

  it('Plan with nothing in the week says so', async () => {
    wide(false)
    await db.putJob(job())
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    click(tab('Plan'))
    expect(await screen.findByText(/Nothing planned this week/)).toBeTruthy()
  })

  it('Site opens the last job used on its site tab, Site current; with none ever it stays on Jobs', async () => {
    wide(false)
    await db.putJob(job())
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    click(tab('Site'))   // never opened a job: still the list
    expect(current()).toEqual(['Jobs'])
    expect(screen.queryByRole('button', { name: 'Tap to talk' })).toBeNull()

    // open the job, come back to the list: Site remembers it
    click(screen.getByRole('button', { name: /^Ash Grove Road/ }))
    await waitFor(() => expect(dock()).toBeTruthy())
    click(screen.getByRole('button', { name: 'Jobs' }))
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    click(tab('Site'))
    expect(await screen.findByRole('button', { name: 'Tap to talk' })).toBeTruthy()
    expect(current()).toEqual(['Site'])
    expect(dock()).toBeNull()   // the tabs take the job dock's place
    expect(new URLSearchParams(location.search).get('tab')).toBe('site')

    // from site: Plan, then Site again, then Change → Jobs
    click(tab('Plan'))
    await waitFor(() => expect(current()).toEqual(['Plan']))
    click(tab('Site'))
    await screen.findByRole('button', { name: 'Tap to talk' })
    click(screen.getByRole('button', { name: /Change/ }))
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(current()).toEqual(['Jobs'])
  })

  it('Site with the last job deleted → the jobs list, Jobs current', async () => {
    wide(false)
    await db.putJob(job({ id: 'other', name: 'Other Street' }))
    localStorage.setItem('mastor.place', JSON.stringify({ job: null, last: 'gone', tabs: {} }))
    render(<App />)
    await screen.findByRole('button', { name: /Other Street/ })
    click(tab('Site'))
    expect(current()).toEqual(['Jobs'])
    expect(screen.queryByRole('button', { name: 'Tap to talk' })).toBeNull()
  })

  it('upgrading from a phone saved on the jobs list (no last job kept): Site opens the job used most recently', async () => {
    wide(false)
    await db.putJob(job({ id: 'a', name: 'Ash Grove' }))
    await db.putJob(job({ id: 'b', name: 'Beech Lane' }))
    localStorage.setItem('mastor.place', JSON.stringify({ job: null, tabs: { b: 'scope', a: 'vals' } }))   // tabs: oldest first
    render(<App />)
    await screen.findByRole('button', { name: /Beech Lane/ })
    click(tab('Site'))
    expect(await screen.findByRole('button', { name: 'Tap to talk' })).toBeTruthy()
    expect(screen.getByText('Ash Grove')).toBeTruthy()
    expect(JSON.parse(localStorage.getItem('mastor.place')!).tabs.a).toBe('vals')   // its last tab is kept
  })

  it('on the site tab the job’s name opens the job’s meeting view in one tap; Change still goes to Jobs', async () => {
    wide(false)
    await db.putJob(job())
    localStorage.setItem('mastor.place', JSON.stringify({ job: 'ja', tabs: { ja: 'scope' } }))
    render(<App />)
    await screen.findByRole('button', { name: 'Tap to talk' })
    click(screen.getByRole('button', { name: /^Ash Grove Road/ }))
    await waitFor(() => expect(dock()).toBeTruthy())
    expect(within(dock()!).getByRole('button', { name: 'Job' }).getAttribute('aria-current')).toBe('page')
    expect(tabs()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Tap to talk' })).toBeNull()

    cleanup(); history.replaceState(null, '', '/'); render(<App />)
    await screen.findByRole('button', { name: 'Tap to talk' })
    click(screen.getByRole('button', { name: 'Change' }))
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(current()).toEqual(['Jobs'])
  })

  it('tapping a job on Jobs opens its meeting view with the job dock, not the tabs', async () => {
    wide(false)
    await db.putJob(job())
    render(<App />)
    click(await screen.findByRole('button', { name: /^Ash Grove Road/ }))
    await waitFor(() => expect(dock()).toBeTruthy())
    expect(within(dock()!).getByRole('button', { name: 'Job' }).getAttribute('aria-current')).toBe('page')
    expect(tabs()).toBeNull()
  })

  it('wide screen: no tabs, the week line stays on the jobs list', async () => {
    wide(true)
    await db.putJob(job())
    await db.putDiary(todo())
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(tabs()).toBeNull()
    expect(within(week()!).getByText('Meet Sam about the bathroom')).toBeTruthy()
  })

  it('an operative gets the same three tabs, and no £ on Plan', async () => {
    wide(false)
    await meta.set('company', { id: 'c', name: 'Example Builders', user: 'u', role: 'operative' })
    await db.putJob(job())
    await db.putDiary(todo())
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    expect(within(tabs()!).getAllByRole('button').map(b => b.textContent)).toEqual(['Site', 'Jobs', 'Plan'])
    click(tab('Plan'))
    await screen.findByText('Meet Sam about the bathroom')
    expect(document.body.textContent).not.toContain('£')
  })
  it('a Mastor row on Plan has its (i): the plain-English why and the next step', async () => {
    wide(false)
    await db.putJob(job({ poNumber: 'PO1' }))
    await db.putScope({ id: 's1', jobId: 'ja', code: 's1', description: 'Line', room: 'Front', qty: 1, unit: 'nr', rate: 1000, valuationId: 'v1', order: 1, createdAt: 1 })
    await db.putValuation({ id: 'v1', jobId: 'ja', number: 1, status: 'Issued', createdAt: 1, issuedAt: new Date(2020, 0, 2).getTime(), review: { sentAt: new Date(2020, 0, 2).getTime(), rounds: 1 } })   // sent long ago, no answer
    render(<App />)
    await screen.findByRole('button', { name: /^Ash Grove Road/ })
    click(tab('Plan'))
    const w = await screen.findByRole('region', { name: 'The week across all jobs' })
    const i = within(w).getByRole('button', { name: /^What “VAL I waiting \d+ days” means$/ })
    expect(within(w).queryByText(/went to the client/)).toBeNull()
    click(i)
    expect(i.getAttribute('aria-expanded')).toBe('true')
    const info = document.getElementById(i.getAttribute('aria-controls')!)!
    expect(info.textContent).toMatch(/went to the client \d+ days ago/)
    expect(info.textContent).toMatch(/Next: Not agreed yet · chase for agreement/)
  })
})
