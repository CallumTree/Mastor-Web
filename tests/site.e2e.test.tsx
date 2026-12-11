/** On site, capture first: a phone opens straight onto the last job with Tap to talk, Photo and Dayworks; the rest is under More. */
import { describe, it, expect, afterEach, afterAll, beforeAll, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
// the test browser can't decode a photo: store it as it comes, as the diary test does
vi.mock('../src/lib/photos', async orig => {
  const real = await orig<typeof import('../src/lib/photos')>()
  return { ...real, savePhoto: (f: File) => real.saveImageBlob(f) }
})
// the test browser can't decode audio: the microphone hands back a finished WAV when stopped
vi.mock('../src/lib/voice', async orig => {
  const real = await orig<typeof import('../src/lib/voice')>()
  return { ...real, startRecording: async () => ({ stop: async () => new Blob(['RIFF-wav'], { type: 'audio/wav' }), cancel: () => {} }) }
})
import App from '../src/App'
import { SiteTab } from '../src/screens/SiteTab'
import { db, meta, wipeLocal } from '../src/lib/db'
import type { JobAlert } from '../src/lib/alerts'
import type { Job } from '../src/lib/types'

const click = (el: Element) => fireEvent.click(el)
const job = (o: Partial<Job> = {}): Job => ({ id: 'js', name: 'Ash Grove Road', client: 'Example Council', address: '4 Ash Grove Road', contractRef: '', poNumber: '', contractValue: 12500, uplift1: 0, uplift2: 0, workType: 'PPR', status: 'Active', photoId: null, createdAt: 1, ...o }) as Job
/** The phone kept this job (and its last tab) from yesterday; the app is opened cold at /app. */
const lastUsed = (id: string, tab = 'scope') => localStorage.setItem('mastor.place', JSON.stringify({ job: id, tabs: { [id]: tab } }))
const wide = (on: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width') ? !on : false, media: q, addEventListener() {}, removeEventListener() {} }))

beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } })
  vi.stubGlobal('MediaRecorder', class { state = 'inactive'; mimeType = 'audio/webm'; ondataavailable: unknown = null; onstop: (() => void) | null = null; start() { this.state = 'recording' } stop() { this.state = 'inactive'; this.onstop?.() } })
})
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 }))); await wipeLocal() })
afterAll(() => { vi.unstubAllGlobals() })

