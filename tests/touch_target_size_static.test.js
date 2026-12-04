const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const css = fs.readFileSync(path.join(root, 'style_v2.css'), 'utf8')

test('.wc-edit-btn gets an invisible ::before hit-area reaching the 44px touch minimum', () => {
  const rule = css.slice(css.indexOf('.wc-edit-btn {'), css.indexOf('.wc-edit-btn::before'))
  assert.match(rule, /position:\s*relative/, '.wc-edit-btn must be position:relative for the ::before hit-area to anchor to it')
  const pseudo = css.slice(css.indexOf('.wc-edit-btn::before'), css.indexOf('.wc-edit-btn::before') + 200)
  assert.match(pseudo, /inset:\s*-6px -10px -5px -3px/, 'hit-area inset must reach 31+3+10=44 width and 33+6+5=44 height')
})

test('.wc-card-pay-btn reaches the 44px touch minimum', () => {
  const baseIdx = css.indexOf('\n.wc-card-pay-btn {')
  assert.ok(baseIdx >= 0, 'standalone .wc-card-pay-btn rule not found')
  assert.match(css.slice(baseIdx, baseIdx + 200), /min-height:\s*44px\s*!important/, 'base .wc-card-pay-btn rule must set min-height: 44px')
  assert.ok(!css.includes('wallet-card-colored'), 'the retired colored wallet card has no rules left to override it')
})

