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

const screen = slice(app, 'App.openBalanceRepairScreen = function() {', 'App.openStorageDiagnostics = function')
const calm = slice(screen, "if (document.documentElement.classList.contains('ui-v2') && window.MTIcons) {", 'const rowsHtml = rows.map(')

test('the Calm balance repair screen sits behind the flag and keeps the legacy screen', () => {
  assert.match(calm, /\n\s*return\n\s*\}\s*$/)
  assert.match(screen, /<h2>ตรวจสอบยอดคงเหลือ<\/h2>\n\s*\$\{anyGap \? `<button class="btn btn-primary btn-sm"/, 'flag-off header unchanged')
})

test('rows reuse the repair handlers, list mismatches first and escape names', () => {
  assert.match(calm, /rows\.slice\(\)\.sort\(\(a, b\) => Number\(off\(b\)\) - Number\(off\(a\)\)\)/)
  assert.match(calm, /App\._repairOneWallet\(\$\{MTSafeRender\.jsArg\(r\.w\.id\)\}\)/)
  assert.match(calm, /App\._rebuildWalletBalances\(\);App\.closeSubScreen\(\)/)
  assert.match(calm, /App\._resetOpeningBalances\(\)/)
  assert.match(calm, /\$\{esc\(r\.w\.name\)\}/)
  assert.match(calm, /fmt\(r\.current\)/, 'amounts go through fmt(), which honours hide-money')
})

test('no emoji under the flag; icons exist; CSS uses tokens', () => {
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  for (const key of ['warn', 'success']) assert.ok(icons.has(key))
  for (const name of [...calm.matchAll(/I\.glyph\('([a-zA-Z]+)'/g)].map(m => m[1])) assert.ok(icons.names.glyphs.includes(name))
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — Balance repair')
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/)
})
