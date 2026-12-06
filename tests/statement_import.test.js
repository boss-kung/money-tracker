// Statement import: PDF text -> statement rows -> reviewed transactions.
// Every statement here is made up: invented names, numbers and amounts. Real
// statements are personal data and never belong in this repository.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const C = require('../statement_import_core.js')
const Ledger = require('../ledger.js')

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')

// A deposit statement in the SCB layout: one amount column, the direction
// comes from the running balance.
const BANK = [
  'ธนาคารไทยพาณิชย์ จำกัด (มหาชน)  SIAM COMMERCIAL BANK',
  'นาย สมมติ ทดสอบ',
  'เลขที่บัญชี  123-4-56789-0',
  'รอบระหว่างวันที่  01/11/2026 - 30/11/2026',
  'วันที่  เวลา  รายการ  จำนวนเงิน  ยอดคงเหลือ',
  'ยอดยกมา  5,000.00',
  '02/11/26  09:15  X2  ENET  ชำระค่าสินค้า FAKE MART  250.00  4,750.00',
  '03/11/26  12:00  X1  ENET  รับโอนจาก BBL x1111 นาย สมมติ ทดสอบ  0.01  4,750.01',
  '05/11/26  08:00  X2  ENET  โอนไป ZZZ x2222 นาย สมมติ ทดสอบ  1,000.00  3,750.01',
  '10/11/26  18:30  X2  ENET  ชำระบัตรเครดิต KTC  1,200.00  2,550.01',
  '25/11/26  07:00  X1  ENET  เงินเดือน ACME CO  20,000.00  22,550.01',
]

// A KTC-style card statement: CR marks credits, closing printed in the totals.
const CARD = [
  'KRUNGTHAI CARD PUBLIC COMPANY LIMITED',
  'นาย สมมติ ทดสอบ',
  'STATEMENT DATE  25/11/2026',
  'CARD NO.  4000 12XX XXXX 3456',
  'PREVIOUS BALANCE  1,200.00',
  '11/11/26  12/11/26  PAYMENT - THANK YOU  1,200.00 CR',
  '14/11/26  15/11/26  FAKE COFFEE BANGKOK  95.00',
  '18/11/26  19/11/26  SHOP ONLINE 002/004  500.00',
  '20/11/26  21/11/26  TOKYO NOODLE JPN  JPY 2,000.00  455.50',
  'TOTAL BALANCE  1,050.50',
]

const wallets = () => [
  { id: 'scb', name: 'SCB', type: 'bank', openingBalance: 5000, order: 1 },
  { id: 'ktc', name: 'KTC', type: 'credit', openingBalance: -1200, ccBilling: { balanceAdjustments: [] }, order: 2 },
  { id: 'zzz', name: 'Other bank', type: 'bank', openingBalance: 0, order: 3 },
]

function parsedBoth() {
  return [C.parse(BANK), C.parse(CARD)]
}

test('itemsToLines rebuilds rows from pdf.js text items, columns joined by two spaces', () => {
  const lines = C.itemsToLines([
    { str: '01/11/26', x: 10, y: 700, w: 40, h: 10, page: 1 },
    { str: 'COFFEE', x: 80, y: 700.5, w: 36, h: 10, page: 1 },
    { str: '95.00', x: 300, y: 699.8, w: 30, h: 10, page: 1 },
    { str: 'Next', x: 10, y: 680, w: 20, h: 10, page: 1 },
  ])
  assert.equal(lines.length, 2)
  assert.equal(lines[0], '01/11/26  COFFEE  95.00')
  assert.equal(lines[1], 'Next')
})

test('dates: Buddhist years, short years and yearless rows resolve against the statement', () => {
  assert.equal(C.fullYear('2569'), 2026)
  assert.equal(C.fullYear('69'), 2026)
  assert.equal(C.fullYear('26'), 2026)
  const lead = C.readLeadDate('28/12  SHOP  10.00')
  assert.equal(C.resolveDate(lead, '2027-01-25'), '2026-12-28', 'a December row on a January statement is last year')
  assert.deepEqual(C.fullDatesIn('30 NOV 2026 and 1 ธ.ค. 2569'), ['2026-11-30', '2026-12-01'])
})

