const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm planning (atlas "แผนชีวิต" / "เพิ่มแผนชีวิต" / "ลองและเทียบแผน" /
// "จำลองสถานการณ์").
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const app = read('app_v2.js')
const css = read('ui_v2.css')
const fi = read('finance_intelligence.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const calm = slice(app, '  // ── Calm Minimal planning', "  App.openPlanningLab = function(mode = 'try', animate = true) {")
const legacy = slice(app, "  App.openPlanningLab = function(mode = 'try', animate = true) {", '  App.openFinanceActionPreview = function(actionId) {')
const cssStart = css.indexOf('Calm Minimal — Planning')
const cssBlock = css.slice(css.lastIndexOf('/*', cssStart))

test('planning screens dispatch to Calm under the flag only', () => {
  for (const [fn, call] of [
    ["App.openPlanningLab = function(mode = 'try', animate = true) {", 'if (isCalmFin()) return openPlanningLabCalm(mode, animate)'],
    ['App.openLifePlanning = function(animate = true) {', 'if (isCalmFin()) return openLifePlanningCalm(animate)'],
    ["App.openAddLifePlanForm = function(id = '') {", 'if (isCalmFin()) return openLifePlanFormCalm(id)'],
    ['App.openScenarioLab = function() {', 'if (isCalmFin()) return openScenarioLabCalm()'],
  ]) {
    const at = legacy.indexOf(fn)
    assert.ok(at >= 0, fn)
    assert.ok(legacy.slice(at, at + fn.length + 80).includes(call), call)
  }
  assert.match(legacy, /if \(!box\) return\n\s*if \(isCalmFin\(\) && box\.dataset\.calm\) return renderScenarioPreviewCalm\(box, ctx, sim\)/)
})

test('life planning: year timeline, one tap target per plan, actions behind a menu with confirm', () => {
  const view = slice(calm, '  function openLifePlanningCalm(animate) {', '  App._lifePlanDeleteCalm = ')
  assert.match(view, /\$\{plans\.length\} แผน\$\{lastYear \? ` · ถึงปี \$\{lastYear\}` : ''\}/)
  assert.match(view, /ออมรวมที่ต้องใช้ \$\{moneyC\(sum\.requiredMonthlyTotal\)\}\/เดือน/)
  assert.match(view, /<ol class="life-timeline">/)
  assert.match(view, /aria-label="เพิ่มแผน" onclick="App\.openAddLifePlanForm\(\)"/)
  const card = slice(calm, '  function lifePlanCardCalm(p, feasible) {', '  function openLifePlanningCalm')
  assert.equal((card.match(/<button/g) || []).length, 1, 'the card is the only button')
  assert.match(card, /onclick="App\._lifePlanActionsCalm\(\$\{jsArgF\(p\.id\)\}\)"/)
  for (const text of ['ครบแล้ว', 'ยังไม่เริ่ม', 'มีแล้ว']) assert.ok(card.includes(text), text)
  const del = slice(calm, '  App._lifePlanDeleteCalm = function(id) {', '  App._lifePlanActionsCalm = ')
  assert.match(del, /danger: true,\n\s*onConfirm: \(\) => \{ App\.closeDynamicSheet\?\.\('life-plan-sheet'\); App\.deleteLifePlan\(id\) \}/)
  const menu = slice(calm, '  App._lifePlanActionsCalm = function(id) {', '  App._lifeTypeCalm = ')
  assert.match(menu, /run: \(\) => App\.openAddLifePlanForm\(id\)/)
  assert.match(menu, /run: \(\) => App\._lifePlanDeleteCalm\(id\)/)
})

test('life plan form: same input ids, tile type grid, live monthly hint, edit keeps the plan', () => {
  const form = slice(calm, '  function openLifePlanFormCalm(id) {', '  // ── Planning lab')
  for (const id of ['life-id', 'life-type', 'life-title', 'life-target', 'life-current', 'life-date', 'life-hint']) assert.ok(form.includes(`id="${id}"`), id)
  assert.match(form, /App\.openDynamicSheet\('life-plan-sheet', p \? 'แก้ไขแผนชีวิต' : 'เพิ่มแผนชีวิต'/)
  assert.match(form, /role="radiogroup" aria-label="ประเภทแผน"/)
  const types = slice(calm, '  const LIFE_TYPES_CALM = [', '  ]\n')
  for (const t of ['home', 'car', 'family', 'education', 'retirement', 'travel', 'health', 'other']) assert.ok(types.includes(`['${t}'`), t)
  for (const [, tile] of types.matchAll(/', '[^']+', '([a-z]+)'\]/g)) assert.ok(icons.has(tile), tile)
  const hint = slice(calm, '  App._lifeHintCalm = function() {', '  function openLifePlanFormCalm')
  assert.match(hint, /readNumberInput\('life-target', 0\)/)
  assert.match(hint, /`ต้องออมเดือนละ \$\{moneyC\(need \/ months\)\} จึงทัน`/)
  // Same month count as lifePlanningSummary so the hint matches the screen.
  assert.match(calm, /1000 \* 60 \* 60 \* 24 \* 30\.4375/)
  assert.match(fi, /1000 \* 60 \* 60 \* 24 \* 30\.4375/)
  const save = slice(legacy, '  App.saveLifePlan = function() {', '  App.deleteLifePlan = function(id) {')
  assert.match(save, /App\._showFieldError\('life-title', 'ใส่ชื่อแผน'\)/)
  assert.match(save, /App\._showFieldError\('life-target', 'ใส่ยอดที่ต้องใช้'\)/)
  assert.match(save, /\.\.\.\(existing \|\| \{\}\),/)
  assert.match(save, /App\.closeDynamicSheet\?\.\('life-plan-sheet'\)/)
})

test('life plan ids do not collide when saved in the same millisecond', () => {
  assert.match(fi, /id: plan\.id \|\| `life-\$\{Date\.now\(\)\.toString\(36\)\}\$\{Math\.random\(\)\.toString\(36\)\.slice\(2, 6\)\}`/)
})

test('planning lab: segmented tabs, presets mark themselves, previews keep the legacy ids', () => {
  const lab = slice(calm, '  function openPlanningLabCalm(mode, animate) {', '  function openScenarioLabCalm')
  assert.match(lab, /class="cm-seg scn-tabs" role="group"/)
  assert.match(lab, /aria-pressed="\$\{key === tab\}" onclick="App\.openPlanningLab\('\$\{key\}', false\)"/)
  for (const [k, l] of [['try', 'ลองดู'], ['compare', 'เทียบกัน'], ['decision', 'แนะให้'], ['goals', 'เป้าหมาย']]) assert.ok(calm.includes(`['${k}', '${l}']`), l)
  const fields = slice(calm, '  function scenarioFieldsCalm() {', '  function planTryCalm')
  for (const id of ['scenario-income', 'scenario-expense', 'scenario-oneoff', 'scenario-savings']) assert.ok(fields.includes(`'${id}'`), id)
  assert.match(calm, /<div id="scenario-preview" data-calm="lab" aria-live="polite"><\/div>/)
  assert.match(calm, /<div id="scenario-preview" data-calm="scenario" aria-live="polite"><\/div>/)
  // Presets carry the exact values applyScenarioPreset writes.
  const apply = slice(legacy, '  App.applyScenarioPreset = function(type) {', '\n  }\n')
  assert.match(apply, /save:\{ income:0, expense:0, oneoff:0, savings:5000 \}/)
  assert.match(apply, /income:\{ income:10000, expense:0, oneoff:0, savings:0 \}/)
  assert.match(apply, /purchase:\{ income:0, expense:0, oneoff:30000, savings:0 \}/)
  assert.match(calm, /\['save', 'ออมเพิ่ม', 'target', 5000, \[0, 0, 0, 5000\]\]/)
  assert.match(calm, /\['income', 'รายรับเพิ่ม', 'invest', 10000, \[10000, 0, 0, 0\]\]/)
  assert.match(calm, /\['purchase', 'ซื้อของก้อนใหญ่', 'shopping', 30000, \[0, 0, 30000, 0\]\]/)
  const preview = slice(calm, '  function renderScenarioPreviewCalm(box, ctx, sim) {', '\n  }\n')
  assert.match(preview, /preset\[4\]\.every\(\(v, i\) => v === vals\[i\]\)/)
  assert.match(preview, /FinanceIntelligence\.runScenario\(ctx, \{\}\)\.monthEndCash/)
  const goals = slice(calm, '  function planGoalsCalm(ctx) {', '  function openPlanningLabCalm')
  assert.match(goals, /onclick="App\.openGoalRebalanceCompare\(\)"/)
})

test('Calm planning slice: no emoji; icons exist; CSS tokens only under .ui-v2', () => {
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  for (const [, name] of calm.matchAll(/I\.tile\('([a-z]+)'/g)) assert.ok(icons.has(name), name)
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const [, name] of calm.matchAll(/glyph\('([a-zA-Z]+)'/g)) assert.ok(icons.glyph(name, 16).length > empty, name)
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  const tokens = new Set([...(read('style_v2.css') + css).matchAll(/(--[a-z0-9-]+):/g)].map(m => m[1]))
  for (const [, name] of cssBlock.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(tokens.has(name), `token ${name} is defined`)
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
})
