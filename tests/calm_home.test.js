const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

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
const upcoming = slice(app, '    // Bills join the "ต้องจัดการ" list', '    App._arrangeHomeNeeds?.()')
const privileges = slice(app, '  function injectDashboardPrivilegeAlerts() {', "MTScreenHooks.register('dashboard', 'privileges.alerts'")
const insights = slice(app, '  // ── Home: insights sit behind', '  // Snooze choices')
const insightCard = slice(app, '  function insightCardCalmHtml(ins) {', '  // ── Home: insights sit behind')
const helpers = slice(app, "  const homeLink = (cls, title", '  // ต้องจัดการ: most urgent first')

// Runs the real renderer with stand-ins for formatting only.
function home (over = {}) {
  const S = { settings: {}, transactions: [], categories: {}, ...over.S }
  const App = { _txRow: t => `<div class="tx-row">${t.id}</div>`, _emptyState: () => 'EMPTY', _avatarSlot: () => '<i class="avatar"></i>' }
  const d = { dm: '2026-12', greet: 'สวัสดี', netWorth: 900, usable: { net: 700, creditDebt: 200, upcomingReserved: 100 }, hasWallet: true, stats: { income: 10, expense: 5 }, incomeSub: '', expenseSub: '', alertCards: [], recurringDue: [], health: { total: 71, level: { label: 'ดี' } }, debtTotal: 300, netDelta: null, summary: null, budgets: [], dailyChip: () => '', recent: [{ id: 't1' }], ...over.d }
  const esc = v => String(v).replace(/</g, '&lt;')
  const ctx = vm.createContext({ App, S, d, window: { MTIcons: icons }, Date, FMT: n => S.settings.hideMoney ? '฿***' : `฿${n}`, ESC: esc, mlabel: m => m, MTSafeRender: { jsArg: v => `'${v}'` }, getTODAY: () => '2026-12-30', getTHISMONTH: () => '2026-12', Calc: { monthLabel: m => m } })
  return vm.runInContext(`${helpers}\n${calm.replace(/\n  App\.renderDashboard = $/, '')}\nrenderDashboardCalm(d)`, ctx)
}

test('the dashboard renders the Calm home only', () => {
  assert.ok(!/isCalmHome/.test(app), 'no Calm check left')
  assert.match(branch, /const calmTarget = document\.getElementById\('dashboard-content'\)\n\s*if \(calmTarget\) calmTarget\.innerHTML = calmHtml/)
  assert.match(branch, /App\._bindTxRows\?\.\('dashboard-content'\)/)
  assert.match(branch, /recurringDue: isCurrentMonth \? getOverdueRecurring\(\) : \[\]/)
  assert.ok(!dash.includes('<div class="mt-net-card" aria-label="สรุปการเงิน">'), 'legacy net card removed')
})

test('four sections in order, and the hooks find their anchors', () => {
  const html = home()
  const order = ['home-calm-top', 'home-hero', 'home-tiles', 'id="home-needs"', 'class="home-month"', 'class="home-recent"']
  assert.deepEqual([...order].sort((a, b) => html.indexOf(a) - html.indexOf(b)), order)
  assert.equal((html.match(/<h3>/g) || []).length, 3, 'ต้องจัดการ, the month, ล่าสุด')
  assert.doesNotMatch(html, /ภาพรวม|home-overview|home-budgets/)
  assert.equal((app.match(/const netCard = document\.querySelector\('#dashboard-content \.home-calm-top'\)/g) || []).length, 1, 'phase-2 banner anchor')
  assert.match(onboarding, /\.home-calm-top/, 'checklist anchor')
})

test('no wallet yet: only the hero, so the setup card is the next thing', () => {
  const html = home({ d: { hasWallet: false, usable: { net: 0, creditDebt: 0, upcomingReserved: 0 } } })
  assert.match(html, /เพิ่มกระเป๋าแรกเพื่อเริ่มคำนวณ/)
  assert.doesNotMatch(html, /home-tiles|home-month|home-recent/)
})

