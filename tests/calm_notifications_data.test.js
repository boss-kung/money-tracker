const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm notification rules + data/system screens (atlas "กฎแจ้งเตือน" /
// "เพิ่มกฎแจ้งเตือน" / "ตรวจไฟล์ก่อนนำเข้า" / "ความถูกต้องของข้อมูล" / "พื้นที่จัดเก็บ").
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const app = read('app_v2.js')
const notif = read('notifications_v2.js')
const css = read('ui_v2.css')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const nrCalm = slice(notif, '  // ── Calm Minimal (atlas "กฎแจ้งเตือน"', '  App.openCustomNotificationRulesScreen = function(animate = true) {')
const storageCalm = slice(app, '  // ── Calm Minimal storage', '  App.openStorageDiagnostics = function() {')
const healthCalm = slice(app, '  // ── Calm Minimal data check', '  App.runDataHealthCheck = function() {')
const importCalm = slice(app, '  // ── Calm Minimal import preview', '  App.openImportPreview = function(payload, checked = { warnings: [] }, input = null) {')
const cssStart = css.indexOf('Calm Minimal — Notification rules + data/system')
const cssBlock = css.slice(css.lastIndexOf('/*', cssStart))

test('screens dispatch to Calm under the flag only', () => {
  assert.match(notif, /const isCalmNotif = \(\) => !!\(document\.documentElement\?\.classList\?\.contains\('ui-v2'\) && window\.MTIcons\)/)
  assert.match(notif, /const rules = sortNotificationRulesForSummary\(getCustomRules\(\)\)\n\s*if \(isCalmNotif\(\)\) return openRulesScreenCalm\(rules, animate\)/)
  assert.match(notif, /if \(isCalmNotif\(\)\) \{\n\s*openRuleFormCalm\(\{/)
  assert.match(app, /const report = Storage\.getUsageReport\(\)\n\s*if \(document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons\) return openStorageCalm\(report\)/)
  assert.match(app, /if \(document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons\) \{\n\s*App\._openDataHealthCalm\(result, \{ transactions: txns\.length, wallets: wallets\.length \}\)\n\s*return result/)
  assert.match(app, /App\.openImportPreview = function\(payload, checked = \{ warnings: \[\] \}, input = null\) \{\n\s*if \(document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons\) \{\n\s*openImportPreviewCalm\(payload, checked, input\?\.files\?\.\[0\]\?\.name \|\| ''\)/)
})

test('rules list: one toggle per row, tap opens the form, sync and local test kept', () => {
  const list = slice(nrCalm, '  function openRulesScreenCalm(rules, animate) {', '  function openRuleFormCalm')
  const row = slice(list, 'const row = rule =>', '    App.openSubScreen(')
  assert.equal((row.match(/<button/g) || []).length, 1, 'only the toggle is a button')
  assert.match(row, /class="cm-toggle" role="switch"/)
  assert.match(row, /onclick="event\.stopPropagation\(\);App\.toggleNotificationRule\(\$\{jsArg\(rule\.id\)\}\)"/)
  assert.match(row, /onclick="App\.openNotificationRuleForm\(\$\{jsArg\(rule\.id\)\}\)"/)
  for (const call of ['App.syncAllNotificationData()', 'App.testLocalNotification()', 'App.openNotificationRuleForm()']) assert.ok(list.includes(call), call)
  const tiles = slice(nrCalm, '  const RULE_TILE_CALM = {', '  }\n')
  for (const [, tile] of tiles.matchAll(/: '([a-z]+)'/g)) assert.ok(icons.has(tile), tile)
})

test('rule form: same field ids feed the legacy save; Thai labels; weekday chips are real checkboxes', () => {
  const form = slice(notif, '  function openRuleFormCalm(', '  App.openCustomNotificationRulesScreen = function(animate = true) {')
  for (const id of ['nr-trigger', 'nr-time', 'nr-date', 'nr-day-of-month', 'nr-due-mode', 'nr-days-before', 'nr-stale-days', 'nr-streak-days', 'nr-threshold', 'nr-title', 'nr-body', 'nr-route', 'nr-action-label']) assert.ok(form.includes(`'${id}'`), id)
  assert.match(form, /<input type="checkbox" name="nr-weekday" value="\$\{v\}"/)
  assert.match(form, /onchange="App\.changeNotificationRuleTrigger\(\$\{jsArg\(rule\.id\)\}, this\.value\)"/)
  assert.match(form, /onclick="App\.saveNotificationRule\(\$\{jsArg\(rule\.id\)\}\)"/)
  assert.match(form, /onclick="App\.testNotificationRuleFromForm\(\$\{jsArg\(rule\.id\)\}\)"/)
  assert.match(form, /onclick="App\.deleteNotificationRule\(\$\{jsArg\(rule\.id\)\}\)"/)
  assert.doesNotMatch(form, />Trigger<|>Title<|>Description</)
  for (const t of ['daily_time', 'weekday_only_time', 'weekly_time', 'monthly_time', 'one_time', 'no_transaction_today', 'no_tx_streak', 'budget_over', 'recurring_due_today', 'upcoming_bill_due', 'credit_card_due', 'privilege_expiry', 'backup_stale']) assert.ok(nrCalm.includes(`['${t}'`), t)
})

test('notification fixes: overdue bill label is reachable; weekly switch keeps the draft days', () => {
  const label = slice(notif, '  function triggerLabel(rule) {', '\n  }\n')
  assert.ok(label.indexOf("cfg.mode === 'overdue'") < label.indexOf("rule.triggerType === 'upcoming_bill_due') return"), 'overdue check runs first')
  assert.match(notif, /weekdays: root\?\.querySelector\?\.\('input\[name="nr-weekday"\]'\)\n\s*\? selectedRuleWeekdays\(root\)\n\s*: \(S\.notificationRuleDraft\?\.triggerConfig\?\.weekdays \|\| \['mon','tue','wed','thu','fri'\]\),/)
})

test('import preview: counts with tiles, skipped reasons, merge/replace segment, same confirm flow', () => {
  assert.match(importCalm, /App\.openDynamicSheet\('import-preview-sheet', 'ตรวจไฟล์ก่อนนำเข้า'/)
  assert.match(importCalm, /previewCount\(payload, key\)/)
  assert.match(importCalm, /onclick="App\.confirmImportPayload\(App\._pendingImportMode\)"/)
  assert.match(importCalm, /aria-label="วิธีนำเข้า"/)
  assert.match(importCalm, /<details class="imp-why">/)
  for (const [, , , tile] of slice(importCalm, '  const IMPORT_ROWS_CALM = [', '\n  ]\n').matchAll(/\['([a-zA-Z]+)', '([^']+)', '([a-z]+)'\]/g)) assert.ok(icons.has(tile), tile)
  assert.match(app, /if \(document\.getElementById\('import-preview-sheet'\)\) App\.closeDynamicSheet\?\.\('import-preview-sheet'\)\n\s*else App\.closeSubScreen\?\.\(\)/)
})

test('data check: findings grouped into named checks on a screen, plus backup age and balance link', () => {
  for (const label of ['รายการไม่ซ้ำและยอดถูกต้อง', 'ทุกรายการมีกระเป๋าที่ยังอยู่', 'หมวดหมู่ของรายการยังอยู่', 'แผนผ่อนครบงวดถูกต้อง', 'ประวัติคะแนนและเงินคืนไม่ซ้ำ', 'สำรองข้อมูลภายใน 7 วัน']) assert.ok(healthCalm.includes(label), label)
  assert.match(healthCalm, /ผ่าน \$\{passed\} จาก \$\{groups\.length\} ข้อ/)
  assert.match(healthCalm, /onclick="App\.openBalanceRepairScreen\(\)"/)
  assert.match(healthCalm, /onclick="App\.exportData\(\)"/)
  // Classification of the legacy messages.
  const checks = eval(`(${healthCalm.slice(healthCalm.indexOf('['), healthCalm.indexOf('\n  ]\n') + 4)})`)
  const pick = msg => (checks.find(([, , re]) => re.test(msg)) || ['other'])[0]
  assert.equal(pick('tx[3] id=a: duplicate transaction ID'), 'ids')
  assert.equal(pick('tx[3] id=a: walletId "x" not found'), 'wallets')
  assert.equal(pick('tx[3] id=a: toWalletId|fromWalletId "x" not found'), 'wallets')
  assert.equal(pick('tx[3] id=a: categoryId "c" not found in categories'), 'categories')
  assert.equal(pick('tx[3] id=a: future-dated (2027-01-01) without scheduled flag — will affect balance if date is today or past'), 'future')
  assert.equal(pick('installment group "g": total mismatch'), 'installments')
  assert.equal(pick('recurring[0] id=r: walletId "x" not found'), 'recurring')
  assert.equal(pick('rewardLedger[0]: cardId "c" not found'), 'rewards')
})

test('storage: hero against ~5 MB, bars per item, same free-up action', () => {
  assert.match(storageCalm, /const STORAGE_QUOTA_CALM = 5 \* 1024 \* 1024/)
  assert.match(storageCalm, /onclick="App\._freeUpStorageNow\(\)"/)
  for (const [, , tile] of storageCalm.matchAll(/(mt_[a-z_]+): \['[^']+', '([a-z]+)'\]/g)) assert.ok(icons.has(tile), tile)
})

test('Calm slices: no emoji, glyphs exist, CSS tokens only under .ui-v2', () => {
  for (const src of [nrCalm, storageCalm, healthCalm, importCalm]) assert.doesNotMatch(src, /\p{Extended_Pictographic}/u)
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const src of [nrCalm, storageCalm, healthCalm, importCalm]) for (const [, name] of src.matchAll(/glyph\('([a-zA-Z]+)'/g)) assert.ok(icons.glyph(name, 16).length > empty, name)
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
