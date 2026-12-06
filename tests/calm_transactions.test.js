const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const app = read('app_v2.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const row = slice(app, 'const TX_FALLBACK_ICON', 'function getFrequentCategories')
const page = slice(app, '// ── Calm Minimal transactions page (spec §4.2)', 'function updateTxFilterToggleLabel')
const render = slice(app, 'App.renderTransactions = function() {', 'App.loadMoreTransactions = function')

test('the tx row is the Calm row and keeps every hook the lists rely on', () => {
  assert.match(row, /const v = txVisual\(tx\)\n\s*return calmTxRow\(tx, v, opts\)/)
  assert.match(row, /class="tx-row tx-row-modern tx-row-calm cm-row tx-row--\$\{esc\(tx\.type\)\}\$\{scheduled \? ' tx-row--scheduled' : ''\}" data-txid="\$\{esc\(tx\.id\)\}"/)
  assert.match(row, /\$\{esc\(v\.title\)\}/)
  assert.match(row, /<span class="cm-badge">ตามแผน<\/span>/)
  assert.match(app, /delBtn\.innerHTML = window\.MTIcons\.glyph\('trash', 20\)/)
})

test('amounts follow the spec colours and sign', () => {
  assert.match(row, /\(reimb \|\| tx\.type === 'income'\) \? 'cm-in' : \['expense', 'cc_payment', 'bnpl_payment'\]\.includes\(tx\.type\) \? 'cm-out' : ''/, 'transfer and trades stay muted')
  assert.match(row, /signedAmount\(tx\)\.replace\(\/\^-\/, '\\u2212'\)/)
  assert.match(row, /const stripEmoji = /)
  for (const key of ['salary', 'transfer', 'card', 'installment', 'invest', 'people', 'other']) assert.ok(icons.has(key), key)
})

test('transactions page: search keeps its id and handlers, filter keeps its panel', () => {
  assert.doesNotMatch(render, /isCalmTx/, 'no Calm check left')
  assert.match(render, /id="tx-search" type="search"/)
  assert.match(render, /class="search-field-wrap cm-search tx-compact-search"/)
  assert.match(render, /class="search-clear-btn mt-search-clear"/)
  assert.match(render, /class="tx-head-btn tx-filter-toggle/)
  assert.match(app, /class="cm-label tx-date-header"/)
  assert.match(page, /id="tx-filter-panel" class="tx-filter-panel cm-card/)
  for (const id of ['tx-income-total', 'tx-expense-total', 'tx-compact-summary', 'tx-month-chips', 'tx-type-chips']) assert.ok(page.includes(`id="${id}"`), id)
  assert.match(page, /\[\['all','ทั้งหมด'\],\['income','รายรับ'\],\['expense','รายจ่าย'\]\]/)
})

test('14-day chart counts posted expenses only and has an accessible label', () => {
  assert.match(page, /Array\.from\(\{ length: 14 \}/)
  assert.match(page, /if \(t\.scheduled === true && String\(t\.date\) > todayIso\) return/)
  assert.match(page, /role="img" aria-label="รายจ่ายรายวัน 14 วัน/)
  assert.doesNotMatch(page, /\p{Extended_Pictographic}/u)
})

test('Calm CSS for the row and the page uses tokens only', () => {
  const css = read('ui_v2.css')
  for (const marker of ['Calm Minimal — Transaction row', 'Calm Minimal — Transactions page']) {
    const start = css.indexOf(marker)
    const next = css.indexOf('Calm Minimal —', start + marker.length)
    const block = css.slice(start, next > 0 ? next : undefined)
    assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, marker)
  }
})

test('seek search: a round button grows into the field and searches every month', () => {
  assert.match(render, /class="tx-calm-titlebar tx-seek\$\{seeking \? ' is-open' : ''\}"/)
  assert.match(render, /class="tx-seek-btn" aria-label="ค้นหารายการ" aria-expanded="\$\{seeking\}" aria-controls="tx-search" onclick="App\.openTxSeek\(\)"/)
  assert.match(render, /if \(e\.key === 'Escape'\) \{ e\.preventDefault\(\); App\.closeTxSeek\(\) \}/)
  assert.match(app, /App\.openTxSeek = function\(\) \{[\s\S]*?els\?\.input\?\.focus\(\{ preventScroll: true \}\)/, 'focus in the same tap')
  assert.match(app, /App\.closeTxSeek = function\(\) \{[\s\S]*?S\.txSearch = ''[\s\S]*?els\?\.btn\?\.focus/)
  assert.match(app, /if \(!q && S\.txMonth !== 'all' && !String\(t\.date \|\| ''\)\.startsWith\(S\.txMonth\)\) return false/)
  assert.match(app, /`พบ \$\{filtered\.length\} รายการ สำหรับ “\$\{query\}”`/)
  assert.match(app, /summary\.textContent = query \?/, 'the query is set as text, never markup')
  const css = read('ui_v2.css')
  assert.match(css, /\.ui-v2 \.tx-seek\.is-open > \.tx-compact-search \{ width: calc\(100% - 52px\);/)
  assert.match(css, /\.ui-v2 #page-transactions\.is-seeking \.tx-chart,/)
  const motion = css.slice(css.indexOf('Calm Minimal — Motion components'))
  assert.match(motion.slice(motion.indexOf('@media (prefers-reduced-motion: reduce)')), /\.ui-v2 \.tx-seek > \.cm-title, \.ui-v2 \.tx-seek > \.tx-compact-search,/)
})

test('row swipe: แก้ไข / ลบ tray, a long swipe deletes through the shared flow with undo', () => {
  const binder = slice(app, 'App._bindTxRows = function(containerId) {', '// Touch swipe detection')
  assert.match(binder, /const OPEN_X = -144/)
  assert.match(binder, /editBtn\.innerHTML = window\.MTIcons\.glyph\('edit', 20\) \+ '<span>แก้ไข<\/span>'/)
  assert.match(binder, /App\.openEditTx\(row\.dataset\.txid\)/)
  assert.match(binder, /actions\.setAttribute\('aria-hidden', String\(!open\)\)/, 'the tray is out of reach until it is open')
  assert.doesNotMatch(binder, /App\.showConfirm/, 'delete offers undo instead of asking first')
  const touch = slice(app, '// Touch swipe detection', "root.addEventListener('touchcancel'")
  assert.match(touch, /const past = -g\.x > g\.width \* 0\.55/)
  assert.match(touch, /\}, \{ passive: false \}\)/, 'a sideways drag stops the page from scrolling')
  assert.match(touch, /if \(!cancelled && g\.row\.classList\.contains\('is-past'\)\) \{\n\s*setX\(g\.row, -g\.width\)\n\s*deleteRow\(g\.row\)/)
  const css = read('ui_v2.css')
  assert.match(css, /\.ui-v2 \.tx-row-calm > :not\(\.tx-row-actions\) \{ translate: var\(--sx, 0px\) 0;/)
  assert.match(css, /\.ui-v2 \.tx-row-calm\.is-past \.tx-row-delete-action \{ flex: 1 1 100%; \}/)
})

test('detail sheet: opens as a peek, drags or toggles to full, flicks back or closes', () => {
  const peek = slice(app, '/* ============================================================\n   Transaction detail: peek → drag to expand', '/* ============================================================\n   Shared expense quick flow')
  assert.match(peek, /const MIN_GAP = 96/)
  assert.match(peek, /App\.openTxDetail = function\(id\) \{\n\s*st\.opening = true\n\s*st\.mode = 'peek'/)
  assert.match(peek, /if \(id === 'overlay-tx-detail' && !st\.opening\) reset\(\)/, 'other content in the same overlay gets no peek')
  assert.match(peek, /apply\(S\.deleteConfirm \? 'full' : st\.mode\)/)
  assert.match(peek, /if \(canPeek && d\.v > 700 && d\.h >= st\.fullH - 4 && h > st\.peekH\) return apply\('peek'\)/)
  assert.match(peek, /App\.closeOverlay\('overlay-tx-detail'\)/)
  assert.match(peek, /if \(d\.v < -500\) return apply\('full'\)/)
  assert.match(app, /if \(sheet\.classList\.contains\('tx-sheet-peekable'\)\) return/, 'the generic sheet swipe leaves the detail sheet alone')
  assert.match(app, /class="tx-detail-more" aria-expanded="true" aria-controls="tx-detail-content" onclick="App\._toggleTxSheet\?\.\(\)"/)
  const css = read('ui_v2.css')
  assert.match(css, /\.tx-sheet-peekable \.tx-detail-section,\n\.ui-v2 #overlay-tx-detail \.tx-sheet-peekable \.tx-detail-flow \{ opacity: var\(--p, 1\);/)
  const motion = css.slice(css.indexOf('Calm Minimal — Motion components'))
  assert.match(motion.slice(motion.indexOf('@media (prefers-reduced-motion: reduce)')), /\.ui-v2 #overlay-tx-detail \.sheet\.tx-sheet-peekable,/)
})
