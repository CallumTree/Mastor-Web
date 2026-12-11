// The cloud database's AI metering (supabase/schema.sql v8), run for real in an in-memory Postgres: plans, the
// allowance and daily guard, fair use, the economy lane, Mercury's reads, and what a member can't do.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'fs'
const db = new PGlite()
const q = (s: string, p?: unknown[]) => db.query<any>(s, p)
await db.exec(`
create role authenticated; create role anon; create role service_role;
create schema auth; create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create schema storage; create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
-- as Supabase: the API roles can reach the schema, and get every new table and function by default
-- (so a plain "revoke … from public" does NOT take a function away from authenticated)
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`)
await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8').replace('create extension if not exists pgcrypto;', ''))
await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8').replace('create extension if not exists pgcrypto;', ''))   // safe to run twice
let pass = 0, fail = 0
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m) }
const err = async (sql: string, p?: unknown[]) => { try { await q(sql, p); return null } catch (e) { return (e as Error).message } }
const U = '11111111-1111-1111-1111-111111111111'
await q(`insert into auth.users (id, email) values ($1, 'a@x.uk')`, [U])
const C = (await q(`insert into public.companies (name, created_at) values ('Firm', now() - interval '3 months') returning id`)).rows[0].id
await q(`insert into public.memberships (company_id, user_id) values ($1, $2)`, [C, U])
await db.exec(`set test.uid = ''`)
ok(/not signed in/.test(await err(`select public.ai_check('site')`)), 'no sign-in: refused')
await db.exec(`set test.uid = '${U}'`)
const chk = async (k: string) => (await q(`select public.ai_check($1) as r`, [k])).rows[0].r
ok(/ai_plan/.test(await err(`select public.ai_check('site')`)), 'a firm with no plan (none, the default) gets no AI')
await q(`update public.companies set plan = 'pilot' where id = $1`, [C])   // v9: new firms start on none, so set the pilot by hand
let r = await chk('site')
ok(r.plan === 'pilot' && r.lane === 'normal' && r.company === C, 'a firm on the pilot: a site read goes ahead')
await q(`select public.ai_spend('site', 'claude-opus-5-5', 120.5, 'msgbatch_1')`)
await q(`select public.ai_spend('site', 'claude-opus-5-5', 120.5, 'msgbatch_1')`)
let m = (await q(`select public.ai_month() as r`)).rows[0].r
ok(Number(m.used) === 60 + 120.5 && m.site_reads === 1, 'the same batch collected twice counts once (plus the 60p hold from the check above, v9)')
ok(/ai_spend_invalid/.test(await err(`select public.ai_spend('site', 'x', -5)`)), 'negative cost refused (no buying allowance back)')
await q(`select public.ai_spend('ask', 'claude-haiku-5-5', 0.4)`)
m = (await q(`select public.ai_month() as r`)).rows[0].r
ok(Number(m.used) === 60 + 120.5, 'everyday questions sit outside the allowance')
// daily guard: pilot 800 a day
await q(`select public.ai_spend('pack', 'claude-opus-5-5', 700)`)
ok(/ai_daily_credits/.test(await err(`select public.ai_check('boq')`)), 'past the day’s 800 credits: heavy reads refused')
ok((await chk('ask')).lane === 'normal', 'but everyday questions still go')
// monthly allowance: lift the daily guard so it isn't what stops it (moving today's spend to "earlier this
// month" can't work on the 1st, when the month's first hour is today)
await q(`update public.plan_limits set daily_credits = 1000000`)
await q(`update public.ai_ledger set at = date_trunc('month', now()) + interval '1 hour' where kind <> 'ask'`)
await q(`select public.ai_spend('vo', 'claude-sonnet-5', 3200)`)
await q(`update public.ai_ledger set at = date_trunc('month', now()) + interval '1 hour'`)
ok(/ai_month/.test(await err(`select public.ai_check('site')`)), 'past the pilot’s 4,000 credits: refused, no economy lane')
await q(`update public.companies set plan = 'jupiter' where id = $1`, [C])
r = await chk('site')
ok(r.lane === 'economy', 'Jupiter past its allowance: site reading carries on in the economy lane')
ok(/ai_month/.test(await err(`select public.ai_check('pack')`)), 'Jupiter past its allowance: other heavy reads pause')
await q(`update public.companies set plan = 'minerva' where id = $1`, [C])
ok(/ai_month/.test(await err(`select public.ai_check('site')`)), 'Minerva past its allowance: site reading pauses')
// fair use
await q(`update public.ai_usage set count = 50 where kind = 'ask'`)
ok(/ai_daily_questions/.test(await err(`select public.ai_check('ask')`)), 'Minerva: the 51st question of the day is refused')
// Mercury
await q(`update public.companies set plan = 'mercury' where id = $1`, [C])
ok(/ai_plan/.test(await err(`select public.ai_check('ask')`)), 'Mercury: no Clerk')
ok(/ai_plan/.test(await err(`select public.ai_check('site')`)), 'Mercury: no automatic site reading')
await q(`delete from public.ai_usage`); await q(`delete from public.ai_ledger`)
ok((await chk('check')).plan === 'mercury', 'Mercury: the AI setup check still runs')
for (let i = 0; i < 5; i++) await chk(i % 2 ? 'pack' : 'boq')
ok(/ai_month_reads/.test(await err(`select public.ai_check('pack')`)), 'Mercury: the 6th document read of the month is refused')
m = (await q(`select public.ai_month() as r`)).rows[0].r
ok(m.reads === 5 && m.reads_allowed === 5, 'the month shows 5 of 5 reads')
await q(`update public.companies set created_at = now() where id = $1`, [C])
ok((await chk('pack')).plan === 'mercury', 'a firm in its first month gets more reads (20)')
// collect needs only sign-in
await q(`update public.companies set plan = 'mercury' where id = $1`, [C])
ok((await chk('collect')).company === C, 'collecting a read already paid for: sign-in only')
// the old function is the new check
await q(`update public.companies set plan = 'pilot' where id = $1`, [C])
ok((await q(`select public.use_ai('boq') as n`)).rows[0].n === 0, 'use_ai() still answers, through the metered check')
// a member can't change their own plan or write the ledger directly (RLS as authenticated)
await db.exec(`grant usage on schema public to authenticated; grant select, insert, update on all tables in schema public to authenticated; set role authenticated`)
const before = (await q(`select plan from public.companies where id = $1`, [C])).rows[0]?.plan
await q(`update public.companies set plan = 'jupiter' where id = $1`, [C]).catch(() => {})
await db.exec(`reset role`)
ok((await q(`select plan from public.companies where id = $1`, [C])).rows[0].plan === 'pilot' && before === 'pilot', 'a member can’t move their firm to another plan')
await db.exec(`set role authenticated`)
ok(!!(await err(`insert into public.ai_ledger (company_id, kind, credits) values ($1, 'site', 0)`, [C])), 'a member can’t write the ledger directly')
await db.exec(`reset role`)

