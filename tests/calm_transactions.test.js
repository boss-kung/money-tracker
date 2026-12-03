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

test('the Calm tx row keeps every hook the lists rely on', () => {
  assert.match(row, /if \(document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons\) return calmTxRow\(tx, v, opts\)/)
  assert.match(row, /class="tx-row tx-row-modern tx-row-calm cm-row tx-row--\$\{esc\(tx\.type\)\}\$\{scheduled \? ' tx-row--scheduled' : ''\}" data-txid="\$\{esc\(tx\.id\)\}"/)
  assert.match(row, /\$\{esc\(v\.title\)\}/)
  assert.match(row, /<span class="cm-badge">ตามแผน<\/span>/)
  assert.match(app, /delBtn\.innerHTML = document\.documentElement\.classList\.contains\('ui-v2'\) && window\.MTIcons \? window\.MTIcons\.glyph\('trash', 20\) : '🗑'/)
})

test('amounts follow the spec colours and sign', () => {
  assert.match(row, /\(reimb \|\| tx\.type === 'income'\) \? 'cm-in' : \['expense', 'cc_payment', 'bnpl_payment'\]\.includes\(tx\.type\) \? 'cm-out' : ''/, 'transfer and trades stay muted')
  assert.match(row, /signedAmount\(tx\)\.replace\(\/\^-\/, '\\u2212'\)/)
  assert.match(row, /const stripEmoji = /)
  for (const key of ['salary', 'transfer', 'card', 'installment', 'invest', 'people', 'other']) assert.ok(icons.has(key), key)
})

test('transactions page: search keeps its id and handlers, filter keeps its panel', () => {
  assert.match(render, /if \(isCalmTx\(\)\) \{/)
  assert.match(render, /id="tx-search" type="search"/)
  assert.match(render, /class="search-field-wrap cm-search tx-compact-search"/)
  assert.match(render, /class="search-clear-btn mt-search-clear"/)
  assert.match(render, /class="tx-head-btn tx-filter-toggle/)
  assert.match(render, /if \(calm\) \{[\s\S]*?class="cm-label tx-date-header"/)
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
