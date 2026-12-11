/** Founder codes and the admin page: a firm on plan `none` enters a code in Settings (or from the AI-refused line) and AI switches on;
 *  the admin makes codes and sets plans by hand, and non-admins never see the page. */
import { describe, it, expect, afterEach, afterAll, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import App from '../src/App'
import { SettingsSheet } from '../src/screens/Settings'
import { supabase } from '../src/lib/supabase'
import { db, wipeLocal } from '../src/lib/db'
import { resetAutoRead } from '../src/lib/autoRead'
import type { Job } from '../src/lib/types'
import { text } from './text'
import { NO_PLAN_LINE, NO_PLAN_CODE, isNoPlan } from '../api/_noplan.js'
import { guard } from '../api/_guard.js'

vi.mock('../src/lib/sync', async orig => ({ ...(await orig<typeof import('../src/lib/sync')>()), currentCompany: () => 'c1', settle: async () => {} }))
const NONE_LINE = NO_PLAN_LINE
const click = (el: Element) => fireEvent.click(el)
let plan = 'none'
const redeem = vi.fn()
const rpc = (fn: string, a?: { p_code?: string }) => {
  if (fn === 'ai_month') return Promise.resolve({ data: { plan, allowance: 0, reads_allowed: null, economy: 0, used: 0, reads: 0, site_reads: 0, site_credits: 0, questions_today: 0, questions_allowed: 0 }, error: null })
  if (fn === 'redeem_founder_code') return Promise.resolve(redeem(a))
  return Promise.resolve({ data: null, error: { message: 'unknown' } })
}
const props = () => ({ onSave: vi.fn(), onClose: vi.fn(), onBackup: vi.fn(async () => {}), onRestore: vi.fn(async () => 0), onPlayIntro: vi.fn(), onRates: vi.fn(), onTeam: vi.fn() })
const setup = () => { vi.spyOn(supabase, 'rpc').mockImplementation(rpc as never); redeem.mockReset() }
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); plan = 'none'; resetAutoRead() })
afterAll(async () => { await wipeLocal() })