test('a deposit statement reads direction from the running balance and proves its total', () => {
  const st = C.parse(BANK)
  assert.equal(st.source, 'scb')
  assert.equal(st.kind, 'deposit')
  assert.deepEqual(st.period, { from: '2026-11-01', to: '2026-11-30' })
  const [acc] = st.accounts
  assert.equal(acc.key, 'scb:7890')
  assert.equal(acc.opening, 5000)
  assert.equal(acc.closing, 22550.01)
  assert.equal(acc.check.ok, true)
  assert.deepEqual(acc.rows.map(r => r.flow), [-250, 0.01, -1000, -1200, 20000])
  assert.doesNotMatch(acc.rows[0].desc, /4,750/, 'balance columns leave the description')
})

test('a card statement finds credits, instalments and foreign amounts, and checks the printed total', () => {
  const st = C.parse(CARD)
  assert.equal(st.source, 'ktc')
  assert.equal(st.statementDate, '2026-11-25')
  const [acc] = st.accounts
  assert.equal(acc.key, 'ktc:3456')
  assert.equal(acc.closing, 1050.5)
  assert.equal(acc.check.ok, true)
  const pay = acc.rows.find(r => /PAYMENT/.test(r.desc))
  assert.equal(pay.flow, 1200)
  assert.equal(pay.date, '2026-11-11', 'purchase date is the earlier of the two')
  assert.deepEqual(acc.rows.find(r => /SHOP ONLINE/.test(r.desc)).installment, { n: 2, of: 4 })
  assert.deepEqual(acc.rows.find(r => /TOKYO/.test(r.desc)).fx, { currency: 'JPY', amount: 2000 })
  assert.equal(acc.rows.find(r => /TOKYO/.test(r.desc)).amount, 455.5)
})

test('a statement whose rows do not add up is not trusted', () => {
  const broken = CARD.map(l => l.replace('TOTAL BALANCE  1,050.50', 'TOTAL BALANCE  9,999.99'))
  assert.equal(C.parse(broken).accounts[0].check.ok, false)
  assert.deepEqual(C.closingTargets([C.parse(broken)], { 'ktc:3456': 'ktc' }), [])
})

test('accounts map to wallets by number, issuer and product; a tie maps to nothing', () => {
  const [bank, card] = parsedBoth()
  assert.equal(C.suggestWallet(bank.accounts[0], wallets()), 'scb')
  assert.equal(C.suggestWallet(card.accounts[0], wallets()), 'ktc')
  const two = [...wallets(), { id: 'ktc2', name: 'KTC', type: 'credit' }]
  assert.equal(C.suggestWallet(card.accounts[0], two), '')
  assert.equal(C.suggestWallet(card.accounts[0], two, { 'ktc:3456': 'ktc2' }), 'ktc2', 'a saved choice wins')
})

function plan(extra = {}) {
  const statements = parsedBoth()
  return C.buildPlan({
    statements,
    mapping: { 'scb:7890': 'scb', 'ktc:3456': 'ktc' },
    wallets: wallets(),
    transactions: [],
    ownerNames: ['สมมติ'],
    ...extra,
  })
}

test('the plan pairs a bank payment with the card credit, and holds back what needs a decision', () => {
  const { items } = plan()
  const pay = items.find(i => i.type === 'cc_payment')
  assert.equal(pay.walletId, 'scb')
  assert.equal(pay.toWalletId, 'ktc')
  assert.equal(pay.amount, 1200)
  assert.equal(pay.selected, true)
  assert.equal(items.filter(i => i.type === 'cc_payment').length, 1, 'both sides become one transaction')
  const own = items.filter(i => i.flags.includes('own_account'))
  assert.equal(own.length, 2, 'a transfer naming the owner and a test deposit')
  assert.ok(own.every(i => !i.selected))
  const salary = items.find(i => /ACME/.test(i.desc))
  assert.equal(salary.type, 'income')
  assert.equal(salary.selected, true)
})

test('a linked account number turns a transfer row into a transfer next time', () => {
  const { items } = plan({ accountHints: { 2222: 'zzz' } })
  const t = items.find(i => /ZZZ x2222/.test(i.desc))
  assert.equal(t.type, 'transfer')
  assert.equal(t.walletId, 'scb')
  assert.equal(t.toWalletId, 'zzz')
  assert.equal(t.selected, true)
  assert.equal(C.accountRef('โอนไป ZZZ x2222'), '2222')
  assert.equal(C.accountRef('Ref X4321'), '', 'a reference that is not a transfer names no account')
})

