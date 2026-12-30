// Money put back on a credit card lowers the debt and is not income (P-03, r276).
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const Ledger = require('../ledger.js')
globalThis.MTLedger = Ledger
const Calc = require('../calculations.js')
const calc = Calc.getMonthlyIncomeExpense ? Calc : Calc.Calc
const C = require('../statement_import_core.js')

const wallets = [{ id: 'card', type: 'credit', balance: 0, openingBalance: 0 }, { id: 'bank', type: 'bank', balance: 0, openingBalance: 0 }]
const month = '2026-11'
const pay = { id: 'a', type: 'income', amount: 30000, walletId: 'bank', categoryId: 'salary', date: `${month}-01` }
const spend = { id: 'b', type: 'expense', amount: 1000, walletId: 'card', categoryId: 'food', date: `${month}-02` }
const item = { type: 'income', walletId: 'card', amount: 200, date: `${month}-03`, desc: 'CASHBACK', flags: ['card_credit'], importKey: 'k', categoryId: 'other_income' }
const credit = C.toTransaction(item, { id: 'c', createdAt: 'n', createdSequence: 1, today: '2026-12-31' })

test('an imported card credit lowers the card debt but not income, savings or categories', () => {
  assert.equal(credit.incomeTreatment, 'card_credit')
  const txs = [pay, spend, credit]
  const stats = calc.getMonthlyIncomeExpense(txs, month, [], wallets)
  assert.equal(stats.income, 30000)
  assert.equal(stats.expense, 1000)
  assert.equal(stats.reimbursementInflow, 0)
  const byCat = calc.getCategoryBreakdown(txs, month, { type: 'income', categories: [] })
  assert.deepEqual(byCat.map(r => [r.id, r.amount]), [['salary', 30000]])
  assert.equal(Ledger.compute({ transactions: txs, wallets, today: '2026-12-31' }).cash.card, -800)
})

test('ordinary income and card payments are untouched', () => {
  const plain = C.toTransaction({ ...item, walletId: 'bank', flags: [] }, { id: 'd', createdAt: 'n', createdSequence: 2, today: '2026-12-31' })
  assert.equal('incomeTreatment' in plain, false)
  assert.equal(calc.isNonIncomeTx(plain), false)
  assert.equal(calc.isNonIncomeTx({ type: 'income', reimbursesSharedExpenseTxId: 'x' }), true)
})

test('"ลดหนี้บัตร" keeps its promise, for rows already saved too', () => {
  assert.equal(calc.isCardCreditTx({ type: 'income', isRewardReceived: true, note: 'Statement Credit – KTC' }), true)
  assert.equal(calc.isCardCreditTx({ type: 'income', isRewardReceived: true, note: 'รับ Cashback KTC' }), false, 'cashback into a bank is income')
  assert.equal(calc.isCardCreditTx({ type: 'income', note: 'Statement Credit – KTC' }), false)
  const app = readFileSync(join(__dirname, '../app_v2.js'), 'utf8')
  assert.match(app, /isRewardReceived: true, incomeTreatment: 'card_credit', statementId/)
  assert.match(app, /Calc\.isCardCreditTx\?\.\(existingTx\)[^\n]*'card_credit' : undefined/, 'editing keeps the mark')
})
