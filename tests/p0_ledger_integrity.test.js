// Regression tests for the P0 ledger integrity fixes (Dec 2026 logic audit):
//   1. Crypto trades move wallet cash through the Ledger, not openingBalance.
//   2. A stale ledgerAmount on a non-expense row never decides the wallet flow.
//   3. Instant discount fields only live on a credit card expense.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const Ledger = require('../ledger.js')
const CC = require('../credit_card_cycles.js')

const app = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')

const wallets = [
  { id:'bank', type:'bank', openingBalance:0 },
  { id:'other', type:'bank', openingBalance:0 },
  { id:'card', type:'credit', openingBalance:0 },
]

// ── P0-2: stale ledgerAmount on non-expense rows ─────────────────────────────

test('income edited from an expense moves its amount, not the stale ledgerAmount', () => {
  const transactions = [{ id:'t', type:'income', walletId:'bank', amount:800, ledgerAmount:500, date:'2026-12-01' }]
  const flows = Ledger.compute({ transactions, wallets, today:'2026-12-04' })
  assert.equal(flows.cash.bank, 800)
})

test('transfer edited from an expense moves its amount on both sides', () => {
  const transactions = [{ id:'t', type:'transfer', walletId:'bank', toWalletId:'other', amount:3000, ledgerAmount:500, date:'2026-12-01' }]
  const flows = Ledger.compute({ transactions, wallets, today:'2026-12-04' })
  assert.equal(flows.cash.bank, -3000)
  assert.equal(flows.cash.other, 3000)
})

test('getLedgerAmountForTx ignores a stored ledgerAmount on every non-expense type', () => {
  for (const type of ['income', 'transfer', 'cc_payment', 'bnpl_payment']) {
    assert.equal(Ledger.getLedgerAmountForTx({ type, amount:1200, ledgerAmount:1 }, { wallets }), 1200, type)
  }
  // Expenses still honour the personal share they store.
  assert.equal(Ledger.getLedgerAmountForTx({ type:'expense', walletId:'bank', amount:1200, ledgerAmount:400 }, { wallets }), 400)
})

test('card billing charges a transfer out of a card by its amount, not a stale ledgerAmount', () => {
  const card = { id:'c', type:'credit', cycleDay:25, dueAfterCycleDays:10, openingBalance:0 }
  const transactions = [{ id:'t', type:'transfer', walletId:'c', toWalletId:'bank', amount:3000, ledgerAmount:500, date:'2026-12-01' }]
  const state = CC.buildCardBillingState({ card, transactions, refDate:'2026-12-04', amountForTx:tx => Number(tx.ledgerAmount ?? tx.amount) })
  const flows = Ledger.compute({ transactions, wallets:[card], today:'2026-12-04' })
  assert.equal(flows.cash.c, -3000)
  assert.equal(Math.round(state.postedDebt), 3000)
})

test('saving an edit drops derived fields the new draft no longer carries', () => {
  assert.match(app, /const EDIT_DERIVED_TX_FIELDS = \['ledgerAmount', 'benefitBaseAmount', 'instantDiscountAmount', 'rewardEstimate'\]/)
  assert.match(app, /S\.transactions\[idx\] = App\._mergeEditedTx\(S\.transactions\[idx\], tx\)/)
  assert.doesNotMatch(app, /S\.transactions\[idx\] = \{ \.\.\.S\.transactions\[idx\], \.\.\.tx \}/)
  const body = app.slice(app.indexOf('App._mergeEditedTx = function'), app.indexOf('App.saveTx = function'))
  const merge = new Function('EDIT_DERIVED_TX_FIELDS', 'App', `${body}; return App._mergeEditedTx`)(
    ['ledgerAmount', 'benefitBaseAmount', 'instantDiscountAmount', 'rewardEstimate'], {})
  const merged = merge(
    { id:'t', type:'expense', amount:300, ledgerAmount:300, benefitBaseAmount:1000, instantDiscountAmount:700, rewardEstimate:{ discount:700 }, createdAt:'x' },
    { id:'t', type:'income', amount:800 },
  )
  assert.deepEqual(merged, { id:'t', type:'income', amount:800, createdAt:'x' })
})

