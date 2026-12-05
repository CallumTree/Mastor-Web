# Mastor redesign — design (phase 2)

Date: 5 Dec 2026 · Owner: Callum · Source: the Design canvas "Mastor — Site & Office redesign"
(https://claude.ai/artifact/SGcYFcX23kUCybuzJkBJfr), copied into `redesign-canvas/` beside this file
(`site.dc.html`, `meeting.dc.html`, `office.dc.html` — open in a browser as plain HTML), and the conversation of 4 Dec.

## Why

Callum has never been happy with the look; it has changed several times. He wants it settled once: premium and
"too good to be true" for a cheap monthly price, but calm. The people using it hate screens and aren't app people.
Site screens must not bog them down; detail (charts, money, progress) is for the office and for review meetings
where you're quizzed on where a job stands.

## Goals

1. One settled visual language, taken from the canvas: near-black ground, raised panels with a top-edge highlight,
   one cyan signal for progress, gold only for "needs you", coloured light leaks in office cards, a beam/horizon glow
   on the office overview.
2. Three levels of detail, one app:
   - **Site** (phone, on site): capture first. No figures, no charts. Flat and high-contrast for sunlight.
   - **Meeting** (phone, one job): a job at a glance — progress ring, three figures, what needs you.
   - **Office** (≥1024 px, laptop/iPad): all jobs, money, progress bars, the "Needs you" panel. Glow lives here.
3. Plain words: alerts show a short trade term (No PO, BoQ over PO, Valuation late) plus an **(i)** that opens one
   plain-English sentence. Headline = job + short term; the (i) says what it means and what to do.
4. Every screen keeps working exactly as now: same data, same actions, the full test suite still passes (see Tests below).

## Non-goals

- No new features, no change to money logic, sync, or what's stored.
- No change to PDFs (certificates, invoices, registers) in this phase.
- Not the GPS job pick or the capture-sheet cut (phase 3).

## Anti-goals (a failure even if it works)

- Glow behind text, or anything that makes figures harder to read in daylight.
- Site screens that show money or charts.
- Jargon on its own in an alert or button with no (i).
- Decorative animation on site screens; anything that slows a low-end Android.
- A look that drifts screen to screen (every screen uses the shared pieces, never one-off styles).

## Constraints

- Offline-first PWA: fonts and images must be on the phone (self-hosted, precached), no web-font CDN at runtime.
- Touch targets ≥ 44 px; text contrast ≥ 4.5:1 on its actual background (glows included).
- Existing undo / no-confirm rules, the operative role (money hidden) and DESIGN.md's component rules carry over
  unless this doc changes them.
- Vite + React, plain CSS tokens in `src/styles.css`; no UI library.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Re-skin only: change the colour tokens and shadows | Fast, but keeps today's layouts — the site/meeting/office split and the (i) alerts wouldn't exist |
| **B (picked)** | **New tokens + a small kit of shared pieces (Panel with light leak, Figure tile, Alert row with (i), Progress ring/bar, Glow layer) + rebuild each screen's layout on them, screen by screen** | More work than A, but every screen ends up consistent and the split is real; logic untouched |
| C | Rewrite screens from scratch to match the canvas | Highest risk of breaking working behaviour and tests; no gain over B |

Callum handed over the how; B is Claude's call: it gets the canvas look everywhere without touching the money logic.

## The design

**Tokens (DESIGN.md updated):** ground `#05070C`; panel `#0A0E18`→`#0F1626` gradient; rule `#232B3B`/`#26304A`;
white `#F8FAFC`, ink-2 `#CBD5E1`, meta `#94A3B8`; cyan `#38BDF8` (+ `#7DD3FC` lit); gold `#F59E0B` (action only);
light-leak hues: cyan, violet `#818CF8`, teal `#2DD4BF`, copper `#EA783C` — office panels only. The drafting grid goes.
Type: the canvas pairing (Inter Tight for words, JetBrains Mono for figures), self-hosted — Claude's call, as the
canvas Callum approved uses it; the Cinzel wordmark MΛSTΘR stays.

**Kit:** `Panel` (variant: flat | lit with a corner hue), `FigureTile`, `AlertRow` (job, short term, (i) toggle,
one open at a time), `ProgressBar`/`ProgressRing` (glow on office/meeting only), `GlowLayer` (beam + horizon,
office overview only, `aria-hidden`).

**Where things go:**
- Phone, site: job opens to capture (Hold to talk, Photo, Dayworks), then one "needs you" line. Tabs: Site · Jobs · Plan.
- Phone, a job's detail (scope, diary, VOs, valuations) keeps today's tabs, restyled with the kit; money shows only
  to roles that see money, as now.
- Phone, "Jobs" → one job at a glance (the meeting view) before its detail.
- ≥1024 px: the overview becomes the office dashboard (figure tiles, jobs with bars, Needs you). Charts and
  analytics live only here.

**Alert copy:** every alert source (PO gap, no PO, valuation week, overdue, late to-dos, unpriced VOs…) gets a short
term and a one-sentence (i). Written once in one place (`src/lib/alerts.ts` or alongside today's alert builders).

## Settled after the builder check

- **Navigation on a phone (Claude's call):** bottom tabs **Site · Jobs · Plan** for everyone.
  Site opens the last job used (GPS replaces this in phase 3; first time ever, it opens the jobs list).
  Jobs lists jobs; tapping one opens its **meeting view**, which leads into today's detail tabs
  (Scope, Diary, VOs, Valuations). Plan is today's plan/week line. Roles that can't see money see the
  same screens with money left out, as today.
- **Meeting view (Claude's call, from the canvas):** progress ring (% agreed), three figures — job value, agreed,
  still to claim — and the job's alerts. For roles without money: the ring shows % of lines done, no figures.
- **Office (≥1024 px) (Claude's call):** the overview becomes the office dashboard. Today's jobs-list contents move
  into it: the setup checklist and this week's to-dos join "Needs you"; New job sits in the header.
  Operatives on a wide screen get the same layout without figure tiles.
- **Tests (Claude's call):** tests may be updated where only wording, layout or navigation changed. Assertions about
  money, saved data and behaviour may not be loosened. New tests cover the (i) alerts and the three levels.
- **The Claude connector:** keeps receiving the full sentence (and the short term) for each alert, so Claude in chat
  stays as clear as it is now.

## Decided by Callum (5 Dec)

- **Charts:** one real chart this phase, office only — **money agreed per month across all jobs** (from issued /
  agreed valuations). Each job's progress bar covers claimed vs job value. More charts after launch.

## Left to the builder

Exact spacing and radii within the canvas's rhythm; which screens share which kit pieces; how today's components
map onto the kit; motion details (none on site; a slow breathe on the office beam is optional).

## Process (this phase is the trial)

Plan → tests first → parallel builders per screen → Engineering code review + Impeccable finish review against the
canvas → screenshots before "done". Track: time per screen, review findings, bugs found after ship, Callum's time.
