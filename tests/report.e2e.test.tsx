import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

// Errors are reported to the server so a break shows in Vercel's runtime errors, and Help has a way to report a problem.
vi.mock('../src/lib/supabase', () => ({ authHeader: async () => ({ authorization: 'Bearer tok' }), supabase: {} }))

type Posted = { url: string; init: RequestInit; body: any }
let posted: Posted[] = []
const mockFetch = () => vi.fn(async (url: string, init: RequestInit = {}) => { posted.push({ url: String(url), init, body: JSON.parse(String(init.body ?? '{}')) }); return new Response('{}', { status: 200 }) })

// window listeners added by one test must not outlive it (each test loads a fresh copy of the module)
const added: [string, EventListener][] = []
const realAdd = window.addEventListener.bind(window)
beforeEach(async () => {
  posted = []
  window.addEventListener = ((t: string, f: EventListener, o?: unknown) => { added.push([t, f]); realAdd(t, f, o as boolean) }) as typeof window.addEventListener
  vi.resetModules()
  vi.stubEnv('VITE_RELEASE', 'abc1234')
  vi.stubGlobal('fetch', mockFetch())
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { added.splice(0).forEach(([t, f]) => window.removeEventListener(t, f)); window.addEventListener = realAdd as typeof window.addEventListener; cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const tick = () => new Promise(r => setTimeout(r, 20))

describe('error reporting', () => {
  it('a thrown render error posts to /api/report-error with the release', async () => {
    const { ProblemBoundary } = await import('../src/components/Problem')
    const Broken = () => { throw new Error('bad row') }
    render(<ProblemBoundary><Broken /></ProblemBoundary>)
    await tick()
    expect(posted).toHaveLength(1)
    expect(posted[0].url).toBe('/api/report-error')
    expect(posted[0].init.method).toBe('POST')
    expect((posted[0].init.headers as Record<string, string>).authorization).toBe('Bearer tok')
    expect(posted[0].body.message).toBe('bad row')
    expect(posted[0].body.release).toBe('abc1234')
    expect(typeof posted[0].body.where).toBe('string')
  })

  it('the same message twice inside 10 seconds is reported once', async () => {
    const { reportError } = await import('../src/lib/report')
    await reportError(new Error('same'), 'test'); await reportError(new Error('same'), 'test'); await reportError(new Error('different'), 'test')
    expect(posted.map(p => p.body.message)).toEqual(['same', 'different'])
  })

  it('offline: nothing is sent, and nothing throws', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const { reportError } = await import('../src/lib/report')
    await expect(reportError(new Error('no signal'), 'test')).resolves.toBeUndefined()
    expect(posted).toHaveLength(0)
  })

  it('reporting that itself fails does not throw or loop', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const { reportError, installErrorReporting } = await import('../src/lib/report')
    installErrorReporting()
    await expect(reportError(new Error('boom'), 'test')).resolves.toBeUndefined()
    await tick()
    expect((fetch as any).mock.calls).toHaveLength(1)
  })

  it('window error and unhandledrejection events are reported once installed', async () => {
    const { installErrorReporting } = await import('../src/lib/report')
    installErrorReporting()
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('uncaught one'), message: 'uncaught one' }))
    const ev = new Event('unhandledrejection') as PromiseRejectionEvent
    Object.defineProperty(ev, 'reason', { value: new Error('rejected one') })
    window.dispatchEvent(ev)
    await tick()
    expect(posted.map(p => p.body.message).sort()).toEqual(['rejected one', 'uncaught one'])
  })

  it('never sends more than 20 a minute, whatever the text; cross-origin "Script error." is ignored', async () => {
    const { reportError, installErrorReporting } = await import('../src/lib/report')
    installErrorReporting()
    for (let i = 0; i < 25; i++) await reportError(new Error(`distinct ${i}`), 'test')
    expect(posted).toHaveLength(20)
    const before = posted.length
    window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.' }))
    await tick()
    expect(posted).toHaveLength(before)
  })

  it('redacts emails and tokens before storing, and keeps Safari frames and half-emoji safe', async () => {
    const { reportError, recentErrors } = await import('../src/lib/report')
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJl'
    const e = new Error(`failed for name@example.co.uk with ${jwt}`)
    e.stack = 'render@https://mastor.example/assets/index-abc123.js:1:2\nBearer abc.def'
    await reportError(e, 'test')
    const m = recentErrors()[0]
    expect(m.message).toBe('failed for [email] with [token]')
    expect(m.stack).toContain('render@https://mastor.example/assets/index-abc123.js:1:2')
    expect(m.stack).toContain('Bearer [token]')
    expect(posted[0].body.message).toBe(m.message)
    await reportError(new Error('a'.repeat(499) + '\u{1F600}'), 'test')   // the cut falls inside the emoji
    expect(() => encodeURIComponent(recentErrors()[1].message)).not.toThrow()
  })

  it('keeps only the last 5 errors in memory', async () => {
    const { reportError, recentErrors } = await import('../src/lib/report')
    for (let i = 1; i <= 7; i++) await reportError(new Error(`e${i}`), 'test')
    expect(recentErrors().map(e => e.message)).toEqual(['e3', 'e4', 'e5', 'e6', 'e7'])
  })
})

describe('Help: support', () => {
  it('with a support address: shows it and a Report a problem link carrying the last errors and sync state', async () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', 'support@mastor.example')
    const { reportError } = await import('../src/lib/report')
    await reportError(new Error('first thing broke'), 'test'); await reportError(new Error('second thing broke'), 'test')
    const { HelpSheet } = await import('../src/screens/Help')
    render(<HelpSheet onClose={() => {}} />)
    expect(screen.getByText('support@mastor.example')).toBeTruthy()
    const a = screen.getByRole('link', { name: 'Report a problem' }) as HTMLAnchorElement
    expect(a.href.startsWith('mailto:support@mastor.example?')).toBe(true)
    const body = decodeURIComponent(a.href.split('body=')[1])
    expect(body).toMatch(/first thing broke/); expect(body).toMatch(/second thing broke/)
    expect(body).toMatch(/abc1234/); expect(body).toMatch(/waiting/i); expect(body).toMatch(/Last sync/i)
  })

  it('the Report a problem link fits 1800 characters: oldest errors drop first, and half an emoji cannot throw', async () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', 'support@mastor.example')
    const { reportError } = await import('../src/lib/report')
    for (let i = 1; i <= 5; i++) await reportError(new Error(`err${i} ` + '\u{1F600}'.repeat(150) + 'é'.repeat(100)), 'test')
    const { reportLink } = await import('../src/screens/Help')
    const url = reportLink()
    expect(url.length).toBeLessThanOrEqual(1800)
    const body = decodeURIComponent(url.split('body=')[1])
    expect(body).toMatch(/err5/); expect(body).not.toMatch(/err1 /)
    expect(body.indexOf('err5')).toBeLessThan(body.indexOf('err4') < 0 ? Infinity : body.indexOf('err4'))
  })

  it('with no support address: no support row and no Report a problem link', async () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', '')
    const { HelpSheet } = await import('../src/screens/Help')
    render(<HelpSheet onClose={() => {}} />)
    expect(screen.queryByRole('link', { name: 'Report a problem' })).toBeNull()
    expect(screen.queryByText(/Stuck\?/)).toBeNull()
  })
})