// ── P0-3: instant discount fields ────────────────────────────────────────────

test('the instant discount helper clears the gross/discount pair off non-card or non-expense rows', () => {
  const body = app.slice(app.indexOf('App._applyInstantDiscountToTx = function'), app.indexOf('// Reward caps and threshold triggers'))
  assert.match(body, /if \(tx\.type !== 'expense'\) return App\._clearInstantDiscountFields\(tx\)/)
  assert.match(body, /if \(!wallet \|\| wallet\.type !== 'credit'\) return App\._clearInstantDiscountFields\(tx\)/)
})

test('boot repair removes stale derived fields once and persists', () => {
  assert.match(app, /App\._repairStaleDerivedTxFields = function\(\)/)
  assert.match(app, /const repairedStaleTxFields = App\._repairStaleDerivedTxFields\(\)/)
  assert.match(app, /if \(repairedInstallmentLedgerAmounts > 0 \|\| repairedStaleTxFields > 0\) persist\(\)/)
})

// ── P0-1: crypto trades ──────────────────────────────────────────────────────

test('crypto trades saved with cashLedger move wallet cash through the Ledger', () => {
  const cryptoTransactions = [
    { id:'buy', type:'buy', sourceWalletId:'bank', cashLedger:true, cashDeltaTHB:-1000, date:'2026-12-01' },
    { id:'sell', type:'sell', sourceWalletId:'bank', cashLedger:true, cashDeltaTHB:450.5, date:'2026-12-02' },
  ]
  const transactions = [{ id:'salary', type:'income', walletId:'bank', amount:50000, date:'2026-12-01' }]
  const flows = Ledger.compute({ transactions, wallets, cryptoTransactions, today:'2026-12-04' })
  // A wallet whose openingBalance is 0 ends at 50,000 - 1,000 + 450.50.
  assert.equal(flows.cash.bank, 49450.5)
})

test('legacy crypto trades (no cashLedger) and future-dated ones move no cash', () => {
  const cryptoTransactions = [
    { id:'legacy', type:'buy', sourceWalletId:'bank', priceTHB:1000, units:1, date:'2026-11-01' },
    { id:'future', type:'buy', sourceWalletId:'bank', cashLedger:true, cashDeltaTHB:-200, date:'2026-12-31' },
    { id:'no-wallet', type:'buy', sourceWalletId:'', cashLedger:true, cashDeltaTHB:-300, date:'2026-12-01' },
  ]
  const flows = Ledger.compute({ wallets, cryptoTransactions, today:'2026-12-04' })
  assert.equal(flows.cash.bank || 0, 0)
  assert.equal(Ledger.getCryptoTradeCashDelta(cryptoTransactions[0]), 0)
})

test('crypto saves never rewrite a wallet openingBalance', () => {
  assert.doesNotMatch(app, /updateWalletOpeningBalance/)
  assert.doesNotMatch(app, /openingBalance \|\| wallet\.balance/)
  assert.match(app, /cryptoTransactions:S\.cryptoTransactions \|\| \[\],\n\s+today:today\(\)/)
  const save = app.slice(app.indexOf('App.saveCryptoTx = function'), app.indexOf("notify('บันทึกรายการคริปโตแล้ว'"))
  assert.match(save, /cashDeltaTHB = -totalCost/)
  assert.match(save, /cashDeltaTHB = round2\(proceeds - feeTHB\)/)
  assert.match(save, /cashLedger: true, cashDeltaTHB/)
})

test('deleting a holding keeps its cash trades, and a wallet with crypto cash history is archived', () => {
  const del = app.slice(app.indexOf('App.deleteCryptoHolding = function'), app.indexOf('App.saveCryptoHolding = async function'))
  assert.match(del, /tx\.holdingId !== holdingId \|\| tx\.cashLedger === true/)
  const delWallet = app.slice(app.indexOf('App.deleteWallet = function'), app.indexOf('const removedWallet = walletById(id)'))
  assert.match(delWallet, /cryptoCashRefs/)
})
