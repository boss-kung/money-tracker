// Regression tests for the P1 fixes (Dec 2026 logic audit).
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const Calc = require('../calculations.js')

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
const app = read('app_v2.js')
const between = (src, start, end) => {
  const from = src.indexOf(start)
  assert.ok(from >= 0, `missing ${start}`)
  const to = src.indexOf(end, from + start.length)
  assert.ok(to > from, `missing ${end}`)
  return src.slice(from, to)
}

test('merge import and replace restore keep saved opening balances', () => {
  assert.doesNotMatch(app, /ensureLedgerBaselines\?\.\(true\)/)
  assert.doesNotMatch(app, /ensureLedgerBaselines\(true\)/)
  assert.match(between(app, 'App._applyImportMergePayload = function', 'App.repairSharedExpenseData'), /App\.ensureLedgerBaselines\?\.\(false\)/)
  assert.match(between(app, 'App._applyBackupPayload = function', 'App.repairSharedExpenseData'), /App\.ensureLedgerBaselines\?\.\(false\)/)
})

test('undo is persisted and a pending delete commits when the page is hidden', () => {
  const undo = between(app, 'App._doUndo = function', 'App._showFieldError = function')
  assert.match(undo, /persist\('undo'\)/)
  assert.match(undo, /visibilitychange/)
  assert.match(undo, /'pagehide'/)
  assert.match(undo, /App\._commitPendingUndo\(\)/)
})

test('both transaction delete paths remove the received-cashback row and undo restores it', () => {
  for (const [start, end] of [
    ['App._confirmDeleteTxCore = function', 'App._deleteTxFromSubCore = function'],
    ['App._deleteTxFromSubCore = function', '\n  }\n'],
  ]) {
    const body = start.startsWith('App._deleteTxFromSubCore')
      ? app.slice(app.indexOf(start), app.indexOf('onSuccess: () => {}', app.indexOf(start)))
      : between(app, start, end)
    assert.match(body, /const removedRewardRows = takeRewardReceivedRows\(removed\)/, start)
    assert.match(body, /restoreRewardReceivedRows\(removedRewardRows\)/, start)
    assert.match(body, /S\.rewardLedger = previousRewardLedger/, start)
  }
})

test('recurring monthly expense reads the real cadence fields and skips income', () => {
  const total = Calc.getRecurringMonthlyExpense([
    { type:'income', amount:30000, recurrenceType:'monthly', recurringDayOfMonth:25 },
    { type:'expense', amount:1000, recurrenceType:'days', everyDays:7 },
    { type:'expense', amount:500, recurrenceType:'monthly', recurringDayOfMonth:1 },
    { type:'expense', amount:9999, recurrenceType:'monthly', paused:true },
    { type:'transfer', amount:2000, recurrenceType:'monthly' },
  ])
  assert.equal(Math.round(total), Math.round(1000 * 365 / 12 / 7) + 500)
  assert.equal(Calc.recurringMonthlyAmount({ amount:300, everyDays:30 }), 300 * 365 / 12 / 30)
})

test('insight engines no longer read the non-existent recurring frequency field', () => {
  for (const file of ['ai_insights.js', 'finance_intelligence.js']) {
    const src = read(file)
    assert.doesNotMatch(src, /\.frequency === '(weekly|yearly)'/, file)
    assert.match(src, /Calc\.getRecurringMonthlyExpense\(recurring\)/, file)
  }
})

test('INS-12 projects only budgeted-category spending against the budget total', () => {
  const body = between(read('ai_insights.js'), 'INS-12', 'savings-forecast')
  assert.match(body, /const projectedBudgeted = totalSpent \/ monthFraction/)
  assert.match(body, /const onTrack = projectedBudgeted <= totalLimit/)
  assert.doesNotMatch(body, /projectedExpense <= totalLimit/)
})
