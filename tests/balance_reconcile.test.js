// Bulk balance reconcile: type real balances for several wallets at once.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const R = require('../balance_reconcile_core.js')
const Ledger = require('../ledger.js')

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
let n = 0
const genId = () => `adj${++n}`
const base = { date: '2026-12-05', createdAt: '2026-12-05T10:00:00.000Z', genId }

function wallets() {
  return [
    { id: 'bank', type: 'bank', name: 'SCB', openingBalance: 10000, balance: 8000, order: 2 },
    { id: 'cash', type: 'cash', name: 'Cash', openingBalance: 500, balance: 500, order: 1 },
    { id: 'card', type: 'credit', name: 'KTC', openingBalance: 0, balance: -3000, ccBilling: { balanceAdjustments: [] }, order: 3 },
    { id: 'gold', type: 'gold', name: 'Gold', units: 1, balance: 40000 },
    { id: 'bnpl', type: 'bnpl', name: 'Later', balance: -900 },
    { id: 'old', type: 'bank', name: 'Old', openingBalance: 0, balance: 0, archived: true },
    { id: 'hid', type: 'ewallet', name: 'Hidden', openingBalance: 0, balance: 0, hiddenFromWalletList: true },
  ]
}
const transactions = [
  { id: 't1', type: 'expense', amount: 2000, walletId: 'bank', date: '2026-11-03' },
  { id: 't2', type: 'expense', amount: 3000, walletId: 'card', date: '2026-11-10' },
]
const flowsOf = (ws, today = '2026-12-05') => Ledger.compute({ transactions, wallets: ws, today })

test('only visible cash wallets and credit cards can be reconciled, in list order', () => {
  assert.deepEqual(R.eligibleWallets(wallets()).map(w => w.id), ['cash', 'bank', 'card'])
})

test('blank input leaves a wallet alone; same balance makes no change', () => {
  const ws = wallets()
  const p = R.plan({ ...base, wallets: ws, flows: flowsOf(ws), inputs: { bank: '', cash: '500' } })
  assert.equal(p.changes.length, 0)
  assert.equal(p.invalid.length, 0)
})

test('parseAmount accepts commas and baht sign, rejects junk and 3 decimals', () => {
  assert.deepEqual(R.parseAmount('12,345.50'), { empty: false, value: 12345.5, valid: true })
  assert.equal(R.parseAmount('฿ 1,000').value, 1000)
  assert.equal(R.parseAmount('-250').value, -250)
  assert.equal(R.parseAmount('1.234').valid, false)
  assert.equal(R.parseAmount('abc').valid, false)
  assert.equal(R.parseAmount('  ').empty, true)
})

test('a cash wallet gets a dated adjustment that brings the Ledger to the typed balance', () => {
  const ws = wallets()
  const p = R.plan({ ...base, wallets: ws, flows: flowsOf(ws), inputs: { bank: '6,750' } })
  assert.equal(p.changes.length, 1)
  const c = p.changes[0]
  assert.equal(c.before, 8000)
  assert.equal(c.amount, -1250)
  assert.equal(c.patch.openingBalance, 10000, 'history baseline stays')
  Object.assign(ws.find(w => w.id === 'bank'), c.patch)
  assert.equal(10000 + flowsOf(ws).cash.bank, 6750)
  assert.equal(10000 + flowsOf(ws, '2026-12-04').cash.bank, 8000, 'days before the adjustment keep their balance')
  assert.equal(c.patch.balanceAdjustments.at(-1).source, 'reconcile')
})

test('a card is typed as the amount owed and adjusts its latest cycle', () => {
  const ws = wallets()
  const p = R.plan({ ...base, wallets: ws, flows: flowsOf(ws), inputs: { card: '3,400' }, nextSequence: 7.5 })
  const c = p.changes[0]
  assert.equal(c.kind, 'credit')
  assert.equal(c.after, -3400)
  assert.equal(c.amount, -400)
  const row = c.patch.ccBilling.balanceAdjustments.at(-1)
  assert.equal(row.createdSequence, 7.5)
  assert.equal(row.date, '2026-12-05')
  Object.assign(ws.find(w => w.id === 'card'), c.patch)
  assert.equal(flowsOf(ws).cash.card, -3400)
  // A negative entry means the bank owes the user (overpaid card).
  assert.equal(R.targetBalance({ type: 'credit' }, -150), 150)
})

