import { useEffect, useState } from 'react'

/** Phones and small tablets are below 1024 px; the office (laptop, iPad landscape) is at or above it. */
const PHONE = '(max-width: 1023px)'

/** Is this screen the office's (≥ 1024 px)? Without matchMedia (old browsers, the test browser) it's taken as a phone. */
export function isWide(): boolean {
  try { return typeof window.matchMedia === 'function' && !window.matchMedia(PHONE).matches } catch { return false }
}

/** The same, kept up to date as the window is resized or the tablet turned. */
export function useWide(): boolean {
  const [wide, setWide] = useState(isWide)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(PHONE)
    const on = () => setWide(!mq.matches)
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return wide
}
