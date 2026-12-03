const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm installments (atlas "ศูนย์ผ่อนชำระ" / "แก้แผนผ่อน").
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

const center = slice(app, '  // ── Calm Minimal installment center', '  // Override installment center to show progress bar')
const centerEntry = slice(app, '  App.openInstallmentCenter = function(cardId = \'\') {\n    const groups = (App.getInstallmentGroups?.() || []).filter(g => !cardId || g.walletId === cardId)\n', '    if (!groups.length) {')
const edit = slice(app, '  // ── Calm Minimal edit sheet (atlas "แก้แผนผ่อน")', '  App.openEditInstallmentGroup = function(groupId, cardId = \'\') {')
const editEntry = slice(app, '  App.openEditInstallmentGroup = function(groupId, cardId = \'\') {', '    const walletOpts = ')
const save = slice(app, '  App.saveInstallmentGroupEdit = function(groupId, cardId = \'\') {', '\n  }\n\n})();')
const del = slice(app, '  App.deleteInstallmentGroup = function(groupId) {', '  // ── Calm Minimal recurring form')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Installments')))

test('installment center and edit sheet dispatch to Calm under the flag only', () => {
  assert.match(center, /const isCalmInst = \(\) => document\.documentElement\.classList\.contains\('ui-v2'\) && !!window\.MTIcons/)
  assert.match(centerEntry, /App\._installmentCenterCardId = cardId \|\| ''\n\s*if \(isCalmInst\(\)\) return openInstallmentCenterCalm\(cardId, groups\)/)
  assert.match(editEntry, /if \(isCalmInstEdit\(\)\) return openEditInstallmentGroupCalm\(g, groupId, cardId, rows, past, first, total, paidKept\)/)
  assert.ok(app.includes('class="installment-compact-row installment-compact-row-edit"'), 'flag-off rows unchanged')
})

test('center: totals, one row per plan with no buttons, card filter, finished group', () => {
  const row = slice(center, 'function instRowCalm(g, cardId) {', 'function openInstallmentCenterCalm')
  assert.equal((row.match(/<button/g) || []).length, 0, 'the row itself is the action')
  assert.match(row, /onclick="App\.openEditInstallmentGroup\(\$\{jsArgI\(g\.id\)\}, \$\{jsArgI\(cardId\)\}\)"/)
  assert.match(row, /class="cm-meter\$\{done \? ' ok' : ''\}" role="progressbar"/)
  assert.match(row, /I\.tile\(I\.iconFor\(cat \|\| \{\}, 'card'\)\)/)
  const view = slice(center, 'function openInstallmentCenterCalm(cardId, groups) {', 'App._installmentCardFilterCalm = ')
  for (const text of ['ยอดผ่อนคงเหลือ', 'ต่อเดือน', 'ผ่อนครบแล้ว', 'เปิดผ่อนได้ตอนบันทึกรายจ่ายด้วยบัตรเครดิต', 'ยังไม่มีรายการผ่อน', 'ทุกบัตร']) assert.ok(view.includes(text), text)
  assert.match(view, /const monthly = active\.reduce\(\(sum, g\) => sum \+ Number\(g\.next\?\.amount \|\| 0\), 0\)/)
  const filter = slice(center, 'App._installmentCardFilterCalm = function(cardId = \'\') {', '\n  }\n')
  assert.match(filter, /App\.openActionSheet\(\{ title: 'แสดงแผนผ่อนของ', actions \}\)/)
  assert.match(filter, /\.filter\(Boolean\)/)
  assert.ok(icons.has('card'))
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const name of ['chevL', 'chevR', 'chevD', 'check']) assert.ok(icons.glyph(name, 16).length > empty, name)
})

test('delete and save come back to the same card view', () => {
  assert.equal((del.match(/App\.openInstallmentCenter\(App\._installmentCenterCardId \|\| ''\)/g) || []).length, 2)
  assert.match(save, /persist\(\); App\.closeDynamicSheet\('installment-edit-overlay'\); App\.openInstallmentCenter\(cardId\)/)
  assert.match(edit, /App\._deleteInstallmentGroupCalm = function\(groupId\) \{\n\s*App\.closeDynamicSheet\('installment-edit-overlay'\)\n\s*App\.deleteInstallmentGroup\(groupId\)/)
  assert.match(app, /class="cm-row cc-inst-row" role="button" tabindex="0" onclick="App\.openEditInstallmentGroup\(\$\{jsArg\(g\.id\)\}, \$\{jsArg\(cardId\)\}\)"/)
})

test('edit sheet keeps the ieg-* ids, scope writes the hidden input, live summary', () => {
  const sheet = slice(edit, 'function openEditInstallmentGroupCalm(', '\n  }\n')
  for (const id of ['ieg-months', 'ieg-total', 'ieg-scope', 'ieg-merchant', 'ieg-start', 'ieg-wallet', 'ieg-category', 'ieg-note', 'ieg-preview']) assert.ok(sheet.includes(`id="${id}"`), id)
  assert.match(sheet, /<input type="hidden" id="ieg-scope" value="future">/)
  assert.match(sheet, /App\.openDynamicSheet\('installment-edit-overlay', 'แก้แผนผ่อน', body\)/)
  for (const text of ['จำนวนงวด', 'จ่ายแล้ว', 'ยอดรวมทั้งชุด', 'งวดที่เหลือ', 'ทั้งชุด', 'ต่องวด', 'รวมทั้งหมด', 'คงเหลือ', 'ลบแผนผ่อน', 'บันทึก']) assert.ok(sheet.includes(text), text)
  assert.match(sheet, /const recalc = 'oninput="App\._installmentEditPreviewCalm\(\)"'/)
  assert.match(sheet, /id="ieg-months" value="\$\{esc\(months\)\}" \$\{recalc\}>/)
  assert.match(sheet, /id="ieg-total" value="\$\{esc\(total\)\}" \$\{recalc\}>/)
  const scope = slice(edit, 'App._installmentEditScopeCalm = function(btn, scope) {', '\n  }\n')
  assert.match(scope, /document\.getElementById\('ieg-scope'\)/)
  assert.match(scope, /App\._installmentEditPreviewCalm\(\)/)
  const preview = slice(edit, 'App._installmentEditPreviewCalm = function() {', '\n  }\n')
  assert.match(preview, /scope === 'future' \? Math\.max\(0, months - pastCount\)/)
  assert.match(preview, /scope === 'future' \? Math\.max\(0, total - paidKept\)/)
})

test('Calm installments slices: no emoji; CSS tokens only under .ui-v2', () => {
  assert.doesNotMatch(center + edit, /\p{Extended_Pictographic}/u)
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  const tokens = new Set([...(read('style_v2.css') + css).matchAll(/(--[a-z0-9-]+):/g)].map(m => m[1]))
  for (const [, name] of cssBlock.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(tokens.has(name), `token ${name} is defined`)
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
  assert.match(cssBlock, /\.ui-v2 \.inst-list \.inst-row \{ flex-wrap: nowrap;/)
})
