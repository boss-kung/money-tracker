const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const app = read('app_v2.js')
const onboarding = read('onboarding.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const calmBlock = slice(app, '// ── Calm Minimal reports (spec §4.7)', '  App._reportViewExtensions ||= {}\n  App.renderReports = function() {')
const calmRender = slice(calmBlock, 'function renderReportsCalm(d) {', '\n  }\n')
const renderReports = slice(app, '  App.renderReports = function() {', '  App.setRptView = function(v) { S.rptView = v; App.renderReports() }')
const view = name => slice(calmRender, `view === '${name}'`, '} else if (view === ')

test('the reports render the Calm views only', () => {
  assert.ok(!/isCalmReports = \(\) => !!document/.test(calmBlock), 'no Calm check left')
  assert.match(renderReports, /if \(S\.rptView === 'networth'\) S\.rptView = 'assets'/, 'ความมั่งคั่ง folds into สินทรัพย์')
  assert.match(renderReports, /selectedExtension\.render\(\)\n\s*rptCalmMountHead\(reportViews\)\n\s*return/, 'extension views get the Calm head')
  assert.match(renderReports, /\n\s*renderReportsCalm\(\{[\s\S]*?\}\)\n\s*\}\s*$/, 'the screen ends in the Calm renderer')
  assert.ok(!renderReports.includes('${buildSummaryCard(\'รายรับ\''), 'legacy summary removed')
  assert.ok(!renderReports.includes('report-month-chips'), 'legacy chips removed')
})

test('head: large title, month seg, view seg; handlers unchanged', () => {
  assert.match(calmBlock, /<h1 class="cm-title">รายงาน<\/h1>/)
  assert.match(calmBlock, /class="cm-seg scroll rpt-month-seg"[\s\S]*?onclick="App\.setRptMonth\(\$\{MTSafeRender\.jsArg\(m\)\}\)"/)
  assert.match(calmBlock, /class="cm-seg scroll rpt-view-seg"[\s\S]*?onclick="App\.setRptView\(\$\{MTSafeRender\.jsArg\(v\)\}\)"/)
  assert.match(calmBlock, /const RPT_CURRENT_STATE = new Set\(\['assets', 'credit'\]\)/, 'no month seg where the view shows current balances')
  assert.match(calmBlock, /App\._headerB\?\.\('page-reports', \{ title: 'รายงาน', figure \}\)/)
  assert.match(onboarding, /calmHead\.insertAdjacentElement\('afterend', hint\)/, 'empty-reports hint sits under the head')
})

test('every built-in view is chart → summary → breakdown', () => {
  for (const name of ['assets', 'expense', 'income', 'cashflow', 'credit', 'budget']) {
    const part = name === 'budget' ? slice(calmRender, "view === 'budget'", 'const content = document.getElementById') : view(name)
    const chart = name === 'expense' ? part.indexOf('rptExpenseChart(') : part.indexOf('rptChart(')
    const summary = part.indexOf('rptSummary(')
    const breakdown = part.indexOf('rptSection(')
    assert.ok(chart >= 0 && summary > chart && breakdown > summary, `${name}: chart, summary, breakdown in order`)
  }
  assert.match(calmBlock, /title = 'รายจ่าย 6 เดือน'[\s\S]{0,1400}rptBars\(series\.map/, 'expense: 6-month bars stay the first look')
  assert.match(view('income'), /rptDonut\(slices/, 'income: donut')
  assert.match(view('cashflow'), /a: s\.income, b: s\.expense/, 'cashflow: paired bars')
  assert.match(view('credit'), /snapLine\(snapshotsSince\(6\), 'debt'/, 'credit: debt line')
  assert.match(calmRender, /ref: \[\{ x: 0, y: 0 \}, \{ x: d\.totalDays, y: d\.totalBudget \}\]/, 'budget: dashed budget-per-day line')
  assert.match(view('assets'), /App\._setNWRange\('\$\{v\}'\)/, 'assets keeps the net-worth range')
})

test('hooks and handlers keep working under the flag', () => {
  assert.match(calmRender, /const coach = typeof InsightEngine !== 'undefined' \? '<div class="cm-card ai-advisor-card rpt-coach"><\/div>'/, 'insights hook fills the coach strip')
  assert.match(calmRender, /class="cm-card rpt-list mt-category-forecast-card"/, 'forecast hook does not add a second card')
  assert.match(calmRender, /typeof FinanceIntelligence !== 'undefined' \? FinanceIntelligence\.forecasts/)
  assert.match(view('credit'), /onclick="App\.openCCDetail\(\$\{MTSafeRender\.jsArg\(row\.card\.id\)\}\)"/)
  assert.match(calmRender, /onclick="App\.openBudgetScreen\(\)">ตั้งงบประมาณ<\/button>/)
  const coachStrip = slice(app, "advisorCard.className = 'cm-card ai-advisor-card ai-coach-card rpt-coach'", 'return\n    }')
  assert.match(coachStrip, /data-reports-coach-trigger/)
  assert.match(coachStrip, /CI\.tile\(SEV_TILE\[primary\.severity\] \|\| 'sparkle'/)
  assert.match(calmRender, /key: `rpt-budget-total:\$\{month\}`/, 'budget total ring draws once per month')
  assert.match(calmRender, /class="cm-row rpt-budget-row">\$\{I\.tile/, 'budget rows are list rows with a ring')
})

test('no emoji in the Calm reports markup; icons exist', () => {
  const stripped = calmBlock.replace(/rptEmpty\('[^']*'/g, "rptEmpty('")
  assert.doesNotMatch(stripped.replace(/\\p\{Extended_Pictographic\}/g, ''), /\p{Extended_Pictographic}/u, 'only empty-state keys, which _emptyState maps to tiles')
  assert.match(calmRender, /'(?:\\u2212|\u2212)'/, 'spec minus sign')
  for (const key of ['cash', 'invest', 'gold', 'fcd', 'crypto', 'loan', 'card', 'store', 'budget', 'other']) assert.ok(icons.has(key), key)
  assert.ok(icons.names.glyphs.includes('chevR'))
})

test('Calm reports CSS uses tokens only and draws charts per spec §3.8', () => {
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — Reports')
  assert.ok(start > 0)
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}(?![\w-])/)
  for (const line of block.split('\n').filter(l => /^\S.*\{/.test(l))) assert.match(line, /^\.ui-v2 /, line)
  assert.match(block, /\.rpt-line-ref \{ stroke: var\(--muted-2\); stroke-width: 1\.5; stroke-dasharray: 4 4; \}/)
  assert.match(block, /\.rpt-bar-col\.is-active \.rpt-bar-a \{ background: var\(--text\); \}/)
  assert.match(block, /\.ui-v2 #page-reports > \.page-header \{ display: none !important; \}/)
})
