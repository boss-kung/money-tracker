/* ============================================================
   Viewport / nav stability
   Keep app height, bottom nav, and FAB stable on mobile
   ============================================================ */
;(function(){
  const root = document.documentElement
  const isStandaloneMode = () => !!(
    window.navigator?.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)')?.matches
  )
  const getStandaloneHeight = () => {
    const layoutH = Math.round(window.innerHeight || document.documentElement.clientHeight || 0)
    const screenH = Math.round(window.screen?.height || 0)
    return Math.max(layoutH, screenH)
  }
  // Keep app height stable while the iOS keyboard is open.
  let stableAppHeight = Math.round(isStandaloneMode() ? getStandaloneHeight() : (window.innerHeight || document.documentElement.clientHeight || 0))
  const isFormControl = el => !!el && el.matches?.('input:not([type="button"]):not([type="submit"]):not([type="reset"]), textarea, [contenteditable="true"]')
  const isKeyboardLikelyOpen = () => {
    const vv = window.visualViewport
    const layoutH = Math.round(window.innerHeight || document.documentElement.clientHeight || stableAppHeight || 0)
    const viewportH = Math.round(vv?.height || layoutH)
    return isFormControl(document.activeElement) || (layoutH - viewportH > 120) || document.body?.classList.contains('keyboard-open')
  }
  const setAppHeight = () => {
    const layoutH = Math.round(isStandaloneMode() ? getStandaloneHeight() : (window.innerHeight || document.documentElement.clientHeight || stableAppHeight || 0))
    if (!isKeyboardLikelyOpen() && layoutH > 0) stableAppHeight = layoutH
    const h = isKeyboardLikelyOpen() ? stableAppHeight : layoutH
    if (h > 0) root.style.setProperty('--app-height', `${h}px`)
  }

  const syncStandaloneMode = () => {
    syncStandaloneBodyClass()
  }

  const syncChrome = () => {
    const isDashboard = S.page === 'dashboard'
    document.body.classList.toggle('is-dashboard', isDashboard)
    document.body.classList.toggle('is-transactions', S.page === 'transactions')
    document.body.classList.toggle('is-wallets', S.page === 'wallets')
    document.body.classList.toggle('is-reports', S.page === 'reports')
    document.body.classList.toggle('is-more', S.page === 'more')
    App._syncPageChrome?.(S.page)

    const nav = document.getElementById('bottom-nav')
    if (nav) {
      nav.querySelectorAll('.nav-fab-space').forEach(el => el.remove())
      nav.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === App._navTab())
      })
    }
  }

  setAppHeight()
  syncChrome()
  syncStandaloneMode()
  window.addEventListener?.('resize', setAppHeight, { passive: true })
  window.addEventListener?.('resize', syncStandaloneMode, { passive: true })
  window.addEventListener?.('orientationchange', () => setTimeout(() => { setAppHeight(); syncChrome() }, 60), { passive: true })
  window.addEventListener?.('pageshow', syncStandaloneMode, { passive: true })
  window.visualViewport?.addEventListener('resize', setAppHeight, { passive: true })
  window.visualViewport?.addEventListener('scroll', setAppHeight, { passive: true })
  window.matchMedia?.('(display-mode: standalone)')?.addEventListener?.('change', syncStandaloneMode)

  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 0)
  raf(() => { setAppHeight(); syncChrome(); syncStandaloneMode() })
})();

