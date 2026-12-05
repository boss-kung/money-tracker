// Regression tests for the P3 consistency fixes (Dec 2026 logic audit):
//   1. The dashboard daily budget chip uses the same budget progress as the
//      budget screen and alerts (installments included).
//   2. Card available credit and net worth share one "unposted installment
//      debt" rule (MTLedger.getCommittedInstallmentDebt).
//   3. Budget progress survives rows without a date; dead getDueDate is gone.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const Calc = require('../calculations.js')
const Ledger = require('../ledger.js')

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
const app = read('app_v2.js')
const between = (src, start, end) => {
  const from = src.indexOf(start)
  assert.ok(from >= 0, `missing ${start}`)
  const to = src.indexOf(end, from + start.length)
  assert.ok(to > from, `missing ${end}`)
  return src.slice(from, to)
}

// ── 1. Daily budget chip ─────────────────────────────────────────────────────

test('no hook recomputes the daily chip without installments', () => {
  assert.doesNotMatch(app, /fixDailyChips/)
  assert.doesNotMatch(app, /spentNoInstall/)
  const chip = between(app, 'function dailyChip(b)', '\n    }\n')
  assert.match(chip, /b\.monthlyLimit - b\.spent/, 'chip reads the shared budget progress')
})

test('budget progress counts installment rows like any other posted expense', () => {
  const rows = Calc.getBudgetProgress([
    { id:'a', type:'expense', categoryId:'food', amount:300, date:'2026-12-01' },
    { id:'b', type:'expense', categoryId:'food', amount:1000, installmentGroupId:'g', date:'2026-12-02' },
  ], [{ categoryId:'food', monthlyLimit:5000 }], { expense:[{ id:'food', label:'Food' }] }, '2026-12')
  assert.equal(rows[0].spent, 1300)
})

// ── 2. One unposted installment debt rule ───────────────────────────────────

test('card committed debt delegates to the ledger rule', () => {
  const body = between(app, 'App._getUnpostedInstallmentDebt = function', 'App.getCreditUsageForCard = function')
  assert.match(body, /window\.MTLedger\.getCommittedInstallmentDebt\(/)
  assert.doesNotMatch(body, /scheduled === true/)
  assert.match(body, /amountForTx:tx => App\._expectedLedgerAmountForTx\(tx\)/)
})

test('a future installment without the scheduled flag counts for credit and net worth alike', () => {
  const card = { id:'card', type:'credit', openingBalance:0, balance:-1000 }
  const transactions = [
    { id:'1', type:'expense', walletId:'card', amount:1000, installmentGroupId:'g', date:'2026-12-01' },
    // Imported or older rows may lack scheduled:true; they are still unposted.
    { id:'2', type:'expense', walletId:'card', amount:1000, installmentGroupId:'g', date:'2027-01-01' },
    { id:'3', type:'expense', walletId:'card', amount:1000, installmentGroupId:'g', date:'2027-02-01', scheduled:true },
    // A non-installment future row and another card's row are not this card's committed debt.
    { id:'4', type:'expense', walletId:'card', amount:999, date:'2027-01-05' },
    { id:'5', type:'expense', walletId:'other', amount:777, installmentGroupId:'h', date:'2027-01-05' },
  ]
  const today = '2026-12-04'
  const body = between(app, 'App._getUnpostedInstallmentDebt = function', 'App.getCreditUsageForCard = function')
  const sandbox = {
    window:{ MTLedger:Ledger },
    S:{ transactions, wallets:[card] },
    getTODAY:() => today,
    App:{ _expectedLedgerAmountForTx:tx => Ledger.getLedgerAmountForTx(tx, { wallets:[card], preferStored:false }) },
  }
  vm.runInNewContext(body, sandbox)
  const committed = sandbox.App._getUnpostedInstallmentDebt('card')
  assert.equal(committed, 2000)

  const position = Ledger.getFinancialPosition({ wallets:[card], transactions, today })
  assert.equal(position.liabilities, 1000 + committed, 'net worth carries the same committed debt')
})

// ── 3. Budget progress input safety ─────────────────────────────────────────

test('budget progress ignores rows without a date instead of throwing', () => {
  const rows = Calc.getBudgetProgress([
    { id:'nodate', type:'expense', categoryId:'food', amount:200 },
    null,
    { id:'ok', type:'expense', categoryId:'food', amount:150, date:'2026-12-01' },
  ], [{ categoryId:'food', monthlyLimit:1000 }], { expense:[] }, '2026-12')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].spent, 150)
  assert.doesNotThrow(() => Calc.getBudgetProgress(undefined, undefined, undefined, '2026-12'))
})

test('the unused getDueDate helper is removed everywhere', () => {
  assert.equal(typeof Calc.getDueDate, 'undefined')
  assert.doesNotMatch(app, /getDueDate/)
})
