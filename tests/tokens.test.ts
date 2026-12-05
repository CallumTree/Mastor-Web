// The design tokens: the redesign's palette and type pairing live in src/styles.css :root.
import { readFileSync } from 'node:fs'
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
let pass = 0, fail = 0
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + m) }
const tok = (n: string) => new RegExp(`--${n}:\\s*([^;]+);`).exec(css)?.[1].trim()

ok(tok('ground') === '#05070C', 'ground is #05070C')
ok(tok('gold') === '#F59E0B', 'gold is #F59E0B')
ok(tok('cyan') === '#38BDF8', 'cyan is #38BDF8')
ok(tok('leak-copper') === '#EA783C', 'leak-copper is #EA783C')
ok(!!tok('font-words')?.includes('Inter Tight'), 'words are set in Inter Tight')
ok(!!tok('font-figures')?.includes('JetBrains Mono'), 'figures are set in JetBrains Mono')
ok(!css.includes('var(--grid)'), 'the drafting grid is gone')
console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
