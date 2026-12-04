const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Calm home dialogs: healthy-score breakdown and monthly summary (r213).
const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const start = app.indexOf('  // Calm Minimal (spec §3.9 dialog): score + three metric rows, one button.')
const end = app.indexOf('  App._showHealthyBreakdown = function() {')
assert.ok(start > 0 && end > start, 'Calm home dialog helpers exist before _showHealthyBreakdown')
const EMOJI = /\p{Extended_Pictographic}/u

function load () {
  const App = {}
  const ctx = {
    App, document: { documentElement: { classList: { contains: () => true } } },
    window: { MTIcons: { tile: k => `[tile:${k}]` } },
    MTIcons: { tile: k => `[tile:${k}]` },
    MTSafeRender: { escapeHtml: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;') },
    moneyFmt: n => `฿${Number(n).toLocaleString('en-US')}`,
  }
  vm.runInNewContext(app.slice(start, end), ctx)
  return App
}

test('healthy breakdown: big score, level badge, meter, three icon rows, no emoji', () => {
  const html = load()._healthyBreakdownCalmHtml({ raw: 43.2, savingsScore: 0, debtScore: 77, bufferScore: 100, savingsRate: -0.1 })
  assert.match(html, /<b class="cm-num">43<\/b><span>จาก 100<\/span><span class="cm-badge amber">ควรปรับ<\/span>/)
  assert.match(html, /class="cm-meter hb-meter warn"[^>]*style="--v:43%"/)
  for (const k of ['target', 'card', 'shield']) assert.match(html, new RegExp(`\\[tile:${k}\\]`))
  assert.match(html, /อัตราออม<\/span><span class="hb-sub">รายจ่ายมากกว่ารายรับ · เกณฑ์ดี ≥ 20% · น้ำหนัก 50%<\/span><\/span><b class="hb-value is-expense">0%<\/b>/)
  assert.match(html, /<b class="hb-value is-income">100%<\/b>/)
  assert.doesNotMatch(html, EMOJI)
  assert.doesNotMatch(html, /Savings Rate|Debt Burden|style="font/)
})

test('healthy breakdown levels: good and risky', () => {
  const App = load()
  assert.match(App._healthyBreakdownCalmHtml({ raw: 82, savingsScore: 100, debtScore: 60, bufferScore: 50, savingsRate: 0.3 }), /cm-badge income">ดี<.*cm-meter hb-meter ok/s)
  assert.match(App._healthyBreakdownCalmHtml({ raw: 12, savingsScore: 0, debtScore: 20, bufferScore: 10, savingsRate: 0 }), /cm-badge expense">ต้องระวัง</)
})

test('monthly summary: stat row, lines, top categories without icons, over-budget badge', () => {
  const html = load()._monthlySummaryCalmHtml({
    stats: { income: 65000, expense: 14950, net: 50050, savingsRate: 77 },
    catBreakdown: [{ label: 'ที่พัก', amount: 9400, icon: '🏨' }, { label: 'ค่าบริการ', amount: 3230 }],
    overBudget: 2, vsExpense: { up: false, pct: 12 },
  })
  assert.match(html, /<span class="cm-stat-label">รายรับ<\/span><b class="cm-num is-income">฿65,000<\/b>/)
  assert.match(html, /<span class="ms-vs is-income">ลด 12% จากเดือนก่อน<\/span>/)
  assert.match(html, /<span>คงเหลือ<\/span><b class="">฿50,050<\/b>/)
  assert.match(html, /<span>อัตราออม<\/span><b class="">77%<\/b>/)
  assert.match(html, /<span>ที่พัก<\/span><b class="">฿9,400<\/b>/)
  assert.match(html, /cm-badge expense ms-over">เกินงบ 2 หมวด/)
  assert.doesNotMatch(html, EMOJI)
})

test('monthly summary deficit and empty categories', () => {
  const html = load()._monthlySummaryCalmHtml({ stats: { income: 1000, expense: 3000, net: -2000 }, catBreakdown: [], overBudget: 0, vsExpense: null })
  assert.match(html, /<span>ขาดดุล<\/span><b class="is-expense">฿2,000<\/b>/)
  assert.match(html, /<span>อัตราออม<\/span><b class="">ขาดดุล<\/b>/)
  assert.match(html, /ไม่มีรายจ่าย/)
  assert.doesNotMatch(html, /ms-over|ms-vs/)
})

test('wiring: Calm healthy dialog has one action; monthly summary uses the Calm body; dialog supports hideCancel', () => {
  assert.match(app, /title: 'สุขภาพการเงิน', bodyHtml: true, body: App\._healthyBreakdownCalmHtml\(b\), confirmLabel: 'เข้าใจแล้ว', hideCancel: true/)
  assert.match(app, /body: calmBody,\n/)
  assert.doesNotMatch(app, /body: calmBody \|\|/, 'no legacy fallback body')
  assert.match(app, /\$\{hideCancel \? '' : `<button type="button" class="cm-btn ghost v23-cancel-btn">/)
  assert.match(app, /if \(cancelBtn\) cancelBtn\.onclick/)
})

test('CSS: home dialog rules are scoped and use tokens only', () => {
  const block = css.slice(css.indexOf('Calm Minimal — Home dialogs'))
  const rules = block.split('\n').filter(l => l.startsWith('.ui-v2'))
  assert.ok(rules.length > 15)
  for (const r of rules) assert.doesNotMatch(r, /#[0-9a-f]{3,8}\b/i, r)
})
