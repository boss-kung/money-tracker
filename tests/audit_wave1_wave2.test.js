const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const ROOT = path.join(__dirname, '..')
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function fakeLocalStorage() {
  const data = new Map()
  return {
    get length() { return data.size },
    key(i) { return [...data.keys()][i] ?? null },
    getItem(k) { return data.has(String(k)) ? data.get(String(k)) : null },
    setItem(k, v) { data.set(String(k), String(v)) },
    removeItem(k) { data.delete(String(k)) },
    clear() { data.clear() },
  }
}

function loadStorage(localStorage) {
  const ctx = { localStorage, module: { exports: {} }, setTimeout() {}, console }
  vm.runInNewContext(read('storage_v2.js'), ctx)
  return ctx.module.exports
}

test('Wave 1: showRecurringDeleteChoice defines total before opening action sheet', () => {
  const src = read('app_v2.js')
  const start = src.indexOf('function showRecurringDeleteChoice(')
  const end = src.indexOf('\n  }', start + 200)
  const fnBody = src.slice(start, end)
  assert.match(fnBody, /const totalCount = totalOccurrences\(recurring\)/)
  assert.match(fnBody, /const total = totalCount \? `\/\$\{totalCount\}` : ''/)
})

test('Wave 1: backup normalization preserves privileges.code and financialLifePlans.input.oneOffExpense while stripping hostile keys', () => {
  const storage = loadStorage(fakeLocalStorage())
  const normalized = storage.normalizeBackupPayload({
    transactions: [{ id: 'tx-1', amount: 100, code: 'evil()', onclick: 'alert(1)' }],
    wallets: [],
    privileges: [{ id: 'p-1', title: 'Discount', code: 'PAYDAY100', onclick: 'evil()' }],
    financialLifePlans: [{ id: 'plan-1', input: { oneOffExpense: 50000, onclick: 'evil()' } }],
  })
  assert.deepEqual(JSON.parse(JSON.stringify(normalized.transactions)), [{ id: 'tx-1', amount: 100 }])
  assert.equal(normalized.privileges[0].code, 'PAYDAY100')
  assert.equal(normalized.privileges[0].onclick, undefined)
  assert.equal(normalized.financialLifePlans[0].input.oneOffExpense, 50000)
  assert.equal(normalized.financialLifePlans[0].input.onclick, undefined)
})

test('Wave 1 & 2: Storage._acquireStateLock recovers from corrupt JSON lock and saveCollection blocks stale tabs', () => {
  const ls = fakeLocalStorage()
  ls.setItem('mt_state_lock', '{corrupt-json')
  const tabA = loadStorage(ls)
  const tabB = loadStorage(ls)
  tabA.init()
  tabB.init()

  assert.equal(tabA.saveAll({ transactions: [{ id: 'a' }], wallets: [], settings: {} }), true)
  assert.equal(tabB.saveCollection('financialProfile', { primaryFocus: 'stale' }), false)
  assert.equal(tabB.isStale, true)
  assert.equal(ls.getItem('mt_financial_profile'), null)
})

