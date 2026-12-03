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

const detail = slice(app, 'App.openCCDetail = function(cardId) {', 'App.getMarketFreshnessText = function')
const calm = slice(detail, "if (document.documentElement.classList.contains('ui-v2') && window.MTIcons) {", '    App.openSubScreen(`<div class="sub-header"><button class="btn-icon"')

test('the Calm credit card screen sits behind the ui-v2 flag and keeps the legacy screen', () => {
  assert.ok(calm.length > 0)
  assert.match(detail, /<div class="cc-hero" style="background:linear-gradient/, 'flag-off hero unchanged')
  assert.match(calm, /\n\s*return\n\s*\}\s*$/, 'Calm branch returns before the legacy screen')
})

test('ink card: due date, status badge, statement amount, 7-day strip and pay', () => {
  assert.match(calm, /<section class="cc-ink"/)
  assert.match(calm, /days < 0 \? \{ cls: 'expense', text: `เลยกำหนด \$\{-days\} วัน` \}/)
  assert.match(calm, /days === 0 \? \{ cls: 'amber', text: 'ครบกำหนดวันนี้' \}/)
  assert.match(calm, /text: 'ชำระครบแล้ว'/)
  assert.match(calm, /\[0, 1, 2, 3, 4, 5, 6\]\.map\(dayCell\)/)
  assert.match(calm, /App\.openCCPay\(\$\{jsArg\(cardId\)\}, '', \$\{jsArg\(st\?\.id \|\| ''\)\}\)/)
  assert.match(calm, /money\(dueAmount\)/, 'amounts go through money(), which honours hide-money')
})

test('credit usage meter, cycles, installments and history keep their hooks', () => {
  assert.match(calm, /class="cm-meter \$\{meterCls\}"><i style="--v:/)
  assert.match(calm, /class="sub-scroll cc-detail-screen cc-detail-calm" data-card-id=/)
  assert.match(calm, /<div class="cc-cycle-swipe-zone" data-card-id="\$\{esc\(cardId\)\}">\$\{cycleContentHtml\}<\/div>/)
  assert.match(calm, /App\.openInstallmentCenter\(\$\{jsArg\(cardId\)\}\)/)
  assert.match(calm, /App\.openWalletForm\(\$\{jsArg\(cardId\)\}\)/)
  assert.match(calm, /App\._bindTxRows\?\.\('sub-screen'\); App\._bindCCCycleSwipe\?\.\(cardId\)/)
  assert.match(calm, /\$\{esc\(card\.name\)\}/)
})

test('no emoji under the flag; only tokens in the new CSS', () => {
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  for (const name of [...calm.matchAll(/I\.glyph\('([a-zA-Z]+)'/g)].map(m => m[1])) {
    assert.ok(icons.names.glyphs.includes(name), `${name} is an MTIcons glyph`)
  }
  assert.match(app, /const star = document\.documentElement\.classList\.contains\('ui-v2'\) \? '' : '⭐ '/)
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — Credit card detail')
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.match(block, /background: var\(--card-ink\); color: var\(--on-card-ink\)/)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/)
})
