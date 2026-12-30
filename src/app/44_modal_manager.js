/* ============================================================
   Modal manager (UX audit r257 P1-1..3)
   One place for keyboard and Back behaviour of every layer:
   - Enter / Space activate any [role="button"] that is not a real button.
   - Tab stays inside the top dialog or sheet; focus returns to the opener.
   - Escape and the browser / Android Back close the top layer, including
     the row action sheet and the FAB menu, which now join the Back stack.
   ============================================================ */
;(function () {
  if (typeof App === 'undefined') return
  const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  const NATIVE = /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/

  function visible(el) {
    return !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects?.().length)) && !el.closest?.('[inert], [aria-hidden="true"]')
  }
  function lockOpen() {
    return !!document.getElementById('mt-app-lock')?.classList.contains('open')
  }
  // The top layer, in the order layers stack on screen.
  function topModal() {
    const confirm = document.getElementById('v23-confirm-overlay')
    if (confirm) return confirm.querySelector('.v23-confirm-sheet') || confirm
    const action = document.getElementById('mt-action-sheet')
    if (action) return action.querySelector('.v23-confirm-sheet') || action
    if (document.getElementById('fab')?.classList.contains('fab-menu-open')) return document.getElementById('fab-menu')
    const overlays = [...document.querySelectorAll('.overlay.open:not(.mt-closing)')]
    if (overlays.length) { const top = overlays[overlays.length - 1]; return top.querySelector('.sheet') || top }
    return null
  }
  App._topModal = topModal

  function focusInto(container) {
    if (!container || container.contains(document.activeElement)) return
    const first = [...container.querySelectorAll(FOCUSABLE)].find(visible)
    if (first && first.matches('input, textarea, select')) return first.focus({ preventScroll: true })
    if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1')
    container.focus({ preventScroll: true })
  }
  function restore(opener) {
    if (opener && opener.isConnected && visible(opener) && !topModal()) {
      try { opener.focus({ preventScroll: true }) } catch (_) {}
    }
  }
  // Calls back once `el` leaves the document.
  function onRemoved(el, callback) {
    if (!el) return
    const mo = new MutationObserver(() => {
      if (el.isConnected) return
      mo.disconnect()
      callback()
    })
    mo.observe(document.body, { childList: true })
  }

  // Sheets: dialog semantics, focus in on open, back to the opener on close.
  const overlayOpeners = new Map()
  const _openOverlay = App.openOverlay
  App.openOverlay = function (id, ...rest) {
    const wasOpen = !!document.getElementById(id)?.classList.contains('open')
    if (!wasOpen) overlayOpeners.set(id, document.activeElement)
    const out = _openOverlay.call(this, id, ...rest)
    const overlay = document.getElementById(id)
    const sheet = overlay?.querySelector('.sheet')
    if (sheet) {
      sheet.setAttribute('role', 'dialog')
      sheet.setAttribute('aria-modal', 'true')
      const heading = sheet.querySelector('.sheet-header h2, h2')
      if (heading) {
        if (!heading.id) heading.id = `${id}-title`
        sheet.setAttribute('aria-labelledby', heading.id)
      }
      if (!wasOpen) setTimeout(() => { if (overlay.classList.contains('open')) focusInto(sheet) }, 60)
    }
    return out
  }
  const _closeOverlay = App.closeOverlay
  App.closeOverlay = function (id, ...rest) {
    const out = _closeOverlay.call(this, id, ...rest)
    const opener = overlayOpeners.get(id)
    overlayOpeners.delete(id)
    setTimeout(() => restore(opener), 0)
    return out
  }

  // Confirm dialogs already push a Back layer; add focus in and focus back.
  const _showConfirm = App.showConfirm
  App.showConfirm = function (opts) {
    const opener = document.activeElement
    const out = _showConfirm.call(this, opts)
    const el = document.getElementById('v23-confirm-overlay')
    if (el) {
      const sheet = el.querySelector('.v23-confirm-sheet')
      if (!sheet?.querySelector('#v23-confirm-text-input')) {
        const btn = sheet?.querySelector('.v23-cancel-btn') || sheet?.querySelector('.v23-ok-btn')
        setTimeout(() => btn?.focus({ preventScroll: true }), 30)
      }
      onRemoved(el, () => setTimeout(() => restore(opener), 0))
    }
    return out
  }

  // The row action sheet joins the Back stack and gives focus back.
  const _openActionSheet = App.openActionSheet
  let actionSheetOpener = null
  App.openActionSheet = function (opts) {
    const replacing = !!document.getElementById('mt-action-sheet')
    if (!replacing) actionSheetOpener = document.activeElement
    const out = _openActionSheet.call(this, opts)
    const el = document.getElementById('mt-action-sheet')
    if (!el) return out
    // A replacement sheet keeps the Back entry of the one it replaces.
    if (!replacing) App._backLayers?.push()
    onRemoved(el, () => {
      if (document.getElementById('mt-action-sheet')) return
      if (!el._mtLayerPopped) { el._mtLayerPopped = true; App._backLayers?.pop() }
      const opener = actionSheetOpener
      actionSheetOpener = null
      setTimeout(() => restore(opener), 0)
    })
    return out
  }

  // The FAB menu joins the Back stack; changing page closes it.
  const _openFab = App.openFabMenu
  App.openFabMenu = function (...args) {
    const opened = _openFab.apply(this, args)
    if (opened) App._backLayers?.push()
    return opened
  }
  const _closeFab = App.closeFabMenu
  App.closeFabMenu = function (...args) {
    const closed = _closeFab.apply(this, args)
    if (closed) App._backLayers?.pop()
    return closed
  }
  const _showPage = App.showPage
  App.showPage = function (...args) {
    App.closeFabMenu?.()
    return _showPage.apply(this, args)
  }

  // Tab trap and Escape run first (capture), so a layer's own Escape
  // handler cannot close a second layer underneath.
  document.addEventListener('keydown', e => {
    if (lockOpen() || e.defaultPrevented) return
    if (e.key === 'Tab') {
      const top = topModal()
      if (!top) return
      const items = [...top.querySelectorAll(FOCUSABLE)].filter(visible)
      if (!items.length) { e.preventDefault(); focusInto(top); return }
      const first = items[0]
      const last = items[items.length - 1]
      const inside = top.contains(document.activeElement)
      if (!inside) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return }
      if (e.shiftKey && (document.activeElement === first || document.activeElement === top)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      return
    }
    if (e.key === 'Escape') {
      if (e.isComposing) return
      // These manage their own Escape.
      if (e.target?.closest?.('.tx-row.swipe-reveal-delete, .cm-rk-layer, .mt-account-menu-wrap')) return
      if (document.querySelector('.cm-rk-layer')) return
      const subOpen = document.getElementById('sub-screen')?.classList.contains('open')
      if (!topModal() && !subOpen) return
      e.preventDefault()
      e.stopPropagation()
      App._backLayers?.closeTop()
    }
  }, true)

  // Enter / Space on a non-native [role="button"] acts like a click.
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || (e.key !== 'Enter' && e.key !== ' ')) return
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const el = e.target
    if (!el?.matches?.('[role="button"]') || NATIVE.test(el.tagName) || el.isContentEditable) return
    if (el.getAttribute('aria-disabled') === 'true') return
    e.preventDefault()
    el.click()
  })
})();

