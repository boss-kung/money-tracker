const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const Snd = require('../sounds_v2.js')

test('feedback sounds are off by default and fall back to กลาง', () => {
  assert.deepEqual(Snd.prefsOf(undefined), { on: false, level: 'mid' })
  assert.deepEqual(Snd.prefsOf({}), { on: false, level: 'mid' })
  assert.deepEqual(Snd.prefsOf({ sounds: { on: 'yes', level: 'loud' } }), { on: false, level: 'mid' }, 'only a real true turns them on')
  assert.deepEqual(Snd.prefsOf({ sounds: { on: true, level: 'high' } }), { on: true, level: 'high' })
  assert.deepEqual(Object.keys(Snd.LEVELS), ['low', 'mid', 'high'])
  assert.deepEqual(Object.values(Snd.LEVEL_LABELS), ['เบา', 'กลาง', 'ดัง'])
  assert.deepEqual(Snd.names, ['paid', 'till', 'tick'])
})

test('play stays silent when off, unknown or without Web Audio', () => {
  assert.equal(Snd.play('paid'), false, 'off by default')
  assert.equal(Snd.play('nope', { preview: true }), false)
  assert.equal(Snd.play('paid', { preview: true }), false, 'no AudioContext in node')
})

test('play schedules short tones with a soft attack when on', () => {
  const made = []
  const param = () => ({ setValueAtTime () {}, exponentialRampToValueAtTime (v) { made.push(v) } })
  globalThis.AudioContext = class {
    constructor () { this.currentTime = 0; this.state = 'running'; this.destination = {} }
    createOscillator () { return { frequency: param(), connect: n => n, start () {}, stop () {} } }
    createGain () { return { gain: param(), connect: n => n } }
  }
  globalThis.App = { _getState: () => ({ settings: { sounds: { on: true, level: 'low' } } }) }
  try {
    assert.equal(Snd.play('paid'), true)
    assert.ok(made.every(v => v > 0 && v <= 0.22 * 0.35 + 1e-9), 'level scales the peak')
    assert.equal(Snd.play('tick'), true)
    assert.equal(Snd.play('tick'), false, 'ticks are throttled')
  } finally {
    delete globalThis.AudioContext
    delete globalThis.App
  }
})

test('settings: row in ทั่วไป, sub-screen with toggle, level segment and previews', () => {
  const app = read('app_v2.js')
  assert.match(app, /\{ icon: 'bell', label: 'เสียงตอบสนอง', [^}]*onclick: 'App\.openSoundSettings\(\)' \}/)
  assert.match(app, /role="switch" aria-checked="\$\{p\.on \? 'true' : 'false'\}" aria-label="เปิดเสียงตอบสนอง"/)
  assert.match(app, /class="cm-seg sound-level/)
  assert.match(app, /aria-label="ฟังเสียง \$\{name\}"/)
  assert.match(app, /S\.settings\.sounds = \{ on: !!on, level: p\.level \}/)
  assert.match(app, /window\.MTSound\?\.play\('tick', \{ preview: true, level \}\)/)
})

test('sounds play where the moment happens, guarded when the module is missing', () => {
  const app = read('app_v2.js')
  assert.match(app, /toast\('บันทึกการจ่ายและสร้างรายการรายจ่ายแล้ว', 'success'\)\n\s*window\.MTSound\?\.play\('paid'\)/)
  assert.match(app, /if \(!existingTx\) \{ App\._playSound\?\.\('paid'\); App\._markNeedDone\?\.\(card\.id\) \}/, 'a card payment, wherever it was made')
  assert.match(app, /App\._markNeedDone\?\.\(id\)\n\s*window\.MTSound\?\.play\(tx\.type === 'income' \? 'till' : 'paid'\)/, 'a recurring row recorded from ต้องจัดการ')
  assert.match(app, /if \(context\.metadata\.transactionType === 'income'\) window\.MTSound\?\.play\('till'\)/)
  assert.match(read('statement_import.js'), /window\.MTSound\?\.play\('till'\)\n\s*App\._withUndo\(`นำเข้า/)
  for (const html of ['index.html', 'demo/index.html']) assert.match(read(html), /sounds_v2\.js\?v=/)
  assert.ok(require('../release_manifest.js').coreAssets.includes('./sounds_v2.js'))
})

test('sound CSS: tokens only and a reduced-motion rule', () => {
  const css = read('ui_v2.css')
  const block = css.slice(css.indexOf('/* Feedback sounds (App.openSoundSettings)'), css.indexOf('.ui-v2 .sound-note'))
  assert.ok(block.length > 100)
  assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b/i)
  const after = css.slice(css.indexOf('.ui-v2 .sound-note'))
  assert.match(after.slice(0, 400), /prefers-reduced-motion[\s\S]*\.cm-wave i/)
})