// ---------------- v9: plan none, founder codes, held AI costs, one company per person ----------------
const today = `(now() at time zone 'Europe/London')::date`
const U2 = '22222222-2222-2222-2222-222222222222', U3 = '33333333-3333-3333-3333-333333333333', U4 = '44444444-4444-4444-4444-444444444444'
await q(`insert into auth.users (id, email, email_confirmed_at) values ($1, 'b@x.uk', now()), ($2, 'c@x.uk', now()), ($3, 'd@x.uk', now())`, [U2, U3, U4])
const asUser = async (uid: string, role?: string) => { await db.exec(`reset role; set test.uid = '${uid}'`); if (role) await db.exec(`set role ${role}`) }
await asUser(U2)
const C2 = (await q(`select public.create_company('New firm') as id`)).rows[0].id
ok((await q(`select plan from public.companies where id = $1`, [C2])).rows[0].plan === 'none', 'a new company starts on plan none')
ok(/ai_plan/.test(await err(`select public.ai_check('site')`)), 'plan none: a site read is refused (ai_plan)')
ok(/ai_plan/.test(await err(`select public.ai_check('ask')`)), 'plan none: Clerk is refused too')
ok(/ai_plan/.test(await err(`select public.use_ai('site')`)), 'plan none: the old use_ai() path is refused as well')
ok(/already_in_company/.test(await err(`select public.create_company('Second firm')`)), 'a second create_company is refused (already_in_company)')
ok(Number((await q(`select count(*) n from public.memberships where user_id = $1`, [U2])).rows[0].n) === 1, '…and no second company or membership was made')
// founder codes: only the server (service key) can see or make them
await asUser('')
await q(`insert into public.founder_codes (code, firm) values ('ABCD2345XY', 'Test firm'), ('WXYZ6789AB', 'Other firm')`)
ok(/check/i.test(await err(`insert into public.founder_codes (code) values ('SHORT2345')`) ?? ''), 'a founder code under 10 characters can’t be stored (guessable)')
await asUser(U2, 'authenticated')
ok((await q(`select * from public.founder_codes`).catch(() => ({ rows: [] }))).rows.length === 0, 'a member can’t read founder codes')
ok(!!(await err(`insert into public.founder_codes (code) values ('MINE2345')`)), 'a member can’t make a founder code')
ok(/code_invalid/.test(await err(`select public.redeem_founder_code('NOPE2345')`)), 'a code that doesn’t exist: code_invalid')
ok((await q(`select public.redeem_founder_code('  abcd2345xy ') as p`)).rows[0].p === 'pilot', 'a valid code (any case, stray spaces) moves the firm to pilot')
await asUser('')
ok((await q(`select plan from public.companies where id = $1`, [C2])).rows[0].plan === 'pilot', '…the company is on pilot')
const fc = (await q(`select used_by, used_at from public.founder_codes where code = 'ABCD2345XY'`)).rows[0]
ok(fc.used_by === C2 && !!fc.used_at, '…and the code is marked used by that company')
await asUser(U2, 'authenticated')
ok(/code_used/.test(await err(`select public.redeem_founder_code('ABCD2345XY')`)), 'the same code again: code_used')
ok(/already_on_plan/.test(await err(`select public.redeem_founder_code('WXYZ6789AB')`)), 'a second code on a firm already on a plan: already_on_plan')
await asUser(U3); await q(`select public.create_company('Third firm')`); await asUser(U3, 'authenticated')
ok(/code_used/.test(await err(`select public.redeem_founder_code('abcd2345xy')`)), 'another firm can’t reuse a used code')
// holds: every allowance read reserves its worst case before the AI runs
await asUser(U2, 'authenticated')
r = await chk('site')
ok(typeof r.hold === 'number' || /^\d+$/.test(String(r.hold)), 'ai_check(site) returns the hold (ledger row id)')
const hold = Number(r.hold)
await asUser('')
let row = (await q(`select * from public.ai_ledger where id = $1`, [hold])).rows[0]
ok(row && row.held === true && Number(row.credits) === 60 && Number(row.ceiling) === 60 && row.kind === 'site' && row.company_id === C2, 'a held row is written at the site ceiling (60p)')
await asUser(U2, 'authenticated')
m = (await q(`select public.ai_month() as r`)).rows[0].r
ok(Number(m.used) >= 0.6 && Number(m.used) === 60, 'the hold counts as used straight away (60)')
ok((await chk('ask')).hold == null, 'everyday questions reserve nothing (hold null)')
ok((await chk('collect')).hold == null, 'collect reserves nothing (hold null)')
// members can't settle, spend, or tamper with the ledger
ok(/permission denied/.test(await err(`select public.ai_settle($1, 'x', 0, null)`, [hold]) ?? ''), 'a member can’t settle a hold (ai_settle is server-only)')
ok(/permission denied/.test(await err(`select public.ai_spend('site', 'x', 0, null)`) ?? ''), 'a member can’t call ai_spend (server-only)')
await q(`update public.ai_ledger set credits = 0, held = false where id = $1`, [hold]).catch(() => {})
await q(`delete from public.ai_ledger where id = $1`, [hold]).catch(() => {})
await asUser(U2, 'anon')
ok(/permission denied/.test(await err(`select public.ai_settle($1, 'x', 0, null)`, [hold]) ?? ''), 'nor can anyone signed out')
await asUser('')
row = (await q(`select * from public.ai_ledger where id = $1`, [hold])).rows[0]
ok(row && row.held === true && Number(row.credits) === 60, 'a member can’t update or delete a held row')
// the server settles it to the real cost, once
await asUser('', 'service_role')
await q(`select public.ai_settle($1, 'claude-sonnet-5', 12.5, 'b1')`, [hold])
await asUser('')
row = (await q(`select * from public.ai_ledger where id = $1`, [hold])).rows[0]
ok(Number(row.credits) === 12.5 && row.held === false && row.ref === 'b1' && row.model === 'claude-sonnet-5', 'the server settles the hold at its real cost (12.5)')
await asUser('', 'service_role')
await q(`select public.ai_settle($1, 'other', 99, 'b2')`, [hold])
await asUser('')
row = (await q(`select * from public.ai_ledger where id = $1`, [hold])).rows[0]
ok(Number(row.credits) === 12.5 && row.ref === 'b1' && row.model === 'claude-sonnet-5', 'a second settle of the same hold changes nothing')
// a runaway cost is capped at twice the ceiling
await asUser(U2, 'authenticated'); const h2 = Number((await chk('vo')).hold)
await asUser('', 'service_role'); await q(`select public.ai_settle($1, 'm', 1000, 'b2')`, [h2]); await asUser('')
ok(Number((await q(`select credits from public.ai_ledger where id = $1`, [h2])).rows[0].credits) === 40, 'a settle is capped at twice the ceiling (vo: 20 → 40)')
// the same batch collected again on another hold never counts twice
await asUser(U2, 'authenticated'); const h3 = Number((await chk('site')).hold)
await asUser('', 'service_role')
ok(!(await err(`select public.ai_settle($1, 'claude-sonnet-5', 12.5, 'b1')`, [h3])), 'settling a second hold with a batch already counted doesn’t fail')
await asUser('')
row = (await q(`select * from public.ai_ledger where id = $1`, [h3])).rows[0]
ok(row.held === false && Number(row.credits) === 0 && row.ref == null, '…that hold is released at 0, so the batch counts once')
ok(Number((await q(`select coalesce(sum(credits),0) s from public.ai_ledger where company_id = $1 and kind = 'site'`, [C2])).rows[0].s) === 12.5, '…site spend for the firm is 12.5, not 25')
await asUser(U2, 'authenticated'); const h4 = Number((await chk('pack')).hold)
await asUser('', 'service_role')
ok(/ai_settle_invalid/.test(await err(`select public.ai_settle($1, 'm', -1, null)`, [h4]) ?? ''), 'a negative cost is refused (the hold stays at its ceiling)')
await asUser('')
ok(Number((await q(`select credits from public.ai_ledger where id = $1`, [h4])).rows[0].credits) === 120, '…the pack hold stays at 120')
// hard daily count per kind
ok(Number((await q(`select daily_reads from public.plan_limits where plan = 'pilot'`)).rows[0].daily_reads) === 40, 'plans have a daily read count (40)')
await q(`insert into public.ai_usage (company_id, day, kind, count) values ($1, ${today}, 'boq', 40) on conflict (company_id, day, kind) do update set count = 40`, [C2])
await asUser(U2, 'authenticated')
ok(/ai_daily_reads/.test(await err(`select public.ai_check('boq')`) ?? ''), 'the 41st BoQ read of the day is refused (ai_daily_reads)')
ok(Number((await chk('media')).hold) > 0, 'other kinds still go (the count is per kind)')
// ai_month: site figures from settled reads only; holds shown separately, still in used
await asUser(U2, 'authenticated'); await chk('site')
await asUser('')
const heldSum = Number((await q(`select coalesce(sum(credits),0) s from public.ai_ledger where company_id = $1 and held`, [C2])).rows[0].s)
const allSum = Number((await q(`select coalesce(sum(credits),0) s from public.ai_ledger where company_id = $1 and kind not in ('ask','check')`, [C2])).rows[0].s)
await asUser(U2, 'authenticated')
m = (await q(`select public.ai_month() as r`)).rows[0].r
ok(Number(m.site_credits) === 12.5 && Number(m.site_reads) === 1, 'ai_month: site credits and reads count settled reads only (12.5 over 1 read)')
ok(heldSum === 120 + 30 + 60 && Number(m.held) === heldSum, 'ai_month shows reads in progress (held = 210)')
ok(Number(m.used) === allSum, 'ai_month: used still includes the holds')
// Clerk's costs: recorded by the server key for a named company
await asUser('', 'service_role')
await q(`select public.ai_record($1, 'ask', 'claude-haiku-5-5', 0.4, null)`, [C2])
await q(`select public.ai_record($1, 'ask_doc', 'claude-opus-5-5', 30, 'r1')`, [C2])
await q(`select public.ai_record($1, 'ask_doc', 'claude-opus-5-5', 30, 'r1')`, [C2])
ok(/ai_spend_invalid/.test(await err(`select public.ai_record($1, 'ask', 'm', -1, null)`, [C2]) ?? ''), 'ai_record refuses a negative cost')
ok(/ai_spend_invalid/.test(await err(`select public.ai_record($1, 'ask', 'm', 10001, null)`, [C2]) ?? ''), 'ai_record refuses more than 10,000 credits')
await asUser('')
ok(Number((await q(`select count(*) n from public.ai_ledger where company_id = $1 and kind = 'ask' and credits = 0.4 and not held`, [C2])).rows[0].n) === 1, 'the server key can record a Clerk question’s cost')
await asUser(U2, 'authenticated')
m = (await q(`select public.ai_month() as r`)).rows[0].r
ok(Number(m.used) === allSum + 30, 'a recorded cost shows in that firm’s month, and the same ref counts once')
ok(/permission denied/.test(await err(`select public.ai_record($1, 'ask', 'm', 0, null)`, [C2]) ?? ''), 'a member can’t call ai_record')
await asUser(U2, 'anon')
ok(/permission denied/.test(await err(`select public.ai_record($1, 'ask', 'm', 0, null)`, [C2]) ?? ''), 'nor can anyone signed out')
await db.exec(`reset role`)
// invited people still join through the invite, and then can't make a company of their own
await asUser(U2); await q(`select public.invite_member('d@x.uk', 'qs')`)
await asUser(U4, 'authenticated')
ok((await q(`select public.accept_invites() as c`)).rows[0].c === C2, 'an invited person joins the company that invited them')
ok(/already_in_company/.test(await err(`select public.create_company('Own firm')`) ?? ''), '…and can’t then create a company of their own')
await db.exec(`reset role`)
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