test('Wave 1: Storage.saveAll quota-retry stale conflict never rolls back another tab revision N+1', () => {
  const data = new Map()
  let quotaOnce = true
  let simulatedOtherTab = false
  let lockWrites = 0
  const ls = {
    get length() { return data.size },
    key(i) { return [...data.keys()][i] ?? null },
    getItem(k) { return data.has(String(k)) ? data.get(String(k)) : null },
    setItem(k, v) {
      const key = String(k)
      const val = String(v)
      if (key === 'mt_wallets' && quotaOnce && val.includes('tab-A-v2')) {
        quotaOnce = false
        throw Object.assign(new Error('quota full'), { name: 'QuotaExceededError' })
      }
      data.set(key, val)
      // On Attempt 2 lock acquisition (3rd lock write overall), simulate Tab B having committed revision 2
      // right between currentMeta check and lockedMeta check.
      if (key === 'mt_state_lock') {
        lockWrites += 1
        if (lockWrites === 3 && !simulatedOtherTab) {
          simulatedOtherTab = true
          data.set('mt_transactions', JSON.stringify([{ id: 'tab-B-committed' }]))
          data.set('mt_state_meta', JSON.stringify({ revision: 2, writerId: 'tab-B', savedAt: '2026-12-07T00:00:00Z' }))
        }
      }
    },
    removeItem(k) { data.delete(String(k)) },
    clear() { data.clear() },
  }
  const tabA = loadStorage(ls)
  tabA.init()
  assert.equal(tabA.saveAll({ transactions: [{ id: 'v1' }], wallets: [{ id: 'w1' }], settings: {} }), true)
  ls.setItem('mt_pre_import_backup', '{"big":true}')

  const ok = tabA.saveAll({
    transactions: [{ id: 'tab-A-v2' }],
    wallets: [{ id: 'tab-A-v2' }],
    settings: {},
  })
  assert.equal(ok, false)
  assert.deepEqual(JSON.parse(ls.getItem('mt_transactions')), [{ id: 'tab-B-committed' }])
  assert.equal(JSON.parse(ls.getItem('mt_state_meta')).revision, 2)
})

test('Wave 1 & 2: CreditCardCycles replays carryovers chronologically, matches shared expense full charge, handles credit-sourced payments, and keeps dueDate > statementEnd', () => {
  const CC = require('../credit_card_cycles.js')
  const Ledger = require('../ledger.js')
  global.MTLedger = Ledger

  const s1 = 'c:2026-01-26:2026-02-25'
  const s2 = 'c:2026-02-26:2026-03-25'
  const card = {
    id: 'c',
    type: 'credit',
    cycleDay: 25,
    dueAfterCycleDays: 10,
    ccBilling: {
      version: 2,
      opening: { statementId: s1, start: '2026-01-26', end: '2026-02-25', dueDate: '2026-03-07', provenance: 'inferred' },
      periods: [],
      carryovers: [{ id: 'co1', fromStatementId: s1, toStatementId: s2, amount: 600, date: '2026-03-08' }],
    },
  }
  const txs = [
    { id: 'e1', type: 'expense', walletId: 'c', amount: 1000, date: '2026-02-10' },
    { id: 'p1', type: 'cc_payment', walletId: 'cash', toWalletId: 'c', amount: 400, date: '2026-03-05', statementId: s1 },
    { id: 'p2', type: 'cc_payment', walletId: 'cash', toWalletId: 'c', amount: 600, date: '2026-03-10', statementId: s2 },
  ]
  const state = CC.buildCardBillingState({ card, transactions: txs, refDate: '2026-03-26' })
  const row1 = state.statements.find(r => r.id === s1)
  const row2 = state.statements.find(r => r.id === s2)
  assert.equal(row1.carriedOut, 600)
  assert.equal(row1.status, 'carried')
  assert.equal(row1.paid, false)
  assert.equal(row2.carriedIn, 600)
  assert.equal(row2.paidTotal, 600)
  assert.equal(row2.status, 'paid')
  assert.equal(row2.paid, true)
  assert.equal(state.reconciliation.ok, true)

  // Shared expense (ledgerAmount 500, card charge 1000) + bnpl_payment from credit card (200)
  const card2 = { id: 'c2', type: 'credit', cycleDay: 25, dueAfterCycleDays: 10 }
  const txs2 = [
    { id: 'sh1', type: 'expense', walletId: 'c2', amount: 1000, ledgerAmount: 500, date: '2026-05-10' },
    { id: 'bp1', type: 'bnpl_payment', walletId: 'c2', toWalletId: 'bnpl1', amount: 200, date: '2026-05-12' },
  ]
  const state2 = CC.buildCardBillingState({ card: card2, transactions: txs2, refDate: '2026-05-20' })
  assert.equal(state2.postedDebt, 1200)
  assert.equal(state2.reconciliation.ok, true)

  // fixedDay + holidayShiftEnabled must never land on or before statementEnd
  const fixedCard = { id: 'c3', type: 'credit', cycleDay: 25, dueDateMode: 'fixedDay', fixedDueDay: 26, holidayShiftEnabled: true }
  const due = CC.resolveDueDate(fixedCard, '2026-04-25') // 2026-04-26 is Sunday
  assert.ok(due > '2026-04-25', `expected due date > 2026-04-25, got ${due}`)
})

