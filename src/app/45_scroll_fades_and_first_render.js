/* ============================================================
   Scroll-edge fades + number inputs (UX audit r257 P2-2, P2-3)
   Horizontal strips fade only on the side that has more to
   scroll (data-hfade = "s", "e" or "se"); a strip that fits
   shows no fade. A mouse wheel never changes a focused number.
   ============================================================ */
;(function installScrollFadesAndNumberGuards() {
  if (typeof document === 'undefined' || window.__mtScrollFades) return
  window.__mtScrollFades = true
  const STRIPS = '.cm-seg.scroll, .wallet-detail-range, .ask-quick-chips, .ccbr-tpl-chips, .cat-strip-calm'
  function sync(el) {
    const max = el.scrollWidth - el.clientWidth
    const start = max > 2 && el.scrollLeft > 2
    const end = max > 2 && el.scrollLeft < max - 2
    const fade = `${start ? 's' : ''}${end ? 'e' : ''}`
    if (fade) { if (el.dataset.hfade !== fade) el.dataset.hfade = fade }
    else if (el.dataset.hfade) delete el.dataset.hfade
  }
  let queued = false
  function syncAll() {
    queued = false
    document.querySelectorAll(STRIPS).forEach(sync)
  }
  function queue() {
    if (queued) return
    queued = true
    requestAnimationFrame(syncAll)
  }
  document.addEventListener('scroll', e => {
    const el = e.target
    if (el?.matches?.(STRIPS)) sync(el)
  }, { capture: true, passive: true })
  window.addEventListener('resize', queue, { passive: true })
  new MutationObserver(queue).observe(document.body || document.documentElement, { childList: true, subtree: true })
  queue()

  document.addEventListener('wheel', e => {
    const el = document.activeElement
    if (el?.matches?.('input[type="number"]') && e.target === el) el.blur()
  }, { passive: true })
})();

// The initial frame renders after all features and screen adapters are installed.
App.requestRender('features-ready')
setTimeout(() => {
  try { window.MTFeatureLoader?.schedule?.(['notifications', 'advanced', 'capture', 'onboarding']) } catch (_) {}
}, 2500)
