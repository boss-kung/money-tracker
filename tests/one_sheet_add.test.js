const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Roadmap phase 3, item 2 (audit U-04): amount, category and save on one sheet.
const app = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')
const slice = (a, b) => { const i = app.indexOf(a); assert.ok(i >= 0, a); const j = app.indexOf(b, i + a.length); assert.ok(j > i, b); return app.slice(i, j) }
const ago = n => { const d = new Date('2026-12-30T12:00:00'); d.setDate(d.getDate() - n); return d.toLocaleDateString('sv-SE') }

function pad(tx = {}, extra = {}) {
  const wallets = [{ id: 'kb', type: 'bank', name: 'กสิกร' }, { id: 'cash', type: 'cash', name: 'เงินสด' }]
  const cats = [{ id: 'coffee', label: 'กาแฟ' }, { id: 'food', label: 'อาหาร' }]
  const saved = [], detail = []
  const S = { settings: {}, wallets, categories: { expense: cats, income: [] }, transactions: [], tx: { type: 'expense', amount: '0', calcOp: '', calcLeft: '', walletId: 'kb', categoryId: '', date: '2026-12-30', ...tx }, ...extra }
  const App = { _addTxWallets: () => S.wallets, _findCat: id => cats.find(c => c.id === id), _syncAddTxAmountUI() {}, _padReject() {}, _renderAddTxAmount() {}, _budgetImpact: () => null, saveTx: () => { saved.push({ ...S.tx }); return true }, _goToDetail: () => detail.push(1) }
  const ctx = vm.createContext({ App, S, Calc: { fmt: n => `฿${n}` }, moneyFmt: n => `฿${n}`, esc: String, toast() {}, txToday: () => '2026-12-30', window: { MTIcons: { glyph: () => '' } }, document: { querySelector: () => null },
    numericAmount: v => Number(String(v || '0').replace(/,/g, '')) || 0, formatDraftAmount: String })
  vm.runInContext(`${slice('  function isOneSheet() {', '  function initRecurringDefaults() {')}\n${slice('  function calcResult(left, op, right) {', '  App._clearTxAmount = function()')}\nthis.api = { isOneSheet, padAction, padAssistHtml, padPicksHtml }`, ctx)
  return { S, App, api: ctx.api, saved, detail }
}

test('a plain new record saves from the sheet; a pending sum is worked out first', () => {
  const h = pad({ amount: '25', calcOp: '+', calcLeft: '40', categoryId: 'coffee' })
  assert.equal(h.api.padAction().label, 'บันทึก ฿65 · กาแฟ')
  assert.match(h.api.padAssistHtml(), /฿40 \+ 25 = ฿65/)
  assert.equal(h.App._padSubmit(), true)
  assert.equal(h.saved[0].amount, '65')
  const empty = pad()
  assert.equal(empty.api.padAction().label, 'ใส่จำนวนเงิน')
  assert.equal(empty.App._padSubmit(), false)
  assert.equal(empty.saved.length, 0)
})

test('a draft that carries more than the sheet shows goes on to the full form', () => {
  for (const more of [{ isInstallment: true }, { isRecurring: true }, { sharedExpense: { enabled: true } }, { splitBillId: 'b' }, { splitBillPaybackId: 'b' }, { externalCapture: { captureId: 'c' } }, { reimbursesSharedExpenseTxId: 't' }, { _amountOnly: true }]) {
    const h = pad({ amount: '65', categoryId: 'coffee', ...more })
    assert.equal(h.api.padAction().label, 'ใช้จำนวนนี้', JSON.stringify(more))
    h.App._padSubmit()
    assert.equal(h.saved.length, 0); assert.equal(h.detail.length, 1)
  }
})

test('a transfer needs two wallets', () => {
  assert.equal(pad({ type: 'transfer', amount: '10' }).api.padAction().label, 'บันทึก ฿10')
  assert.equal(pad({ type: 'transfer', amount: '10' }, { wallets: [{ id: 'kb' }] }).api.padAction().blocked, true)
})

