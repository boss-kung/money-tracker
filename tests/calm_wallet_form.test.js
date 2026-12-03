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

const form = slice(app, 'const WF_TYPE_ICONS', 'App._syncWalletFormSections = function')
const select = slice(app, 'App._selectWalletType = function', 'App.saveWallet = function')

test('the Calm wallet form sits behind the ui-v2 flag and keeps the legacy markup', () => {
  assert.match(form, /const calm = document\.documentElement\.classList\.contains\('ui-v2'\) && !!window\.MTIcons/)
  assert.match(form, /class="cm-card wf-section"/)
  assert.match(form, /class="card card-pad" style="margin-bottom:12px;\$\{extraStyle\}"/, 'flag-off sections unchanged')
  assert.match(form, /\$\{TYPES\.map\(\(\[v,icon,lbl\]\) => `<button class="cat-btn/, 'flag-off emoji grid unchanged')
})

test('every wallet type keeps its id, handler and an MTIcons tile', () => {
  assert.match(form, /id="wf-type-grid" role="group"/)
  assert.match(form, /class="cat-btn wf-type-btn\$\{type===v\?' active':''\}" aria-pressed="\$\{type===v\}" onclick="App\._selectWalletType\('\$\{v\}'\)" data-type="\$\{v\}"/)
  const map = form.match(/const WF_TYPE_ICONS = (\{[^}]+\})/)[1]
  const keys = Object.fromEntries([...map.matchAll(/(\w+): '(\w+)'/g)].map(m => [m[1], m[2]]))
  for (const type of ['bank', 'cash', 'ewallet', 'credit', 'bnpl', 'gold', 'fcd']) {
    assert.ok(icons.has(keys[type]), `${type} → ${keys[type]} is an MTIcons icon`)
  }
  assert.match(select, /b\.setAttribute\('aria-pressed', String\(b\.dataset\.type === type\)\)/)
  for (const id of ['wf-name', 'wf-type', 'wf-balance', 'wf-limit', 'wf-cycle-day', 'wf-symbol', 'wf-units', 'wf-invest-acc', 'wf-cc-fields', 'wf-bnpl-fields']) {
    assert.ok(form.includes(`id="${id}"`), `${id} is still rendered`)
  }
})

test('no emoji reach the form under the flag', () => {
  assert.match(form, /\$\{calm \? '' : '💡 '\}/)
  assert.match(app, /hint\.innerHTML = mode !== 'shared' \? `<div class="form-hint v5-issuer-hint">\$\{document\.documentElement\.classList\.contains\('ui-v2'\) \? '' : '💡 '\}/)
  const previews = app.match(/previewEl\.innerHTML = `\$\{document\.documentElement\.classList\.contains\('ui-v2'\) \? '' : '📅 '\}/g) || []
  assert.equal(previews.length, 2)
  assert.match(form, /class="cm-btn danger-soft wf-delete" onclick="App\.deleteWallet/)
})

test('Calm form CSS uses tokens and is scoped to the form', () => {
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — Wallet form')
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/)
  assert.match(block, /\.ui-v2 #wallet-form-content \.v5-lm-tab\.active \{ background: var\(--thumb\) !important;/)
  assert.match(block, /\.wf-type-grid \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/, 'six types sit 3 + 3')
})
