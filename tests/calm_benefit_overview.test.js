const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm benefit overview, cap sheet, link import, reward points and shared
// credit limits (atlas "ภาพรวมสิทธิประโยชน์" / "เพดานเงินคืน" / "นำเข้ากฎ" /
// "บัญชีคะแนน" / "ประวัติคะแนน" / "เพิ่มบัญชีคะแนน" / "กลุ่มวงเงินร่วม" /
// "ฟอร์มกลุ่มวงเงิน").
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

const overview = slice(app, '  App.openCCBenefitOverviewScreen = function (refMonth, filter, _direction, showAll) {', '  App._ccOverviewRuleActionsCalm = function(ruleId, cardId) {')
const ovMenu = slice(app, '  App._ccOverviewRuleActionsCalm = function(ruleId, cardId) {', '\n  }\n')
const cap = slice(app, '  App.openBenefitCapBreakdownSheet = function(ruleId, cardId, refDate = \'\') {', '  App._openRuleTransactionsSheetImpl = function(')
const importOpen = slice(app, '  App.openCCBenefitImportDialog = function(cardId) {', '  function normalizeBenefitImportUrl(')
const importPreview = slice(app, '  function importPreviewCalm(preview, drafts, sel, selectedCount, allSelected) {', '  App._toggleBenefitDraftSelection = function(idx) {')
const reopen = slice(app, '  App._reopenCCBenefitImportDialog = function(cardId) {', '  App._onCCBenefitRuleFormBack = function(cardId) {')
const saveImport = slice(app, '  App.saveImportedCCBenefitRules = function(cardId) {', '  App.toggleCCBenefitRule = function(')
const rewards = slice(app, '  // ── Calm Minimal reward points + shared credit limits', '  App.openRewardLedgerScreen = function(')
const saveAccount = slice(app, '  App.saveRewardAccount = function(id) {', '  App.deleteRewardAccount = function(id) {')
const saveGroup = slice(app, '  App.saveCreditLimitGroup = function(id) {', '  App.deleteCreditLimitGroup = function(id) {')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Benefit overview, cap sheet')))
const EMOJI = /\p{Extended_Pictographic}/u

test('overview: Calm content and shell under the flag, legacy kept, in-page updates shared', () => {
  assert.match(overview, /const calmOverview = isCalmBenefits\(\)/)
  assert.match(overview, /const contentHtml = calmOverview \? overviewContentCalm\(\) : `/)
  assert.match(overview, /if \(calmOverview\) \{\n\s*App\.openSubScreen\(`<div class="sub-header cm-subhead">/)
  assert.match(overview, /<div class="sub-scroll benefit-ov-calm"><div id="cc-benefit-overview-body">\$\{contentHtml\}<\/div><\/div>/, 'same body id, so month/filter changes update in place')
  assert.ok(overview.includes('<h2>สิทธิประโยชน์บัตรเครดิต</h2>'), 'flag-off header unchanged')
  for (const text of ['ติดตามได้', 'ทั้งหมด', 'ใช้ได้', 'ยังไม่ปลด', 'เต็มแล้ว', 'ไม่จำกัดเพดาน', 'จึงได้สิทธิ์', 'ยังไม่มีบัตรเครดิต', 'ไม่มีกฎในกลุ่มนี้', 'ยังไม่มีกฎที่ติดตามได้']) assert.ok(overview.includes(text), text)
  assert.match(overview, /aria-label="เดือนถัดไป"[^>]*\$\{refMonth >= todayMonth \? ' disabled' : ''\}/, 'no future months')
})

