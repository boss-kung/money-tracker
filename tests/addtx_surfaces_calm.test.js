const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// The add-tx detail surfaces that only show in some states: the "best card"
// picker (2+ cards with rules), the budget chip and the merchant dropdown.
// They render with Calm classes and tiles, no inline styles or emoji.
const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const slice = (start, end) => {
  const a = app.indexOf(start)
  assert.ok(a >= 0, start)
  const b = app.indexOf(end, a + start.length)
  assert.ok(b > a, end)
  return app.slice(a, b)
}
const EMOJI = /\p{Extended_Pictographic}/u

test('card picker: Calm card, tiles and a selected state, no inline styles or emoji', () => {
  const fn = slice('  function _injectCardPicker() {', '\n  }\n')
  assert.doesNotMatch(fn, /style="/)
  assert.doesNotMatch(fn, EMOJI)
  assert.match(fn, /class="card-picker-widget cm-card pad"/)
  assert.match(fn, /class="cp-card\$\{isSel \? ' is-selected' : ''\}" aria-pressed="\$\{isSel\}"/)
  assert.match(fn, /I\.tile\(I\.iconFor\(item\.card, 'card'\), \{ size: 'sm' \}\)/)
  assert.match(fn, /App\.applyRecommendedCardSelection\(/)
})

test('budget chip is a cm-badge with a tone; merchant dropdown uses tiles', () => {
  const chip = slice('  function _injectBudgetChip() {', '\n  }\n')
  assert.match(chip, /chip\.className = `ins-budget-chip cm-badge \$\{tone\}`/)
  assert.doesNotMatch(chip, EMOJI)
  const drop = slice('App._showMerchantDropdown = function', '\n}\n')
  assert.doesNotMatch(drop, /mmi-emoji|EMOJI/)
  assert.match(drop, /<span class="mmi-icon">\$\{MTIcons\.tile\(MTIcons\.iconFor\(\{ icon: m\.emoji \}, 'store'\), \{ size: 'sm' \}\)\}<\/span>/)
})

test('add-tx surface CSS uses tokens only', () => {
  const rules = css.split('\n').filter(l => /#add-tx-content \.(cp-|card-picker-widget|ins-budget-chip)/.test(l))
  assert.ok(rules.length >= 8)
  for (const r of rules) assert.doesNotMatch(r.slice(r.indexOf('{')), /#[0-9a-f]{3,8}\b/i, r)
})
