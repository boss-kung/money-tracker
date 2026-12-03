const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const Ledger = require('../ledger.js')
const app = read('app_v2.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const trade = slice(app, 'Investment buy / sell sheet (spec §4.5)', '// Stable extension Seam')

function loadTradeModule (state = {}) {
  const App = {}
  const S = { wallets: [], transactions: [], marketPrices: {}, ...state }
  const code = trade.slice(trade.indexOf(';(function () {'))
  vm.runInNewContext(code, { App, S, MTSafeRender: { escapeHtml: String, jsArg: JSON.stringify }, Calc: {} })
  return { App, S }
}

test('selling more than the wallet holds is an inline error, never a negative holding', () => {
  const { App } = loadTradeModule()
  const ok = { side: 'buy', units: 1, amount: 41000, cashWalletId: 'bank', maxSell: 0 }
  assert.deepEqual({ ...App._validateInvestTrade(ok) }, {})
  assert.equal(App._validateInvestTrade({ ...ok, side: 'sell', units: 5, maxSell: 1.5 }).units, 'ขายได้ไม่เกิน 1.5')
  assert.equal(App._validateInvestTrade({ ...ok, side: 'sell', units: 1.5, maxSell: 1.5 }).units, undefined)
  assert.ok(App._validateInvestTrade({ ...ok, units: 0 }).units)
  assert.ok(App._validateInvestTrade({ ...ok, amount: NaN }).amount)
  assert.ok(App._validateInvestTrade({ ...ok, cashWalletId: '' }).cash)
})

test('the sell limit gives back the units of the trade being edited', () => {
  const { App } = loadTradeModule()
  const w = { id: 'gold', type: 'gold', units: 1 }
  assert.equal(App._investTradeMaxSell(w, null), 1)
  assert.equal(App._investTradeMaxSell(w, { type: 'investment_sell', units: 0.5 }), 1.5)
  assert.equal(App._investTradeMaxSell(w, { type: 'investment_buy', units: 2 }), 0, 'never below zero')
})

test('gold quotes: buying uses the shop sell price, selling uses the buy-back price', () => {
  const { App } = loadTradeModule({ marketPrices: { thaiGold: { jewelryBuy: 40000, jewelrySell: 41000 } } })
  const w = { type: 'gold' }
  assert.equal(App._investTradeQuote(w, 'buy'), 41000)
  assert.equal(App._investTradeQuote(w, 'sell'), 40000)
})

test('a saved trade is the transaction shape the ledger already reconciles', () => {
  assert.match(trade, /type, walletId: w\.id, cashWalletId: state\.cashWalletId,\s*units, amount,/)
  assert.match(trade, /const ok = persist\('investment-trade'\)\s*if \(ok === false\) \{\s*S\.transactions = before/)
  const wallets = [{ id: 'bank', type: 'bank', openingBalance: 100000 }, { id: 'gold', type: 'gold', openingUnits: 0 }]
  const transactions = [
    { id: 'b', type: 'investment_buy', walletId: 'gold', cashWalletId: 'bank', units: 2, amount: 82000, date: '2026-12-01' },
    { id: 's', type: 'investment_sell', walletId: 'gold', cashWalletId: 'bank', units: 0.5, amount: 20000, date: '2026-12-02' }
  ]
  const flows = Ledger.compute({ transactions, wallets, today: '2026-12-03' })
  assert.equal(flows.cash.bank, -62000)
  assert.equal(flows.units.gold, 1.5)
})

test('an auto-written note is rebuilt when the trade is edited', () => {
  assert.match(trade, /note: source && !source\.noteAuto \? \(source\.note \|\| ''\) : ''/)
  assert.match(trade, /const noteAuto = !state\.note\.trim\(\)/)
})

test('edit and duplicate open the trade sheet; trades read as two-way in lists and CSV', () => {
  const routes = app.match(/if \(\(tx\.type === 'investment_buy' \|\| tx\.type === 'investment_sell'\) && App\.openInvestTrade && document\.documentElement\.classList\.contains\('ui-v2'\)\)/g) || []
  assert.equal(routes.length, 2, 'openEditTx and openDuplicateTx')
  assert.match(app, /App\.openInvestTrade\(tx\.walletId, tx\.type === 'investment_sell' \? 'sell' : 'buy', \{ txId: tx\.id \}\)/)
  assert.match(app, /App\.openInvestTrade\(tx\.walletId, tx\.type === 'investment_sell' \? 'sell' : 'buy', \{ copyFrom: tx\.id \}\)/)
  assert.match(app, /investment_buy:'ซื้อสินทรัพย์', investment_sell:'ขายสินทรัพย์'/)
  assert.match(app, /type === 'investment_buy' \|\| type === 'investment_sell'\) return '↔ ฿\*\*\*\*\*'/)
  assert.match(app, /t\.walletId === walletId \|\| t\.toWalletId === walletId \|\| t\.cashWalletId === walletId/, 'cash wallet history shows the trade')
  assert.match(app, /walletById\(t\.toWalletId \|\| t\.cashWalletId\)/)
})

test('wallet detail offers buy/sell for gold and FCD under the flag, without emoji', () => {
  assert.match(app, /App\.openInvestTrade\(\$\{MTSafeRender\.jsArg\(w\.id\)\}, 'buy'\)/)
  assert.match(app, /App\.openInvestTrade\(\$\{MTSafeRender\.jsArg\(w\.id\)\}, 'sell'\)/)
  assert.match(app, /wallet-gold-price/)
  assert.doesNotMatch(trade, /\p{Extended_Pictographic}/u)
  for (const name of [...trade.matchAll(/glyph\('([a-zA-Z]+)'/g)].map(m => m[1])) {
    assert.ok(icons.names.glyphs.includes(name), `${name} is an MTIcons glyph`)
  }
  assert.match(trade, /role="alert"/)
  assert.match(trade, /aria-invalid/)
})