describe('site screen', () => {
  it('a phone with a last job opens on its site tab: Tap to talk, Photo, Dayworks, no money, one site line', async () => {
    wide(false)
    await db.putJob(job())
    // two things for site (no scope yet; a late to-do) and money ones (no PO) the site screen doesn't carry
    await db.putDiary({ id: 't1', jobId: 'js', date: '2020-01-02', type: 'todo', note: 'Meet Sam about the bathroom', labour: null, weather: '', mediaId: null, originalMediaId: null, room: '', voId: null, createdAt: 1 } as never)
    lastUsed('js')
    render(<App />)
    const talk = await screen.findByRole('button', { name: 'Tap to talk' })
    expect(screen.getByText('Ash Grove Road')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Dayworks/ })).toBeTruthy()
    expect(screen.getByText('Photo')).toBeTruthy()
    expect(new URLSearchParams(location.search).get('tab')).toBe('site')
    expect(document.body.textContent).not.toContain('£')
    expect(document.querySelectorAll('.kit-alert').length).toBe(1)
    expect(screen.getByText('1 to-do late')).toBeTruthy()   // the first site alert, a stop
    expect(screen.queryByText(/No PO/)).toBeNull()

    // Tap to talk: already recording, as Voice note was
    click(talk)
    expect(await screen.findByRole('button', { name: 'Stop and save' })).toBeTruthy()
    click(screen.getByRole('button', { name: 'Discard' }))
    fireEvent.click(document.querySelector('.sheet-bg')!)
    await waitFor(() => expect(document.querySelector('.sheet')).toBeNull())

    // Photo: saved to today, still on site, with Undo
    const photo = screen.getByLabelText('Photo') as HTMLInputElement
    fireEvent.change(photo, { target: { files: [new File(['p'], 'gutter.jpg', { type: 'image/jpeg' })] } })
    expect(await screen.findByText('Photo added to today’s diary')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tap to talk' })).toBeTruthy()
    await waitFor(async () => expect((await db.diary('js')).filter(d => d.type === 'photo').length).toBe(1))
    click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await db.diary('js')).filter(d => d.type === 'photo').length).toBe(0))

    // Dayworks: a new sheet, as from the capture menu
    click(screen.getByRole('button', { name: /Dayworks/ }))
    expect(await screen.findByText(/Dayworks DW 1/)).toBeTruthy()

    // Change → the jobs list
    cleanup(); render(<App />)
    click(await screen.findByRole('button', { name: /Change/ }))
    await screen.findByRole('button', { name: /Ash Grove Road/ })
    expect(screen.queryByRole('button', { name: 'Tap to talk' })).toBeNull()
  })

  it('a phone cold start opens site but keeps the job’s last tab: the wide screen still opens it on Vals', async () => {
    wide(false)
    await db.putJob(job())
    lastUsed('js', 'vals')
    render(<App />)
    await screen.findByRole('button', { name: 'Tap to talk' })
    expect(JSON.parse(localStorage.getItem('mastor.place')!).tabs.js).toBe('vals')
    cleanup(); history.replaceState(null, '', '/'); wide(true)
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Valuations' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Tap to talk' })).toBeNull()
  })

  it('an operative sees the same site screen with no £', async () => {
    wide(false)
    await meta.set('company', { id: 'c', name: 'Example Builders', user: 'u', role: 'operative' })
    await db.putJob(job())
    lastUsed('js')
    render(<App />)
    await screen.findByRole('button', { name: 'Tap to talk' })
    expect(document.body.textContent).not.toContain('£')
    click(screen.getByRole('button', { name: 'More' }))
    expect(screen.queryByRole('button', { name: 'Council VO' })).toBeNull()   // the client's VO import prices VOs: money only
    expect(screen.getByRole('button', { name: 'Variation' })).toBeTruthy()
  })

  it('the last job deleted → the jobs list', async () => {
    wide(false)
    await db.putJob(job({ id: 'other', name: 'Other Street' }))
    lastUsed('gone')
    render(<App />)
    await screen.findByRole('button', { name: /Other Street/ })
    expect(screen.queryByRole('button', { name: 'Tap to talk' })).toBeNull()
  })

  it('no last job → the jobs list', async () => {
    wide(false)
    await db.putJob(job())
    render(<App />)
    await screen.findByRole('button', { name: /Ash Grove Road/ })
    expect(screen.queryByRole('button', { name: 'Tap to talk' })).toBeNull()
  })

  it('on a wide screen the last job opens where it was, as before', async () => {
    wide(true)
    await db.putJob(job())
    await db.putScope({ id: 's1', jobId: 'js', code: 'A1', description: 'Masonry paint', room: 'Front', qty: 10, unit: 'SM', rate: 5, valuationId: null, order: 1, createdAt: 1 })
    lastUsed('js', 'scope')
    render(<App />)
    await screen.findByText('Masonry paint')
    expect(screen.queryByRole('button', { name: 'Tap to talk' })).toBeNull()
    click(screen.getByRole('button', { name: 'Capture' }))   // the capture menu, as today
    expect(await screen.findByText(/^Capture · /)).toBeTruthy()
  })

  it('the capture key on a phone opens the site tab; More holds Video, Variation, Council VO and Note', async () => {
    wide(false)
    await db.putJob(job({ poNumber: 'PO1' }))
    render(<App />)
    click(await screen.findByRole('button', { name: /Ash Grove Road/ }))
    click(await screen.findByRole('button', { name: 'Capture' }))
    await screen.findByRole('button', { name: 'Tap to talk' })
    expect(screen.queryByText(/^Capture · /)).toBeNull()   // no menu: the site tab is the capture

    const more = () => { if (!screen.queryByRole('button', { name: 'Variation' })) click(screen.getByRole('button', { name: 'More' })) }
    more()
    // Video: saved to today, still on site
    fireEvent.change(screen.getByLabelText('Video'), { target: { files: [new File(['v'], 'leak.mp4', { type: 'video/mp4' })] } })
    expect(await screen.findByText('Video added to today’s diary')).toBeTruthy()
    await waitFor(async () => expect((await db.diary('js')).filter(d => d.type === 'video').length).toBe(1))

    more(); click(screen.getByRole('button', { name: 'Variation' }))
    expect(await screen.findByRole('heading', { name: 'Log variation' })).toBeTruthy()
    click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Log variation' })).toBeNull())

    more(); click(screen.getByRole('button', { name: 'Council VO' }))
    expect(await screen.findByRole('dialog', { name: 'Import VOs' })).toBeTruthy()
    click(within(screen.getByRole('dialog', { name: 'Import VOs' })).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Import VOs' })).toBeNull())

    more(); click(screen.getByRole('button', { name: 'Note' }))
    expect(await screen.findByPlaceholderText(/what happened on site today/i)).toBeTruthy()
  })

  it('with 8 alerts only one site line shows', () => {
    const a = (i: number, site: boolean): JobAlert => ({ kind: i % 2 ? 'warn' : 'stop', text: `Alert ${i}`, info: `Why ${i}`, hint: '', place: 'scope', site })
    const alerts = [a(0, false), a(1, false), a(2, true), a(3, false), a(4, true), a(5, true), a(6, false), a(7, true)]
    render(<SiteTab job={job()} alerts={alerts} onVoice={() => {}} onPhoto={() => {}} onDayworks={() => {}} onJobs={() => {}} onOpenJob={() => {}} more={[]} />)
    expect(document.querySelectorAll('.kit-alert').length).toBe(1)
    expect(screen.getByText('Alert 2')).toBeTruthy()
  })
  it('a voice note recorded on the site tab, at phone width, is saved to today’s diary', async () => {
    wide(false)
    await db.putJob(job())
    lastUsed('js')
    render(<App />)
    click(await screen.findByRole('button', { name: 'Tap to talk' }))
    click(await screen.findByRole('button', { name: 'Stop and save' }))
    await waitFor(async () => expect((await db.diary('js')).filter(d => d.type === 'voice')).toHaveLength(1))
    const [v] = (await db.diary('js')).filter(d => d.type === 'voice')
    const { dayKey } = await import('../src/lib/dates')
    expect(v.date).toBe(dayKey())
    expect(await db.photo(v.mediaId!)).toBeTruthy()   // the recording itself is on the device
    await waitFor(() => expect(document.querySelector('.sheet')).toBeNull())
    expect(screen.getByRole('button', { name: 'Tap to talk' })).toBeTruthy()   // still on site
  })
})
