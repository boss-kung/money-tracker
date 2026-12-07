const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm split bill wizard (atlas "สร้างบิล 1–5"): same draft, ids and handlers
// as the legacy steps; back in the header, one sticky next button, item rows
// with no buttons, one action per payment row, an emoji-free chat message.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const src = read('split_bill.js')
const css = read('ui_v2.css')
const defined = new Set([...read('style_v2.css').matchAll(/(--[a-z0-9-]+)\s*:/g), ...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]))

function slice (text, startMarker, endMarker) {
  const start = text.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = text.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return text.slice(start, end)
}

const wiz = slice(src, '  // ── Calm Minimal bill wizard', '  // ── Back helper')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Split bill wizard')))
const EMOJI = /\p{Extended_Pictographic}/u

test('each wizard step renders Calm directly, with no legacy fork', () => {
  assert.ok(!/isCalmSb/.test(src), 'no Calm/legacy fork')
  // each step function is the Calm renderer itself, with no forwarders
  for (const n of [1, 3, 4, 5, 6]) assert.ok(wiz.includes(`function _sbStep${n}(opts) {`), `step ${n}`)
  assert.match(src, /function _lineText\(bill, result\) \{\n/)
  assert.doesNotMatch(src, /function \w+\([^)]*\) \{\n\s*return \w+Calm\([^)]*\)\n\s*\}/, 'no forwarders to a *Calm helper')
  assert.match(src, /notify\('บันทึกบิลแล้ว', 'success'\)/)
})

test('header: back, title, step count and a 5-part progress bar; one sticky next button', () => {
  assert.match(wiz, /const SB_STEP_TITLES_CALM = \['', 'ข้อมูลบิลและคน', 'รายการอาหาร', 'ค่าบริการและส่วนลด', 'ใครจ่ายไปแล้ว', 'สรุปและส่ง'\]/)
  const head = slice(wiz, 'function sbWizHeadCalm(backFn) {', 'function sbWizFootCalm')
  assert.match(head, /class="sub-header cm-subhead"/)
  assert.match(head, /aria-label="ย้อนกลับ" onclick="\$\{backFn\}"/)
  assert.match(head, /sb-wiz-count/)
  assert.match(head, /role="progressbar"/)
  const foot = slice(wiz, 'function sbWizFootCalm(label, fn) {', 'function sbWizOpenCalm')
  assert.match(foot, /class="sb-wiz-foot"/)
  assert.equal((foot.match(/<button/g) || []).length, 1)
})

