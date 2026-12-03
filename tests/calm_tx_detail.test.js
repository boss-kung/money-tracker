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

const rows = slice(app, 'App._txDetailRowsHtml = function(tx) {', 'App._renderTxDetail = function()')
const calmRows = slice(rows, '<div class="tx-detail-layout tx-detail-calm">', 'return `<div class="tx-detail-layout">')
const sheet = slice(app, 'App._renderTxDetail = function()', 'Add-Tx Presentation Layer')
const sub = slice(app, 'App.openTxDetailSub = function(id, backType, backId) {', '// ── 4. Reports rollback')
const calmSub = slice(sub, "if (document.documentElement.classList.contains('ui-v2') && window.MTIcons) {", 'App.openSubScreen(`<div class="sub-header"><button class="btn-icon"')

test('the Calm detail sits behind the flag and keeps the legacy layout', () => {
  assert.match(rows, /const calm = document\.documentElement\.classList\.contains\('ui-v2'\) && !!window\.MTIcons/)
  assert.match(rows, /const ico = e => calm \|\| !e \? '' : `\$\{esc\(e\)\} `/, 'row emoji drop out under the flag only')
  assert.match(rows, /<div class="tx-detail-amount" style="color:\$\{cssAmountColor\(tx\.type\)\}/, 'flag-off hero unchanged')
  assert.match(app, /App\._txVisual = txVisual/)
})

test('the hero uses a tile, the spec sign and the same three sections', () => {
  assert.match(calmRows, /\$\{I\.tile\(key, \{ size: 'lg' \}\)\}/)
  assert.match(calmRows, /signedFmt\(headerAmount, tx\.type\)\.replace\(\/\^-\/, '\\u2212'\)/)
  assert.match(calmRows, /\$\{esc\(merchantTitle\)\}/)
  for (const title of ['สรุป', 'สิทธิประโยชน์และเงื่อนไข', 'รายละเอียดเพิ่มเติม']) assert.ok(calmRows.includes(`section('${title}'`), title)
  assert.doesNotMatch(calmRows, /\p{Extended_Pictographic}/u)
})

test('sheet and sub-screen actions keep their handlers', () => {
  assert.match(sheet, /class="tx-detail-actions tx-detail-actions-calm"/)
  for (const call of ['App.openEditTx(', 'App.openDuplicateTx(', 'App.deleteTx()', 'App.confirmDeleteTx()', 'App._cancelDelete()']) assert.ok(sheet.includes(call), call)
  assert.match(sheet, /class="tx-detail-danger cm-card"/)
  assert.match(sheet, /class="btn btn-primary" onclick="App\.openEditTx/, 'flag-off actions unchanged')
  assert.match(calmSub, /I\.glyph\('chevL', 22\)/)
  assert.match(calmSub, /App\.deleteTxFromSub\(\$\{MTSafeRender\.jsArg\(tx\.id\)\}/)
  assert.match(calmSub, /App\.closeSubScreen\(\);App\.openEditTx\(/)
  assert.match(calmSub, /\n\s*return\n\s*\}\s*$/)
  for (const part of [calmSub, slice(sheet, "contains('ui-v2') ? `<div class=\"tx-detail-actions", '` : `<div class="tx-detail-actions">')]) {
    assert.doesNotMatch(part, /\p{Extended_Pictographic}/u)
  }
  assert.ok(icons.names.glyphs.includes('chevL'))
})

test('Calm detail CSS uses tokens and overrides the legacy action grid', () => {
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — Transaction detail')
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/)
  assert.match(block, /\.ui-v2 \.tx-detail-actions-calm \{ display: grid; grid-template-columns: minmax\(0, 1fr\)/)
  assert.match(block, /\.ui-v2 \.tx-detail-actions-calm \.tx-detail-delete \{ grid-column: auto;/)
})
