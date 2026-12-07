const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const ROOT = path.join(__dirname, '..')
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('Wave 4: Ledger.getFinancialPosition respects excludeWalletTypes for credit committedLiabilities', () => {
  const Ledger = require('../ledger.js')
  const pos = Ledger.getFinancialPosition({
    wallets: [{ id: 'c1', type: 'credit', balance: 0 }],
    transactions: [{ id: 'i1', type: 'expense', walletId: 'c1', amount: 3000, date: '2026-12-20', isInstallment: true, scheduled: true }],
    today: '2026-12-07',
    excludeWalletTypes: ['credit'],
  })
  assert.equal(pos.committedLiabilities, 0)
  assert.equal(pos.liabilities, 0)
})

test('Wave 4: Calc.getTotalAvailableCash ignores non-spendable bills and Calc.labelDate derives yesterday from getTODAY()', () => {
  const Calc = require('../calculations.js')
  const avail = Calc.getTotalAvailableCash({
    wallets: [
      { id: 'bank', type: 'bank', balance: 10000 },
      { id: 'cc', type: 'credit', balance: -2000 },
    ],
    upcomingBills: [
      { id: 'b1', status: 'pending', amount: 1500, walletId: 'bank' },
      { id: 'b2', status: 'pending', amount: 2000, walletId: 'cc' },
    ],
  })
  assert.equal(avail, 8500)

  const origToday = global.getTODAY
  global.getTODAY = () => '2026-05-10'
  try {
    assert.equal(Calc.labelDate('2026-05-10'), 'วันนี้')
    assert.equal(Calc.labelDate('2026-05-09'), 'เมื่อวาน')
  } finally {
    global.getTODAY = origToday
  }
})

test('Wave 4: BalanceReconcile.plan skips excluded wallets and credit overpayments in net delta', () => {
  const Reconcile = require('../balance_reconcile_core.js')
  const wallets = [
    { id: 'w-excl', type: 'bank', balance: 1000, excludeFromNetWorth: true },
    { id: 'cc', type: 'credit', balance: -1000 },
  ]
  const planned = Reconcile.plan({
    wallets,
    inputs: { 'w-excl': '2000', cc: '-500' },
    date: '2026-12-07',
    ledger: w => ({ balance: w.balance, opening: w.balance }),
  })
  assert.equal(planned.net, 1000)
})

test('Wave 4: UpcomingObligations falls back to tx.amount on empty/zero cashAmount, ThaiBankHolidays includes 2029-06-04, DerivedRuntime resets scheduled on throw', () => {
  require('../thai_bank_holidays.js')
  assert.equal(globalThis.ThaiBankHolidays.has('2029-06-04'), true)

  const Derived = require('../derived_runtime.js')
  let failOnce = true
  const coord = Derived.createRenderCoordinator({
    render: () => {},
    schedule: fn => {
      if (failOnce) { failOnce = false; throw new Error('boom') }
      fn()
    },
  })
  assert.throws(() => coord.request('first'), /boom/)
  assert.equal(coord.isScheduled(), false)

  const upcomingSrc = read('upcoming_obligations.js')
  assert.match(upcomingSrc, /Number\.isFinite\(cashAmt\) && cashAmt>0 \? cashAmt : tx\.amount/)
})

test('Wave 4: StatementImportCore revertKeep uses deltas for out-of-order undo and resolveDate handles Dec->Jan', () => {
  const core = require('../statement_import_core.js')
  assert.equal(core.resolveDate({ day: 1, month: 1, year: null }, '2025-12-31'), '2026-01-01')

  const wallets = [{ id: 'w1', type: 'bank', balanceAdjustments: [{ id: 'adj1', date: '2026-05-31', amount: 1300 }] }]
  // Duplicate #0 moved 1000 -> 1100 (+100); Duplicate #1 moved 1100 -> 1300 (+200).
  // Undoing Duplicate #0 out-of-order must leave 1200 (1300 - 100), not clobber back to 1000!
  core.revertKeep(wallets, [{ walletId: 'w1', rowId: 'adj1', before: 1000, after: 1100 }])
  assert.equal(wallets[0].balanceAdjustments[0].amount, 1200)
})

test('Wave 4: QuickCapture word boundaries prevent Central/สยาม miscategorization', () => {
  const ctx = {
    S: {
      categories: {
        expense: [
          { id: 'utilities', label: 'สาธารณูปโภค' },
          { id: 'health', label: 'สุขภาพ' },
          { id: 'shopping', label: 'ช้อปปิ้ง' },
        ],
        income: [],
      },
    },
    globalThis: {},
    console,
  }
  ctx.globalThis = ctx
  vm.runInNewContext(read('quick_capture.js'), ctx)
  const QC = ctx.MTQuickCapture
  assert.equal(QC.inferCategoryId('Central World', 'expense'), 'shopping')
  assert.equal(QC.inferCategoryId('สยามพารากอน', 'expense'), 'shopping')
  assert.equal(QC.inferCategoryId('ร้านยา Boots', 'expense'), 'health')
  assert.equal(QC.inferCategoryId('NT Broadband', 'expense'), 'utilities')
})

test('Wave 4: Security, AppLock, Backend, and UI hardening checks', () => {
  const lockSrc = read('app_lock.js')
  assert.match(lockSrc, /async function verifyCurrentPin\(\)[\s\S]{0,220}Date\.now\(\) < Number\(config\.lockedUntil/)

  const supaSrc = read('supabase/functions/_shared/supabase.ts')
  assert.match(supaSrc, /function constantTimeEqual/)
  assert.match(supaSrc, /!constantTimeEqual\(supplied, expected\)/)

  const inboxSrc = read('supabase/functions/shortcut-inbox/index.ts')
  assert.match(inboxSrc, /new Date\(parsedMs\)\.toISOString\(\)/)

  const captureCore = require('../shortcut_capture_core.js')
  const dups = captureCore.findPossibleDuplicates(
    [{ capture_id: 'c1', amount: 120, direction: 'debit', transaction_datetime: '2026-05-01T18:30:00Z' }],
    [{ id: 't1', type: 'expense', amount: 120, date: '2026-05-02', externalCapture: { provider: 'ios_shortcut', captureId: 'c0' } }],
  )
  assert.equal(dups.has('c1'), true)

  const appSrc = read('app_v2.js')
  assert.ok(appSrc.includes("const safe = /^[=+\\-@\\t\\r]/.test(text) ? `'${text}` : text"))
  assert.match(appSrc, /if \(tx\.type === 'cc_payment'\) \{\s*App\.openCCPay\(tx\.toWalletId, tx\.id\)\s*App\.closeOverlay\('overlay-tx-detail'\)/)
  assert.match(appSrc, /const replacing = !!document\.getElementById\('v23-confirm-overlay'\)/)
})
