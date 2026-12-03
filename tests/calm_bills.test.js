const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm bills (atlas "บิลและรายการประจำ" + "ปฏิทินบิล"): bills list, bill form,
// pay sheet, reschedule dialog, row tap menu and the month calendar, all
// behind the `.ui-v2` flag with the legacy ids and handlers kept.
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

const bills = slice(app, '// ── Calm Minimal bills (spec §3', "App.openUpcomingBillsScreen = function(filter = S.upcomingBillsFilter || 'pending', animate = true) {")
const billModule = slice(app, "App.openUpcomingBillsScreen = function(filter = S.upcomingBillsFilter || 'pending', animate = true) {", 'App.confirmUpcomingBillPayment = function(billId) {')
const confirmPay = slice(app, 'App.confirmUpcomingBillPayment = function(billId) {', '\n  }\n')
const cal = slice(app, '// ── Calm Minimal bill calendar (atlas "ปฏิทินบิล")', 'const rows = App.getUpcomingItems(90)')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Bills + bill calendar')))
const EMOJI = /\p{Extended_Pictographic}/u

test('bills: every Calm entry point dispatches under the flag only', () => {
  assert.match(bills, /const isCalmBills = \(\) => document\.documentElement\.classList\.contains\('ui-v2'\) && !!window\.MTIcons/)
  assert.match(billModule, /S\.upcomingBillsFilter = filter[\s\S]*if \(isCalmBills\(\)\) return openBillsScreenCalm\(filter, animate\)/)
  assert.match(billModule, /if \(isCalmBills\(\)\) return openBillFormCalm\(billId, existing, animate\)/)
  assert.match(billModule, /if \(isCalmBills\(\)\) return openBillRescheduleCalm\(bill\)/)
  assert.match(billModule, /if \(isCalmBills\(\)\) return openBillPaymentCalm\(bill\)/)
  assert.match(cal, /if \(document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons\) \{\s*S\.upcomingCalMonth = today\(\)\.slice\(0, 7\)\s*S\.upcomingCalDay = today\(\)\s*return openUpcomingCalm\(\)/)
})

test('bills list: one action per row, the rest in the row menu', () => {
  const row = slice(bills, 'function billRowCalm(bill) {', 'function openBillsScreenCalm')
  assert.equal((row.match(/<button/g) || []).length, 1, 'one button per row')
  assert.match(row, /class="cm-btn sm bill-row-pay" onclick="event\.stopPropagation\(\);App\.openUpcomingBillPayment\(\$\{jsArg\(bill\.id\)\}\)">จ่าย<\/button>/)
  assert.match(row, /bill\.status === 'pending'/, 'pay only on pending bills')
  assert.match(row, /role="button" tabindex="0" data-bill-id="\$\{esc\(bill\.id\)\}"[^>]*onclick="App\.openUpcomingBillActions\(\$\{jsArg\(bill\.id\)\}\)"/)
  assert.match(row, /<div class="bill-row-end"><div class="cm-row-value">\$\{money\(bill\.amount\)\}<\/div>\$\{pay\}<\/div>/)
  const screen = slice(bills, 'function openBillsScreenCalm(filter, animate) {', '// Row tap menu')
  for (const label of ['รายการรอจ่าย', 'ต้องจ่ายอีก', 'ใช้ได้จริงหลังจ่าย', 'แตะที่แถวเพื่อเลื่อน แก้ไข หรือยกเลิก', 'ไม่มีบิลรอจ่าย']) assert.ok(screen.includes(label), label)
  assert.match(screen, /class="cm-seg scroll bills-seg" role="group"/)
  assert.match(screen, /aria-label="ปฏิทินบิล" onclick="App\.openUpcomingScreen\(\)"/)
  assert.match(screen, /aria-label="เพิ่มบิล" onclick="App\.openUpcomingBillForm\(\)"/)
})

test('row menu: shared action sheet with closures, Escape and backdrop close', () => {
  const sheet = slice(bills, 'App.openActionSheet = function', 'App.openUpcomingBillActions = function')
  assert.match(sheet, /el\.className = 'v23-confirm-overlay cm-dialog cm-action-sheet'/)
  assert.match(sheet, /role="dialog" aria-modal="true" aria-labelledby="mt-action-sheet-title" tabindex="-1"/)
  assert.match(sheet, /data-action-index="\$\{i\}"/)
  assert.doesNotMatch(sheet, /onclick=/, 'no inline handlers: actions run as closures')
  assert.match(sheet, /actions\[Number\(btn\.dataset\.actionIndex\)\]\?\.run\?\.\(\)/)
  assert.match(sheet, /e\.key === 'Escape'/)
  assert.match(sheet, /e\.target === el \|\| e\.target\.closest\('\.cm-action-close'\)/)
  const menu = slice(bills, 'App.openUpcomingBillActions = function', 'function billOptionsCalm')
  for (const label of ['จ่ายแล้ว', 'เลื่อนกำหนด', 'แก้ไข', 'ยกเลิกบิล', 'ดูรายการที่บันทึก']) assert.ok(menu.includes(`label: '${label}'`), label)
  assert.match(menu, /label: 'ยกเลิกบิล', tone: 'text danger', run: \(\) => App\.cancelUpcomingBill\(bill\.id\)/)
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const name of ['check', 'cal', 'edit', 'list', 'chevL', 'chevR', 'plus']) assert.ok(icons.glyph(name, 16).length > empty, `glyph ${name}`)
})

