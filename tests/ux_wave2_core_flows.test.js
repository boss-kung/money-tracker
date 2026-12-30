const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')

const app = read('app_v2.js')
const bnpl = read('bnpl.js')

test('Wave 2: Wallet Form always renders #wf-cc-balance-group and preserves negative sign on overdrawn non-CC wallets', () => {
  assert.match(app, /<input class="form-input" type="number" step="0\.01" id="wf-balance" value="\$\{w && !isCC && !isBNPL \? Number\(w\.balance \|\| 0\) : ''\}">/)
  assert.match(app, /<div class="form-group" id="wf-cc-balance-group" style="\$\{\(isCC \|\| isBNPL\)\?'':'display:none'\}">/)
})

test('Wave 2: App.deleteWallet confirms before deleting/archiving, checks upcomingBills refs, and closes open detail sub-screen', () => {
  const start = app.indexOf('  App.deleteWallet = function(id, confirmed = false) {')
  assert.ok(start > 0, 'deleteWallet accepts confirmed flag')
  const fn = app.slice(start, app.indexOf('  App.deleteCategory = function', start))
  assert.match(fn, /const upcomingRefs = \(S\.upcomingBills \|\| \[\]\)\.filter\(bill => bill\.walletId === id\)\.length/)
  assert.match(fn, /if \(!confirmed && typeof App\.showConfirm === 'function'\)/)
  assert.match(fn, /onConfirm: \(\) => App\.deleteWallet\(id, true\)/)
  assert.match(fn, /closeIfViewingWallet\(\)/)
})

test('Wave 2: CC Detail pay button passes due.statementId without closing sub-screen, and saveCCPay checks #sub-screen.open', () => {
  assert.match(app, /class="cm-btn cc-ink-pay" onclick="App\.openCCPay\(\$\{jsArg\(cardId\)\}, '', \$\{jsArg\(due\?\.statementId \|\| ''\)\}\)">ชำระบัตร<\/button>/)
  assert.match(app, /const subScreenCardId = document\.querySelector\('#sub-screen\.open \.cc-detail-screen'\)\?\.dataset\.cardId \|\| ''/)
})

test('Wave 2: bnpl.js no longer calls nonexistent App.toast and handles null payment results with inline errors', () => {
  assert.doesNotMatch(bnpl, /App\??\.toast/)
  assert.match(bnpl, /if \(!tx\) \{[\s\S]*App\._showFieldError\('bnpl-pay-date', errMsg\)/)
  assert.match(bnpl, /App\._showFieldError\(fieldId, msg\)/)
})

test('Wave 2: Transactions list keeps filter panel mounted when updating amount/wallet/category/search filters', () => {
  assert.match(app, /App\.renderTransactionsList = function\(opts = \{\}\) \{/)
  assert.match(app, /const rowsEl = opts\?\.keepControls \? el\.querySelector\('#tx-list-rows'\) : null/)
  assert.match(app, /el\.innerHTML = txStaticControlsHtml\(months\) \+ `<div id="tx-list-rows">\$\{rowsHtml\}<\/div>`/)
  assert.match(app, /App\.setTxAmountFilter = function\(kind, value\) \{[\s\S]{0,160}App\.renderTransactionsList\(\{ keepControls: true \}\)/)
})

test('Wave 2: Add Transaction numpad and calculator support keyboard/screen-reader click activation (event.detail === 0)', () => {
  const bind = app.slice(app.indexOf('  App._bindAddTxAmountEvents = function() {'), app.indexOf('  App._padPreset = function'))
  assert.match(bind, /closest\?\.\('\[data-numpad-key\], \[data-calc-op\]'\)/, 'digits and operators share one listener')
  assert.match(bind, /numpad\.addEventListener\('click', \(event\) => \{\s*\n\s*if \(event\.detail !== 0\) return/)
})

test('Wave 2: postRecurringNow persists undo rollback and refreshes active sub-screen; App.insightAct closes Reports AI Coach sheet', () => {
  const post = app.slice(app.indexOf('  App.postRecurringNow = function'), app.indexOf('  App.skipRecurringNow = function'))
  assert.match(post, /persist\('recurring-post-undo'\)/)
  assert.match(post, /App\._refreshRecurringSurface\(\)/)
  const surface = app.slice(app.indexOf('  App._refreshRecurringSurface = function'), app.indexOf('  App.postRecurringNow = function'))
  assert.match(surface, /ss\.querySelector\('\.upcoming-calm'\)/)
  const act = app.slice(app.indexOf('  App.insightAct = function'), app.indexOf('  App.openReportsCoach = function'))
  assert.match(act, /App\.closeReportsCoach\?\.\(\)/)
})
