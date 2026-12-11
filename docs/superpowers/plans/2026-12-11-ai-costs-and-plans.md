# Piece 1 — AI costs, plans and caps: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Measure real AI cost, then make AI spend impossible to exceed a capped share of each plan's price. This means no AI without a founder code or plan, a reservation before every read, and the ledger written only by the server. Add error reporting.

**Architecture:**
- An admin-only cost-test route produces real per-job costs on Opus vs Sonnet.
- Schema v9 adds plan `none` (the new default), founder codes, a daily read count, and **holds**: `ai_check` writes a ledger row at the job's ceiling cost before the AI runs, and the server settles it to the real cost. `ai_spend` is withdrawn from users.
- The API settles holds with the Supabase secret key.
- Approved prices and caps are loaded last.

**Tech Stack:** Supabase Postgres (PGlite in tests), Vercel functions (`api/*.js`, ESM), React 18 + TS, tsx and vitest tests, `ship.sh`.

**Spec:** `docs/superpowers/specs/2026-12-11-ai-costs-and-plans-design.md`

## Global Constraints
- Running out of AI pauses AI only; records always save and sync.
- No AI runs without a successful reservation (fail closed). The old `use_ai` fallback is removed from `api/_guard.js`.
- Ledger writes and settlement use only the server secret key from Vercel env `SUPABASE_SECRET_KEY`. Never use the user's token, and never put the key in the client bundle.
- Admin = the signed-in user's email is in Vercel env `ADMIN_EMAILS` (comma-separated, case-insensitive), checked on the server by calling Supabase `/auth/v1/user` with the user's token.
- Client documents (packs, specs, VO PDFs) are never committed. Site-capture fixtures in the repo contain no real tenant names or addresses.
- Messages to users are in plain English (house rule). Money is shown in full pence.
- `src/lib/valuation.ts`, `sync.ts` and `db.ts` are untouched. `supabase/schema.sql` stays re-runnable: every change is `if not exists` / `create or replace` / `on conflict`.
- After any change to `src/lib` used by the connector, run `npm run build:mcp`. Ship with `sh ship.sh "<msg>"`.

## Review Focus
1. **A batch read submitted and never collected** must still count against the month: the hold stays at its ceiling.
2. **Collecting the same batch twice** must settle once and never double-charge or refund twice.
3. **A company on `none` that taps Tap to talk** must save the capture, and AI must show a plain "switch on with a code" line, not an error screen.
4. **A redeemed code used again, or by a second company,** must be refused.
5. **A user who already has a company calling `create_company` again** must be refused, while an invited member joining an existing company still works.

---

### Task 1: Admin gate and cost test

**Files:**
- Create: `api/_admin.js`, `api/cost-test.js`, `tests/cost-fixtures/site.json`, `src/screens/CostTest.tsx`
- Modify: `src/screens/Settings.tsx` (hidden row when `?costtest=1`)
- Test: `tests/costtest.test.ts` (tsx; add to `test` script)

**Interfaces:**
- Produces:
  - `isAdmin(token: string): Promise<boolean>` in `api/_admin.js`, using env `ADMIN_EMAILS`.
  - `scoreSite(expected: Expected[], suggestions: Suggestion[]): { falseCompletes: number; found: number; expected: number }`, exported from `api/cost-test.js` for the test.
  - `POST /api/cost-test` with body `{ docs?: { kind: 'pack'|'boq'|'vo'; name: string; base64: string }[], models: string[] }` returns `{ rows: { job: string; model: string; inTokens: number; outTokens: number; pence: number; score?: {...} }[] }`. It refuses with 404 unless `COST_TEST=1`, and with 403 unless admin.
- `site.json`: 8 captures `{ key, transcript, expected: { complete: string[]; vo: number; mustNotComplete: string[] } }` against a scope list of 12 council-style lines (generic "No. 3", "No. 5"; no real names).
  - The cases: 2 clear completes, 1 clear VO (rotten joists under bath), "half done" (must not complete), "should be done tomorrow" (must not), a two-house mention without a house number (must not complete), a note-only delay, and a mixed complete + VO.
