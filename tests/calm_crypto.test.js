const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm crypto (atlas "พอร์ตคริปโต" / "เพิ่มเหรียญ" / "บันทึกซื้อขาย" /
// "คริปโต · ว่าง"): same holdings, prices and handlers; forms as sheets with
// the legacy field ids; one tap menu per coin row.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const app = read('app_v2.js')
const css = read('ui_v2.css')
const defined = new Set([...read('style_v2.css').matchAll(/(--[a-z0-9-]+)\s*:/g), ...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]))

function slice (text, startMarker, endMarker) {
  const start = text.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = text.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return text.slice(start, end)
}

const calm = slice(app, '  // ── Calm Minimal crypto', "  App.openCryptoPortfolioDetail = function(selectedHoldingId = '') {")
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Crypto')))
const EMOJI = /\p{Extended_Pictographic}/u

test('crypto presets read the sample-data const (not a globalThis property)', () => {
  assert.match(app, /const CRYPTO_PRESETS = typeof DEFAULT_CRYPTO_PRESETS !== 'undefined' && Array\.isArray\(DEFAULT_CRYPTO_PRESETS\) \? DEFAULT_CRYPTO_PRESETS :/)
  assert.match(read('sample-data_v2.js'), /^const DEFAULT_CRYPTO_PRESETS = \[/m)
})

test('portfolio, holding form and trade form dispatch to Calm under the flag only', () => {
  assert.match(calm, /const isCalmCrypto = \(\) => document\.documentElement\.classList\.contains\('ui-v2'\) && !!window\.MTIcons/)
  assert.match(app, /App\.maybeAutoSyncCryptoPrices\?\.\('portfolio-open'\)\n\s*if \(isCalmCrypto\(\)\) return openCryptoPortfolioCalm\(\)/)
  assert.match(app, /if \(isCalmCrypto\(\)\) return openCryptoHoldingFormCalm\(holdingId, holding, asset, preset, customMode, locationValue, locationOptions, customCoinGeckoId, selectedCoinGeckoId\)/)
  assert.match(app, /if \(isCalmCrypto\(\)\) return openCryptoTxFormCalm\(type, holdingId, holding, asset, location, sourceWallets\)/)
  assert.match(app, /if \(isCalmCrypto\(\)\) return renderCryptoPresetResultsCalm\(/)
  assert.ok(app.includes('<h2>Crypto Portfolio</h2>'), 'flag-off portfolio unchanged')
})

test('portfolio: hero, sync warning with retry, stats, groups, sort menu, history, empty', () => {
  const screen = slice(calm, 'function openCryptoPortfolioCalm() {', 'App._cryptoSortCalm = function')
  for (const text of ['พอร์ตคริปโต', 'มูลค่ารวม', 'ซิงก์ราคา', 'ลองใหม่', 'ต้นทุน', 'กำไร/ขาดทุน', 'ประวัติซื้อขาย', 'ยังไม่มีประวัติซื้อขาย', 'ยังไม่มีเหรียญ']) assert.ok(screen.includes(text), text)
  assert.match(screen, /buildCryptoHoldingGroups\(holdings, sortKey\)/)
  assert.match(screen, /cryptoSyncFailedCalm\(\)/)
  assert.match(slice(calm, 'function cryptoSyncFailedCalm() {', 'function cryptoHoldingRowCalm'), /!!m\.lastErrorAt \|\| \(m\.failedIds \|\| \[\]\)\.length > 0/)
  const sort = slice(calm, 'App._cryptoSortCalm = function () {', 'App._cryptoHoldingActionsCalm = function')
  assert.match(sort, /App\.setCryptoPortfolioSort\(key\)/)
  assert.match(sort, /\.filter\(Boolean\)/)
  // refresh reopens the Calm screen too
  assert.equal((app.match(/!!document\.querySelector\('#sub-screen \.crypto-calm'\)/g) || []).length, 2)
})

test('coin rows: one tap opens the menu; history rows have no buttons', () => {
  const row = slice(calm, 'function cryptoHoldingRowCalm(h) {', 'function cryptoTxRowCalm')
  assert.equal((row.match(/<button/g) || []).length, 1)
  assert.match(row, /onclick="App\._cryptoHoldingActionsCalm\(\$\{jsArg\(h\.id\)\}\)"/)
  assert.doesNotMatch(slice(calm, 'function cryptoTxRowCalm(tx) {', 'function openCryptoPortfolioCalm'), /<button/)
  const menu = slice(calm, 'App._cryptoHoldingActionsCalm = function (holdingId) {', 'function openCryptoHoldingFormCalm')
  for (const [label, call] of [['ซื้อเพิ่ม', "App.openCryptoTxForm('buy', h.id)"], ['ขาย', "App.openCryptoTxForm('sell', h.id)"], ['ปรับจำนวน', "App.openCryptoTxForm('adjust', h.id)"], ['แก้ไขเหรียญ', 'App.openCryptoHoldingForm(h.id)'], ['ลบเหรียญ', 'App.deleteCryptoHolding(h.id)']]) {
    assert.ok(menu.includes(`'${label}'`), label); assert.ok(menu.includes(call), call)
  }
  assert.match(menu, /\]\.filter\(Boolean\)/)
  for (const g of ['plus', 'upload', 'refresh', 'edit', 'trash', 'sort', 'check', 'warn']) assert.ok(icons.glyph(g, 16).length > icons.glyph('no-such-glyph', 16).length, g)
  for (const t of ['crypto', 'clipboard']) assert.ok(icons.has(t), t)
})

test('holding sheet keeps the legacy ids and closes on save/delete', () => {
  const form = slice(calm, 'function openCryptoHoldingFormCalm(', 'function cryptoResultRowCalm')
  for (const id of ['crypto-form-mode', 'crypto-selected-preset-id', 'crypto-mode-preset-btn', 'crypto-mode-custom-btn', 'crypto-search-query', 'crypto-selected-asset', 'crypto-search-results', 'crypto-custom-symbol', 'crypto-custom-name', 'crypto-custom-coingecko-id', 'crypto-units', 'crypto-avg-cost', 'crypto-manual-price', 'crypto-location', 'crypto-location-list', 'crypto-location-chip-row', 'crypto-location-delete-btn', 'crypto-note']) assert.ok(form.includes(id), id)
  assert.match(form, /App\.openDynamicSheet\('crypto-holding-sheet'/)
  assert.match(app, /persist\(\)\n\s*App\.closeDynamicSheet\?\.\('crypto-holding-sheet'\)\n\s*App\.openCryptoPortfolioDetail\(\)\n\s*notify\(holdingId/)
  assert.match(app, /presetBtn\?\.setAttribute\('aria-pressed', String\(nextMode === 'preset'\)\)/)
  assert.match(app, /if \(chipRow && isCalmCrypto\(\)\) chipRow\.innerHTML = locations\.map\(loc => `<button type="button" class="cm-chip" aria-pressed=/)
})

test('trade sheet: buy/sell/adjust switch keeps values; save stays off until it makes sense', () => {
  const form = slice(calm, 'function openCryptoTxFormCalm(', 'App._cryptoTxSwitchCalm = function')
  for (const id of ['crypto-tx-units', 'crypto-tx-price', 'crypto-tx-fee', 'crypto-tx-wallet', 'crypto-tx-date', 'crypto-tx-note', 'crypto-tx-total', 'crypto-tx-save']) assert.ok(form.includes(id), id)
  assert.match(form, /id="crypto-tx-save" disabled onclick="App\.saveCryptoTx\(/)
  assert.doesNotMatch(form, /w\.icon/, 'no wallet emoji in options')
  const check = slice(calm, 'App._cryptoTxCheckCalm = function (type, holdingId) {', '\n  }\n')
  for (const text of ['ใส่จำนวนใหม่ทั้งหมด', 'ใส่เหตุผลที่ปรับจำนวน', 'ใส่จำนวนเหรียญ', 'ใส่ราคาต่อเหรียญ', 'ขายเกินจำนวนที่ถืออยู่ไม่ได้', 'ยอดเงินในกระเป๋าที่เลือกไม่พอ']) assert.ok(check.includes(text), text)
  assert.match(check, /btn\.disabled = !!msg/)
  assert.match(app, /persist\(\)\n\s*App\.closeDynamicSheet\?\.\('crypto-tx-sheet'\)\n\s*App\.openCryptoPortfolioDetail\(holding\.id\)/)
})

test('Calm crypto: no emoji; CSS uses defined tokens only under .ui-v2', () => {
  assert.doesNotMatch(calm, EMOJI)
  assert.ok(cssBlock.length > 500)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  for (const m of cssBlock.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(defined.has(m[1]), m[1])
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
})