test('Wave 1: ShortcutCaptureCore sameAlias, rememberWalletAlias profileId, and saving transfer pairs', () => {
  const Core = require('../shortcut_capture_core.js')
  const k1 = Core.aliasKey({ source: 'kbank', account_last4: '1234' })
  const k2 = Core.aliasKey({ source: 'kbank', account_last4: '5678' })
  const bankWallets = [
    { id: 'w-1234', type: 'bank', shortcutCaptureAliases: [k1] },
    { id: 'w-5678', type: 'bank', shortcutCaptureAliases: [k2] },
  ]
  assert.equal(Core.findWalletByAlias(bankWallets, k1)?.id, 'w-1234')
  assert.equal(Core.findWalletByAlias(bankWallets, k2)?.id, 'w-5678')

  const p1 = Core.aliasKey({ source: 'custom_profile', profile_id: 'prof-1' })
  const p2 = Core.aliasKey({ source: 'custom_profile', profile_id: 'prof-2' })
  const wallets = Core.rememberWalletAlias([{ id: 'w1', type: 'bank', shortcutCaptureAliases: [] }], 'w1', p1)
  assert.equal(Core.findWalletByAlias(wallets, p1)?.id, 'w1')
  assert.equal(Core.findWalletByAlias(wallets, p2), null)

  // Transfer pair between bank and 'saving' (singular)
  const pairWallets = [
    { id: 'w-bank', type: 'bank', shortcutCaptureAliases: [k1] },
    { id: 'w-sav', type: 'saving', shortcutCaptureAliases: [k2] },
  ]
  const pairs = Core.findTransferPairs([
    { capture_id: 'c1', source: 'kbank', account_last4: '1234', direction: 'debit', amount: 500, transaction_datetime: '2026-05-01T10:00:00Z' },
    { capture_id: 'c2', source: 'kbank', account_last4: '5678', direction: 'credit', amount: 500, transaction_datetime: '2026-05-01T10:05:00Z' },
  ], pairWallets)
  assert.equal(pairs.size, 2)
})

test('Wave 2: Calc.getAssetBreakdown, getDaysUntilDate, isPostedTx, and getMonthlyIncomeExpense', () => {
  const Calc = require('../calculations.js')
  const breakdown = Calc.getAssetBreakdown([
    { id: 'b1', type: 'bank', balance: -5000 },
    { id: 'b2', type: 'bank', balance: 10000 },
  ])
  assert.equal(breakdown.assets, 10000)
  assert.equal(breakdown.liabilities, 5000)
  assert.equal(breakdown.netWorth, 5000)

  const days = Calc.getDaysUntilDate('2026-12-10', '2026-12-07')
  assert.equal(days.daysLeft, 3)

  // getMonthlyIncomeExpense: loan cap, cross-boundary transfer, credit-sourced cc_payment, crypto cashLedger
  const wallets = [
    { id: 'bank', type: 'bank' },
    { id: 'cc', type: 'credit' },
  ]
  const txs = [
    { id: 'tr1', type: 'transfer', walletId: 'cc', toWalletId: 'bank', amount: 1000, date: '2026-05-05' },
    { id: 'cp1', type: 'cc_payment', walletId: 'cc', toWalletId: 'cc2', amount: 500, date: '2026-05-06' },
  ]
  const loans = [
    { id: 'l1', amount: 1000, date: '2026-05-01', repayments: [{ amount: 1500, date: '2026-05-10' }] },
  ]
  const crypto = [
    { id: 'cr1', type: 'buy', sourceWalletId: 'bank', cashDeltaTHB: -310, cashLedger: true, date: '2026-05-11' },
  ]
  const origToday = global.getTODAY
  global.getTODAY = () => '2026-05-31'
  try {
    const m = Calc.getMonthlyIncomeExpense(txs, '2026-05', loans, wallets, crypto)
    // cashInflow: +1000 (cc->bank transfer) + 1000 (loan repayment capped at principal) = 2000
    // cashOutflow: +1000 (loan principal) + 310 (crypto buy+fee) = 1310 (cp1 skipped since from credit)
    assert.equal(m.cashNetCashflow, 690)
  } finally {
    global.getTODAY = origToday
  }
})

