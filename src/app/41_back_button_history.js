/* ============================================================
   Hardware/OS back-button support for overlays, sub-screens,
   and confirm dialogs
   ============================================================
   Problem: none of these ever touch browser history, so pressing the
   Android back button (or a browser/PWA swipe-back gesture) while any
   of them is open exits the whole app instead of closing just that
   layer.

   Fix: push one history entry per layer opened, and consume one via
   history.back() per layer closed through the existing UI (backdrop
   tap, X, ←, cancel/confirm) — so browser history depth always tracks
   real layer depth, including nested cases (e.g. an edit-wallet overlay
   opened from within the wallet-detail sub-screen). A single popstate
   listener closes whichever layer is currently on top when the hardware
   back button is pressed, by calling the very same close function /
   clicking the very same on-screen control the user would — so behavior
   always matches what tapping the visible close control already does.
   The poppingOurs flag distinguishes "browser already popped this for
   us" (via popstate) from "user closed via UI, we still owe a pop" (via
   history.back()), so the two paths never double-consume history.

   Scope: openOverlay/closeOverlay (which openDynamicSheet delegates to),
   openSubScreen/closeSubScreen, and showConfirm — the shared primitives
   behind the app's overlays, sub-screens, and confirm dialogs. A handful
   of one-off dialogs that build/remove() their own DOM node directly
   (privilege actions, etc.) are not covered here.

   Note on "is this open?" checks: closeOverlay/closeSubScreen animate out
   over ~280-380ms before their .open CSS class is actually removed, so a
   classList check done right after calling them still reads as "open" —
   an unreliable signal if open/close happen faster than that animation
   (e.g. rapid re-taps). We track "was this asked to open/close" ourselves
   instead, synchronously, independent of the animation.
   ============================================================ */
