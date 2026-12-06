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

const sync = slice(app, 'function syncAddTxAmountUI() {', 'function initRecurringDefaults()')
const amount = slice(app, 'App._renderAddTxAmount = function() {', 'App._calcOp = function(op)')
const calmAmount = amount.slice(amount.indexOf('const I = window.MTIcons'))
const detail = slice(app, 'App._renderAddTxDetail = function() {', 'App._fetchJsonp = function')

test('the amount step is Calm and keeps the calculator hooks', () => {
  assert.ok(!/isCalmAddTx/.test(app), 'no Calm check left')
  for (const hook of ['data-role="tx-amount-display"', 'data-role="tx-amount-clear"', 'data-role="calc-expr-hint"', 'data-role="tx-next-btn"', 'class="numpad"', 'class="calc-op-row"', 'data-calc-eval="1"', 'data-numpad-key="${esc(k)}"', 'onclick="App._goToDetail()"', 'onclick="App._clearTxAmount()"']) {
    assert.ok(calmAmount.includes(hook), hook)
  }
  assert.match(calmAmount, /data-calc-op="\$\{op\}"/, 'operators keep their raw value for the calculator')
  assert.match(calmAmount, /class="type-tab type-\$\{v\}\$\{S\.tx\.type === v \? ' active' : ''\}" aria-pressed="\$\{S\.tx\.type === v\}" onclick="App\._setTxType\('\$\{v\}'\)"/)
  assert.match(calmAmount, /App\._bindAddTxAmountEvents\(\)\n\s*\}\s*$/)
  assert.doesNotMatch(amount, /<span aria-hidden="true">\$\{i\}<\/span> \$\{l\}<\/button>/, 'legacy tabs removed')
})

test('amounts use the spec sign; the Calm next button has no inline colour', () => {
  assert.match(calmAmount, /S\.tx\.type === 'expense' \? '\\u2212'/)
  assert.match(sync, /S\.tx\.type === 'expense' \? \('\\u2212'\)/)
  assert.match(sync, /nextBtn\.classList\.toggle\('is-empty', !canNext\)\n\s*return true/)
  assert.doesNotMatch(calmAmount, /#[0-9a-fA-F]{3,8}\b/)
  assert.match(detail, /const sign = type === 'income' \? '\+' : type === 'expense' \? \('\\u2212'\) : ''/)
})

test('detail: category tiles keep their handler and a label hook; no emoji', () => {
  assert.doesNotMatch(detail, /const calm = /, 'no Calm check left')
  assert.match(detail, /id="cat-grid" class="cat-strip-calm"/)
  assert.match(detail, /onclick="App\._selectCat\(\$\{MTSafeRender\.jsArg\(c\.id\)\}\)"><span class="cat-icon">\$\{CI\.tile\(CI\.iconFor\(c, 'other'\)\)\}<\/span><span class="cat-label">/)
  assert.equal((app.match(/querySelector\('\.cat-label'\) \|\| /g) || []).length, 2, 'the "อื่น" ordering hook reads the label, not the tile')
  assert.doesNotMatch(detail, /optIcon/, 'wallet option emoji helper removed')
  assert.match(detail, /\$\{CI\.glyph\('refresh', 16\)\}/)
  assert.match(detail, /\$\{CI\.glyph\('cal', 16\)\}/)
  assert.match(detail, /ยังไม่ถึงยอด/)
  assert.doesNotMatch(detail, /🔒/)
  for (const name of ['edit', 'refresh', 'cal', 'x', 'bs']) assert.ok(icons.names.glyphs.includes(name), name)
  for (const id of ['tx-channel', 'tx-wallet', 'tx-towallet', 'tx-merchant', 'tx-date', 'tx-note']) assert.ok(detail.includes(`id="${id}"`), id)
})

test('detail: save stays on App.saveTx and keeps the transfer guard', () => {
  assert.match(detail, /class="cm-btn tx-save-btn"\$\{hasEnoughForTransfer \? '' : ' disabled'\} onclick="App\.saveTx\(\)"/)
  assert.match(detail, /onclick="App\._backToAmount\(\)">แก้จำนวน<\/button>/)
  assert.doesNotMatch(detail, /<button class=\"btn btn-secondary\" onclick=\"App\._backToAmount\(\)\">← แก้จำนวน<\/button>/, 'legacy actions removed')
})

test('Calm add-tx CSS uses tokens only', () => {
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — Add / edit transaction')
  assert.ok(start > 0)
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}(?![\w-])/, 'no hex colours (ids like #add-tx-content are fine)')
  assert.match(block, /\.ui-v2 \.add-amount-calm \.amount-display \{ font-size: 50px;/)
  assert.match(block, /\.cat-strip-calm \.cm-tile \{ width: 52px; height: 52px;/)
})

test('amount pad: typed digit springs in, ghost decimals, presets, shake on refusal', () => {
  const vm = require('node:vm')
  const src = slice(app, '  function amountPadHtml(prefix, display, fresh) {', '  App._amountFreshIndex = amountFreshIndex')
  const ctx = { esc: s => String(s).replace(/</g, '&lt;'), App: {} }
  vm.runInNewContext(src, ctx)
  const html = ctx.amountPadHtml('−฿', '1,20', 3)
  assert.match(html, /<span class="amt-sym">−฿<\/span>/)
  assert.equal((html.match(/class="amt-ch/g) || []).length, 4)
  assert.match(html, /<span class="amt-ch is-new">0<\/span><span class="amt-ghost" aria-hidden="true">\.00<\/span>$/)
  assert.match(ctx.amountPadHtml('฿', '12.5', -1), /amt-ghost" aria-hidden="true">0</)
  assert.doesNotMatch(ctx.amountPadHtml('฿', '12.50', -1), /amt-ghost/)
  assert.equal((ctx.amountPadHtml('฿', '100', 'all').match(/is-new/g) || []).length, 3)
  assert.equal(ctx.amountFreshIndex('12', '120', '120'), 2)
  assert.equal(ctx.amountFreshIndex('1,20'.replace(',', ''), '1205', '1,205'), 4)
  assert.equal(ctx.amountFreshIndex('0', '7', '7'), 0)
  assert.equal(ctx.amountFreshIndex('120', '12', '12'), -1, 'backspace does not animate')
  assert.match(calmAmount, /onclick="App\._padPreset\(\$\{n\}\)">฿\$\{n\}<\/button>/)
  assert.match(calmAmount, /\[50, 100, 500\]/)
  const numpad = slice(app, '  _numpad(key) {', '  _goToDetail() {')
  assert.equal((numpad.match(/App\._padReject\?\.\(\)/g) || []).length, 3, 'a second dot, a digit over the limit, backspace on nothing')
  assert.match(app, /MTScreenHooks\.register\('transactionSave', 'addtx\.saved-check'[\s\S]{0,120}if \(context\.result !== true\) return/)
  const css = read('ui_v2.css')
  assert.match(css, /\.ui-v2 #add-tx-content \.tx-save-btn\.is-saved \{[^}]*background: var\(--income\) !important;/)
  const motion = css.slice(css.indexOf('Calm Minimal — Motion components'))
  assert.match(motion.slice(motion.indexOf('@media (prefers-reduced-motion: reduce)')).slice(0, 900), /\.amt-ch\.is-new \{ animation: none; \}/)
  assert.match(css, /body:has\(\.overlay\.open\) #toast-container \{ bottom: auto !important;/)
})
