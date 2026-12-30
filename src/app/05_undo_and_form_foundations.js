/* ============================================================
   Shared UI + Form Foundations
   Transaction sheet / wallet drilldown / V2 mobile UI layers
   ============================================================ */

/* ── Undo helper ─────────────────────────────────────────────── */
;(function(){
  App._undoState = null

  // Copy with feedback where the finger is: the pressed button turns into
  // "✓ คัดลอกแล้ว" for a moment (a toast alone was easy to miss, and was
  // hidden behind sheets before r239). Without a button it falls back to a
  // toast. Returns true when the text reached the clipboard.
  App.copyText = async function(text, btn = null, { okLabel = 'คัดลอกแล้ว', toastMsg = 'คัดลอกแล้ว' } = {}) {
    const value = String(text ?? '')
    if (!value) return false
    let copied = false
    try {
      if (navigator?.clipboard?.writeText) { await navigator.clipboard.writeText(value); copied = true }
    } catch (_) {}
    if (!copied) {
      const ta = document.createElement('textarea')
      ta.value = value
      ta.setAttribute('readonly', 'readonly')
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
      document.body.appendChild(ta)
      ta.select()
      try { copied = document.execCommand('copy') } catch (_) {}
      ta.remove()
    }
    if (!copied) { toast('คัดลอกไม่สำเร็จ ให้กดค้างที่ข้อความเพื่อคัดลอกเอง', 'warn'); return false }
    try { navigator.vibrate?.(10) } catch (_) {}
    if (btn && btn.isConnected) App.flashButtonDone(btn, okLabel)
    else toast(toastMsg, 'success')
    return true
  }

  // A row that was just saved flashes once on the visible page and is scrolled
  // into view when it is off screen (P1-11).
  App._flashTxRow = function(txId) {
    if (!txId || typeof document === 'undefined') return
    setTimeout(() => {
      const sel = `[data-txid="${CSS.escape(String(txId))}"]`
      const row = document.querySelector(`#sub-screen.open ${sel}`) || document.querySelector(`.page.active ${sel}`)
      if (!row) return
      const r = row.getBoundingClientRect?.()
      if (r && (r.top < 80 || r.bottom > (window.innerHeight || 0) - 120)) {
        try { row.scrollIntoView({ block: 'center', behavior: 'smooth' }) } catch (_) {}
      }
      row.classList.remove('cm-row-flash')
      void row.offsetWidth
      row.classList.add('cm-row-flash')
      setTimeout(() => row.classList.remove('cm-row-flash'), 1600)
    }, 120)
  }

  App.flashButtonDone = function(btn, label) {
    if (!btn) return
    if (btn._mtFlashTimer) clearTimeout(btn._mtFlashTimer)
    else btn._mtFlashHtml = btn.innerHTML
    btn.classList.add('is-done')
    btn.innerHTML = `${window.MTIcons ? MTIcons.glyph('check', 16) : ''}${MTSafeRender.escapeHtml(label)}`
    btn.setAttribute('aria-live', 'polite')
    btn._mtFlashTimer = setTimeout(() => {
      btn._mtFlashTimer = null
      if (!btn.isConnected) return
      btn.classList.remove('is-done')
      btn.innerHTML = btn._mtFlashHtml
    }, 1600)
  }

  App._withUndo = function(label, undoFn, commitFn) {
    App._undoState?._commit()
    const state = {
      _undo: undoFn,
      _done: false,
      _toast: null,
      _commit() {
        if (state._done) return
        state._done = true
        if (App._undoState === state) App._undoState = null
        state._toast?.dismiss('commit')
        commitFn?.()
      }
    }
    App._undoState = state
    // The label is user data (a wallet, goal or merchant name); MTToast sets it
    // with textContent. Without the toast module there is no undo window.
    const T = window.MTToast
    if (!T?.undo) { state._commit(); return }
    state._toast = T.undo(String(label ?? ''), { onUndo: () => App._doUndo(), onCommit: () => state._commit() })
    if (!state._toast) state._commit()
  }

  App._doUndo = function() {
    const state = App._undoState
    if (!state || state._done) return
    state._done = true
    App._undoState = null
    state._toast?.dismiss('undo')
    state._undo()
    // Any other save in the undo window already wrote the deleted state to
    // storage, so the restored item must be written too, or a reload brings
    // the deletion back.
    if (typeof persist === 'function' && persist('undo') === false) return
    toast('ยกเลิกแล้ว', 'success')
  }

  // The 5-second timer does not run once the app is hidden (iOS can then kill
  // the PWA), so a pending delete is committed as soon as the page is hidden.
  App._commitPendingUndo = function() {
    App._undoState?._commit()
  }
  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') App._commitPendingUndo()
    })
    window.addEventListener('pagehide', () => App._commitPendingUndo())
  }

  App._showFieldError = function(fieldId, msg) {
    const field = document.getElementById(fieldId)
    if (!field) { toast(msg, 'error'); return }
    field.classList.add('input-error')
    // A field inside a suffix row ("… บาท") puts the message under the row,
    // not beside the input.
    const anchor = field.parentElement?.matches?.('.reward-suffix') ? field.parentElement : field
    anchor.parentElement?.querySelector('.field-error-msg')?.remove()
    const errEl = document.createElement('div')
    errEl.className = 'field-error-msg'
    errEl.setAttribute('role', 'alert')
    errEl.textContent = msg
    anchor.after(errEl)
    field.focus()
    try { field.scrollIntoView({ block: 'center', behavior: 'smooth' }) } catch (_) {}
    field.addEventListener('input', () => { field.classList.remove('input-error'); errEl.remove() }, { once: true })
  }
})()

