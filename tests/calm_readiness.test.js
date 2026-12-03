const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Plan G3: fixes found by the flag-on readiness crawl (every App.open* screen
// in the demo, light, 440×956) before Calm Minimal becomes the default.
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

function runToast (calm, msg, type = 'info') {
  const fn = slice(app, "function toast(msg, type = 'info') {", '\n// ── Overlay helpers')
  const made = []
  const el = () => {
    const node = { dataset: {}, classList: { contains: () => false }, setAttribute () {}, textContent: '', remove () {} }
    const body = { textContent: '' }
    node.querySelector = () => body
    Object.defineProperty(node, 'innerHTML', { set () { node._body = body } })
    made.push(node)
    return node
  }
  const container = { querySelectorAll: () => made, appendChild () {} }
  const ctx = {
    lastToastMeta: {},
    Date,
    setTimeout () {},
    console,
    window: { MTIcons: {} },
    MTIcons: { glyph: () => '<svg></svg>' },
    document: {
      getElementById: () => container,
      createElement: el,
      documentElement: { classList: { contains: c => calm && c === 'ui-v2' } },
    },
  }
  vm.runInNewContext(`${fn}\ntoast(${JSON.stringify(msg)}, ${JSON.stringify(type)})`, ctx)
  const node = made[0]
  return { node, shown: node && (node._body ? node._body.textContent : node.textContent) }
}

test('Calm toast drops emoji (literal or a category icon from data); legacy toast unchanged', () => {
  const calm = runToast(true, '⚠️ 🍔 อาหาร เกินงบแล้ว! (104%)', 'error')
  assert.equal(calm.shown, 'อาหาร เกินงบแล้ว! (104%)')
  assert.equal(calm.node.dataset.msg, '⚠️ 🍔 อาหาร เกินงบแล้ว! (104%)', 'duplicate check keeps the original message')
  assert.equal(runToast(true, 'บันทึกแล้ว').shown, 'บันทึกแล้ว')
  assert.equal(runToast(true, '🎉').shown, '🎉', 'an emoji-only message is kept rather than shown empty')
  assert.equal(runToast(false, '⚠️ เกินงบ').shown, '⚠️ เกินงบ')
  assert.match(app, /\.some\(el => \(el\.dataset\.msg \?\? el\.textContent\) === text && el\.classList\.contains\(type\)\)/)
})

test('rows whose action is a chevron keep it beside the amount (recurring, bill calendar)', () => {
  assert.match(app, /<div class="bill-row-end\$\{st\.due \? '' : ' is-chev'\}">/)
  assert.match(app, /<div class="bill-row-end\$\{!row\.action && open \? ' is-chev' : ''\}">\$\{value\}\$\{action\}<\/div>/)
  assert.match(css, /\.ui-v2 \.bill-row-end\.is-chev \{ grid-auto-flow: column; align-items: center; gap: 2px; \}/)
  assert.match(css, /\.ui-v2 \.bill-row-end\.is-chev \.cm-row-value \{ white-space: nowrap; \}/)
})
