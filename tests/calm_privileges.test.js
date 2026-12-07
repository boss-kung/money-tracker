const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm privileges (atlas "สิทธิพิเศษ" / "รายละเอียดสิทธิ์" / "เพิ่มสิทธิพิเศษ" /
// "เมนูสิทธิ์" / "ยืนยันใช้สิทธิ์" / "ลิงก์ในโน้ตสิทธิ์").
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

const calm = slice(app, '  // ── Calm Minimal privileges', '  App.openPrivilegesScreen = function(')
const screen = slice(app, '  App.openPrivilegesScreen = function(', '  App.savePrivilege = function(')
const form = slice(app, '  App.openPrivilegeForm = function(', '  App.closePrivilegeForm = function()')
const codes = slice(app, '  function privilegeCodeInputsHtml(draft) {', '  function refreshPrivilegeCodeSection() {')
const confirmUsed = slice(app, '  App.confirmPrivilegeUsed = function(privilegeId) {', '  App.copyPrivilegeCode = ')
const del = slice(app, '  App.deletePrivilege = function(privilegeId) {', '  App.duplicatePrivilege = ')
const dup = slice(app, '  App.duplicatePrivilege = function(privilegeId) {', '  function injectDashboardPrivilegeAlerts()')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Privileges')))

test('privileges: the screen, detail, menu, used sheet and form open Calm directly', () => {
  assert.ok(!/isCalmPriv/.test(app), 'no Calm/legacy fork')
  assert.match(screen, /return openPrivilegesScreenCalm\(rows, animate\)/)
  assert.match(app, /document\.getElementById\('privilege-used-overlay'\)\?\.remove\(\)\n\s*return openPrivilegeUsedCalm\(privilege\)/)
  assert.match(app, /document\.getElementById\('privilege-actions-overlay'\)\?\.remove\(\)\n\s*return openPrivilegeActionsCalm\(privilege\)/)
  assert.match(app, /document\.getElementById\('privilege-detail-overlay'\)\?\.remove\(\)\n\s*return openPrivilegeDetailCalm\(privilege\)/)
  assert.match(form, /const bodyHtml = privilegeFormBodyCalm\(privilegeId, existing, draft, template\)/)
  assert.ok(!screen.includes('privilege-summary-card'), 'no legacy summary card')
})

test('list: search swaps only the list, other refreshes re-render so totals stay right', () => {
  assert.match(screen, /const queryChanged = nextQuery !== String\(S\.privilegeSearch \|\| ''\)/)
  assert.match(screen, /if \(canRefreshListOnly && queryChanged\) \{\n\s*existingList\.innerHTML = privListCalm\(rows\)/)
  const view = slice(calm, 'function openPrivilegesScreenCalm(rows, animate) {', '// Note text with links')
  assert.match(view, /id="privilege-search"/)
  assert.match(view, /<div id="privilege-list-items">\$\{privListCalm\(rows\)\}<\/div>/)
  for (const text of ['ประหยัดแล้ว', 'อาจประหยัดได้', 'เก็บถาวรทั้งหมด']) assert.ok(view.includes(text), text)
  const list = slice(calm, 'function privListCalm(rows) {', 'function openPrivilegesScreenCalm')
  for (const text of ['ยังไม่มีสิทธิพิเศษ', 'ไม่พบสิทธิ์ที่ตรงกัน', 'ไม่มีสิทธิ์ในกลุ่มนี้']) assert.ok(list.includes(text), text)
})

test('rows: one action while usable (copy the code, else "ใช้สิทธิ์"), the row opens the detail', () => {
  const row = slice(calm, 'function privRowCalm(privilege) {', 'function privListCalm')
  assert.equal((row.match(/<button/g) || []).length, 2, 'one of two buttons, never both')
  assert.match(row, /\$\{!active \? '' : privilegeSupportsCopy\(privilege\)/)
  assert.match(row, /App\.copyPrivilegeCode\(\$\{jsArgP\(privilege\.id\)\}, 0, this\)">\$\{I\.glyph\('copy', 16\)\}คัดลอก<\/button>/)
  assert.match(row, /onclick="event\.stopPropagation\(\);App\.openPrivilegeUsedDialog\(\$\{jsArgP\(privilege\.id\)\}\)">ใช้สิทธิ์<\/button>/, 'a verb, not a status (P1-24)')
  assert.match(row, /onclick="App\.openPrivilegeDetail\(\$\{jsArgP\(privilege\.id\)\}\)"/)
  const badge = slice(calm, 'function privBadgeCalm(privilege) {', 'function privRowCalm')
  for (const text of ['ใช้แล้ว', 'หมดอายุแล้ว', 'หมดอายุวันนี้', 'หมดพรุ่งนี้', 'อีก ${days} วัน']) assert.ok(badge.includes(text), text)
  for (const emoji of ['🛍️', '🎁', '🛵', '🚗', '🍱', '🎟️', '🏷️']) assert.ok(icons.has(icons.iconFor({ icon: emoji }, 'privilege')), emoji)
})

test('detail and menu: codes with copy, note links as domain, actions close the detail first', () => {
  const detail = slice(calm, 'function openPrivilegeDetailCalm(privilege) {', 'function openPrivilegeActionsCalm')
  assert.match(detail, /App\.openDynamicSheet\('privilege-detail-overlay', 'รายละเอียดสิทธิ์'/)
  assert.match(detail, /App\.copyPrivilegeCode\(\$\{id\}, \$\{index\}, this\)/, 'the copy button passes itself so it can confirm in place')
  assert.match(detail, /aria-label="ตัวเลือกเพิ่มเติม" onclick="App\.openPrivilegeActions\(\$\{id\}\)"/)
  assert.ok(detail.includes('ทำเครื่องหมายว่าใช้แล้ว'))
  const note = slice(calm, 'function privNoteCalm(note) {', 'const firstNoteUrl')
  assert.match(note, /host = new URL\(url\)\.hostname\.replace\(\/\^www\\\.\/, ''\)/)
  assert.match(note, /onclick="App\.openPrivilegeNoteUrl\(event, this\.href\)"/)
  const menu = slice(calm, 'function openPrivilegeActionsCalm(privilege) {', 'function openPrivilegeUsedCalm')
  for (const label of ['คัดลอกโค้ด', 'ทำเครื่องหมายว่าใช้แล้ว', 'แก้ไข', 'ทำสำเนา', 'เปิดลิงก์ในโน้ต', 'เก็บถาวร', 'ลบสิทธิ์']) assert.ok(menu.includes(`'${label}'`), label)
  assert.match(menu, /\{ closePrivDetail\(\); App\.openPrivilegeForm\(id\) \}/)
  assert.match(menu, /\]\.filter\(Boolean\)/)
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const name of ['copy', 'check', 'edit', 'list', 'link', 'inbox', 'trash', 'dots', 'ext']) assert.ok(icons.glyph(name, 16).length > empty, name)
})

test('used sheet and form keep the ids the save functions read; sheets close through the overlay stack', () => {
  const used = slice(calm, 'function openPrivilegeUsedCalm(privilege) {', 'function privilegeFormBodyCalm')
  for (const id of ['privilege-used-qty', 'privilege-used-saving', 'privilege-used-date']) assert.ok(used.includes(`id="${id}"`), id)
  assert.match(used, /closePrivDetail\(\)/)
  assert.match(used, /onclick="App\.confirmPrivilegeUsed\(\$\{id\}\)"/)
  assert.match(confirmUsed, /App\.closeDynamicSheet\('privilege-used-overlay'\)/)
  assert.match(del, /App\.closeDynamicSheet\('privilege-detail-overlay'\)/)
  assert.match(dup, /App\.closeDynamicSheet\('privilege-detail-overlay'\)/)
  const body = slice(calm, 'function privilegeFormBodyCalm(privilegeId, existing, draft, template) {', '\n  }\n')
  for (const id of ['priv-form-title', 'priv-form-expiry', 'priv-form-qty']) assert.ok(body.includes(`id="${id}"`), id)
  assert.match(body, /App\._updatePrivilegeDraft\('type', '\$\{key\}'\); App\.openPrivilegeForm\(\$\{jsArgP\(privilegeId\)\}, true, false\)/)
  assert.match(codes, /id="privilege-code-section"/)
  assert.match(codes, /App\.removePrivilegeDraftCodeInline\(\$\{index\}\)/)
})

test('Calm privileges slice: no emoji outside the legacy icon map; CSS tokens only under .ui-v2', () => {
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
})
