const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const root = path.join(__dirname, '..')
const src = fs.readFileSync(path.join(root, 'bnpl.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const EMOJI = /\p{Extended_Pictographic}/u
const calmSrc = src.slice(src.indexOf('// ── Calm Minimal (gap atlas'), src.indexOf('// ── Global exposure'))
const cssBlock = css.slice(css.indexOf('Calm Minimal — BNPL plans'), css.indexOf('Global Wave-1 safeguards'))

function load() {
  const els = new Map()
  const sheets = []
  const subs = []
  const S = {
    wallets: [
      { id: 'b1', name: 'SPayLater', type: 'bnpl', creditLimit: 20000, balance: -11970 },
      { id: 'bank', name: 'SCB Main', type: 'bank', balance: 86500 },
    ],
    bnplPlans: [],
    transactions: [{ id: 't1', type: 'bnpl_payment', toWalletId: 'b1', walletId: 'bank', amount: 1500, date: '2026-11-12', note: 'จ่ายงวด 1/3 Shopee' }],
  }
  const context = {
    S,
    getTODAY: () => '2026-12-04',
    signedMoneyFmt: n => `${n < 0 ? '−' : ''}฿${Math.abs(Number(n)).toLocaleString('en-US')}`,
    Calc: { fmt: n => '฿' + Math.round(Number(n)).toLocaleString('en-US') },
    MTSafeRender: require('../safe_render.js'),
    App: {
      openSubScreen: html => subs.push(html),
      openDynamicSheet: (id, title, body, actions = '') => { sheets.push({ id, title, body, actions }); els.set(id, { id }) },
      closeDynamicSheet: id => { sheets.push({ closed: id }); els.delete(id) },
    },
    window: { MTIcons: { tile: k => `<span class="cm-tile" data-k="${k}"></span>`, glyph: k => `<svg data-g="${k}"></svg>` } },
    document: {
      readyState: 'complete',
      documentElement: { classList: { contains: c => c === 'ui-v2' } },
      getElementById: id => els.get(id) || null,
      body: { insertAdjacentHTML() {} },
    },
  }
  context.globalThis = context
  vm.createContext(context)
  vm.runInContext(src, context)
  const BNPL = context.window.BNPL
  const mk = (merchant, purchaseDate, total, n) => BNPL.store.createPlan({ walletId: 'b1', merchant, purchaseDate, totalAmount: total, installments: n }, { save: false })
  mk('Shopee — หูฟัง', '2026-11-12', 4500, 3)
  mk('Lazada — เครื่องฟอกอากาศ', '2026-11-20', 8970, 6)
  mk('Big C — พัดลม', '2026-08-01', 1200, 2)
  const plan = m => S.bnplPlans.find(p => p.merchant.startsWith(m))
  plan('Shopee').schedule[0].paidTxId = 't1'
  plan('Big C').schedule.forEach(s => { s.paidTxId = 'x' })
  plan('Big C').status = 'paid_off'
  return { BNPL, S, els, sheets, subs, plan }
}

test('Calm plan list: summary card, plan rows with one tap target, other rows', () => {
  const { BNPL, subs } = load()
  BNPL.ui.openPlanList('b1')
  const html = subs.at(-1)
  assert.match(html, /<div class="sub-header cm-subhead">/)
  assert.match(html, /class="cm-btn text sm bnpl-head-edit" onclick="App\.openWalletForm\(/)
  assert.match(html, /class="cm-card pad bnpl-hero-calm"/)
  assert.match(html, /ยอดค้างผ่อน<\/span><b class="cm-num bnpl-hero-amount">฿11,970/)
  assert.match(html, /2 แผน · งวดถัดไป 20 ธ.ค. 2569 · ฿1,495/)
  assert.match(html, /ใช้ 60% ของวงเงิน ฿20,000/)
  assert.match(html, /เหลือ ฿8,030/)
  const rows = html.match(/<button type="button" class="cm-row bnpl-plan-row[^]*?<\/button>/g) || []
  assert.equal(rows.length, 2, 'active plans only')
  for (const row of rows) {
    assert.match(row, /onclick="BNPL\.ui\.openPlanSheet\(/)
    assert.equal((row.match(/<button/g) || []).length, 1, 'one tap target per row')
    assert.match(row, /class="cm-meter bnpl-thin" role="progressbar"/)
  }
  assert.match(rows[0], /Lazada[^]*งวด 0\/6 · ถัดไป 20 ธ.ค. 2569/, 'soonest due first')
  assert.match(rows[1], /Shopee[^]*งวด 1\/3 · ถัดไป 12 ม.ค. 2570/)
  assert.match(html, />อื่น ๆ</)
  assert.match(html, /ชำระครบแล้ว<\/span><span class="cm-row-sub">1 แผน/)
  assert.match(html, /ประวัติการจ่าย<\/span><span class="cm-row-sub">1 รายการ/)
  assert.ok(!EMOJI.test(html), 'no emoji')
  assert.ok(!html.includes('cc-hero') && !html.includes('btn btn-primary'), 'no legacy hero or full-width buttons')
})

test('plan sheet: stats, schedule badges, collapsed rows, one primary pay button, edit link in the header', () => {
  const { BNPL, sheets, plan } = load()
  BNPL.ui.openPlanSheet(plan('Lazada').id)
  const s = sheets.at(-1)
  assert.equal(s.id, 'bnpl-plan-sheet')
  assert.equal(s.title, 'Lazada — เครื่องฟอกอากาศ')
  assert.match(s.actions, /class="cm-btn text sm" onclick="BNPL\.ui\._calmEditFromSheet\(/)
  assert.match(s.body, /จ่ายแล้ว<\/span><b class="cm-stat-value">฿0/)
  assert.match(s.body, /คงเหลือ<\/span><b class="cm-stat-value">฿8,970/)
  assert.match(s.body, /งวด<\/span><b class="cm-stat-value">0\/6/)
  assert.match(s.body, /<span class="cm-badge primary">ถัดไป<\/span>/)
  assert.equal((s.body.match(/is-extra/g) || []).length, 2, 'six rows, four shown')
  assert.match(s.body, />ดูอีก 2 งวด</)
  assert.equal((s.body.match(/class="cm-btn bnpl-sheet-primary"/g) || []).length, 1)
  assert.match(s.body, /จ่ายงวด 1\/6 · ฿1,495/)
})

test('paid-off plan sheet has no pay button; paid rows carry a badge', () => {
  const { BNPL, sheets, plan } = load()
  BNPL.ui.openPlanSheet(plan('Big C').id)
  const s = sheets.at(-1)
  assert.ok(!s.body.includes('bnpl-sheet-primary'))
  assert.match(s.body, /ชำระครบทุกงวดแล้ว/)
  assert.equal((s.body.match(/cm-badge income">จ่ายแล้ว/g) || []).length, 2)
})

test('pay sheet keeps the ids _confirmPay reads; the pay-off switch updates amount and button', () => {
  const { BNPL, sheets, els, plan } = load()
  const p = plan('Lazada')
  BNPL.ui.openPayModal(p.id, 1)
  const s = sheets.at(-1)
  assert.equal(s.id, 'bnpl-pay-sheet')
  for (const id of ['bnpl-pay-wallet', 'bnpl-pay-date', 'bnpl-payoff-all', 'bnpl-pay-amount', 'bnpl-pay-sub', 'bnpl-pay-submit']) assert.ok(s.body.includes(`id="${id}"`), id)
  assert.match(s.body, /<option value="bank">SCB Main · ฿86,500<\/option>/)
  assert.match(s.body, /class="cm-toggle" id="bnpl-payoff-all" role="switch" aria-checked="false"/)
  assert.match(s.body, />ยืนยันจ่าย ฿1,495</)
  assert.ok(!EMOJI.test(s.body))
  const toggle = { getAttribute: () => 'true' }
  const amount = { textContent: '' }, sub = { textContent: '' }, submit = { textContent: '' }
  els.set('bnpl-payoff-all', toggle); els.set('bnpl-pay-amount', amount); els.set('bnpl-pay-sub', sub); els.set('bnpl-pay-submit', submit)
  BNPL.ui._togglePayoff(p.id, 1)
  assert.equal(amount.textContent, '฿8,970')
  assert.equal(submit.textContent, 'ยืนยันปิดยอด ฿8,970')
  assert.match(sub.textContent, /^ปิดยอดทั้งหมด 6 งวด/)
  BNPL.ui.closePayModal()
  assert.deepEqual(sheets.at(-1), { closed: 'bnpl-pay-sheet' })
})

test('edit sheet keeps the bnpl-edit-* ids and one save button', () => {
  const { BNPL, sheets, plan } = load()
  BNPL.ui.openEditPlan(plan('Shopee').id)
  const s = sheets.at(-1)
  assert.equal(s.id, 'bnpl-edit-sheet')
  assert.equal(s.title, 'แก้ไขแผนผ่อน')
  for (const id of ['bnpl-edit-merchant', 'bnpl-edit-total', 'bnpl-edit-installments']) assert.ok(s.body.includes(`id="${id}"`), id)
  assert.match(s.body, /min="2"/)
  assert.match(s.body, /จ่ายไปแล้ว 1 งวด/)
  assert.equal((s.body.match(/<button/g) || []).length, 1)
})

test('paid-off and history sheets list rows', () => {
  const { BNPL, sheets } = load()
  BNPL.ui.openDonePlans('b1')
  assert.equal(sheets.at(-1).id, 'bnpl-done-sheet')
  assert.match(sheets.at(-1).body, /Big C — พัดลม/)
  BNPL.ui.openPaymentHistory('b1')
  assert.equal(sheets.at(-1).id, 'bnpl-history-sheet')
  assert.match(sheets.at(-1).body, /จ่ายงวด 1\/3 Shopee[^]*12 พ.ย. 2569 · SCB Main[^]*-฿1,500/)
})

test('the plan list is Calm only and the pay sheet reads its toggle from checkbox or switch', () => {
  assert.ok(!/isCalm\(\)/.test(src), 'no Calm/legacy fork')
  assert.ok(!/class="cc-hero"|class="card card-pad"/.test(src), 'no legacy hero or cards')
  assert.match(src, /el\.type === 'checkbox' \? !!el\.checked : el\.getAttribute\('aria-checked'\) === 'true'/)
})

test('Calm source and CSS: no emoji, tokens only, scoped to .ui-v2', () => {
  assert.ok(calmSrc.length > 0 && !EMOJI.test(calmSrc))
  assert.ok(cssBlock.length > 0)
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(cssBlock), 'no hex colours')
  for (const line of cssBlock.split('\n').filter(l => l.includes('{'))) assert.match(line, /^\.ui-v2 /, line)
})
