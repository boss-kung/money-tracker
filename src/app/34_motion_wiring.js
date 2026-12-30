/* ================================================================
   MT Animation Suite · Calm motion wiring (motion_v2.js, spec §6.1)
   Replaced the Priority/WOW/Wave-2 suites in Dec 2026: those effects
   targeted the retired look's markup or broke the §6.1 rules (one
   moving thing per screen, play on data change only, no loops). The
   effects themselves live in motion_v2.js; this block only decides
   where they play. Each part is null-safe: no MTMotion, no motion.
   ================================================================ */
;(function () {
  'use strict'
  if (typeof App === 'undefined' || typeof S === 'undefined') return
  const M = () => window.MTMotion || null

  // ── Kept from the old suite: sub-screen exit, merchant clear ──
  // Toast exits live in toast_v2.js. ui_v2.css animates #sub-screen.mt-sub-closing.
  // The exit plays for 240ms before the real close. A screen opened in that
  // window cancels the pending close, so it is never shut by the old one.
  const _prevCloseSubScreen = App.closeSubScreen?.bind(App)
  const _prevOpenSubScreen = App.openSubScreen?.bind(App)
  let _subCloseTimer = 0
  if (_prevOpenSubScreen) {
    App.openSubScreen = function (...args) {
      if (_subCloseTimer) {
        clearTimeout(_subCloseTimer)
        _subCloseTimer = 0
        document.getElementById('sub-screen')?.classList.remove('mt-sub-closing')
      }
      return _prevOpenSubScreen(...args)
    }
  }
  App.closeSubScreen = function () {
    const ss = document.getElementById('sub-screen')
    if (_subCloseTimer) return
    if (!ss?.classList.contains('open') || M()?.reduced()) { _prevCloseSubScreen?.(); return }
    ss.classList.add('mt-sub-closing')
    _subCloseTimer = setTimeout(() => {
      _subCloseTimer = 0
      ss.classList.remove('mt-sub-closing')
      _prevCloseSubScreen?.()
    }, 240)
  }

  App.clearTxMerchant = function () {
    const input = document.getElementById('tx-merchant')
    if (!input) return
    input.value = ''
    App._txField?.('merchant', '')
    App._hideMerchantDropdown?.(true)
    input.focus()
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  // "อื่น" stays last in the add-tx category strip unless it is the
  // suggested or active category (ordering, not motion).
  App._orderOtherCategoryLast = function () {
    try {
      const grid = document.getElementById('cat-grid')
      if (!grid) return
      const hasSuggestion = !!(S.tx?.txSuggestedFields?.categoryId)
      const labelOf = b => (b.querySelector('.cat-label') || b.querySelector('span:last-child'))?.textContent?.trim()
      const otherBtn = Array.from(grid.children).find(b => { const lbl = labelOf(b); return lbl === 'อื่น' || lbl === 'อื่นๆ' })
      const isOtherActive = Array.from(grid.children).some(btn => {
        const lbl = (btn.querySelector('.cat-label') || btn.querySelector('span:last-child'))?.textContent?.trim()
        return btn.dataset.catid === S.tx?.categoryId && (lbl === 'อื่น' || lbl === 'อื่นๆ')
      })
      if (!hasSuggestion && !isOtherActive) {
        if (otherBtn) grid.appendChild(otherBtn)
      }
    } catch (_) {}
  }
  MTScreenHooks.register('addTransactionDetail', 'categories.other-last', () => App._orderOtherCategoryLast(), { priority: 120 })

  // Deleting a transaction: its row plays out (Animated List), then the delete runs.
  App.registerDeleteTxMiddleware?.('confirm', 'delete-row-animation', ctx => {
    const txId = S.selectedTxId
    const m = M()
    // The row on the visible page (the home list holds a hidden copy too).
    const row = txId && m && !m.reduced() ? document.querySelector(`.page.active [data-txid="${CSS.escape(String(txId))}"]`) : null
    if (!row) return ctx.next()
    m.leave(row).then(() => { try { ctx.next() } catch (_) {} })
    return true
  }, { priority: 200 })

  // ── Progressive blur above the bottom nav (one element, made once) ──
  function _ensureNavBlur() {
    const nav = document.getElementById('bottom-nav')
    if (!nav || !M() || nav.previousElementSibling?.classList.contains('app-nav-pblur')) return
    nav.insertAdjacentHTML('beforebegin', M().pblurHtml('bottom'))
    nav.previousElementSibling.classList.add('app-nav-pblur')
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _ensureNavBlur, { once: true })
  else _ensureNavBlur()

  // ── Home (spec §4.1) ──
  // A row of "ต้องจัดการ" that was paid or recorded is marked here by its id,
  // so its leaving row shows a tick and a strike-through first (skip, postpone
  // and other exits just fold away). Marks last a few seconds.
  const NEED_DONE_HOLD = 700
  const _needDone = new Map()
  App._markNeedDone = function (id) { if (id != null && id !== '') _needDone.set(JSON.stringify(id), Date.now()) }
  App._unmarkNeedDone = function (id) { _needDone.delete(JSON.stringify(id)) }
  function needWasDone (key) {
    const now = Date.now()
    for (const [quoted, at] of _needDone) {
      if (now - at > 4000) { _needDone.delete(quoted); continue }
      if (key && key.includes(quoted)) return true
    }
    return false
  }

  // Pull the net-worth card down to sync (bencho Main): the card stretches as
  // a ring fills; past 48px "ปล่อยเพื่อซิงก์", and letting go refreshes prices
  // and the cloud copy. Only from the top of the page, never from a button.
  const PULL_MAX = 90
  const PULL_READY = 48
  const PULL_LABELS = { idle: '', pull: 'ดึงลงเพื่อซิงก์', ready: 'ปล่อยเพื่อซิงก์', sync: 'กำลังซิงก์…' }
  App._homePullDistance = dy => Math.round(PULL_MAX * (1 - Math.exp(-Math.max(0, dy) / 150)) * 10) / 10
  let _pull = null
  let _syncing = false
  const heroOf = target => {
    const hero = target?.closest?.('#dashboard-content .home-hero')
    return hero && !target.closest('button, a, input, select, textarea') ? hero : null
  }
  const scrollTopOf = el => {
    for (let n = el?.parentElement; n; n = n.parentElement) if (n.scrollHeight > n.clientHeight && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n.scrollTop
    return document.scrollingElement?.scrollTop || 0
  }
  function setPull (hero, px, phase) {
    if (!hero) return
    hero.style.setProperty('--pull', px + 'px')
    hero.style.setProperty('--pull-p', String(Math.min(1, px / PULL_READY)))
    hero.dataset.pull = phase
    const label = hero.querySelector('.home-ptr-label')
    if (label && label.textContent !== PULL_LABELS[phase]) label.textContent = PULL_LABELS[phase]
  }
  function pullStart (target, y) {
    if (_syncing || S.page !== 'dashboard') return
    const hero = heroOf(target)
    if (!hero || scrollTopOf(hero) > 0) return
    _pull = { hero, y0: y, px: 0, active: false }
  }
  function pullMove (y, e) {
    if (!_pull) return
    const dy = y - _pull.y0
    if (!_pull.active) {
      if (dy < -4) { _pull = null; return }
      if (dy < 8) return
      _pull.active = true
      _pull.hero.classList.add('is-pulling')
    }
    if (e?.cancelable) e.preventDefault()
    _pull.px = App._homePullDistance(dy)
    setPull(_pull.hero, _pull.px, _pull.px >= PULL_READY ? 'ready' : 'pull')
  }
  function pullEnd () {
    const p = _pull
    _pull = null
    if (!p?.active) return
    p.hero.classList.remove('is-pulling')
    if (p.px >= PULL_READY) App._homeSync(p.hero)
    else setPull(p.hero, 0, 'idle')
  }
  document.addEventListener('touchstart', e => { if (e.touches.length === 1) pullStart(e.target, e.touches[0].clientY) }, { passive: true })
  document.addEventListener('touchmove', e => { if (_pull) pullMove(e.touches[0].clientY, e) }, { passive: false })
  document.addEventListener('touchend', pullEnd, { passive: true })
  document.addEventListener('touchcancel', pullEnd, { passive: true })
  document.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button === 0) pullStart(e.target, e.clientY) })
  document.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && _pull) pullMove(e.clientY, e) })
  document.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') pullEnd() })

  App._homeSync = async function (hero) {
    if (_syncing) return false
    _syncing = true
    setPull(hero, 44, 'sync')
    hero?.classList.add('is-syncing')
    const A = window.MTAuthSync
    const st = A?.state || {}
    const wait = ms => new Promise(r => setTimeout(r, ms))
    const canSync = Boolean(st.session?.access_token && !st.locked && st.dataKey && typeof A.syncNow === 'function')
    // Each answer is true, false or an error: only a sync that really reached
    // the cloud may say the data is up to date.
    const cloud = async () => {
      if (!canSync) return null
      // A background sync may hold the lock; wait for it, then ask again.
      for (let i = 0; i < 40 && st.syncing; i++) await wait(200)
      return (await A.syncNow({ direction: st.dirty ? 'push' : 'pull', silent: true })) !== false
    }
    // Prices come from public sources and may be slow; they stop holding the
    // ring after 9 seconds and finish in the background.
    const prices = async () => {
      const result = await Promise.race([Promise.resolve(App.refreshMarketPrices?.({ silent: true })), wait(9000)])
      return Boolean(result && result.ok !== false && !result.offline)
    }
    let synced = null
    let priced = false
    try {
      // The ring spins for at least a moment, so a fast sync still reads as one.
      const [c, m] = await Promise.allSettled([cloud(), prices(), wait(700)])
      synced = c.status === 'fulfilled' ? c.value : false
      priced = m.status === 'fulfilled' && m.value
      hero?.classList.remove('is-syncing')
      setPull(hero, 0, 'idle')
      await wait(380)
    } finally {
      _syncing = false
    }
    try { App.recalculateWalletBalances?.({ save: false, recordSnapshot: true }) } catch (_) {}
    if (S.page === 'dashboard') App.renderDashboard?.()
    const ok = synced === null ? priced : synced
    if (synced === false) toast(navigator.onLine === false ? 'ออฟไลน์อยู่ ยังซิงก์ไม่ได้' : 'ซิงก์ไม่สำเร็จ ลองอีกครั้ง', 'error')
    else if (synced === null) toast(priced ? 'อัปเดตราคาแล้ว' : 'อัปเดตราคาไม่สำเร็จ ใช้ราคาเดิม', priced ? 'success' : 'warn')
    else toast(priced ? 'ข้อมูลล่าสุดแล้ว' : 'ข้อมูลล่าสุดแล้ว แต่ราคาตลาดยังเป็นราคาเดิม', 'success')
    return ok
  }

  // Before render: what the hero said and which "ต้องจัดการ" rows were there.
  const needKey = row => row.querySelector('.home-need-pay')?.getAttribute('onclick') || row.getAttribute('onclick') || ''
  MTScreenHooks.register('dashboard', 'motion.snapshot', function (context) {
    const content = document.getElementById('dashboard-content')
    const visible = S.page === 'dashboard' && !!content?.querySelector('.home-calm-top')
    const rows = visible ? [...content.querySelectorAll('#home-needs .home-need-row')] : []
    context.metadata.motion = {
      visible,
      net: content?.querySelector('[data-val-key="dashboard-usable-cash"]')?.textContent.trim() || '',
      rows: rows.map((row, i) => ({ key: needKey(row), index: i, clone: row.cloneNode(true) })),
    }
  }, { phase: 'before', priority: 5 })

  // Bill rows join "ต้องจัดการ" in a renderDashboard wrapper that runs after
  // this hook, so the work waits for the next frame (still before paint):
  // otherwise those rows would miss the beam and replay as leaving rows.
  let _homeFrame = 0
  MTScreenHooks.register('dashboard', 'motion.home', function (context) {
    const m = M()
    const content = document.getElementById('dashboard-content')
    if (!m || !content) return
    const before = context.metadata.motion || {}
    // A redraw the render coordinator makes after a save is "suppressed": it
    // must not replay the entry fade, but what the save changed still plays.
    const suppressed = !!App._suppressScreenAnimations
    cancelAnimationFrame(_homeFrame)
    _homeFrame = requestAnimationFrame(() => { _homeFrame = 0; playHome(m, content, before, suppressed) })
  }, { priority: 900 })

  function playHome(m, content, before, suppressed) {
    if (!content.isConnected || S.page !== 'dashboard') return
    const needs = content.querySelector('#home-needs')

    // Border Beam: the first overdue row only (spec §6.1).
    const overdue = needs && !needs.hidden ? [...needs.querySelectorAll('.home-need-row')].find(r => r.querySelector('.cm-badge.expense')) : null
    if (overdue && !overdue.parentElement.classList.contains('cm-beam-border')) {
      const wrap = document.createElement('div')
      wrap.className = 'cm-beam-border home-need-beam'
      overdue.replaceWith(wrap)
      wrap.appendChild(overdue)
    }

    // First open: blur in the sections, once a session. Nothing else moves.
    if (!before.visible) {
      if (suppressed) return
      m.blurFade(content, { selector: ':scope > section, :scope > .home-calm-top > *', max: 6, once: 'home' })
      return
    }

    // Rows that left (paid, recorded): play them out where they stood.
    const list = needs?.querySelector('.home-needs-list')
    const nowKeys = new Set([...content.querySelectorAll('#home-needs .home-need-row')].map(needKey))
    const gone = (before.rows || []).filter(r => r.key && !nowKeys.has(r.key))
    if (list && gone.length && !m.reduced()) {
      const wasHidden = needs.hidden
      needs.hidden = false
      let anyDone = false
      const ghosts = gone.map(r => {
        const ghost = r.clone
        ghost.classList.add('home-need-ghost')
        ghost.setAttribute('aria-hidden', 'true')
        ghost.setAttribute('inert', '')
        // Paid or recorded (not skipped or moved): tick it, strike it, then fold it away.
        if (needWasDone(r.key)) {
          anyDone = true
          ghost.classList.add('is-done')
          const btn = ghost.querySelector('.home-need-pay')
          const check = '<span class="home-need-check"><span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 12.5l4 4 9-9.5" pathLength="24" stroke-dasharray="24"/></svg></span></span>'
          btn ? btn.outerHTML = check : ghost.insertAdjacentHTML('beforeend', check)
        }
        const rows = list.querySelectorAll('.home-need-row')
        const anchor = rows[r.index]
        anchor ? anchor.closest('.home-needs-list > *').before(ghost) : list.appendChild(ghost)
        return ghost
      })
      const hold = anyDone ? new Promise(resolve => setTimeout(resolve, NEED_DONE_HOLD)) : Promise.resolve()
      hold.then(() => Promise.all(ghosts.map(g => m.leave(g)))).then(() => {
        ghosts.forEach(g => g.remove())
        if (wasHidden && !list.querySelector('.home-need-row')) needs.hidden = true
      })
      return
    }

    // The hero figure changed (a save, a refresh): roll the new one in.
    const hero = content.querySelector('[data-val-key="dashboard-usable-cash"]')
    const now = hero?.textContent.trim() || ''
    if (hero && before.net && now !== before.net && !before.net.includes('*')) m.roll(hero, now, { from: before.net })
  }

  // ── Reports: a period or view switch blurs the new body in; the same
  // period re-rendered with a new total rolls the hero figure. ──
  let _lastReport = null
  MTScreenHooks.register('reports', 'motion.period', function () {
    const m = M()
    const content = document.getElementById('reports-content')
    const body = content?.querySelector('.rpt-body')
    const hero = content?.querySelector('.rpt-hero')
    const key = `${S.rptView || ''}|${S.rptMonth || ''}`
    const now = { key, hero: hero?.textContent.trim() || '' }
    const before = _lastReport
    _lastReport = now
    if (!m || !body || !before || S.page !== 'reports') return
    if (before.key !== key) {
      if (App._suppressScreenAnimations) return
      m.blurFade(body, { max: 6 })
    } else if (hero && !hero.children.length && before.hero && before.hero !== now.hero && !before.hero.includes('*')) m.roll(hero, now.hero, { from: before.hero })
  }, { priority: 900 })

  // ── Transactions: a new filter (month, type, wallet, category) blurs the
  // list in; typing a search, loading more rows or a save does not. ──
  let _lastTxFilter = null
  MTScreenHooks.register('transactionList', 'motion.filter', function () {
    const key = [S.txMonth, S.txType, S.txWalletFilter, S.txCategoryFilter].map(v => v || '').join('|')
    const before = _lastTxFilter
    _lastTxFilter = key
    const m = M()
    const list = document.getElementById('tx-list-content')
    if (!m || !list) return
    // Progressive blur at the top edge once the list scrolls under the header.
    if (!list.querySelector(':scope > .tx-top-pblur')) {
      list.insertAdjacentHTML('afterbegin', m.pblurHtml('top'))
      list.firstElementChild.classList.add('tx-top-pblur')
    }
    if (!list._cmPblur) {
      list._cmPblur = true
      list.addEventListener('scroll', () => list.classList.toggle('is-scrolled', list.scrollTop > 4), { passive: true })
    }
    if (App._suppressScreenAnimations) return
    if (before !== null && before !== key && S.page === 'transactions') m.blurFade(list, { selector: ':scope > :not(.cm-pblur)', max: 6 })
  }, { priority: 900 })

  // ── Card detail: after a payment, a beam runs from the source wallet to
  // the card, then the due amount rolls to its new value (spec §6.1). ──
  const walletFlowEnd = w => ({ tile: window.MTIcons ? MTIcons.tile(MTIcons.iconFor(w, 'wallet'), { size: 'sm' }) : '', label: w?.name || '' })
  const _prevOpenCCDetail = App.openCCDetail?.bind(App)
  App.openCCDetail = function (cardId, ...rest) {
    const pay = App._lastCCPay
    const result = _prevOpenCCDetail?.(cardId, ...rest)
    const m = M()
    if (!pay || pay.cardId !== cardId) return result
    App._lastCCPay = null
    const screen = document.querySelector('#sub-screen .cc-detail-calm')
    const ink = screen?.querySelector('.cc-ink')
    const from = (S.wallets || []).find(w => w.id === pay.fromId)
    const card = (S.wallets || []).find(w => w.id === cardId)
    if (!m || m.reduced() || !ink || !from || !card) return result
    const fmt = typeof moneyFmt === 'function' ? moneyFmt : (n => `฿${Calc.fmt(n)}`)
    ink.insertAdjacentHTML('afterend', `<div class="cc-pay-flow" aria-hidden="true">${m.flowHtml(walletFlowEnd(from), walletFlowEnd(card), fmt(pay.amount))}</div>`)
    const box = ink.nextElementSibling
    const amountEl = ink.querySelector('.cc-ink-amount')
    const target = amountEl?.textContent.trim() || ''
    // The figure before this payment: the new due amount plus what was paid.
    const due = Number(target.replace(/[^0-9.-]/g, ''))
    const before = /\d/.test(target) && Number.isFinite(due) ? fmt(due + Number(pay.amount || 0)) : ''
    m.playFlow(box.querySelector('.cm-flow')).then(() => {
      if (amountEl?.isConnected) m.roll(amountEl, target, { from: before })
      setTimeout(() => { if (box.isConnected) m.leave(box).then(() => box.remove()) }, 1200)
    })
    return result
  }

  // ── Gold and crypto: while prices update, the "updated" line shimmers
  // (Animated Shiny Text, a waiting state); then the value rolls in. ──
  function _marketRefresh(prev, opts) {
    return function (...args) {
      const m = M()
      const screen = document.querySelector(`#sub-screen.open ${opts.screen}`)
      const caption = screen?.querySelector(opts.caption)
      const button = screen ? document.querySelector(`#sub-screen.open ${opts.button}`) : null
      const hero = screen?.querySelector(opts.hero)
      const before = hero?.textContent.trim() || ''
      const walletId = screen?.dataset.walletId || ''
      const captionText = caption?.textContent || ''
      if (m && caption) { caption.textContent = 'กำลังอัปเดตราคา…'; caption.classList.add('cm-shiny') }
      if (button) button.disabled = true
      const done = () => {
        caption?.classList.remove('cm-shiny')
        if (caption?.isConnected && caption.textContent === 'กำลังอัปเดตราคา…') caption.textContent = captionText
        if (button?.isConnected) button.disabled = false
        if (walletId && document.querySelector(`#sub-screen.open ${opts.screen}[data-wallet-id="${CSS.escape(walletId)}"]`)) App.openWalletDetail?.(walletId, false)
        const fresh = document.querySelector(`#sub-screen.open ${opts.screen} ${opts.hero}`)
        const now = fresh?.textContent.trim() || ''
        if (m && fresh && before && now && now !== before && !now.includes('*') && !fresh.children.length) m.roll(fresh, now, { from: before })
      }
      const result = prev?.(...args)
      Promise.resolve(result).then(done, done)
      return result
    }
  }
  App.refreshMarketPrices = _marketRefresh(App.refreshMarketPrices?.bind(App), { screen: '.wallet-detail-calm', caption: '.wallet-gold-price-foot .cm-caption', button: '.wallet-gold-price-foot .cm-btn', hero: '.wallet-detail-hero .cm-hero' })
  App.refreshCryptoPrices = _marketRefresh(App.refreshCryptoPrices?.bind(App), { screen: '.crypto-calm', caption: '.crypto-hero > .cm-caption:last-child', button: '.crypto-sync-btn', hero: '.crypto-hero .cm-hero' })

  // Appearance: the new theme grows as a circle from the tapped option.
  App._setThemeModeAt = function (mode, event) {
    const m = M()
    const apply = () => App.setThemeMode(mode)
    if (!m) return apply()
    const r = event?.currentTarget?.getBoundingClientRect?.()
    const x = event?.clientX || (r ? r.left + r.width / 2 : innerWidth / 2)
    const y = event?.clientY || (r ? r.top + r.height / 2 : innerHeight / 2)
    m.themeReveal(x, y, apply)
  }

  // Showing hidden money: the figures scramble into place (Hyper Text).
  const _prevToggleHide = App.toggleHideMoney?.bind(App)
  App.toggleHideMoney = function (...args) {
    const result = _prevToggleHide?.(...args)
    const m = M()
    if (m && !S.settings?.hideMoney) {
      document.querySelectorAll('#dashboard-content [data-val-key="dashboard-net-worth"], #dashboard-content [data-val-key="dashboard-usable-cash"]')
        .forEach(el => m.scramble(el, el.textContent))
    }
    return result
  }
})()

