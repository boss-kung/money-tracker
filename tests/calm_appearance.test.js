const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

// The pure theme helpers, run against a fake state and window.
const themeSrc = slice(app, 'const THEME_MODES', 'let _systemThemeBound')
function theme (settings, win = {}) {
  // eslint-disable-next-line no-new-func
  return new Function('S', 'window', `${themeSrc}; return { themeMode, effectiveDarkMode }`)({ settings }, win)
}
const prefers = dark => ({ matchMedia: () => ({ matches: dark }) })

test('existing data keeps its theme until a mode is picked', () => {
  assert.equal(theme({ darkMode: true }).themeMode(), 'dark')
  assert.equal(theme({ darkMode: false }).themeMode(), 'light')
  assert.equal(theme({}).themeMode(), 'light')
  assert.equal(theme({ darkMode: true, themeMode: 'nonsense' }).themeMode(), 'dark', 'unknown values fall back')
  assert.equal(theme({ darkMode: true, themeMode: 'light' }).effectiveDarkMode(), false, 'an explicit mode wins')
})

test('system mode follows prefers-color-scheme and is safe without matchMedia', () => {
  assert.equal(theme({ themeMode: 'system' }, prefers(true)).effectiveDarkMode(), true)
  assert.equal(theme({ themeMode: 'system' }, prefers(false)).effectiveDarkMode(), false)
  assert.equal(theme({ themeMode: 'system' }, {}).effectiveDarkMode(), false)
  assert.equal(theme({ themeMode: 'system' }, { matchMedia: () => { throw new Error('x') } }).effectiveDarkMode(), false)
})

test('applyTheme uses the effective mode and listens for system changes', () => {
  const apply = slice(app, 'let _systemThemeBound', '// ── Toast')
  assert.match(apply, /classList\.toggle\('dark', effectiveDarkMode\(\)\)/)
  assert.match(apply, /bindSystemThemeListener\(\)/)
  assert.match(apply, /if \(themeMode\(\) !== 'system'\) return/)
  assert.match(apply, /addEventListener\('change', onChange\)/)
})

test('setThemeMode validates the mode and keeps darkMode in step', () => {
  const set = slice(app, 'setThemeMode(mode) {', '\n  },')
  assert.match(set, /if \(!THEME_MODES\.includes\(mode\)\) return/)
  assert.match(set, /S\.settings\.darkMode = effectiveDarkMode\(\)/)
  assert.match(set, /persist\(\); applyTheme\(\)/)
  assert.match(app, /toggleDark\(\) \{\s*App\.setThemeMode\(effectiveDarkMode\(\) \? 'light' : 'dark'\)/)
})

test('Appearance screen offers light, dark and system only', () => {
  const screen = slice(app, 'App._appearanceBody = function', 'App._renderMoreCalm = function')
  assert.match(screen, /\['light', 'dark', 'system'\]\.map/)
  assert.match(screen, /aria-pressed=/)
  assert.match(screen, /App\._setThemeModeAt\('\$\{key\}', event\)/, 'the new theme reveals from the tap point (spec §6.1)')
  assert.match(app, /App\._setThemeModeAt = function \(mode, event\) \{[\s\S]{0,120}const apply = \(\) => App\.setThemeMode\(mode\)\s*if \(!m\) return apply\(\)/, 'still sets the theme without motion_v2.js')
  assert.match(screen, /ซ่อนยอดเงินได้จากปุ่มตาที่หน้าหลัก/)
  assert.doesNotMatch(screen, /setAccent|accentColor/)
  assert.doesNotMatch(screen, /\p{Extended_Pictographic}/u)
  assert.match(app, /label: 'รูปลักษณ์'[^\n]*onclick: 'App\.openAppearanceScreen\(\)'/)
})

test('theme preview swatches are tokens defined for both modes', () => {
  const css = read('ui_v2.css')
  const block = sel => {
    const start = css.indexOf(`${sel} {`)
    return css.slice(start, css.indexOf('}', start))
  }
  for (const name of ['--theme-light-bg', '--theme-light-ink', '--theme-dark-bg', '--theme-dark-ink']) {
    const light = block('html.ui-v2').match(new RegExp(`${name}:\\s*([^;]+);`))
    const dark = block('html.ui-v2.dark').match(new RegExp(`${name}:\\s*([^;]+);`))
    assert.ok(light && dark, `${name} in both blocks`)
    assert.equal(light[1], dark[1], `${name} is the same swatch in both modes`)
  }
})
