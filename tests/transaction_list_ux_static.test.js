const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const appSource = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const authSource = fs.readFileSync(path.join(root, 'auth_sync.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'style_v2.css'), 'utf8')

test('transaction rows use configured merchant emoji as the primary row icon when available', () => {
  assert.match(appSource, /function findMerchantForTx\(/)
  assert.match(appSource, /const merchant = findMerchantForTx\(tx\)/)
  assert.match(appSource, /const showMerchant = merchant\?\.emoji/)
  assert.match(appSource, /const key = \(v\.merchant && I\.keyForEmoji\(v\.merchant\.emoji\)\) \|\|/)
})

test('cloud auto-sync stays quiet on success but still warns on failures', () => {
  assert.match(authSource, /const shouldToastSuccess = !silent && direction !== 'pull'/)
  assert.match(authSource, /if \(shouldToastSuccess\) toastSafe\('บันทึกข้อมูลแล้ว', 'success'\)/)
  assert.match(authSource, /syncNow\(\{ direction: 'push', silent: true \}\)[\s\S]{0,120}\.catch\(err => \{ if \(firstTry\) toastSafe\(syncFailureMessage\(err, 'บันทึกข้อมูลอัตโนมัติล้มเหลว'\), 'warn'\)/)
})

test('transaction screen keeps filters in a collapsible panel under the segmented controls', () => {
  assert.match(appSource, /<div id="tx-filter-panel" class="tx-filter-panel cm-card\$\{S\.txFilterOpen \? ' open' : ''\}">/)
  assert.doesNotMatch(appSource, /tx-sticky-slim/, 'the legacy sticky search bar markup is gone')
  assert.match(css, /\.tx-filter-panel\s*\{[\s\S]*position:\s*static/)
})

test('transaction list uses a bounded render window with an accessible load-more action', () => {
  assert.match(appSource, /const TX_LIST_PAGE_SIZE\s*=\s*40/)
  assert.match(appSource, /App\.loadMoreTransactions\s*=\s*function/)
  assert.match(appSource, /filtered\.slice\(0,\s*S\.txListLimit\)/)
  assert.match(appSource, /aria-controls="tx-list-content"/)
  assert.match(css, /\.tx-load-more[\s\S]*min-height:\s*44px/)
})

test('transaction rows share one delegated interaction boundary', () => {
  const binder = appSource.match(/App\._bindTxRows = function[\s\S]*?\n  \}\n\}\)\(\)/)?.[0] || ''
  assert.match(binder, /root\.addEventListener\('click'/)
  assert.match(binder, /root\.addEventListener\('touchstart'/)
  assert.match(binder, /closest\??\.\('\.tx-row'/)
  assert.doesNotMatch(binder, /el\.onclick\s*=/)
  assert.doesNotMatch(binder, /el\.addEventListener\('touchstart'/)
  assert.doesNotMatch(binder, /el\.addEventListener\('touchend'/)
})

test('page render keys include durable revision and active transaction filters', () => {
  assert.match(appSource, /_renderRevision:\s*0/)
  assert.match(appSource, /_pageRenderKey\s*\(page = S\.page\)/)
  assert.match(appSource, /S\.txSearch[\s\S]{0,240}S\.txListLimit/)
  assert.match(appSource, /App\.requestRender = reason => \{[\s\S]{0,220}_forceRenderOnNext/)
})

test('switching tabs adds no per-tab animation (spec §6.1: one moving thing per screen)', () => {
  assert.doesNotMatch(appSource, /mt-nav-bounce/)
  assert.match(appSource, /nav\.insertAdjacentHTML\('beforebegin', M\(\)\.pblurHtml\('bottom'\)\)/, 'the progressive blur above the nav is made once')
})
