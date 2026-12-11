/**
 * The one place the "no plan yet" refusal is defined. The server (api/_guard.js) sends it as
 * { error: NO_PLAN_LINE, code: 'no_plan' }; the app offers "Enter founder code" when it sees the code,
 * and falls back to the sentence only where nothing but text reaches a screen. No imports: the app uses this file too.
 */
export const NO_PLAN_CODE = 'no_plan'
export const NO_PLAN_LINE = 'AI reading switches on when you join as a founder or choose a plan. Everything else works as normal.'

/** Takes a refusal's JSON or error object (checks its code), or a plain message (checks the sentence). */
export function isNoPlan(x) {
  if (!x) return false
  if (typeof x === 'string') return x.includes(NO_PLAN_LINE)
  return x.code === NO_PLAN_CODE || (typeof x.error === 'string' && x.error.includes(NO_PLAN_LINE)) || (typeof x.message === 'string' && x.message.includes(NO_PLAN_LINE))
}
