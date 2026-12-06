// Installment credit-limit mode (per credit card):
//   'full' (default): the whole remaining installment plan holds the credit limit.
//   'due': only the installments billed in the open statement cycle hold it.
// Debt totals and net worth always count the full remaining plan.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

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

function loadCycles() {
  const context = { module: { exports: {} }, console }
  context.window = context
  vm.runInNewContext(read('credit_card_cycles.js'), context)
  return context.CreditCardCycles || context.module.exports
}

const today = '2026-12-06'
// Plan of 4 × 1,000 on a card that closes on the 25th; first installment posted.
const plan = [
  { id:'p1', type:'expense', walletId:'card', amount:1000, installmentGroupId:'g', date:'2026-11-26' },
  { id:'p2', type:'expense', walletId:'card', amount:1000, installmentGroupId:'g', date:'2026-12-20' },
  { id:'p3', type:'expense', walletId:'card', amount:1000, installmentGroupId:'g', date:'2027-01-20' },
  { id:'p4', type:'expense', walletId:'card', amount:1000, installmentGroupId:'g', date:'2027-02-20' },
]

function loadHelpers(card, transactions = plan) {
  const body = between(app, 'App._getUnpostedInstallmentDebt = function', '// ── ═══════════════════════════════════════════════════════\n  // REWARD ACCOUNT HELPERS')
  const sandbox = {
    window:{ MTLedger:Ledger },
    S:{ transactions, wallets:[card], creditLimitGroups:[] },
    getTODAY:() => today,
    CreditCardCycles:loadCycles(),
    walletById:id => (id === card.id ? card : null),
    creditDebtBalance:w => Math.max(0, -Number(w.balance || 0)),
    App:{
      _expectedLedgerAmountForTx:tx => Number(tx.amount || 0),
      getCreditLimitGroup:() => null,
      getCreditCardsInLimitGroup:() => [],
    },
  }
  vm.runInNewContext(body, sandbox)
  return sandbox.App
}

test('ledger: throughDate keeps only installments dated on or before it', () => {
  const args = { transactions:plan, today, walletId:'card', amountForTx:tx => tx.amount }
  assert.equal(Ledger.getCommittedInstallmentDebt(args), 3000)
  assert.equal(Ledger.getCommittedInstallmentDebt({ ...args, throughDate:'2026-12-25' }), 1000)
  assert.equal(Ledger.getCommittedInstallmentDebt({ ...args, throughDate:'2027-01-25' }), 2000)
})

test('full mode (default) holds the whole remaining plan against the limit', () => {
  const card = { id:'card', type:'credit', balance:-1000, limit:10000, cycleDay:25 }
  const App = loadHelpers(card)
  assert.equal(App.getInstallmentLimitMode(card), 'full')
  assert.equal(App.getCreditUsageForCard('card'), 1000 + 3000)
  assert.equal(App.getAvailableCreditForCard(card), 6000)
})

test('due mode holds only the installment billed in the open cycle', () => {
  const card = { id:'card', type:'credit', balance:-1000, limit:10000, cycleDay:25, installmentLimitMode:'due' }
  const App = loadHelpers(card)
  assert.equal(App.getInstallmentLimitMode(card), 'due')
  assert.equal(App.getInstallmentLimitHold(card), 1000, 'only the 20 Dec installment (cycle ends 25 Dec)')
  assert.equal(App.getCreditUsageForCard('card'), 2000)
  assert.equal(App.getAvailableCreditForCard(card), 8000)
  // Total debt stays full whatever the mode.
  assert.equal(App._getUnpostedInstallmentDebt('card'), 3000)
})

test('due mode: an installment after the cycle end waits for the next cycle', () => {
  const card = { id:'card', type:'credit', balance:0, limit:10000, cycleDay:15, installmentLimitMode:'due' }
  // Cycle 16 Nov – 15 Dec is open on 6 Dec; the 20 Dec row falls in the next one.
  const App = loadHelpers(card)
  assert.equal(App.getInstallmentLimitHold(card), 0)
})

test('net worth counts the full plan whatever the card mode', () => {
  const card = { id:'card', type:'credit', openingBalance:0, balance:-1000, installmentLimitMode:'due' }
  const position = Ledger.getFinancialPosition({ wallets:[card], transactions:plan, today })
  assert.equal(position.liabilities, 4000)
})

test('wallet form offers and saves the installment limit mode', () => {
  assert.match(app, /id="wf-installment-limit-tabs"/)
  assert.match(app, /App\._selectInstallmentLimitMode\('full'\)/)
  assert.match(app, /App\._selectInstallmentLimitMode\('due'\)/)
  assert.match(app, /id="wf-installment-limit-mode" value="\$\{installmentLimitMode\}"/)
  const save = between(app, "const creditLimitMode = document.getElementById('wf-credit-limit-mode')", 'dueDateMode, installmentLimitMode })')
  assert.match(save, /getElementById\('wf-installment-limit-mode'\)\?\.value === 'due' \? 'due' : 'full'/)
})

test('credit cards default to full mode on migration', () => {
  const migrate = between(app, 'function migrateToV5()', 'migrateToV5()\n')
  assert.match(migrate, /if \(w\.installmentLimitMode !== 'due'\) w\.installmentLimitMode = 'full'/)
})

test('the credit-limit tabs only toggle their own row', () => {
  const body = between(app, 'App._selectCreditLimitMode = function', 'App._installmentLimitHint = function')
  assert.match(body, /#wf-credit-limit-mode-tabs \.v5-lm-tab/)
})

test('card detail meter uses the mode-aware hold, debt rows stay full', () => {
  const detail = between(app, 'App.openCCDetail = function', 'const limit = App.getCreditLimitForCard(card)')
  assert.match(detail, /const limitHold = App\.getInstallmentLimitHold\(card\)/)
  assert.match(detail, /const owed = postedOwed \+ limitHold/)
  // The wallet row value and the debt summary keep the full committed amount.
  assert.match(app, /const owed = creditDebtBalance\(w\) \+ Number\(App\._getUnpostedInstallmentDebt\?\.\(w\.id\) \|\| 0\)/)
})
