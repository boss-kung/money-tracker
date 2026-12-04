const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const app = read('app_v2.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const noEmoji = (part, label) => assert.doesNotMatch(part, /\p{Extended_Pictographic}/u, label)
const shared = slice(app, '  App._rptCalm = {', '\n  }\n')
const trend = slice(app, '  function renderTrendCalm(RC) {', '  App._reportViewExtensions.trend = {')
const trendRender = slice(app, '  App._reportViewExtensions.trend = {', 'const months6 = Calc.getMonths(6)')
const calendar = slice(app, '    const RC = App._rptCalm\n    if (RC?.on()) {', "    const hdrHtml = TH_DAYS.map(d => `<div class=\"spcal-hdr\">${d}</div>`).join('')")
const coach = slice(app, '    const CI = window.MTIcons\n    overlay.innerHTML = `', '    document.body.appendChild(overlay)\n    overlay.classList.add(\'open\')\n  }')
const card = slice(app, '  function insightCardCalmHtml(ins) {', '  // ── Dashboard: inject insight section')

test('trend and calendar share the Calm report helpers', () => {
  for (const key of ['on: isCalmReports', 'chart: rptChart', 'summary: rptSummary', 'section: rptSection', 'empty: rptEmpty', 'prevMonth: rptPrevMonth']) assert.ok(shared.includes(key), key)
  assert.match(trendRender, /if \(App\._rptCalm\?\.on\(\)\) \{ renderTrendCalm\(App\._rptCalm\); return \}/, 'legacy trend kept when the flag is off')
  assert.match(app, /selectedExtension\.render\(\)\n\s*rptCalmMountHead\(calmViews\)/, 'extension views get the Calm head')
  assert.match(app, /rptCalmSettle\(content\.querySelector\('\.rpt-hero'\)\?\.textContent \|\| ''\)/, 'Header B figure follows the extension hero')
})

test('trend: diverging category chart, then 6-month summary, then monthly list', () => {
  const chart = trend.indexOf('RC.chart(')
  const summary = trend.indexOf('RC.summary(')
  const section = trend.indexOf("RC.section('สรุปรายเดือน'")
  assert.ok(chart >= 0 && summary > chart && section > summary, 'chart → summary → breakdown')
  assert.match(trend, /class="rpt-diverge" role="img"/)
  assert.match(trend, /\.slice\(0, 6\)/, 'top six categories by change')
  assert.match(trend, /--w:\$\{Math\.max\(4, Math\.round\(Math\.abs\(e\.delta\) \/ maxAbs \* 100\)\)\}%/)
  assert.match(trend, /ขวา = ใช้มากขึ้น/, 'direction is explained in words, not colour alone')
  assert.match(trend, /\[\.\.\.data\]\.reverse\(\)/, 'newest month first')
  assert.match(trend, /'\\u2212'/, 'spec minus sign')
  noEmoji(trend, 'trend markup')
})

test('calendar: neutral heatmap whose days open the day sheet', () => {
  assert.match(calendar, /`l\$\{level\(dailySpend\[dk\] \|\| 0\)\}`/)
  assert.match(calendar, /isFuture\n\s*\? `<span class="\$\{cls\}">\$\{d\}<\/span>`\n\s*: `<button type="button" class="\$\{cls\}" onclick="App\.openDaySheet\('\$\{dateStr\}'\)"/, 'past days are buttons, future days are not')
  assert.match(calendar, /aria-label="\$\{d\} \$\{TH_MONTHS\[monthNo - 1\]\}/)
  assert.match(calendar, /class="cm-row rpt-day-row" role="button" tabindex="0" onclick="App\.openDaySheet\('\$\{month\}-\$\{dk\}'\)"/)
  assert.match(calendar, /RC\.chart\('ใช้จ่ายรายวัน', heat, '', legend\)\}\$\{RC\.summary\(/)
  noEmoji(calendar.replace("RC.empty('📅'", ''), 'calendar markup (the empty state maps its key to a tile)')
})

test('one Calm insight card serves home and the coach sheet', () => {
  for (const call of ['App.insightDismiss(', 'App.insightAct(', 'App.insightSnooze(']) assert.ok(card.includes(call), call)
  assert.match(card, /class="cm-card ins-card ins-card-calm severity-/)
  assert.match(card, /I\.tile\(SEV_TILE\[ins\.severity\] \|\| 'sparkle'/)
  noEmoji(card, 'Calm insight card')
  assert.doesNotMatch(app, /function insightCardHtml\(/, 'the wrapper is gone')
  assert.match(app, /insights\.slice\(0, 2\)\.map\(insightCardCalmHtml\)/, 'home uses the shared card')
})

test('AI Coach sheet: Calm header, primary card, other insights; actions kept', () => {
  assert.match(coach, /class="sheet reports-coach-sheet rpt-coach-sheet"/)
  assert.match(coach, /onclick="InsightEngine\.invalidate\(\);App\.closeReportsCoach\(\);App\.renderReports\(\)">วิเคราะห์ใหม่<\/button>/)
  assert.match(coach, /onclick="App\.closeReportsCoach\(\)" aria-label="ปิด">\$\{CI\.glyph\('x', 20\)\}/)
  assert.match(coach, /class="cm-card rpt-coach-primary severity-/)
  assert.match(coach, /App\.insightAct\(\$\{MTSafeRender\.jsArg\(primary\.id\)\}, this\.dataset\.insFn\)/)
  assert.match(coach, /insights\.slice\(1\)\.map\(insightCardCalmHtml\)/)
  assert.doesNotMatch(coach, /reports-coach-primary-kicker/, 'the legacy sheet is not built')
  noEmoji(coach, 'coach sheet')
  for (const name of ['x', 'chevR']) assert.ok(icons.names.glyphs.includes(name), name)
  for (const key of ['calendar', 'sparkle', 'warn', 'danger', 'success']) assert.ok(icons.has(key), key)
})

test('trend/calendar/coach CSS uses tokens only', () => {
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — Reports: trend, calendar, AI Coach sheet')
  assert.ok(start > 0)
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}(?![\w-])/)
  for (const line of block.split('\n').filter(l => /^\S.*\{/.test(l))) assert.match(line, /^\.ui-v2 /, line)
  assert.match(block, /\.rpt-heat-cell\.l5 \{ background: var\(--text\);/, 'heat uses neutral shades, no new colours')
  assert.match(block, /\.rpt-heat-cell\.is-today \{ outline: 2px solid var\(--primary\);/)
})
