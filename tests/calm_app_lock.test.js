const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const lock = read('app_lock.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const calm = slice(lock, '// ── Calm Minimal App Lock (spec §4.9)', '  window.MTAppLock = {')
const api = slice(lock, '  window.MTAppLock = {', '\n})()')
const fn = name => slice(calm, `function ${name}(`, '\n  }\n')

test('App Lock renders only the Calm screens (no legacy fork)', () => {
  assert.doesNotMatch(lock, /isCalm\(/, 'no Calm/legacy fork left')
  assert.match(lock, /renderUnlockCalm\(message, config, waitSec, canUseBiometric, opts\)\n/)
  assert.match(lock, /function renderSetup\(\) \{\s*return startSetupCalm\('new'\)/)
  assert.doesNotMatch(lock, /function \w+\([^)]*\) \{\s*return \w+Calm\(\)\s*\}/, 'no forwarders to a *Calm helper')
  assert.ok(!lock.includes('id="mt-lock-pin-a"') && !lock.includes('saveSetup'), 'legacy two-input setup is gone')
  assert.match(lock, /MTAppLock\.verify\(\)/, 'explicit verify still exists')
})

test('unlock: dots match the saved length and a full entry is checked at once', () => {
  assert.match(fn('savedPinLength'), /len >= MIN_PIN_LENGTH && len <= MAX_PIN_LENGTH \? len : 0/)
  const press = fn('calmPress')
  assert.match(press, /if \(mode === 'unlock' && \(!config\?\.enabled \|\| Number\(config\.lockedUntil \|\| 0\) > now\(\)\)\) return/, 'no input during lockout')
  assert.match(press, /if \(!len \|\| enteredPin\.length !== len \|\| \(mode !== 'unlock' && mode !== 'current'\)\) return/, 'only an exact, known length auto-checks')
  assert.match(press, /const check = mode === 'unlock' \? verifyEnteredPin : verifyCurrentPin/)
  const unlock = fn('renderUnlockCalm')
  assert.match(unlock, /len \|\| waiting \? '' : `<button type="button" class="cm-btn cm-lock-submit" onclick="MTAppLock\.verify\(\)" disabled>ยืนยัน<\/button>`/, 'older locks without a saved length keep a confirm button')
  assert.match(unlock, /calmKeypad\(\{ left: canUseBiometric \? 'face' : '', disabled: waiting \}\)/, 'Face ID on the bottom-left key')
  assert.match(unlock, /`ใส่ผิด \$\{Number\(config\?\.failureCount \|\| 0\)\} ครั้ง`/)
  assert.match(unlock, /if \(waiting\) startLockoutCountdown\(Number\(config\.lockedUntil\)\)/)
  assert.match(fn('calmDots'), /is-error cm-shake/, 'wrong entry shakes')
})

test('setup and change PIN use the keypad in two steps', () => {
  const setup = fn('renderSetupCalm')
  assert.match(setup, /calmHead\(`\$\{setupStep\}\/2`\)/)
  assert.match(setup, /'รหัสไม่ตรงกัน ลองอีกครั้ง'/)
  assert.match(setup, /onclick="MTAppLock\.setupNext\(\)" disabled>\$\{action\}<\/button>/)
  const next = slice(api, '    setupNext() {', '    setupBack() {')
  assert.match(next, /if \(enteredPin !== setupFirst\) \{\s*enteredPin = ''\s*return renderSetupCalm\(\{ error: true \}\)/)
  assert.match(next, /return savePin\(pin, \{ kind: setupKind \}\)/)
  assert.match(api, /changePin\(\) \{\s*if \(readConfig\(\)\?\.enabled\) return renderCurrentPinCalm\(\{ purpose: 'change' \}\)/, 'current PIN first')
  assert.match(fn('verifyCurrentPin'), /if \(safeEqual\(hash, config\.hash\)\) \{\s*if \(currentFor === 'disable'\) \{ turnOff\(\); return true \}\s*startSetupCalm\('change'\)/)
  assert.match(fn('savePin'), /pinLength: pin\.length/)
})

test('settings is a sub-screen with rows, toggles and the lock-now / change actions', () => {
  const body = fn('lockSettingsBody')
  assert.match(body, /class="cm-toggle" role="switch" aria-checked=/)
  for (const call of ['MTAppLock.disable()', 'MTAppLock.toggleBiometric()', 'MTAppLock.toggleBackgroundLock()', 'MTAppLock.lockNow()', 'MTAppLock.changePin()', 'MTAppLock.showSetup()']) assert.ok(body.includes(call), call)
  assert.match(fn('renderSettings'), /window\.App\.openSubScreen\(`<div class="sub-header cm-subhead">[\s\S]*<h2>ล็อกแอป<\/h2>/)
  assert.match(api, /lockNow\(\) \{[\s\S]*?unlocked = false[\s\S]*?renderUnlock\('', \{ auto: false \}\)/, 'lock now does not open Face ID by itself')
  assert.match(lock, /cm-lock-cover[^`]*ข้อมูลถูกปิดไว้/, 'privacy cover')
})

test('keypad keys work by touch, mouse and keyboard; no emoji', () => {
  assert.match(fn('calmKey'), /onpointerdown="MTAppLock\.pressFromPointer\(event,'\$\{value\}'\)" onclick="if\(event\.detail===0\)MTAppLock\.press\('\$\{value\}'\)"/)
  assert.match(fn('onCalmKeydown'), /if \(\/\^\\d\$\/\.test\(event\.key\)\)/)
  assert.match(api, /document\.addEventListener\('keydown', onCalmKeydown\)/)
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  for (const g of ['face', 'bs', 'chevL', 'lock', 'key']) assert.ok(icons.names.glyphs.includes(g), g)
  for (const t of ['lock', 'faceid', 'clock']) assert.ok(icons.has(t), t)
})

test('App Lock CSS uses tokens only', () => {
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — App Lock (spec §4.9)')
  assert.ok(start > 0)
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}(?![\w-])/)
  for (const line of block.split('\n').filter(l => /^[^\s@}].*\{/.test(l))) assert.match(line, /^\.ui-v2 /, line)
  assert.match(block, /\.ui-v2 #mt-app-lock\.cm-lock \{ place-items: stretch; padding: 0; background: var\(--bg\);/)
  assert.match(block, /\.cm-lock-dots\.is-error > span\.on \{ background: var\(--expense\);/)
})
