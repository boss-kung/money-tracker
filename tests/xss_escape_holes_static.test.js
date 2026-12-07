const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')

test('openCCPay escapes wallet name/icon before interpolating into <option> and header HTML', () => {
  const fnStart = app.indexOf('openCCPay(cardId')
  assert.ok(fnStart >= 0, 'openCCPay not found')
  const fnBody = app.slice(fnStart, app.indexOf('\n  },', fnStart))
  assert.equal(/\$\{w\.name\}/.test(fnBody), false, 'wallet name must not be interpolated raw — wallet names are user-controlled (including via JSON import) and this renders via innerHTML')
  assert.match(fnBody, /\$\{esc\(w\.name\)\}/, 'wallet name in the source-wallet <option> must be escaped')
  assert.match(fnBody, /\$\{esc\(card\.name\)\}/, 'card name in the header must be escaped')
})

test('App._withUndo never parses its label as HTML — closes off every call site at once', () => {
  const fnStart = app.indexOf('App._withUndo = function')
  assert.ok(fnStart >= 0, '_withUndo not found')
  const fnBody = app.slice(fnStart, app.indexOf('App._doUndo = function', fnStart))
  // It is called with raw user-controlled names/labels (removed.name, g.merchant, r.name, etc.)
  assert.doesNotMatch(fnBody, /innerHTML/)
  assert.match(fnBody, /T\.undo\(String\(label \?\? ''\)/)
  const toastSrc = fs.readFileSync(path.join(__dirname, '..', 'toast_v2.js'), 'utf8')
  assert.match(toastSrc, /querySelector\('\.cm-toast-title'\)\.textContent = it\.text/)
  assert.match(toastSrc, /small\.textContent = it\.sub/)
  assert.doesNotMatch(toastSrc, /innerHTML[^\n]*it\.(text|sub|raw)/)
})
