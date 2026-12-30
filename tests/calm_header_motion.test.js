const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')
const css = read('ui_v2.css')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

test('Header B collapses a route page title into a bar with the key figure', () => {
  const header = slice(app, 'App._headerB = function', 'App._toggleTxFlag = function')
  assert.doesNotMatch(header, /classList\.contains\('ui-v2'\)/, 'no Calm check left')
  assert.match(header, /bar\.setAttribute\('aria-hidden', 'true'\)/, 'the page h1 stays the accessible title')
  assert.match(header, /if \(!scroller\._cmHeaderB\)/, 'one scroll listener per page across re-renders')
  assert.match(header, /requestAnimationFrame/)
  assert.match(header, /typeof figure === 'function' \? figure\(\) : figure/)
  assert.match(header, /\.textContent = title/, 'title is text, never HTML')
  assert.match(header, /prefers-reduced-motion: reduce/)
  assert.match(app, /App\._renderMoreCalm\(content\)\s*App\._headerB\('page-more', \{ title: 'บัญชีและตั้งค่า' \}\)/)
})

test('sub-screen header marks itself scrolled from one capture listener', () => {
  const sub = slice(app, 'App._syncSubHeader = function', 'App._headerB = function')
  assert.match(sub, /classList\.toggle\('is-scrolled', Boolean\(sc && sc\.scrollTop > 2\)\)/)
  assert.match(sub, /addEventListener\('scroll', e => \{[\s\S]*?\}, \{ capture: true, passive: true \}\)/)
  assert.match(app, /App\._applyCalmChrome\(el\)\)\s*App\._syncSubHeader\(\)/, 'new sub-screen content resets the header')
})

test('motion follows spec §6 and reduced motion only fades', () => {
  const block = css.slice(css.indexOf('Calm Minimal — Header B and sub-screen motion'))
  assert.match(block, /\.ui-v2 #sub-screen \{ animation: cm-sub-in 400ms var\(--ease\) both; \}/)
  assert.match(block, /mt-sub-closing \{ animation: cm-sub-out 240ms/, 'exit is faster than entry')
  assert.match(block, /> \.page\.active \{ translate: -25% 0; opacity: \.6; \}/, 'uses translate so the page enter animation cannot override it')
  assert.match(block, /\.cm-collapsed-bar\.is-collapsed \.cm-collapsed-inner \{ opacity: 1/)
  assert.match(block, /\.sub-header\.is-scrolled \{ background: var\(--surface\); box-shadow: 0 1px 0 var\(--border\); \}/)
  const reduced = block.slice(block.indexOf('prefers-reduced-motion'))
  assert.match(reduced, /cm-fade-in/)
  assert.match(reduced, /translate: none; opacity: 1;/)
  assert.ok(Number(app.match(/ss\.classList\.add\('mt-sub-closing'\)\s*_subCloseTimer = setTimeout\([\s\S]*?\}, (\d+)\)/)[1]) >= 240, 'close waits for the exit animation')
  assert.match(app, /App\.openSubScreen = function \(\.\.\.args\) \{\s*if \(_subCloseTimer\) \{\s*clearTimeout\(_subCloseTimer\)/, 'a screen opened during the exit cancels the pending close')
})
