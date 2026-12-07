const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const block = app.slice(app.indexOf('// ── Expense chart with a scrub'), app.indexOf('// Shared with the extension views (trend, calendar)'))

test('the expense view uses the scrub chart and the category meter', () => {
  assert.match(app, /html \+= rptExpenseChart\(d, series, out\)/)
  assert.match(app, /rptSection\('ตามหมวดหมู่', d\.expenseBreakdown\.length \? rptCatMeter\(d\.expenseBreakdown, monthly\.expense\)/)
})

test('three looks behind one toggle; switching grows the chart once', () => {
  assert.match(block, /const RPT_EXP_MODES = \[\['month', 'รายเดือน'\], \['day', 'รายวัน'\], \['cum', 'สะสม'\]\]/)
  assert.match(block, /App\.setRptExpChart = function\(mode\)[\s\S]*?App\._rptExpGrow = true/)
  assert.match(block, /const grow = App\._rptExpGrow \? ' is-grow' : ''\s*\n\s*App\._rptExpGrow = false/)
})

test('daily and running totals add up to the same expense as the summary', () => {
  assert.match(block, /Calc\.getMonthlyTransactions\(S\.transactions, month\)/)
  assert.match(block, /if \(t\.type !== 'expense'\) return/)
  assert.match(block, /Calc\.getExpenseLedgerAmount\(t\)/)
})

test('the scrub is a keyboard slider; its read-out text is built with money()', () => {
  assert.match(block, /role="slider" aria-label="\$\{esc\(label\)\} · ลากหรือใช้ลูกศรเพื่อดูแต่ละจุด"/)
  assert.match(block, /data-points="\$\{esc\(JSON\.stringify\(points\)\)\}"/)
  for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) assert.ok(block.includes(key), key)
  assert.match(block, /amt: out\(v\)/)
  assert.doesNotMatch(block, /toLocaleString/, 'amounts go through money() so hideMoney applies')
  assert.match(block, /el\.dataset\.span \? Math\.round\(f \* Number\(el\.dataset\.span\)\) : Math\.floor\(f \* n\)/)
})

test('category meter rows are buttons that light one share', () => {
  assert.match(block, /<button type="button" class="rpt-meter-row" data-k="\$\{k\}" aria-pressed="false">/)
  assert.match(block, /card\.dataset\.on === row\.dataset\.k \? '' : row\.dataset\.k/)
  assert.match(css, /\.ui-v2 \.rpt-meter-card:not\(\[data-on=""\]\) \.rpt-meter-seg\.is-on \{ opacity: var\(--o\); transform: scaleY\(1\.5\); \}/)
  assert.match(css, /\.ui-v2 \.rpt-meter-row \{[^}]*min-height: 52px/)
})

test('reduced motion drops the grow, the draw and the transitions', () => {
  const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{[^@]*rpt-meter-seg[^@]*\}/)?.[0] || ''
  assert.match(reduced, /\.rpt-bars\.is-grow \.rpt-bar-stack > i, \.ui-v2 \.rpt-cum\.is-grow \.rpt-line-main \{ animation: none; \}/)
  assert.match(reduced, /\.rpt-meter-seg, \.ui-v2 \.rpt-meter-row, \.ui-v2 \.rpt-scrub \.rpt-bar-stack > i \{ transition: none; \}/)
})
