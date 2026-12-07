const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const src = fs.readFileSync(path.join(root, 'split_bill.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const step1 = src.slice(src.indexOf('function _sbStep1(opts) {'), src.indexOf('function _sbItemFormCalm'))

test('step 1 shows a pill of stacked avatars that opens a checklist', () => {
  assert.match(step1, /class="sb-picker-pill" aria-expanded="\$\{_sbPickerOpen\}" aria-controls="sb-pick-panel"/)
  assert.match(step1, /chosen\.slice\(0, 5\)/)
  assert.match(step1, /\+\$\{chosen\.length - 5\}/)
  assert.match(step1, /`\$\{names\.slice\(0, 2\)\.join\(', '\)\} และอีก \$\{names\.length - 2\} คน`/)
  assert.match(step1, /เลือกแล้ว \$\{chosen\.length\} จาก \$\{people\.length\} คน/)
  assert.match(step1, /id="sb-pick-panel"\$\{_sbPickerOpen \? '' : ' hidden'\}/)
  assert.doesNotMatch(step1, /sb-person-chip/, 'the chip rows are gone')
})

test('the list stays open across re-renders and focus returns to the control used', () => {
  assert.match(src, /App\._sbTogglePicker = function \(\) \{[\s\S]{0,200}_sbPickerOpen = !_sbPickerOpen/)
  assert.match(src, /case 1: if \(animate\) _sbPickerOpen = !_draft\.peopleIds\.length;/, 'a new bill with no one opens the list')
  assert.match(src, /_sbRefocus\(`\.sb-pick-row input\[data-person="\$\{CSS\.escape\(String\(id\)\)\}"\]`\)/)
  assert.match(src, /_sbJoined = person\.id/, 'a newly added person joins the stack')
})

test('avatar tones are tokens and initials skip Thai leading vowels', () => {
  for (let i = 1; i <= 4; i++) assert.match(css, new RegExp(`\\.ui-v2 \\.sb-av-${i} \\{ background: var\\(--[a-z]+-soft\\); color: var\\(--[a-z]+\\); \\}`))
  assert.match(src, /find\(ch => !\/\[เแโใไ\]\/\.test\(ch\)\)/)
  assert.match(css, /\.ui-v2 \.sb-pick-head \.cm-btn \{ min-height: 44px; \}/)
  const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{[^@]*sb-av[^@]*\}/)?.[0] || ''
  assert.match(reduced, /\.sb-av-stack > \.sb-av\.is-new, \.ui-v2 \.sb-picker\.is-open \.sb-pick-panel \{ animation: none; \}/)
})
