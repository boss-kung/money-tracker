const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Calm assistant (atlas "ภาพรวมการเงิน" / "ผู้ช่วยส่วนตัว" / "รีวิวรายเดือน" /
// "ความจำการเงิน" / "ถามได้เลย" / "บอกเหตุผล" / "พรีวิวก่อนทำ" / "ประวัติย้อนหลัง").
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

const calm = slice(app, '  // ── Calm Minimal assistant', '  App.openAskMyMoney = function() {')
const ffi = slice(app, '/* ============================================================\n   Phase 3: Monthly Review', '/* ================================================================\n   MT Animation Suite')
const cssStart = css.indexOf('Calm Minimal — Assistant')
const cssBlock = css.slice(css.lastIndexOf('/*', cssStart), css.indexOf('/* ═', css.indexOf('═══ */', cssStart) + 6) > 0 ? css.indexOf('/* ═', css.indexOf('═══ */', cssStart) + 6) : undefined)

test('assistant screens open the Calm versions directly', () => {
  for (const [fn, call] of [
    ['App.openAskMyMoney = function() {', 'return openAskMyMoneyCalm()'],
    ['App.openFinanceSummary = function(animate = true) {', 'return openFinanceSummaryCalm(animate)'],
    ['App.openCoachingHub = function(animate = true) {', 'return openCoachingHubCalm(animate)'],
    ['App.openActionAuditLog = function(animate = true) {', 'return openActionAuditLogCalm(animate)'],
    ['App.openFinancialMemory = function(animate = true) {', 'return openFinancialMemoryCalm(animate)'],
    ['App.openRecommendationFeedbackReason = function(id, rating) {', 'return openFeedbackReasonCalm(id, rating)'],
  ]) {
    const at = ffi.indexOf(fn)
    assert.ok(at >= 0, fn)
    assert.ok(ffi.slice(at, at + fn.length + 90).includes(call), call)
  }
  assert.match(ffi, /if \(!action\) return\n\s*return openFinanceActionPreviewCalm\(action\)/)
  assert.match(ffi, /\n\s*return openMonthlyReviewCalm\(\{/)
  assert.match(ffi, /App\._renderFeatureHistory = function\(store, loading = false\) \{\n\s*return renderFeatureHistoryCalm\(store, loading\)/)
  assert.match(ffi, /App\.submitAskQuery = function\(q\) \{\n\s*if \(document\.querySelector\('\.ask-calm'\)\) return submitAskCalm\(q\)/)
})

test('overview: hero, alerts route to their screen, recommendation has one menu action', () => {
  const view = slice(calm, 'function openFinanceSummaryCalm(animate) {', '// ── Coaching hub')
  for (const text of ['เงินสิ้นเดือน (คาดการณ์)', 'สุขภาพการเงิน', 'งบคงเหลือ', 'สิ่งที่ควรดูวันนี้', 'แนะนำวันนี้', 'รีวิว 7 วัน', 'เช็กก่อนปิดเดือน']) assert.ok(view.includes(text), text)
  assert.match(view, /\['ต้องแก้ทันที', 'expense'\] : cash < cashMax \* 0\.2 \? \['ควรระวัง', 'amber'\] : \['ปลอดภัย', 'income'\]/)
  const alert = slice(calm, 'function finAlertRowCalm(a) {', 'function finExplainCalm')
  assert.equal((alert.match(/<button/g) || []).length, 1)
  for (const go of ['App.openUpcomingBillsScreen()', 'App.openBudgetScreen()', 'App.openSharedFinanceDashboard()', 'App.openGoalsScreen()', 'App.openFeatureHistory()']) assert.ok(calm.includes(go), go)
  const menu = slice(calm, 'App._finRecActionsCalm = function(id) {', 'function openFinanceSummaryCalm')
  for (const rating of ['acted', 'helpful', 'already_knew', 'not_relevant']) assert.ok(menu.includes(`App.recordRecommendationFeedback(id, '${rating}')`), rating)
  assert.match(menu, /\]\.filter\(Boolean\)/)
})

test('coaching hub: same profile fields, tools, actions undo with a confirm and stay put', () => {
  const view = slice(calm, 'function openCoachingHubCalm(animate) {', 'function openActionAuditLogCalm')
  assert.match(view, /<select id="coach-focus" class="form-input">/)
  assert.match(view, /<input type="hidden" id="coach-style" value="\$\{current\}">/)
  assert.match(view, /onclick="App\.saveFinanceCoachProfile\(\)"/)
  for (const go of ['App.openFinanceSummary()', 'App.openMonthlyReview()', 'App.openFinancialMemory()', 'App.openActionAuditLog()']) assert.ok(view.includes(go), go)
  const row = slice(calm, 'function finActionRowCalm(r, from) {', 'App._undoFinanceActionCalm = ')
  assert.equal((row.match(/<button/g) || []).length, 1)
  const undoCalm = slice(calm, 'App._undoFinanceActionCalm = function(logId, from = \'log\') {', 'App._coachStyleCalm = ')
  assert.match(undoCalm, /App\.showConfirm\(\{[\s\S]*danger: true,[\s\S]*onConfirm: \(\) => App\.undoFinanceAction\(logId, from\)/)
  const undo = slice(ffi, '  App.undoFinanceAction = function(logId, reopen = \'log\') {', '\n  }\n')
  assert.match(undo, /persist\('finance-action-undo'\)/)
  assert.match(undo, /if \(reopen === 'hub'\) return App\.openCoachingHub\(false\)/)
})

test('monthly review: savings rate hero, month stepper, highlights, try-this row', () => {
  const view = slice(calm, 'function openMonthlyReviewCalm(d, animate) {', '// ── Financial memory')
  for (const text of ['ออมได้', 'ไฮไลต์', 'ลองทำเดือนนี้', 'หมวดรายจ่ายสูงสุด', 'งบประมาณ', 'เป้าหมายการออม', 'ยังไม่มีรายการในเดือนนี้']) assert.ok(view.includes(text), text)
  assert.match(view, /class="cm-month-nav" aria-label="เดือนถัดไป \$\{esc\(monthC\(d\.next\)\)\}"\$\{d\.isNextFuture \? ' disabled'/)
  assert.match(view, /<div class="fin-grade \$\{d\.grade\.tone\}"><b>เกรด \$\{esc\(d\.grade\.grade\)\}<\/b><span>\$\{esc\(d\.grade\.label\)\}/, 'grade tone from calcGrade, label has no emoji')
  assert.doesNotMatch(app.slice(app.indexOf('function calcGrade('), app.indexOf('function calcGrade(') + 900), /color:'#|\p{Extended_Pictographic}/u, 'grades carry a token tone, not a hex color or emoji')
  assert.match(view, /const saved = Number\(pr\.saved \|\| pr\.current \|\| pr\.currentAmount \|\| 0\)/)
  // The month-change animation wrapper needs the .sub-scroll.
  assert.match(view, /<div class="sub-scroll fin-calm">/)
})

test('financial memory: one toggle per row, menu edit/delete, form keeps the save ids', () => {
  const row = slice(calm, 'function memoryRowCalm(m) {', 'function openFinancialMemoryCalm')
  assert.equal((row.match(/<button/g) || []).length, 1)
  assert.match(row, /class="cm-toggle" role="switch" aria-checked="\$\{!!m\.excludeFromBaseline\}"/)
  const form = slice(calm, 'App._finMemoryFormCalm = function(id = \'\') {', '// ── Ask My Money')
  for (const id of ['financial-memory-id', 'financial-memory-title', 'financial-memory-type', 'financial-memory-direction', 'financial-memory-amount', 'financial-memory-category', 'financial-memory-exclude', 'financial-memory-note']) assert.ok(form.includes(`id="${id}"`), id)
  const save = slice(ffi, '  App.saveFinancialMemory = function() {', '  App.deleteFinancialMemory = function(id) {')
  assert.match(save, /amount: readNumberInput\('financial-memory-amount', 0\)/)
  assert.match(save, /if \(existing\) FinanceIntelligence\.updateMemory\(id, entry\)\n\s*else FinanceIntelligence\.remember\(\{ \.\.\.entry, month \}\)/)
  assert.match(save, /App\.closeDynamicSheet\?\.\('fin-memory-sheet'\)/)
  const menu = slice(calm, 'App._finMemoryActionsCalm = function(id) {', 'App._finMemoryClearCalm = ')
  assert.match(menu, /danger: true, onConfirm: \(\) => App\.deleteFinancialMemory\(id\)/)
  assert.match(menu, /\]\.filter\(Boolean\)/)
})

test('ask: answers carry no emoji, traffic lights are dots, chips restyle', () => {
  const fn = slice(calm, '  function askBodyCalm(html) {', '  function askThreadCalm()')
  const ctx = {}
  vm.createContext(ctx)
  vm.runInContext(`const EMOJI_RE = /\\p{Extended_Pictographic}\\uFE0F?/gu\n${fn}\nthis.askBodyCalm = askBodyCalm`, ctx)
  const out = ctx.askBodyCalm('อาหาร: 120%<br>⚠️ เกินงบ: อาหาร<br>🍜 อาหาร ฿3,400<br><button class="chip" onclick="x()">มีประโยชน์</button>')
  assert.doesNotMatch(out, /\p{Extended_Pictographic}/u)
  assert.match(out, /<br>เกินงบ: อาหาร/)
  assert.match(out, /class="cm-chip ask-chip"/)
  // the answers are built without emoji: tile keys for the thread, dots for the budget lights
  const build = slice(app, 'function buildAskAnswer(', '\n  }\n')
  assert.doesNotMatch(build, /\p{Extended_Pictographic}/u)
  assert.match(build, /<i class="ask-dot \$\{b\.ratio >= 1 \? 'over' : b\.ratio >= \.85 \? 'warn' : 'ok'\}" aria-hidden="true"><\/i>/)
  assert.doesNotMatch(calm, /ASK_TILE_CALM/)
  const view = slice(calm, 'function openAskMyMoneyCalm() {', 'function submitAskCalm')
  assert.match(view, /<form class="ask-composer" onsubmit="event\.preventDefault\(\);App\.submitAskQuery\(\)">/)
  assert.match(view, /id="ask-q-input"/)
  assert.match(view, /id="ask-answer-box" class="ask-thread" aria-live="polite"/)
  assert.doesNotMatch(view, /glyph\('mic'/, 'no voice input the app cannot do')
  for (const name of ['chat', 'compass', 'memory', 'split', 'flask', 'sparkle', 'health', 'budget', 'calendar', 'shield', 'recurring', 'target', 'review', 'invest', 'warn', 'cash', 'salary', 'bank', 'wallet', 'card', 'store', 'other', 'clipboard', 'summary', 'travel', 'wrench', 'shopping']) assert.ok(icons.has(name), name)
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const name of ['send', 'sparkle', 'chevL', 'chevR', 'chevD', 'dots', 'check', 'warn', 'info', 'refresh', 'plus', 'edit', 'trash', 'x', 'chart', 'cal']) assert.ok(icons.glyph(name, 16).length > empty, name)
})

test('feedback reason: chips + optional note in the Calm dialog; skip still records the rating', () => {
  const fn = slice(calm, 'function openFeedbackReasonCalm(id, rating) {', '// ── Action preview')
  assert.match(fn, /cancelLabel: 'ข้าม',\n\s*confirmLabel: 'ส่ง',/)
  assert.match(fn, /onCancel: \(\) => \{ send\(false\)/)
  assert.match(fn, /context: withReason && picked\.note\.trim\(\) \? \{ note: picked\.note\.trim\(\) \} : null/)
  for (const v of ['not_my_priority', 'already_handled', 'missing_context', 'too_generic']) assert.ok(calm.includes(`'${v}'`), v)
})

test('actions persist and build a complete recurring row; legacy no-op calls are gone', () => {
  assert.doesNotMatch(ffi, /App\.saveAll\?\.\(\)/)
  assert.doesNotMatch(ffi, /App\.toast\?\.\(/)
  const apply = slice(ffi, '  App.applyFinanceAction = function(actionId) {', '  App.saveFinanceCoachProfile = function() {')
  assert.equal((apply.match(/persist\('finance-action'\)/g) || []).length, 2)
  assert.match(apply, /App\.closeDynamicSheet\?\.\('fin-action-sheet'\)/)
  const rec = slice(ffi, '  function financeRecurringFromMerchant(payload = {}) {', '  App.applyFinanceAction = function')
  for (const key of ['walletId: last.walletId', 'categoryId: last.categoryId', "recurrenceType: 'monthly'", 'recurringDayOfMonth: day', "type: 'expense'"]) assert.ok(rec.includes(key), key)
  assert.match(apply, /if \(!rec\) \{[\s\S]*App\.openRecurringForm\?\.\(\)/)
  const preview = slice(calm, 'function openFinanceActionPreviewCalm(action) {', '// ── Spending history')
  assert.match(preview, /App\.openDynamicSheet\('fin-action-sheet', 'พรีวิวก่อนทำ'/)
  assert.match(preview, /App\.applyFinanceAction\(\$\{jsArgF\(action\.id\)\}\)/)
})

test('history: keeps the busy id for the rebuild hook and drops empty months', () => {
  const view = slice(calm, 'function renderFeatureHistoryCalm(store, loading) {', '\n  }\n')
  assert.match(view, /<div id="finance-feature-history" class="sub-scroll fin-calm" aria-busy="\$\{loading\}">/)
  assert.match(view, /const rows = lastIdx >= 0 \? all\.slice\(0, lastIdx \+ 1\) : \[\]/)
  assert.match(view, /\{ animate: !reopen \}/)
})

test('Calm assistant slice: no emoji outside the emoji map; CSS tokens only under .ui-v2', () => {
  const withoutMap = calm.replace(/const ASK_TILE_CALM = \{[^\n]*\}/, '').replace(/\.replace\(\/(?:🔴|🟡|🟢)\/g[^\n]*\n/gu, '')
  assert.doesNotMatch(withoutMap, /\p{Extended_Pictographic}/u)
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  const tokens = new Set([...(read('style_v2.css') + css).matchAll(/(--[a-z0-9-]+):/g)].map(m => m[1]))
  for (const [, name] of cssBlock.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(tokens.has(name), `token ${name} is defined`)
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
})
