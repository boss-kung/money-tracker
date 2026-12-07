const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// UX polish audit 2026-12-07 (docs/UX_POLISH_AUDIT_2026-12-07.md), P0 items:
// feedback that was hidden behind sheets, and home figures that misled.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')
const css = read('ui_v2.css')
const loans = read('loans_v2.js')
const split = read('split_bill.js')
const demo = read('demo/demo_overrides.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

test('P0-1 the toast container is a child of <body>, not of #app (sheets live on <body>)', () => {
  for (const file of ['index.html', 'demo/index.html']) {
    const html = read(file)
    const toastAt = html.indexOf('<div id="toast-container"')
    const appAt = html.indexOf('<div id="app">')
    assert.ok(toastAt > 0 && appAt > 0, `${file} has both`)
    assert.ok(toastAt < appAt, `${file}: the toast container sits before #app, outside it`)
    assert.equal(html.split('id="toast-container"').length - 1, 1, `${file}: one toast container`)
  }
  const toastFn = slice(app, 'function toast(msg, type = \'info\', opts = {}) {', '\n}\n')
  assert.match(toastFn, /c\.parentElement !== document\.body\) document\.body\.appendChild\(c\)/, 'an older cached page is fixed at runtime')
  assert.match(toastFn, /cm-toast-top/, 'with a sheet open the toast moves to the top')
  assert.match(css, /\.ui-v2 #toast-container \{ position: fixed !important; z-index: 9500 !important; \}/, 'above sheets, dialogs, app lock, and auth gate')
  assert.match(css, /\.ui-v2 #toast-container\.cm-toast-top \{ top: calc\(var\(--safe-t, 0px\) \+ 28px \+ var\(--front-h, 56px\)\) !important; bottom: auto !important; \}/)
  const openOverlay = slice(app, '  openOverlay(id) {', '\n  },')
  assert.match(openOverlay, /toast-container'\)\?\.classList\.add\('cm-toast-top'\)/, 'a toast already showing moves up when a sheet opens')
})

test('P0-1 the toast moves itself out of #app and goes to the top while a sheet is open', () => {
  const fn = slice(app, 'let lastToastMeta = ', '\n// ── Overlay helpers')
  const classes = new Set()
  const body = { children: [], appendChild (n) { n.parentElement = body; this.children.push(n) } }
  const appEl = {}
  const container = {
    parentElement: appEl,
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    querySelectorAll: () => [],
    appendChild () {},
  }
  const made = []
  const ctx = {
    Date, console, setTimeout () {},
    MTIcons: { glyph: () => '<svg></svg>' },
    document: {
      body,
      getElementById: () => container,
      querySelector: sel => (sel.includes('.overlay.open') ? {} : null),
      createElement: () => { const n = { dataset: {}, set innerHTML (v) {}, querySelector: () => ({}), setAttribute () {} }; made.push(n); return n },
    },
  }
  vm.runInNewContext(`${fn}\ntoast('คัดลอกแล้ว', 'success')`, ctx)
  assert.equal(container.parentElement, body, 'moved onto <body>')
  assert.ok(classes.has('cm-toast-top'), 'top placement while a sheet is open')
})

test('P0-1 copy buttons confirm in place through App.copyText', () => {
  const copy = slice(app, '  App.copyText = async function(', '  App._withUndo = function(')
  assert.match(copy, /navigator\?\.clipboard\?\.writeText/)
  assert.match(copy, /document\.execCommand\('copy'\)/, 'falls back where the Clipboard API is missing')
  assert.match(copy, /App\.flashButtonDone\(btn, okLabel\)/, 'the pressed button says คัดลอกแล้ว')
  assert.match(copy, /else toast\(toastMsg, 'success'\)/, 'without a button it still confirms')
  assert.match(copy, /toast\('คัดลอกไม่สำเร็จ/, 'a failure is said out loud')
  assert.match(copy, /btn\.innerHTML = btn\._mtFlashHtml/, 'the label comes back')
  const priv = slice(app, '  App.copyPrivilegeCode = async function(', '  App.archivePrivilege = function(')
  assert.match(priv, /return App\.copyText\(code, btn/)
  assert.match(app, /onclick="App\.copyPrivilegeCode\(\$\{id\}, \$\{index\}, this\)"/)
  assert.match(split, /if \(typeof App\.copyText === 'function'\) return App\.copyText\(text, btn\)/)
  assert.match(css, /\.ui-v2 \.cm-btn\.is-done \{ color: var\(--income\); \}/)
})

test('P0-1 form errors sit under the field, not in a toast behind the sheet', () => {
  const checks = [
    ["App._showFieldError('goal-name', 'กรุณากรอกชื่อเป้าหมาย')", app],
    ["App._showFieldError('goal-target', 'กรุณาระบุยอดเป้าหมายมากกว่า 0')", app],
    ["App._showFieldError('ra-name', 'กรุณากรอกชื่อบัญชีคะแนน')", app],
    ["App._showFieldError('clg-name', 'กรุณาระบุชื่อกลุ่ม')", app],
    ["App._showFieldError('clg-limit', 'กรุณาระบุวงเงินรวมมากกว่า 0')", app],
    ["App._showFieldError('crypto-search-query', 'กรุณาเลือกเหรียญจากรายการก่อนบันทึก')", app],
    ["fieldError('loan-borrower-name', 'กรุณากรอกชื่อคนยืม')", loans],
    ["fieldError('loan-amount', 'กรุณากรอกจำนวนเงิน')", loans],
  ]
  for (const [needle, src] of checks) assert.ok(src.includes(needle), needle)
  const helper = slice(app, '  App._showFieldError = function(fieldId, msg) {', '\n  }\n')
  assert.match(helper, /matches\?\.\('\.reward-suffix'\)/, 'a suffix row gets the message under the row')
  assert.match(helper, /setAttribute\('role', 'alert'\)/)
})

test('P0-3/4 ต้องจัดการ shows one row per card with Thai dates', () => {
  const home = slice(app, '  function renderDashboardCalm(d) {', '    const hasNeeds = ')
  assert.match(home, /cardGroups\.find\(x => x\.card\.id === card\.id\)/, 'statements are grouped by card')
  assert.match(home, /`ค้าง \$\{count\} รอบ`/)
  assert.match(home, /shortDue\(oldest\.due\?\.dateStr\)/)
  assert.doesNotMatch(home, /due\?\.dueStr/, 'no raw yyyy-mm-dd in the row')
  assert.match(home, /App\._homeCardDueActions\(/)
  const menu = slice(app, '  App._homeCardDueActions = function(cardId) {', '  function renderDashboardCalm(d) {')
  assert.match(menu, /App\.openBalanceReconcileScreen\(cardId\)/, 'several overdue cycles lead to setting the real balance')
  const recon = slice(app, '  App.openBalanceReconcileScreen = function(focusWalletId = \'\') {', '\n})();')
  assert.match(recon, /el\.dataset\.walletId === String\(focusWalletId\)/)
})

test('P0-5 an overdrawn account shows its minus sign, not only red', () => {
  assert.match(app, /let value = `\$\{Number\(w\.balance \|\| 0\) < 0 && !S\.settings\?\.hideMoney \? '-' : ''\}\$\{money\(Number\(w\.balance \|\| 0\)\)\}`/)
})

test('P0-2 the demo repaints once after seeding so the net worth does not jump', () => {
  const tail = demo.slice(demo.lastIndexOf('seedDemoData()'))
  assert.match(tail, /App\.recalculateWalletBalances\?\.\(\{ save: false, recordSnapshot: false \}\)/)
  assert.match(tail, /App\.render\?\.\(\)/)
})
