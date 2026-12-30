const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// r272: the pay sheet says each thing once, and its words match what saveCCPay does.
const app = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')
const from = app.indexOf('  _ccPayFormat(value) {')
const to = app.indexOf('  clearCCPayAmount() {')
assert.ok(from > 0 && to > from, 'pay sheet helpers sit before clearCCPayAmount')

function sheet ({ amount = '', wallet = 'kb', date = '2026-12-30', daysLeft = -20, owed = 10468, editing = '' } = {}) {
  const el = (extra = {}) => ({ textContent: '', dataset: {}, classes: {}, attrs: {}, classList: { toggle (c, on) { this.owner.classes[c] = on } }, setAttribute (k, v) { this.attrs[k] = v }, dispatchEvent () { this.fired = true }, ...extra })
  const fields = { 'cc-pay-amount': el({ value: amount }), 'cc-pay-wallet': el({ value: wallet }), 'cc-pay-date': el({ value: date }) }
  for (const id of ['cc-pay-round-text', 'cc-pay-due', 'cc-pay-grow', 'cc-pay-wallet-name', 'cc-pay-wallet-after', 'cc-pay-date-text']) fields[id] = el()
  for (const f of Object.values(fields)) f.classList.owner = f
  const chips = [1, 0.5].map(part => el({ dataset: { part: String(part) } }))
  const asked = []
  const ctx = {
    S: { payingCardId: 'c', payingStatementId: 'st', editingCCPaymentId: editing, wallets: [{ id: 'c', type: 'credit' }, { id: 'kb', name: 'กสิกร', balance: 1 }] },
    getTODAY: () => '2026-12-30',
    moneyFmt: n => `฿${n.toLocaleString('en-US')}`,
    Event: class {},
    document: { getElementById: id => fields[id] || null, querySelectorAll: () => chips }
  }
  vm.runInNewContext(`App = {\n${app.slice(from, to)}}`, ctx)
  Object.assign(ctx.App, {
    getCreditCardBillingState: () => ({ statements: [{ id: 'st', start: '2026-10-26', end: '2026-11-25', balanceDue: owed, daysLeft }] }),
    _ccRangeLabel: (a, b) => `${a}~${b}`,
    getAvailableCashBalance: (id, opts) => { asked.push({ id, ...opts }); return 12000 }
  })
  return { ctx, fields, chips, asked }
}

test('labels: round, overdue badge, chosen part, money left after paying, today', () => {
  const { ctx, fields, chips, asked } = sheet({ amount: '10,468' })
  ctx.App._syncCCPayLabels(10468, 10368)
  assert.equal(fields['cc-pay-round-text'].textContent, 'รอบ 2026-10-26~2026-11-25')
  assert.equal(fields['cc-pay-due'].textContent, 'เลยกำหนด 20 วัน')
  assert.deepEqual(chips.map(c => c.attrs['aria-pressed']), ['true', 'false'])
  assert.equal(fields['cc-pay-wallet-name'].textContent, 'กสิกร')
  assert.equal(fields['cc-pay-wallet-after'].textContent, 'หลังจ่ายเหลือ ฿1,632', 'uses the cash paid, not the debt cleared')
  assert.deepEqual({ ...asked[0] }, { id: 'kb', excludeTxId: '' }, 'same balance rule as saveCCPay')
  assert.match(fields['cc-pay-date-text'].textContent, /^วันนี้ · /)
})

test('labels: a wallet that is short says by how much, before the user pays', () => {
  const { ctx, fields } = sheet()
  ctx.App._syncCCPayLabels(13000, 13000)
  assert.equal(fields['cc-pay-wallet-after'].textContent, 'ยอดไม่พอ ขาด ฿1,000')
  assert.equal(fields['cc-pay-wallet-after'].classes['cm-out'], true)
})

test('editing leaves the old payment out of the balance check', () => {
  const { ctx, asked } = sheet({ editing: 'p1' })
  ctx.App._syncCCPayLabels(100, 100)
  assert.equal(asked[0].excludeTxId, 'p1')
})

test('nothing owed: no badge and no part chips; a far due date has no badge', () => {
  const none = sheet({ owed: 0, daysLeft: 2 })
  none.ctx.App._syncCCPayLabels(0, 0)
  assert.equal(none.fields['cc-pay-due'].hidden, true)
  assert.deepEqual(none.chips.map(c => c.hidden), [true, true])
  const far = sheet({ daysLeft: 10 })
  far.ctx.App._syncCCPayLabels(0, 0)
  assert.equal(far.fields['cc-pay-due'].hidden, true)
})

test('part chips fill the amount to the satang and fire input', () => {
  const { ctx, fields } = sheet({ owed: 1000.33 })
  ctx.App.setCCPayPart(0.5)
  assert.equal(fields['cc-pay-amount'].value, '500.17')
  assert.equal(fields['cc-pay-amount'].fired, true)
  ctx.App.setCCPayPart(1)
  assert.equal(fields['cc-pay-amount'].value, '1,000.33')
})

test('a new payment can be undone from its toast; an edit cannot', () => {
  const save = app.slice(app.indexOf('  App.saveCCPay = function()'), app.indexOf('  // ── Installment center + recurring due schedule'))
  assert.match(save, /existingTx \? undefined : \{ action: \{ label: 'เลิกทำ', run: \(\) => \{\n\s+App\._undoSavedTx\(tx\.id\)/)
})
