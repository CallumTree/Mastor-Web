import { useEffect, useState } from 'react'
import { PHONE, isWide } from './wide'

/** Is this screen the office's (≥ 1024 px)? Kept up to date as the window is resized or the tablet turned. */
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
