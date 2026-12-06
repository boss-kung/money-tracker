const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const block = app.slice(app.indexOf(';(function cycleRuler() {'), app.indexOf('// ── CCB due-date mode helpers'))

// Builds App._cycleRange from the source, without a DOM.
function cycleRange() {
  const head = block.slice(0, block.indexOf('    App._cycleRulerHtml'))
  const body = head.replace(';(function cycleRuler() {', '') + '\n return App._cycleRange'
  return new Function('App', body)({})
}
const ymd = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`

test('the cycle range runs from the day after the last cut to the next cut', () => {
  const range = cycleRange()
  let r = range(25, new Date(2026, 11, 6))
  assert.equal(ymd(r.start), '2026-11-26')
  assert.equal(ymd(r.end), '2026-12-25')
  assert.equal(r.daysLeft, 19)
  r = range(5, new Date(2026, 11, 6))
  assert.equal(ymd(r.start), '2026-12-6')
  assert.equal(ymd(r.end), '2027-1-5')
  r = range(6, new Date(2026, 11, 6))
  assert.equal(r.daysLeft, 0, 'cut day is today')
})

test('a cut day past the month end uses the last day of that month', () => {
  const r = cycleRange()(31, new Date(2027, 1, 10))
  assert.equal(ymd(r.start), '2027-2-1')
  assert.equal(ymd(r.end), '2027-2-28')
})

test('both cut-day fields use the ruler and keep their saved ids', () => {
  assert.match(app, /App\._cycleRulerHtml\('wf-cycle-day', w\?\.cycleDay, '_refreshDueDatePreview'\)/)
  assert.match(app, /App\._cycleRulerHtml\('ccb-cycleDay', w\.cycleDay, '_refreshCCBDueDatePreview'\)/)
  assert.match(block, /<input type="hidden" id="\$\{esc\(inputId\)\}" value="\$\{day\}">/)
})

test('the ruler is a keyboard slider with step buttons, inertia and a live range', () => {
  assert.match(block, /role="slider" tabindex="0" aria-label="วันตัดรอบบัญชี"/)
  assert.match(block, /aria-valuemin="\$\{MIN\}" aria-valuemax="\$\{MAX\}"/)
  for (const key of ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']) assert.ok(block.includes(key), key)
  assert.match(block, /data-step="-1"/)
  assert.match(block, /data-step="1"/)
  assert.match(block, /const coast = drag\.pos - \(v \* COAST_MS\) \/ STEP/)
  assert.match(block, /class="cycle-ruler-hint" aria-live="polite"/)
  assert.match(block, /รอบปัจจุบัน/)
  assert.match(block, /if \(typeof fn === 'function'\) fn\.call\(App\)/, 'a change refreshes the due-date preview')
})

test('ruler CSS: 44px steps, settle and bump calm down under reduced motion', () => {
  assert.match(css, /\.ui-v2 \.cycle-ruler-step \{[^}]*width: 44px; height: 44px/)
  assert.match(css, /\.ui-v2 \.cycle-ruler-strip \{[^}]*translateX\(calc\(var\(--pos\) \* -22px\)\)/)
  assert.match(css, /\.ui-v2 \.cycle-ruler-needle \{[^}]*background: var\(--primary\)/)
  const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{[^@]*cycle-ruler[^@]*\}/)?.[0] || ''
  assert.match(reduced, /\.cycle-ruler\.is-settling \.cycle-ruler-strip \{ transition: none; \}/)
  assert.match(reduced, /\.cycle-ruler-num\.is-bump \{ animation: none; \}/)
})
