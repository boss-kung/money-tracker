/* ============================================================
   + button menu (docs/UI_DESIGN_SPEC.md §6.1)
   A tap still opens a new expense. Holding the button (450ms), a
   right-click or ArrowUp opens a menu of ways to record: expense,
   income, transfer, Shortcut slips and a statement import.
   ============================================================ */
;(function(){
  const HOLD_MS = 450
  const ITEMS = [
    { key: 'expense', label: 'รายจ่าย', sub: 'แป้นตัวเลข แล้วเลือกหมวด', glyph: 'down', tone: 'expense' },
    { key: 'income', label: 'รายรับ', sub: 'เงินเดือน คืนเงิน', glyph: 'up', tone: 'income' },
    { key: 'transfer', label: 'โอนเงิน', sub: 'ระหว่างกระเป๋าของคุณ', glyph: 'swap', tone: 'primary' },
    { key: 'slip', label: 'สลิปและแจ้งเตือน', sub: 'รายการจาก Shortcut ที่รอตรวจ', glyph: 'inbox', tone: 'amber' },
    { key: 'import', label: 'นำเข้า statement', sub: 'ไฟล์ PDF จากธนาคารหรือบัตร', glyph: 'download', tone: 'primary' }
  ]
  App._fabMenuItems = ITEMS

  const fabEl = () => document.getElementById('fab')
  const menuEl = () => document.getElementById('fab-menu')
  const isOpen = () => !!fabEl()?.classList.contains('fab-menu-open')

  function build() {
    const fab = fabEl()
    if (!fab) return null
    let menu = menuEl()
    if (menu) return menu
    const glyph = (n) => window.MTIcons?.glyph?.(n, 20) || ''
    const scrim = document.createElement('div')
    scrim.className = 'fab-menu-scrim'
    scrim.setAttribute('aria-hidden', 'true')
    scrim.addEventListener('click', () => App.closeFabMenu())
    menu = document.createElement('div')
    menu.id = 'fab-menu'
    menu.className = 'fab-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute('aria-label', 'บันทึกรายการ')
    menu.innerHTML = ITEMS.map((it, i) => `<button type="button" role="menuitem" class="fab-menu-item" tabindex="-1" style="--i:${ITEMS.length - 1 - i}" data-fab-item="${it.key}"><span class="fab-menu-tile tone-${it.tone}" aria-hidden="true">${glyph(it.glyph)}</span><span class="fab-menu-text"><span class="fab-menu-label">${it.label}</span><span class="fab-menu-sub">${it.sub}</span></span></button>`).join('')
    menu.addEventListener('click', e => {
      const btn = e.target.closest?.('[data-fab-item]')
      if (btn) App._fabMenuGo(btn.dataset.fabItem)
    })
    menu.addEventListener('keydown', e => {
      const items = [...menu.querySelectorAll('.fab-menu-item')]
      const k = items.indexOf(document.activeElement)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const n = items.length
        items[((k < 0 ? (e.key === 'ArrowDown' ? -1 : 0) : k) + (e.key === 'ArrowDown' ? 1 : -1) + n) % n]?.focus()
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1]?.focus()
      } else if (e.key === 'Escape' || e.key === 'Tab') {
        if (e.key === 'Escape') e.preventDefault()
        App.closeFabMenu(e.key === 'Escape')
      }
    })
    fab.parentElement.insertBefore(scrim, fab)
    fab.parentElement.insertBefore(menu, fab)
    return menu
  }

  App.openFabMenu = function(opts = {}) {
    const fab = fabEl()
    if (!fab || isOpen()) return false
    const menu = build()
    if (!menu) return false
    fab.classList.add('fab-menu-open')
    document.body.classList.add('fab-menu-on')
    fab.setAttribute('aria-expanded', 'true')
    fab.setAttribute('aria-label', 'ปิดเมนูบันทึก')
    menu.querySelectorAll('.fab-menu-item').forEach(b => { b.tabIndex = 0 })
    try { navigator.vibrate?.(10) } catch (_) {}
    if (opts.focus !== false) requestAnimationFrame(() => menu.querySelector('.fab-menu-item')?.focus({ preventScroll: true }))
    return true
  }

  App.closeFabMenu = function(focusFab = false) {
    const fab = fabEl()
    if (!fab || !isOpen()) return false
    fab.classList.remove('fab-menu-open')
    document.body.classList.remove('fab-menu-on')
    fab.setAttribute('aria-expanded', 'false')
    fab.setAttribute('aria-label', 'เพิ่มรายการ (กดค้างเพื่อเลือกประเภท)')
    menuEl()?.querySelectorAll('.fab-menu-item').forEach(b => { b.tabIndex = -1 })
    if (focusFab) fab.focus({ preventScroll: true })
    return true
  }

  App._fabMenuGo = function(key) {
    App.closeFabMenu()
    if (key === 'expense' || key === 'income' || key === 'transfer') {
      App.openAddTx()
      if (key !== 'expense') App._setTxType?.(key)
    } else if (key === 'slip') {
      App.ensureFeatureAndCall('capture', 'openShortcutInbox')
    } else if (key === 'import') {
      App.openStatementImport?.()
    }
  }

  function bind() {
    const fab = fabEl()
    if (!fab || fab.dataset.fabMenu) return
    fab.dataset.fabMenu = '1'
    fab.setAttribute('aria-haspopup', 'menu')
    fab.setAttribute('aria-expanded', 'false')
    fab.setAttribute('aria-controls', 'fab-menu')
    fab.setAttribute('aria-label', 'เพิ่มรายการ (กดค้างเพื่อเลือกประเภท)')
    let timer = 0
    let start = null
    let swallow = false
    const cancel = () => { clearTimeout(timer); timer = 0; start = null; fab.classList.remove('is-holding') }
    fab.addEventListener('pointerdown', e => {
      if (e.button > 0 || isOpen()) return
      start = { x: e.clientX, y: e.clientY }
      fab.classList.add('is-holding')
      timer = setTimeout(() => { cancel(); if (App.openFabMenu({ focus: false })) swallow = true }, HOLD_MS)
    })
    fab.addEventListener('pointermove', e => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel()
    })
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) fab.addEventListener(ev, cancel)
    // A release away from the button sends no click, so the swallow must not outlive this press.
    fab.addEventListener('pointerup', () => { if (swallow) setTimeout(() => { swallow = false }, 400) })
    fab.addEventListener('contextmenu', e => {
      e.preventDefault()
      cancel()
      if (!isOpen() && App.openFabMenu({ focus: e.button === 2 })) swallow = e.button !== 2
    })
    fab.addEventListener('keydown', e => {
      if (e.key === 'ArrowUp' && !isOpen()) { e.preventDefault(); App.openFabMenu() }
      else if (e.key === 'Escape' && isOpen()) { e.preventDefault(); App.closeFabMenu(true) }
    })
    // Runs before the button's own onclick: after a hold, the release must not also add an expense,
    // and a tap while the menu is open closes it.
    document.addEventListener('click', e => {
      if (!e.target?.closest?.('#fab')) return
      if (swallow || isOpen()) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (!swallow) App.closeFabMenu(true)
        swallow = false
      }
    }, true)
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true })
  else bind()
})();

