// A reconcile (any persist, wallet save or bulk reconcile) must not change what
// freshly seeded data shows, and card debt that existed before the first record
// must not be inferred onto a bill whose due date had already passed (r236).
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const CC = require('../credit_card_cycles.js')
const Ledger = require('../ledger.js')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const card = { id: 'ktc', type: 'credit', cycleDay: 25, dueAfterCycleDays: 10, dueDateMode: 'afterCycle' }

// Same order as App.recalculateWalletBalances: baselines for wallets without
// one, then MTLedger.reconcileWallets. With no market price the app values an
// investment wallet at its manualPrice.
function reconcile(wallets, transactions, today) {
  const flows = Ledger.compute({ wallets, transactions, loans: [], cryptoTransactions: [], today })
  const withBaselines = wallets.map(w => {
    if (['gold', 'crypto', 'fcd'].includes(w.type)) {
      return w.openingUnits === undefined ? { ...w, openingUnits: Number(w.units || 0) - (flows.units[w.id] || 0) } : w
    }
    return w.openingBalance === undefined ? { ...w, openingBalance: Number(w.balance || 0) - (flows.cash[w.id] || 0) } : w
  })
  const rows = Ledger.reconcileWallets({ wallets: withBaselines, flows, investmentUnitPrice: w => Number(w.manualPrice || 0) })
  return withBaselines.map(w => ({ ...w, ...rows.find(r => r.id === w.id) }))
}

function loadDefaultWallets(file) {
  const context = { Date }
  vm.createContext(context)
  vm.runInContext(`${read(file)}\n;globalThis.__wallets = DEFAULT_WALLETS`, context)
  return context.__wallets
}

// Date whose no-argument form and Date.now() are 10:00 local time on `day`.
function fixedDateOn(day) {
  const fixed = new Date(`${day}T10:00:00`).getTime()
  return class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fixed])) }
    static now() { return fixed }
  }
}

// DEFAULT_WALLETS and DEFAULT_TRANSACTIONS as a fresh install seeds them on `day`.
function loadSampleOn(file, day) {
  const context = { Date: fixedDateOn(day) }
  vm.createContext(context)
  vm.runInContext(`${read(file)}\n;globalThis.__seed = { wallets: DEFAULT_WALLETS, transactions: DEFAULT_TRANSACTIONS }`, context)
  return JSON.parse(JSON.stringify(context.__seed))
}

function eachDay(from, to) {
  const days = []
  for (let day = from; day <= to; day = CC.addDays(day, 1)) days.push(day)
  return days
}

// Runs demo/demo_overrides.js against stubs on a fixed local day and returns
// the seeded state (before the in-page reconcile, which is stubbed out).
function seedDemoOn(day) {
  const FixedDate = fixedDateOn(day)
  const local = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const S = { settings: {} }
  const store = new Map()
  const context = {
    Date: FixedDate,
    window: { MT_DEMO_MODE: true, MT_DEMO_STORAGE_DISABLED: true },
    S,
    App: { showPage() {}, recalculateWalletBalances() {}, migrateLegacyCryptoWallets() {} },
    Storage: { saveAll() { return true }, save() {} },
    KEYS: {},
    localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)) },
    getTODAY: () => local(new FixedDate()),
    document: { querySelectorAll: () => [], getElementById: () => null },
  }
  vm.createContext(context)
  vm.runInContext(read('demo/demo_overrides.js'), context)
  return S
}

test('a reconcile keeps the default sample investment balances (production and demo copies)', () => {
  for (const file of ['sample-data_v2.js', 'demo/sample-data_demo.js']) {
    const wallets = loadDefaultWallets(file)
    const investments = wallets.filter(w => ['gold', 'crypto', 'fcd'].includes(w.type))
    assert.equal(investments.length, 3, file)
    const after = reconcile(wallets, [], '2026-12-05')
    for (const w of investments) {
      assert.ok(w.units > 0 && w.manualPrice > 0, `${file} ${w.id} needs units and a manualPrice`)
      assert.equal(after.find(r => r.id === w.id).balance, w.balance, `${file} ${w.id}`)
    }
  }
})

