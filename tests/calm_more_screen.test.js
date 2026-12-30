// วางแผน tab and the settings page behind the avatar (docs/UI_DESIGN_SPEC.md §4.8).
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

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

const sections = slice(app, '  App._moreCardSections = function', '  // ── Appearance · Calm Minimal')
const screen = slice(app, '  App._moreRowHtml = function', '  App._filterMoreContent = function')
const plan = slice(app, '  function upcomingDayText(date) {', '  // Repaint in place: same month')
const upcomingRow = slice(app, '  function upcomingDotKind(row) {', '  App._upcomingCalShift = function')
const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

// Every row of the old "เพิ่มเติม" tab, by the name people know it by. The
// account row is the card on top; Rescue shows only with demo data.
const OLD_ROWS = ['รีวิวรายเดือน', 'ความจำการเงิน', 'สิทธิพิเศษ', 'บัญชีคะแนนบัตรเครดิต', 'รวมสิทธิประโยชน์บัตรเครดิต', 'กลุ่มวงเงินร่วม', 'ศูนย์ผ่อนชำระ', 'ภาพรวมการเงิน', 'งบประมาณรายรับ/รายจ่าย', 'รายการรอจ่าย', 'รายการประจำ', 'ปฏิทินบิล / รายการที่จะถึง', 'เป้าหมายการเงิน', 'แผนอนาคตของคุณ', 'ลองและเทียบแผน', 'ถามได้เลย', 'ประวัติย้อนหลัง', 'หารบิล', 'เงินที่แชร์กับคนอื่น', 'ให้ยืมเงิน', 'ผู้ช่วยส่วนตัว', 'รูปลักษณ์', 'เสียงตอบสนอง', 'ล็อกแอป', 'รายการจาก Shortcut', 'เชื่อมต่อ iOS Shortcut', 'รูปแบบแจ้งเตือนธนาคาร', 'จัดการหมวดหมู่', 'ร้านค้า / Platform', 'ช่องทางการใช้จ่าย', 'ปรับยอดตามยอดจริง', 'ตรวจสอบยอดคงเหลือ', 'ตรวจสอบความถูกต้องของข้อมูล', 'Rescue / กู้ข้อมูลจริง', 'ส่งออกข้อมูล (JSON)', 'ส่งออก CSV', 'นำเข้า statement ธนาคารและบัตร', 'นำเข้าข้อมูล (JSON)', 'กู้คืน Backup ก่อน Import', 'พื้นที่จัดเก็บ', 'ล้างแคชแอป']

function appWith (over = {}) {
  const S = { settings: {}, wallets: [], transactions: [], budgets: [], categories: {}, goals: [], recurring: [], upcomingBills: [], ...over.S }
  const fmt = n => S.settings.hideMoney ? '฿*****' : `฿${n}`
  const App = {
    getPrivilegesSummary: () => ({ activeCount: 2 }), getCachedFinanceBrief: () => ({ headline: 'ปกติ', alerts: [] }),
    _soundSummary: () => 'ปิดอยู่', _looksLikeDemoData: () => true, _avatarSlot: () => '<i class="avatar"></i>', _headerB () {},
    getUpcomingItems: () => over.items || [],
    getUpcomingCashRequirement: rows => rows.reduce((t, r) => t + (['expense', 'settlement'].includes(r.cashflowKind) ? r.amount : 0), 0),
    getGoalProgress: g => ({ pct: g.pct, remaining: 10 }),
  }
  const content = { innerHTML: '', querySelector: () => null }
  const ctx = vm.createContext({
    App, S, esc, window: { MTIcons: icons, MT_APP_VERSION: 'v-test', MTAuthSync: { accountCardHtml: () => '<button class="more-row">บัญชีและการกู้ข้อมูล</button>' } }, MTIcons: icons,
    document: { getElementById: () => content, activeElement: null }, FinanceIntelligence: { loadLifePlans: () => [], loadActionLog: () => [], loadMemory: () => [] }, SbStore: { loadBills: () => [] },
    Calc: { fmt: fmt, getBudgetProgress: () => over.budgets || [] }, MTSafeRender: { jsArg: v => `'${v}'` }, THEME_LABELS: {}, themeMode: () => 'light', APP_VERSION: 'v',
    today: () => '2026-12-30', dateDiffDays: (a, b) => Math.round((new Date(a) - new Date(b)) / 864e5), fmtHidden: fmt, ensureGoalsState () {},
    goalMonthYear: d => d, goalTileCalm: () => '', TH_MON_SHORT: ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'], UPCOMING_KIND_LABEL: { recurring: 'รายการประจำ' }, UPCOMING_KIND_TILE: { recurring: 'recurring' },
  })
  vm.runInContext('App._themeModeLabel = () => "สว่าง"', ctx)
  vm.runInContext(`${sections}\n${upcomingRow}\n${plan}\n${slice(screen, '  App._moreRowHtml', '  App.renderMore = function')}`, ctx)
  return { App, S, content, ctx }
}
const count = (html, text) => html.split(text).length - 1