describe('founder code in Settings', () => {
  it('shows on plan none; a valid code switches AI on and the row goes', async () => {
    setup(); redeem.mockReturnValue({ data: 'pilot', error: null })
    render(<SettingsSheet {...props()} />)
    await screen.findByText('Founder code')
    fireEvent.change(screen.getByLabelText('Your code'), { target: { value: ' abcdefgh23 ' } })
    click(screen.getByRole('button', { name: 'Use code' }))
    await screen.findByText('Founder AI is on')
    expect(redeem).toHaveBeenCalledWith({ p_code: 'ABCDEFGH23' })
    expect(screen.queryByText('Founder code')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Use code' })).toBeNull()
  })

  it('says plainly when a code is wrong, used, or the firm is already on a plan', async () => {
    setup(); render(<SettingsSheet {...props()} />)
    await screen.findByText('Founder code')
    const go = async (err: string, line: string) => {
      redeem.mockReturnValue({ data: null, error: { message: err } })
      fireEvent.change(screen.getByLabelText('Your code'), { target: { value: 'ZZZZZZZZZZ' } })
      click(screen.getByRole('button', { name: 'Use code' }))
      await screen.findByText(text(line))
    }
    await go('code_invalid', 'That code isn’t valid')
    await go('code_used', 'That code has already been used')
    await go('already_on_plan', 'Your company already has AI on.')
    expect(screen.getByText('Founder code')).toBeTruthy()   // nothing switched on, so the row stays
  })

  it('is not there on a plan that has AI', async () => {
    plan = 'pilot'; setup(); render(<SettingsSheet {...props()} />)
    await screen.findByText('Founding pilot')       // the plan has loaded
    expect(screen.queryByText('Founder code')).toBeNull()
  })
})

describe('a capture on plan none', () => {
  it('stays in the diary; the read message offers the code, and a valid code clears it', async () => {
    setup(); redeem.mockReturnValue({ data: 'pilot', error: null })
    vi.stubGlobal('fetch', vi.fn(async (u: string) => String(u).includes('read-site') ? new Response(JSON.stringify({ error: NONE_LINE, code: NO_PLAN_CODE }), { status: 403 }) : new Response('{}', { status: 404 })))
    await wipeLocal()
    const job: Job = { id: 'jf', name: 'Quay Road', client: 'Example Council', address: '', contractRef: '', poNumber: 'PO9', contractValue: 0, uplift1: 0, uplift2: 0, workType: 'PPR', status: 'Active', photoId: null, createdAt: 1 }
    await db.putJob(job)
    await db.putScope({ id: 's1', jobId: 'jf', code: '4360BD', description: 'Masonry paint', room: 'Front', qty: 93, unit: 'SM', rate: 5.62, valuationId: null, order: 1, workstream: 'PPR Paint', createdAt: 1 })
    const t = new Date(); const date = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
    await db.putDiary({ id: 'voice1', jobId: 'jf', date, type: 'voice', note: '', labour: null, weather: '', mediaId: 'wav1', originalMediaId: null, room: '', voId: null, createdAt: 5 })

    render(<App />)
    click(await screen.findByRole('button', { name: /Quay Road/ }))
    click(await screen.findByRole('button', { name: /vals/i, hidden: false }).catch(() => screen.getAllByRole('button').find(b => b.closest('nav') && b.textContent?.toLowerCase().includes('vals'))!))
    await screen.findByText(text(/Site captures aren’t being read just now: AI reading switches on when you join as a founder/))
    expect((await db.diary('jf')).map(d => d.id)).toEqual(['voice1'])        // the capture is kept
    click(screen.getByRole('button', { name: 'Enter founder code' }))
    fireEvent.change(screen.getByLabelText('Your code'), { target: { value: 'ABCDEFGH23' } })
    click(screen.getByRole('button', { name: 'Use code' }))
    await screen.findByText('Founder AI is on')
    expect(redeem).toHaveBeenCalledWith({ p_code: 'ABCDEFGH23' })
    expect((await db.diary('jf')).length).toBe(1)
    fireEvent.keyDown(document, { key: 'Escape' })           // closing the sheet starts reading again, so the stopped note goes
    await waitFor(() => expect(screen.queryByText(/aren’t being read just now/)).toBeNull())
  })
})

describe('the plan-none signal', () => {
  it('what the real guard sends for a firm on plan none is recognised by the app, by code and (text only) by sentence', async () => {
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'P0001', message: 'ai_plan', hint: 'none' }), { status: 400 })))
    const out = { status: 0, json: null as { error: string; code?: string } | null }
    const res = { status(s: number) { out.status = s; return res }, json(j: never) { out.json = j; return res } }
    expect(await guard({ headers: { authorization: 'Bearer t' }, body: {} } as never, res as never, 'site')).toBe(false)
    expect(out.status).toBe(403)
    expect(out.json).toEqual({ error: NO_PLAN_LINE, code: NO_PLAN_CODE })
    expect(isNoPlan(out.json)).toBe(true)
    expect(isNoPlan(out.json!.error)).toBe(true)
    expect(isNoPlan({ error: 'Your company has used this month’s AI allowance.' })).toBe(false)   // another refusal is not it
    expect(isNoPlan('Couldn’t reach the reader.')).toBe(false)
  })
})