test('the hero is เงินพร้อมใช้ with what is set aside, and opens its formula', () => {
  const html = home()
  assert.match(html, /class="cm-hero home-net-value mt-net-value" data-val-key="dashboard-usable-cash">฿700</)
  assert.match(html, /กันไว้ บัตร ฿200 · บิล ฿100/)
  assert.deepEqual([...html.matchAll(/<i class="is-(\w+)" style="--v:(\d+)"/g)].map(m => [m[1], m[2]]), [['free', '700'], ['card', '200'], ['bill', '100']])
  assert.match(html, /class="home-usable" onclick="App\.openUsableMoneySheet\(\)"/)
  const short = home({ d: { usable: { net: -50, creditDebt: 200, upcomingReserved: 0 } } })
  assert.match(short, />−฿50</)
  assert.doesNotMatch(short, /is-free/)
  assert.match(home({ d: { usable: { net: 700, creditDebt: 0, upcomingReserved: 0 } } }), /ไม่มีบัตรหรือบิลที่ต้องกันเงินไว้/)
  assert.doesNotMatch(home({ S: { settings: { hideMoney: true } }, d: { netDelta: { delta: 5 } } }), /฿\d|สิ้นเดือนก่อน/, 'hidden money stays hidden')
  // The tiles keep net worth (with its change) and debt one tap away.
  assert.match(home({ d: { netDelta: { delta: -5 } } }), /data-val-key="dashboard-net-worth">฿900<\/b><span class="home-net-delta down"><b>.*฿5<\/b>จากสิ้นเดือนก่อน/)
  assert.match(html, /home-hero-debt" onclick="App\.showPage\('wallets'\);[^"]*wallet-anchor-credits/)
  assert.match(html, /onclick="App\.toggleHideMoney\(\)"/)
  assert.match(calm, /id="mt-offline-dot"/)
})

test('the formula sheet adds up to the hero figure', () => {
  const src = slice(app, '  App.openUsableMoneySheet = function () {', '\n  function renderDashboardCalm(d) {')
  let body = ''
  const App = { openDynamicSheet: (id, title, html) => { body = html } }
  const S = { settings: {}, wallets: [{ type: 'credit' }, { type: 'credit', hiddenFromWalletList: true }] }
  vm.runInNewContext(`${src}\nApp.openUsableMoneySheet()`, { App, S, FMT: n => `฿${n}`, window: { MTIcons: icons }, Calc: { getUsableMoney: () => ({ liquid: 1000, creditDebt: 200, upcomingReserved: 100, net: 700 }), getPendingUpcomingBills: () => [1, 2] } })
  for (const part of ['>฿700<', '>฿1000<', '>−฿200<', '>−฿100<', 'ของ 1 ใบ', '2 รายการที่รอจ่าย']) assert.ok(body.includes(part), part)
})

test('the month card: picker, one budget line, health and last month', () => {
  const b = (label, spent, monthlyLimit) => ({ label, spent, monthlyLimit, pct: spent / monthlyLimit * 100, over: spent > monthlyLimit })
  const line = budgets => home({ d: { budgets } }).match(/home-budget[^"]*".*?cm-row-title">(.*?)<.*?cm-row-sub">(.*?)<\/span>/)?.slice(1)
  assert.deepEqual(line([b('ช้อป', 150, 100), b('บันเทิง', 120, 100), b('กาแฟ', 101, 100), b('บ้าน', 10, 100)]), ['เกินงบ 3 หมวด', 'ช้อป ฿50 · บันเทิง ฿20 · อีก 1'])
  assert.deepEqual(line([b('กาแฟ', 90, 100), b('บ้าน', 10, 100)]), ['ใกล้เต็มงบ 1 หมวด', 'กาแฟ เหลือ ฿10 '])
  assert.deepEqual(line([b('บ้าน', 10, 100), b('กาแฟ', 20, 100)]), ['อยู่ในงบทุกหมวด', 'เหลือ ฿170 จาก 2 หมวด'])
  assert.equal(line([]), undefined)
  assert.match(home(), /class="home-month-btn" onclick="App\.openDashMonthSheet\(\)"/)
  assert.match(home(), /App\.openHomeHealth\(\)"><span class="cm-row-main"><span class="cm-row-title">สุขภาพการเงิน 71\/100/)
  assert.doesNotMatch(home({ d: { health: null } }), /สุขภาพการเงิน/)
  assert.match(home({ d: { summary: { lastMonth: '2026-11', stats: { income: 9, expense: 4 } } } }), /id="mt-summary-banner" onclick="App\._showMonthlySummaryDetail\('2026-11'\);App\._dismissMonthlySummary\('2026-11'\)"/)
  assert.match(app, /App\.openDashMonthSheet = function\(\) \{[\s\S]*?App\.openActionSheet\(\{[\s\S]*?run: \(\) => App\.setDashMonth\(m\)/)
  assert.match(branch, /netDelta: Calc\.getNetWorthMonthDelta\?\.\(S\.netWorthSnapshots, dashboardNetWorth, getTODAY\(\)\)/)
})

test('ต้องจัดการ: most urgent first, three shown, the rest one tap away', () => {
  const fn = slice(app, '  const HOME_NEEDS_SHOWN = 3', '  // Where the hero figure comes from')
  const row = (name, due, kind = '') => ({ dataset: { due: String(due) }, name, kind, hidden: false, gone: false, closest: () => null, remove () { this.gone = true }, querySelector: () => ({ textContent: name }) })
  let rows = [row('KTC', 4), row('ค่าเช่า', -1, 'rec'), row('เน็ต', 0, 'rec'), row('เน็ต', 0, 'bill'), row('คูปอง', 9999), row('UOB', -20)]
  const list = {
    querySelectorAll: sel => rows.filter(r => !r.gone && (sel.includes('home-bill-row') ? r.kind === 'bill' : sel.includes('recurring') ? r.kind === 'rec' : true)).map(r => sel.includes('alert-row-name') ? { textContent: r.name } : r),
    appendChild: el => { rows = [...rows.filter(r => r !== el), el] },
  }
  const more = { hidden: true, setAttribute () {} }
  const needs = { hidden: true, querySelector: sel => (sel === '.home-needs-list' ? list : more) }
  const App = {}, S = {}
  vm.runInNewContext(fn, { App, S, document: { querySelector: () => needs } })
  App._arrangeHomeNeeds()
  const live = () => rows.filter(r => !r.gone)
  assert.deepEqual(live().map(r => r.name), ['UOB', 'ค่าเช่า', 'เน็ต', 'KTC', 'คูปอง'])
  assert.equal(live()[2].kind, 'bill', 'a recurring row with the same name as a bill is dropped')
  assert.deepEqual(live().map(r => r.hidden), [false, false, false, true, true])
  assert.deepEqual([needs.hidden, more.hidden, more.textContent], [false, false, 'ดูทั้งหมด 5'])
  App.toggleHomeNeeds()
  assert.ok(live().every(r => !r.hidden))
  assert.equal(more.textContent, 'แสดงน้อยลง')
})

test('ต้องจัดการ rows keep pay, record and skip, and the dedup hook classes', () => {
  assert.match(calm, /onclick="event\.stopPropagation\(\);App\.openCCPay\(\$\{MTSafeRender\.jsArg\(card\.id\)\}\)">ชำระ<\/button>/)
  assert.match(calm, /class="cm-row home-need-row mt-recurring-alert"/)
  assert.match(calm, /class="cm-row-title mt-recurring-alert-name"/)
  assert.match(calm, /class="cm-btn sm home-need-pay" onclick="event\.stopPropagation\(\);App\.postRecurringNow\(\$\{MTSafeRender\.jsArg\(r\.id\)\}\)">บันทึก<\/button>/)
  assert.match(calm, /onclick="App\.openRecurringActions\(\$\{MTSafeRender\.jsArg\(r\.id\)\}\)"/, 'skip / snooze / pause stay one tap away')
  assert.doesNotMatch(calm, /home-need-actions/, 'one action per row, like the card and bill rows')
  assert.match(upcoming, /class="cm-row home-need-row home-bill-row"/)
  assert.match(upcoming, /class="cm-row-title mt-alert-row-name"/, 'dedup reads bill names')
  assert.match(upcoming, /App\.payUpcomingBillFromHome\(\$\{MTSafeRender\.jsArg\(bill\.id\)\}, this\)">จ่าย<\/button>/, 'one tap pays a complete bill, with undo (P1-12)')
  assert.doesNotMatch(upcoming, /mt-alert-row[" ]/, 'no legacy tinted row class under the flag')
})

test('insights keep dismiss, act and snooze; privileges join ต้องจัดการ', () => {
  assert.match(helpers, /\$\{d\.dailyChip\(b\)\}/)
  assert.match(dash, /daily-budget-chip/, 'daily chip class (same budget progress as the budget screen)')
  assert.match(calm, /App\._dismissMonthlySummary\(/)
  assert.match(calm, /App\._showMonthlySummaryDetail\(/)
  assert.match(insights, /list\.map\(insightCardCalmHtml\)/, 'the health sheet shows the shared Calm insight card')
  for (const call of ['App.insightDismiss(', 'App.insightAct(', 'App.openInsightSnooze(']) assert.ok(insightCard.includes(call), call)
  assert.match(insightCard, /class="cm-card ins-card ins-card-calm severity-/)
  assert.match(privileges, /App\.openPrivilegesScreen\('expiring'\)/)
})

test('no emoji in the Calm home markup and the icons it uses exist', () => {
  noEmoji(calm.replace("App._emptyState('📋'", ''), 'renderer (the empty state maps its key to a tile)')
  noEmoji(helpers, 'month card helpers')
  noEmoji(upcoming, 'upcoming bills')
  noEmoji(privileges, 'privileges')
  noEmoji(insights, 'insights')
  noEmoji(insightCard, 'insight card')
  for (const name of ['sparkle', 'bell', 'eye', 'eyeOff', 'chevR', 'chevD', 'info', 'up', 'down', 'x']) assert.ok(icons.names.glyphs.includes(name), name)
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
  // C-27: "up to date" needs a sync that reached the cloud; a failure says so once.
  assert.match(app, /if \(synced === false\) toast\(/)
  assert.match(app, /App\.refreshMarketPrices\?\.\(\{ silent: true \}\)/)
})

test('home: ต้องจัดการ rows tick off when paid or recorded, then fold away', () => {
  const app = read('app_v2.js')
  const css = read('ui_v2.css')
  assert.match(app, /App\.closeUpcomingDialog\(\)\n\s*if \(!stillOwed\) App\._markNeedDone\?\.\(bill\.id\)/, 'a partial payment keeps the bill on the list')
  assert.match(app, /App\._markNeedDone\?\.\(id\)\n/)
  assert.match(app, /App\._markNeedDone\?\.\(card\.id\)/)
  assert.match(app, /if \(needWasDone\(r\.key\)\) \{[\s\S]{0,80}ghost\.classList\.add\('is-done'\)/)
  assert.match(app, /setTimeout\(resolve, NEED_DONE_HOLD\)/)
  assert.match(css, /\.ui-v2 \.home-need-row \{ flex-wrap: nowrap; min-height: 70px;/, 'grows at 130% text instead of clipping (P2-1)')
  assert.match(css, /\.ui-v2 \.home-need-row\.is-done \.cm-row-title \{ color: var\(--muted-2\); text-decoration: line-through;/)
  assert.match(app, /<div class="cm-row-sub">\$\{tone \? `<span class="cm-badge \$\{tone\}">/, 'the badge comes first so the ellipsis never hides it')
  const reduced = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(reduced, /\.home-need-check > span/)
  assert.match(reduced, /\.home-ptr \{ transition: none; \}/)
})

test('complete bills: one tap pays with a 5-second undo; recurring บันทึก gets the same undo', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')
  assert.match(src, /App\._canQuickPayBill = function\(bill\)/)
  assert.match(src, /if \(!App\._canQuickPayBill\(bill\)\) return App\.openUpcomingBillPayment\(billId\)/, 'an incomplete bill opens the form')
  assert.match(src, /App\.confirmUpcomingBillPayment = function\(billId\) \{[\s\S]*?const result = recordUpcomingBillPayment\(bill, \{/, 'the form and the tap share one recorder')
  const quick = src.slice(src.indexOf('App.payUpcomingBillFromHome = function'), src.indexOf('App._rollbackUpcomingBillPayment = function'))
  assert.match(quick, /App\._withUndo\(`จ่าย\$\{bill\.title \|\| 'บิล'\} \$\{money\(tx\.amount\)\} แล้ว`/)
  assert.match(quick, /const live = \(S\.upcomingBills \|\| \[\]\)\.find\(row => row\.id === billId\)/, 'undo finds the bill again by id')
  assert.match(src, /onclick="event\.stopPropagation\(\);App\.payUpcomingBillFromHome\(\$\{MTSafeRender\.jsArg\(bill\.id\)\}, this\)"/)
  assert.match(src, /App\._withUndo\(`บันทึก “\$\{r\.name \|\| 'รายการประจำ'\}” แล้ว`, \(\) => \{\n\s*S\.transactions = \(S\.transactions \|\| \[\]\)\.filter\(row => row\.id !== tx\.id\)\n\s*Object\.assign\(r, previousRec\)/)
  assert.match(src, /App\._unmarkNeedDone = function \(id\)/)
})