test('every old menu row keeps its name and its action, in exactly one place', () => {
  const { App } = appWith()
  const rows = [...App._moreCardSections(), ...App._morePlanSections(), ...App._moreInsightSections(), ...App._moreSettingsSections()].flatMap(sec => sec.rows || [])
  assert.deepEqual(rows.map(r => r.label).sort(), [...OLD_ROWS].sort())
  for (const row of rows) {
    assert.ok(row.onclick, row.label)
    assert.ok(icons.has(row.icon), row.icon)
  }
})

test('settings: search holds the rows that moved, hidden until one matches', () => {
  const { App, content } = appWith()
  App._renderMoreCalm(content)
  for (const label of [...OLD_ROWS, 'บัญชีและการกู้ข้อมูล']) assert.equal(count(content.innerHTML, `>${label}<`), 1, label)
  const elsewhere = content.innerHTML.slice(content.innerHTML.indexOf('<div class="more-elsewhere">'))
  assert.ok(elsewhere.includes('ในแท็บกระเป๋า') && elsewhere.includes('ในแท็บวางแผน') && elsewhere.includes('ในแท็บรายงาน › สุขภาพ'))
  assert.doesNotMatch(elsewhere, /id="finance-summary-row"/, 'the id stays on the reports page only')
  assert.match(content.innerHTML, /onclick="App\.closeSettings\(\)"/)
  assert.match(content.innerHTML, /data-more-slot="notifications"/)
  assert.match(content.innerHTML, /App\.resetData\(\)/)
  assert.match(content.innerHTML, /App\._tapDemoEntry/)
  assert.match(content.innerHTML, /id="import-file-v5b"/)
  assert.match(read('ui_v2.css'), /\.more-calm:not\(\.is-searching\) \.more-elsewhere \{ display: none; \}/)
  assert.match(read('notifications_v2.js'), /\[data-more-slot="notifications"\]/)
})

test('a repaint in the background keeps what is being typed in the search', () => {
  const { App, ctx } = appWith()
  const typed = { value: 'บัตร "x"', focus () { this.focused = true } }
  const content = { innerHTML: '', querySelector: sel => sel === '#more-search' ? typed : null }
  ctx.document.activeElement = typed
  App._filterMoreContent = q => { App.filtered = q }
  App._renderMoreCalm(content)
  assert.match(content.innerHTML, /value="บัตร &quot;x&quot;"/)
  assert.equal(App.filtered, 'บัตร "x"')
  assert.equal(typed.focused, true)
})

test('plan: the figure is the sum of the calendar rows, late rows fold into one', () => {
  const item = (id, date, amount, over = {}) => ({ id, date, amount, title: id, cashflowKind: 'expense', type: 'recurring', recurringId: id, ...over })
  const { App, content } = appWith({ items: [
    item('เน็ต', '2026-12-20', 600), item('บ้าน', '2026-12-28', 9000),
    item('กาแฟ', '2026-12-31', 50), item('กาแฟ', '2027-01-01', 50),
    item('เงินเดือน', '2027-01-05', 58000, { cashflowKind: 'income' }),
    item('ทริป', '2027-01-06', 7000, { type: 'goal', recurringId: '', cashflowKind: 'goal' }),
  ] })
  App.renderPlan()
  const html = content.innerHTML
  assert.match(html, /<span class="cm-baht">฿<\/span>9700</)
  assert.match(html, /รวมที่เลยกำหนด ฿9600 · รายรับที่จะเข้า ฿58000/)
  assert.match(html, /เลยกำหนด 2 รายการ[\s\S]*฿9600/)
  assert.equal(count(html, '<div class="cm-row-title">กาแฟ</div>'), 1, 'a daily item shows once')
  assert.match(html, /พรุ่งนี้/)
  assert.doesNotMatch(html, /<div class="cm-row-title">(เน็ต|บ้าน|ทริป)<\/div>/)
})