/* Core finance primitives */
;(function(){

App._benefit=id=>S.ccBenefits?.[id]||{points:{},cashback:{}};App._rewardForTx=tx=>{const card=S.wallets.find(w=>w.id===tx.walletId&&w.type==='credit');if(!(card&&tx.type==='expense'))return{points:0,cashback:0};if(App.getTransactionRewardEstimate){const est=App.getTransactionRewardEstimate(tx)||{points:0,cashback:0};return{points:Number(est.points||0),cashback:Number(est.cashback||0)}}return Calc.getCardRewards([tx],App._benefit(card.id))};

// Provide baseline investment pricing before later market-sync layers load.
App._investmentUnitPriceTHB = App._investmentUnitPriceTHB || function earlyInvestmentUnitPriceTHB(w) {
  if (!w) return 0
  const p = S.marketPrices || {}
  if (w.type === 'gold') return Number(p.thaiGold?.jewelryBuy || p.auroraGold?.jewelryBuy || w.manualPrice || 0)
  if (w.type === 'crypto') {
    const sym = String(w.symbol || '').trim().toUpperCase()
    const id = (typeof App._cryptoId === 'function' && App._cryptoId(w)) || sym.toLowerCase()
    return Number((id && p.crypto?.[id]?.thb) || w.manualPrice || 0)
  }
  if (w.type === 'fcd') {
    const cur = String(w.currency || w.symbol || 'USD').toUpperCase()
    const thb = p.fx?.rates?.THB
    return Number((cur === 'THB' ? 1 : cur === 'USD' ? thb : (thb && p.fx?.rates?.[cur] ? thb / p.fx.rates[cur] : 0)) || w.manualPrice || 0)
  }
  return Number(w.manualPrice || 0)
}
App._investmentValueTHB = App._investmentValueTHB || function earlyInvestmentValueTHB(w) {
  return ['gold','crypto','fcd'].includes(w?.type)
    ? ((Number(w.units || 0) * App._investmentUnitPriceTHB(w)) || Number(w.balance || 0))
    : Number(w?.balance || 0)
}

})();

