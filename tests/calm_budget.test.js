const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm budget (atlas "ตั้งงบประมาณ"): totals, one row per category with the
// limit field on the right, values kept across the expense/income tabs.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const app = read('app_v2.js')
const css = read('ui_v2.css')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const calm = slice(app, '// ── Calm Minimal budget (atlas "ตั้งงบประมาณ")', '  // Budget screen with separate income/expense tabs.')
const legacy = slice(app, '  // Budget screen with separate income/expense tabs.', '  App.saveBudgets = function(')
const save = slice(app, '  App.saveBudgets = function(', '\n  }\n')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Budget')))

test('budget: Calm screen under the flag, legacy markup kept for flag off', () => {
  assert.match(calm, /const isCalmBudget = \(\) => document\.documentElement\.classList\.contains\('ui-v2'\) && !!window\.MTIcons/)
  assert.match(legacy, /return \{ cat, limit: b\?\.monthlyLimit \|\| 0, spent \}\n\s*\}\)\n\s*if \(isCalmBudget\(\)\) return openBudgetScreenCalm\(active, rows, animate\)/)
  assert.ok(legacy.includes('class="budget-row"'), 'flag-off rows unchanged')
})

test('budget rows: same field ids, tile, used or over-budget line', () => {
  assert.match(calm, /id="budget-\$\{active\}-\$\{esc\(r\.cat\.id\)\}"/)
  assert.match(calm, /type="number" inputmode="decimal"/)
  assert.match(calm, /aria-labelledby="budget-label-\$\{esc\(r\.cat\.id\)\}"/)
  assert.match(calm, /I\.tile\(I\.iconFor\(r\.cat, 'other'\)\)/)
  assert.match(calm, /const over = !income && limit > 0 && r\.spent > limit/)
  assert.match(calm, /<span class="cm-out">เกินงบ \$\{fmt\(r\.spent - limit\)\}<\/span>/)
  for (const label of ['งบรวม/เดือน', 'เป้ารายรับ/เดือน', 'ตั้งงบประมาณ', 'จัดการหมวดหมู่']) assert.ok(calm.includes(label), label)
  assert.match(calm, /oninput="App\._budgetCalmTotal\(\)"/)
  assert.ok(icons.has('budget'))
})

test('budget tabs keep typed values and Save writes both tabs', () => {
  assert.match(calm, /App\._budgetCalmSwitch = function\(kind\) \{[\s\S]*S\._budgetDraft\[active\] = budgetFieldValues\(active\)\n\s*App\.openBudgetScreen\(kind, false\)/)
  assert.match(calm, /onclick="App\._budgetCalmSwitch\('expense'\)"/)
  assert.match(calm, /onclick="App\._budgetCalmSwitch\('income'\)"/)
  assert.match(calm, /if \(animate\) S\._budgetDraft = null/, 'opening the screen fresh drops old drafts')
  assert.match(calm, /if \(S\._budgetDraft\?\.\[other\]\) applyBudgetValues\(other, S\._budgetDraft\[other\]\)\n\s*S\._budgetDraft = null\n\s*App\.saveBudgets\(active\)/)
  assert.match(calm, /onclick="App\._saveBudgetsCalm\('\$\{active\}'\)">บันทึก<\/button>/)
})

test('applyBudgetValues matches saveBudgets: 0 or empty removes the limit', () => {
  const apply = slice(calm, 'function applyBudgetValues(kind, values) {', 'App._budgetCalmSwitch')
  assert.match(apply, /const val = parseFloat\(stripNumberCommas\(raw\)\) \|\| 0/)
  assert.match(apply, /if \(val > 0\) \{\n\s*if \(idx >= 0\) S\[key\]\[idx\]\.monthlyLimit = val\n\s*else S\[key\]\.push\(\{ categoryId, monthlyLimit: val \}\)\n\s*\} else if \(idx >= 0\) \{\n\s*S\[key\]\.splice\(idx, 1\)/)
  assert.match(save, /if \(val > 0\) \{/)
  assert.match(save, /S\[key\]\.splice\(idx, 1\)/)
})

test('Calm budget slice: no emoji; CSS tokens only under .ui-v2', () => {
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
  assert.match(cssBlock, /\.ui-v2 \.budget-calm-list \.budget-calm-row \{ flex-wrap: nowrap;/)
})
