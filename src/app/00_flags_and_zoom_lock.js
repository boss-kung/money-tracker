/* ============================================================
   Feature flags
   BNPL is temporarily hidden from the UI (workflow rework pending).
   Flip BNPL_FEATURE_ENABLED back to true to restore every BNPL entry
   point — all BNPL code and stored data are kept intact.
   ============================================================ */
const BNPL_FEATURE_ENABLED = false
const CC_PAYMENT_SOURCE_TYPES = new Set(['cash', 'bank', 'ewallet', 'saving'])
function isCCPaymentSourceWallet(wallet) {
  return !!wallet && !wallet.archived && CC_PAYMENT_SOURCE_TYPES.has(String(wallet.type || '').toLowerCase())
}
function creditDebtBalance(wallet) {
  return Math.max(0, -Number(wallet?.balance || 0))
}

// Array position is presentation state: new transactions are unshifted and
// older imports may not have createdAt. Keep a monotonic sequence so
// same-day capped benefits do not change when the list is re-rendered.
function ensureTransactionCreationSequence() {
  const txs = Array.isArray(S?.transactions) ? S.transactions : []
  let max = 0
  txs.forEach(tx => {
    const sequence = Number(tx?.createdSequence)
    if (Number.isFinite(sequence) && sequence > max) max = sequence
  })
  let next = max + 1
  let changed = false
  // Legacy arrays are newest-first (transactions are inserted with unshift),
  // so assign the oldest missing row first and preserve that historical order.
  for (let i = txs.length - 1; i >= 0; i--) {
    const tx = txs[i]
    if (!tx || Number.isFinite(Number(tx.createdSequence))) continue
    tx.createdSequence = next++
    changed = true
  }
  return changed
}

function nextTransactionCreationSequence() {
  ensureTransactionCreationSequence()
  const max = (S?.transactions || []).reduce((highest, tx) => Math.max(highest, Number(tx?.createdSequence) || 0), 0)
  return max + 1
}

/* ============================================================
   V6.2 Hard mobile zoom lock
   Must run before the app boots: injects/updates viewport meta and
   blocks iOS Safari pinch/double-tap zoom at capture phase.
   ============================================================ */
;(function hardMobileZoomLock(){
  const ua = navigator.userAgent || ''
  const isCoarsePointer = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
  const isSmallScreen = !!(window.matchMedia && window.matchMedia('(max-width: 768px)').matches)
  const isMobileUA = /Android|iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const shouldLockZoom = isMobileUA || isCoarsePointer || isSmallScreen
  const viewportContent = 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover'

  function applyViewportLock(){
    let viewport = document.querySelector('meta[name="viewport"]')
    if (!viewport) {
      viewport = document.createElement('meta')
      viewport.name = 'viewport'
      const head = document.head || document.getElementsByTagName('head')[0] || document.documentElement
      head.insertBefore(viewport, head.firstChild || null)
    }
    viewport.setAttribute('content', viewportContent)
  }

  applyViewportLock()
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyViewportLock, { once: true })
  } else {
    applyViewportLock()
  }
  window.addEventListener('pageshow', applyViewportLock, { passive: true })

  if (!shouldLockZoom) return

  function cancelZoomEvent(event){
    if (event.target?.closest?.('#mt-app-lock')) return false
    if (event.cancelable !== false) event.preventDefault()
    event.stopPropagation?.()
    event.stopImmediatePropagation?.()
    return false
  }

  function cancelMultiTouch(event){
    if (event.touches && event.touches.length > 1) return cancelZoomEvent(event)
  }

  const captureNonPassive = { passive: false, capture: true }
  const targets = [window, document, document.documentElement]

  targets.forEach(target => {
    if (!target || !target.addEventListener) return
    ;['gesturestart', 'gesturechange', 'gestureend'].forEach(type => {
      target.addEventListener(type, cancelZoomEvent, captureNonPassive)
    })
    target.addEventListener('touchstart', cancelMultiTouch, captureNonPassive)
    target.addEventListener('touchmove', cancelMultiTouch, captureNonPassive)
  })

  // Double-tap zoom needs two taps on one spot. Two quick taps on different
  // controls (a digit, then save) are both meant, so only the first case is
  // cancelled: cancelling a touchend also drops its click.
  let lastTouchEndAt = 0
  let lastTouchPoint = null
  document.addEventListener('touchend', function(event){
    const now = Date.now()
    const touch = event.changedTouches?.[0]
    const point = touch ? { x: touch.clientX, y: touch.clientY } : null
    const sameSpot = !point || !lastTouchPoint || Math.hypot(point.x - lastTouchPoint.x, point.y - lastTouchPoint.y) < 30
    if (now - lastTouchEndAt <= 320 && sameSpot) cancelZoomEvent(event)
    lastTouchEndAt = now
    lastTouchPoint = point
  }, captureNonPassive)

  document.addEventListener('dblclick', cancelZoomEvent, captureNonPassive)

  window.addEventListener('wheel', function(event){
    if (event.ctrlKey || event.metaKey) cancelZoomEvent(event)
  }, captureNonPassive)
})()