test('demo seed: a reconcile keeps gold, FCD and Bitcoin, and the KTC card is never overdue', () => {
  const days = ['2026-12-01', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-20', '2026-12-25', '2026-12-28',
    '2026-12-31', '2027-01-31', '2027-02-28', '2027-03-01', '2027-03-08', '2027-03-31', '2027-05-31', '2027-07-15']
  for (const day of days) {
    const S = seedDemoOn(day)
    const before = Object.fromEntries(S.wallets.map(w => [w.id, w.balance]))
    const after = reconcile(S.wallets, S.transactions, day)
    for (const id of ['demo_gold', 'demo_usd', 'demo_btc']) {
      assert.equal(after.find(w => w.id === id).balance, before[id], `${day} ${id}`)
    }
    const ktc = after.find(w => w.id === 'demo_ktc')
    assert.equal(ktc.openingBalance, -9000, 'the demo card states its opening debt')
    const migrated = CC.prepareBillingMigration({ wallets: [ktc], transactions: S.transactions, refDate: day }).wallets[0]
    const state = CC.buildCardBillingState({ card: migrated, transactions: S.transactions, refDate: day })
    assert.deepEqual(state.statements.filter(s => s.status === 'overdue').map(s => s.id), [], day)
    assert.ok(state.reconciliation.ok, day)
    assert.equal(-ktc.balance, state.postedDebt, `${day} card balance matches its statements`)
  }
})

test('demo seed on the 31st keeps last month and later months where they belong', () => {
  const cases = [['2026-12-31', '2026-11-09', '2027-02-17'], ['2027-03-31', '2027-02-09', '2027-05-17'], ['2027-05-31', '2027-04-09', '2027-07-17']]
  for (const [day, lazada, thirdInstallment] of cases) {
    const S = seedDemoOn(day)
    assert.equal(S.transactions.find(tx => tx.merchant === 'Lazada').date, lazada, day)
    assert.equal(S.transactions.find(tx => tx.installmentNo === 3).date, thirdInstallment, day)
  }
})

test('sample KTC card on a fresh install: never overdue, last bill paid, spending in the open cycle (any day)', () => {
  // Every day of 16 months, including 31sts, February and a leap day.
  for (const file of ['sample-data_v2.js', 'demo/sample-data_demo.js']) {
    for (const day of eachDay('2026-12-01', '2028-03-31')) {
      const { wallets, transactions } = loadSampleOn(file, day)
      const card = reconcile(wallets, transactions, day).find(w => w.id === 'w4')
      const at = `${file} ${day}`
      assert.equal(card.openingBalance, 0, at)
      const migrated = CC.prepareBillingMigration({ wallets: [card], transactions, refDate: day }).wallets[0]
      const state = CC.buildCardBillingState({ card: migrated, transactions, refDate: day })
      assert.deepEqual(state.statements.filter(s => s.status === 'overdue').map(s => s.id), [], at)
      assert.ok(state.reconciliation.ok, at)
      assert.equal(-card.balance, state.postedDebt, `${at} card balance matches its statements`)
      const due = CC.getNextPayableDueInfo({ card: migrated, transactions, refDate: day })
      assert.ok(!due || due.daysLeft >= 0, `${at} next bill ${JSON.stringify(due && { date: due.dateStr, daysLeft: due.daysLeft })}`)

      // The Lotus bill closed before today and is paid in full by the payment
      // that names it, which is posted (dated before today).
      const pay = transactions.find(tx => tx.id === 'tx_cc_prev_cycle_pay')
      const lotus = state.statements.find(s => s.purchases.some(tx => tx.id === 'tx_cc_prev_cycle_food'))
      assert.ok(pay.date < day, at)
      assert.equal(lotus.id, pay.statementId, `${at} statementId matches the Lotus statement`)
      assert.ok(lotus.end < day && lotus.end < pay.date && pay.date <= lotus.dueDate, at)
      assert.equal(lotus.status, 'paid', at)
      assert.deepEqual(lotus.payments.map(tx => tx.id), ['tx_cc_prev_cycle_pay'], at)

      assert.ok(state.openStatement.purchases.some(tx => tx.id === 'tx_cc_current_cycle_online'), `${at} Shopee is in the open cycle`)
    }
  }
})