test('repeat chips: same shop and amount at least twice in 60 days, plain expenses only', () => {
  const t = (o, n) => ({ type: 'expense', walletId: 'kb', categoryId: 'coffee', merchant: 'Amazon', amount: 65, date: ago(n), ...o })
  const h = pad({}, { transactions: [
    t({}, 1), t({ walletId: 'cash' }, 0), t({ merchant: 'amazon' }, 9), t({}, 80),
    t({ merchant: 'BTS', amount: 47 }, 2), t({ merchant: 'BTS', amount: 47 }, 3),
    t({ merchant: 'Once' }, 2), t({ merchant: 'Loan', installmentGroupId: 'g' }, 1), t({ merchant: 'Loan', installmentGroupId: 'g' }, 2),
    t({ merchant: 'Rent', sourceRecurringId: 'r' }, 1), t({ merchant: 'Rent', sourceRecurringId: 'r' }, 2),
    t({ merchant: 'Gone', walletId: 'x' }, 1), t({ merchant: 'Gone', walletId: 'x' }, 2),
  ] })
  const list = h.App._padRepeats()
  assert.deepEqual([...list].map(g => [g.name, g.amount, g.count]), [['Amazon', 65, 3], ['BTS', 47, 2]])
  assert.equal(list[0].last.walletId, 'cash', 'it copies the latest one')
  assert.match(h.api.padAssistHtml(), /aria-label="จดซ้ำ Amazon ฿65"/)
  h.App._padRepeat(1)
  assert.deepEqual([h.saved[0].merchant, h.saved[0].amount, h.saved[0].date, h.saved[0]._repeat], ['BTS', '47', '2026-12-30', true])
  h.S.settings.hideMoney = true
  assert.doesNotMatch(h.api.padAssistHtml(), /<b>/, 'hidden money stays hidden')
})

test('a shop carried in the draft is visible on the sheet, so it is never saved unseen', () => {
  assert.match(pad().api.padPicksHtml(), /เพิ่มเติม<\/button>/)
  assert.match(pad({ merchant: 'การไฟฟ้า' }).api.padPicksHtml(), /<span class="pad-pick-text">การไฟฟ้า<\/span><\/button>/)
})

test('a one-tap repeat can be undone, and undo writes the balances back', () => {
  assert.match(app, /if \(draft\._repeat && !isEdit\) App\._withUndo\(/)
  const calls = []
  const S = { transactions: [{ id: 'a' }, { id: 'b' }] }
  const App = { refreshTransactionRewardEstimates: () => calls.push('rewards'), recalculateWalletBalances: () => calls.push('balances'), render: () => calls.push('render') }
  vm.runInNewContext(slice('  App._undoSavedTx = function (id) {', '  App.saveTx = function('), { S, App, persist: () => calls.push('persist') })
  App._undoSavedTx('a')
  assert.deepEqual(S.transactions.map(t => t.id), ['b'])
  assert.deepEqual(calls, ['rewards', 'balances', 'persist', 'render'])
  App._undoSavedTx('a')
  assert.equal(calls.length, 4, 'a second undo does nothing')
})

test('two quick taps on different controls both count', () => {
  const guard = slice('  let lastTouchEndAt = 0', "  document.addEventListener('dblclick'")
  let handler, now = 1000
  const cancelled = []
  vm.runInNewContext(guard, { Math, Date: { now: () => now }, captureNonPassive: true, cancelZoomEvent: e => cancelled.push(e.n), document: { addEventListener: (_, fn) => { handler = fn } } })
  const tap = (n, x, y, t) => { now = t; handler({ n, changedTouches: [{ clientX: x, clientY: y }] }) }
  tap('digit', 60, 600, 1000); tap('save', 200, 900, 1150)
  assert.deepEqual(cancelled, [])
  tap('same spot', 205, 902, 1300)
  assert.deepEqual(cancelled, ['same spot'], 'double-tap zoom is still blocked')
})

test('the budget line says over or within, without the figure while money is hidden', () => {
  const S = { settings: { hideMoney: true }, transactions: [], budgets: [], categories: {} }
  const App = {}
  vm.runInNewContext(slice('  App._budgetImpact = function (catId, amount) {', '  function _injectBudgetChip() {'), { App, S, Math, getTHISMONTH: () => '2026-12', Calc: { getBudgetProgress: () => [{ categoryId: 'food', label: 'อาหาร', monthlyLimit: 1000, spent: 900 }] } })
  assert.equal(App._budgetImpact('food', 50).text, 'อยู่ในงบ อาหาร')
  assert.equal(App._budgetImpact('food', 200).text, 'เกินงบ อาหาร')
  S.settings.hideMoney = false
  assert.equal(App._budgetImpact('food', 200).text, 'เกินงบ อาหาร ฿100')
  assert.equal(App._budgetImpact('rent', 200), null)
})
