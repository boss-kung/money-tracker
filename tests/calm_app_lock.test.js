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

test('Calm App Lock sits behind the flag; the legacy screens stay for flag-off', () => {
  assert.match(calm, /function isCalm\(\) \{\s*return !!\(document\.documentElement\?\.classList\.contains\('ui-v2'\) && window\.MTIcons\)/)
  assert.match(lock, /if \(isCalm\(\)\) \{\s*renderUnlockCalm\(message, config, waitSec, canUseBiometric, opts\)/)
  assert.match(lock, /function renderSetup\(\) \{\s*if \(isCalm\(\)\) return startSetupCalm\('new'\)/)
  assert.match(lock, /function renderSettings\(\) \{\s*if \(isCalm\(\) && typeof window\.App\?\.openSubScreen === 'function'\) return renderSettingsCalm\(\)/)
  assert.ok(lock.includes('<input class="form-input" id="mt-lock-pin-a"'), 'legacy two-input setup kept')
  assert.match(lock, /MTAppLock\.verify\(\)/, 'explicit verify still exists')
  assert.match(api, /const overlay = document\.getElementById\('mt-app-lock'\)\n\s*if \(mode === 'unlock' && !unlocked && overlay && overlay\.classList\.contains\('cm-lock'\) !== isCalm\(\)\) renderUnlock\('', \{ auto: false \}\)/, 'boot lock redraws once init has applied the flag')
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
  assert.match(api, /changePin\(\) \{\s*if \(isCalm\(\) && readConfig\(\)\?\.enabled\) return renderCurrentPinCalm\(\)/, 'current PIN first')
  assert.match(fn('verifyCurrentPin'), /if \(safeEqual\(hash, config\.hash\)\) \{\s*startSetupCalm\('change'\)/)
  assert.match(api, /if \(pinA !== pinB\) return notify\('รหัสทั้งสองช่องไม่ตรงกัน', 'warn'\)\s*return savePin\(pinA\)/, 'legacy save shares the same writer')
  assert.match(fn('savePin'), /pinLength: pin\.length/)
})

test('settings is a sub-screen with rows, toggles and the lock-now / change actions', () => {
  const body = fn('lockSettingsBody')
  assert.match(body, /class="cm-toggle" role="switch" aria-checked=/)
  for (const call of ['MTAppLock.disable()', 'MTAppLock.toggleBiometric()', 'MTAppLock.toggleBackgroundLock()', 'MTAppLock.lockNow()', 'MTAppLock.changePin()', 'MTAppLock.showSetup()']) assert.ok(body.includes(call), call)
  assert.match(fn('renderSettingsCalm'), /window\.App\.openSubScreen\(`<div class="sub-header cm-subhead">[\s\S]*<h2>ล็อกแอป<\/h2>/)
  assert.match(api, /lockNow\(\) \{\s*lockForPrivacy\(\)\s*if \(readConfig\(\)\?\.enabled\) unlocked = false/)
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