/* Wallet drilldown + investment valuation */
;(function(){
  const INVEST_TYPES = ['gold','crypto','fcd']
  const isInvest = w => w && INVEST_TYPES.includes(w.type)

  App._walletValueTHB = function(w) {
    if (!w) return 0
    if (w.type === 'credit') return Number(w.balance || 0)
    if (isInvest(w)) return App._investmentValueTHB(w)
    return Number(w.balance || 0)
  }

  App.getFinancialPosition = function() {
    const wallets = S.wallets || []
    const todayStr = getTODAY()
    const cryptoValue = Number(App.getCryptoPortfolioSummary?.().totalValueTHB || 0)
    const position = window.MTLedger.getFinancialPosition({
      wallets,
      loans:S.loans || [],
      transactions:S.transactions || [],
      today:todayStr,
      cryptoValue,
      rewardForTx:row => typeof App.getTransactionRewardEstimate === 'function'
        ? App.getTransactionRewardEstimate(row)
        : row.rewardEstimate,
      walletValue:wallet => App._walletValueTHB(wallet),
      // Crypto holdings have their own portfolio ledger. Excluding legacy
      // Crypto Wallets here prevents the same holding from being counted twice.
      excludeWalletTypes:['crypto'],
    })
    const categories = { cash:0, investment:0, gold:0, fcd:0 }
    wallets.forEach(wallet => {
      if (!wallet || wallet.excludeFromNetWorth || wallet.type === 'credit' || wallet.type === 'bnpl' || wallet.type === 'crypto') return
      const value = Math.max(0, Number(App._walletValueTHB(wallet) || 0))
      if (['bank','cash','ewallet','saving'].includes(wallet.type)) categories.cash += value
      else if (wallet.type === 'gold') categories.gold += value
      else if (wallet.type === 'fcd') categories.fcd += value
      else categories.investment += value
    })
    const rounded = value => Math.round(Number(value || 0) * 100) / 100
    return {
      ...position,
      debt:position.liabilities,
      netWorth:position.net,
      cash:rounded(categories.cash),
      investment:rounded(categories.investment),
      gold:rounded(categories.gold),
      fcd:rounded(categories.fcd),
    }
  }

  Calc.getNetWorth = function() { return App.getFinancialPosition() }

  Calc.getWalletGroups = function(wallets) {
    const assets = (wallets || []).filter(w => ['bank','cash','ewallet','saving'].includes(w.type))
    const liabilities = (wallets || []).filter(w => w.type === 'credit')
    const investments = (wallets || []).filter(w => INVEST_TYPES.includes(w.type))
    const sum = list => list.reduce((s,w) => s + Math.max(0, App._walletValueTHB(w)), 0)
    const debt = liabilities.reduce((s,w) => s + creditDebtBalance(w), 0)
    return {
      assets, liabilities, investments,
      assetTotal: sum(assets) + sum(investments),
      liabilityTotal: debt,
      netTotal: sum(assets) + sum(investments) - debt,
    }
  }

  App._filterWalletTx = function(walletId) {
    const range = S.walletTxRange || 'all'
    const today = new Date()
    let start = '', end = ''
    if (range === 'month') start = getTHISMONTH() + '-01'
    if (range === '3m') { const d = new Date(today); d.setMonth(d.getMonth() - 3); start = _localDateStr(d) }
    if (range === 'year') start = `${today.getFullYear()}-01-01`
    if (range === 'custom') { start = S.walletTxStart || ''; end = S.walletTxEnd || '' }
    return S.transactions
      .filter(t => t.walletId === walletId || t.toWalletId === walletId || t.cashWalletId === walletId)
      .filter(t => (!start || t.date >= start) && (!end || t.date <= end))
      .sort((a,b) => b.date.localeCompare(a.date))
  }

  App.setWalletTxRange = function(range, walletId) {
    S.walletTxRange = range
    App.openWalletDetail(walletId, false)
  }

  App.setWalletTxCustom = function(walletId) {
    S.walletTxRange = 'custom'
    S.walletTxStart = document.getElementById('wallet-filter-start')?.value || ''
    S.walletTxEnd = document.getElementById('wallet-filter-end')?.value || ''
    App.openWalletDetail(walletId, false)
  }

  App._bindTxRows = function(containerId) {
    const root = document.getElementById(containerId)
    if (!root) return
    // The listeners are bound once to a container that later shows other wallets
    // and cards, so the owner is read from the DOM when the event happens.
    const owner = () => ({
      walletId: root.querySelector('.wallet-detail-screen')?.dataset.walletId,
      ccId: root.querySelector('.cc-detail-screen')?.dataset.cardId,
    })
    // Swipe actions (spec §4.2): a short swipe left shows แก้ไข / ลบ, a swipe
    // past 55% of the row deletes it. Both go through the shared delete flow
    // (App.confirmDeleteTx / App.deleteTxFromSub → commitMutation), so linked
    // BNPL, reward and recurring rows are cleaned up and the toast offers undo.
    const OPEN_X = -144
    const setX = (row, x) => {
      if (x) row.style.setProperty('--sx', `${Math.round(x)}px`)
      else row.style.removeProperty('--sx')
    }
    const syncActions = (row, open) => {
      const actions = row.querySelector('.tx-row-actions')
      if (!actions) return
      actions.setAttribute('aria-hidden', String(!open))
      actions.querySelectorAll('button, [role="button"]').forEach(b => { b.tabIndex = open ? 0 : -1 })
    }
    const closeRow = row => {
      if (!row) return
      row.classList.remove('swipe-reveal-delete', 'is-swiping', 'is-past')
      setX(row, 0)
      syncActions(row, false)
    }
    const openRow = row => {
      root.querySelectorAll('.tx-row.swipe-reveal-delete').forEach(r => { if (r !== row) closeRow(r) })
      row.classList.remove('is-swiping', 'is-past')
      row.classList.add('swipe-reveal-delete')
      setX(row, OPEN_X)
      syncActions(row, true)
    }
    const deleteRow = row => {
      const txId = row?.dataset.txid
      if (!txId) return
      const { walletId, ccId } = owner()
      if (walletId) App.deleteTxFromSub(txId, 'wallet', walletId)
      else if (ccId) App.deleteTxFromSub(txId, 'cc', ccId)
      else { S.selectedTxId = txId; App.confirmDeleteTx() }
      // Recurring, installment, bill and shared rows ask first; if the row is
      // still there once the leave animation would have ended, slide it back.
      setTimeout(() => {
        if (row.isConnected && (S.transactions || []).some(t => t.id === txId)) closeRow(row)
      }, 450)
    }

    root.querySelectorAll('.tx-row').forEach(row => {
      if (row.querySelector('.tx-row-delete-action')) return
      const actions = document.createElement('div')
      actions.className = 'tx-row-actions'
      actions.setAttribute('aria-hidden', 'true')
      const editBtn = document.createElement('div')
      editBtn.className = 'tx-row-edit-action'
      editBtn.setAttribute('role', 'button')
      editBtn.setAttribute('aria-label', 'แก้ไขรายการ')
      editBtn.tabIndex = -1
      editBtn.innerHTML = window.MTIcons.glyph('edit', 20) + '<span>แก้ไข</span>'
      const delBtn = document.createElement('div')
      delBtn.className = 'tx-row-delete-action'
      delBtn.setAttribute('aria-label', 'ลบรายการ')
      delBtn.setAttribute('role', 'button')
      delBtn.tabIndex = -1
      delBtn.innerHTML = window.MTIcons.glyph('trash', 20)
      delBtn.insertAdjacentHTML('beforeend', '<span>ลบ</span>')
      actions.append(editBtn, delBtn)
      row.appendChild(actions)
    })
    if (root._txDelegatedBound) return
    root._txDelegatedBound = true
    root._txSwipe = null
    root.addEventListener('click', event => {
      const row = event.target.closest?.('.tx-row')
      if (!row || !root.contains(row)) return
      if (event.target.closest?.('.tx-row-delete-action')) {
        event.preventDefault()
        event.stopPropagation()
        deleteRow(row)
        return
      }
      if (event.target.closest?.('.tx-row-edit-action')) {
        event.preventDefault()
        event.stopPropagation()
        closeRow(row)
        App.openEditTx(row.dataset.txid)
        return
      }
      if (row.dataset.swiped) return
      if (row.classList.contains('swipe-reveal-delete')) {
        closeRow(row)
        return
      }
      const { walletId, ccId } = owner()
      if (walletId) return App.openTxDetailSub(row.dataset.txid, 'wallet', walletId)
      if (ccId) return App.openTxDetailSub(row.dataset.txid, 'cc', ccId)
      App.openTxDetail(row.dataset.txid)
    })
    root.addEventListener('keydown', event => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target.closest?.('.tx-row-actions [role="button"]')) {
        event.preventDefault()
        event.target.click()
      } else if (event.key === 'Escape') {
        const row = event.target.closest?.('.tx-row.swipe-reveal-delete')
        if (row) { closeRow(row); row.focus?.() }
      }
    })
    // Touch swipe detection is delegated from the container to avoid rebinding rows.
    root.addEventListener('touchstart', event => {
      const row = event.target.closest?.('.tx-row')
      if (!event.target.closest?.('.tx-row-actions')) root.querySelectorAll('.tx-row.swipe-reveal-delete').forEach(r => { if (r !== row) closeRow(r) })
      if (!row || !root.contains(row) || !event.touches?.[0] || event.touches.length > 1) { root._txSwipe = null; return }
      // The tray reaches the card's edge, past the card's own side padding.
      const box = getComputedStyle(row.parentElement)
      row.style.setProperty('--row-pad-r', box.paddingRight || '0px')
      const radius = parseFloat(box.borderTopRightRadius) ? box.borderTopRightRadius : getComputedStyle(row.parentElement.parentElement || row.parentElement).borderTopRightRadius
      row.style.setProperty('--row-r', radius || '0px')
      root._txSwipe = { row, startX: event.touches[0].clientX, startY: event.touches[0].clientY, base: row.classList.contains('swipe-reveal-delete') ? OPEN_X : 0, axis: null, x: 0, width: row.getBoundingClientRect().width || 1 }
    }, { passive: true })
    root.addEventListener('touchmove', event => {
      const g = root._txSwipe
      const t = event.touches?.[0]
      if (!g || !t) return
      const dx = t.clientX - g.startX
      const dy = t.clientY - g.startY
      if (!g.axis) {
        if (Math.hypot(dx, dy) < 8) return
        g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
        if (g.axis === 'x') g.row.classList.add('is-swiping')
      }
      if (g.axis !== 'x') return
      if (event.cancelable) event.preventDefault()
      g.x = Math.max(-g.width, Math.min(0, g.base + dx))
      setX(g.row, g.x)
      const past = -g.x > g.width * 0.55
      if (past !== g.row.classList.contains('is-past')) {
        g.row.classList.toggle('is-past', past)
        try { navigator.vibrate?.(8) } catch (_) {}
      }
    }, { passive: false })
    const endSwipe = cancelled => {
      const g = root._txSwipe
      root._txSwipe = null
      if (!g || g.axis !== 'x') return
      g.row.classList.remove('is-swiping')
      if (!cancelled && g.row.classList.contains('is-past')) {
        setX(g.row, -g.width)
        deleteRow(g.row)
      } else if (!cancelled && -g.x > 60) openRow(g.row)
      else if (!cancelled && g.base && g.x > g.base + 30) closeRow(g.row)
      else if (g.base) openRow(g.row)
      else closeRow(g.row)
      // The click that follows a drag must not open the detail.
      g.row.dataset.swiped = '1'
      setTimeout(() => { delete g.row.dataset.swiped }, 350)
    }
    root.addEventListener('touchend', () => endSwipe(false), { passive: true })
    root.addEventListener('touchcancel', () => endSwipe(true), { passive: true })
  }
})();

