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

const calm = slice(app, 'App._moreCalmSections = function', 'App.renderMore = function')
const legacy = slice(app, 'App.renderMore = function', 'App._filterMoreContent = function')
const actions = src => new Set([...src.matchAll(/onclick: (['"])(.*?)\1/g)].map(m => m[2]))

test('renderMore uses the Calm Minimal renderer only behind the ui-v2 flag', () => {
  assert.match(legacy, /if \(document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons\) \{\s*App\._renderMoreCalm\(content\)/)
  assert.match(legacy, /class="settings-row"/, 'legacy markup stays for flag-off users')
})

test('Calm More keeps every legacy entry except the retired accent picker', () => {
  const legacyActions = actions(legacy)
  assert.ok(legacyActions.size >= 30)
  // The dark-mode toggle moved into the Appearance screen (light / dark / system).
  const movedToAppearance = new Set(['App.toggleDark()'])
  for (const action of legacyActions) {
    if (movedToAppearance.has(action)) continue
    assert.ok(calm.includes(action), `${action} is still reachable in Calm More`)
  }
  assert.match(calm, /App\.openAppearanceScreen\(\)/)
  assert.doesNotMatch(calm, /setAccent/, 'Calm Minimal has one --primary (spec §4.10)')
  for (const id of ['finance-summary-row', 'shortcut-token-settings', 'import-file-v5b', 'more-search']) {
    assert.ok(calm.includes(id), `${id} kept for existing hooks`)
  }
  assert.match(calm, /App\.resetData\(\)/)
  assert.match(calm, /MTAppLock\.lockNow\(\)/)
  assert.match(calm, /App\._tapDemoEntry/)
})

test('Calm More uses real icons and no emoji', () => {
  const keys = [...calm.matchAll(/icon: '([a-zA-Z]+)'/g)].map(m => m[1])
  assert.ok(keys.length >= 30)
  for (const key of keys) assert.ok(icons.has(key), `${key} is an MTIcons icon`)
  for (const name of [...calm.matchAll(/I\.glyph\('([a-zA-Z]+)'/g)].map(m => m[1])) {
    assert.ok(icons.names.glyphs.includes(name), `${name} is an MTIcons glyph`)
  }
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
})

test('More hooks understand both the legacy and the Calm Minimal markup', () => {
  const filter = slice(app, 'App._filterMoreContent = function', '// ── 4. Alert dedup')
  assert.match(filter, /'\.settings-row, \.more-row'/)
  assert.match(filter, /'\.sec-title, \.more-sec-label'/)
  assert.match(app, /btn\.setAttribute\('aria-pressed'/)
  assert.match(app, /row\.querySelector\('\.s-value, \.cm-row-value'\)/, 'finance brief updates either row')
  assert.match(read('notifications_v2.js'), /querySelectorAll\('\.sec-title, \.more-sec-label'\)/)
  assert.match(read('onboarding.js'), /querySelectorAll\('\.sec-title, \.more-sec-label'\)/)
  assert.match(read('demo/demo_overrides.js'), /\.more-row, \.more-sec-label/)
})

test('applyTheme drops the inline accent while the flag is on', () => {
  const theme = slice(app, 'function applyTheme()', '// ── Toast')
  assert.match(theme, /classList\.contains\('ui-v2'\)\) document\.documentElement\.style\.removeProperty\('--primary'\)/)
})
