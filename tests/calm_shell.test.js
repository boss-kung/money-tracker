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
  for (const cls of ['.card', '.sec-title', '.settings-row', '.btn-primary', '.btn-secondary', '.btn-danger', '.form-input', '.toggle', '.segmented-tab', '.chip']) {
    assert.ok(shell.includes(`.ui-v2 #sub-screen ${cls}`), `${cls} in sub-screens`)
    assert.ok(shell.includes(`.ui-v2 .overlay ${cls}`), `${cls} in sheets`)
  }
  assert.match(shell, /\.ui-v2 #sub-screen \.btn-primary[^{]*\{[^}]*var\(--ink\)/, 'primary action is ink (spec §3 buttons)')
  assert.match(shell, /\.ui-v2 \.overlay \.sheet-handle/)
})

test('text arrows in shell headers become labelled glyphs only under the flag', () => {
  const chrome = app.slice(app.indexOf('App._applyCalmChrome = function'), app.indexOf('let _calmChromeQueued'))
  assert.match(chrome, /if \(!document\.documentElement\.classList\.contains\('ui-v2'\) \|\| !window\.MTIcons\) return/)
  assert.match(app, /const CALM_CHROME_GLYPHS = \{ '←': \['chevL', 'กลับ'\], '✕': \['x', 'ปิด'\], '×': \['x', 'ปิด'\] \}/)
  assert.match(chrome, /if \(!btn\.getAttribute\('aria-label'\)\) btn\.setAttribute\('aria-label', glyph\[1\]\)/)
  assert.match(chrome, /\.sub-header \.btn-icon, \.sheet-header \.btn-icon/)
})

test('empty states use a 2.5D tile under the flag and keep the legacy markup otherwise', () => {
  const empty = app.slice(app.indexOf('App._emptyState = function'), app.indexOf('// ── Calm Minimal shell chrome'))
  assert.match(empty, /MTIcons\.keyForEmoji\(icon\)/)
  assert.match(empty, /<div class="cm-empty">\$\{MTIcons\.tile\(key, \{ size: 'xl' \}\)\}/)
  assert.match(empty, /<div class="empty"><div class="empty-icon">/)
})
