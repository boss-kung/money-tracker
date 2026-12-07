const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const T = require('../toast_v2.js')

test('toast text drops emoji but never ends up empty', () => {
  assert.equal(T.clean('⚠️ 🍔 อาหาร เกินงบแล้ว! (104%)'), 'อาหาร เกินงบแล้ว! (104%)')
  assert.equal(T.clean('🎉'), '🎉')
  assert.equal(T.clean(null), '')
})

test('toast types map to the four tones and loading', () => {
  assert.equal(T.toneOf('success'), 'ok')
  assert.equal(T.toneOf('error'), 'error')
  assert.equal(T.toneOf('warning'), 'warn')
  assert.equal(T.toneOf('loading'), 'loading')
  assert.equal(T.toneOf('whatever'), 'info')
})

test('stack: the front toast is whole, two peek behind, the rest hide', () => {
  assert.deepEqual(T.stackPose(0, 3), { y: 0, scale: 1, opacity: 1, front: true, hidden: false })
  assert.deepEqual(T.stackPose(1, 3), { y: -10, scale: 0.95, opacity: 0.88, front: false, hidden: false })
  assert.equal(T.stackPose(3, 5).opacity, 0)
  assert.equal(T.stackPose(3, 5).hidden, true)
})

test('swipe: sideways past 90px dismisses, up/down past 36px cycles', () => {
  assert.equal(T.dragAxis(3, 4), null, 'a tap is not a drag')
  assert.equal(T.dragAxis(30, 4), 'x')
  assert.equal(T.dragAxis(3, -20), 'y')
  assert.equal(T.swipeOutcome('x', 120, 0), 'dismiss-right')
  assert.equal(T.swipeOutcome('x', -95, 0), 'dismiss-left')
  assert.equal(T.swipeOutcome('x', 60, 0), null, 'a short swipe springs back')
  assert.equal(T.swipeOutcome('y', 0, -40), 'next')
  assert.equal(T.swipeOutcome('y', 0, 40), 'prev')
  assert.deepEqual(T.cycle([1, 2, 3], 1), [2, 3, 1])
  assert.deepEqual(T.cycle([1, 2, 3], -1), [3, 1, 2])
  assert.deepEqual(T.cycle([1], 1), [1])
})

test('auto-dismiss: 6s life, paused while held, hovered, hidden or for 3s after a touch', () => {
  assert.equal(T.LIFE, 6000)
  assert.equal(T.UNDO, 5000)
  const now = 100000
  assert.equal(T.paused({ touchedAt: 0 }, now), false)
  assert.equal(T.paused({ down: true }, now), true)
  assert.equal(T.paused({ hover: true }, now), true)
  assert.equal(T.paused({ hidden: true }, now), true)
  assert.equal(T.paused({ touchedAt: now - 2900 }, now), true)
  assert.equal(T.paused({ touchedAt: now - 3100 }, now), false)
})

test('toast() and App._withUndo go through the shared stack', () => {
  const app = read('app_v2.js')
  assert.match(app, /function toast\(msg, type = 'info', opts = \{\}\) \{\n  \/\/ [^\n]*\n  if \(typeof window !== 'undefined' && window\.MTToast\?\.show\) return window\.MTToast\.show\(msg, \{ \.\.\.opts, type \}\)/)
  const undo = app.slice(app.indexOf('App._withUndo = function'), app.indexOf('App._doUndo = function'))
  assert.match(undo, /T\.undo\(String\(label \?\? ''\), \{ onUndo: \(\) => App\._doUndo\(\), onCommit: \(\) => state\._commit\(\) \}\)/)
  assert.match(undo, /if \(state\._done\) return/, 'a commit runs once')
  assert.doesNotMatch(app, /_patchToast/, 'toast exits live in toast_v2.js')
  for (const html of ['index.html', 'demo/index.html']) {
    const src = read(html)
    assert.ok(src.indexOf('motion_v2.js') < src.indexOf('toast_v2.js') && src.indexOf('toast_v2.js') < src.indexOf('app_v2.js'), `${html} loads the toast before the app`)
  }
  assert.ok(require('../release_manifest.js').coreAssets.includes('./toast_v2.js'))
})

test('toast markup: helper-free, 44px controls, swap icon, undo ring, retry', () => {
  const src = read('toast_v2.js')
  assert.match(src, /glyph\('swap', 20\)/)
  assert.match(src, /ข้อความถัดไป \(\$\{k \+ 1\} จาก \$\{n\}\)/)
  assert.match(src, /aria-label="ปิดข้อความนี้"/)
  assert.match(src, /label: 'เลิกทำ'/)
  assert.match(src, /label: 'ลองใหม่', keep: true/)
  assert.match(src, /el\.inert = !pose\.front/, 'toasts behind the front one are out of the tab order')
  assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{3,8}\b/i)
})

test('toast CSS: tokens only, stack transforms, reduced motion', () => {
  const css = read('ui_v2.css')
  const block = css.slice(css.indexOf('Calm Minimal — Toast, undo toast and dialog'), css.indexOf('Calm Minimal — Header B'))
  assert.doesNotMatch(block.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{3,8}\b/i)
  assert.match(block, /transform: translate\(var\(--tx, 0px\), var\(--ty, 0px\)\) scale\(var\(--sc, 1\)\) rotate\(var\(--rot, 0deg\)\)/)
  assert.match(block, /\.is-paused \.cm-toast-ring-fill \{ animation-play-state: paused; \}/)
  assert.doesNotMatch(block, /#mt-undo-bar/)
  const reduced = block.slice(block.indexOf('@media (prefers-reduced-motion: reduce)'))
  for (const cls of ['toast.cm-toast', 'cm-toast-spin', 'cm-toast-check']) assert.match(reduced, new RegExp('\\.' + cls.replace('.', '\\.')))
  assert.match(css, /--warn-on-ink: #E8B44E;/)
  assert.match(css, /--warn-on-ink: #985C06;/)
})
