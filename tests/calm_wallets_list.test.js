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

const calm = slice(app, 'const WALLET_SEGMENTS', 'App.renderWallets = function() {\n    ensureCryptoState()')
const render = slice(app, 'App.renderWallets = function() {\n    ensureCryptoState()', 'App._scrollToWalletSection = function')

test('renderWallets renders the Calm list only', () => {
  assert.match(render, /App\._renderWalletsCalm\(content, \{ assets, credits, bnpls, invests, position: walletPosition, crypto: cryptoSummary, hidden: /)
  assert.match(render, /App\._headerB\('page-wallets', \{ title: 'กระเป๋าเงิน', figure: \(\) => money\(App\.getFinancialPosition\(\)\.netWorth\) \}\)/)
  assert.doesNotMatch(render, /wallet-tab-bar/, 'legacy wallet tab bar removed')
  assert.doesNotMatch(render, /classList\.contains\('ui-v2'\)/, 'no Calm check left')
})

test('every wallet keeps its way in: detail, card detail, crypto, add, reorder, prices', () => {
  assert.match(calm, /let open = `App\.openWalletDetail\(\$\{id\}\)`/)
  assert.match(calm, /open = `App\.openCCDetail\(\$\{id\}\)`/)
  assert.match(calm, /App\.openCryptoPortfolioDetail\(\)/)
  assert.match(calm, /App\.openWalletForm\(null\)/)
  assert.match(calm, /App\._toggleWalletReorder\(\)/)
  // P2-8: prices, reconcile and reorder sit in the labelled ⋯ menu.
  assert.match(calm, /aria-label="ตัวเลือกกระเป๋าเงิน" aria-haspopup="dialog" onclick="App\.openWalletsMenu\(\)"/)
  const menu = app.slice(app.indexOf('App.openWalletsMenu = function'), app.indexOf('App._walletReorderApply = function'))
  assert.match(menu, /run: \(\) => App\.refreshMarketPrices\?\.\(\)/)
  assert.match(menu, /run: \(\) => App\._toggleWalletReorder\?\.\(\)/)
  assert.match(calm, /BNPL_FEATURE_ENABLED \|\| bnpls\.length/)
})

test('rows are buttons with wallet data attributes; reorder rows carry the drag handle', () => {
  assert.match(calm, /data-wallet-id="\$\{esc\(w\.id\)\}" data-wallet-type="\$\{esc\(w\.type\)\}"/)
  assert.match(calm, /<button type="button" class="cm-row wallet-row" \$\{attrs\} onclick="\$\{open\}">/)
  assert.match(calm, /class="cm-row wallet-row wallet-drag-item"[\s\S]*?class="wallet-drag-handle cm-drag"[\s\S]*?App\._walletDragStart\(event,\$\{id\}\)/)
  assert.match(calm, /\$\{esc\(w\.name \|\| ''\)\}/, 'wallet names are escaped')
})

test('the user colour is validated and only reaches the dot and the split bar', () => {
  assert.match(calm, /const safeColor = c => \/\^#\[0-9a-fA-F\]\{3,8\}\$\/\.test/)
  assert.match(calm, /dot: color \}/)
  assert.doesNotMatch(calm, /linear-gradient|wallet-card-colored/)
  const css = read('ui_v2.css')
  const block = css.slice(css.indexOf('Calm Minimal — Wallets list'))
  assert.match(block, /\.ui-v2 #page-wallets > \.page-header \{ display: none !important; \}/)
  assert.match(block, /@container wallet-card \(max-width: 20em\)/, 'large text stacks the value under the name')
})

test('money follows hide-money and the list has no emoji', () => {
  assert.match(calm, /const hide = Boolean\(S\.settings\?\.hideMoney\)/)
  assert.match(calm, /hide \? '฿\*\*\*\*\*'/)
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  for (const name of [...calm.matchAll(/I\.glyph\('([a-zA-Z]+)'/g)].map(m => m[1])) {
    assert.ok(icons.names.glyphs.includes(name), `${name} is an MTIcons glyph`)
  }
  assert.ok(icons.has('crypto'))
  assert.match(calm, /days < 0 \? `เลยมา \$\{-days\} วัน`/, 'overdue cards never say "อีก -N วัน"')
})

test('onboarding adds no wallet hint of its own: the Calm empty rows carry the add action', () => {
  assert.ok(!/ob-wallet-hint|onboarding\.empty-wallets/.test(read('onboarding.js')))
})
