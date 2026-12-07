const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm split bill (atlas "หารบิล" / "รายละเอียดบิล" / "สมาชิก" / "เก็บบิล" /
// "เก็บสมาชิก" / "หารบิล · ว่าง").
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const src = read('split_bill.js')
const css = read('ui_v2.css')

function slice (text, startMarker, endMarker) {
  const start = text.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = text.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return text.slice(start, end)
}

const calm = slice(src, '  // ── Calm Minimal split bill', '  //  HOME / HISTORY')
const del = slice(src, '  App._sbDelete = function (billId) {', '  App._sbRestoreBill = function')
const delPerson = slice(src, '  App._sbDeletePerson = function (personId) {', '  App._sbRestorePerson = function')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Split bill')))

test('split bill screens open the Calm screens directly, with no legacy fork', () => {
  assert.ok(!/isCalmSb/.test(src), 'no Calm/legacy fork')
  assert.match(src, /const all = SbStore\.loadBills\(\)\n\s*return openSplitBillScreenCalm\(all\.filter\(b => !b\.archived\), all\.filter\(b => b\.archived\)\)/)
  assert.match(src, /if \(!bill\) return notify\('ไม่พบบิล', 'error'\)\n\s*return openSplitBillDetailCalm\(bill\)/)
  assert.match(src, /App\.openSplitPeopleScreen = function\(\) \{\n/)
  assert.doesNotMatch(src, /openSplitPeopleScreenCalm/)
})

test('list: totals use the pipeline total; active rows have no buttons; archived rows have one', () => {
  const state = slice(calm, 'function billStateCalm(b) {', 'function billRowCalm')
  assert.match(state, /runPipeline\(itemSubtotal\(b\), b\.pipeline, b\.rounding\)\.finalTotal/)
  assert.match(state, /App\.getSharedReceivableForTx\(linkState\.linkedTxId\)/)
  const row = slice(calm, 'function billRowCalm(b) {', 'function openSplitBillScreenCalm')
  const [archived, active] = row.split('    return `<div class="cm-row sb-row${st.done')
  assert.equal((archived.match(/<button/g) || []).length, 1)
  assert.match(archived, /App\._sbRestoreBill\(\$\{jsArg\(b\.id\)\}\)/)
  assert.equal((active.match(/<button/g) || []).length, 0)
  assert.match(active, /onclick="App\.openSplitBillDetail\(\$\{jsArg\(b\.id\)\}\)"/)
  const view = slice(calm, 'function openSplitBillScreenCalm(bills, archivedBills) {', 'function sbPersonRowCalm')
  for (const text of ['รอรับคืน', 'ต้องจ่ายคืน', 'บิลที่เก็บไว้', 'ยังไม่มีบิลร่วม', 'สร้างบิล', 'สมาชิก']) assert.ok(view.includes(text), text)
  assert.ok(icons.has('split') && icons.has('people'))
})

test('detail: person rows carry at most one action, linked payment row, menu', () => {
  const person = slice(calm, 'function sbPersonRowCalm(p, st, bill) {', 'function sbLinkedCalm')
  // One action at a time: ได้รับ when they owe you, else จ่ายคืน when you owe them.
  assert.equal((person.match(/<button/g) || []).length, 2)
  assert.match(person, /const action = canReceive\n      \? `[^`]*ได้รับ<\/button>`\n      : oweLeft > 0\.005\n        \? `[^`]*App\._sbOpenPayback\([^`]*จ่ายคืน<\/button>`\n        : ''/)
  assert.match(person, /const canReceive = st\.linkState\.linkedTxId && settle && Number\(settle\.remaining \|\| 0\) > 0\.005/)
  assert.match(person, /App\.openSharedExpenseReimbursement\(\$\{jsArg\(st\.linkState\.linkedTxId\)\},\{amount:\$\{r2\(settle\.remaining\)\}/)
  for (const text of ['คุณ', 'คืนแล้ว', 'คืนบางส่วน', 'ค้าง', 'โอนให้', 'ไม่ติดค้าง']) assert.ok(person.includes(text), text)
  const linked = slice(calm, 'function sbLinkedCalm(bill, st) {', 'function openSplitBillDetailCalm')
  assert.match(linked, /App\.openSplitBillLinkedTransaction\(\$\{jsArg\(bill\.id\)\}\)/)
  assert.match(linked, /App\.openSplitBillLinkedTxForm\(\$\{jsArg\(bill\.id\)\}\)/)
  const detail = slice(calm, 'function openSplitBillDetailCalm(bill) {', 'App._sbDetailActionsCalm = ')
  assert.match(detail, /id="sb-detail-copy" class="sb-copy-buffer"/)
  for (const text of ['ยอดบิล', "'ทั้งบิล'", 'รอรับ', 'ได้คืนแล้ว', 'ผูกกับรายการจ่าย']) assert.ok(detail.includes(text), text)
  const menu = slice(calm, 'App._sbDetailActionsCalm = function (billId) {', 'App.openSplitPeopleScreen = function(')
  for (const label of ['แก้ไขบิล', 'คัดลอกข้อความสรุป', 'ทำซ้ำบิล', 'เก็บบิล']) assert.ok(menu.includes(`'${label}'`), label)
  assert.match(menu, /label: `บันทึกรับคืน \$\{fmt\(rec\.remaining\)\}`/)
  assert.match(menu, /\]\.filter\(Boolean\)/)
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const name of ['chevL', 'chevR', 'plus', 'people', 'edit', 'dots', 'link', 'warn', 'copy', 'list', 'inbox', 'down', 'refresh']) assert.ok(icons.glyph(name, 16).length > empty, name)
})

test('people: row menu, rename through askText, archive and restore', () => {
  const view = slice(calm, 'App.openSplitPeopleScreen = function() {', 'App._sbPersonActionsCalm = ')
  assert.match(view, /id="sbp-newname"/)
  assert.match(view, /onclick="App\._sbPersonActionsCalm\(\$\{jsArg\(p\.id\)\}\)"/)
  assert.equal((view.match(/<button/g) || []).length, 2, 'back + add only')
  const menu = slice(calm, 'App._sbPersonActionsCalm = function (personId) {', 'App._sbRenamePersonCalm = ')
  for (const label of ['เรียกคืน', 'แก้ชื่อ', 'เก็บสมาชิก']) assert.ok(menu.includes(`'${label}'`), label)
  const rename = slice(calm, 'App._sbRenamePersonCalm = function (personId) {', '\n  }\n')
  assert.match(rename, /App\.askText\(\{ title: 'แก้ชื่อสมาชิก'/)
  assert.match(rename, /SbStore\.upsertPerson\(\{ \.\.\.existing, name, updatedAt: nowISO\(\) \}\)/)
})

test('archive dialogs: Calm copy, not destructive red, still archive (never delete)', () => {
  assert.match(del, /return App\.showConfirm\(\{ title:`เก็บบิล "\$\{bill\.title\|\|'บิล'\}"\?`, confirmLabel:'เก็บ'/)
  assert.match(del, /SbStore\.archiveBill\(billId\)/)
  assert.match(delPerson, /return App\.showConfirm\(\{ title:`เก็บ "\$\{p\.name\}"\?`, confirmLabel:'เก็บ'/)
  assert.match(delPerson, /SbStore\.archivePerson\(personId\)/)
  assert.doesNotMatch(del.split('\n').find(l => l.includes('App.showConfirm(')), /danger:true/)
})

test('Calm split bill slice: no emoji; CSS tokens only under .ui-v2', () => {
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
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