test('overview rows: one action (the row) and the menu returns to the overview', () => {
  const row = slice(overview, 'function overviewRowCalm(cardId, rule) {', 'function overviewContentCalm()')
  assert.doesNotMatch(row, /<button/, 'the row itself is the one action')
  assert.match(row, /onclick="App\._ccOverviewRuleActionsCalm\(\$\{jsArg\(rule\.id\)\},\$\{jsArg\(cardId\)\}\)"/)
  assert.match(row, /const s = getRuleStatus\(cardId, rule\)/, 'same status maths as the legacy cards')
  assert.match(row, /<div class="cm-row-value">\$\{value\}<\/div>/)
  for (const [label, call] of [['ดูรายการที่เข้าเงื่อนไข', 'App.openRuleTransactionsSheet(rule.id, cardId, refDate)'], ['ดูเพดานรายร้าน / ช่องทาง', 'App.openBenefitCapBreakdownSheet(rule.id, cardId, refDate)'], ['แก้ไขกฎ', "App._ccBenefitRuleFormReturn = 'overview'; App.openCCBenefitRuleForm(cardId, rule.id)"], ['กฎทั้งหมดของบัตรนี้', "App._ccBenefitScreenReturn = 'overview'; App.openCCBenefitScreen(cardId)"]]) {
    assert.ok(ovMenu.includes(`'${label}'`), label)
    assert.ok(ovMenu.includes(call), call)
  }
  assert.match(ovMenu, /App\.toggleCCBenefitRule\(rule\.id, 'overview'\)/)
  assert.match(ovMenu, /\]\.filter\(Boolean\)/)
})

