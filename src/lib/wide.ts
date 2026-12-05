/** Phones and small tablets are below 1024 px; the office (laptop, iPad landscape) is at or above it. No React here:
 *  place.ts uses it, and place.ts goes into the server's bundle (api/mcp.js). */
export const PHONE = '(max-width: 1023px)'

/** Is this screen the office's (≥ 1024 px)? Without matchMedia (old browsers, the test browser) it's taken as a phone. */
export function isWide(): boolean {
  try { return typeof window.matchMedia === 'function' && !window.matchMedia(PHONE).matches } catch { return false }
}
