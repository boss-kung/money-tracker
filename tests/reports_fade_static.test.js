const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')

// Spec §6.1: a period or view switch blurs the report body in (Blur Fade); the
// same period with a new total rolls the hero figure. The motion is a CSS class
// (cm-bf) set by MTMotion.blurFade, never inline opacity cleared by a timer.
test('reports period switch uses MTMotion.blurFade, not inline opacity + setTimeout', () => {
  const hook = app.match(/MTScreenHooks\.register\('reports', 'motion\.period'[\s\S]*?\}, \{ priority: 900 \}\)/)
  assert.ok(hook, 'reports motion hook not found')
  const body = hook[0]
  // A coordinator redraw (suppressed) skips the entry fade but still rolls a new total.
  assert.match(body, /if \(before\.key !== key\) \{\s*if \(App\._suppressScreenAnimations\) return\s*m\.blurFade\(body, \{ max: 6 \}\)/)
  assert.match(body, /m\.roll\(hero, now\.hero, \{ from: before\.hero \}\)/, 'the roll spins from the old figure')
  assert.match(body, /!hero\.children\.length/, 'a hero with styled markup is not flattened by the roll')
  assert.doesNotMatch(body, /style\.opacity\s*=/)
  assert.doesNotMatch(body, /setTimeout/)
})

test('cm-bf keyframes blur and fade in; reduced motion turns them off', () => {
  assert.match(css, /\.ui-v2 \.cm-bf \{ animation: cm-bf [^}]*var\(--bf-d, 0ms\) both; \}/)
  assert.match(css, /@keyframes cm-bf \{ from \{ opacity: 0; filter: blur\(6px\);/)
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)', css.indexOf('Calm Minimal — Motion components')))
  assert.match(reduced.slice(0, 1200), /\.cm-bf/)
})