test('step 1 keeps the legacy ids so _sbNext1 reads the same fields', () => {
  const s1 = slice(wiz, 'function _sbStep1(opts) {', 'function _sbItemFormCalm')
  for (const id of ['sb1-title', 'sb1-date', 'sb1-total', 'sb1-owner', 'sb2-newname']) assert.ok(s1.includes(`id="${id}"`), id)
  assert.match(s1, /<input type="checkbox" class="sb-pick-check" data-person="\$\{esc\(p\.id\)\}"\$\{on \? ' checked' : ''\} onchange="App\._sbTogglePerson\(/)
  assert.match(s1, /App\._sbQuickAdd\(\)/)
  assert.match(s1, /App\._sbNext1\(\)/)
})

test('people changes keep what was typed in step 1 (flag on and off)', () => {
  const keep = slice(src, '  function _sbKeepStep1Fields() {', '\n  }\n')
  for (const id of ['sb1-title', 'sb1-date', 'sb1-total', 'sb1-owner']) assert.ok(keep.includes(`'${id}'`), id)
  for (const fn of ['_sbTogglePerson = function (id)', '_sbSelectAllPeople = function ()', '_sbClearAllPeople = function ()', '_sbQuickAdd = function ()']) {
    const body = slice(src, `  App.${fn} {`, '\n  }\n')
    assert.match(body, /_sbKeepStep1Fields\(\)/, fn)
  }
})

test('items: rows have no buttons, tap edits; the item card holds delete, cancel and save', () => {
  const s3 = slice(wiz, 'function _sbStep3(opts) {', 'function _sbBuildPreviewRows')
  const row = slice(s3, 'const rowCalm = (item, i) => {', '\n    }\n')
  assert.doesNotMatch(row, /<button/)
  assert.match(row, /onclick="App\._sbEditItem\(\$\{i\}\)"/)
  assert.match(s3, /App\._sbAddItem\(\)/)
  const form = slice(wiz, 'function _sbItemFormCalm(item, index) {', 'function _sbStep3')
  for (const id of ['sbi-name', 'sbi-price', 'sbi-disc-mode', 'sbi-disc-val']) assert.ok(form.includes(`id="${id}"`), id)
  assert.match(form, /id="sbi-ratio-\$\{esc\(p\.personId\)\}"/)
  assert.match(form, /class="cm-toggle" role="switch"/)
  assert.match(form, /App\._sbItemSetMode\('equal'\)/)
  assert.match(form, /App\._sbItemSetMode\('ratio'\)/)
  assert.match(form, /App\._sbDeleteItem\(\$\{index\}\)/)
  assert.match(form, /App\._sbItemCancel\(\)/)
  assert.match(form, /App\._sbItemSave\(\)/)
})

test('charges: one switch per step, same pipe-mode/pipe-val ids, live preview card', () => {
  const s4 = slice(wiz, 'function _sbStep4(opts) {', 'function _sbStep5')
  assert.match(s4, /id="pipe-mode-\$\{i\}"/)
  assert.match(s4, /id="pipe-val-\$\{i\}"/)
  assert.match(s4, /class="cm-toggle" role="switch"[^>]*onclick="App\._sbPipeToggle\(\$\{i\}\)"/)
  assert.match(s4, /App\._sbPipeMove\(\$\{i\}, ?-1\)/)
  assert.match(s4, /App\._sbToggleRounding\(\)/)
  assert.match(s4, /id="sb-preview-card" class="cm-card sb-preview"/)
  assert.ok(wiz.includes('function _sbBuildPreviewRows() {'))
  for (const g of ['up', 'down']) assert.ok(icons.glyph(g, 16).length > icons.glyph('no-such-glyph', 16).length, g)
})

test('payments: the amount field is the one action; pay-all sits under the name', () => {
  const s5 = slice(wiz, 'function _sbStep5(opts) {', 'function _sbStep6')
  const row = slice(s5, 'return `<div class="cm-row sb-pay-row">', '</div>`')
  const [main, after] = row.split('<div class="sb-pay-input">')
  assert.match(main, /class="cm-row-main"[\s\S]*class="sb-pay-all" onclick="App\._sbPayAll\(\$\{jsId\}\)">จ่ายทั้งบิล<\/button><\/div>/)
  assert.match(after, /id="pay-\$\{domId\}"/)
  assert.match(after, /id="pay-x-\$\{domId\}" class="sb-pay-clear"/)
  assert.equal((after.match(/<button/g) || []).length, 1, 'only the clear button inside the field')
  assert.match(s5, /id="sb-pay-remaining"/)
  assert.match(cssBlock, /\.ui-v2 \.sb-wiz-calm \.sb-pay-row \{ flex-wrap: nowrap;/)
})

test('summary: transfers, shares, the emoji-free message, copy and save', () => {
  const s6 = slice(wiz, 'function _sbStep6(opts) {', '\n  }\n\n')
  assert.match(s6, /id="sb6-copy-text"/)
  assert.match(s6, /App\._sbCopyLine\(this\)/, 'the copy button passes itself so it can confirm in place')
  assert.match(s6, /App\._sbSaveBill\(\)/)
  const msg = slice(src, '  function _lineText(bill, result) {', '\n  }\n')
  assert.doesNotMatch(msg, EMOJI)
  for (const text of ['สรุปการโอน', 'ยอดของแต่ละคน', 'ยอดรวม']) assert.ok(msg.includes(text), text)
})

test('Calm wizard: no emoji; CSS uses defined tokens only under .ui-v2', () => {
  assert.doesNotMatch(wiz, EMOJI)
  assert.ok(cssBlock.length > 500)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  for (const m of cssBlock.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(defined.has(m[1]), m[1])
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
})
