const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm card benefits (atlas "สิทธิประโยชน์บัตร" / "เมนูกฎ" / "คัดลอกกฎ" /
// "เปิดรายการไม่สำเร็จ"): one row per rule with the switch as its one action,
// the shared row menu, the billing-cycle sheet on the same ccb-* fields, the
// copy sheet/dialog and a plain error state for the matching-items sheet.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const app = read('app_v2.js')
const css = read('ui_v2.css')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const calm = slice(app, '// ── Calm Minimal card benefits', '  App.openCCBenefitScreen = function(cardId) {')
const cycleInfo = slice(app, '  function ccCycleInfo(w) {', '// ── Calm Minimal card benefits')
const legacy = slice(app, '  App.openCCBenefitScreen = function(cardId) {', '  App._benefitRuleTemplate = function(')
const copy = slice(app, '  App.openCCBenefitRuleCopyDialog = function(cardId, ruleId = \'\') {', '  App.openCCBenefitImportDialog = function(cardId) {')
const save = slice(app, '  App.saveCCBenefit = function(id) {', '\n  }\n')
const render = slice(app, '  App._ccbrRenderStep = function(step, animate = true) {', '\n  }\n')
const ruleTx = slice(app, '  App.openRuleTransactionsSheet = function(ruleId, cardId, refDate = \'\') {', '  App.openTxDetailFromRuleTransactions = function(txId) {')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Card benefits')))
const EMOJI = /\p{Extended_Pictographic}/u

test('the benefit screen opens Calm directly, with no legacy accordion', () => {
  assert.ok(!/isCalmBenefits/.test(app), 'no Calm/legacy fork')
  assert.match(legacy, /const \{ cycleSummary, fieldsHtml: cycleFields \} = ccCycleInfo\(w\)/)
  assert.match(legacy, /return openCCBenefitScreenCalm\(cardId, w, rules, cycleSummary, _ccBenefitBack\)/)
  assert.ok(!legacy.includes('cc-stmt-accordion'), 'no legacy accordion')
})

test('cycle fields are shared, so the Calm sheet saves through App.saveCCBenefit', () => {
  // The cut day is the ruler's hidden input (spec §4.6), saved under the same id.
  assert.match(cycleInfo, /App\._cycleRulerHtml\('ccb-cycleDay', w\.cycleDay, '_refreshCCBDueDatePreview'\)/)
  for (const id of ['ccb-dueAfterCycleDays', 'ccb-due-date-mode', 'ccb-fixed-due-day', 'ccb-holiday-shift', 'ccb-default-holidays', 'ccb-custom-holidays', 'ccb-due-preview']) assert.ok(cycleInfo.includes(`id="${id}"`), id)
  assert.match(cycleInfo, /return \{ cycleSummary, fieldsHtml \}/)
  const sheet = slice(calm, 'App._openCCCycleSheetCalm = function(cardId) {', 'App._ccBenefitRuleActionsCalm = function')
  assert.match(sheet, /App\.openDynamicSheet\('cc-cycle-sheet', 'รอบบัญชีบัตร'/)
  assert.match(sheet, /onclick="App\.saveCCBenefit\(\$\{jsArg\(cardId\)\}\)">บันทึก<\/button>/)
  assert.match(save, /persist\(\); App\.closeDynamicSheet\?\.\('cc-cycle-sheet'\); App\.openCCBenefitScreen\(id\)/)
})

test('rule rows: tile, what it gives, earned this cycle, switch is the one action', () => {
  const row = slice(calm, 'function benefitRuleRowCalm(cardId, rule) {', 'function openCCBenefitScreenCalm')
  assert.equal((row.match(/<button/g) || []).length, 1, 'one button per row')
  assert.match(row, /class="cm-toggle" role="switch" aria-checked="\$\{on\}"[^>]*onclick="event\.stopPropagation\(\);App\.toggleCCBenefitRule\(\$\{jsArg\(rule\.id\)\}\)"/)
  assert.match(row, /data-rule-id="\$\{esc\(rule\.id\)\}"[^>]*onclick="App\._ccBenefitRuleActionsCalm\(\$\{jsArg\(rule\.id\)\}\)"/)
  assert.match(row, /I\.tile\(BENEFIT_TILE\[rule\.type\] \|\| 'cashback'\)/)
  assert.match(row, /benefit-cap">\$\{App\._cmRing\(capPct, \{ size: 32, aria: `ใช้เพดานรอบนี้/, 'cap shows as a small progress ring')
  for (const text of ['จากเพดาน', 'รอบนี้', 'ปิดอยู่', 'สิทธิ์พื้นฐาน', 'จึงได้สิทธิ์']) assert.ok(row.includes(text), text)
  for (const key of Object.values({ cashback: 'cashback', points: 'star', both: 'gift', discount: 'tag' })) assert.ok(icons.has(key), key)
  // Earned this cycle uses the same usage maths as the overview screen.
  const cycle = slice(calm, 'function benefitCycleCalm(cardId, rule) {', 'function benefitRuleRowCalm')
  assert.match(cycle, /App\.getRuleCycleUsage\?\.\(rule\.id, cardId, cycle\.start, cycle\.end, '', getTriggerTrackChannels\(rule\.rewardTrigger \|\| \{\}\), '', '', rule\)/)
  assert.match(cycle, /Number\(usage\.cashbackUsedBefore \|\| 0\)/)
  // Conditions show category names, not ids.
  assert.match(calm, /const catLabels = new Map\(\(S\.categories\?\.expense \|\| \[\]\)\.map\(c => \[c\.id, c\.label\]\)\)/)
})

test('rule menu: edit, copy, matching items, caps when set, pause/resume, delete', () => {
  const menu = slice(calm, 'App._ccBenefitRuleActionsCalm = function(ruleId) {', '\n  }\n')
  assert.match(menu, /App\.openActionSheet\(\{/)
  for (const [label, call] of [['แก้ไขกฎ', 'App.openCCBenefitRuleForm(cardId, rule.id)'], ['คัดลอกไปบัตรอื่น', 'App.openCCBenefitRuleCopyDialog(cardId, rule.id)'], ['ดูรายการที่เข้าเงื่อนไข', 'App.openRuleTransactionsSheet(rule.id, cardId)'], ['ดูเพดานรายร้าน / ช่องทาง', 'App.openBenefitCapBreakdownSheet(rule.id, cardId)'], ['ลบกฎ', 'App.deleteCCBenefitRule(rule.id)']]) {
    assert.ok(menu.includes(`'${label}'`), label)
    assert.ok(menu.includes(call), call)
  }
  assert.match(menu, /hasCapBreakdown \? \{ label: 'ดูเพดานรายร้าน \/ ช่องทาง'/)
  assert.match(menu, /on \? 'ปิดกฎชั่วคราว' : 'เปิดใช้กฎนี้'/)
  assert.match(menu, /\]\.filter\(Boolean\)/)
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const name of ['edit', 'copy', 'list', 'chart', 'eye', 'eyeOff', 'trash']) assert.ok(icons.glyph(name, 16).length > empty, `glyph ${name}`)
})

test('copy: a dialog that says how to go on when there is no other card', () => {
  assert.match(copy, /return openCCBenefitRuleCopyCalm\(cardId, sourceCard, sourceRules, targetCards\)/)
  const view = slice(calm, 'function openCCBenefitRuleCopyCalm(cardId, sourceCard, sourceRules, targetCards) {', '\n  }\n\n')
  assert.match(view, /title: 'ต้องมีบัตรอีกใบก่อนคัดลอก'/)
  assert.match(view, /confirmLabel: 'เพิ่มบัตรเครดิต',\n\s*onConfirm: \(\) => \{ App\.openWalletForm\(null\); App\._selectWalletType\?\.\('credit'\) \}/)
  assert.match(view, /class="ccbr-copy-target" value="\$\{esc\(card\.id\)\}"/, 'same checkbox class copyCCBenefitRulesToCards reads')
  assert.match(view, /App\.openDynamicSheet\('cc-benefit-rule-copy-dialog'/)
  assert.match(copy, /App\.closeDynamicSheet\('cc-benefit-rule-copy-dialog'\)\n\s*App\.openCCBenefitScreen\(sourceCardId\)/)
})

test('rule wizard: 2.5D tiles and plain labels', () => {
  assert.ok(!/_ccbrIsCalm/.test(app), 'no Calm/legacy fork')
  const step1 = slice(app, '  App._ccbrStep1Html = function(d) {', '  App._ccbrStep2Html = ')
  assert.match(step1, /I\.tile\(t\.tile, \{ size: 'sm' \}\)/)
  for (const key of ['cashback', 'cash', 'star', 'gift', 'tag']) assert.ok(icons.has(key), key)
  assert.match(app, /<button type="button" class="cm-btn" onclick="App\._ccbrNext\(\)">ถัดไป<\/button>/)
  assert.doesNotMatch(app, /ถัดไป →'\}[^\n]*_ccbrNext|← ย้อนกลับ/)
})

test('matching-items error: no stack trace under the flag, copy details or retry', () => {
  const calmErr = slice(ruleTx, "const I = window.MTIcons\n        body.innerHTML", 'return\n      }')
  assert.ok(calmErr.includes('เปิดรายการไม่สำเร็จ'))
  assert.doesNotMatch(calmErr, /stack|message/)
  assert.match(calmErr, /App\._copyRuleTransactionsDebug\(\)/)
  assert.match(calmErr, /App\.openRuleTransactionsSheet\(\$\{MTSafeRender\.jsArg\(String\(ruleId \|\| ''\)\)\}/)
  assert.match(app, /App\._copyRuleTransactionsDebug = function\(\) \{\n\s*const text = JSON\.stringify\(App\._lastRuleTransactionsDebug \|\| \{\}, null, 2\)/)
})

test('Calm benefits slice: no emoji; CSS tokens only under .ui-v2', () => {
  assert.doesNotMatch(calm, EMOJI)
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
  assert.match(cssBlock, /\.ui-v2 \.benefit-calm-list \.benefit-rule-row \{ flex-wrap: nowrap;/)
})
