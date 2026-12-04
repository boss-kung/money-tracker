const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm goals (atlas "เป้าหมาย" / "แก้ไขเป้าหมาย" / "เทียบการจัดสรร"): cards,
// form sheet with a 2.5D icon picker, and the allocation compare with apply.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const app = read('app_v2.js')
const fi = read('finance_intelligence.js')
const css = read('ui_v2.css')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const calm = slice(app, '// ── Calm Minimal goals (atlas "เป้าหมาย"', '  App.openGoalsScreen = function(showArchived = false, animate = true) {')
const legacyScreen = slice(app, '  App.openGoalsScreen = function(showArchived = false, animate = true) {', '  App.openGoalForm = function(goalId = \'\') {')
const legacyForm = slice(app, '  App.openGoalForm = function(goalId = \'\') {', '  App._syncGoalFormMode = function() {')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Goals')))

test('goals: screen, form and compare dispatch straight to Calm, with no Calm/legacy fork', () => {
  assert.ok(!/isCalmGoals/.test(calm), 'no Calm check left')
  assert.match(legacyScreen, /ensureGoalsState\(\)\n\s*return openGoalsScreenCalm\(showArchived, animate\)/)
  assert.match(legacyForm, /const goal = normalizeGoal\(g \|\| \{\}\)\n\s*return openGoalFormCalm\(goalId, g, goal\)/)
  assert.ok(calm.includes('App.openGoalRebalanceCompare = function(animate = true) {'), 'the compare screen is the Calm screen')
  assert.doesNotMatch(app, /_openGoalRebalanceCalm/)
  assert.ok(!legacyScreen.includes('class="card card-pad goal-card"'), 'legacy cards removed')
})

