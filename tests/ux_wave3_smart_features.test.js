const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Ask = require('../ask_my_money_core.js')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')

const app = read('app_v2.js')
const stmt = read('statement_import.js')
const split = read('split_bill.js')
const shortcut = read('shortcut_capture.js')
const profiles = read('shortcut_profiles.js')

test('Wave 3: Statement Import reads c.label, filters archived categories, flips unsure direction, confirms on Back, keeps อาจซ้ำ toast persistent & preserves scroll', () => {
  assert.match(stmt, /found\?\.label \|\| found\?\.name \|\| ''/)
  assert.match(stmt, /filter\(c => c && !c\.archived\)/)
  assert.match(stmt, /label: c\.label \|\| c\.name \|\| c\.id/)
  assert.match(stmt, /App\._stmtFlipType = function/)
  assert.match(stmt, /เปลี่ยนเป็นรายจ่าย/)
  assert.doesNotMatch(stmt, /if \(imp\?\.player\) \{ App\._stmtContinue\(\); return \}/)
  assert.match(stmt, /type: 'warn', sub, force: true, life: Infinity/)
  assert.match(stmt, /const prevScroll = !animate \? \(document\.querySelector\('#sub-screen \.sub-scroll'\)\?\.scrollTop \|\| 0\) : 0/)
})

test('Wave 3: Split Bill stores rounding.sign separately, updates Step 3 pipeline headers live, and saves Step 3/4 on Back', () => {
  assert.match(split, /const nextSign = curSign > 0 \? -1 : 1/)
  assert.match(split, /_draft\.rounding\.sign = nextSign/)
  assert.match(split, /App\._sbPipeModeChange = function/)
  assert.match(split, /id="pipe-name-\$\{i\}"/)
  assert.match(split, /id="pipe-delta-\$\{i\}"/)
  assert.match(split, /if \(_step === 3\) _sbPipeSaveAll\(\)\s*\n\s*else if \(_step === 4\) _sbSavePayments\(\)/)
})

test('Wave 3: Ask My Money routes "หมวดไหนที่ใช้เกิน?" to budget_risk, prevents category context hijack, and reads Goal p.current', () => {
  assert.equal(Ask.parseIntent('หมวดไหนที่ใช้เกิน?'), 'budget_risk')
  assert.equal(Ask.parseIntent('บัตรเครดิตค้างเท่าไร', { category: { id: 'food', label: 'อาหาร' } }), 'credit')
  assert.equal(Ask.parseIntent('เป้าหมายของฉัน', { category: { id: 'food', label: 'อาหาร' } }), 'goals')
  assert.match(app, /ASK_CTX\.lastCategoryId && \/แล้ว\.\*ล่ะ\|เทียบเดือนก่อน\|เดือนก่อน\|3 เดือน\|6 เดือน\/\.test\(q\)/)
  assert.match(app, /const saved\s+= Number\(p\?\.current \?\? p\?\.saved \?\? p\?\.currentAmount \?\? g\.currentAmount \?\? 0\)/)
  assert.match(app, /if \(intent === 'category'\) \{\s*\n\s*if \(ctx\.category\)/)
})

test('Wave 3: Goals Wake Slider includes editing goal id (no self-subtraction), hides suggest once reached, and guards wakeGlide on disconnect', () => {
  assert.match(app, /<input type="hidden" id="goal-id" value="\$\{esc\(goalId \|\| ''\)\}">/)
  assert.match(app, /id: document\.getElementById\('goal-id'\)\?\.value \|\| '',/)
  assert.match(app, /if \(!wakeEl\(\)\?\.isConnected\) \{ wake\.glide = 0; return \}/)
  assert.match(app, /typed < p\.suggestedMonthly && Math\.abs\(v - typed\) >= 1/)
})

test('Wave 3: Link Import edits drafts in memory only; Record Rewards validates negative/zero/wallet before closing sheet', () => {
  const editDraft = app.slice(app.indexOf('  App._editCCBenefitDraftAtIndex = function'), app.indexOf('  App.analyzeCCBenefitLink = async function'))
  assert.doesNotMatch(editDraft, /S\.ccBenefitRules\.push/)
  assert.doesNotMatch(editDraft, /persist\(\)/)
  assert.match(editDraft, /App\.openCCBenefitRuleForm\(cardId, rule\.id, 'base_cashback', \{ draftRule: rule \}\)/)

  const rec = app.slice(app.indexOf('  App._confirmRecordRewards = function'), app.indexOf('  App._forceRecordRewards = function'))
  assert.ok(rec.indexOf('if (actualCashback < 0)') < rec.indexOf('closeRecordRewardsSheet()'), 'negative check runs before closing sheet')
  assert.ok(rec.indexOf('if (actualCashback === 0 && actualPoints === 0)') < rec.indexOf('closeRecordRewardsSheet()'), 'zero check runs before closing sheet')
  assert.ok(rec.indexOf('if (actualCashback > 0 && destination === \'income\' && !incomeWallet)') < rec.indexOf('closeRecordRewardsSheet()'), 'wallet check runs before closing sheet')
})

test('Wave 3: Shortcut Token copy uses App.copyText; Profile Wizard keeps Next enabled & opens in-app guide', () => {
  assert.match(shortcut, /root\.App\.copyText\(secret, button/)
  assert.doesNotMatch(shortcut, /button\.disabled = true/)
  assert.match(profiles, /App\.openShortcutGuide\('notify', 'profiles'\)/)
  assert.doesNotMatch(profiles, /action\.disabled = !validation\.valid/)
})
