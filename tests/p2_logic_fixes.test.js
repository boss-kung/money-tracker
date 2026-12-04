// Regression tests for the P2 fixes (Dec 2026 logic audit).
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const Ledger = require('../ledger.js')
const Core = require('../shortcut_capture_core.js')

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
const app = read('app_v2.js')
const between = (src, start, end) => {
  const from = src.indexOf(start)
  assert.ok(from >= 0, `missing ${start}`)
  const to = src.indexOf(end, from + start.length)
  assert.ok(to > from, `missing ${end}`)
  return src.slice(from, to)
}

// ── Credit card payment date ─────────────────────────────────────────────────

function ccPayContext(dateValue) {
  const card = { id:'c', type:'credit', name:'Card' }
  const source = { id:'cash', type:'bank', balance:5000 }
  const fields = { 'cc-pay-wallet':{ value:'cash' }, 'cc-pay-amount':{ value:'1000' }, 'cc-pay-statement':{ value:'st' } }
  if (dateValue !== undefined) fields['cc-pay-date'] = { value:dateValue }
  const errors = []
  const ctx = {
    S:{ wallets:[card, source], transactions:[], payingCardId:'c', editingCCPaymentId:null, page:'wallets' },
    App:{ getCreditCardDueInfo:() => ({ statement:{ id:'st' } }), getCardStatement:() => ({ id:'st' }), getCreditCardBillingState:() => ({ statements:[{ id:'st' }] }), _isPostedTx:() => true, getCCPaymentCashAmount:t => t.amount, getAvailableCashBalance:() => source.balance, _showFieldError:(id, msg) => errors.push([id, msg]), recalculateWalletBalances() {}, closeOverlay() {}, renderWallets() {} },
    walletById:id => id === 'c' ? card : source, isCCPaymentSourceWallet:() => true, Calc:{ genId:() => 'new' },
    document:{ getElementById:id => fields[id] || null, querySelector:() => null },
    today:() => '2026-06-03', localNow:() => new Date().toISOString(), nextTransactionCreationSequence:() => 1, persist:() => true, money:String, toast() {},
  }
  vm.runInNewContext(between(app, '  App.saveCCPay = function()', '  // ── Installment center + recurring due schedule'), ctx)
  return { ctx, errors }
}

test('a credit card payment is saved on the date the user picks', () => {
  const { ctx } = ccPayContext('2026-05-28')
  ctx.App.saveCCPay()
  assert.equal(ctx.S.transactions[0].date, '2026-05-28')
})

test('the payment form offers a date row and rejects an empty date', () => {
  assert.match(app, /id="cc-pay-date" value="\$\{esc\(editingTx\?\.date \|\| getTODAY\(\)\)\}"/)
  const { ctx, errors } = ccPayContext('')
  ctx.App.saveCCPay()
  assert.equal(ctx.S.transactions.length, 1, 'no date field value falls back to today')
  assert.equal(ctx.S.transactions[0].date, '2026-06-03')
  const bad = ccPayContext('28/05/2026')
  bad.ctx.App.saveCCPay()
  assert.equal(bad.ctx.S.transactions.length, 0)
  assert.equal(bad.errors[0][0], 'cc-pay-date')
  assert.equal(errors.length, 0)
})

// ── Bank balance edit ────────────────────────────────────────────────────────

test('a cash wallet balance adjustment moves the balance from its date only', () => {
  const wallets = [{ id:'bank', type:'bank', openingBalance:1000, balanceAdjustments:[{ id:'a', date:'2026-12-04', amount:-250 }] }]
  assert.equal(Ledger.compute({ wallets, today:'2026-12-03' }).cash.bank || 0, 0)
  assert.equal(Ledger.compute({ wallets, today:'2026-12-04' }).cash.bank, -250)
})

test('editing a cash wallet balance records an adjustment instead of rewriting openingBalance', () => {
  const save = between(app, 'App.saveWallet = function', 'const bnplScheduleUpdates = []')
  assert.match(save, /const keepsLedger = !!previousWallet && previousWallet\.type === type && previousWallet\.openingBalance !== undefined/)
  assert.match(save, /data\.openingBalance = previousWallet\.openingBalance/)
  assert.match(save, /data\.balanceAdjustments = \[\.\.\.adjustments, \{ id:genId\(\), date:today\(\), amount, createdAt:nowISO\(\) \}\]/)
})

