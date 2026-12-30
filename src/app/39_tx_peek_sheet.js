/* ============================================================
   Transaction detail: peek → drag to expand (docs/UI_DESIGN_SPEC.md §4.2)
   A row opens the detail as a peek (hero + actions). Dragging the top up,
   or ดูรายละเอียด, expands it to the full sheet; a quick flick down from
   full returns to the peek, and from the peek closes it.
   ============================================================ */
;(function txPeekSheet(){
  const MIN_GAP = 96
  const st = { mode: 'full', peekH: 0, fullH: 0, opening: false, drag: null }
  const sheetEl = () => document.querySelector('#overlay-tx-detail .sheet')
  const parts = () => {
    const sheet = sheetEl()
    const box = document.getElementById('tx-detail-content')
    const scroll = box?.querySelector('.tx-detail-scroll')
    const hero = scroll?.querySelector('.tx-detail-hero')
    const actions = box?.querySelector('.tx-detail-actions')
    return sheet && box && scroll && hero && actions ? { sheet, box, scroll, hero, actions } : null
  }

  function measure(p) {
    const keep = p.sheet.style.height
    p.sheet.style.height = ''
    const top = p.sheet.getBoundingClientRect().top
    const chrome = p.box.getBoundingClientRect().top - top
    const max = parseFloat(getComputedStyle(p.sheet).maxHeight) || window.innerHeight * 0.94
    const scrollTop = p.scroll.getBoundingClientRect().top
    const heroBottom = p.hero.getBoundingClientRect().bottom - scrollTop + p.scroll.scrollTop
    st.fullH = Math.round(Math.min(max, chrome + p.scroll.scrollHeight + p.actions.offsetHeight))
    st.peekH = Math.round(Math.min(st.fullH, chrome + heroBottom + 8 + p.actions.offsetHeight))
    p.sheet.style.height = keep
  }

  function paint(p, h) {
    const span = Math.max(1, st.fullH - st.peekH)
    const prog = Math.max(0, Math.min(1, (h - st.peekH) / span))
    p.sheet.style.height = `${Math.round(h)}px`
    p.sheet.style.setProperty('--p', prog.toFixed(3))
  }

  function apply(mode) {
    const p = parts()
    if (!p) return
    // The toggle only shows once the sheet is peekable, so measure with it in place.
    p.sheet.classList.add('tx-sheet-peekable')
    p.sheet.classList.remove('no-peek')
    measure(p)
    const canPeek = st.fullH - st.peekH >= MIN_GAP
    st.mode = canPeek ? mode : 'full'
    p.sheet.classList.toggle('no-peek', !canPeek)
    p.sheet.classList.toggle('is-peek', st.mode === 'peek')
    if (st.mode === 'peek') p.scroll.scrollTop = 0
    paint(p, st.mode === 'peek' ? st.peekH : st.fullH)
    const more = p.box.querySelector('.tx-detail-more')
    if (more) {
      more.setAttribute('aria-expanded', String(st.mode === 'full'))
      const label = more.querySelector('span')
      if (label) label.textContent = st.mode === 'full' ? 'ย่อ' : 'ดูรายละเอียด'
    }
  }
  App._txSheetMode = () => st.mode
  App._setTxSheet = function(mode) { apply(mode === 'peek' ? 'peek' : 'full') }
  App._toggleTxSheet = function() { apply(st.mode === 'full' ? 'peek' : 'full') }

  function reset() {
    const sheet = sheetEl()
    if (!sheet) return
    sheet.classList.remove('tx-sheet-peekable', 'is-peek', 'no-peek', 'is-dragging')
    sheet.style.removeProperty('height')
    sheet.style.removeProperty('--p')
  }

  const prevOpen = App.openTxDetail.bind(App)
  App.openTxDetail = function(id) {
    st.opening = true
    st.mode = 'peek'
    try { prevOpen(id) } finally { st.opening = false }
    // The first layout lands without a height transition, so the sheet rises at the peek size.
    requestAnimationFrame(() => {
      const sheet = sheetEl()
      sheet?.classList.add('is-dragging')
      apply('peek')
      requestAnimationFrame(() => sheet?.classList.remove('is-dragging'))
    })
  }
  // The same overlay also shows other content (a card's pay-day list); only a transaction gets the peek.
  const prevOverlay = App.openOverlay.bind(App)
  App.openOverlay = function(id) {
    if (id === 'overlay-tx-detail' && !st.opening) reset()
    return prevOverlay(id)
  }
  const prevRender = App._renderTxDetail.bind(App)
  App._renderTxDetail = function() {
    const out = prevRender()
    const sheet = sheetEl()
    if (sheet?.classList.contains('tx-sheet-peekable')) apply(S.deleteConfirm ? 'full' : st.mode)
    return out
  }

  document.addEventListener('touchstart', e => {
    const t = e.target
    const sheet = t.closest?.('#overlay-tx-detail.open .sheet.tx-sheet-peekable')
    if (!sheet || t.closest('button, select, input, textarea, a')) return
    const zone = t.closest('.sheet-handle, .sheet-header') || (st.mode === 'peek' && t.closest('.tx-detail-scroll'))
    if (!zone || e.touches.length > 1) return
    st.drag = { y: e.touches[0].clientY, h: sheet.offsetHeight, last: e.touches[0].clientY, t: performance.now(), v: 0, moved: false }
  }, { passive: true })

  document.addEventListener('touchmove', e => {
    const d = st.drag
    const p = d && parts()
    if (!p) return
    const y = e.touches[0].clientY
    if (!d.moved && Math.abs(y - d.y) < 6) return
    if (!d.moved) { d.moved = true; p.sheet.classList.add('is-dragging') }
    if (e.cancelable) e.preventDefault()
    const now = performance.now()
    d.v = (y - d.last) / Math.max(1, now - d.t) * 1000
    d.last = y; d.t = now
    let h = d.h - (y - d.y)
    if (h > st.fullH) h = st.fullH + (h - st.fullH) * 0.15
    paint(p, Math.max(0, h))
  }, { passive: false })

  function endDrag() {
    const d = st.drag
    st.drag = null
    const p = parts()
    if (!d || !d.moved || !p) return
    p.sheet.classList.remove('is-dragging')
    const h = p.sheet.offsetHeight
    const canPeek = !p.sheet.classList.contains('no-peek')
    const floor = canPeek ? st.peekH : st.fullH
    if (d.v > 700 || h < floor * 0.6) {
      if (canPeek && d.v > 700 && d.h >= st.fullH - 4 && h > st.peekH) return apply('peek')
      App.closeOverlay('overlay-tx-detail')
      return
    }
    if (d.v < -500) return apply('full')
    apply(canPeek && h < (st.peekH + st.fullH) / 2 ? 'peek' : 'full')
  }
  document.addEventListener('touchend', endDrag, { passive: true })
  document.addEventListener('touchcancel', endDrag, { passive: true })
  window.addEventListener('resize', () => { if (sheetEl()?.classList.contains('tx-sheet-peekable') && !st.drag) apply(st.mode) }, { passive: true })
})()

