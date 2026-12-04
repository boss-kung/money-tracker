const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')
const css = read('ui_v2.css')
const shell = css.slice(css.indexOf('Calm Minimal — Shared shell'))

test('shell CSS restyles the legacy primitives inside sub-screens and sheets', () => {
  assert.ok(shell.length > 0, 'shell block exists')
  for (const cls of ['.card', '.form-input', '.toggle', '.chip']) {
    assert.ok(shell.includes(`.ui-v2 #sub-screen ${cls}`), `${cls} in sub-screens`)
    assert.ok(shell.includes(`.ui-v2 .overlay ${cls}`), `${cls} in sheets`)
  }
  assert.doesNotMatch(css, /\.btn(?:-primary|-secondary|-outline|-danger|-sm)?(?![\w-])/, 'legacy .btn rules are gone: buttons use cm-btn')
  assert.match(css, /\.ui-v2 \.cm-btn \{[^}]*background: var\(--ink\)/, 'primary action is ink (spec §3 buttons)')
  assert.match(shell, /\.ui-v2 \.overlay \.sheet-handle/)
  for (const gone of ['sec-title', 'settings-row']) assert.doesNotMatch(css, new RegExp('\\.' + gone + '[^\\n{]*\\{'), `.${gone} is no longer emitted, so it has no rules`)
})

test('text arrows in shell headers become labelled glyphs', () => {
  const chrome = app.slice(app.indexOf('App._applyCalmChrome = function'), app.indexOf('let _calmChromeQueued'))
  assert.doesNotMatch(chrome, /classList\.contains\('ui-v2'\)/, 'no Calm check left')
  assert.match(app, /const CALM_CHROME_GLYPHS = \{ '←': \['chevL', 'กลับ'\], '✕': \['x', 'ปิด'\], '×': \['x', 'ปิด'\] \}/)
  assert.match(chrome, /if \(!btn\.getAttribute\('aria-label'\)\) btn\.setAttribute\('aria-label', glyph\[1\]\)/)
  assert.match(chrome, /\.sub-header \.btn-icon, \.sheet-header \.btn-icon/)
})

test('empty states use a 2.5D tile', () => {
  const empty = app.slice(app.indexOf('App._emptyState = function'), app.indexOf('// ── Calm Minimal shell chrome'))
  assert.match(empty, /MTIcons\.keyForEmoji\(icon\)/)
  assert.match(empty, /<div class="cm-empty">\$\{MTIcons\.tile\(key, \{ size: 'xl' \}\)\}/)
  assert.doesNotMatch(empty, /<div class="empty"><div class="empty-icon">/, 'legacy empty state removed')
})