test('opening debt on a card added after its last due date belongs to the open cycle', () => {
  // Added on 10 Dec with 14,270 owed: the 25 Nov statement was due on 5 Dec.
  const added = { ...card, openingBalance: -14270 }
  const migrated = CC.prepareBillingMigration({ wallets: [added], transactions: [], refDate: '2026-12-10' }).wallets[0]
  assert.equal(migrated.ccBilling.opening.statementId, 'ktc:2026-11-26:2026-12-25')
  assert.equal(migrated.ccBilling.opening.provenance, 'inferred')
  assert.deepEqual(CC.getPayableStatements({ card: migrated, transactions: [], refDate: '2026-12-10' }), [])
  const state = CC.buildCardBillingState({ card: migrated, transactions: [], refDate: '2026-12-10' })
  assert.equal(state.openStatement.openingDebt, 14270)
  assert.equal(state.postedDebt, 14270)
})

test('opening debt before the first record (the r235 demo KTC card) is due on 5 Dec, not overdue since 4 Nov', () => {
  // Debt 14,270 before the first record on 9 Nov. The 25 Oct bill was due on
  // 4 Nov, before that record, so the debt is billed with the 25 Nov statement.
  const withDebt = { ...card, openingBalance: -14270 }
  const txs = [{ id: 'lazada', type: 'expense', walletId: 'ktc', amount: 2550, date: '2026-11-09' }]
  const migrated = CC.prepareBillingMigration({ wallets: [withDebt], transactions: txs, refDate: '2026-12-05' }).wallets[0]
  assert.equal(migrated.ccBilling.opening.statementId, 'ktc:2026-10-26:2026-11-25')
  const due = CC.getNextPayableDueInfo({ card: migrated, transactions: txs, refDate: '2026-12-05' })
  assert.equal(due.dateStr, '2026-12-05')
  assert.equal(due.daysLeft, 0)
  assert.equal(due.amount, 16820)
})

test('opening debt stays on the last closed statement while that bill is still due', () => {
  const withDebt = { ...card, openingBalance: -5000 }
  for (const refDate of ['2026-11-27', '2026-12-05']) {
    const migrated = CC.prepareBillingMigration({ wallets: [withDebt], transactions: [], refDate }).wallets[0]
    assert.equal(migrated.ccBilling.opening.statementId, 'ktc:2026-10-26:2026-11-25', refDate)
    const rows = CC.getPayableStatements({ card: migrated, transactions: [], refDate })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].dueDate, '2026-12-05')
    assert.equal(rows[0].status, 'unpaid')
  }
})

test('an opening statement already stored is kept, so existing cards do not move', () => {
  const stored = {
    ...card,
    openingBalance: -14270,
    ccBilling: { version: 2, opening: { statementId: 'ktc:2026-09-26:2026-10-25', start: '2026-09-26', end: '2026-10-25', dueDate: '2026-11-04', provenance: 'inferred' }, periods: [] },
  }
  const txs = [{ id: 'lazada', type: 'expense', walletId: 'ktc', amount: 2550, date: '2026-11-09' }]
  const migrated = CC.prepareBillingMigration({ wallets: [stored], transactions: txs, refDate: '2026-12-05' }).wallets[0]
  assert.deepEqual(migrated.ccBilling.opening, stored.ccBilling.opening)
})

test('demo reset follows the emptied demo store instead of failing as a stale tab', () => {
  const src = read('demo/demo_overrides.js')
  const reset = src.slice(src.indexOf('App.resetDemoData = function'), src.indexOf('seedDemoData()\n'))
  assert.ok(reset.indexOf('Storage.stateRevision = Storage._readStateMeta().revision') > reset.indexOf('removeDemoKeys'))
  assert.ok(reset.indexOf('Storage.isStale = false') < reset.indexOf('seedDemoData(true)'))
})
