const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// UX polish audit 2026-12-07 (docs/UX_POLISH_AUDIT_2026-12-07.md), P1 items
// 10–24. Items 6–9 (first run) were left out on purpose.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')
const css = read('ui_v2.css')
const loans = read('loans_v2.js')
const shortcut = read('shortcut_capture.js')
const insights = read('ai_insights.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

test('P1-10 a missing category is marked on the category row, which fades at its edge', () => {
  const save = slice(app, '  App.saveTx = function(forceSkipDuplicateCheck) {', '  function isValidImportDate(value) {')
  assert.match(save, /if \(!draft\.categoryId && \/หมวดหมู่\/\.test\(err\) && document\.getElementById\('cat-grid'\)\) \{\n\s+App\._showFieldError\('cat-grid', 'เลือกหมวดหมู่ก่อนบันทึก'\)/)
  assert.match(app, /<div id="cat-grid" class="cat-strip-calm" role="group" aria-label="หมวดหมู่" onscroll="this\.classList\.toggle\('at-end'/)
  assert.match(css, /\.cat-strip-calm \{ -webkit-mask-image: linear-gradient\(to right, var\(--text\) calc\(100% - 36px\), transparent\)/)
  assert.match(css, /\.cat-strip-calm\.at-end \{ -webkit-mask-image: none; mask-image: none; \}/, 'no fade once scrolled to the end')
  assert.match(css, /\.cat-strip-calm\.input-error \.cm-tile \{ box-shadow: 0 0 0 2px var\(--surface\), 0 0 0 3px var\(--expense\); \}/)
})

test('P1-11 the save toast offers แก้ไข and the new row flashes; toasts clear the + button', () => {
  const save = slice(app, '  App.saveTx = function(forceSkipDuplicateCheck) {', '  function isValidImportDate(value) {')
  assert.match(save, /action: \{ label: 'แก้ไข', run: \(\) => App\.openEditTx\?\.\(savedId\) \}/)
  assert.match(save, /App\._flashTxRow\?\.\(savedId\)/)
  assert.match(save, /App\._flashTxRow\?\.\(txs\[0\]\?\.id\)/, 'installments flash their first row')
  const flash = slice(app, '  App._flashTxRow = function(txId) {', '  App.flashButtonDone = function(')
  assert.match(flash, /#sub-screen\.open \$\{sel\}/, 'a wallet screen counts as the visible list')
  assert.match(css, /\.ui-v2 \.cm-row-flash \{ animation: cm-row-flash/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.ui-v2 \.cm-row-flash \{ animation: none;/)
  assert.match(css, /bottom: calc\(var\(--cm-nav-b, 12px\) \+ var\(--app-bottom-gap\) \+ max\(var\(--cm-fab, 64px\), var\(--nav-h\)\) \+ 12px\)/)
  // The motion block re-wraps window.toast: the action must pass through it.
  assert.match(app, /window\.toast = function \(msg, type = 'info', opts\) \{\n\s+const result = _origT\(msg, type, opts\)/)
})

test('P1-11 toast() renders one action button that runs once and closes the toast', () => {
  const fn = slice(app, 'let lastToastMeta = ', '\n// ── Overlay helpers')
  const made = []
  const container = { parentElement: null, classList: { toggle () {} }, querySelectorAll: () => [], appendChild (n) { this.child = n } }
  const mk = tag => {
    const n = { tag, dataset: {}, children: [], removed: false, setAttribute () {}, querySelector: () => ({}), appendChild (c) { this.children.push(c) }, remove () { this.removed = true } }
    Object.defineProperty(n, 'innerHTML', { set () {}, get () { return '' } })
    made.push(n)
    return n
  }
  let ran = 0
  const ctx = {
    Date, console, setTimeout () {},
    MTIcons: { glyph: () => '' },
    document: { body: null, getElementById: () => container, querySelector: () => null, createElement: mk },
  }
  vm.runInNewContext(`${fn}\ntoast('บันทึกรายการแล้ว', 'success', { action: { label: 'แก้ไข', run: () => globalThis.__ran() } })`, Object.assign(ctx, { __ran: () => { ran++ } }))
  const el = container.child
  const btn = el.children.find(c => c.className === 'cm-toast-action')
  assert.ok(btn, 'action button added')
  assert.equal(btn.textContent, 'แก้ไข')
  btn.onclick({ stopPropagation () {} })
  assert.equal(ran, 1)
  assert.equal(el.removed, true, 'using the action closes the toast')
})

test('P1-12 home "จ่าย" pays a complete bill in one tap with undo; otherwise a short sheet', () => {
  assert.match(app, /App\.payUpcomingBillFromHome\(\$\{MTSafeRender\.jsArg\(bill\.id\)\}, this\)">จ่าย<\/button>/)
  const can = slice(app, '  App._canQuickPayBill = function(bill) {', '  App.payUpcomingBillFromHome = function(')
  assert.match(can, /bill\.amountType === 'estimated' \|\| !\(Number\(bill\.amount\) > 0\) \|\| !bill\.categoryId/)
  assert.match(can, /return !!wallet && !wallet\.archived/)
  const quick = slice(app, '  App.payUpcomingBillFromHome = function(billId, btn = null) {', '  App._rollbackUpcomingBillPayment = function(tx) {')
  assert.match(quick, /if \(!App\._canQuickPayBill\(bill\)\) return App\.openUpcomingBillPayment\(billId\)/)
  assert.match(quick, /App\._withUndo\(`จ่าย\$\{bill\.title \|\| 'บิล'\} \$\{money\(tx\.amount\)\} แล้ว`/)
  assert.match(quick, /S\.transactions = \(S\.transactions \|\| \[\]\)\.filter\(row => row\.id !== tx\.id\)/, 'undo removes the expense')
  assert.match(quick, /const live = \(S\.upcomingBills \|\| \[\]\)\.find\(row => row\.id === billId\)\n\s+if \(live\) Object\.assign\(live, previousBill\)/, 'and reopens the live bill (render re-creates bill objects)')
  assert.match(quick, /if \(result\.error\) \{\n\s+App\.openUpcomingBillPayment\(billId\)/, 'a refused quick pay shows the sheet with the reason')
  const sheet = slice(app, '  function openBillPaymentCalm(bill) {', '  function shiftDate(dateStr, days) {')
  assert.match(sheet, /App\.openDynamicSheet\('upcoming-pay-sheet', 'บันทึกการจ่าย'/)
  assert.match(sheet, /<details class="bill-pay-more">/)
  const fold = slice(sheet, '<details class="bill-pay-more">', '</details>')
  for (const id of ['upcoming-pay-date', 'upcoming-pay-merchant', 'upcoming-pay-note']) assert.ok(fold.includes(`id="${id}"`), `${id} folds away`)
  assert.ok(!fold.includes('id="upcoming-pay-amount"') && !fold.includes('id="upcoming-pay-wallet"'), 'amount and wallet stay up front')
  assert.match(sheet, /\$\{needsCategory \? categoryField : ''\}/, 'a bill without a category asks for it up front')
  const confirm = slice(app, '  App.confirmUpcomingBillPayment = function(billId) {', '  // A bill that already knows')
  assert.match(confirm, /const fold = field\?\.closest\?\.\('details'\)\n\s+if \(fold\) fold\.open = true/, 'an error inside the fold opens it')
})

test('P1-13 card payment starts on the wallet that last paid this card, else the first money wallet', () => {
  const pay = slice(app, '  openCCPay(cardId, editingTxId = \'\', statementId = \'\') {', '  },\n')
  assert.match(pay, /t\.type === 'cc_payment' && t\.toWalletId === cardId && sourceIds\.has\(t\.walletId\)/)
  assert.match(pay, /const preselectId = editingTx\?\.walletId \|\| lastPay\?\.walletId \|\| sources\.find\(w => sourceIds\.has\(w\.id\)\)\?\.id \|\| ''/)
  assert.match(pay, /\$\{preselectId === w\.id \? ' selected' : ''\}/)
})

test('P1-14 a pending undo settles when a sheet opens or the page changes', () => {
  const open = slice(app, '  openOverlay(id) {', '\n  },')
  assert.match(open, /App\._commitPendingUndo\?\.\(\)/)
  const show = slice(app, '  showPage(page) {', 'S.page = page')
  assert.match(show, /if \(page !== S\.page\) App\._commitPendingUndo\?\.\(\)/)
  const dyn = slice(app, '  App.openDynamicSheet = function(id, title, bodyHtml, actionsHtml = \'\') {', 'let overlay')
  assert.match(dyn, /App\._commitPendingUndo\?\.\(\)/)
  const undo = slice(app, '  App._withUndo = function(label, undoFn, commitFn) {', '  App._commitPendingUndo = function() {')
  assert.match(undo, /_commit\(\) \{ document\.getElementById\('mt-undo-bar'\)\?\.remove\(\); App\._undoState = null; commitFn\?\.\(\) \}/, 'cleared before the commit runs')
  assert.match(undo, /App\._undoState = null\n\s+state\._undo\(\)/, 'cleared before the undo runs, so a screen it opens cannot commit it')
})

test('P1-15/16/17 card detail: debt explained, week strip only near the due day, over-limit badge', () => {
  const cc = slice(app, '  App.openCCDetail = function(cardId) {', '  App.getMarketFreshnessText = function(kind) {')
  assert.match(cc, /const strip = paid \|\| !\(days >= 0 && days <= 6\) \? '' :/)
  assert.match(cc, /const overLimit = limit > 0 \? r2\(owed - limit\) : 0/)
  assert.match(cc, /<span class="cm-badge expense cc-over-limit">เกินวงเงิน \$\{money\(overLimit\)\}<\/span>/)
  assert.match(cc, /<details class="cm-card cc-debt">/)
  for (const label of ['หนี้บัตรทั้งหมด', 'ใบแจ้งยอดที่ยังค้าง', 'ใช้จ่ายรอบนี้', 'ผ่อนที่ยังไม่เรียกเก็บ']) assert.ok(cc.includes(label), label)
  assert.match(cc, /const totalDebt = r2\(Math\.max\(0, postedOwed\) \+ committedInstallments\)/)
  assert.match(cc, /\$\{usage\}\n\s+\$\{debtBreakdown\}/)
  const row = slice(app, '  App._calmWalletRow = function (w) {', '    } else if (w.type === \'bnpl\') {')
  assert.match(row, /small = over > 0 && !hide \? `เกินวงเงิน \$\{money\(over\)\}` : `เหลือ \$\{money\(avail\)\}`/)
  assert.match(css, /\.ui-v2 \.cm-row-value small\.cm-out \{ color: var\(--expense\); \}/)
})

test('P1-18 an owed loan row has one "รับคืน" action that returns to the list', () => {
  const row = slice(loans, 'function loanRowCalm(l) {', 'function renderLoanListCalm')
  assert.match(row, /App\.openRepaymentForm\(\$\{jsArg\(l\.id\)\}, \{ from: 'list' \}\)">รับคืน<\/button>/)
  const save = slice(loans, 'App._repaySave = function () {', '\n  }\n')
  assert.match(save, /if \(_repDraft\.from === 'list'\) App\.openLoansScreen\(\)\n\s+else App\.openLoanDetail\(_repDraft\.loanId\)/)
})

test('P1-19 the net worth line is backfilled from posted income and expense, drawn dashed', () => {
  const est = slice(app, '    const estimatedNetRows = (() => {', '    const netRowsSince = ')
  assert.match(est, /t\.type === 'income' \|\| t\.type === 'expense'/, 'transfers and card payments move money between own wallets')
  assert.match(est, /return \{ date, net: Math\.round\(\(firstNet - after\) \* 100\) \/ 100, estimated: true \}/)
  const line = slice(app, '    const netLine = (rows, label) => {', '    const snapLine = ')
  assert.match(line, /rptLine\(\{ points: realPts, ref: estPts,/)
  assert.match(line, /rptLegend\(\[\['rpt-key-main', 'บันทึกจริง'\], \['rpt-key-ref', 'ประมาณการจากรายการย้อนหลัง'\]\]\)/)
  assert.match(app, /snapshots\.length \? netLine\(rows, 'กราฟมูลค่าสุทธิ'\)/)
})

test('P1-19 the estimate walks back from the first snapshot to month ends', () => {
  const est = slice(app, '    const estimatedNetRows = (() => {', '    const netRowsSince = ')
  const ctx = {
    snapshots: [{ date: '2026-03-10', net: 1000 }],
    today: () => '2026-12-07',
    Calc: { isPostedTx: () => true },
    S: { transactions: [
      { type: 'income', amount: 500, date: '2026-01-05' },
      { type: 'expense', amount: 200, date: '2026-02-15' },
      { type: 'transfer', amount: 9999, date: '2026-02-20' },
      { type: 'expense', amount: 100, date: '2026-03-05' },
      { type: 'expense', amount: 50, date: '2026-04-01' },
    ] },
  }
  const rows = vm.runInNewContext(`${est.replace('const estimatedNetRows = ', 'globalThis.out = ')}; out`, ctx)
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), [
    { date: '2026-01-04', net: 800, estimated: true },
    { date: '2026-01-31', net: 1300, estimated: true },
    { date: '2026-02-28', net: 1100, estimated: true },
  ])
})

test('P1-20 wallet detail: quick actions, reserved bills on tap, no own name on its rows', () => {
  const quick = slice(app, '  function walletQuickActions(w) {', '  App.openAddTxForWallet = function(')
  for (const label of ['เพิ่มรายการ', 'โอน', 'ปรับยอด']) assert.ok(quick.includes(`'${label}'`), label)
  assert.match(quick, /App\.openBalanceReconcileScreen\(\$\{arg\}\)/)
  const add = slice(app, '  App.openAddTxForWallet = function(walletId, type = \'expense\') {', '  App.openWalletDetail = function(id, animate = true) {')
  assert.match(add, /S\.tx\.walletId = walletId\n\s+S\.tx\._walletManuallySet = true/)
  assert.match(app, /tx\.map\(t => App\._txRow\(t, \{ showDate: true, inWalletId: id \}\)\)/)
  assert.match(app, /const ownWalletName = opts\.inWalletId && tx\.walletId === opts\.inWalletId \? v\.wallet\?\.name : ''/)
  assert.match(app, /onclick="App\.openWalletReservedBills\(\$\{MTSafeRender\.jsArg\(wallet\.id\)\}\)"/)
  const reserved = slice(app, '  App.openWalletReservedBills = function(walletId) {', '  function injectDashboardUpcomingAlerts() {')
  assert.match(reserved, /run: \(\) => App\.openUpcomingBillPayment\(bill\.id\)/)
  const save = slice(app, '  App.saveTx = function(forceSkipDuplicateCheck) {', '  function isValidImportDate(value) {')
  assert.match(save, /else if \(walletScreenId\) \{\n\s+App\.render\(\)\n\s+App\.openWalletDetail\?\.\(walletScreenId, false\)/, 'saving from a wallet stays on it')
})

test('P1-21 a signed-out Shortcut inbox offers sign-in, not a retry that cannot work', () => {
  const markup = slice(shortcut, 'function renderInboxMarkup(', 'function renderNeedsReviewMarkup(')
  assert.match(markup, /const signedOut = error\?\.code === 'AUTH_REQUIRED'/)
  assert.match(markup, /<b>Inbox ต้องใช้บัญชี<\/b>/)
  assert.match(markup, /data-shortcut-inbox-action="login">เข้าสู่ระบบ<\/button>/)
  assert.match(shortcut, /\} else if \(action === 'login'\) \{\n\s+const auth = root\.MTAuthSync\n\s+if \(typeof auth\?\.signInWithGoogle === 'function'\) await auth\.signInWithGoogle\(\)/)
})

test('P1-22 the backup reminder skips synced users, waits a week between, and offers Export', () => {
  const fn = slice(app, '  App.maybeShowBackupReminder = function() {', '\n  }\n')
  assert.match(fn, /if \(App\._isCloudSyncActive\(\)\) return false/)
  assert.match(fn, /Date\.now\(\) - remindedAt < 7 \* 86400000/)
  assert.match(fn, /action: \{ label: 'Export เลย', run: \(\) => App\.exportData\?\.\(\) \}/)
  assert.doesNotMatch(fn, /sessionStorage/, 'not once per session')
  assert.match(app, /setTimeout\(\(\) => \{ try \{ App\.maybeShowBackupReminder\(\) \} catch \(_\) \{\} \}, 8000\)/, 'after the account had time to restore')
})

test('P1-22 the reminder decision', () => {
  const block = slice(app, "  const BACKUP_REMIND_KEY = 'mt_backup_reminded_at'", '  try { persist() } catch (_) {}')
  const run = ({ auth = null, lastExportedAt = null, remindedAt = 0 }) => {
    const toasts = []
    const store = { mt_backup_reminded_at: remindedAt ? String(remindedAt) : '' }
    const ctx = {
      Date, Number,
      window: { MTAuthSync: auth ? { state: auth } : undefined },
      App: {},
      S: { settings: { storageMeta: { lastExportedAt } } },
      localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v } },
      toast: (msg, type, opts) => toasts.push({ msg, type, opts }),
    }
    vm.runInNewContext(block, ctx)
    return { shown: ctx.App.maybeShowBackupReminder(), toasts, store }
  }
  const synced = { session: { access_token: 't' }, user: { id: 'u' }, vaultMeta: {}, dataKey: {}, locked: false }
  assert.equal(run({ auth: synced }).shown, false, 'a synced vault is the backup')
  const local = run({})
  assert.equal(local.shown, true)
  assert.equal(local.toasts[0].opts.action.label, 'Export เลย')
  assert.equal(run({ remindedAt: Date.now() - 2 * 86400000 }).shown, false, 'not again within a week')
  assert.equal(run({ lastExportedAt: new Date().toISOString() }).shown, false, 'a recent export needs no reminder')
})

test('P1-23 "วันนี้ต้องรู้": no repeat of ต้องจัดการ, snooze in a sheet, no "!", plain bold figures', () => {
  const card = slice(app, '  function insightCardCalmHtml(ins) {', '  // ── Dashboard: inject insight section')
  assert.doesNotMatch(card, /<select/)
  assert.match(card, /App\.openInsightSnooze\(/)
  assert.match(card, /data-bill-id=|ev\.billId/)
  const dedupe = slice(app, '  App._dedupeHomeInsights = function() {', '  // Snooze choices')
  assert.match(dedupe, /card\.dataset\.billId && billIds\.has\(card\.dataset\.billId\)/)
  assert.match(dedupe, /card\.dataset\.cardId && cardIds\.has\(card\.dataset\.cardId\)/)
  assert.match(app, /data-card-id="\$\{ESC\(card\.id\)\}" onclick="\$\{open\}"/)
  assert.match(app, /data-bill-id="\$\{esc\(bill\.id\)\}" onclick="App\.openUpcomingBillsScreen\(\)"/)
  const snooze = slice(app, '  App.openInsightSnooze = function(id) {', '\n  }\n')
  assert.match(snooze, /App\.openActionSheet\(/)
  assert.match(snooze, /App\.insightSnooze\(id, days\)/)
  const hl = slice(app, '  function highlightFigureHtml(text, key) {', '\n  }\n')
  assert.match(hl, /<b class="ins-fig cm-num">/)
  assert.doesNotMatch(hl, /highlightHtml/)
  assert.doesNotMatch(insights, /เลยกำหนดแล้ว!|ครบกำหนดวันนี้!/)
})

test('P1-23 duplicates of ต้องจัดการ are dropped and two insights stay visible', () => {
  const fn = slice(app, '  App._dedupeHomeInsights = function() {', '  // Snooze choices')
  const mkCard = (data) => ({ dataset: data, hidden: false, removed: false, remove () { this.removed = true } })
  const cards = [mkCard({ billId: 'b1' }), mkCard({ cardId: 'c9' }), mkCard({}), mkCard({})]
  const section = {
    removed: false,
    remove () { this.removed = true },
    querySelectorAll: () => cards.filter(c => !c.removed),
    querySelector: () => cards.find(c => !c.removed && !c.hidden) || null,
  }
  const needs = { querySelectorAll: sel => (sel === '[data-bill-id]' ? [{ dataset: { billId: 'b1' } }] : [{ dataset: { cardId: 'c1' } }]) }
  const content = { querySelector: sel => (sel === '.ins-dashboard-section' ? section : sel === '#home-needs' ? needs : null) }
  const App = {}
  vm.runInNewContext(`${fn}`, { App, document: { getElementById: () => content }, Set })
  App._dedupeHomeInsights()
  assert.equal(cards[0].removed, true, 'the bill already in ต้องจัดการ goes')
  assert.equal(cards[1].removed, false, 'another card stays')
  assert.deepEqual(cards.filter(c => !c.removed).map(c => c.hidden), [false, false, true])
})

test('P1-24 privileges: "ใช้สิทธิ์", copy from the row, value from the title, value and remaining apart', () => {
  const row = slice(app, '  function privRowCalm(privilege) {', '  function privListCalm')
  assert.match(row, />ใช้สิทธิ์<\/button>/)
  assert.doesNotMatch(row, />ใช้แล้ว<\/button>/)
  assert.match(row, /App\.copyPrivilegeCode\(\$\{jsArgP\(privilege\.id\)\}, 0, this\)/)
  const detail = slice(app, '  function openPrivilegeDetailCalm(privilege) {', '  function openPrivilegeActionsCalm')
  assert.match(detail, /saving > 0 \? \['มูลค่า', `\$\{money\(saving\)\}\$\{qty > 1 \? ' ต่อสิทธิ์' : ''\}`\] : null/)
  assert.match(detail, /active \? \['คงเหลือ', `\$\{qty\.toLocaleString\('th-TH'\)\} สิทธิ์`\] : null/)
  assert.doesNotMatch(detail, /`เหลือ \$\{qty/)
  assert.match(app, /totalPotentialSaving: activeNow\.reduce\(\(sum, row\) => sum \+ privilegeSaving\(row\), 0\)/)
  assert.match(app, /if \(!\(Number\(draft\.estimatedSaving \|\| 0\) > 0\)\) draft\.estimatedSaving = privilegeSaving\(draft\)/)
})

test('P1-24 a baht value is read from the title; a percentage is not', () => {
  const src = slice(app, '  function inferPrivilegeValueFromTitle(title) {', '  App._privilegeSaving = privilegeSaving')
  const ctx = {}
  vm.runInNewContext(`${src}; globalThis.infer = inferPrivilegeValueFromTitle; globalThis.saving = privilegeSaving`, ctx)
  assert.equal(ctx.infer('ลด 120 บาท'), 120)
  assert.equal(ctx.infer('ส่วนลด ฿50'), 50)
  assert.equal(ctx.infer('คืน 1,000 บาท'), 1000)
  assert.equal(ctx.infer('ลด 20%'), 0)
  assert.equal(ctx.infer('ฟรีกาแฟ 1 แก้ว'), 0)
  assert.equal(ctx.saving({ estimatedSaving: 80, title: 'ลด 120 บาท' }), 80, 'an entered value wins')
  assert.equal(ctx.saving({ estimatedSaving: 0, valueType: 'amount', value: 60, title: 'ลด 120 บาท' }), 60)
  assert.equal(ctx.saving({ estimatedSaving: 0, title: 'ลด 120 บาท' }), 120)
})
