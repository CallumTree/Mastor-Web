# Phase 2 redesign — process trial log (5 Dec 2026)

Process: brainstorm → design doc → written plan → each task built by a fresh Claude, checked by a separate fresh Claude (spec + quality), fixes re-checked → whole-branch code review (strongest model) + design finish review against the approved canvas → one final fix wave → re-check.

## Per task

| Task | Wall time | Review findings (Important) | What the review caught |
|---|---|---|---|
| 1 Tokens and fonts | ~25 min | 3 | Design notes didn't match the new colours; dead width axis; build file committed |
| 2 Kit | ~35 min | 4 | Glow guardrail loosened too far; glow could paint over text; contrast fixed by dimming (against Callum's "brighter") |
| 3 Alert wording | ~30 min | 0 (+3 rulings) | Past deadlines said "goes in by"; two payment alerts read the same |
| 4 Meeting view | ~30 min | 2 | "Still to claim" disagreed with the Dashboard; next step hidden behind (i) |
| 5 Site screen | ~35 min | 1 (+5) | "Hold to talk" on a tap button would lose voice notes |
| 5b Phone tabs | ~40 min | 0 | (Spec gap: missed by the plan, caught during execution) |
| 6 Office overview | ~35 min | 2 (+1 crash risk) | Chart vs year tile used different dates; operatives lost site alerts |
| 7 Restyles (4 batches) | ~60 min | 1 | Panel-in-panel double shadow |
| 8 Screens + final reviews + fix wave | ~90 min | 5 code + 8 design | Future-dated valuation crash; office % over 100; operative £ leak; Plan terms without (i); "council" on private jobs; meeting view duplicate figures; glow behind text |

Totals: ~26 Important findings fixed before Callum saw them; 3 parked for the next phase; ~15 minor items logged.
Bugs found after ship: none reported yet (check after Callum uses it).
Callum's time: ~10 short messages across the day (approve plan, "go", questions). One 6-hour pause on the usage limit.

## Verdict (Claude's view — Callum to decide)
Worth keeping for anything touching money, navigation or site capture: the separate reviewer caught real defects in almost every task, three of which would have reached the site (lost voice notes, wrong "still to claim", £ shown to operatives).
Cost: heavy on usage — it hit the 5-hour limit once. For small, low-risk changes (copy, one-screen styling) build-then-single-review is enough.
Adjustments for next time: put the spec's navigation and screenshot harness in the plan up front (both were found late); batch same-shape restyles; take screenshots per task, not at the end.
