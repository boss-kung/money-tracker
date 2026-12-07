const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const block = app.slice(app.indexOf('// ── Goal wake slider'), app.indexOf('function openGoalFormCalm('))

test('the goal sheet carries the wake slider next to the typed monthly field', () => {
  assert.match(app, /\$\{goalWakeHtml\(\)\}\s*\n\s*<p class="cm-hint goal-monthly-hint" id="goal-monthly-hint"/)
  assert.match(app, /const p = App\.getGoalProgress\(draft\)\s*\n\s*goalWakeSync\(draft, p\)/)
  assert.match(block, /role="slider" tabindex="0" aria-labelledby="goal-wake-label"/)
  assert.match(block, /const input = document\.getElementById\('goal-monthly'\)[\s\S]{0,80}input\.value = v \? String\(v\) : ''/, 'the slider writes the saved input')
})

test('stale-clock fix: every frame reads the clock and loops until all bars settle', () => {
  const paint = block.slice(block.indexOf('function wakePaint()'), block.indexOf('function wakeSet('))
  assert.match(paint, /const now = performance\.now\(\)/)
  assert.match(paint, /const w = age < WAKE_MS \? Math\.pow\(1 - age \/ WAKE_MS, 2\) : 0/)
  assert.match(paint, /wake\.raf = moving \? requestAnimationFrame\(wakePaint\) : 0/)
  assert.match(block, /if \(!wake\.raf\) wake\.raf = requestAnimationFrame\(wakePaint\)/)
})

test('the scale never moves under the finger; finish month and suggestion follow the value', () => {
  assert.match(block, /if \(!wake\.driving && \(key !== wake\.key \|\| typed > wake\.max\)\)/)
  assert.match(block, /Math\.ceil\(p\.remaining \/ typed\)/)
  assert.match(block, /onTime \? 'ทันกำหนด' : 'ช้ากว่ากำหนด'/)
  assert.match(block, /`ใช้แบบแนะนำ: \$\{money\(v\)\} ต่อเดือน\$\{v > p\.suggestedMonthly \? ` \(ขั้นต่ำ \$\{money\(p\.suggestedMonthly\)\}\)` : ''\} · ทันก่อน \$\{deadline\}`/)
  for (const key of ['ArrowRight', 'ArrowLeft', 'PageUp', 'PageDown', 'Home', 'End']) assert.ok(block.includes(key), key)
})

test('CSS: bars rise by --w, tokens only; reduced motion drops the motion', () => {
  assert.match(css, /\.ui-v2 \.goal-wake-bars > i \{ --w: 0;[^}]*height: calc\(12px \+ var\(--w\) \* 30px\)/)
  assert.match(css, /\.ui-v2 \.goal-wake-bars > i\.is-on \{ height: calc\(26px \+ var\(--w\) \* 30px\); background: var\(--ink\); \}/)
  assert.match(css, /\.ui-v2 \.goal-suggest \{[^}]*min-height: 44px/)
  assert.match(block, /if \(mark && !wakeCalm\(\)\)/)
  assert.match(block, /if \(wakeCalm\(\)\) \{ wakeSet\(to, false\); return \}/)
})
