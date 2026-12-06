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

const noEmoji = (part, label) => assert.doesNotMatch(part, /\p{Extended_Pictographic}/u, label)
const calm = slice(app, 'function renderDashboardCalm(d) {', '  App.renderDashboard = function() {')
const dash = slice(app, '  App.renderDashboard = function() {', '// Sync offline indicator without full re-render')
const branch = slice(dash, 'const calmHtml = renderDashboardCalm({', 'window.MTBoot?.mark?.(\'app.renderDashboard.done\'')
const upcoming = slice(app, "const calmNeeds = container.querySelector('#home-needs')", "calmNeeds.hidden = !(list && list.querySelector('.home-need-row'))")
const privileges = slice(app, "block.className = 'dashboard-privilege-alerts home-privileges'", "(container.querySelector('.home-overview') || calmTop).insertAdjacentElement('afterend', block)")
const insights = slice(app, "section.className = 'ins-dashboard-section home-insights'", "(content.querySelector('.home-overview') || calmTop).insertAdjacentElement('afterend', section)")
const insightCard = slice(app, '  function insightCardCalmHtml(ins) {', '  // ── Dashboard: inject insight section')

test('the dashboard renders the Calm home only', () => {
  assert.ok(!/isCalmHome/.test(app), 'no Calm check left')
  assert.match(branch, /const calmTarget = document\.getElementById\('dashboard-content'\)\n\s*if \(calmTarget\) calmTarget\.innerHTML = calmHtml/)
  assert.match(branch, /App\._bindTxRows\?\.\('dashboard-content'\)/)
  assert.match(branch, /recurringDue: isCurrentMonth \? getOverdueRecurring\(\) : \[\]/)
  assert.ok(!dash.includes('<div class="mt-net-card" aria-label="สรุปการเงิน">'), 'legacy net card removed')
})

test('section order follows spec §4.1 and the hooks find their anchors', () => {
  const order = ['<section class="home-calm-top"', 'class="home-needs" id="home-needs"', '<section class="home-overview">', 'id="mt-summary-banner"', '<section class="home-budgets">', '<section class="home-recent">']
  let last = -1
  for (const mark of order) {
    const at = calm.indexOf(mark)
    assert.ok(at > last, `${mark} in order`)
    last = at
  }
  // insights (priority 30) and privileges (20) both land right after ภาพรวม
  assert.match(app, /\(container\.querySelector\('\.home-overview'\) \|\| calmTop\)\.insertAdjacentElement\('afterend', block\)/)
  assert.match(app, /\(content\.querySelector\('\.home-overview'\) \|\| calmTop\)\.insertAdjacentElement\('afterend', section\)/)
  assert.equal((app.match(/const netCard = document\.querySelector\('#dashboard-content \.home-calm-top'\)/g) || []).length, 1, 'phase-2 banner anchor')
  assert.match(onboarding, /\.home-calm-top/, 'checklist anchor')
})

