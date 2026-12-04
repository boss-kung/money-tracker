const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Legacy cleanup plan §3.1: Calm wallets had no anchors, so the links that scroll to a wallet group
// (notification open=creditCards, the home "เงินสด" / "การลงทุน" buckets) silently did nothing.
const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const notifications = fs.readFileSync(path.join(root, 'notifications_v2.js'), 'utf8')

function slice (text, startMarker, endMarker) {
  const start = text.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = text.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return text.slice(start, end)
}

test('every Calm wallet group carries the anchor id the links aim at', () => {
  const calm = slice(app, 'App._renderWalletsCalm = function', 'App.renderWallets = function')
  assert.match(calm, /id="\$\{anchor\}" data-wallet-group="\$\{anchor\.replace\('wallet-anchor-', ''\)\}"/)
  for (const [title, anchor] of [['บัญชีและเงินสด', 'assets'], ['บัตรเครดิต', 'credits'], ['BNPL', 'bnpl'], ['การลงทุน', 'invest']]) {
    assert.ok(calm.includes(`label('${title}'`) && calm.includes(`'wallet-anchor-${anchor}'`), `${title} -> wallet-anchor-${anchor}`)
  }
})

test('scrolling to a group outside the open segment switches to "all"; crypto maps to the investment group', () => {
  const fn = slice(app, 'App._scrollToWalletSection = function', '// ── Wallet Drag-to-Reorder')
  assert.match(fn, /anchorId === 'wallet-anchor-crypto' && !document\.getElementById\(anchorId\)\) anchorId = 'wallet-anchor-invest'/)
  assert.match(fn, /S\.walletSegment !== 'all'[\s\S]*?S\.walletSegment = 'all'[\s\S]*?App\.renderWallets\(\)/)
})

test('the notification route reuses the shared scroller instead of old section classes', () => {
  const route = slice(notifications, 'function handleNotificationRoute()', "window.addEventListener('hashchange'")
  assert.match(route, /open === 'creditCards'\) setTimeout\(\(\) => App\._scrollToWalletSection\?\.\('wallet-anchor-credits'\), 500\)/)
  assert.doesNotMatch(route, /wallet-section-block|wallet-section-title/)
})