- Site reads are built with the same `SYSTEM` and `SCHEMA` as `api/read-site.js` (export them from there; don't copy). They run synchronously, and cost is reported at batch price via `claudeCredits(model, usage, { batch: true })`. Docs are read with each reader's existing prompt (export `PROMPT` from `read-pack.js`, `parse-boq.js` and `parse-vo.js`).
- Clerk and transcription costs are computed, not run:
  - Clerk = Haiku price × 3,000 in / 400 out tokens.
  - Transcription = Gemini audio token rate × 32 tokens/sec × 60 s.

- [ ] **Step 1:** Write `tests/costtest.test.ts`. `scoreSite` counts a complete on a `mustNotComplete` line as a false complete, counts found completes and VOs against expected, and ignores notes. Also check that `isAdmin` returns false when `ADMIN_EMAILS` is empty, using a mocked fetch.
- [ ] **Step 2:** Run `npx tsx tests/costtest.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `_admin.js`, `cost-test.js` and the fixture. `CostTest.tsx` lets the admin pick PDFs (held only in memory), choose models (default Opus 5.5 and Sonnet 5.5), run the test, and see a table. Add a "Copy results" button that copies the JSON. The Settings row shows only when `?costtest=1` is in the address.
- [ ] **Step 4:** Run the test and `npm test`. Expected: PASS.
- [ ] **Step 5:** `sh ship.sh "Piece 1.1: admin gate and AI cost test"`.

**Callum then:** add `COST_TEST=1`, `ADMIN_EMAILS` and the Supabase secret key to Vercel. Open `/app?costtest=1`, attach a job pack, a spec/BoQ and a VO document, run, and press Copy results. Then remove `COST_TEST`.

### Task 2: Schema v9 — plan `none`, founder codes, holds, one company per person

**Files:**
- Modify: `supabase/schema.sql` (append a `-- v9` section)
- Test: `tests/schema.test.ts`

**Interfaces:**
- Produces (SQL):
  - `plan_limits` gains `daily_reads int not null default 40` and a row `('none', 0, 0, 0, 0, null, null, 0, '{}')`. `companies.plan` defaults to `'none'`.
  - `ai_ledger` gains `held boolean not null default false` and `ceiling numeric(10,3)`.
  - `ai_check(p_kind text) returns jsonb` keeps today's checks. For allowance kinds it also:
    - refuses when today's count for that kind ≥ `daily_reads` (error `ai_daily_reads`);
    - inserts a held row at `ai_ceiling(k)`;
    - returns `{ company, plan, lane, hold }`, where `hold` is the row id.
  - Used = `sum(credits)` including held rows.
  - `ai_ceiling(p_kind text) returns numeric` holds per-kind ceilings in pence: site 60, pack 120, boq 80, vo 20, ask_doc 60, media 30. Raise them if Task 1 shows a higher worst case.
  - `ai_settle(p_hold bigint, p_model text, p_credits numeric, p_ref text) returns void` sets credits = least(p_credits, ceiling × 2), held = false, model and ref. It acts only on held rows, so a second call is a no-op. Execute is granted to `service_role` only.
  - `ai_spend` has execute revoked from `authenticated` (kept for service_role).
  - `founder_codes(code text primary key, firm text, created_at timestamptz default now(), used_by uuid references companies(id), used_at timestamptz)` with RLS on and no client policies.
  - `redeem_founder_code(p_code text) returns text` matches `upper(trim)`. When the code is unused and the caller's company is on `none`, it sets plan `pilot`, marks the code used and returns `'pilot'`. Otherwise it raises `code_invalid`, `code_used` or `already_on_plan`.
  - `create_company` raises `already_in_company` if the caller already has a membership.

- [ ] **Step 1:** Write failing tests in `tests/schema.test.ts`:
  - a new company's plan is `none`, and `ai_check('site')` raises `ai_plan`;
  - redeeming a code moves the company to `pilot`, and reusing it raises `code_used`;
  - a second `create_company` raises `already_in_company`;
  - after `ai_check('site')`, a held row exists at 60 and `ai_month().used` ≥ 0.60;
  - `ai_settle(hold, …, 12.5, 'b1')` gives the row 12.5 and `held=false`, and a second settle leaves it unchanged;
  - `ai_spend` called as `authenticated` raises a permission error;
  - the daily count limit raises `ai_daily_reads`.
- [ ] **Step 2:** Run `npx tsx tests/schema.test.ts`. Expected: FAIL on the new checks.
- [ ] **Step 3:** Implement v9 in `schema.sql`.
- [ ] **Step 4:** Run the schema test, then `npm test`. Expected: PASS.
- [ ] **Step 5:** `sh ship.sh "Piece 1.2: schema v9 — plan none, founder codes, held AI costs"`.

### Task 3: API — reserve, settle with the server key, fail closed

**Files:**
- Modify: `api/_guard.js` (remove the `use_ai` fallback; `guard`/`aiCheck` return `hold`; replace `spend` with `settle(hold, model, credits, ref)`, which calls `ai_settle` with `SUPABASE_SECRET_KEY`); `api/read-site.js`, `read-pack.js`, `parse-boq.js`, `parse-vo.js`, and Clerk (`server/mcp` and the agent code wherever `spend` is called)
- Test: `tests/guard.test.ts` (new, tsx, fetch mocked)

**Interfaces:**
- Consumes: `ai_check` returns `hold` (Task 2); `ai_settle` is service-only.
- Produces: `aiCheck(token, kind) → { ok, company, plan, lane, hold }`; `settle(hold: number|null, model: string, credits: number, ref?: string): Promise<void>`.
- **Batch rule:** put the hold id in the batch request's `custom_id` (`<company>:<hold>`). `collect` settles that hold with `ref = batch id`.
- A missing `SUPABASE_SECRET_KEY` means AI is refused with 503 "AI is switched off until setup is finished". It never runs unmetered.

- [ ] **Step 1:** Write failing tests:
  - when `ai_check` fails (404 or 500) no AI request is made;
  - `settle` posts with the secret key header, not the bearer;
  - read-site puts the hold in `custom_id`, and collect settles it with the batch id;
  - with no secret key, guard refuses with 503.
- [ ] **Step 2:** Run `npx tsx tests/guard.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Error messages for `ai_plan` on plan `none`: "AI reading switches on when you join as a founder or choose a plan. Everything else works as normal." For `ai_daily_reads`: "That's the most AI reading for one day. It starts again at midnight."
- [ ] **Step 4:** Run the test, `npm test` and `npm run build:mcp`. Expected: PASS.
- [ ] **Step 5:** `sh ship.sh "Piece 1.3: every AI read reserved first, settled by the server"`.

### Task 4: Founder code in the app and the admin page

**Files:**
- Create: `api/admin.js`, `src/screens/Admin.tsx`
- Modify: `src/screens/Settings.tsx` ("Founder code" row when plan is `none`); the AI-refused messages in the app (site review, import) so they offer "Enter founder code"
- Test: `tests/founder.e2e.test.tsx`

**Interfaces:**
- Consumes: `redeem_founder_code`, and `isAdmin` (Task 1).
- Produces: `POST /api/admin` (admin only, secret key on the server) with actions:
  - `{ action: 'companies' }` returns `[{ id, name, plan, created_at, members, ai_uses }]`
  - `{ action: 'make_code', firm }` returns `{ code }` (8 characters, A–Z and 2–9, no 0/O/1/I)
  - `{ action: 'set_plan', company, plan }`
- `Admin.tsx` opens at `/app?admin=1` and is visible only if `/api/admin` answers. It shows the companies table with a plan selector, and code creation with a copy button.

- [ ] **Step 1:** Write failing e2e tests:
  - on plan `none`, Settings shows "Founder code";
  - entering a valid code shows "Founder AI is on" and the row disappears;
  - a bad code shows "That code isn't valid";
  - a capture saved on `none` stays in the diary, and the read message offers the code.
- [ ] **Step 2:** Run `npx vitest run tests/founder.e2e.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the test, then `npm test`. Expected: PASS.
- [ ] **Step 5:** `sh ship.sh "Piece 1.4: founder codes and admin page"`.

### Task 5: Error reporting and support email

**Files:**
- Create: `api/report-error.js`
- Modify: `src/components/Problem.tsx` (post errors), `src/main.tsx` (window `error` and `unhandledrejection` handlers), `src/screens/Help.tsx` (`SUPPORT_EMAIL`; "Report a problem" opens a mailto with the last 5 errors and sync state)
- Test: `tests/report.e2e.test.tsx`

**Interfaces:**
- `POST /api/report-error` with `{ message, stack, release, where }` (signed-in only, ≤ 8 KB, at most 20 a minute per instance) writes `console.error(JSON.stringify({ clientError: … }))`, which shows in Vercel runtime errors. It sends no personal data beyond the user id. The release comes from `import.meta.env.VITE_RELEASE` (set by the build from the git SHA).
- `SUPPORT_EMAIL` comes from Callum. It must be a Mastor address (e.g. support@ on the Mastor domain). Until Callum gives one, the Help row stays hidden. Never any other business's address.

- [ ] **Step 1:** Write failing tests:
  - a thrown render error posts to `/api/report-error` with the release;
  - Help shows the support email and a "Report a problem" link containing the last errors.
- [ ] **Step 2:** Run `npx vitest run tests/report.e2e.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the test, then `npm test`. Expected: PASS.
- [ ] **Step 5:** `sh ship.sh "Piece 1.5: error reporting and support email"`.

### Task 6: Load the approved prices and caps (after Callum's cost-test run)

**Files:**
- Modify: `docs/superpowers/specs/2026-12-11-ai-costs-and-plans-design.md` (fill the cost table), `supabase/schema.sql` (`plan_limits` values; retire `monthly_reads` on Mercury), `src/landing/Landing.tsx` (prices, founding wording, one place count), `tests/schema.test.ts`
- Test: `tests/schema.test.ts`, `tests/landing*`

**Interfaces:**
- The cost table rows are site, pack, boq, vo, Clerk and transcription × Opus/Sonnet, with measured pence. From them: typical and heavy firm per month, then price, cap, and margin at founding and full price, for Mercury, Minerva and pilot (pilot = Minerva cap).
- **Rule:** cap ≤ 20% of the founding price, and the typical firm ≤ 60% of the cap. If Sonnet passes the decision rule in the spec, set Vercel `ANTHROPIC_SITE_MODEL` to Sonnet 5.5 (on Callum's list).
- **Callum approves the table before the values are loaded.**

- [ ] **Step 1:** Write a failing schema test: `plan_limits` values equal the approved table (exact credits), and Mercury `monthly_reads` is null.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Update `plan_limits` and the landing copy: "founding price held while you stay subscribed", never "lifetime", one place count.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** `sh ship.sh "Piece 1.6: plans and caps set from measured AI cost"`.

**Callum then:**
- Run the v9 SQL in Supabase.
- Move your own test company (and any founder firms) to `pilot` from the admin page.
- Set monthly spend limits in the Anthropic and Gemini consoles to (number of firms × cap) + 20%.