// ── Insufficient-balance checks ──────────────────────────────────────────────

test('every insufficient-balance check reads the Ledger without the edited row', () => {
  const validator = between(app, 'App.validateTransactionDraft = function', 'UPDATED openWalletForm')
  assert.match(validator, /return App\.getAvailableCashBalance\(walletId, \{ excludeTxId: origTx\?\.id \|\| '' \}\)/)
  assert.doesNotMatch(validator, /if \(origTx\.type === 'expense'\) bal \+= Number\(origTx\.amount/)
  const pay = between(app, 'App.saveCCPay = function', '// ── Installment center')
  assert.match(pay, /App\.getAvailableCashBalance\(sourceId, \{ excludeTxId: existingTx\?\.id \|\| '' \}\)/)
  assert.match(app, /App\.getAvailableCashBalance = function\(walletId, \{ excludeTxId = '' \} = \{\}\)/)
})

// ── Shortcut capture transfers ───────────────────────────────────────────────

const shortcutWallets = [
  { id:'scb', type:'bank', shortcutCaptureAliases:[{ source:'scb', kind:'account', last4:'1111' }] },
  { id:'kbank', type:'bank', shortcutCaptureAliases:[{ source:'kbank', kind:'account', last4:'2222' }] },
  { id:'card', type:'credit', shortcutCaptureAliases:[{ source:'kbank', kind:'card', last4:'3333' }] },
]
const capture = (id, direction, extra = {}) => ({ capture_id:id, direction, amount:'5000', parse_status:'parsed', transaction_datetime:'2026-12-04T09:00:00+07:00', ...extra })

test('a debit and a credit between two own wallets are offered as one transfer', () => {
  const items = [
    capture('out', 'debit', { source:'scb', account_last4:'1111' }),
    capture('in', 'credit', { source:'kbank', account_last4:'2222', transaction_datetime:'2026-12-04T09:02:00+07:00' }),
  ]
  const pairs = Core.findTransferPairs(items, shortcutWallets)
  assert.deepEqual({ ...pairs.get('out') }, { kind:'transfer', otherId:'in', fromWalletId:'scb', toWalletId:'kbank' })
  assert.deepEqual({ ...pairs.get('in') }, { kind:'transfer', otherId:'out', fromWalletId:'scb', toWalletId:'kbank' })
})

test('no transfer pair across different amounts, a card, unknown accounts or far-apart times', () => {
  const out = capture('out', 'debit', { source:'scb', account_last4:'1111' })
  for (const other of [
    capture('in', 'credit', { source:'kbank', account_last4:'2222', amount:'4999' }),
    capture('in', 'credit', { source:'kbank', card_last4:'3333' }),
    capture('in', 'credit', { source:'ktb', account_last4:'9999' }),
    capture('in', 'credit', { source:'kbank', account_last4:'2222', transaction_datetime:'2026-12-04T12:00:00+07:00' }),
  ]) assert.equal(Core.findTransferPairs([out, other], shortcutWallets).size, 0, JSON.stringify(other))
})

test('inbox flags keep duplicates first and a saved transfer covers its other side', () => {
  const items = [
    capture('out', 'debit', { source:'scb', account_last4:'1111' }),
    capture('in', 'credit', { source:'kbank', account_last4:'2222' }),
  ]
  assert.equal(Core.inboxFlags(items, [], shortcutWallets).get('out').kind, 'transfer')
  const saved = [{ id:'shortcut:out', type:'transfer', amount:5000, date:'2026-12-04', externalCapture:{ provider:'ios_shortcut', captureId:'out' } }]
  assert.equal(Core.inboxFlags([items[1]], saved, shortcutWallets).get('in').kind, 'saved')
})

test('opening a paired capture prefills a transfer and the save remembers the right side', () => {
  const src = read('shortcut_capture.js')
  assert.match(src, /Object\.assign\(mapped\.draft, \{ type: 'transfer', walletId: pair\.fromWalletId, toWalletId: pair\.toWalletId/)
  assert.match(src, /const mappedWallet = savedType === 'transfer' && creditSide \? state\?\.tx\?\.toWalletId : state\?\.tx\?\.walletId/)
})

// ── Goals sharing one wallet ─────────────────────────────────────────────────

function goalContext(goals, balance) {
  const ctx = { S:{ goals }, App:{}, walletById:() => ({ id:'w', balance }) }
  vm.runInNewContext(between(app, '  App.getGoalCurrentAmount = function', '  App.getGoalProgress = function'), ctx)
  return ctx.App.getGoalCurrentAmount
}

test('goals linked to one wallet share its balance instead of each counting all of it', () => {
  const goals = [
    { id:'a', mode:'linked', linkedWalletId:'w', targetAmount:30000, status:'active' },
    { id:'b', mode:'linked', linkedWalletId:'w', targetAmount:50000, status:'active' },
  ]
  const amount = goalContext(goals, 50000)
  assert.equal(amount(goals[0]), 30000)
  assert.equal(amount(goals[1]), 20000)
  assert.equal(amount(goals[0]) + amount(goals[1]), 50000)
  assert.equal(goalContext(goals, 100000)(goals[1]), 70000, 'the last goal keeps the surplus')
  assert.equal(amount({ id:'new', mode:'linked', linkedWalletId:'w', targetAmount:1000 }), 0, 'a new draft comes after the saved goals')
  assert.equal(goalContext([{ ...goals[0], status:'archived' }, goals[1]], 50000)(goals[1]), 50000, 'archived goals do not hold money')
})

// ── Thai bank holidays ───────────────────────────────────────────────────────

test('the MM-DD holiday fallback uses Coronation Day 4 May and only fills uncovered years', () => {
  for (const file of ['app_v2.js', 'credit_card_cycles.js']) {
    const src = read(file)
    assert.doesNotMatch(src, /'05-05'/, file)
    assert.match(src, /'05-04'/, file)
  }
  require('../thai_bank_holidays.js')
  const CC = require('../credit_card_cycles.js')
  // In a covered year only the dataset counts: Tue 2026-05-05 is a business day.
  assert.equal(CC.shiftBackwardsToBusinessDay('2026-05-05'), '2026-05-05')
  // 2031 is outside the dataset: the fallback still applies, without 5 May.
  assert.equal(CC.shiftBackwardsToBusinessDay('2031-05-05'), '2031-05-05')
  assert.equal(CC.shiftBackwardsToBusinessDay('2031-12-10'), '2031-12-09')
  assert.match(app, /App\._thaiHolidayCoverageText = function\(meta\)/)
})

// ── BNPL purchase delete ─────────────────────────────────────────────────────

test('deleting a BNPL purchase removes its installment payments and undo brings them back', () => {
  const helper = between(app, 'function takeBnplPlanPayments(plan) {', 'App._takeBnplPlanPayments = takeBnplPlanPayments')
  const ctx = { S:{ transactions:[
    { id:'p1', type:'bnpl_payment', bnplPlanId:'plan' },
    { id:'p2', type:'bnpl_payment', bnplPlanId:'other' },
    { id:'legacy', type:'bnpl_payment' },
    { id:'x', type:'expense' },
  ] } }
  vm.runInNewContext(`${helper}; result = takeBnplPlanPayments({ id:'plan', schedule:[{ paidTxId:'legacy' }, { paidTxId:null }] })`, ctx)
  assert.equal(JSON.stringify(ctx.result.map(row => row.id)), '["p1","legacy"]')
  assert.equal(JSON.stringify(ctx.S.transactions.map(row => row.id)), '["p2","x"]')
  for (const [start, end] of [['App._confirmDeleteTxCore = function', 'App._deleteTxFromSubCore = function'], ['App._deleteTxFromSubCore = function', 'onSuccess: () => {}']]) {
    const body = between(app, start, end)
    assert.match(body, /const removedBnplPayments = takeBnplPlanPayments\(_removedBNPLPlan\)/, start)
    assert.match(body, /if \(removedBnplPayments\.length\) S\.transactions\.push\(\.\.\.removedBnplPayments\)/, start)
    assert.match(body, /const previousTransactions = S\.transactions\.slice\(\)/, start)
  }
})
