const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const ROOT = path.join(__dirname, '..')
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('Wave 3: StatementImport preserves walletId on type flip, re-syncs deposit prev balance, and does not misclassify normal PAYMENT card purchases', () => {
  const uiSrc = read('statement_import.js')
  assert.match(uiSrc, /if \(edit\.walletId !== undefined\) it\.walletId = edit\.walletId \|\| ''/)
  assert.match(uiSrc, /Object\.assign\(editOf\(it\), \{ type: nextType, categoryId: nextCat, walletId: it\.rows\?\.\[0\]\?\.walletId \|\| it\.walletId \|\| '', toWalletId: '' \}\)/)

  const core = require('../statement_import_core.js')
  // Card statement with normal purchase containing "PAYMENT" should remain debit (expense), not credit
  const cardParsed = core.parse([
    'Krungthai Card Public Company Limited',
    'KTC VISA PLATINUM 4111-XXXX-XXXX-1234',
    'STATEMENT DATE 25/05/2026',
    'PREVIOUS BALANCE 0.00',
    '10/05/26 10/05/26 2C2P PAYMENT SHOPEE 500.00',
    '12/05/26 12/05/26 PAYMENT RECEIVED - THANK YOU 500.00 CR',
    'SUB TOTAL 0.00',
  ])
  const cardRows = cardParsed.accounts[0]?.rows || []
  const shopee = cardRows.find(r => /SHOPEE/i.test(r.desc))
  assert.ok(shopee, 'expected 2C2P PAYMENT SHOPEE row')
  assert.ok(shopee.flow < 0, `expected negative flow (purchase), got ${shopee.flow}`)

  // Deposit statement with 1 fee row (prev ± amt !== bal) must still parse subsequent rows cleanly
  const depParsed = core.parse([
    'KASIKORNBANK STATEMENT',
    '01/05/26 - 31/05/26',
    'OPENING BALANCE 1,000.00',
    '02/05/26 09:00 TRANSFER WITH FEE 200.00 15.00 785.00',
    '03/05/26 10:00 COFFEE SHOP 85.00 700.00',
  ])
  const depRows = depParsed.accounts[0]?.rows || []
  const coffee = depRows.find(r => /COFFEE/i.test(r.desc))
  assert.ok(coffee, 'expected COFFEE SHOP row')
  assert.equal(coffee.unsure, false)
  assert.equal(coffee.flow, -85)
})

