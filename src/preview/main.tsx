/**
 * DEV ONLY (served by `vite`, never built: preview.html is not in vite.config rollupOptions.input).
 * Renders the real App on the device store, seeded with sample data, with no sign-in Gate and no cloud: it is
 * what scripts/shots.mjs photographs. Each load wipes the device store and re-seeds it, through db.ts's own
 * functions. `?role=operative` signs in as an operative (no money); anything else is the owner.
 * It shares the dev app's origin, so its IndexedDB too: it refuses to wipe a store it didn't seed itself (a real
 * company signed in, or jobs on the device without the preview's own mark), so it can never eat real local data.
 */
import { createRoot } from 'react-dom/client'
import '@fontsource/cinzel/600.css'
import '@fontsource-variable/inter-tight'
import '@fontsource-variable/jetbrains-mono'
import App from '../App'
import '../styles.css'
import { db, meta, wipeLocal } from '../lib/db'
import { addDays, dayKey } from '../lib/dates'
import { blankSettings, type DiaryEntry, type Job, type ScopeItem, type Valuation, type Variation } from '../lib/types'

const DAY = 86_400_000
const now = Date.now()
const today = dayKey()
const ago = (d: number) => addDays(today, -d)
const at = (d: number) => now - d * DAY

export const IDS = { college: 'job-college-park', windsor: 'job-windsor-road', preselly: 'job-preselly-road' }

const job = (o: Partial<Job> & Pick<Job, 'id' | 'name' | 'contractValue'>): Job => ({
  client: 'Example Council', address: '', contractRef: '', poNumber: '', uplift1: 0, uplift2: 0, workType: 'PPR', status: 'Active', photoId: null, createdAt: now - 60 * DAY, ...o,
})
const line = (jobId: string, n: number, code: string, description: string, room: string, qty: number, unit: string, rate: number, valuationId: string | null = null): ScopeItem =>
  ({ id: `${jobId}-s${n}`, jobId, code, description, room, qty, unit, rate, valuationId, order: n, createdAt: now - 50 * DAY })
const vo = (jobId: string, n: number, o: Partial<Variation>): Variation =>
  ({ id: `${jobId}-vo${n}`, jobId, number: n, description: '', room: '', qty: null, unit: '', rate: null, code: '', reason: '', clientRef: '', status: 'Identified', photoIds: [], dateRaised: at(8), ...o })
const day = (jobId: string, date: string, note: string, labour: number, weather: string): DiaryEntry =>
  ({ id: `day:${jobId}:${date}`, jobId, date, type: 'day', note, labour, weather, mediaId: null, originalMediaId: null, room: '', voId: null, createdAt: Date.parse(date) })
const todo = (jobId: string, id: string, date: string, note: string): DiaryEntry =>
  ({ id, jobId, date, type: 'todo', note, labour: null, weather: '', mediaId: null, originalMediaId: null, room: '', voId: null, createdAt: now - 12 * DAY })
const event = (jobId: string, id: string, date: string, note: string): DiaryEntry =>
  ({ id, jobId, date, type: 'event', note, labour: null, weather: '', mediaId: null, originalMediaId: null, room: '', voId: null, createdAt: now - 12 * DAY })

/** A stand-in site photo (brick and sky), drawn here so the diary has pictures without shipping any. */
async function fakePhoto(seed: number): Promise<Blob> {
  const c = document.createElement('canvas'); c.width = 640; c.height = 480
  const g = c.getContext('2d')!
  g.fillStyle = seed % 2 ? 'lightslategray' : 'darkgray'; g.fillRect(0, 0, 640, 200)
  g.fillStyle = 'sienna'; g.fillRect(0, 200, 640, 280)
  g.strokeStyle = 'tan'; g.lineWidth = 3
  for (let y = 200, r = 0; y < 480; y += 28, r++) { g.beginPath(); g.moveTo(0, y); g.lineTo(640, y); g.stroke(); for (let x = (r % 2) * 40; x < 640; x += 80) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 28); g.stroke() } }
  g.fillStyle = 'dimgray'; g.fillRect(120 + seed * 60, 260, 170, 220)
  return new Promise(res => c.toBlob(b => res(b!), 'image/jpeg', 0.8))
}