;(function _patchHistoryBackNav() {
  if (typeof App === 'undefined') return

  let depth = 0            // history entries pushed by us that browser history still holds
  let poppingOurs = false  // true while our own popstate handler is closing a layer
  const openOverlayIds = new Set()
  let subScreenRequestedOpen = false

  // Real browser navigation (pushState / back()) is deferred to a microtask and netted
  // out, rather than issued immediately inside pushLayer/popLayer. Reason: a same-tick
  // "close A, open B" swap (e.g. duplicate/edit-tx replacing the detail overlay with the
  // add-tx sheet) nets to zero depth change, but history.back() only *fires* its popstate
  // asynchronously — so an immediate back() followed by an immediate pushState() races:
  // the queued popstate for the back() lands after the pushState, sees a layer still open,
  // and closes it right back out. Netting to zero and skipping navigation entirely avoids
  // the race; a net non-zero change still performs exactly that many push/back calls.
  let pendingDelta = 0
  let flushScheduled = false
  // Each history.back() we issue ourselves (closing a layer via its own UI, e.g. the
  // confirm's OK/Cancel) fires a popstate later. By then the layer is already gone, so
  // the listener must ignore it — otherwise closeTopLayer() would close the *next* layer
  // down (e.g. the sub-screen under a confirm). Only real user/browser backs close layers.
  let expectedSelfPops = 0

  function scheduleFlush() {
    if (flushScheduled) return
    flushScheduled = true
    queueMicrotask(() => {
      flushScheduled = false
      const delta = pendingDelta
      pendingDelta = 0
      if (delta > 0) {
        for (let i = 0; i < delta; i++) {
          try { history.pushState({ mtBackLayer: depth - delta + i + 1 }, '', location.href) } catch (_) {}
        }
      } else if (delta < 0) {
        for (let i = 0; i < -delta; i++) {
          try { history.back(); expectedSelfPops++ } catch (_) {}
        }
      }
    })
  }

  function pushLayer() {
    depth++
    if (!poppingOurs) {
      pendingDelta++
      scheduleFlush()
    }
  }

  function popLayer() {
    if (depth <= 0) return // never consume history we didn't push
    depth--
    if (!poppingOurs) {
      pendingDelta--
      scheduleFlush()
    }
  }

  function closeTopLayer() {
    const confirmEl = document.getElementById('v23-confirm-overlay')
    if (confirmEl) {
      // A notice with no cancel button closes through its only action.
      const btn = confirmEl.querySelector('.v23-cancel-btn') || confirmEl.querySelector('.v23-ok-btn:not([disabled])')
      if (btn) btn.click(); else confirmEl.remove()
      return
    }
    const actionSheet = document.getElementById('mt-action-sheet')
    if (actionSheet) {
      // Pop now, while a browser Back is being handled, so it is not undone
      // by a second history.back() when the removal is noticed later.
      if (!actionSheet._mtLayerPopped) { actionSheet._mtLayerPopped = true; popLayer() }
      actionSheet.remove()
      return
    }
    if (document.getElementById('fab')?.classList.contains('fab-menu-open')) { App.closeFabMenu?.(true); return }

    const overlays = [...document.querySelectorAll('.overlay.open:not(.mt-closing)')]
    if (overlays.length) {
      const top = overlays[overlays.length - 1]
      if (top.id === 'overlay-add-tx') App.closeAddTx?.()
      else if (top.dataset.dynamic === '1' && App.closeDynamicSheet) App.closeDynamicSheet(top.id)
      else App.closeOverlay?.(top.id)
      return
    }

    const ss = document.getElementById('sub-screen')
    if (ss?.classList.contains('open')) {
      const backBtn = ss.querySelector('.sub-header .btn-icon')
      if (backBtn) backBtn.click()
      else App.closeSubScreen?.()
      return
    }
    // A link to another page also arrives here; its own hash decides where to go.
    if (S.page === 'more' && ['', 'more'].includes(parseAppHashRoute().page)) { App.closeSettings(); return }
    if (S.page === 'reports' && App._rptLayer && ['', 'reports'].includes(parseAppHashRoute().page)) App.closeReportDetail()
  }

  // Shared with the modal manager below: layers that are not overlays or the
  // sub-screen (action sheet, FAB menu) join the same Back stack through it.
  App._backLayers = { push: pushLayer, pop: popLayer, closeTop: () => closeTopLayer() }

  window.addEventListener('popstate', () => {
    // The entry under a layer can still carry an older page's hash (settings is
    // left by picking a tab); keep the address on the page that is showing.
    if (expectedSelfPops > 0) { expectedSelfPops--; writeAppHashRoute(S.page); return } // echo of our own back()
    if (depth <= 0) return // nothing of ours was open — let default back navigation proceed
    poppingOurs = true
    try { closeTopLayer() } finally { poppingOurs = false }
    if (S.page !== 'more' && parseAppHashRoute().page === 'more') writeAppHashRoute(S.page)
  })

  const _openOverlay = App.openOverlay.bind(App)
  App.openOverlay = function (id) {
    const wasOpen = openOverlayIds.has(id)
    _openOverlay(id)
    openOverlayIds.add(id)
    if (!wasOpen) pushLayer()
  }

  const _closeOverlay = App.closeOverlay.bind(App)
  App.closeOverlay = function (id) {
    const wasOpen = openOverlayIds.has(id)
    _closeOverlay(id)
    openOverlayIds.delete(id)
    if (wasOpen) popLayer()
  }

  const _openSubScreen = App.openSubScreen.bind(App)
  App.openSubScreen = function (html, opts) {
    const wasOpen = subScreenRequestedOpen
    _openSubScreen(html, opts)
    subScreenRequestedOpen = true
    if (!wasOpen) pushLayer()
  }

  const _closeSubScreen = App.closeSubScreen.bind(App)
  App.closeSubScreen = function () {
    const wasOpen = subScreenRequestedOpen
    _closeSubScreen()
    subScreenRequestedOpen = false
    if (wasOpen) popLayer()
  }

  const _showConfirm = App.showConfirm.bind(App)
  App.showConfirm = function (opts) {
    const replacing = !!document.getElementById('v23-confirm-overlay')
    if (!replacing) pushLayer()
    _showConfirm(opts)
    const el = document.getElementById('v23-confirm-overlay')
    el?.querySelector('.v23-cancel-btn')?.addEventListener('click', () => popLayer())
    el?.querySelector('.v23-ok-btn')?.addEventListener('click', () => popLayer())
    el?.querySelector('.v23-extra-btn')?.addEventListener('click', () => popLayer())
    el?.addEventListener('click', e => { if (e.target === el) popLayer() })
  }
})()

