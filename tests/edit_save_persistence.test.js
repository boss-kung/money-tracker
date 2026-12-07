const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Edit forms whose save looked lost on reopen (r263):
// - installment plan edit ("แก้แผนผ่อน"): the default scope "งวดที่เหลือ" kept
//   past rows' category, and the sheet pre-filled from installment 1;
// - recurring edit ("แก้รายการประจำ"): the next due date was recomputed from
//   the old startDate, and a stale totalOccurrences undid duration and
//   frequency changes.
const app = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')

function slice (startMarker, endMarker) {
  const start = app.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = app.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return app.slice(start, end)
}

const instForm = slice('  function openEditInstallmentGroupCalm(', '  App.openEditInstallmentGroup = function(')
const instSave = slice('  App.saveInstallmentGroupEdit = function(', '/* ====')
const groups = slice('  App.getInstallmentGroups = function() {', '  App.deleteInstallmentGroup = function(')
const recSave = slice('  App.saveRecurring = function(id) {', '  App.snoozeRecurring = function(id, days = 7) {')
const anchor = slice('  App._anchorRecurringNext = function(', '  function migrateRecurringLite() {')

test('installment edit: "งวดที่เหลือ" writes the new category onto past rows too', () => {
  assert.match(instSave, /keep = past\.map\(t => \(\{ \.\.\.t, categoryId, merchant, note,/)
})

test('installment edit sheet pre-fills wallet, category, merchant and note from the current row', () => {
  assert.match(app, /function installmentCurrentRow\(rows\) \{[\s\S]*?find\(t => String\(t\.date \|\| ''\) > today\(\)\) \|\| sorted\[sorted\.length - 1\]/)
  assert.match(instForm, /const current = installmentCurrentRow\(rows\)/)
  for (const field of ['walletId', 'categoryId']) assert.match(instForm, new RegExp(`current\\.${field} === `))
  assert.match(instForm, /id="ieg-merchant" value="\$\{esc\(current\.merchant/)
  assert.match(instForm, /id="ieg-note" value="\$\{esc\(current\.note/)
  assert.doesNotMatch(instForm, /first\.(walletId|categoryId|merchant|note)/)
})

test('installment edit refuses changes that only past rows could carry instead of dropping them', () => {
  assert.match(instSave, /count === 0 && past\.some\(t => t\.walletId !== walletId\)[\s\S]*?_showFieldError\('ieg-wallet'/)
  assert.match(instSave, /past\.length && past\[0\]\.date && startDate !== past\[0\]\.date[\s\S]*?_showFieldError\('ieg-start'/)
})

test('installment groups take wallet, category and merchant from the current row, not storage order', () => {
  assert.match(groups, /const current = g\.next \|\| g\.rows\[g\.rows\.length - 1\][\s\S]*?g\.categoryId = current\.categoryId/)
})

test('recurring save re-anchors the series on the entered next due date', () => {
  assert.match(recSave, /App\._anchorRecurringNext\?\.\(S\.recurring\[idx\], nextDueDate, nextDueDateRaw\)/)
  assert.match(anchor, /r\.startDate = recType\(r\) === 'monthly'\s*\? addMonths\(nextDueDate, -back, preferredDay\(r\)\)\s*: addDays\(nextDueDate, -back \*/)
  // an untouched snooze stays a one-off override
  assert.match(anchor, /r\.nextDueDateOverride === nextDueDate \|\| r\.nextDueDateOverride === enteredDate/)
})

test('recurring save keeps totalOccurrences in step with durationMonths', () => {
  assert.match(recSave, /totalOccurrences: recType === 'monthly' && durationMonths \? durationMonths : undefined/)
})