test('plan: budgets worst first, goals, money hidden, and every planning row', () => {
  const b = (label, spent, monthlyLimit) => ({ label, spent, monthlyLimit, rawPct: spent / monthlyLimit * 100, over: spent > monthlyLimit })
  const { App, S, content } = appWith({ S: { goals: [{ id: 'g', name: 'เงินสำรอง', status: 'active', pct: 40 }, { id: 'x', name: 'เก่า', status: 'archived', pct: 1 }] }, budgets: [b('อาหาร', 10, 100), b('ช้อปปิ้ง', 150, 100), b('กาแฟ', 90, 100), b('ไม่จำกัด', 5, 0), b('รถ', 1, 100)] })
  App.renderPlan()
  assert.deepEqual([...content.innerHTML.matchAll(/class="plan-budget"><span>([^<]+)/g)].map(m => m[1]), ['ช้อปปิ้ง', 'กาแฟ', 'อาหาร'])
  assert.match(content.innerHTML, /เกิน ฿50/)
  assert.match(content.innerHTML, /เงินสำรอง[\s\S]*40%/)
  assert.doesNotMatch(content.innerHTML, /เก่า/)
  for (const sec of App._morePlanSections()) for (const row of sec.rows) assert.ok(content.innerHTML.includes(row.onclick.replace(/"/g, '&quot;')) || content.innerHTML.includes(row.onclick), `${row.label} is reachable`)
  S.settings.hideMoney = true
  App.renderPlan()
  assert.doesNotMatch(content.innerHTML, /฿\d/)
})

test('plan: a new user gets a way to start in each section', () => {
  const { App, content } = appWith()
  App.renderPlan()
  assert.match(content.innerHTML, /ไม่มีรายการใน 30 วันข้างหน้า/)
  assert.match(content.innerHTML, /onclick="App\.openBudgetScreen\(\)">ตั้งงบ</)
  assert.match(content.innerHTML, /onclick="App\.openGoalsScreen\(\)">ตั้งเป้าหมาย</)
})

test('tab bar: five tabs in both pages, settings is not one of them', () => {
  for (const file of ['index.html', 'demo/index.html']) {
    const html = read(file)
    assert.deepEqual([...html.matchAll(/class="nav-btn[^"]*" data-tab="(\w+)"/g)].map(m => m[1]), ['dashboard', 'transactions', 'wallets', 'plan', 'reports'], file)
    assert.match(html, /id="page-plan"[\s\S]*id="plan-content"/)
    assert.match(html, /id="page-more"[\s\S]*id="more-content"/)
  }
  assert.match(slice(app, '  render() {', '  toggleDark() {'), /plan:\s+App\.renderPlan/)
  assert.match(app, /plan: 'renderPlan',\n/, 'modules can hook the plan page')
  // The avatar is in every tab header.
  assert.equal(count(app, '${App._avatarSlot()}'), 5)
})

test('settings returns to the tab it came from, and joins the Back stack once', () => {
  const log = []
  const box = { scrollTop: 90 }
  const ctx = vm.createContext({ S: { page: 'wallets' }, document: { getElementById: () => box }, log })
  vm.runInContext(`var App = { ${slice(app, "  _settingsFrom: 'dashboard',", '  // The avatar in every tab header.')} _backLayers: { push () { log.push('push') }, pop () { log.push('pop') } }, showPage (p) { App._trackSettingsPage(S.page, p); S.page = p } }`, ctx)
  const { App, S } = ctx
  assert.equal(App._navTab(), 'wallets')
  App.showPage('more')
  assert.equal(box.scrollTop, 0)
  assert.equal(App._navTab(), 'wallets', 'the tab stays lit')
  App.showPage('more')
  App.closeSettings()
  assert.equal(S.page, 'wallets')
  App.showPage('more'); App.showPage('plan'); App.showPage('reports')
  assert.deepEqual(log, ['push', 'pop', 'push', 'pop'])
})

test('old routes lead to the new places', () => {
  const sw = read('service-worker_v2.js')
  for (const route of ['upcomingBills', 'goals', 'recurring', 'budgets']) {
    assert.match(app, new RegExp(`${route}: 'plan'`))
    assert.ok(sw.includes(`${route}: '#plan?open=${route}'`))
  }
  assert.match(app, /privileges: 'wallets'/)
  assert.ok(sw.includes("privileges: '#wallets?open=privileges'"))
  assert.ok(sw.includes("more: '#more'"), 'the settings route keeps its address')
  assert.match(app, /if \(lastPage !== 'more' && APP_ROUTE_PAGES\.has\(lastPage\)\)/, 'never reopens on settings')
})

test('no emoji, and one --primary', () => {
  assert.doesNotMatch(sections + screen + plan, /\p{Extended_Pictographic}/u)
  for (const name of [...(sections + screen + plan).matchAll(/\.glyph\('([a-zA-Z]+)'/g)].map(m => m[1])) assert.ok(icons.names.glyphs.includes(name), name)
  assert.doesNotMatch(slice(app, 'function applyTheme()', '// ── Toast'), /--primary|accentColor/)
})
