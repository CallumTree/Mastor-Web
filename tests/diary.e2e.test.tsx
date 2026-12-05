/**
 * Diary, end to end through the real screens: day note + labour persist, day pager, ⊕ capture,
 * video + photo capture, caption, raise VO from a photo (evidence attached), deleting the diary
 * photo leaves the VO's evidence intact.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { render, screen, within, fireEvent, waitFor, cleanup } from '@testing-library/react'

// jsdom has no image decoding, so photos are stored as-is (the real app resizes them first)
vi.mock('../src/lib/photos', async orig => {
  const real = await orig<typeof import('../src/lib/photos')>()
  return { ...real, savePhoto: (f: File) => real.saveImageBlob(f) }
})
import App from '../src/App'
import { db } from '../src/lib/db'

const click = (el: Element) => fireEvent.click(el)
const openToday = async () => click(await screen.findByRole('button', { name: /today’s site (day|diary)/i }))   // the Diary tab opens on the job's line; today's site day is one tap
const nav = (name: string) => click(screen.getAllByRole('button').find(b => b.closest('nav') && b.textContent?.toLowerCase().includes(name))!)
const pick = (input: Element, file: File) => fireEvent.change(input, { target: { files: [file] } })

beforeAll(() => { vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 }))) })

describe('site diary', () => {
  it('note, labour, photos, video, mark-up link, raise VO, safe delete', async () => {
    render(<App />)
    await screen.findByRole('img', { name: 'MASTOR' })
    click(await screen.findByRole('button', { name: /set it up by hand/i }))   // no client pack in this test: the job is set up by hand
    fireEvent.change(screen.getByLabelText('Job name *'), { target: { value: 'Diary Close' } })
    click(screen.getByRole('button', { name: 'Create job' }))
    await screen.findByText('Diary Close')

    // --- day note + labour
    nav('diary')
    await openToday()
    await screen.findByText(/^(Today|Yesterday) · /)
    const note = screen.getByPlaceholderText(/what happened on site today/i)
    fireEvent.change(note, { target: { value: 'Stripped out kitchen, skip swapped' } }); fireEvent.blur(note)
    click(screen.getByRole('button', { name: /more operatives/i }))
    await waitFor(() => expect(screen.getByText('1')).toBeTruthy())
    click(screen.getByRole('button', { name: /more operatives/i }))
    await waitFor(() => expect(screen.getByText('2')).toBeTruthy())

    // --- video + photo into today
    const inputs = () => [...document.querySelectorAll('input[type=file]')] as HTMLInputElement[]
    pick(inputs().find(i => i.accept === 'video/*')!, new File(['v'], 'clip.mp4', { type: 'video/mp4' }))
    await screen.findByRole('button', { name: /open video/i })
    pick(inputs().find(i => i.accept === 'image/*')!, new File(['p'], 'joist.jpg', { type: 'image/jpeg' }))
    await screen.findByRole('button', { name: /open photo/i })
    expect(screen.getByText(/photos, video & voice \(2\)/i)).toBeTruthy()

    // --- caption + raise VO from the photo
    click(screen.getByRole('button', { name: /open photo/i }))
    fireEvent.change(await screen.findByLabelText(/caption/i), { target: { value: 'Rotten joist under bath' } })
    click(screen.getByRole('button', { name: /raise vo from this photo/i }))
    const desc = await screen.findByLabelText(/extra work/i) as HTMLTextAreaElement
    expect(desc.value).toBe('Rotten joist under bath')          // pre-filled from the caption
    click(screen.getAllByRole('button', { name: /^log variation$/i }).at(-1)!)
    await waitFor(() => expect(document.querySelector('.sheet')).toBeNull())
    const [vo] = (await db.jobs()).length ? await db.variations((await db.jobs()).find(j => j.name === 'Diary Close')!.id) : []
    expect(vo.description).toBe('Rotten joist under bath')
    expect(vo.photoIds.length).toBe(1)
    await screen.findByText('VO')                                // badge on the diary photo

    // --- deleting the diary photo keeps the VO's evidence
    // one tap, no "are you sure?": Undo brings it back with its picture, which is only removed once Undo has gone
    click(screen.getByRole('button', { name: /open photo/i }))
    const shot = (await db.diary(vo.jobId)).find(d => d.type === 'photo')!
    click(await screen.findByRole('button', { name: /delete this photo/i }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /open photo/i })).toBeNull())
    expect(screen.getByText('Photo deleted')).toBeTruthy()
    expect(await db.photo(shot.mediaId!)).toBeTruthy()
    click(screen.getByRole('button', { name: 'Undo' }))
    click(await screen.findByRole('button', { name: /open photo/i }))
    click(await screen.findByRole('button', { name: /delete this photo/i }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /open photo/i })).toBeNull())
    expect(await db.photo(vo.photoIds[0])).toBeTruthy()

    // --- day pager (the other days are on the job's line, not listed again under the day)
    click(screen.getByRole('button', { name: /previous day/i }))
    await screen.findByText(/^Yesterday · /)
    expect(screen.queryByText(/recent days/i)).toBeNull()

    // --- one kind of note: ⊕ capture (on a phone, the site tab's More) offers "Note" (on record); today's site log is the Diary tab
    nav('scope')
    click(screen.getByRole('button', { name: 'Capture' }))
    click(await screen.findByRole('button', { name: 'More' }))
    expect(await screen.findByRole('button', { name: /^Note$/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /diary note|job note/i })).toBeNull()
    click(screen.getByRole('button', { name: 'More' }))
    // on a phone the site tab has the app's tabs (Site · Jobs · Plan) in place of the job's dock: back in through Jobs
    click(within(screen.getByRole('navigation', { name: 'Mastor' })).getByRole('button', { name: 'Jobs' }))
    click(await screen.findByRole('button', { name: /Diary Close/ }))
    nav('diary')
    await openToday()
    await screen.findByText(/^(Today|Yesterday) · /)

    // --- survives a reload
    cleanup(); render(<App />)
    await screen.findByRole('heading', { name: 'Diary Close' })   // still in the job after the reload
    nav('diary')
    await openToday()
    expect(((await screen.findByPlaceholderText(/what happened on site today/i)) as HTMLTextAreaElement).value).toBe('Stripped out kitchen, skip swapped')
    expect(screen.getByText('2')).toBeTruthy()
  })
})
