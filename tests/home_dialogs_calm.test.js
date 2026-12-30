const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Calm home dialogs: healthy-score breakdown and monthly summary (r213).
const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const start = app.indexOf('  // Calm Minimal (spec §3.9 dialog): score + one row per part, one button.')
const end = app.indexOf('  // แสดง popup รายละเอียด orphaned')
assert.ok(start > 0 && end > start, 'Calm home dialog helpers exist')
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

const parts = { liquidity: 100, savings: 0, debt: 77, discipline: 50, goals: 60, resilience: 100 }

test('health breakdown: score out of 100, level badge, meter, six icon rows, no emoji', () => {
  const html = load()._healthBreakdownCalmHtml({ total: 64.5, level: { label: 'ควรปรับ', tone: 'amber' }, components: parts })
  assert.match(html, /<b class="cm-num">65<\/b><span>จาก 100<\/span><span class="cm-badge amber">ควรปรับ<\/span>/)
  assert.match(html, /class="cm-meter hb-meter warn"[^>]*style="--v:65%"/)
  for (const k of ['cash', 'target', 'card', 'budget', 'invest', 'shield']) assert.match(html, new RegExp(`\\[tile:${k}\\]`))
  assert.match(html, /การออม<\/span>.*?<b class="hb-value is-expense">0<\/b>/s)
  assert.equal((html.match(/class="hb-row"/g) || []).length, 6)
  assert.doesNotMatch(html, EMOJI)
  assert.doesNotMatch(html, /Savings Rate|Debt Burden|style="font/)
})

test('health breakdown levels: good and risky', () => {
  const App = load()
  assert.match(App._healthBreakdownCalmHtml({ total: 82, level: { label: 'ดี', tone: 'income' }, components: parts }), /cm-badge income">ดี<.*cm-meter hb-meter ok/s)
  assert.match(App._healthBreakdownCalmHtml({ total: 12, level: { label: 'ต้องระวัง', tone: 'expense' }, components: parts }), /cm-badge expense">ต้องระวัง</)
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

test('wiring: the health score has one place, the reports; monthly summary uses the Calm body; dialog supports hideCancel', () => {
  assert.match(app, /App\.openHomeHealth = function \(\) \{ App\.setRptView\('health'\); App\.showPage\('reports'\) \}/)
  assert.match(app, /App\._reportViewExtensions\.health = \{[\s\S]{0,900}App\._healthBreakdownCalmHtml\(health\)/)
  assert.doesNotMatch(app, /home-health-sheet/)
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