test('cap sheet: hero against the cycle cap, rows per merchant/channel, link to items', () => {
  const calm = slice(cap, '    if (isCalmBenefits()) {', '    const titleEl = document.getElementById(\'benefit-cap-breakdown-title\')')
  for (const text of ['จากเพดาน', 'ไม่จำกัดเพดานต่อรอบ', 'ครบแล้ว', 'ร้านค้า', 'ช่องทาง', 'ดูรายการที่นับ', 'ยังไม่มีร้านหรือช่องทางที่ใช้สิทธิ์ในรอบนี้']) assert.ok(calm.includes(text), text)
  assert.match(calm, /App\.closeOverlay\('overlay-benefit-cap-breakdown'\);App\.openRuleTransactionsSheet\(/)
  assert.match(calm, /App\._channelTileCalm\?\.\(ch\) \|\| 'tag'/)
  assert.match(app, /App\._channelTileCalm = value => CHANNEL_TILES\[String\(value \|\| ''\)\.toLowerCase\(\)\] \|\| 'tag'/)
  assert.match(calm, /App\.openOverlay\('overlay-benefit-cap-breakdown'\)\n\s*return/)
})

test('import: link analysis in the shared sheet, draft rows with one action, closes through the overlay stack', () => {
  assert.match(importOpen, /if \(isCalmBenefits\(\)\) \{[\s\S]*App\.openDynamicSheet\(dialogId, 'นำเข้ากฎจากลิงก์'/)
  assert.match(importOpen, /id="cc-benefit-import-url"/)
  assert.match(importOpen, /<div id="cc-benefit-import-result" aria-live="polite"><\/div>/)
  const rows = slice(importPreview, 'const rows = drafts.map(', '}).join(\'\')')
  assert.equal((rows.match(/<button/g) || []).length, 1, 'one action per draft row')
  assert.match(rows, /onchange="App\._toggleBenefitDraftSelection\(\$\{idx\}\)"/)
  assert.match(importPreview, /existingKeys\.has\(buildImportedRuleKey\(cardId, normalized\)\) \? '<span class="cm-badge">มีอยู่แล้ว · จะอัปเดต<\/span>'/, 'same key the save uses')
  assert.match(importPreview, /conf < 0\.7 \?/)
  assert.match(importPreview, /onclick="App\.saveImportedCCBenefitRules\(\$\{jc\}\)"\$\{selectedCount \? '' : ' disabled'\}/)
  assert.match(reopen, /if \(isCalmBenefits\(\)\) \{\n\s*App\.openDynamicSheet\(dialogId, 'นำเข้ากฎจากลิงก์'/)
  assert.match(saveImport, /App\.closeDynamicSheet\('cc-benefit-import-dialog'\)/)
  assert.doesNotMatch(saveImport, /getElementById\('cc-benefit-import-dialog'\)\?\.remove\(\)/)
  assert.match(app, /\/\/ Close the import dialog \(z-index 780\) before opening sub-screen \(z-index 600\)\n\s*App\.closeDynamicSheet\('cc-benefit-import-dialog'\)/)
})

test('reward points: Calm screen, form and redeem under the flag only', () => {
  assert.match(rewards, /const isCalmRewards = \(\) => document\.documentElement\.classList\.contains\('ui-v2'\) && !!window\.MTIcons/)
  assert.match(app, /S\.rewardLedgerTab = \['accounts', 'pending', 'history'\]\.includes\(tab\) \? tab : 'accounts'\n\s*if \(isCalmRewards\(\)\) return openRewardLedgerCalm\(cardId, animate\)/)
  assert.match(app, /if \(isCalmRewards\(\)\) return openRewardAccountFormCalm\(accountId, a\)/)
  for (const text of ['บัญชีคะแนน', 'สิทธิ์รอรับ', 'ประวัติ', 'มูลค่าประมาณ', 'ล่าสุด', 'บันทึกการแลกคะแนน', 'ทุกบัตร', 'ยังไม่มีประวัติ', 'ไม่มีสิทธิ์รอรับ']) assert.ok(rewards.includes(text), text)
  const redeem = slice(rewards, 'App._saveRewardRedeemCalm = function(accountId) {', '\n  }\n')
  assert.match(redeem, /if \(points > balance\)/)
  assert.match(redeem, /type: 'points_redeemed', accountId/)
  assert.match(redeem, /if \(!persist\(\)\) \{ S\.rewardLedger = before; return \}/)
  // History sorts by date, groups by month, and "all cards" really means all.
  assert.match(rewards, /const selected = cardId && cardId !== 'all' && cards\.some\(c => c\.id === cardId\) \? cardId : ''/)
  assert.match(rewards, /\.slice\(\)\.sort\(byDateDesc\)/)
  for (const [, tile] of rewards.match(/const REWARD_KIND = \{[\s\S]*?\n  \}/)[0].matchAll(/\[\s*'[^']+', '([a-z]+)'\]/g)) assert.ok(icons.has(tile), tile)
})

test('forms link cards with chips; saves only touch cards when the chips exist', () => {
  assert.match(rewards, /cardLinkChipsCalm\('ra-card-link', c => a && c\.rewardAccountId === a\.id/)
  assert.match(rewards, /cardLinkChipsCalm\('clg-card-link', c => g && c\.creditLimitMode === 'shared' && c\.creditLimitGroupId === g\.id/)
  assert.match(rewards, /return chips\.length \? chips\.map\(/, 'no chips (flag off) → null → no change')
  assert.match(saveAccount, /\(linkedChipIds\('reward-account-form-overlay', 'ra-card-link'\) \|\| \[\]\)\.forEach/)
  assert.match(saveAccount, /if \(on\) w\.rewardAccountId = accountKey\n\s*else if \(w\.rewardAccountId === accountKey\) w\.rewardAccountId = null/)
  assert.match(saveGroup, /if \(on\) \{ w\.creditLimitMode = 'shared'; w\.creditLimitGroupId = groupKey \}\n\s*else if \(w\.creditLimitGroupId === groupKey\) \{ w\.creditLimitMode = 'individual'; w\.creditLimitGroupId = null \}/)
  assert.match(app, /if \(isCalmRewards\(\)\) return openCreditLimitGroupCalm\(\)/)
  assert.match(app, /if \(isCalmRewards\(\)\) return openCreditLimitGroupFormCalm\(groupId, g\)/)
})

test('Calm slices: no emoji; CSS tokens only under .ui-v2', () => {
  const calmOverviewCode = slice(overview, '    // Calm Minimal (atlas "ภาพรวมสิทธิประโยชน์")', '    const contentHtml = calmOverview')
  for (const [name, src] of [['overview', calmOverviewCode], ['menu', ovMenu], ['cap', slice(cap, '    if (isCalmBenefits()) {', 'const titleEl')], ['import', importPreview], ['rewards', rewards]]) assert.doesNotMatch(src, EMOJI, name)
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
  for (const name of ['card', 'gift', 'star', 'layers', 'clipboard', 'store', 'warn', 'import']) assert.ok(icons.has(name), name)
})
