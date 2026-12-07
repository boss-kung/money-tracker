const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm categories, merchants and channels (atlas "หมวดหมู่" / "เพิ่มหมวดหมู่" /
// "ร้านค้า" / "แก้ไขร้านค้า" / "ช่องทางการจ่าย"): one row shape, forms with the
// 2.5D icon picker that keep the legacy field ids, and the channel menu.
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

const calm = slice(app, '// ── Calm Minimal categories, merchants, channels', '  // Calm Minimal tx row')
const catSave = slice(app, '  saveCategory(id) {', '  saveMerchant(id) {')
const merSave = slice(app, '  saveMerchant(id) {', '  _registerMerchantFromTx(tx) {')
const channels = slice(app, '  function channelList() {', '  App.saveCustomChannel = function() {')
const cssBlock = css.slice(css.lastIndexOf('/*', css.indexOf('Calm Minimal — Categories, merchants, channels')))
const EMOJI = /\p{Extended_Pictographic}/u
const choiceLists = ['CAT_ICONS_EXPENSE', 'CAT_ICONS_INCOME', 'MERCHANT_ICONS']

test('lists, forms and channels dispatch straight to Calm, with no Calm/legacy fork', () => {
  assert.ok(!/isCalmLists/.test(calm), 'no Calm check left')
  // the screens and forms are the Calm renderers themselves, with no forwarders
  for (const fn of ["App.openCategoryScreen = function(type = 'expense', q = '') {", "App.openMerchantScreen = function(q = '') {", 'App.openCategoryForm = function(id) {', 'App.openMerchantForm = function(id) {']) assert.ok(calm.includes(fn), fn)
  assert.doesNotMatch(app, /\n  openCategoryScreen\(|\n  openMerchantScreen\(|_openCategoryScreenCalm|_openMerchantScreenCalm|openCategoryFormCalm|openMerchantFormCalm/)
  assert.match(channels, /const allChannels = channelList\(\)\n\s*return openChannelScreenCalm\(allChannels\)/)
  assert.ok(!app.includes('id="cat-list-items"'), 'legacy category list removed')
  assert.ok(!app.includes('id="merchant-list-items"'), 'legacy merchant list removed')
})

test('rows: tile, name, one chevron; the row opens the form or menu', () => {
  for (const [fn, call] of [['function categoryRowCalm(c) {', 'App.openCategoryForm('], ['function merchantRowCalm(m, uses, topCat) {', 'App.openMerchantForm(']]) {
    const row = slice(calm, fn, '\n  }\n')
    assert.ok(row.includes('role="button" tabindex="0"'), fn)
    assert.ok(row.includes(`onclick="${call}`), call)
    assert.match(row, /<span class="cm-chev">\$\{I\.glyph\('chevR', 18\)\}<\/span>/)
    assert.doesNotMatch(row, /<button/, 'the row itself is the one action')
  }
  assert.match(calm, /I\.tile\(I\.iconFor\(c, 'other'\)\)/)
  assert.match(calm, /I\.tile\(I\.iconFor\(\{ icon: m\.emoji \}, 'store'\)\)/)
  assert.match(calm, /<span class="cm-badge">ซ่อนอยู่<\/span>/)
  assert.match(calm, /onclick="App\._channelActionsCalm\(\$\{MTSafeRender\.jsArg\(c\.value\)\}\)"/)
  for (const text of ['หมวดหมู่', 'ร้านค้า', 'ช่องทางการจ่าย', 'ยังไม่มีร้านค้า', 'ไม่พบหมวดที่ตรงกับ', 'ไม่พบร้านที่ตรงกับ']) assert.ok(calm.includes(text), text)
})

test('search and tab switches update the list in place so the field keeps focus', () => {
  const screen = slice(calm, "App.openCategoryScreen = function(type = 'expense', q = '') {", 'App._catCalmTab = function')
  assert.match(screen, /const list = document\.getElementById\('cat-calm-list'\)\n\s*if \(list && document\.getElementById\('sub-screen'\)\?\.classList\.contains\('open'\)\) \{\n\s*list\.innerHTML = listHtml/)
  assert.match(screen, /S\.catManageType = type/, 'forms and save read the active tab')
  assert.match(screen, /aria-pressed="\$\{kind === type\}" onclick="App\._catCalmTab\('\$\{kind\}'\)"/)
  assert.match(calm, /App\._catCalmTab = function\(kind\) \{\n\s*const input = document\.getElementById\('cat-search'\)\n\s*if \(input\) \{ input\.value = ''; App\._syncSearchClear\(input\) \}/)
  const merchants = slice(calm, "App.openMerchantScreen = function(q = '') {", 'App.openMerchantForm = function(')
  assert.match(merchants, /const existing = document\.getElementById\('merchant-calm-list'\)\n\s*if \(existing && document\.getElementById\('sub-screen'\)\?\.classList\.contains\('open'\)\) \{\n\s*existing\.innerHTML = listHtml/)
})

test('forms keep the legacy ids, so saveCategory and saveMerchant are unchanged', () => {
  const cat = slice(calm, 'App.openCategoryForm = function(id) {', 'App._catCalmDelete = function')
  for (const id of ['cat-name', 'cat-icon-label']) assert.ok(cat.includes(`id="${id}"`), id)
  assert.match(cat, /iconPickerCalm\('cat-icon', icon, type === 'income' \? CAT_ICONS_INCOME : CAT_ICONS_EXPENSE, 'other', c \? window\.MTIcons\.iconFor\(c, 'other'\) : ''\)/)
  // P2-15: no colour picker; the stored colour rides along in a hidden field.
  assert.match(cat, /<input type="hidden" id="cat-color" value="\$\{esc\(c\?\.color \|\| '#2563EB'\)\}">/)
  assert.doesNotMatch(cat, /สีในกราฟ/)
  assert.match(cat, /App\.openDynamicSheet\('category-form-overlay'/)
  assert.match(cat, /onclick="App\.saveCategory\(\$\{jsId\}\)">บันทึก<\/button>/)
  const mer = slice(calm, 'App.openMerchantForm = function(id) {', 'App._merchantCalmDelete = function')
  assert.ok(mer.includes('id="mer-name"'))
  assert.match(mer, /iconPickerCalm\('mer-emoji', m\?\.emoji \|\| '🏪', MERCHANT_ICONS, 'store'\)/)
  assert.match(mer, /<input type="hidden" id="mer-color" value="\$\{esc\(m\?\.color \|\| '#2563EB'\)\}">/)
  assert.match(mer, /App\.openDynamicSheet\('merchant-form-overlay'/)
  assert.match(mer, /onclick="App\.saveMerchant\(\$\{jsId\}\)">บันทึก<\/button>/)
  // Save reads the same fields and closes either sheet through the overlay
  // stack (a plain remove() left a history layer behind).
  assert.match(catSave, /document\.getElementById\('cat-icon'\)\.value/)
  assert.match(catSave, /App\.closeDynamicSheet\('category-form-overlay'\)/)
  assert.match(merSave, /document\.getElementById\('mer-emoji'\)\.value/)
  assert.match(merSave, /App\.closeDynamicSheet\('merchant-form-overlay'\)/)
  assert.doesNotMatch(catSave + merSave, /-form-overlay'\)\?\.remove\(\)/)
})

test('category delete is honest about hiding: used categories are hidden, not removed', () => {
  const cat = slice(calm, 'App.openCategoryForm = function(id) {', 'App._catCalmDelete = function')
  assert.match(cat, /const refs = c \? categoryRefs\(c\.id\) : 0/)
  assert.match(calm, /function categoryRefs\(id\) \{\n\s*return \(S\.transactions \|\| \[\]\)\.filter\(t => t\.categoryId === id\)\.length \+ \(S\.recurring \|\| \[\]\)\.filter\(r => r\.categoryId === id\)\.length/)
  assert.ok(app.includes("const refs = (S.transactions || []).filter(t => t.categoryId === id).length + (S.recurring || []).filter(r => r.categoryId === id).length"), 'same rule as App.deleteCategory')
  for (const text of ['ซ่อนหมวดหมู่', 'จึงซ่อนแทนการลบ รายการเดิมไม่เปลี่ยน', 'ลบหมวดหมู่', 'แสดงหมวดนี้อีกครั้ง']) assert.ok(cat.includes(text), text)
  assert.match(cat, /\$\{refs \? '' : `<button[^`]*App\._catCalmDelete/, 'a hidden category in use offers no delete')
  assert.match(calm, /App\._catCalmDelete = function\(id\) \{\n\s*App\.closeDynamicSheet\('category-form-overlay'\)\n\s*App\.deleteCategory\(id\)/)
  assert.match(calm, /App\._catCalmUnarchive = function\(id\) \{\n\s*App\.closeDynamicSheet\('category-form-overlay'\)\n\s*App\.unarchiveCategory\(id\)/)
  assert.match(calm, /App\._merchantCalmDelete = function\(id\) \{\n\s*App\.closeDynamicSheet\('merchant-form-overlay'\)\n\s*App\.deleteMerchant\(id\)/)
})

test('icon picker: every choice has a 2.5D tile, stored emoji kept until a new pick', () => {
  for (const name of choiceLists) {
    const line = slice(calm, `const ${name} = `, '\n')
    const keys = [...line.matchAll(/\['([^']+)', '[^']+'\]/g)].map(m => m[1])
    assert.ok(keys.length >= 18, `${name} has choices`)
    assert.equal(new Set(keys).size, keys.length, `${name}: one tile each`)
    assert.doesNotMatch(line, /\p{Extended_Pictographic}/u, `${name}: names tiles, not emoji`)
    for (const key of keys) {
      assert.ok(icons.has(key), `${name}: ${key} is a tile`)
      assert.equal(icons.keyForEmoji(icons.emojiFor(key)), key, `${name}: ${key} stores an emoji that maps back`)
    }
  }
  const picker = slice(calm, 'function iconPickerCalm(inputId, current, choices, fallback, currentKey) {', 'App._iconPickCalm = function')
  assert.match(picker, /const options = choices\.map\(\(\[key, label\]\) => \[I\.emojiFor\(key\) \|\| key, label\]\)/)
  assert.match(picker, /options\.find\(\(\[e\]\) => sameEmoji\(e, current\) && tileOf\(e\) === currentTile\) \|\| options\.find\(\(\[e\]\) => tileOf\(e\) === currentTile\)/)
  assert.match(picker, /const list = match \? options : \[\[current, 'ไอคอนเดิม'\], \.\.\.options\]/)
  assert.match(picker, /<input type="hidden" id="\$\{inputId\}" value="\$\{esc\(current\)\}">/)
  assert.match(picker, /role="radio" aria-checked="\$\{emoji === selected\}"/)
  assert.match(calm, /App\._iconPickCalm = function\(btn, inputId, emoji\) \{\n\s*const input = document\.getElementById\(inputId\)\n\s*if \(input\) input\.value = emoji/)
  assert.match(calm, /const sameEmoji = \(a, b\) => String\(a \|\| ''\)\.replace\(\/\[\\uFE0E\\uFE0F\]\/g, ''\)/)
})

test('channels: shared menu, default channels can only be renamed', () => {
  const menu = slice(calm, 'App._channelActionsCalm = function(value) {', '\n  }\n')
  assert.match(menu, /App\.openActionSheet\(\{/)
  assert.match(menu, /\{ label: 'เปลี่ยนชื่อ', icon: 'edit', run: \(\) => App\.renameChannel\(c\.value, c\.label\) \}/)
  assert.match(menu, /c\.isDefault \? null : \{ label: 'ลบ', icon: 'trash', tone: 'text danger', run: \(\) => App\.deleteCustomChannel\(c\.value\) \}/)
  assert.match(menu, /\]\.filter\(Boolean\)/, 'openActionSheet does not skip nulls itself')
  const screen = slice(calm, 'function openChannelScreenCalm(allChannels) {', 'App._channelActionsCalm = function')
  assert.match(screen, /id="new-channel-label"[^>]*onkeydown="if\(event\.key==='Enter'\)App\.saveCustomChannel\(\)"/)
  assert.match(screen, /onclick="App\.saveCustomChannel\(\)">เพิ่ม<\/button>/)
  for (const key of Object.values({ online: 'internet', offline: 'store', truemoney: 'ewallet', line_pay: 'chat', shopeepay: 'shopping', rabbit_line_pay: 'card', qr_payment: 'qr' })) assert.ok(icons.has(key), key)
})

test('renaming a channel reads the dialog field, not an input that is already removed', () => {
  const rename = slice(channels, '  App.renameChannel = function(value, currentLabel) {', '\n  }\n')
  assert.match(rename, /App\.askText\(\{ title: 'เปลี่ยนชื่อช่องทาง'[^}]*value: currentLabel/)
  assert.match(rename, /if \(trimmed && trimmed !== currentLabel\) applyChannelRename\(value, trimmed\)/)
  assert.doesNotMatch(rename, /getElementById\('v23-rename-ch-input'\)/)
  assert.match(channels, /function applyChannelRename\(value, trimmed\) \{[\s\S]*S\.settings\.channelLabels\[value\] = trimmed[\s\S]*if \(ci >= 0\) S\.settings\.customChannels\[ci\]\.label = trimmed\n\s*persist\(\)/)
})

test('Calm lists slice: no emoji outside the stored icon choices; CSS tokens only', () => {
  let rest = calm
  for (const name of choiceLists) rest = rest.replace(new RegExp(`const ${name} = [^\\n]*\\n`), '')
  rest = rest.replace(/m\?\.emoji \|\| '🏪'/, '').replace(/c\?\.icon \|\| '📦'/, '')
  assert.doesNotMatch(rest, EMOJI)
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
  assert.match(cssBlock, /\.ui-v2 \.cat-calm-list \.cm-row \{ flex-wrap: nowrap;/)
})
