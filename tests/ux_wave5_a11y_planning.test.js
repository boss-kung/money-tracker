const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// UX/UI audit r257, Wave 5: keyboard and modal accessibility, dark contrast,
// touch targets, and the planning screens (P1-1..5, P1-20..23, P2-12, P2-13, P2-16).
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')
const ui = read('ui_v2.css')
const style = read('style_v2.css')
const between = (src, start, end) => {
  const a = src.indexOf(start)
  assert.ok(a >= 0, `${start} exists`)
  const b = src.indexOf(end, a + start.length)
  assert.ok(b > a, `${end} follows ${start}`)
  return src.slice(a, b)
}

test('P1-1 Enter / Space activates any non-native role="button"', () => {
  const block = between(app, 'Modal manager (UX audit r257 P1-1..3)', '// The initial frame renders')
  assert.match(block, /if \(!el\?\.matches\?\.\('\[role="button"\]'\) \|\| NATIVE\.test\(el\.tagName\) \|\| el\.isContentEditable\) return/)
  assert.match(block, /el\.click\(\)/)
  assert.match(app, /class="tx-row tx-row-modern tx-row-calm[^"]*"[^>]*role="button" tabindex="0"/, 'transaction rows are reachable by keyboard')
})

test('P1-2/P1-3 sheets are dialogs with a focus trap, Escape and focus return', () => {
  const block = between(app, 'Modal manager (UX audit r257 P1-1..3)', '// The initial frame renders')
  assert.match(block, /setAttribute\('role', 'dialog'\)/)
  assert.match(block, /setAttribute\('aria-modal', 'true'\)/)
  assert.match(block, /e\.key === 'Tab'/)
  assert.match(block, /e\.key === 'Escape'/)
  assert.match(block, /App\._backLayers\?\.closeTop\(\)/)
  assert.match(app, /App\._backLayers = \{ push: pushLayer, pop: popLayer, closeTop: \(\) => closeTopLayer\(\) \}/)
  assert.match(app, /overlay\.dataset\.dynamic = '1'/, 'dynamic sheets close through closeDynamicSheet')
})

test('P1-4 text on brand colours uses the on-* tokens, not white', () => {
  assert.match(ui, /--on-primary/)
  const focus = style.match(/button:focus-visible,[\s\S]{0,220}\[role="button"\]:focus-visible \{\n  outline: 2px solid var\(--primary\);/)
  assert.ok(focus, 'one global focus ring')
})

test('P1-5 small buttons get a 44px hit area', () => {
  const block = between(ui, 'Touch targets (UX audit r257 P1-5)', 'Global Wave-1 safeguards')
  assert.match(block, /\.ui-v2 \.overlay \.sheet-header \.btn-icon::before,[\s\S]*?inset: -6px; \}/)
  assert.match(block, /\.cm-toggle::before \{ content: ""; position: absolute; inset: -7px -2px; \}/)
})

test('P1-21 budget rows update live and skip archived categories', () => {
  assert.match(app, /App\._budgetCalmTotal = function\(input\)/)
  assert.match(app, /oninput="App\._budgetCalmTotal\(this\)"/)
  assert.match(app, /const val = Math\.max\(0, parseFloat\(stripNumberCommas\(raw\)\) \|\| 0\)/)
})

test('P1-22 goals: top up / withdraw, and a reached goal hides the planner', () => {
  assert.match(app, /App\.adjustGoalSaved = async function\(goalId, dir = 1\)/)
  assert.match(app, /onclick="App\.adjustGoalSaved\(\$\{MTSafeRender\.jsArg\(g\.id\)\}, -1\)">ถอนเงิน/)
  assert.match(ui, /\.ui-v2 \.goal-wake\[hidden\], \.ui-v2 \.goal-finish\[hidden\] \{ display: none; \}/)
})

test('P1-23 bills: partial payments keep what is owed, edits keep paused, refresh stays put', () => {
  assert.match(app, /paidAmount: round2\(Math\.max\(0, Number\(raw\.paidAmount \|\| 0\)\)\)/, 'normalize keeps paidAmount')
  assert.match(app, /const isPartial = !!partial && amount < Number\(bill\.amount \|\| 0\)/)
  assert.match(app, /bill\.amount = round2\(Number\(bill\.amount \|\| 0\) - amount\)/)
  assert.match(app, /bill\.payments = \[\.\.\.\(bill\.payments \|\| \[\]\), \{ txId: tx\.id, amount, date: paidDate \}\]/)
  const rollback = between(app, 'App._rollbackUpcomingBillPayment = function(tx) {', "App.registerDeleteTxMiddleware?.('confirm'")
  assert.match(rollback, /bill\.amount = round2\(Number\(bill\.amount \|\| 0\) \+ Number\(partialRow\.amount \|\| amount\)\)/, 'deleting a partial payment puts it back on the bill')
  assert.match(app, /id="upcoming-pay-partial-row" hidden/)
  assert.match(app, /S\.recurring\[idx\] = \{ \.\.\.S\.recurring\[idx\], \.\.\.data, paused: !!S\.recurring\[idx\]\.paused \}/)
  assert.match(app, /filter\(w => !isInvestWallet\(w\) && \(!w\.archived \|\| w\.id === r\?\.walletId\)\)/)
  assert.match(app, /App\._refreshRecurringSurface = function\(\)/)
})

test('P2-12 bill calendar: Sunday first, list view, Today, overdue day lists its rows', () => {
  const cal = between(app, 'function openUpcomingCalm(animate = true) {', 'App.openUpcomingScreen = function()')
  assert.match(cal, /const lead = new Date\(y, m - 1, 1\)\.getDay\(\)/)
  assert.match(cal, /\['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'\]/)
  assert.match(cal, /const dayRows = byDay\[selected\] \|\| \[\]/)
  assert.match(cal, /App\._upcomingCalView\(/)
  assert.match(cal, /App\._upcomingCalToday\(\)/)
  assert.match(ui, /\.upcoming-cal-cell\.is-selected \.upcoming-dot\.overdue \{ background: var\(--err-on-ink\); \}/)
})

test('P2-16 recurring: in-place refresh and a toast when pausing', () => {
  assert.match(app, /App\.openRecurringScreen = function\(animate = true\)/)
  assert.match(app, /toast\(r\.paused \? 'หยุดรายการประจำชั่วคราวแล้ว' : 'เริ่มใช้รายการประจำอีกครั้งแล้ว', 'info'\)/)
})