test('Wave 3: BNPL accepts stringified installment numbers in openPayModal and payInstallment', () => {
  const src = read('bnpl.js')
  assert.match(src, /payInstallment\(planId, no[\s\S]{0,220}Number\(s\.no\) === targetNo/)
  assert.match(src, /openPayModal\(planId, no\)[\s\S]{0,220}Number\(s\.no\) === targetNo/)
  assert.match(src, /_togglePayoff\(planId, no\)[\s\S]{0,220}Number\(s\.no\) === targetNo/)
})

test('Wave 3: SplitBill does not mark bills with no payer recorded as settled', () => {
  const src = read('split_bill.js')
  assert.match(src, /ยังไม่ได้ระบุคนจ่าย/)
  assert.match(src, /const hasPaid = result\.finalTotal <= 0\.005/)
  assert.match(src, /const done = hasPaid &&/)
})

test('Wave 3: Shortcut CORS allows PUT, archive re-encrypts rule, profile core handles BE/2-digit dates and per-variant mustNotContain, and capture resets stale tx fields', () => {
  const cors = read('supabase/functions/_shared/cors.ts')
  assert.match(cors, /'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS'/)

  const profilesFn = read('supabase/functions/shortcut-parser-profiles/index.ts')
  assert.match(profilesFn, /const encrypted = await encryptRule\(rule, profileId, userId, format, expected \+ 1, deps\)/)

  const profileCore = require('../shortcut_profile_core.js')
  const rule = {
    format_version: 1,
    variants: [
      {
        id: 'debit',
        direction: 'debit',
        mustContain: ['แจ้งเตือน'],
        mustNotContain: ['คืนเงิน'],
        amount: { before: 'จำนวน ', after: ' บาท', maxLength: 32 },
        date: { before: 'วันที่ ', after: ' จำนวน', maxLength: 32 },
      },
      {
        id: 'credit',
        direction: 'credit',
        mustContain: ['คืนเงิน'],
        mustNotContain: [],
        amount: { before: 'จำนวน ', after: ' บาท', maxLength: 32 },
        date: { before: 'วันที่ ', after: ' จำนวน', maxLength: 32 },
      },
    ],
  }
  const refundMatch = profileCore.matchProfileRule(rule, 'แจ้งเตือน คืนเงิน วันที่ 07/12/2569 จำนวน 250.00 บาท', '2026-12-07T00:00:00Z')
  assert.equal(refundMatch.status, 'complete')
  assert.equal(refundMatch.value.direction, 'credit')
  assert.equal(refundMatch.value.transactionDate, '2026-12-07')

  const shortYearMatch = profileCore.matchProfileRule(rule, 'แจ้งเตือน วันที่ 07/12/69 จำนวน 100.00 บาท', '2026-12-07T00:00:00Z')
  assert.equal(shortYearMatch.status, 'complete')
  assert.equal(shortYearMatch.value.transactionDate, '2026-12-07')

  const captureSrc = read('shortcut_capture.js')
  assert.match(captureSrc, /isRecurring: false, isInstallment: false, sharedExpense: \{ enabled: false \}/)
})

test('Wave 3: FinanceIntelligence sharedFinance, feedback rating, healthScore, behaviorProfile, and Ask My Money', () => {
  const Calc = require('../calculations.js')
  const SplitBill = {
    calcResult(bill) {
      if (bill.id === 'b-owe') {
        return {
          finalTotal: 1000,
          personResults: [{ id: 'me', net: -500 }, { id: 'alice', net: 500 }],
          transfers: [{ from: 'me', to: 'alice', amount: 500 }],
        }
      }
      return {
        finalTotal: 1000,
        personResults: [{ id: 'me', net: 500 }, { id: 'bob', net: -500 }],
        transfers: [{ from: 'bob', to: 'me', amount: 500 }],
      }
    },
  }
  const lsData = new Map()
  const ctx = {
    Calc,
    SplitBillCalc: SplitBill,
    localStorage: {
      getItem: k => lsData.get(k) ?? null,
      setItem: (k, v) => lsData.set(k, String(v)),
    },
    module: { exports: {} },
    console,
  }
  vm.runInNewContext(read('finance_intelligence.js'), ctx)
  const FI = ctx.module.exports

  // When Alice paid for me, receivable must be 0 and payable must be 500 (not 500/500!)
  const sf = FI.sharedFinance({
    splitPeople: [{ id: 'me', name: 'Me', isSelf: true }, { id: 'alice', name: 'Alice' }],
    splitBills: [{ id: 'b-owe', ownerPersonId: 'me' }],
  })
  assert.equal(sf.receivable, 0)
  assert.equal(sf.payable, 500)
  assert.equal(sf.netSettlement, -500)

  // Rating 'not_helpful' must map to 'not_relevant', never 'helpful', and hide_type must be counted
  FI.recommendationFeedback('ins-1', 'not_helpful')
  FI.recommendationFeedback('ins-1', 'hide_type')
  const fbMap = FI.recommendationFeedbackMap()
  assert.equal(fbMap.get('ins-1').helpful, 0)
  assert.equal(fbMap.get('ins-1').not_relevant, 1)
  assert.equal(fbMap.get('ins-1').hide_type, 1)

  // healthScore awards +40 resilience when upcomingCommitted === 0 and liquid > 0
  const hs = FI.healthScore({
    avgExpense: 10000,
    avgIncome: 50000,
    monthly: { income: 0, expense: 2000, savingsRate: 0 },
    usable: { liquid: 30000 },
    upcomingCommitted: 0,
    credit: { totals: { totalLiability: 0 } },
    wallets: [],
    budgets: [],
    goals: [],
  })
  assert.equal(hs.components.resilience, 100)

  // AskMyMoneyCore does not hijack 'รายจ่าย 3 เดือนล่าสุด' into 'recent'
  const Ask = require('../ask_my_money_core.js')
  assert.equal(Ask.parseIntent('รายจ่าย 3 เดือนล่าสุด'), 'expense')
  assert.equal(Ask.parseIntent('รายการล่าสุด'), 'recent')
})

test('Wave 3: Gold proxy validates JSONP callback and gold_market fixes Jina URL', () => {
  const proxy = read('gold-proxy-appscript.js')
  assert.ok(proxy.includes('/^[A-Za-z_$][A-Za-z0-9_$.]{0,63}$/'))
  assert.ok(proxy.includes("'/**/' + safeCallback"))

  const gold = read('gold_market.js')
  assert.doesNotMatch(gold, /r\.jina\.ai\/http:\/\/r\.jina\.ai/)
  assert.match(gold, /https:\/\/r\.jina\.ai\/https:\/\/www\.goldtraders\.or\.th\//)
})

test('Wave 3: app_v2.js UI fixes (openTxDetail header reset, _reconSave undo persist, _beforePersistV50, zero ledgerAmount)', () => {
  const app = read('app_v2.js')
  assert.match(app, /openTxDetail\(id\)[\s\S]{0,160}h2\.textContent = 'รายละเอียด'/)
  assert.match(app, /persist\('balance-reconcile-undo'/)
  assert.match(app, /App\._beforePersistV50 = function\(\) \{\s*migrateToV5\(\)\s*if \(typeof App\.ensureUpcomingBillsState === 'function'\) App\.ensureUpcomingBillsState\(\)/)
  assert.doesNotMatch(app, /Calc\.getExpenseLedgerAmount\?\.\(t\) \|\| t\.amount \|\| 0/)
})