test('net is the net-worth effect across wallets; invalid input blocks nothing else but is reported', () => {
  const ws = wallets()
  const p = R.plan({ ...base, wallets: ws, flows: flowsOf(ws), inputs: { bank: '9000', cash: '300', card: '2,500', gold: '1', hid: 'x1' } })
  assert.deepEqual(p.changes.map(c => [c.walletId, c.amount]), [['cash', -200], ['bank', 1000], ['card', 500]])
  assert.equal(p.net, 1300)
  assert.deepEqual(p.invalid, [], 'hidden and investment wallets are not read')
  const bad = R.plan({ ...base, wallets: ws, flows: flowsOf(ws), inputs: { bank: '9,0,0.123' } })
  assert.deepEqual(bad.invalid, ['bank'])
})

test('a wallet without a baseline gets one from its stored balance before the adjustment', () => {
  const ws = [{ id: 'w', type: 'ewallet', balance: 1200 }]
  const p = R.plan({ ...base, wallets: ws, flows: { cash: {} }, inputs: { w: '1000' } })
  assert.equal(p.changes[0].patch.openingBalance, 1200)
  assert.equal(p.changes[0].amount, -200)
  assert.equal(p.changes[0].hadOpening, false)
})

test('revert removes only the rows this reconcile added', () => {
  const ws = wallets()
  ws[0].balanceAdjustments = [{ id: 'keep', date: '2026-12-01', amount: 5 }]
  const p = R.plan({ ...base, wallets: ws, flows: flowsOf(ws), inputs: { bank: '7000', card: '0' } })
  const byId = Object.fromEntries(ws.map(w => [w.id, w]))
  p.changes.forEach(c => Object.assign(byId[c.walletId], c.patch))
  R.revert(ws, p.changes)
  assert.deepEqual(byId.bank.balanceAdjustments.map(r => r.id), ['keep'])
  assert.deepEqual(byId.card.ccBilling.balanceAdjustments, [])
  assert.equal(byId.bank.openingBalance, 10000)
})

test('plan refuses a malformed date', () => {
  assert.throws(() => R.plan({ wallets: [], flows: {}, date: '5/12/2026' }))
})

test('the screen is wired in, saves through commitMutation and offers undo', () => {
  const app = read('app_v2.js')
  const start = app.indexOf('Bulk balance reconcile (Calm Minimal)')
  assert.ok(start > 0)
  const block = app.slice(start, app.indexOf('})();', start))
  assert.match(block, /App\.openBalanceReconcileScreen = function/)
  assert.match(block, /commitMutation\(/)
  assert.match(block, /App\._withUndo\(/)
  assert.match(block, /R\.revert\(S\.wallets, changes\)/)
  assert.match(block, /currentPlan\(\{ fresh: true \}\)/, 'save reads fresh Ledger flows')
  assert.doesNotMatch(block, /\balert\(|\bconfirm\(|\bprompt\(/)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, 'no hardcoded colours')
  assert.match(app, /\{ label: 'ปรับยอดตามยอดจริง', icon: 'edit', run: \(\) => App\.openBalanceReconcileScreen\?\.\(\) \}/, 'wallets header ⋯ menu entry')
  assert.match(app, /label: 'ปรับยอดตามยอดจริง'.*onclick: 'App\.openBalanceReconcileScreen\(\)'/, 'More entry')
})

test('the core module ships in production, demo and the offline cache', () => {
  assert.match(read('index.html'), /<script defer src="balance_reconcile_core\.js\?v=/)
  assert.match(read('demo/index.html'), /<script src="\.\.\/balance_reconcile_core\.js\?v=/)
  assert.ok(require('../release_manifest.js').coreAssets.includes('./balance_reconcile_core.js'))
})