test('hero, month switch, hide money and stats keep their handlers and hooks', () => {
  // The month only drives รายรับ/รายจ่าย, so its picker is a chip on that card.
  assert.match(calm, /<section class="home-month">[\s\S]*class="home-month-btn" onclick="App\.openDashMonthSheet\(\)"[\s\S]*class="cm-card cm-stats home-stats"/)
  assert.doesNotMatch(calm, /home-month-seg/, 'no month rail above the hero')
  assert.match(app, /App\.openDashMonthSheet = function\(\) \{[\s\S]*?App\.openActionSheet\(\{[\s\S]*?run: \(\) => App\.setDashMonth\(m\)/)
  // The hero is the one ink card: net worth, the change since last month, usable cash and debt.
  assert.match(calm, /<div class="home-net home-hero">/)
  assert.match(calm, /class="home-hero-debt" onclick="App\.showPage\('wallets'\);[^"]*wallet-anchor-credits/)
  assert.match(branch, /netDelta: Calc\.getNetWorthMonthDelta\?\.\(S\.netWorthSnapshots, dashboardNetWorth, getTODAY\(\)\)/)
  assert.match(calm, /const netDelta = d\.netDelta && !hide/, 'the change hides with the money')
  assert.match(calm, /onclick="App\.toggleHideMoney\(\)"/)
  assert.match(calm, /class="cm-hero home-net-value mt-net-value" data-val-key="dashboard-net-worth"/, 'digit roll + diff hooks')
  assert.match(calm, /data-val-key="dashboard-usable-cash"/)
  assert.match(calm, /id="mt-offline-dot"/)
  assert.match(calm, /n < 0 && !hide \? '−'/, 'spec minus sign')
  assert.match(calm, /<b class="cm-out">\$\{out\(d\.stats\.expense\)\}<\/b>/)
})

test('ต้องจัดการ rows keep pay, record and skip, and the dedup hook classes', () => {
  assert.match(calm, /onclick="event\.stopPropagation\(\);App\.openCCPay\(\$\{MTSafeRender\.jsArg\(card\.id\)\}\)">ชำระ<\/button>/)
  assert.match(calm, /class="cm-row home-need-row mt-recurring-alert"/)
  assert.match(calm, /class="cm-row-title mt-recurring-alert-name"/)
  assert.match(calm, /class="cm-btn sm home-need-pay" onclick="event\.stopPropagation\(\);App\.postRecurringNow\(\$\{MTSafeRender\.jsArg\(r\.id\)\}\)">บันทึก<\/button>/)
  assert.match(calm, /onclick="App\.openRecurringActions\(\$\{MTSafeRender\.jsArg\(r\.id\)\}\)"/, 'skip / snooze / pause stay one tap away')
  assert.doesNotMatch(calm, /home-need-actions/, 'one action per row, like the card and bill rows')
  assert.match(upcoming, /group\.className = 'dashboard-upcoming-alerts home-needs-group'/)
  assert.match(upcoming, /class="cm-row-title mt-alert-row-name"/, 'dedup reads bill names')
  assert.match(upcoming, /App\.quickPayUpcomingBill\(\$\{MTSafeRender\.jsArg\(bill\.id\)\}\)"[^>]*>จ่ายแล้ว/, 'a small bill pays in one tap; others open the form')
  assert.doesNotMatch(upcoming, /mt-alert-row[" ]/, 'no legacy tinted row class under the flag')
})

test('budgets keep the daily chip hook; insights keep dismiss, act and snooze', () => {
  assert.match(calm, /\$\{d\.dailyChip\(b\)\}/)
  assert.match(dash, /daily-budget-chip/, 'daily chip class (same budget progress as the budget screen)')
  assert.match(calm, /class="cm-meter \$\{tone\}" role="progressbar"/)
  assert.match(calm, /App\._dismissMonthlySummary\(/)
  assert.match(calm, /App\._showMonthlySummaryDetail\(/)
  assert.match(insights, /insights\.slice\(0, 2\)\.map\(insightCardCalmHtml\)/, 'home shows the shared Calm insight card')
  for (const call of ['App.insightDismiss(', 'App.insightAct(', 'App.insightSnooze(']) assert.ok(insightCard.includes(call), call)
  assert.match(insightCard, /class="cm-card ins-card ins-card-calm severity-/)
  assert.match(privileges, /App\.openPrivilegesScreen\('expiring'\)/)
})

test('no emoji in the Calm home markup and the icons it uses exist', () => {
  noEmoji(calm.replace("App._emptyState('📋'", ''), 'renderer (the empty state maps its key to a tile)')
  noEmoji(upcoming, 'upcoming bills')
  noEmoji(privileges, 'privileges')
  noEmoji(insights, 'insights')
  noEmoji(insightCard, 'insight card')
  for (const name of ['sparkle', 'bell', 'eye', 'eyeOff', 'chevR', 'bolt', 'wallet', 'cal', 'x']) assert.ok(icons.names.glyphs.includes(name), name)
  for (const key of ['card', 'recurring', 'warn', 'summary', 'budget', 'cash', 'invest', 'crypto', 'privilege', 'danger', 'sparkle', 'success', 'review']) assert.ok(icons.has(key), key)
})

test('Calm home CSS uses tokens only and right-aligns wrapped pay buttons', () => {
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — Home')
  assert.ok(start > 0)
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}(?![\w-])/)
  for (const line of block.split('\n').filter(l => /^\S.*\{/.test(l))) assert.match(line, /^\.ui-v2 /, line)
  assert.match(block, /\.ui-v2 \.home-need-row \.home-need-pay \{ flex: none; margin-left: auto; \}/)
})

test('net worth change compares with the last snapshot of the previous month only', () => {
  const Calc = require('../calculations.js')
  const snaps = [{ date: '2026-10-31', net: 100 }, { date: '2026-11-03', net: 150 }, { date: '2026-11-30', net: 200 }, { date: '2026-12-02', net: 260 }]
  assert.deepEqual(Calc.getNetWorthMonthDelta(snaps, 250.5, '2026-12-04'), { delta: 50.5, since: '2026-11-30' })
  assert.deepEqual(Calc.getNetWorthMonthDelta(snaps, 180, '2026-12-04'), { delta: -20, since: '2026-11-30' })
  assert.equal(Calc.getNetWorthMonthDelta([{ date: '2026-10-31', net: 100 }], 120, '2026-12-04'), null, 'an older baseline is not "last month"')
  assert.equal(Calc.getNetWorthMonthDelta([], 120, '2026-12-04'), null)
  assert.deepEqual(Calc.getNetWorthMonthDelta([{ date: '2025-12-31', netWorth: 10 }], 15, '2026-01-10'), { delta: 5, since: '2025-12-31' }, 'January looks back to December')
})

test('home: pull the net-worth card down to sync, from the top only', () => {
  const app = read('app_v2.js')
  assert.match(app, /<div class="home-ptr" aria-live="polite">/)
  const vm = require('node:vm')
  const fn = app.match(/App\._homePullDistance = (dy => [^\n]+)/)[1]
  const dist = vm.runInNewContext(`(${fn.replace('PULL_MAX', '90')})`)
  assert.equal(dist(0), 0)
  assert.equal(dist(-30), 0)
  assert.ok(dist(80) >= 36 && dist(80) < 48, 'a short pull is not enough')
  assert.ok(dist(120) >= 48, 'a longer pull is ready')
  assert.ok(dist(2000) <= 90, 'the stretch is damped')
  assert.match(app, /if \(!hero \|\| scrollTopOf\(hero\) > 0\) return/)
  assert.match(app, /target\.closest\('button, a, input, select, textarea'\)/)
  assert.match(app, /A\.syncNow\(\{ direction: st\.dirty \? 'push' : 'pull', silent: true \}\)/)
  assert.match(app, /toast\(failed \? 'ซิงก์ไม่สำเร็จ ลองอีกครั้ง' : 'ข้อมูลล่าสุดแล้ว', failed \? 'error' : 'success'\)/)
})

test('home: ต้องจัดการ rows tick off when paid or recorded, then fold away', () => {
  const app = read('app_v2.js')
  const css = read('ui_v2.css')
  assert.match(app, /App\.closeUpcomingDialog\(\)\n\s*App\._markNeedDone\?\.\(bill\.id\)/)
  assert.match(app, /App\._markNeedDone\?\.\(id\)\n/)
  assert.match(app, /App\._markNeedDone\?\.\(card\.id\)/)
  assert.match(app, /if \(needWasDone\(r\.key\)\) \{[\s\S]{0,80}ghost\.classList\.add\('is-done'\)/)
  assert.match(app, /setTimeout\(resolve, NEED_DONE_HOLD\)/)
  assert.match(css, /\.ui-v2 \.home-need-row \{ flex-wrap: nowrap; height: 70px;/)
  assert.match(css, /\.ui-v2 \.home-need-row\.is-done \.cm-row-title \{ color: var\(--muted-2\); text-decoration: line-through;/)
  assert.match(app, /<div class="cm-row-sub">\$\{tone \? `<span class="cm-badge \$\{tone\}">/, 'the badge comes first so the ellipsis never hides it')
  const motion = css.slice(css.indexOf('Calm Minimal — Motion components'))
  const reduced = motion.slice(motion.indexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(reduced.slice(0, 600), /\.home-need-check > span/)
  assert.match(reduced.slice(0, 600), /\.home-ptr \{ transition: none; \}/)
})

test('small bills: one tap pays with a 5-second undo; recurring บันทึก gets the same undo', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')
  assert.match(src, /const SMALL_BILL_MAX = 5000/)
  assert.match(src, /return !!bill && bill\.status !== 'paid' && amount > 0 && amount <= SMALL_BILL_MAX && !!walletById\(bill\.walletId\)/)
  assert.match(src, /if \(!App\._isSmallBill\(bill\)\) return App\.openUpcomingBillPayment\(billId\)/, 'a big bill or one without a wallet opens the form')
  assert.match(src, /App\.confirmUpcomingBillPayment = function\(billId\) \{[\s\S]*?const done = recordUpcomingBillPayment\(bill, \{/, 'the form and the tap share one recorder')
  const quick = src.slice(src.indexOf('App.quickPayUpcomingBill = function'), src.indexOf('App._rollbackUpcomingBillPayment = function'))
  assert.match(quick, /App\._withUndo\(`จ่าย “\$\{bill\.title \|\| 'บิล'\}” \$\{money\(done\.tx\.amount\)\} แล้ว`/)
  assert.match(quick, /const live = \(S\.upcomingBills \|\| \[\]\)\.find\(b => b\.id === billId\)/, 'undo finds the bill again by id')
  assert.match(src, /onclick="event\.stopPropagation\(\);App\.quickPayUpcomingBill\(\$\{MTSafeRender\.jsArg\(bill\.id\)\}\)"/)
  assert.match(src, /App\._withUndo\(`บันทึก “\$\{r\.name \|\| 'รายการประจำ'\}” แล้ว`, \(\) => \{\n\s*S\.transactions = \(S\.transactions \|\| \[\]\)\.filter\(row => row\.id !== tx\.id\)\n\s*Object\.assign\(r, previousRec\)/)
  assert.match(src, /App\._unmarkNeedDone = function \(id\)/)
})
