const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// r273: three report groups; every view within two taps; Back leaves a detail first.
const app = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')
const icons = require('../icons_v2.js')
const cut = (a, b) => { const i = app.indexOf(a); assert.ok(i > 0, a); const j = app.indexOf(b, i); assert.ok(j > i, b); return app.slice(i, j) }
const VIEWS = [['assets', 'สินทรัพย์'], ['expense', 'ใช้จ่าย'], ['income', 'รายรับ'], ['cashflow', 'กระแสเงินสด'], ['credit', 'บัตร/หนี้'], ['budget', 'งบประมาณ'], ['trend', 'แนวโน้ม'], ['calendar', 'ปฏิทิน'], ['health', 'สุขภาพ']]

function reports () {
  const layers = []
  const box = { scrollTop: 0 }
  const S = { rptView: 'expense', rptMonth: '2026-12', page: 'reports' }
  const App = { _avatarSlot: () => '<i></i>', _backLayers: { push: () => layers.push(1), pop: () => layers.pop() }, renderReports () { box.scrollTop = 0 } }
  const ctx = vm.createContext({ App, S, window: { MTIcons: icons }, esc: v => String(v), MTSafeRender: { jsArg: v => `'${v}'` }, Calc: { getMonths: () => ['2026-12'], monthLabel: m => m }, document: { getElementById: () => box } })
  vm.runInContext(`{ const RPT_CURRENT_STATE = new Set(['assets', 'credit', 'health'])
    const rptSection = (t, b) => t + b
    ${cut('  const RPT_GROUPS = [', '  function rptCalmSettle(figure) {')}
    ${cut('  App.setRptView = function(v) {', '  App.setRptMonth = function(m) {')}
    App.head = rptCalmHead; App.drill = rptDrill }`, ctx)
  return { App, S, layers, box }
}
const targets = html => [...html.matchAll(/data-view="([a-z]+)"/g)].map(m => m[1])

test('every view is reachable in two taps: a group, then one of its rows', () => {
  const { App } = reports()
  const groups = targets(App.head(VIEWS))
  assert.deepEqual(groups, ['expense', 'assets', 'health'])
  const seen = groups.flatMap(g => { App.setRptView(g); return [g, ...targets(App.drill(VIEWS))] })
  assert.deepEqual([...seen].sort(), VIEWS.map(([v]) => v).sort(), 'each view once, none missing')
})

test('a new extension view still gets a row', () => {
  const { App } = reports()
  assert.ok(targets(App.drill([...VIEWS, ['extra', 'ใหม่']])).includes('extra'))
})

test('a detail names itself, keeps its group lit and has a way back', () => {
  const { App, S } = reports()
  App.setRptView('credit')
  const html = App.head(VIEWS)
  assert.match(html, /<h1 class="cm-title">บัตร\/หนี้<\/h1>/)
  assert.match(html, /aria-label="กลับไปสินทรัพย์" onclick="App\.closeReportDetail\(\)"/)
  assert.match(html, /data-view="assets" aria-pressed="true"/)
  assert.doesNotMatch(html, /rpt-month-seg/, 'current balances have no month')
  App.closeReportDetail()
  assert.equal(S.rptView, 'assets')
  assert.match(App.head(VIEWS), /<h1 class="cm-title">รายงาน<\/h1>/)
})

test('one Back layer per open detail, whatever closes it', () => {
  const { App, S, layers } = reports()
  App.setRptView('income'); assert.equal(layers.length, 1)
  App.setRptView('cashflow'); assert.equal(layers.length, 1, 'detail to detail stays one deep')
  App.setRptView('health'); assert.equal(layers.length, 0)
  App.setRptView('trend')
  App._trackReportDetail('more'); assert.equal(layers.length, 1, 'settings open on top of it')
  App._trackReportDetail('wallets'); assert.equal(layers.length, 0)
  App._trackReportDetail('reports'); assert.equal(layers.length, 1)
  S.page = 'dashboard'
  App._trackReportDetail(); assert.equal(layers.length, 0)
  App.setRptView('budget'); assert.equal(layers.length, 0, 'a link from home adds its layer when the page opens')
})

test('Back returns to the row that was tapped; another group starts at the top', () => {
  const { App, box } = reports()
  box.scrollTop = 420
  App.setRptView('calendar'); assert.equal(box.scrollTop, 0)
  App.closeReportDetail(); assert.equal(box.scrollTop, 420)
  App.setRptView('assets'); assert.equal(box.scrollTop, 0)
})

test('health: the lowest part under 70 is named with a screen that exists', () => {
  const ctx = vm.createContext({ MTIcons: icons })
  vm.runInContext(`{ ${cut('  const HEALTH_FIX = {', '  App._reportViewExtensions ||= {}')}; this.weak = healthWeakestHtml; this.fix = HEALTH_FIX }`, ctx)
  const all = { liquidity: 100, savings: 90, debt: 80, discipline: 75, goals: 100, resilience: 70 }
  assert.equal(ctx.weak({ components: all }), '')
  assert.match(ctx.weak({ components: { ...all, debt: 18.6 } }), /setRptView\('credit'\)[\s\S]*คะแนนต่ำสุดคือภาระหนี้ 19\/100/)
  const engine = fs.readFileSync(path.join(__dirname, '..', 'finance_intelligence.js'), 'utf8')
  for (const key of Object.keys(ctx.fix)) assert.match(engine, new RegExp(`\\b${key}\\b`), key)
})
