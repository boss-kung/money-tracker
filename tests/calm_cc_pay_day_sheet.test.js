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

const pay = slice(app, "openCCPay(cardId, editingTxId = '', statementId = '') {", 'selectCCPayStatement(statementId) {')
const day = slice(app, 'App.openDaySheet = function (dateStr) {', '// ── Report view extension: ปฏิทิน')
const calmDay = slice(day, 'if (calmDay) {', 'const parts = [')

test('CC payment: Calm hero, no emoji under the flag, same ids and handlers', () => {
  assert.match(pay, /const calm = !!document\.documentElement\?\.classList\.contains\('ui-v2'\) && !!window\.MTIcons/)
  assert.match(pay, /<div class="cm-hero md cc-pay-owed">\$\{Calc\.fmt\(owed\)\}<\/div>/)
  assert.match(pay, /<div style="font-size:14px;color:var\(--muted\)">\$\{esc\(card\.icon\)\} \$\{esc\(card\.name\)\} · ยอดค้างชำระ<\/div>/, 'flag-off hero unchanged')
  assert.match(pay, /const srcIcon = w => calm \|\| !w\.icon \? '' :/)
  assert.match(pay, /\$\{calm \? I\.glyph\('x', 16\) : '×'\}/)
  assert.match(pay, /\$\{calm \? I\.tile\('tag', \{ size: 'sm' \}\) : '<div class="s-icon">🏷️<\/div>'\}/)
  for (const id of ['cc-pay-statement', 'cc-pay-wallet', 'cc-pay-amount', 'cc-pay-has-discount', 'cc-pay-discount-fields', 'cc-pay-discount', 'cc-pay-cash-amount', 'cc-pay-preview']) assert.ok(pay.includes(`id="${id}"`), id)
  for (const call of ['App.selectCCPayStatement(this.value)', 'App.clearCCPayAmount()', 'App.toggleCCPayDiscount()', 'App.saveCCPay()']) assert.ok(pay.includes(call), call)
  assert.ok(icons.has('tag'))
})

test('day sheet: Calm stats with the spec sign, list card, rows still bound', () => {
  assert.match(day, /const calmDay = !!document\.documentElement\?\.classList\.contains\('ui-v2'\) && !!window\.MTIcons/)
  assert.match(calmDay, /<b class="cm-out">\\u2212\$\{money\(expense\)\}<\/b>/)
  assert.match(calmDay, /<b class="cm-in">\+\$\{money\(income\)\}<\/b>/)
  assert.match(calmDay, /<div class="cm-card tx-group-card">\$\{txs\.map\(t => App\._txRow\(t\)\)\.join\(''\)\}<\/div>/)
  assert.match(calmDay, /setTimeout\(\(\) => App\._bindTxRows\?\.\('tx-detail-content'\), 0\)\n\s*return/)
  assert.doesNotMatch(calmDay, /\p{Extended_Pictographic}(?!', 'ไม่มีรายการวันนี้')/u, 'only the empty-state key, which _emptyState maps to a tile')
})

test('Quick Capture UI stays removed', () => {
  assert.doesNotMatch(app, /App\.openQuickCapture\s*=/)
})

test('Calm CC payment + day sheet CSS uses tokens only', () => {
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — CC payment sheet + day sheet')
  assert.ok(start > 0)
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}(?![\w-])/)
})
