const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm recurring (atlas "รายการประจำ" / "แก้รายการประจำ" / "เมนูรายการประจำ"):
// list with per-month totals, one row shape, the shared row menu, a form that
// keeps the legacy field ids, and the overdue "which date" dialog.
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

const list = slice(app, '// ── Calm Minimal recurring (atlas "รายการประจำ")', '  App.openRecurringScreen = function() {')
const legacyScreen = slice(app, '  App.openRecurringScreen = function() {', '  App.openRecurringActions = function(id) {')
const legacyActions = slice(app, '  App.openRecurringActions = function(id) {', 'document.body.appendChild(el)')
const form = slice(app, '// ── Calm Minimal recurring form (atlas "แก้รายการประจำ")', '  App.openRecurringForm = function(id) {')
const legacyForm = slice(app, '  App.openRecurringForm = function(id) {', '  App.saveRecurring = function(id) {')
const save = slice(app, '  App.saveRecurring = function(id) {', '  App.snoozeRecurring = function(id, days = 7) {')
const overdue = slice(app, 'const _prevPostRecurringNow = App.postRecurringNow?.bind(App)', '// 6. INSTALLMENT')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Recurring')))
const EMOJI = /\p{Extended_Pictographic}/u

test('recurring: Calm screen, menu and form dispatch under the flag only', () => {
  assert.match(list, /const isCalmRec = \(\) => document\.documentElement\.classList\.contains\('ui-v2'\) && !!window\.MTIcons/)
  assert.match(legacyScreen, /^\s*App\.openRecurringScreen = function\(\) \{\n\s*if \(isCalmRec\(\)\) return openRecurringScreenCalm\(\)/)
  assert.match(legacyActions, /if \(!r\) return\n\s*if \(isCalmRec\(\) && App\.openActionSheet\) return openRecurringActionsCalm\(r\)/)
  assert.match(legacyForm, /if \(document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons\) return openRecurringFormCalm\(id, r\)/)
  assert.ok(legacyScreen.includes('class="recurring-item'), 'flag-off list unchanged')
})

test('recurring list: per-month totals and one action per row', () => {
  assert.match(list, /return monthly \? amount : amount \* \(365 \/ 12\) \/ Math\.max\(1, Number\(r\.everyDays \|\| 30\) \|\| 30\)/)
  assert.match(list, /const active = all\.filter\(r => !r\.paused\)/, 'paused items leave the totals')
  for (const label of ['รายจ่ายประจำ/เดือน', 'รายรับประจำ/เดือน', 'ยังไม่มีรายการประจำ', 'แตะที่แถวเพื่อข้าม เลื่อน แก้ไข หรือหยุดชั่วคราว']) assert.ok(list.includes(label), label)
  const row = slice(list, 'function recRowCalm(r) {', 'function openRecurringScreenCalm')
  assert.equal((row.match(/<button/g) || []).length, 1, 'one button per row')
  assert.match(row, /const action = st\.due\s*\? `<button type="button" class="cm-btn sm rec-row-post" onclick="event\.stopPropagation\(\);App\.postRecurringNow\(/)
  assert.match(row, /: `<span class="cm-chev">\$\{I\.glyph\('chevR', 18\)\}<\/span>`/)
  assert.match(row, /data-recurring-id="\$\{esc\(r\.id\)\}"[^>]*onclick="App\.openRecurringActions\(\$\{MTSafeRender\.jsArg\(r\.id\)\}\)"/)
  assert.match(row, /I\.tile\(I\.iconFor\(\{ icon: r\.icon \}, 'recurring'\)\)/)
  assert.match(row, /`\$\{income \? '\+' : '\u2212'\}\$\{money\(r\.amount\)\}`/, 'signed amount, real minus sign')
  const status = slice(list, 'function recStatusCalm(r) {', 'function recRowCalm(r) {')
  for (const label of ['ครบแล้ว', 'หยุดชั่วคราว', 'เลยกำหนด ${late} วัน', 'ถึงกำหนดวันนี้']) assert.ok(status.includes(label), label)
  // The toggle highlight wrapper also finds Calm rows.
  assert.match(app, /\.recurring-item\[data-recurring-id="\$\{cssEscape\(toggledRecurringId\)\}"\], \.rec-row\[data-recurring-id=/)
})

test('recurring menu: shared action sheet, paused items only edit/resume/delete', () => {
  const menu = slice(list, 'function openRecurringActionsCalm(r) {', '\n  }\n')
  assert.match(menu, /App\.openActionSheet\(\{ title: r\.name \|\| 'รายการประจำ', sub, actions \}\)/)
  for (const [label, call] of [['ข้ามรอบนี้', 'App.skipRecurring(r.id)'], ['เลื่อน +7 วัน', 'App.snoozeRecurring(r.id, 7)'], ['แก้ไข', 'App.openRecurringForm(r.id)'], ['ลบ', 'App.deleteRecurring(r.id)']]) {
    assert.ok(menu.includes(`'${label}'`), label)
    assert.ok(menu.includes(call), call)
  }
  assert.match(menu, /r\.paused \? 'เริ่มใช้งานอีกครั้ง' : 'หยุดชั่วคราว', icon: 'clock', run: \(\) => App\.toggleRecurring\(r\.id\)/)
  assert.match(menu, /r\.paused \? null : \{ label: st\.due \? 'บันทึกรอบนี้' : 'บันทึกรอบนี้ตอนนี้', icon: 'check', run: \(\) => App\.postRecurringNow\(r\.id\) \}/)
  assert.match(menu, /\{ label: 'ลบ', icon: 'trash', tone: 'text danger'/)
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const name of ['check', 'chevR', 'cal', 'edit', 'clock', 'trash', 'plus', 'chevL']) assert.ok(icons.glyph(name, 16).length > empty, `glyph ${name}`)
  assert.ok(icons.has('recurring'))
})

test('recurring form: legacy ids for saveRecurring, segmented type and frequency', () => {
  for (const id of ['rec-type', 'rec-name', 'rec-amount', 'rec-rectype', 'rec-day-of-month', 'rec-duration-months', 'rec-days', 'rec-next', 'rec-wallet', 'rec-cat', 'rec-monthly-fields', 'rec-days-field']) assert.ok(form.includes(`id="${id}"`), id)
  assert.match(form, /onclick="App\.saveRecurring\(\$\{MTSafeRender\.jsArg\(id \|\| ''\)\}\)">บันทึก<\/button>/)
  assert.match(form, /\[\['expense', 'รายจ่าย'\], \['income', 'รายรับ'\]\], type, 'App\._recFormTypeCalm'/)
  assert.match(form, /\[\['monthly', 'รายเดือน'\], \['weekly', 'รายสัปดาห์'\], \['days', 'ทุกกี่วัน'\]\], freq, 'App\._recFormFreqCalm'/)
  assert.match(form, /const freq = monthly \? 'monthly' : everyDays === 7 \? 'weekly' : 'days'/)
  assert.match(form, /if \(rectype\) rectype\.value = freq === 'monthly' \? 'monthly' : 'days'/)
  assert.match(form, /if \(days && freq === 'weekly'\) days\.value = '7'/)
  assert.match(form, /if \(cat\) cat\.innerHTML = recCategoryOptionsCalm\(type, cat\.value\)/, 'categories follow the type')
  assert.match(form, /S\.categories\?\.\[type\]/)
})

test('saveRecurring reads amounts without the thousands comma', () => {
  // Number('1,200') is NaN: the blur formatter adds the comma before Save.
  assert.match(save, /const amount = readNumberInput\('rec-amount', 0\)/)
  assert.doesNotMatch(save, /Number\(g\('rec-amount'\)/)
  assert.match(save, /parseInt\(stripNumberCommas\(g\('rec-days'\)\?\.value \|\| '30'\), 10\)/)
})

test('overdue post: Calm dialog names both dates, same two outcomes', () => {
  assert.match(overdue, /const postOnDueDate = \(\) => \{/)
  const calm = slice(overdue, "if (document.documentElement.classList.contains('ui-v2') && window.MTIcons) {", 'return\n    }')
  assert.match(calm, /App\.showConfirm\(\{/)
  assert.match(calm, /icon: 'calendar'/)
  assert.match(calm, /confirmLabel: `วันนี้ \(\$\{thaiDateP2\(todayStr\)\}\)`/)
  assert.match(calm, /extraLabel: `วันครบกำหนด \(\$\{thaiDateP2\(dueDate\)\}\)`/)
  assert.match(calm, /onConfirm: \(\) => \{ if \(_prevPostRecurringNow\) _prevPostRecurringNow\(id\) \}/)
  assert.match(calm, /onExtra: postOnDueDate/)
  assert.doesNotMatch(calm, EMOJI)
  assert.match(overdue, /el\.querySelector\('#p2-rec-orig'\)\.onclick = \(\) => \{\n\s*el\.remove\(\)\n\s*postOnDueDate\(\)/, 'flag-off path shares the same handler')
})

test('Calm recurring slices: no emoji', () => {
  assert.doesNotMatch(list, EMOJI)
  assert.doesNotMatch(form, EMOJI)
})

test('recurring CSS: tokens only, every selector under .ui-v2, hidden fields stay hidden', () => {
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/, 'no hex colours')
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
  assert.match(cssBlock, /\.ui-v2 \.rec-form-calm \[hidden\] \{ display: none !important; \}/, '.bill-form-pair sets display:grid, which would beat [hidden]')
  assert.match(cssBlock, /\.ui-v2 \.rec-list \.rec-row \{[^}]*flex-wrap: nowrap/)
})
