/** The shared kit: alert rows with (i), the progress bar and the ring. */
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { ProgressBar, ProgressRing } from '../src/components/Kit'
import { AlertList } from '../src/components/AlertRow'

afterEach(cleanup)

const alerts = [
  { id: 'a', job: 'Ash Grove Road', text: 'No PO', info: 'Info about the PO', tone: 'stop' as const },
  { id: 'b', job: 'Ash Grove Road', text: 'Valuation late', info: 'Info about the valuation', tone: 'warn' as const },
  { id: 'c', text: 'Create the invoice', info: 'Info about the invoice', tone: 'do' as const },
]

describe('AlertList', () => {
  it('opens one (i) at a time and closes on a second tap', () => {
    render(<AlertList alerts={alerts} />)
    const eyes = screen.getAllByRole('button', { name: /^What “.+” means$/ })
    expect(eyes).toHaveLength(3)
    // each (i) is named for its alert and points at its own info
    expect(eyes.map(e => e.getAttribute('aria-label'))).toEqual(['What “No PO” means', 'What “Valuation late” means', 'What “Create the invoice” means'])
    expect(new Set(eyes.map(e => e.getAttribute('aria-controls'))).size).toBe(3)
    expect(eyes.every(e => document.getElementById(e.getAttribute('aria-controls')!))).toBe(true)
    fireEvent.click(eyes[1])
    expect(screen.getByText('Info about the valuation')).toBeTruthy()
    expect(screen.queryByText('Info about the PO')).toBeNull()
    expect(eyes[1].getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(eyes[0])
    expect(screen.getByText('Info about the PO')).toBeTruthy()
    expect(screen.queryByText('Info about the valuation')).toBeNull()
    expect(eyes[0].getAttribute('aria-expanded')).toBe('true')
    expect(eyes[1].getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(eyes[0])
    expect(screen.queryByText('Info about the PO')).toBeNull()
    expect(eyes[0].getAttribute('aria-expanded')).toBe('false')
  })
  it('tapping the row text calls onOpen with the id', () => {
    const seen: string[] = []
    render(<AlertList alerts={alerts} onOpen={id => seen.push(id)} />)
    fireEvent.click(screen.getByText('Valuation late'))
    expect(seen).toEqual(['b'])
  })
})

describe('AlertList hint', () => {
  it('shows the next step only while the (i) is open', () => {
    render(<AlertList alerts={[{ id: 'h', text: 'Orders late', info: 'Late info', hint: 'ORD-7 12 High St', tone: 'stop' }]} />)
    expect(screen.queryByText(/ORD-7/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^What “.+” means$/ }))
    expect(screen.getByText('Late info')).toBeTruthy()
    expect(screen.getByText(/Next: ORD-7 12 High St/)).toBeTruthy()
  })
})

describe('ProgressRing', () => {
  it('carries its figure in the middle: 35% over agreed, or 3 of 7 over lines done', () => {
    render(<ProgressRing pct={35} caption="agreed" centre={{ big: '35%', small: 'agreed' }} />)
    expect(document.querySelector('.kit-ring-big')!.textContent).toBe('35%')
    expect(document.querySelector('.kit-ring-small')!.textContent).toBe('agreed')
    cleanup()
    render(<ProgressRing pct={43} caption="done" centre={{ big: '3 of 7', small: 'lines done' }} />)
    expect(screen.getByText('3 of 7')).toBeTruthy(); expect(screen.getByText('lines done')).toBeTruthy()
  })
  it('reads 0% for NaN and clamps at 100%', () => {
    render(<ProgressRing pct={NaN} caption="agreed" />)
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('0% agreed')
    cleanup()
    render(<ProgressRing pct={140} caption="agreed" />)
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('100% agreed')
  })
})

describe('ProgressBar', () => {
  it('exposes the value and clamps', () => {
    render(<ProgressBar pct={35} label="Job agreed" />)
    const bar = screen.getByRole('progressbar', { name: 'Job agreed' })
    expect(bar.getAttribute('aria-valuenow')).toBe('35')
    cleanup()
    render(<ProgressBar pct={-5} label="x" />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0')
  })
})