test('bill form: legacy draft and save path, toggles change in place', () => {
  const form = slice(bills, 'function openBillFormCalm(billId, existing, animate) {', 'function payDiffText')
  assert.match(form, /onclick="App\.saveUpcomingBill\(\$\{jsArg\(billId\)\}\)">บันทึก<\/button>/)
  for (const id of ['bill-f-title', 'bill-f-amount', 'bill-f-due', 'bill-f-wallet', 'bill-f-cat', 'bill-f-merchant', 'bill-f-note']) assert.ok(form.includes(`id="${id}"`), id)
  for (const field of ['title', 'amount', 'amountType', 'dueDate', 'walletId', 'categoryId', 'merchant', 'note']) assert.ok(form.includes(`App._updateUpcomingBillDraft('${field}'`), field)
  assert.match(form, /class="cm-toggle" role="switch" aria-checked="\$\{estimated\}"/)
  assert.match(form, /App\._toggleBillReminderCalm\(this, \$\{day\}\)/)
  assert.match(form, /S\.upcomingBillDraft\.reminderDaysBefore = \[\.\.\.set\]\.sort\(\(a, b\) => a - b\)/)
  assert.match(form, /btn\?\.setAttribute\('aria-pressed'/)
})

test('pay sheet: same ids and confirm, amount read without the thousands comma', () => {
  const pay = slice(bills, 'App._syncBillPayCalm = function(billId) {', 'function shiftDate')
  for (const id of ['upcoming-pay-amount', 'upcoming-pay-date', 'upcoming-pay-wallet', 'upcoming-pay-category', 'upcoming-pay-merchant', 'upcoming-pay-note', 'upcoming-pay-confirm', 'upcoming-pay-diff']) assert.ok(pay.includes(`id="${id}"`) || pay.includes(`'${id}'`), id)
  assert.match(pay, /App\.openDynamicSheet\('upcoming-pay-sheet', 'จ่ายแล้ว'/)
  assert.match(pay, /onclick="App\.confirmUpcomingBillPayment\(\$\{jsArg\(bill\.id\)\}\)"/)
  assert.match(pay, /round2\(readNumberInput\('upcoming-pay-amount', 0\)\)/)
  assert.match(pay, /btn\.disabled = !\(amount > 0\)/)
  // Number('1,912') is NaN: the blur formatter adds the comma before the click.
  assert.match(confirmPay, /const amount = round2\(readNumberInput\('upcoming-pay-amount', 0\)\)/)
  assert.doesNotMatch(confirmPay, /Number\(document\.getElementById\('upcoming-pay-amount'\)/)
  assert.match(app, /App\.closeUpcomingDialog = function[\s\S]{0,400}upcoming-pay-sheet/)
})

test('reschedule: Calm dialog with quick chips from the later of due date and today', () => {
  const resched = slice(app, 'function shiftDate(dateStr, days) {', "App.openUpcomingBillsScreen = function(filter")
  assert.match(resched, /const base = String\(bill\.dueDate \|\| today\(\)\) < today\(\) \? today\(\) : String\(bill\.dueDate\)/)
  for (const label of ['+1 วัน', '+3 วัน', '+1 สัปดาห์']) assert.ok(resched.includes(`'${label}'`), label)
  assert.match(resched, /id="upcoming-reschedule-date"/)
  assert.match(resched, /App\.confirmUpcomingBillReschedule\(\$\{jsArg\(bill\.id\)\}\)">เลื่อน<\/button>/)
  assert.match(resched, /\{ calm: true, icon: I\.tile\('calendar', \{ size: 'lg' \}\) \}/)
  assert.match(app, /function openUpcomingDialog\(title, body, actionsHtml, opts = \{\}\)/)
})

test('bill calendar: Monday-first month grid, dots by kind, overdue kept above the day', () => {
  assert.match(cal, /const lead = \(new Date\(y, m - 1, 1\)\.getDay\(\) \+ 6\) % 7/)
  assert.match(cal, /\['overdue', 'soon', 'planned', 'income'\]/)
  assert.match(cal, /return diff <= 3 \? 'soon' : 'planned'/)
  assert.match(cal, /const horizon = Math\.max\(90, dateDiffDays\(monthEnd, t\)\)/)
  assert.match(cal, /aria-label="เดือนก่อน" onclick="App\._upcomingCalShift\(-1\)"/)
  assert.match(cal, /aria-label="เดือนถัดไป" onclick="App\._upcomingCalShift\(1\)"/)
  assert.match(cal, /onclick="App\._upcomingCalPick\(\$\{MTSafeRender\.jsArg\(key\)\}\)"/)
  assert.ok(cal.includes('ไม่มีรายการในวันนี้'))
  assert.ok(cal.includes('เงินที่ต้องเตรียมใน 90 วัน'))
  const row = slice(cal, 'function upcomingRowCalm(row) {', 'App._upcomingCalShift = function')
  assert.match(row, /App\.openRecurringActions\(\$\{MTSafeRender\.jsArg\(row\.recurringId\)\}\)/, 'recurring rows open their menu (ข้าม lives there)')
  assert.equal((row.match(/<button/g) || []).length, 1, 'at most one button per row')
})

test('Calm bills slice: no emoji, known icons only', () => {
  const calmCal = slice(cal, 'function upcomingDotKind(row) {', 'App.openUpcomingScreen = function()')
  assert.doesNotMatch(bills, EMOJI)
  assert.doesNotMatch(calmCal, EMOJI)
  for (const name of ['calendar', 'recurring', 'installment', 'card', 'target']) assert.ok(icons.has(name), name)
})

test('bills CSS: tokens only, every selector under .ui-v2, rows never wrap their action', () => {
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/, 'no hex colours')
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
  assert.match(cssBlock, /\.ui-v2 \.bills-list \.bill-row \{[^}]*flex-wrap: nowrap/)
  assert.match(cssBlock, /\.ui-v2 \.bill-row-end \{[^}]*flex: none/)
})
