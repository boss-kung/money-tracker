const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm loans (atlas "ให้ยืมเงิน" / "รายละเอียดการให้ยืม" / "บันทึกการให้ยืม" / "รับคืน").
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const src = read('loans_v2.js')
const css = read('ui_v2.css')

function slice (text, startMarker, endMarker) {
  const start = text.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = text.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return text.slice(start, end)
}

const calm = slice(src, '  // ── Calm Minimal loans', '  // ── List Screen ─')
const save = slice(src, '  App._loanSave = function () {', '  App._loanDeleteConfirm = function (id) {')
const repay = slice(src, '  App._repaySave = function () {', '  App._loanDeleteRepayment = function (loanId, repId) {')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Loans')))

test('loans open the Calm screens directly, with no legacy fork', () => {
  assert.ok(!/isCalmLoans|_renderLoan(List|Detail|Form)|_renderRepaymentForm/.test(src), 'no Calm/legacy fork')
  assert.match(src, /App\.openSubScreen\(renderLoanListCalm\(\)\)/)
  assert.match(src, /App\.openSubScreen\(renderLoanDetailCalm\(loan\)\)/)
  assert.match(src, /return openLoanFormCalm\(\)/)
  assert.match(src, /return openRepaymentFormCalm\(loan\)/)
})

test('list: hero total, rows open the detail with one "รับคืน" action while owed, settled group, empty state', () => {
  const row = slice(calm, 'function loanRowCalm(l) {', 'function renderLoanListCalm')
  assert.equal((row.match(/<button/g) || []).length, 1, 'one action per row (P1-18)')
  assert.match(row, /settled\n        \? window\.MTIcons\.glyph\('chevR', 18\)/, 'a settled row has no action')
  assert.match(row, /onclick="event\.stopPropagation\(\);App\.openRepaymentForm\(\$\{jsArg\(l\.id\)\}, \{ from: 'list' \}\)">รับคืน<\/button>/)
  assert.match(row, /onclick="App\.openLoanDetail\(\$\{jsArg\(l\.id\)\}\)"/)
  assert.match(row, /<span class="cm-caption">ค้าง<\/span>/)
  const badge = slice(calm, 'function loanBadgeCalm(loan) {', 'function loanRowCalm')
  for (const text of ['ครบ', 'เกินกำหนด', 'ใกล้นัดคืน']) assert.ok(badge.includes(text), text)
  const list = slice(calm, 'function renderLoanListCalm() {', 'function renderLoanDetailCalm')
  for (const text of ['ยังค้างรับ', 'คืนครบแล้ว', 'ยังไม่มีเงินที่ให้ยืมค้างอยู่', 'บันทึกการให้ยืม']) assert.ok(list.includes(text), text)
  assert.match(list, /aria-label="บันทึกการให้ยืม" onclick="App\.openLoanForm\(\)"/)
  assert.ok(icons.has('cash'))
})

test('detail: facts, repayment rows open a menu, sticky repay button only while owed', () => {
  const detail = slice(calm, 'function renderLoanDetailCalm(loan) {', 'App._loanRepActionsCalm = ')
  for (const text of ['ค้างรับ', 'ให้ยืมเมื่อ', 'จากกระเป๋า', 'นัดคืน', 'ติดต่อ', 'ประวัติการคืน', 'บันทึกการรับคืน']) assert.ok(detail.includes(text), text)
  assert.match(detail, /onclick="App\._loanRepActionsCalm\(\$\{jsArg\(loan\.id\)\}, \$\{jsArg\(r\.id\)\}\)"/)
  assert.match(detail, /\$\{settled \? '' : `<div class="loan-detail-foot">/)
  assert.match(detail, /aria-label="แก้ไข" onclick="App\.openLoanForm\(\$\{jsArg\(loan\.id\)\}\)"/)
  const menu = slice(calm, 'App._loanRepActionsCalm = function (loanId, repId) {', '\n  }\n')
  assert.match(menu, /'ลบรายการรับคืน'/)
  assert.match(menu, /\]\.filter\(Boolean\)/)
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const name of ['chevL', 'chevR', 'plus', 'edit', 'down', 'trash']) assert.ok(icons.glyph(name, 16).length > empty, name)
})

test('forms are sheets on the same ids; saves close them only on success', () => {
  const form = slice(calm, 'function openLoanFormCalm() {', 'App._repSetCalm = ')
  for (const id of ['loan-borrower-name', 'loan-borrower-contact', 'loan-amount', 'loan-wallet', 'loan-date', 'loan-due-date', 'loan-note']) assert.ok(form.includes(`id="${id}"`), id)
  assert.match(form, /App\.openDynamicSheet\('loan-form-sheet', isEdit \? 'แก้ไขการให้ยืม' : 'บันทึกการให้ยืม', body, '<button type="button" class="cm-btn sm" onclick="App\._loanSave\(\)">บันทึก<\/button>'\)/)
  assert.match(form, /App\.closeDynamicSheet\('loan-form-sheet'\); App\._loanDeleteConfirm/)
  const rep = slice(calm, 'function openRepaymentFormCalm(loan) {', '\n  }\n')
  for (const id of ['rep-amount', 'rep-wallet', 'rep-date', 'rep-note']) assert.ok(rep.includes(`id="${id}"`), id)
  for (const text of ['ทั้งหมด', 'ครึ่งหนึ่ง', 'เข้ากระเป๋า']) assert.ok(rep.includes(text), text)
  assert.match(rep, /App\.openDynamicSheet\('loan-repay-sheet', `รับคืนจาก\$\{loan\.borrowerName\}`, body\)/)
  assert.equal((save.match(/App\.closeDynamicSheet\?\.\('loan-form-sheet'\)/g) || []).length, 2)
  assert.ok(save.indexOf("toast('กรุณากรอกชื่อคนยืม'") < save.indexOf('closeDynamicSheet'), 'validation runs before closing')
  assert.match(repay, /App\.closeDynamicSheet\?\.\('loan-repay-sheet'\)\n\s*if \(typeof toast === 'function'\) toast\('บันทึกการรับคืนแล้ว', 'success'\)/, 'the sheet closes first so the toast stays at the bottom')
})

test('Calm loans slice: no emoji; CSS tokens only under .ui-v2', () => {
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
