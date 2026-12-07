const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// UX polish audit 2026-12-07 (docs/UX_POLISH_AUDIT_2026-12-07.md), P2 items 25–35.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')
const css = read('ui_v2.css')
const Calc = require('../calculations.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

test('P2-25 the wallets header keeps + and one labelled menu', () => {
  const view = slice(app, '  App._renderWalletsCalm = function (content, {', '  App.renderWallets = function()')
  const actions = slice(view, '    const actions = reorder', '    content.innerHTML')
  assert.equal((actions.match(/wallet-head-btn/g) || []).length, 2, 'two header icons, not four')
  assert.match(actions, /aria-label="ตัวเลือกกระเป๋า" onclick="App\.openWalletsMenu\(\)">\$\{I\.glyph\('dots', 20\)\}/)
  const menu = slice(app, '  App.openWalletsMenu = function () {', '\n  }\n')
  for (const label of ['อัปเดตราคาทองและค่าเงิน', 'ปรับยอดตามยอดจริง', 'จัดเรียงกระเป๋า']) assert.ok(menu.includes(`label: '${label}'`), label)
})

test('P2-26 a scrolling segmented row fades the edge that has more tabs', () => {
  const sync = slice(app, '  function syncSegFade(el) {', '  App._syncDateHints = function')
  assert.match(sync, /el\.classList\.toggle\('fade-l', max > 2 && el\.scrollLeft > 2\)/)
  assert.match(sync, /el\.classList\.toggle\('fade-r', max > 2 && el\.scrollLeft < max - 2\)/)
  assert.match(sync, /root\.querySelectorAll\?\.\('\.cm-seg'\)\.forEach\(syncSegFade\)/)
  for (const cls of ['fade-r', 'fade-l', 'fade-l.fade-r']) assert.ok(css.includes(`.ui-v2 .cm-seg.${cls} {`), cls)
})

test('P2-27 no-merchant rows do not repeat the category; detail labels stay on one line', () => {
  assert.match(app, /\} else if \(cat\?\.label && title !== cat\.label\) meta\.push\(cat\.label\)/)
  const hero = slice(app, '    const heroMeta = [', '].filter(Boolean)')
  assert.ok(!hero.includes('cat.label') && !hero.includes('wallet.name'), 'category and wallet sit in the rows below')
  assert.match(css, /\.ui-v2 \.tx-detail-calm \.detail-label \{ flex: 0 0 auto; min-width: 7em; white-space: nowrap;/)
  assert.match(css, /\.ui-v2 \.tx-detail-calm \.detail-row \.detail-value \{ flex: 1 1 auto !important; min-width: 0; white-space: normal !important; \}/, 'a long value wraps instead of running off the sheet')
})

test('P2-28 one money and percent rule', () => {
  assert.equal(Calc.fmt(123.999), '฿124', 'no .00 after rounding to satang')
  assert.equal(Calc.fmt(124), '฿124')
  assert.equal(Calc.fmt(19.3), '฿19.30')
  assert.equal(Calc.fmt(2309.14), '฿2,309.14')
  assert.equal(Calc.fmtPct(51.4), '51%')
  assert.equal(Calc.fmtPct(0.3), '<1%')
  assert.equal(Calc.fmtPct(-0.3), '0%')
  assert.equal(Calc.fmtPct(-12.6), '-13%')
  assert.doesNotMatch(app, /toFixed\(1\)\}%`/, 'no one-decimal percent text')
  assert.doesNotMatch(app, /minimumFractionDigits:2, maximumFractionDigits:2 \}\)\n\s*const money = n => `฿\$\{fmt\(n\)\}`/, 'card benefits no longer force .00')
})

test('P2-29 sheet close buttons render the x glyph, not the ✕ character', () => {
  assert.doesNotMatch(app, />✕<\/button>|>×<\/button>/)
  assert.match(app, /onclick="App\.closeDynamicSheet\(\$\{MTSafeRender\.jsArg\(id\)\}\)" aria-label="ปิด" data-cm-chrome="1">\$\{window\.MTIcons\.glyph\('x', 18\)\}/)
})

test('P2-30 a pending delete is the only action on the transaction sheet', () => {
  const render = slice(app, '  App._renderTxDetail = function() {', '\n  }\n')
  assert.match(render, /\$\{S\.deleteConfirm \? '<div class="tx-detail-actions tx-detail-actions-calm is-confirming" hidden><\/div>' : `<div class="tx-detail-actions tx-detail-actions-calm">/, 'an empty box keeps the peek sheet measurable')
})