test('rows already imported, likely duplicates and instalments of a known plan stay unticked', () => {
  const first = plan()
  const coffee = first.items.find(i => /COFFEE/.test(i.desc))
  const saved = C.toTransaction(coffee, { id: 't1', createdAt: 'now', createdSequence: 1, today: '2026-12-05' })
  const typed = { id: 'm1', type: 'income', amount: 20000, walletId: 'scb', date: '2026-11-26' }
  const plannedInst = { id: 'p1', type: 'expense', amount: 2000, walletId: 'ktc', date: '2026-09-01', isInstallment: true }
  const again = plan({ transactions: [saved, typed, plannedInst] })
  const item = key => again.items.find(i => key.test(i.desc))
  assert.ok(item(/COFFEE/).flags.includes('imported'))
  assert.ok(item(/ACME/).flags.includes('duplicate'), 'same amount and wallet within two days')
  assert.ok(item(/SHOP ONLINE/).flags.includes('installment_plan'))
  assert.ok(!item(/COFFEE/).selected && !item(/ACME/).selected && !item(/SHOP ONLINE/).selected)
})

test('toTransaction writes the fields a saved transaction carries, plus its import keys', () => {
  const { items } = plan()
  const fx = items.find(i => /TOKYO/.test(i.desc))
  const tx = C.toTransaction({ ...fx, categoryId: 'food' }, { id: 'x', createdAt: 'c', createdSequence: 9, today: '2026-12-05' })
  assert.equal(tx.type, 'expense')
  assert.equal(tx.walletId, 'ktc')
  assert.equal(tx.amount, 455.5)
  assert.equal(tx.scheduled, false)
  assert.equal(tx.importSource, 'statement')
  assert.ok(tx.importKeys.length >= 1)
  assert.match(tx.note, /JPY 2,000\.00/)
  const pay = items.find(i => i.type === 'cc_payment')
  const ptx = C.toTransaction(pay, { id: 'y', createdAt: 'c', createdSequence: 10, today: '2026-12-05' })
  assert.equal(ptx.importKeys.length, 2, 'both statement rows are remembered')
})

test('keeping a later balance adjustment: imported history does not move today', () => {
  const ws = wallets()
  ws[0].balanceAdjustments = [{ id: 'a1', date: '2026-12-01', amount: 100 }]
  const txs = [
    { type: 'expense', amount: 250, walletId: 'scb', date: '2026-11-02' },
    { type: 'income', amount: 20000, walletId: 'scb', date: '2026-11-25' },
    { type: 'expense', amount: 50, walletId: 'scb', date: '2026-12-03' },
  ]
  const before = Ledger.compute({ transactions: [], wallets: ws, today: '2026-12-02' }).cash.scb
  const changes = C.keepAdjustments({ wallets: ws, deltas: C.walletDeltas(txs) })
  assert.deepEqual(changes.map(c => [c.rowId, c.before, c.after]), [['a1', 100, -19650]])
  C.applyKeep(ws, changes)
  assert.equal(Ledger.compute({ transactions: txs, wallets: ws, today: '2026-12-02' }).cash.scb, before)
  C.revertKeep(ws, changes)
  assert.equal(ws[0].balanceAdjustments[0].amount, 100)
})

test('undo restores a row that was moved twice', () => {
  const ws = wallets()
  ws[0].balanceAdjustments = [{ id: 'a1', date: '2026-12-01', amount: 100 }]
  const one = C.keepAdjustments({ wallets: ws, deltas: [{ walletId: 'scb', date: '2026-11-02', amount: -40 }] })
  C.applyKeep(ws, one)
  const two = C.keepAdjustments({ wallets: ws, deltas: [{ walletId: 'scb', date: '2026-11-30', amount: 15 }] })
  C.applyKeep(ws, two)
  assert.equal(ws[0].balanceAdjustments[0].amount, 125)
  C.revertKeep(ws, one.concat(two))
  assert.equal(ws[0].balanceAdjustments[0].amount, 100)
})

