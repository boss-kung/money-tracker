const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')

const start = app.indexOf('App.openWalletDetail = function(id, animate = true) {')
const detail = app.slice(start, app.indexOf('App._txDetailRowsHtml = function', start))
const calm = detail.slice(detail.indexOf("if (document.documentElement.classList.contains('ui-v2')"), detail.indexOf('return\n    }\n    App.openSubScreen('))

test('wallet detail uses the Calm layout only behind the flag and keeps the legacy one', () => {
  assert.ok(start > 0 && calm.length > 200)
  assert.match(detail, /<h2>\$\{esc\(w\.icon\)\} \$\{esc\(w\.name\)\}<\/h2>/, 'flag-off header unchanged')
  assert.match(calm, /<h2>\$\{esc\(w\.name\)\}<\/h2>/, 'Calm header shows the name without the emoji')
  assert.match(calm, /App\.openWalletForm\(\$\{MTSafeRender\.jsArg\(w\.id\)\}\)">แก้ไข<\/button>/)
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
})

test('hooks that target the detail screen still find it', () => {
  assert.match(calm, /class="sub-scroll wallet-detail-screen wallet-detail-calm" data-wallet-id="\$\{esc\(id\)\}"/)
  assert.match(calm, /<div class="wallet-detail-hero">/, 'availability block is appended here')
  assert.match(calm, /setTimeout\(\(\) => App\._bindTxRows\('sub-screen'\), 0\)/)
  assert.match(calm, /App\.setWalletTxRange|\$\{chips\}/)
})

test('values respect hide-money and investments show units and unit price', () => {
  assert.match(calm, /value < 0 && !S\.settings\.hideMoney \? '-' : ''/)
  assert.match(calm, /S\.settings\.hideMoney \? '\*\*\*\*\*'/)
  assert.match(calm, /มูลค่าตามราคารับซื้อ/)
  assert.match(calm, /ราคา\/หน่วย/)
  const css = read('ui_v2.css')
  assert.match(css.slice(css.indexOf('Calm Minimal — Wallet detail')), /\.ui-v2 \.wallet-detail-calm \.wallet-detail-hero \{ display: grid;/)
})