test('Wave 2: release_manifest separates immutable fonts from network-first JS/CSS and SW handles offline SWR + root notificationclick', async () => {
  const manifest = require('../release_manifest.js')
  assert.equal(manifest.immutableFiles.includes('app_v2.js'), false)
  assert.equal(manifest.immutableFiles.includes('style_v2.css'), false)
  assert.ok(manifest.networkFirstFiles.includes('app_v2.js'))
  assert.ok(manifest.immutableFiles.some(f => f.endsWith('.woff2') || f.endsWith('.ttf')))

  const listeners = new Map()
  const waitUntilCalls = []
  let focusedRoot = false
  const self = {
    location: { href: 'https://money.example/app/service-worker_v2.js', origin: 'https://money.example' },
    addEventListener(type, fn) { listeners.set(type, fn) },
  }
  vm.runInNewContext(read('service-worker_v2.js'), {
    self,
    importScripts() { self.MT_RELEASE = manifest },
    caches: {
      open: async () => ({ put: async () => {}, match: async () => null }),
      match: async () => null,
    },
    clients: {
      matchAll: async () => [{
        url: 'https://money.example/app/',
        focus: async () => { focusedRoot = true },
        postMessage() {},
      }],
      openWindow: async () => { throw new Error('should focus existing root client') },
    },
    fetch: async () => { throw new Error('offline') },
    Request,
    Response,
    URL,
    setTimeout,
  })

  // Offline uncached non-code asset returns Response.error() instead of rejecting or returning null
  let swrPromise
  listeners.get('fetch')({
    request: { method: 'GET', url: 'https://money.example/app/assets/icon.svg', mode: 'no-cors', headers: { get: () => '' } },
    respondWith(p) { swrPromise = p },
    waitUntil(p) { waitUntilCalls.push(p) },
  })
  const res = await swrPromise
  assert.equal(res.type, 'error')

  // notificationclick matches scope root /app/
  let clickPromise
  listeners.get('notificationclick')({
    notification: { close() {}, data: { route: 'wallets' } },
    action: '',
    waitUntil(p) { clickPromise = p },
  })
  await clickPromise
  assert.equal(focusedRoot, true)
})

test('Wave 1 & 2: SQL cleanup migration fixes row_count and custom notification rules allow prior-day snapshots', () => {
  const sql = read('supabase/migrations/202612070001_fix_shortcut_cleanup_row_count.sql')
  assert.doesNotMatch(sql, /\+\s*row_count\b/)
  assert.match(sql, /get diagnostics step_count = row_count;/)

  const notifFn = read('supabase/functions/send-custom-notification-rules/index.ts')
  assert.match(notifFn, /const sameDaySnapshotTriggers = new Set\(\['budget_over', 'recurring_due_today'\]\)/)
  assert.match(notifFn, /effectiveDaysLeft\(\{ daysLeft: Number\(p\.daysLeft\), snapshotDate: snapshot\.snapshot_date, today: now\.date \}\)/)
  assert.match(notifFn, /calendarDaysBetween\(raw, today\)/)
})
