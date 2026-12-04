const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Deleting a transaction that came from a recurring item (r214): under the
// flag the choice is the shared action sheet, not a 2×2 grid of buttons.
const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const fnStart = app.indexOf('  function showRecurringDeleteChoice(tx, context = {}) {')
const fn = app.slice(fnStart, app.indexOf('  function _countOverdueOccurrences', fnStart))

test('Calm branch opens the action sheet before the legacy overlay is built', () => {
  const calm = fn.indexOf("document.documentElement.classList.contains('ui-v2') && window.MTIcons && App.openActionSheet")
  const legacy = fn.indexOf("el.id = 'v65-rec-delete-overlay'")
  assert.ok(calm > 0 && legacy > calm, 'Calm branch returns before the legacy overlay')
  assert.match(fn, /title: 'ลบรายการประจำ',\s*sub: `จาก "\$\{recurring\.name \|\| tx\.merchant \|\| 'รายการประจำ'\}" · รอบที่ \$\{occurrence\.occurrenceNo\}\$\{total\} · \$\{dateLabel\(occurrence\.scheduledDate\)\}`/)
})

test('the three outcomes keep their delete modes, explain themselves, and the destructive one is last and red', () => {
  const block = fn.slice(fn.indexOf('actions: ['), fn.indexOf('],', fn.indexOf('actions: [')))
  const modes = [...block.matchAll(/deleteRecurringTxWithMode\(tx, '(\w+)', context\)/g)].map(m => m[1])
  assert.deepEqual(modes, ['refund', 'skip', 'disable'])
  assert.match(block, /label: 'ลบและคืนรอบนี้', sub: 'รอบนี้จะกลับไปรอบันทึกอีกครั้ง', icon: 'refresh'/)
  assert.match(block, /label: 'ลบและข้ามรอบนี้', sub: 'รอบถัดไปมาตามปกติ'/)
  assert.match(block, /label: 'ลบและหยุดรายการประจำ', sub: 'จะไม่สร้างรอบถัดไปอีก', icon: 'trash', tone: 'danger-soft'/)
  assert.doesNotMatch(block, /btn-secondary|v23-btn-danger/)
})

test('openActionSheet renders an optional second line per action', () => {
  assert.match(app, /class="cm-btn \$\{a\.tone \|\| 'ghost'\}\$\{a\.sub \? ' has-sub' : ''\}"/)
  assert.match(app, /<span class="cm-action-text"><span>\$\{esc\(a\.label\)\}<\/span><small>\$\{esc\(a\.sub\)\}<\/small><\/span>/)
  assert.match(css, /\.ui-v2 \.cm-action-list \.cm-btn\.has-sub \{[^}]*justify-content: flex-start/)
  assert.match(css, /\.ui-v2 \.cm-action-text > small \{[^}]*color: var\(--muted-2\)/)
})
