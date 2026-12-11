# Piece 1 — AI costs, plans and caps (design)

Date: 11 Dec 2026 · Owner: Callum · Status: approved 11 Dec 2026

## Why
The launch audit found that AI cost is uncontrolled. Any sign-up gets a company on the `pilot` plan with about £40 a month of AI. The monthly cap can be bypassed because batch reads are charged only when collected, and the charge is written with the user's own token. Callum's rule is that **AI spend must always sit below what a firm pays**, with prices set from real cost and market rate. Live data (11 Dec) shows the cost log has **0 rows ever**. Since 17 Oct the app's AI use is 12 setup checks and 6 Clerk questions, so there is no real cost data and the log is untested under real use.

## Goals
1. Measure the real cost of each AI job (site capture read, client pack, BoQ, VO document, Clerk question, transcription) on real examples, on Opus and on Sonnet, and compare read quality.
2. Set the plans and prices from those costs plus the market rate, and set each plan's AI cap as a share of its price (target ≤ 20%).
3. Make the caps impossible to get round: cost reserved before the AI runs, written by the server not the user, with a hard daily count limit.
4. Close the open door: no AI for anyone who isn't a founder or a paying firm.
5. Know when it breaks: error monitoring on app and API, and a support email.

## Non-goals (later pieces)
Billing/Stripe (piece 4); roles enforced in the database (piece 5); sync and invoice numbers (piece 2); the provider-console spend caps themselves (Callum clicks them, see "Callum's list").

## Anti-goals
- A cap that stops the **records** working. Running out pauses AI only. Capture, diary, scope and valuations keep working.
- A model switch that makes site reads worse without anyone noticing. No switch without the quality comparison.
- Prices pulled from thin air. Every price and cap in the final table traces to a measured cost or a cited competitor price.

## Approaches considered
- **A. Price around today's costs (Opus site reads):** about £59 and £119 a month. Dearer than the market, and heavy users still hit the cap. Rejected.
- **B. Cut cost per read, then price (picked by Callum, 11 Dec):** site reads move to Sonnet, with Opus as fallback when the read isn't sure. They stay on the half-price Batch API, which already reads a day's captures together. A measured cost test decides the numbers.
- **C. Charge per use:** builders dislike metered bills, and it's harder to sell. Rejected.

## Design

### 1. Cost test (first; everything else depends on it)
- **Runner:** an owner-only, switched-off-by-default API route `api/cost-test.js`. It runs only when Vercel env `COST_TEST=1`, so it uses the keys already in Vercel and no key leaves Vercel. It is triggered from a hidden Settings row (`?costtest=1`) visible only to the company owner. It writes nothing to company records. Each run's results are stored as JSON in a `cost_tests` table, readable by the owner, and shown as a table in the app.
- **Fixtures (committed under `tests/cost-fixtures/`):**
  - a real council job pack (PDF, uploaded at run time) for the pack read.
  - Full Spec Sheet PDF for the BoQ read.
  - VO-1001.pdf for the VO read.
  - 8 site captures, each a short written transcript in Callum's voice plus 0–2 photos: complete lines, a clear VO (rotten joists), "half done" (must NOT complete), a two-house ambiguity (must not guess), a note-only event.
  - Expected answers, written by Callum or confirmed by him, for scoring.
  - Transcription cost is computed from Gemini's per-second audio rate × typical clip length (no audio fixtures).
- **Runs:** each fixture on Opus 5.5 (high effort) and Sonnet 5.5, batch pricing where production uses batch. It records real token counts and cost from `api/_cost.js`, and scores site reads against the expected answers. The headline score is false completes, the costly error.
- **Decision rule:** Sonnet becomes the default site reader if it has **zero false completes** on the fixtures and finds ≥ 90% of the expected completes and VOs that Opus finds. Otherwise Opus stays and prices rise to match (fallback to approach A numbers).

### 2. Plans, prices and caps (set from the test)
- Charge per company, seats included (+£10 a seat over). Two public plans at launch, **Mercury** and **Minerva**. Jupiter stays in the database for later, hidden.
- Starting point to test against: Mercury £39, Minerva £79. Founding prices Mercury £25, Minerva £49, fixed while the firm stays subscribed.
- **Typical firm** = 3 live jobs: ~60 site reads, 1 pack, 2 BoQs, 5 VO documents, 100 Clerk questions, 3 hours of audio a month. **Heavy firm** = 2× typical.
- **Cap rule:** each plan's monthly AI cap ≤ 20% of its **founding** price (the lowest a firm can pay). Typical-firm cost must sit under ~60% of the cap, so normal use never hits it. Heavy firms may hit it. When they do, AI pauses with a plain message, and a £10 top-up is offered later in piece 4.
- **Output:** a single table in this doc, filled in after the test: cost per job × typical and heavy firm, then price, cap, margin at founding and full price. That table, once Callum approves it, is what goes into `plan_limits`.

