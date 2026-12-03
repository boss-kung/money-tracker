const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm shared money (atlas "เงินที่แชร์กับคนอื่น") and the delete-with-refunds
// dialog used by "ขอรับคืนจากเพื่อน".
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const app = read('app_v2.js')
const sb = read('split_bill.js')
const css = read('ui_v2.css')
const defined = new Set([...read('style_v2.css').matchAll(/(--[a-z0-9-]+)\s*:/g), ...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]))

function slice (text, startMarker, endMarker) {
  const start = text.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = text.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return text.slice(start, end)
}

const calm = slice(sb, '  // ── Calm shared money', '  //  HOME / HISTORY')
const legacy = slice(app, '  App.openSharedFinanceDashboard = function() {', '  App.openLifePlanning = function(')
const choice = slice(app, '  function openDeleteSharedSourceChoice(tx, context = {}) {', "  App.registerDeleteTxMiddleware?.('confirm', 'shared-reimbursement'")
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Shared money')))
const EMOJI = /\p{Extended_Pictographic}/u

test('dashboard dispatches to Calm under the flag and loads the split module first', () => {
  assert.match(legacy, /if \(document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons\) return App\.ensureFeatureAndCall\('advanced', '_openSharedFinanceDashboardCalm'\)/)
  assert.ok(legacy.includes('แผนที่ยอดร่วม'), 'flag-off screen unchanged')
  assert.match(calm, /App\._openSharedFinanceDashboardCalm = function \(\) \{/)
})

test('ledger: your side of each active bill with an owner, net of recorded refunds', () => {
  const ledger = slice(calm, 'function sharedLedgerCalm() {', 'function sharedPersonRowCalm')
  assert.match(ledger, /SbStore\.loadBills\(\)\.filter\(b => !b\.archived\)/)
  assert.match(ledger, /if \(!ownerId\) \{ if \(\(b\.items \|\| \[\]\)\.length\) noOwner\+\+; return \}/)
  assert.match(ledger, /const st = billStateCalm\(b\)/)
  assert.match(ledger, /st\.settlements\.find\(/)
  assert.match(ledger, /Number\(settle\.remaining \|\| 0\)/)
  assert.match(ledger, /waiting - owe/)
})

test('person rows: no buttons; tap opens the bill or a pick list', () => {
  const row = slice(calm, 'function sharedPersonRowCalm(row) {', 'App._openSharedFinanceDashboardCalm = function')
  assert.doesNotMatch(row, /<button/)
  assert.match(row, /onclick="App\._sharedPersonBillsCalm\(\$\{jsArg\(row\.id\)\}\)"/)
  for (const text of ['เคลียร์แล้ว', 'สมดุล', 'คุณต้องจ่าย']) assert.ok(row.includes(text), text)
  const pick = slice(calm, 'App._sharedPersonBillsCalm = function (personId) {', '\n  }\n')
  assert.match(pick, /if \(list\.length === 1\) return App\.openSplitBillDetail\(list\[0\]\.id\)/)
  assert.match(pick, /App\.openActionSheet\(\{/)
  assert.match(pick, /\.filter\(Boolean\)/)
  assert.ok(icons.glyph('split', 16).length > icons.glyph('no-such-glyph', 16).length)
})

test('screen: hero, two stats, owner hint, links, empty state', () => {
  const screen = slice(calm, 'App._openSharedFinanceDashboardCalm = function () {', 'App._sharedPersonBillsCalm = function')
  for (const text of ['สุทธิ', 'รอรับ', 'ต้องจ่าย', 'คนอื่นค้างคุณมากกว่า', 'คุณค้างคนอื่นมากกว่า', 'ยังไม่ได้ระบุว่าใครคือคุณ', 'ไปหารบิล', 'เทียบแผนเป้าหมาย', 'ยังไม่มีบิลร่วม']) assert.ok(screen.includes(text), text)
  assert.match(screen, /class="sub-header cm-subhead"/)
  assert.match(screen, /I\.tile\('people', \{ size: 'xl' \}\)/)
  assert.ok(icons.has('people'))
})

test('delete with refunds: Calm dialog with main, extra and cancel; legacy overlay off-flag', () => {
  assert.match(choice, /App\.showConfirm\(\{\n\s*title: 'ลบรายการที่มีเงินคืน'/)
  assert.match(choice, /confirmLabel: 'ลบพร้อมเงินคืน',\n\s*danger: true,\n\s*extraLabel: 'ลบเฉพาะรายการนี้'/)
  assert.match(choice, /onExtra: \(\) => \{ keepOnly\(\)/)
  assert.match(choice, /onConfirm: \(\) => \{ deleteAll\(\)/)
  assert.doesNotMatch(slice(choice, 'App.showConfirm({', '      return true'), /orphan/)
  assert.ok(choice.includes('shared-delete-choice-overlay'), 'legacy overlay kept for flag off')
  assert.match(choice, /el\.querySelector\('\[data-action="keep"\]'\)\.onclick = \(\) => \{\n\s*el\.remove\(\)\n\s*keepOnly\(\)/)
})

test('Calm shared money: no emoji; CSS uses defined tokens only under .ui-v2', () => {
  assert.doesNotMatch(calm, EMOJI)
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  for (const m of cssBlock.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(defined.has(m[1]), m[1])
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
})