test('P2-31 payment channels add through + in the header', () => {
  const add = slice(app, '  App.openAddChannel = function(', '  App.saveCustomChannel = function(')
  assert.match(add, /App\.askText\(\{ title: 'เพิ่มช่องทางการจ่าย'/)
  const save = slice(app, '  App.saveCustomChannel = function(', '  App.deleteCustomChannel = function(')
  assert.match(save, /c\.label\.toLowerCase\(\) === label\.toLowerCase\(\)/, 'duplicates of default channels are caught too')
  assert.ok(!css.includes('channel-add-calm'), 'inline add styles removed')
})

test('P2-32 an unpriced coin shows — and is left out of totals, with a note', () => {
  assert.match(app, /App\.cryptoHoldingHasPrice = holding => Number\(App\.getCryptoPriceTHB\(holding\) \|\| 0\) > 0/)
  const pl = slice(app, '  App.getCryptoHoldingUnrealizedPLTHB = function(holding) {', '\n  }\n')
  assert.match(pl, /if \(!App\.cryptoHoldingHasPrice\(holding\)\) return 0/)
  const sum = slice(app, '  App.getCryptoPortfolioSummary = function() {', '\n  }\n')
  assert.match(sum, /const totalCostTHB = round2\(priced\.reduce/, 'cost of unpriced coins does not read as a loss')
  assert.match(sum, /unpricedCount,/)
  assert.match(app, /ไม่รวม \$\{summary\.unpricedCount\} เหรียญที่ยังไม่มีราคา/)
  assert.match(app, /ไม่รวมคริปโต \$\{n\} เหรียญที่ยังไม่มีราคา/)
  assert.match(app, /\$\{price \? cryptoMoneyCalm\(value\) : '—'\}\$\{small\}/)
})

test('P2-33 future-dated rows are marked and kept out of totals everywhere', () => {
  assert.match(app, /const ahead = !scheduled && String\(tx\.date \|\| ''\) > getTODAY\(\)/)
  assert.match(app, /ahead \? '<span class="cm-row-badges"><span class="cm-badge">ล่วงหน้า<\/span><\/span>'/)
  const list = slice(app, '  App.renderTransactionsList = function() {', '  App.loadMoreTransactions = function()')
  assert.match(list, /const posted = filtered\.filter\(t => String\(t\.date \|\| ''\) <= todayIso\)/)
  assert.match(list, /ล่วงหน้า \$\{aheadText\} ยังไม่นับในยอด/)
  assert.match(list, /รายการ\$\{aheadNote\}`/)
  assert.match(app, /ไม่รวมล่วงหน้า \$\{FMT\(d\.aheadTotals\.income\)\}/, 'home stats already exclude future rows (Calc.isPostedTx)')
  assert.match(app, /ยังไม่นับในยอดจนถึงวันที่ของรายการ/)
})

test('P2-34 date fields get a Thai Buddhist-era hint only on non-Thai devices', () => {
  const hint = slice(app, '  const DEVICE_THAI = ', '  const syncShellExtras')
  assert.match(hint, /if \(DEVICE_THAI\) return/)
  assert.match(hint, /if \(hint\.textContent !== text\) hint\.textContent = text/, 'no observer feedback loop')
  const m = /App\._thaiDateHint = function \(value\) \{([\s\S]*?)\n  \}/.exec(hint)
  const fn = new Function('value', 'const TH_MONTHS = ' + /const TH_MONTHS = (\[[^\]]+\])/.exec(hint)[1] + ';' + m[1])
  assert.equal(fn('2026-12-07'), '7 ธ.ค. 2569')
  assert.equal(fn(''), '')
})

test('P2-35 sample privilege title is spelled right', () => {
  for (const file of ['sample-data_v2.js', 'demo/sample-data_demo.js']) {
    const src = read(file)
    assert.ok(!src.includes('ชำระโลกมติ'), file)
    assert.ok(src.includes('บัตรเครดิต ชำระอัตโนมัติ รับเงินคืน 5%'), file)
  }
})