test('closing targets: trusted statements only, card values as the amount owed', () => {
  const targets = C.closingTargets(parsedBoth(), { 'scb:7890': 'scb', 'ktc:3456': 'ktc' })
  assert.deepEqual(targets.map(t => [t.walletId, t.date, t.value]), [['scb', '2026-11-30', 22550.01], ['ktc', '2026-11-25', 1050.5]])
})

test('the screen is lazy, local-only and saves through commitMutation with undo', () => {
  const ui = read('statement_import.js')
  assert.match(ui, /commitMutation\(/)
  assert.match(ui, /App\._withUndo\(/)
  assert.match(ui, /type: 'password'/, 'the PDF password is asked in the app')
  assert.match(ui, /isEvalSupported: false/)
  assert.doesNotMatch(ui, /fetch\(|XMLHttpRequest|sendBeacon/, 'statements never leave the device')
  assert.doesNotMatch(ui, /localStorage|sessionStorage/, 'nothing but the saved transactions and choices is stored')
  assert.doesNotMatch(ui, /\balert\(|\bconfirm\(|\bprompt\(/)
  assert.doesNotMatch(ui, /#[0-9a-fA-F]{3,8}\b/, 'no hardcoded colours')
  const loader = read('feature_loader.js')
  assert.match(loader, /statement: \['statement_import_core\.js', 'statement_import\.js'\]/)
  const manifest = require('../release_manifest.js')
  for (const f of ['./statement_import_core.js', './statement_import.js']) {
    assert.ok(manifest.deferredAssets.includes(f))
    assert.ok(manifest.coreAssets.includes(f))
  }
  assert.ok(!manifest.coreAssets.some(a => /pdfjs/.test(a)), 'pdf.js is cached on first use, not precached')
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'vendor/pdfjs-4.10.38/pdf.min.js')))
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'vendor/pdfjs-4.10.38/LICENSE')))
  const app = read('app_v2.js')
  assert.match(app, /App\.openStatementImport = function\(\) \{\s*return App\.ensureFeatureAndCall\('statement', '_openStatementImport'\)/)
  assert.match(app, /label: 'นำเข้า statement ธนาคารและบัตร'.*onclick: 'App\.openStatementImport\(\)'/)
  assert.doesNotMatch(read('index.html'), /statement_import/, 'not loaded at startup')
})

test('row titles drop bank channel codes, company suffixes and account holder names', () => {
  const t = C.merchantFrom
  assert.equal(t('ENET  รับโอนจาก BBL x1111 MR SOMEONE EXAMPLE'), 'รับโอนจาก BBL x1111')
  assert.equal(t('ENET  จ่ายบิล FAKE CHICKEN CO.,LTD.'), 'FAKE CHICKEN')
  assert.equal(t('ENET  จ่ายบิล บจก.ตัวอย่าง ไอศกรีม'), 'ตัวอย่าง ไอศกรีม')
  assert.equal(t('ECOM  OMISE*Demo Shop'), 'Demo Shop')
  assert.equal(t('LINEPAY *LP_DEMOMART123'), 'DEMOMART123')
  assert.equal(t('GRAB*FOOD BANGKOK'), 'GRAB FOOD', 'a bare service word keeps its brand')
  assert.equal(t('Grab* A-9ZZZZ9ZZZ9ZZZ'), 'Grab', 'a reference code is not a shop name')
  assert.equal(t('WWW.SAMPLE.COM BANGKOK'), 'SAMPLE')
  assert.equal(t('โอนเงิน K PLUS โอนไป พร้อมเพย์ X1234 นาย ตัวอย่าง'), 'โอนไป พร้อมเพย์ X1234')
})

test('the review screen keeps rows lean: no per-row buttons or badges, repeats collapsed', () => {
  const ui = read('statement_import.js')
  assert.doesNotMatch(ui, /cm-badge/, 'reasons are section headers, not badges on rows')
  assert.doesNotMatch(ui, /<select/, 'accounts pick their wallet from an action sheet')
  assert.match(ui, /function groupRepeats/)
  assert.match(ui, /App\.openSubScreen\(html, \{ animate: !same \}\)/, 're-rendering the same step does not slide in again')
  assert.match(ui, /openDynamicSheet\('stmt-confirm-sheet'/, 'balance options live in the confirm sheet')
})