test('goal cards: tap to edit, progress meter, pace line', () => {
  const card = slice(calm, 'function goalCardCalm(g) {', 'function openGoalsScreenCalm')
  assert.match(card, /role="button" tabindex="0" data-goal-id="\$\{esc\(g\.id\)\}"[^>]*onclick="App\.openGoalForm\(\$\{MTSafeRender\.jsArg\(g\.id\)\}\)"/)
  assert.match(card, /App\._cmRing\(pct, \{ size: 52, label: `\$\{p\.pct\.toFixed/, 'progress shows as a ring with the percentage')
  assert.match(card, /key: `goal:\$\{g\.id\}:\$\{Math\.round\(pct\)\}`/, 'the arc draws again only when progress changes')
  assert.doesNotMatch(card, /<button/, 'the card itself is the one action')
  const pace = slice(calm, 'function goalPaceCalm(g, p) {', 'function goalCardCalm')
  for (const text of ['ครบเป้าแล้ว', 'เลยวันเป้าหมายแล้ว', 'ทันเป้า', 'เพื่อให้ทัน', 'คาดว่าครบ', 'ยังไม่ตั้งวันเป้าหมาย']) assert.ok(pace.includes(text), text)
  const screen = slice(calm, 'function openGoalsScreenCalm(showArchived, animate) {', 'App._goalIconPick = function')
  for (const text of ['กำลังทำ', 'เก็บถาวร', 'ยังไม่มีเป้าหมาย', 'ตั้งเป้าหมายแรก', 'เทียบการจัดสรรเงินออม']) assert.ok(screen.includes(text), text)
})

test('goal form: legacy ids for saveGoal, icon picker stores an emoji', () => {
  const form = slice(calm, 'function openGoalFormCalm(goalId, g, goal) {', 'App._goalRebalancePick = function')
  for (const id of ['goal-icon', 'goal-mode', 'goal-status', 'goal-name', 'goal-target', 'goal-manual-row', 'goal-current', 'goal-linked-row', 'goal-wallet', 'goal-target-date', 'goal-monthly', 'goal-monthly-hint']) assert.ok(form.includes(`id="${id}"`), id)
  assert.match(form, /App\.openDynamicSheet\('goal-form-overlay'/)
  assert.match(form, /onclick="App\.saveGoal\(\$\{MTSafeRender\.jsArg\(goalId\)\}\)">บันทึก<\/button>/)
  assert.match(form, /role="radio" aria-checked="\$\{emoji === goal\.icon\}"/)
  assert.match(form, /\[\[goal\.icon, 'ไอคอนเดิม'\], \.\.\.GOAL_ICON_CHOICES\]/, 'a custom emoji stays selectable')
  assert.match(form, /App\.deleteGoal\(\$\{MTSafeRender\.jsArg\(g\.id\)\}\)">ลบเป้าหมาย<\/button>/)
  assert.match(calm, /if \(field === 'goal-mode'\) App\._syncGoalFormMode\(\)/)
  // Every picker emoji has a real 2.5D tile.
  const choices = slice(calm, 'const GOAL_ICON_CHOICES = ', '\n')
  for (const [, emoji] of choices.matchAll(/\['([^']+)', '[^']+'\]/g)) assert.ok(icons.keyForEmoji(emoji), `tile for ${emoji}`)
})

test('goal form hint uses the same progress maths as the cards', () => {
  const hint = slice(calm, 'App._goalCalmHint = function() {', 'function openGoalFormCalm')
  assert.match(hint, /const p = App\.getGoalProgress\(draft\)/)
  assert.match(hint, /readNumberInput\('goal-target', 0\)/)
  assert.match(hint, /ต้องออมอย่างน้อย \$\{money\(p\.suggestedMonthly\)\}\/เดือน จึงทัน/)
})

test('allocation compare: today vs plan, lateness per goal, apply with undo by id', () => {
  assert.match(fi, /return \{ goalId:r\.goal\.id, goalName:r\.goal\.name, type:r\.type, amount:round2\(amount\) \}/)
  assert.match(fi, /return \{ name, allocation, unallocated:round2\(remaining\), availableMonthly:base\.availableMonthly \}/)
  const late = slice(calm, 'function goalLateMonths(goal, p, monthly) {', 'function goalPaceCalm')
  assert.match(late, /if \(!goal\.targetDate \|\| !\(p\.remaining > 0\)\) return 0/)
  assert.match(late, /if \(!\(monthly > 0\)\) return Infinity/)
  assert.match(late, /return Math\.max\(0, Math\.ceil\(p\.remaining \/ monthly\) - monthsLeft\)/)
  const view = slice(calm, 'App.openGoalRebalanceCompare = function(animate = true) {', '// Sets each active goal')
  assert.match(view, /const suggested = g => Math\.round\(current\(g\) \+ \(extra\.get\(g\.id\) \|\| 0\)\)/)
  assert.match(view, /\$\{added > 0 \? `<button type="button" class="cm-btn goal-plan-apply" onclick="App\.applyGoalRebalance\(\$\{idx\}\)">ใช้แบบแนะนำ<\/button>` : ''\}/)
  for (const text of ['แบบปัจจุบัน', 'แบบแนะนำ', 'ทันทุกเป้า', 'ยังไม่ได้ตั้งยอดออม', 'ช้า ${n} เดือน']) assert.ok(calm.includes(text), text)
  const apply = slice(calm, 'App.applyGoalRebalance = function(index = 0) {', '\n  }\n')
  assert.match(apply, /const before = changed\.map\(g => \[g\.id, g\.monthlyContribution, g\.updatedAt\]\)/)
  assert.match(apply, /const g = \(S\.goals \|\| \[\]\)\.find\(x => x\.id === id\)/, 'restore survives ensureGoalsState re-normalising')
  assert.match(apply, /App\._withUndo\(`ปรับยอดออม \$\{changed\.length\} เป้าหมายแล้ว`, restore, \(\) => commitMutation\(/)
})

test('Calm goals slice: no emoji outside the stored icon choices; CSS tokens only', () => {
  const withoutChoices = calm.replace(/const GOAL_ICON_CHOICES = [^\n]*\n/, '')
  assert.doesNotMatch(withoutChoices, /\p{Extended_Pictographic}/u)
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
  assert.ok(icons.has('target'))
})