### 3. Caps that can't be got round
- **Reserve before reading:** `ai_check` reserves the job's worst-case cost (from a per-kind ceiling) in the ledger as a held row before the AI runs. When the real cost is known (immediately, or at batch collect) the held row is settled to the real figure. Unsettled holds older than 24 h settle at the ceiling.
- **Server writes the ledger:** `ai_spend` and settlement run with a server-only key (Vercel env), never the user's token. Users can read their usage, never write it.
- **Hard daily count:** a per-company daily maximum number of heavy reads per kind, on top of the money cap.
- **Fail closed:** if the reservation can't be written, the AI doesn't run (today it logs a warning and reads for free).
- **Tests:** a submitted-but-uncollected batch counts against the cap; a client calling the ledger RPC directly is refused; a failed ledger write stops the read; cap reached = AI refused, records still save.

### 4. Close the open door
- New companies get plan `none`: everything works except AI, with a plain line: "AI reading switches on when you join as a founder or choose a plan."
- **Founder codes:** Callum makes codes in a simple owner-only list (code, firm name, used by, date). Entering a valid unused code once moves that company to `pilot` with the pilot cap from section 2. Codes are single-use and case-insensitive.
- Callum's own test company is moved to `pilot` from the admin page.
- `create_company` can be called once per user, not repeatedly.

### 5. Know when it breaks
- Error reporting on the app and the API functions, with the release version attached. The provider is chosen in the plan (Vercel's own observability first, an added service only if needed), and nothing personal is sent beyond the user id.
- `SUPPORT_EMAIL` set to the address Callum chooses. A "Report a problem" row sends the last errors and sync state to that address.

## Decisions from the builder check (Claude's calls unless marked)
- **Admin, not "owner":** every sign-up owns its own company, so "owner-only" would let anyone run tests or make codes. Cost test, founder codes and setting a plan by hand are restricted to an **admin allowlist** (Vercel env `ADMIN_EMAILS`, Callum's email), checked on the server.
- **Opus fallback is out of this piece.** The test compares Sonnet and Opus. The decision is a plain switch of `ANTHROPIC_SITE_MODEL`. A fallback flow is only designed later, if the test shows Sonnet is borderline.
- **Fixtures:** Claude drafts the 8 site transcripts and expected answers against a realistic council kitchen/bathroom scope (fictional houses), and Callum approves them. Client documents (packs, spec, VO PDFs) are **not committed** to the repo, because they contain tenants' addresses. The admin uploads them at run time and they are deleted after the run. Clerk cost is worked out from Haiku and Opus rates × typical question size, not run.
- **Pilot cap = Minerva's cap**, because founders become Minerva firms. **Existing companies:** before the switch, the plan lists every company with its sign-up date and AI use. Callum's own company and any firm he names stay on `pilot`; the rest go to `none`.
- **Paying before Stripe:** the admin page can set a company's plan by hand until piece 4.
- **What each plan includes (Callum, 11 Dec: "build" on Claude's recommendation B):** both Mercury and Minerva get every AI job, including site capture and Clerk. Mercury differs by a smaller money cap and fewer seats. The count-based Mercury reads (`monthly_reads`) are retired, leaving one money-cap mechanism.

## Callum's list (things only he can do; plan will give exact clicks)
1. Set monthly spend limits in the Anthropic console and the Google AI (Gemini) console. The figure comes from the cost-test table.
2. Add `COST_TEST=1` in Vercel for the test, then remove it.
3. Confirm the expected answers for the 8 site-capture fixtures (5 minutes).
4. Run two SQL snippets in Supabase (schema update; then move his test company to pilot from the admin page).
5. Choose the support email address.

## Left to the builder
File layout, ceiling values per kind (they must be ≥ the test's worst observed cost), wording of messages (plain English, the house rule), and the error-reporting wiring.

## Success
- The cost table is filled from real runs, approved by Callum, and loaded into `plan_limits`.
- Each cap is ≤ 20% of its founding price.
- No path runs AI without a reservation, proven by tests.
- A new sign-up without a code gets no AI.
- A thrown error shows up in monitoring within a minute.