/** The preview's own mark on the device store: only a store carrying it (or an empty one) may be wiped. */
const SEEDED = 'preview-seeded'

async function seed(role: string) {
  if (!(await meta.get<boolean>(SEEDED)) && ((await meta.get('company')) || (await db.jobs()).length))
    throw new Error('this browser holds real Mastor data, so the preview will not wipe it. Open preview.html in a separate browser profile or a private window.')
  await wipeLocal()
  await meta.set(SEEDED, true)
  const { college, windsor, preselly } = IDS

  // 32 College Park: £40,159.68 contract; BoQ with uplifts is £3,555.49 over it; VAL I agreed, not yet invoiced
  await db.putJob(job({ id: college, name: '32 College Park', address: 'Neyland, Milford Haven', contractRef: 'CP/2026/32', poNumber: 'PO-48213', contractValue: 40159.68 }))
  for (const s of [
    line(college, 1, '0412A', 'Scaffold: erect, maintain and strike', 'External', 1, 'ITEM', 4315.09, 'val-college-1'),
    line(college, 2, '0620B', 'Strip and re-felt flat roof', 'Roof', 42, 'M2', 148.90, 'val-college-1'),
    line(college, 3, '0644C', 'Replace fascia and soffit, PVC', 'External', 36, 'M', 98.45, 'val-college-1'),
    line(college, 4, '1105D', 'Kitchen strip out and refit', 'Kitchen', 1, 'ITEM', 11250.00),
    line(college, 5, '1210E', 'Bathroom refit, level-access shower', 'Bathroom', 1, 'ITEM', 7840.50),
    line(college, 6, '1450F', 'Rewire and new consumer unit', 'Whole house', 1, 'ITEM', 5295.58),
    line(college, 7, '1801G', 'Decorate throughout, two coats', 'Whole house', 160, 'M2', 32.60),
  ]) await db.putScope(s)
  const v1: Valuation = { id: 'val-college-1', jobId: college, number: 1, status: 'Issued', createdAt: at(30), issuedAt: at(24), review: { sentAt: at(24), rounds: 1, agreedAt: at(18) } }
  await db.putValuation(v1)
  await db.putVariation(vo(college, 1, { description: 'Replace rotten joists found under bathroom floor', room: 'Bathroom', qty: 12, unit: 'M', reason: 'Found on strip out; not in the BoQ' }))
  await db.putVariation(vo(college, 2, { description: 'Extra radiator and pipework to rear bedroom', room: 'Bedroom 2', rate: 385, unit: 'NO', code: '1510K', reason: 'Instructed on site by the client' }))
  for (const d of [
    day(college, ago(0), 'First fix electrics started upstairs. Kitchen units delivered, stored in the garage.', 3, 'Overcast'),
    day(college, ago(1), 'Felt laid to the flat roof, edges to be finished tomorrow. Joists exposed under the bathroom floor: photographed.', 4, 'Dry'),
    day(college, ago(2), 'Scaffold altered at the gable for the fascia work.', 3, 'Showers'),
    todo(college, 'todo-college-1', ago(5), 'Meet the client about the bathroom floor'),
    todo(college, 'todo-college-2', addDays(today, 2), 'Order the shower tray'),
    event(college, 'event-college-1', addDays(today, 3), 'Kitchen refit starts'),
  ]) await db.putDiary(d)
  for (const [i, note] of ['Joists under the bathroom floor, rotten at the wall plate', 'Felt laid, east slope'].entries()) {
    const mediaId = `photo-college-${i}`
    await db.putPhoto(mediaId, await fakePhoto(i))
    await db.putDiary({ id: `diary-photo-college-${i}`, jobId: college, date: ago(1), type: 'photo', note, labour: null, weather: '', mediaId, originalMediaId: null, room: i ? 'Roof' : 'Bathroom', voId: null, createdAt: at(1) + i })
  }
  await db.putDiary({ id: 'note-college-1', jobId: college, date: ago(10), type: 'note', note: 'Client prefers calls after 4pm. Key is with the neighbour at number 30.', labour: null, weather: '', mediaId: null, originalMediaId: null, room: '', voId: null, category: 'Client', pinned: true, createdAt: at(10) })

  // Windsor Road: £159,310.47, no PO yet; VAL I paid; VAL II late with work ticked in
  await db.putJob(job({ id: windsor, name: 'Windsor Road', address: '4 to 12 Windsor Road', contractRef: 'WR/2026/09', poNumber: '', contractValue: 159310.47, createdAt: now - 120 * DAY }))
  for (const s of [
    line(windsor, 1, '0105A', 'Strip out and make good', 'All flats', 1, 'ITEM', 38500.00, 'val-windsor-1'),
    line(windsor, 2, '0210B', 'New windows and doors, double glazed', 'External', 220, 'M2', 112.35, 'val-windsor-2'),
    line(windsor, 3, '0340C', 'Replaster walls and ceilings', 'All flats', 1, 'ITEM', 42000.00),
    line(windsor, 4, '0455D', 'New kitchens, supply and fit', 'All flats', 95, 'M', 187.50),
    line(windsor, 5, '0560E', 'Communal decoration and flooring', 'Communal', 1, 'ITEM', 21430.00),
    line(windsor, 6, '0010P', 'Preliminaries and welfare', 'General', 1, 'ITEM', 14850.97, 'val-windsor-1'),
  ]) await db.putScope(s)
  await db.putValuation({ id: 'val-windsor-1', jobId: windsor, number: 1, status: 'Issued', createdAt: at(100), issuedAt: at(95), review: { sentAt: at(95), rounds: 1, agreedAt: at(90) },
    invoiceNumber: 'EB-0041', invoiceDate: at(90), invoiceVatRate: 20, paidAt: at(60), paidAmount: 64021.16 })
  await db.putValuation({ id: 'val-windsor-2', jobId: windsor, number: 2, status: 'Open', createdAt: at(40), issuedAt: null })
  for (const d of [day(windsor, ago(0), 'Windows going in to flats 6 to 8.', 6, 'Dry'), day(windsor, ago(1), 'Plasterers started flat 4.', 5, 'Dry'), todo(windsor, 'todo-windsor-1', addDays(today, 1), 'Chase the council for the PO')]) await db.putDiary(d)

  // Preselly Road: £42,628.73, not started
  await db.putJob(job({ id: preselly, name: 'Preselly Road', address: '18 Preselly Road', contractRef: 'PR/2026/14', poNumber: 'PO-48377', contractValue: 42628.73, createdAt: now - 3 * DAY }))
  for (const s of [
    line(preselly, 1, '0120A', 'Strip roof coverings and battens', 'Roof', 96, 'M2', 54.20),
    line(preselly, 2, '0125B', 'New roof tiles and membrane', 'Roof', 96, 'M2', 187.65),
    line(preselly, 3, '0310C', 'Replace rainwater goods', 'External', 48, 'M', 61.75),
    line(preselly, 4, '0720D', 'Rear extension: groundworks and slab', 'Rear', 1, 'ITEM', 14960.03),
  ]) await db.putScope(s)
  await db.putDiary(event(preselly, 'event-preselly-1', addDays(today, 12), 'Start on site'))

  await db.putSettings({ ...blankSettings(), name: 'Example Builders Ltd', address: '1 Yard Road, Haverfordwest', email: 'office@example.com', phone: '01437 000000', vatNumber: 'GB000000000',
    bankName: 'Example Bank', accountName: 'Example Builders Ltd', sortCode: '00-00-00', accountNumber: '00000000', nextInvoiceNumber: 42, updatedAt: now })
  await meta.set('company', { id: 'c1', name: 'Example Builders Ltd', user: 'u1', role: role === 'operative' ? 'operative' : 'owner' })
}

const params = new URLSearchParams(location.search)
const root = createRoot(document.getElementById('root')!)
seed(params.get('role') ?? 'owner').then(() => root.render(<App />), e => { document.body.textContent = 'Preview seed failed: ' + (e instanceof Error ? e.message : String(e)) })
