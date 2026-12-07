const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// r215: CC pay sheet, Shortcut profile load error, add-tx cycle-shift row.
const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const profiles = fs.readFileSync(path.join(root, 'shortcut_profiles.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const calmPay = app.slice(app.indexOf('    const calmHtml = `'), app.indexOf("    document.getElementById('cc-pay-content').innerHTML = calmHtml"))

test('CC pay (Calm): pick rows keep the select ids, amount chips sit under the amount, no legacy pieces', () => {
  assert.ok(calmPay.length > 500, 'Calm CC pay template found')
  for (const id of ['cc-pay-statement', 'cc-pay-wallet', 'cc-pay-amount', 'cc-pay-has-discount', 'cc-pay-discount', 'cc-pay-cash-amount', 'cc-pay-preview', 'cc-pay-submit']) {
    assert.match(calmPay, new RegExp(`id="${id}"`), id)
  }
  assert.match(calmPay, /<label class="cm-row cc-pay-pick">\$\{I\.tile\('calendar', \{ size: 'sm' \}\)\}<span class="cm-row-main"><span class="cm-row-sub">รอบที่ชำระ<\/span><select class="cc-pay-select" id="cc-pay-statement"/)
  assert.match(calmPay, /App\._ccRangeLabel\(st\.start, st\.end\)|calmStatementOptions/)
  assert.ok(calmPay.indexOf('id="cc-pay-amount"') < calmPay.indexOf('cc-pay-chips') && calmPay.indexOf('cc-pay-chips') < calmPay.indexOf('cc-pay-has-discount'), 'chips between amount and discount')
  assert.match(calmPay, /class="cm-toggle\$\{hasDiscount \? ' on' : ''\}" role="switch" aria-checked=/)
  assert.doesNotMatch(calmPay, /s-label|settings-row|amount-summary-card|class="chip"|btn-primary|I\.tile\('tag'/)
})

test('CC pay (Calm): summary renders as lines and the button names the amount', () => {
  assert.match(app, /if \(submit && !submit\.dataset\.editing && !submit\.dataset\.slide\) submit\.textContent = cashAmount > 0 \? `ชำระ \$\{Calc\.fmt\(cashAmount\)\}` : 'ชำระบัตรเครดิต'/)
  assert.match(app, /App\._syncCCPaySlide\?\.\(cashAmount\)/, 'with the slide, the slide names the amount')
  assert.match(app, /if \(preview\) \{\n\s*const line = \(label, value, cls = ''\) => `<div class="cc-pay-line/)
  assert.match(app, /btn\.setAttribute\(btn\.classList\.contains\('cm-toggle'\) \? 'aria-checked' : 'aria-pressed'/)
})

test('Shortcut profiles (Calm): load error is the app empty state with an outline retry', () => {
  assert.match(profiles, /<div class="cm-card shortcut-profile-state is-error is-calm" role="alert">\$\{root\.MTIcons\.tile\('warn', \{ size: 'lg' \}\)\}<strong>โหลดโปรไฟล์เดิมไม่สำเร็จ<\/strong>/)
  assert.match(profiles, /<button type="button" class="cm-btn outline sm" data-profile-action="retry">ลองอีกครั้ง<\/button>/)
})

test('Add tx (Calm): cycle shift is a switch row', () => {
  const block = app.slice(app.indexOf('  function injectBenefitCycleShiftControl() {'), app.indexOf("  MTScreenHooks.register('addTransactionDetail', 'benefits.cycle-shift'"))
  assert.match(block, /<div class="cm-card benefit-cycle-shift-calm"><div class="cm-row">/)
  assert.match(block, /<button type="button" class="cm-toggle" role="switch" aria-checked="\$\{active \? 'true' : 'false'\}" aria-labelledby="benefit-cycle-shift-label" onclick="App\.setBenefitCycleShiftNext/)
  assert.ok(!block.includes('class="card card-pad"'), 'no legacy card')
})

test('CSS: r215 rules are scoped and use tokens only', () => {
  const blocks = [css.slice(css.indexOf('Calm Minimal — CC pay sheet (r215)')), css.slice(css.indexOf('Shortcut bank profiles — load error'))]
  for (const b of blocks) for (const r of b.split('\n').filter(l => l.startsWith('.ui-v2'))) assert.doesNotMatch(r, /#[0-9a-f]{3,8}\b/i, r)
  assert.match(css, /\.ui-v2 \.benefit-cycle-shift-calm \.cm-row \{ flex-wrap: nowrap;/)
})

test('CC pay slide: drag past 72%, ink flood, busy, paid; Enter and a button pay too', () => {
  const block = app.slice(app.indexOf('   Card payment slide (docs/UI_DESIGN_SPEC.md'), app.indexOf('   Transaction detail: peek'))
  assert.match(block, /const MARK = 0\.72/)
  assert.match(block, /slide\.dataset\.state = 'flood'[\s\S]*slide\.dataset\.state = 'busy'[\s\S]*try \{ App\.saveCCPay\(\) \} finally \{ pending = false \}/)
  assert.match(block, /if \(slide\.isConnected && slide\.dataset\.state === 'busy'\) reset\(slide\)/, 'a refused payment slides back')
  assert.match(block, /if \(e\.detail === 0\) \{ complete\(slide\); return \}/, 'Enter / Space pays')
  assert.match(app, /if \(!App\._ccPayPaidThenClose\?\.\(\)\) App\.closeOverlay\('overlay-cc-pay'\)/)
  assert.match(app, /\$\{editingTx \? '' : `<div class="cc-pay-slide" id="cc-pay-slide" data-state="idle">/, 'editing keeps the plain button')
  assert.match(app, /onclick="App\.saveCCPay\(\)">\$\{editingTx \? title : 'ยืนยันด้วยปุ่มแทน'\}<\/button>/)
  const css = fs.readFileSync(path.join(__dirname, '..', 'ui_v2.css'), 'utf8')
  assert.match(css, /\.cc-pay-slide:not\(\[data-state="idle"\]\) \.cc-pay-slide-fill \{ width: 100%; background: var\(--ink\); \}/)
  assert.match(css, /\.cc-pay-slide\[data-state="paid"\] \.cc-pay-slide-fill \{ background: var\(--income\); \}/)
})
