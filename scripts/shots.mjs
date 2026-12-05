/**
 * Dev-only: photographs every redesigned screen from the preview harness (preview.html, src/preview/main.tsx).
 * Needs `npm run dev` running (or set BASE) and the system Chrome (CHROME). Writes PNGs to docs/superpowers/reviews/shots/.
 *   npm run dev -- --port 5199 &   then   node scripts/shots.mjs
 */
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'

const BASE = process.env.BASE ?? 'http://localhost:5199'
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome'
const OUT = 'docs/superpowers/reviews/shots'
const COLLEGE = 'job-college-park'
mkdirSync(OUT, { recursive: true })

const PHONE = { width: 390, height: 844 }, LAPTOP = { width: 1280, height: 900 }
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] })
const problems = []

/** One fresh browser context (a clean device store) per shot: load the preview at `query`, run `steps`, photograph. */
async function shot(name, size, query, steps = async () => {}, full = false) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, hasTouch: size === PHONE, isMobile: size === PHONE, reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  page.on('pageerror', e => problems.push(`${name}: page error: ${e.message}`))
  await page.goto(`${BASE}/preview.html${query}`)
  await page.waitForSelector('nav, .site, [role=img]', { timeout: 15000 })
  await page.waitForTimeout(1200)
  await steps(page)
  await page.waitForTimeout(500)
  // overflow check: anything wider than the screen
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (wide > 0) problems.push(`${name}: page scrolls sideways by ${wide}px`)
  const text = await page.evaluate(() => document.body.innerText)
  if (/NaN|undefined|\[object/.test(text)) problems.push(`${name}: NaN / undefined / [object] in the text`)
  if (name.includes('operative') && /£/.test(text)) problems.push(`${name}: a £ on an operative screen`)
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full })
  await ctx.close()
  console.log('shot', name)
}
const job = (tab, role) => `?job=${COLLEGE}${tab ? `&tab=${tab}` : ''}${role ? `&role=${role}` : ''}`
const tap = (name, exact = true) => async p => { await p.getByRole('button', { name, exact }).first().click() }

// phone 390x844, owner
await shot('phone-site', PHONE, job('site'))
await shot('phone-site-alert-info', PHONE, job('site'), async p => { await p.getByRole('button', { name: /^What “.+” means$/ }).first().click() })
await shot('phone-jobs', PHONE, '')
await shot('phone-plan', PHONE, '', async p => { await p.getByRole('button', { name: 'Plan', exact: true }).click() })
await shot('phone-meeting', PHONE, job(''))
await shot('phone-meeting-scrolled', PHONE, job(''), async p => { await p.evaluate(() => window.scrollTo(0, 560)) })
await shot('phone-meeting-alert-info', PHONE, job(''), async p => { await p.getByRole('button', { name: /^What “.+” means$/ }).first().click() })
await shot('phone-scope', PHONE, job('scope'))
await shot('phone-variations', PHONE, job('scope'), async p => { await p.getByRole('button', { name: /^VOs/ }).click() })
await shot('phone-valuations', PHONE, job('vals'))
await shot('phone-diary', PHONE, job('diary'))
await shot('phone-settings', PHONE, '', async p => { await p.getByRole('button', { name: 'Settings', exact: true }).click() })
await shot('phone-sheet', PHONE, job('site'), async p => { await p.getByRole('button', { name: 'More', exact: true }).click(); await p.getByRole('button', { name: 'Variation' }).click() })
// phone, operative
await shot('phone-operative-site', PHONE, job('site', 'operative'))
await shot('phone-operative-meeting', PHONE, job('', 'operative'))
// laptop 1280x900
await shot('laptop-office', LAPTOP, '')
await shot('laptop-office-operative', LAPTOP, '?role=operative')
await shot('laptop-office-full', LAPTOP, '', async () => {}, true)
await shot('laptop-meeting', LAPTOP, job(''))
await shot('laptop-valuations', LAPTOP, job('vals'))

await browser.close()
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no automatic problems')
