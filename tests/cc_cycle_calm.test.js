const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Calm credit card cycle section (pager + summary + benefits) under the flag.
const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')

const start = app.indexOf('  // Calm Minimal cycle section (credit card detail, under the flag)')
const end = app.indexOf('  App._renderCCCycleContent = function(cardId) {')
assert.ok(start > 0 && end > start, 'Calm cycle block exists before _renderCCCycleContent')
const block = app.slice(start, end)

const TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
function setup ({ card = { id: 'c1', name: 'KTC' }, statements = [], ledger = [], recorded = false, acct = { id: 'a1', name: 'KTC Forever Points' }, target = null } = {}) {
  const sheets = []
  const App = {
    getCreditCardBillingState: () => ({ statements }),
    _getCreditCarryTarget: () => target,
    getRewardAccountForCard: () => acct,
    getRewardAccountBalance: () => 18450,
    _emptyState: (icon, title, sub) => `<div class="cm-empty">${icon}|${title}|${sub}</div>`,
    openActionSheet: opts => sheets.push(opts),
  }
  const ctx = {
    App,
    S: { rewardLedger: ledger },
    window: { MTIcons: { tile: k => `[tile:${k}]`, glyph: k => `[gl:${k}]` } },
    MTSafeRender: { jsArg: v => JSON.stringify(v) },
    today: () => '2026-12-04',
    thaiDate: iso => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${TH[m - 1]} ${String((y + 543) % 100).padStart(2, '0')}` },
    money: n => `฿${Number(n).toLocaleString('en-US')}`,
    esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    walletById: id => (id === card.id ? card : null),
    statementRewardRecorded: () => recorded,
    Date,
  }
  vm.runInNewContext(block, ctx)
  return { App, sheets }
}

const base = { id: 's1', start: '2026-11-26', end: '2026-12-25', dueDate: '2027-01-04', purchaseTotal: 1930, paidTotal: 0, balanceDue: 1930, daysLeft: 31, carriedIn: 0, carriedOut: 0, openingDebt: 0, reward: { points: 76, cashback: 19.3, discount: 0 } }

test('open cycle: date range once in the card head, neutral badge, days to statement close, no menu row', () => {
  const st = { ...base, status: 'open' }
  const { App } = setup({ statements: [st] })
  const html = App._renderCCCycleCalm('c1', 0, st)
  assert.equal(html.split('26 พ.ย. – 25 ธ.ค. 69').length - 1, 1, 'range shown once, year once when both ends share it')
  assert.match(html, /<span class="cm-badge">กำลังสะสม<\/span><span>รอบล่าสุด · ตัดรอบอีก 21 วัน<\/span>/)
  assert.match(html, /disabled onclick="App\._setCCDetailCycleOffset\("c1", 0, 'newer'\)" aria-label="รอบใหม่กว่า"/)
  assert.match(html, /onclick="App\._setCCDetailCycleOffset\("c1", 1, 'older'\)"/)
  assert.doesNotMatch(html, /จัดการรอบนี้/)
  assert.match(html, /<div class="cm-stat"><span class="cm-stat-label">ค้างชำระ<\/span><b class="cm-num cc-cycle-due">฿1,930<\/b>/)
  assert.doesNotMatch(html, /status-pill|reward-tile|statement-metrics|btn-primary/, 'no legacy markup')
})

test('overdue opening cycle: red badge and amount, opening line, one menu row with every action', () => {
  const card = { id: 'c1', ccBilling: { opening: { statementId: 's0', provenance: 'inferred' } } }
  const st = { ...base, id: 's0', start: '2026-09-26', end: '2026-10-25', dueDate: '2026-11-04', status: 'overdue', daysLeft: -30, purchaseTotal: 0, balanceDue: 14270, openingDebt: 14270, reward: { points: 0, cashback: 0, discount: 0 } }
  const target = { id: 's1', start: '2026-10-26', end: '2026-11-25' }
  const { App, sheets } = setup({ card, statements: [st], target })
  const html = App._renderCCCycleCalm('c1', 2, st)
  assert.match(html, /<span class="cm-badge expense">เลยกำหนด 30 วัน<\/span><span>ครบกำหนด 4 พ.ย. 69<\/span>/)
  assert.match(html, /cc-cycle-due is-expense">฿14,270/)
  assert.match(html, /หนี้ตั้งต้นตอนเริ่มใช้แอป · วันครบกำหนดประมาณการ<\/span><b class="cm-num">฿14,270/)
  assert.match(html, /onclick="App\._openCCCycleActions\("c1", "s0"\)"><div class="cm-row-main"><span class="cm-row-title">จัดการรอบนี้<\/span><span class="cm-row-sub">ยกยอดค้างไปรอบถัดไป · แก้หนี้ตั้งต้น<\/span>/)
  App._openCCCycleActions('c1', 's0')
  assert.equal(sheets.length, 1)
  assert.equal(sheets[0].title, 'จัดการรอบนี้')
  assert.equal(sheets[0].sub, '26 ก.ย. – 25 ต.ค. 69 · ค้างชำระ ฿14,270')
  assert.deepEqual([...sheets[0].actions.map(a => a.label)], ['ยกยอดค้างไปรอบถัดไป', 'แก้หนี้ตั้งต้น'])
  assert.ok(sheets[0].actions.every(a => typeof a.run === 'function' && a.icon))
})

test('carried cycle: says where the remainder went and offers undo; amber for unpaid and partial', () => {
  const card = { id: 'c1', ccBilling: { carryovers: [{ fromStatementId: 's0', toStatementId: 's1' }] } }
  const to = { id: 's1', start: '2026-10-26', end: '2026-11-25' }
  const st = { ...base, id: 's0', start: '2026-09-26', end: '2026-10-25', status: 'carried', balanceDue: 0, carriedOut: 9270 }
  const { App } = setup({ card, statements: [st, to] })
  const html = App._renderCCCycleCalm('c1', 2, st)
  assert.match(html, /<span class="cm-badge">ยกยอดแล้ว<\/span>/)
  assert.match(html, /ยกไปรอบ 26 ต.ค. – 25 พ.ย. 69<\/span><b class="cm-num">฿9,270/)
  assert.match(html, /cc-cycle-due is-dim">฿0/)
  assert.match(html, /<span class="cm-row-sub">ยกเลิกการยกยอด<\/span>/)
  const unpaid = App._renderCCCycleCalm('c1', 1, { ...base, status: 'unpaid', daysLeft: 1, dueDate: '2026-12-05' })
  assert.match(unpaid, /<span class="cm-badge amber">รอชำระ<\/span><span>ครบกำหนด 5 ธ.ค. 69 · อีก 1 วัน<\/span>/)
  assert.match(unpaid, /cc-cycle-due is-amber/)
  const partial = App._renderCCCycleCalm('c1', 1, { ...base, status: 'partial', daysLeft: 0, carriedIn: 500 })
  assert.match(partial, /<span class="cm-badge amber">ชำระบางส่วน<\/span><span>ครบกำหนด 4 ม.ค. 70 · วันนี้<\/span>/)
  assert.match(partial, /ยอดยกมาจากรอบก่อน<\/span><b class="cm-num">฿500/)
  const paid = App._renderCCCycleCalm('c1', 3, { ...base, status: 'paid', balanceDue: 0 })
  assert.match(paid, /<span class="cm-badge income">ชำระครบแล้ว<\/span>/)
})

test('benefits: rows only for non-zero kinds, reward account row opens the ledger, outline record button', () => {
  const { App } = setup()
  const html = App._renderCCBenefitCalm('c1', { ...base, status: 'open' })
  assert.match(html, /<div class="cm-label"><span>สิทธิประโยชน์รอบนี้<\/span><button type="button" class="cm-btn text sm" onclick="App\.openCCBenefitScreen\("c1"\)">ตั้งค่า<\/button><\/div>/)
  assert.match(html, /\[tile:cashback\][\s\S]*เงินคืน[\s\S]*cc-benefit-value cm-in">฿19\.3</)
  assert.match(html, /\[tile:coins\][\s\S]*คะแนน[\s\S]*cc-benefit-value">76 คะแนน</)
  assert.doesNotMatch(html, /ส่วนลดทันที|฿0/, 'zero kinds are hidden')
  assert.match(html, /onclick="App\.openRewardLedgerScreen\("c1"\)">\[tile:star\][\s\S]*KTC Forever Points[\s\S]*18,450/)
  assert.match(html, /<button type="button" class="cm-btn outline v5-record-btn" onclick="App\.recordActualRewards\("c1"\)">บันทึกยอดที่ได้จริง<\/button>/)
  assert.doesNotMatch(html, /cm-btn primary/)
})

test('benefits: recorded row, discount-only (nothing to record), none, and no reward account', () => {
  const ledger = [{ statementId: 's1', type: 'cashback_received', amount: 19.3, points: 0, date: '2026-12-03' }, { statementId: 's1', type: 'points_earned', amount: 0, points: 76, date: '2026-12-03' }]
  const done = setup({ ledger, recorded: true }).App._renderCCBenefitCalm('c1', { ...base })
  assert.match(done, /<span class="cm-row-title">บันทึกแล้ว<\/span><span class="cm-row-sub">฿19\.3 · 76 คะแนน · 3 ธ\.ค\. 69<\/span><\/div><button type="button" class="cm-btn text sm" onclick="App\.recordActualRewards\("c1"\)">เพิ่มอีกรายการ<\/button>/)
  assert.doesNotMatch(done, /บันทึกยอดที่ได้จริง/)
  const discountOnly = setup().App._renderCCBenefitCalm('c1', { ...base, reward: { points: 0, cashback: 0, discount: 40 } })
  assert.match(discountOnly, /ส่วนลดทันที/)
  assert.doesNotMatch(discountOnly, /recordActualRewards/, 'recordActualRewards handles points and cashback only')
  const none = setup({ acct: null }).App._renderCCBenefitCalm('c1', { ...base, reward: { points: 0, cashback: 0, discount: 0 } })
  assert.match(none, /<p class="cm-caption cc-benefit-none">ยังไม่มีสิทธิประโยชน์ในรอบนี้<\/p>/)
  assert.match(none, /บัญชีคะแนนบัตรเครดิต<\/span><span class="cm-row-sub">ประวัติคะแนนและเงินคืน/)
})

test('no statement at this offset: empty state, older disabled, newer still works', () => {
  const { App } = setup()
  const html = App._renderCCCycleCalm('c1', 4, null)
  assert.match(html, /disabled onclick="App\._setCCDetailCycleOffset\("c1", 5, 'older'\)"/)
  assert.match(html, /<button type="button" class="cc-cycle-nav"\s+onclick="App\._setCCDetailCycleOffset\("c1", 3, 'newer'\)"/)
  assert.match(html, /calendar\|ยังไม่มีข้อมูลรอบบิล\|ไม่มีรอบที่เก่ากว่านี้/)
})

test('wiring: Calm branch in _renderCCCycleContent, reward animation hook, styles use tokens only', () => {
  assert.match(app, /if \(document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons\) return App\._renderCCCycleCalm\(cardId, offset, st\)/)
  assert.match(app, /'\.cc-detail-screen \.reward-grid \.reward-tile strong, \.cc-detail-screen \.cc-benefit-value'/)
  const rules = css.slice(css.indexOf('/* Cycle section: pager'), css.indexOf('.ui-v2 .cc-benefit-value.mt-reward-replace'))
  assert.ok(rules.length > 500)
  for (const line of rules.split('\n').filter(l => l.includes('{'))) assert.match(line, /^\.ui-v2 /, line)
  assert.doesNotMatch(rules, /#[0-9a-fA-F]{3,8}\b/)
  assert.doesNotMatch(block, /\p{Extended_Pictographic}/u)
})

test('record sheet (Calm): same field ids, destination segment, Calm duplicate dialog, closes through the overlay stack', () => {
  const from = app.indexOf('  const REWARD_DEST = {')
  const to = app.indexOf('  App._confirmRecordRewards = function(cardId, statementId) {')
  assert.ok(from > 0 && to > from)
  const sheet = app.slice(from, to)
  assert.doesNotMatch(sheet, /\p{Extended_Pictographic}|✓|✕/u, 'no emoji or symbol glyphs')
  let opened = null
  const nodes = {}
  const classes = new Set()
  const ctx = {
    App: { openDynamicSheet: (id, title, body) => { opened = { id, title, body } } },
    MTSafeRender: { jsArg: v => JSON.stringify(v) },
    MTIcons: { glyph: k => `[gl:${k}]` },
    esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    money: n => `฿${Number(n).toFixed(2)}`,
    thaiDate: iso => iso,
    today: () => '2026-12-04',
    document: {
      getElementById: id => nodes[id] || (id === 'v50-record-rewards-dlg' ? { remove () {}, classList: { add: c => classes.add(c), contains: c => classes.has(c) } } : null),
      querySelectorAll: () => [],
    },
  }
  vm.runInNewContext(`${sheet}\nthis.open = recordActualRewardsCalm`, ctx)
  ctx.open({ id: 'c1', name: 'KTC' }, { id: 's1', start: '2026-11-26', end: '2026-12-25' }, 76, 19.3, true, [{ id: 'w1', name: 'SCB', balance: 100 }])
  assert.equal(opened.id, 'v50-record-rewards-dlg')
  assert.equal(opened.title, 'บันทึกสิทธิประโยชน์ที่ได้จริง')
  for (const id of ['v50-actual-cashback', 'v50-actual-points', 'v50-actual-date', 'v50-income-wallet', 'v50-dest-value']) assert.ok(opened.body.includes(`id="${id}"`), id)
  assert.match(opened.body, /class="cm-banner reward-record-dup"/)
  assert.match(opened.body, /<input type="hidden" id="v50-dest-value" value="income">/)
  assert.match(opened.body, /data-dest="income" aria-pressed="true"[^>]*>รายรับ<\/button><button type="button" data-dest="statement_credit" aria-pressed="false"[^>]*>ลดหนี้บัตร<\/button><button type="button" data-dest="history_only" aria-pressed="false"[^>]*>เก็บประวัติ<\/button>/)
  assert.match(opened.body, /<button type="button" class="cm-btn reward-record-save" onclick="App\._confirmRecordRewards\("c1", "s1"\)">บันทึก<\/button>/)
  assert.ok(classes.has('reward-record-sheet'))
  // Points only, no other wallets: no destination block.
  ctx.open({ id: 'c1', name: 'KTC' }, { id: 's1', start: 'a', end: 'b' }, 76, 0, false, [])
  assert.doesNotMatch(opened.body, /v50-dest-value|reward-record-dup/)
  // _confirmRecordRewards reads the Calm destination, asks with a Calm dialog, closes via the overlay stack.
  const confirm = app.slice(to, app.indexOf('  App._forceRecordRewards = function', to))
  assert.match(confirm, /document\.querySelector\('input\[name="v50-dest"\]:checked'\)\?\.value \|\| document\.getElementById\('v50-dest-value'\)\?\.value \|\| 'history_only'/)
  assert.match(confirm, /App\.showConfirm\(\{\n\s*title: 'บันทึกซ้ำ\?',[\s\S]*?onConfirm: \(\) => App\._forceRecordRewards\(cardId, statementId\),/)
  assert.match(confirm, /closeRecordRewardsSheet\(\)/)
  assert.doesNotMatch(confirm, /getElementById\('v50-record-rewards-dlg'\)\?\.remove\(\)/)
  assert.match(app, /if \(document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons\) return recordActualRewardsCalm\(card, st, calcPoints, calcCashback, alreadyRecorded, otherWallets\)/)
})