describe('the admin page', () => {
  const companies = [
    { id: '11111111-2222-4333-8444-555555555555', name: 'Example Builders', plan: 'none', created_at: '2026-12-01T09:00:00Z', members: 3, ai_uses: 7 },
    { id: '22222222-2222-4333-8444-555555555555', name: 'Sample Roofing', plan: 'pilot', created_at: '2026-11-20T09:00:00Z', members: 1, ai_uses: 0 },
  ]
  const calls: { action: string; [k: string]: unknown }[] = []
  const api = (status: number) => vi.fn(async (u: string, init: { body: string }) => {
    if (!String(u).endsWith('/api/admin')) return new Response('{}', { status: 404 })
    const b = JSON.parse(init.body); calls.push(b)
    if (status !== 200) return new Response(JSON.stringify({ error: 'Not allowed.' }), { status })
    if (b.action === 'companies') return new Response(JSON.stringify(companies), { status: 200 })
    if (b.action === 'make_code') return new Response(JSON.stringify({ code: 'KQ7M2XWD4N' }), { status: 200 })
    return new Response('{"ok":true}', { status: 200 })
  })

  it('a non-admin sees nothing, not even a hint', async () => {
    setup(); calls.length = 0; vi.stubGlobal('fetch', api(403)); history.replaceState(null, '', '/app?admin=1')
    await wipeLocal(); render(<App />)
    await waitFor(() => expect(calls.length).toBe(1))
    await new Promise(r => setTimeout(r, 50))
    expect(screen.queryByText(/admin/i)).toBeNull()
    expect(screen.queryByText('Example Builders')).toBeNull()
  })

  it('a plan change that never reaches the server goes back, and says so', async () => {
    setup(); calls.length = 0; history.replaceState(null, '', '/app?admin=1')
    let down = false
    vi.stubGlobal('fetch', vi.fn(async (u: string, init: { body: string }) => {
      const b = JSON.parse(init.body); calls.push(b)
      if (b.action === 'set_plan' && down) throw new TypeError('Failed to fetch')
      return new Response(JSON.stringify(b.action === 'companies' ? companies : { ok: true }), { status: 200 })
    }))
    await wipeLocal(); render(<App />)
    const sel = () => screen.getByLabelText('Plan for Example Builders') as HTMLSelectElement
    await screen.findByText('Example Builders')
    down = true
    fireEvent.change(sel(), { target: { value: 'minerva' } })
    await screen.findByText(text('Couldn’t reach the server — nothing changed.'))
    expect(sel().value).toBe('none')
    // and an Undo that fails goes back too
    down = false
    fireEvent.change(sel(), { target: { value: 'pilot' } })
    await screen.findByText(text(/^Example Builders is now on Pilot\./))
    down = true
    click(screen.getByRole('button', { name: 'Undo' }))
    await screen.findByText(text('Couldn’t reach the server — nothing changed.'))
    expect(sel().value).toBe('pilot')
  })

  it('an admin sees the companies, sets a plan, and makes a code to copy', async () => {
    setup(); calls.length = 0; vi.stubGlobal('fetch', api(200)); history.replaceState(null, '', '/app?admin=1')
    const copy = vi.fn(async () => {}); Object.assign(navigator, { clipboard: { writeText: copy } })
    await wipeLocal(); render(<App />)
    const row = (await screen.findByText('Example Builders')).closest('tr') as HTMLElement
    expect(within(row).getByText('3')).toBeTruthy()        // members
    expect(within(row).getByText('7')).toBeTruthy()        // AI uses this month
    expect((within(row).getByLabelText('Plan for Example Builders') as HTMLSelectElement).value).toBe('none')
    fireEvent.change(within(row).getByLabelText('Plan for Example Builders'), { target: { value: 'minerva' } })
    await waitFor(() => expect(calls).toContainEqual({ action: 'set_plan', company: companies[0].id, plan: 'minerva' }))
    await screen.findByText(text(/^Example Builders is now on Minerva\./))
    click(screen.getByRole('button', { name: 'Undo' }))                      // no "are you sure": Undo or nothing
    await waitFor(() => expect(calls).toContainEqual({ action: 'set_plan', company: companies[0].id, plan: 'none' }))

    fireEvent.change(screen.getByLabelText('Firm name'), { target: { value: 'Sample Roofing' } })
    click(screen.getByRole('button', { name: 'Make code' }))
    await screen.findByText('KQ7M2XWD4N')
    expect(calls).toContainEqual({ action: 'make_code', firm: 'Sample Roofing' })
    click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(copy).toHaveBeenCalledWith('KQ7M2XWD4N'))
  })
})
