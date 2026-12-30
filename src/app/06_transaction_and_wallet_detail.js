/* ============================================================
   Transactions + Shared Mobile UI
   Add-tx flow / tx detail / wallet detail / sheet presentation
   ============================================================ */
;(function(){
  const INVEST_TYPES = ['gold','crypto','fcd']
  const isInvest = w => w && INVEST_TYPES.includes(w.type)
  const esc = MTSafeRender.escapeHtml
  const fmt = n => moneyFmt(Number(n) || 0)
  const signedFmt = (n, type) => {
    if (S.settings?.hideMoney) {
      if (type === 'income') return '+฿*****'
      if (type === 'expense') return '-฿*****'
      if (type === 'transfer' || type === 'cc_payment' || type === 'bnpl_payment' || type === 'investment_buy' || type === 'investment_sell') return '↔ ฿*****'
      return '฿*****'
    }
    if (type === 'income') return '+' + Calc.fmt(n)
    // Card and BNPL payments take cash out: a minus sign, the same as the list row (P2-7).
    if (type === 'expense' || type === 'cc_payment' || type === 'bnpl_payment') return '-' + Calc.fmt(n)
    if (type === 'transfer' || type === 'investment_buy' || type === 'investment_sell') return '↔ ' + Calc.fmt(n)
    return Calc.fmt(n)
  }
  const walletValue = w => App._walletValueTHB ? App._walletValueTHB(w) : Number(w?.balance || 0)

  App._esc = esc

  App._emptyState = function(icon, title, sub) {
    // Calm Minimal: the emoji maps to a 2.5D tile (spec §3 empty state).
    const key = MTIcons.keyForEmoji(icon) || (MTIcons.has(icon) ? icon : 'other')
    return `<div class="cm-empty">${MTIcons.tile(key, { size: 'xl' })}<b>${esc(title)}</b>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`
  }

  // ── Calm Minimal shell chrome ─────────────────────────────────────────
  // Sub-screens and sheets still build their headers with text arrows; while
  // the flag is on, the plain ← / ✕ / × buttons become line glyphs (with a
  // label) without touching the 100+ call sites. Runs after each render of
  // #sub-screen or an open sheet.
  const CALM_CHROME_GLYPHS = { '←': ['chevL', 'กลับ'], '✕': ['x', 'ปิด'], '×': ['x', 'ปิด'] }
  App._applyCalmChrome = function (root = document) {
    root.querySelectorAll?.('.sub-header .btn-icon, .sheet-header .btn-icon').forEach(btn => {
      if (btn.dataset.cmChrome) return
      const glyph = CALM_CHROME_GLYPHS[btn.textContent.trim()]
      if (!glyph || btn.children.length) return
      btn.dataset.cmChrome = '1'
      btn.innerHTML = MTIcons.glyph(glyph[0], glyph[0] === 'x' ? 18 : 22)
      if (!btn.getAttribute('aria-label')) btn.setAttribute('aria-label', glyph[1])
    })
  }
  let _calmChromeQueued = false
  const queueCalmChrome = () => {
    if (_calmChromeQueued) return
    _calmChromeQueued = true
    requestAnimationFrame(() => {
      _calmChromeQueued = false
      App._applyCalmChrome(document.getElementById('sub-screen') || document)
      document.querySelectorAll('.overlay.open').forEach(el => App._applyCalmChrome(el))
      App._syncSubHeader()
    })
  }
  try {
    new MutationObserver(records => {
      for (const rec of records) {
        const t = rec.target
        if (t.nodeType === 1 && (t.id === 'sub-screen' || t.closest?.('#sub-screen, .overlay'))) { queueCalmChrome(); return }
        for (const n of rec.addedNodes) if (n.nodeType === 1 && n.classList?.contains('overlay')) { queueCalmChrome(); return }
      }
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  } catch (_) {}

  // Sub-screen header (spec §2.2): --bg while at the top, --surface + 1px
  // line once its .sub-scroll has scrolled. Scroll events don't bubble, so
  // one capture listener on #sub-screen covers every sub-screen.
  App._syncSubHeader = function () {
    const ss = document.getElementById('sub-screen')
    const header = ss?.querySelector('.sub-header')
    if (!header) return
    const sc = ss.querySelector('.sub-scroll')
    header.classList.toggle('is-scrolled', Boolean(sc && sc.scrollTop > 2))
  }
  document.getElementById('sub-screen')?.addEventListener('scroll', e => {
    if (e.target?.classList?.contains('sub-scroll')) App._syncSubHeader()
  }, { capture: true, passive: true })

  // Header B (spec §2.2): a route page's large title (.cm-title) scrolls with
  // the content; once it slides under the top, a compact bar fades in with
  // the title and the screen's key figure. Call from the page's renderer;
  // `figure` may be a function so the bar always shows the current value.
  // Progress ring (spec §6.1 Animated Circular Progress). `key` makes the arc
  // draw only the first time that ring shows; later renders sit still.
  // Without motion_v2.js the same slot shows the percentage as text.
  App._cmRing = function (pct, opts = {}) {
    const M = window.MTMotion
    if (!M) return `<span class="cm-num cm-ring-fallback">${MTSafeRender.escapeHtml(opts.label ?? `${Math.round(Number(pct) || 0)}%`)}</span>`
    const animate = opts.animate === false ? false : opts.key ? M.firstTime(`ring:${opts.key}`) : true
    return M.ringHtml(pct, { ...opts, animate })
  }

  App._headerB = function (pageId, { title = '', figure = '' } = {}) {
    const page = document.getElementById(pageId)
    const scroller = page?.querySelector(':scope > .page-scroll')
    if (!scroller) return
    let bar = page.querySelector(':scope > .cm-collapsed-bar')
    if (!bar) {
      bar = document.createElement('div')
      bar.className = 'cm-collapsed-bar'
      bar.setAttribute('aria-hidden', 'true')
      // Progressive blur under the bar (spec §6.1): rows soften as they pass under it.
      bar.innerHTML = `<div class="cm-collapsed-inner"><b class="cm-collapsed-title"></b><span class="cm-collapsed-figure cm-num"></span>${window.MTMotion ? MTMotion.pblurHtml('top') : ''}</div>`
      bar.firstElementChild.addEventListener('click', () => {
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
        scroller.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
      })
      page.insertBefore(bar, page.firstChild)
    }
    bar._cmHeaderB = { title, figure }
    if (!scroller._cmHeaderB) {
      scroller._cmHeaderB = true
      let queued = false
      scroller.addEventListener('scroll', () => {
        if (queued) return
        queued = true
        requestAnimationFrame(() => { queued = false; App._syncHeaderB(pageId) })
      }, { passive: true })
    }
    App._syncHeaderB(pageId)
  }
  App._syncHeaderB = function (pageId) {
    const page = document.getElementById(pageId)
    const bar = page?.querySelector(':scope > .cm-collapsed-bar')
    const scroller = page?.querySelector(':scope > .page-scroll')
    if (!bar || !scroller || !bar._cmHeaderB) return
    const { title, figure } = bar._cmHeaderB
    const inner = bar.firstElementChild
    const big = scroller.querySelector('.cm-title')
    // Collapse only after the person scrolls the large title away. The bar
    // (safe area + 52px) is taller than the space above the title, so at rest
    // the title already sits inside the bar's box; comparing the two alone
    // collapsed the header at scrollTop 0 on notched iPhones. Needed scroll =
    // the larger of "title fully under the bar" and the title's own height.
    let collapsed = false
    if (big && big.offsetParent) {
      const underBar = big.getBoundingClientRect().bottom + scroller.scrollTop - inner.getBoundingClientRect().bottom
      collapsed = scroller.scrollTop > 0 && scroller.scrollTop >= Math.max(big.offsetHeight, underBar)
    } else {
      collapsed = scroller.scrollTop > 48
    }
    if (collapsed) {
      let value = ''
      try { value = typeof figure === 'function' ? figure() : figure } catch (_) {}
      inner.querySelector('.cm-collapsed-title').textContent = title
      const fig = inner.querySelector('.cm-collapsed-figure')
      fig.textContent = value || ''
      fig.hidden = !value
    }
    bar.classList.toggle('is-collapsed', collapsed)
  }

  App._toggleTxFlag = function(key) {
    S.tx[key] = !S.tx[key]
    if (key === 'isInstallment' && !S.tx[key]) S.tx.installmentMonths = ''
    if (key === 'isRecurring' && S.tx?.isRecurring) App._initRecurringLiteDefaults?.()
    App._renderAddTxDetail()
  }

  App.openEditTx = function(id) {
    const tx = S.transactions.find(t => t.id === id)
    if (!tx) return
    if (tx.installmentGroupId) {
      App.closeOverlay('overlay-tx-detail')
      App.openEditInstallmentGroup?.(tx.installmentGroupId)
      return
    }
    // Card payments have a second amount (the cash actually debited when a
    // discount/promotion is used). Route them through the dedicated form so
    // editing cannot silently discard that relationship.
    if (((tx.type === 'investment_buy' || tx.type === 'investment_sell') && App.openInvestTrade)) {
      App.closeOverlay('overlay-tx-detail')
      App.openInvestTrade(tx.walletId, tx.type === 'investment_sell' ? 'sell' : 'buy', { txId: tx.id })
      return
    }
    if (tx.type === 'cc_payment') {
      App.openCCPay(tx.toWalletId, tx.id)
      App.closeOverlay('overlay-tx-detail')
      return
    }
    S.txMode = 'edit'
    S.editingTxId = id
    S.tx = { step:'detail', type:tx.type, amount:String(tx.benefitBaseAmount || tx.amount), walletId:tx.walletId || '', toWalletId:tx.toWalletId || '', categoryId:tx.categoryId || '', merchant:tx.merchant || '', channel:tx.channel || '', note:tx.note || '', date:tx.date || getTODAY(), benefitDateOverride:tx.benefitDateOverride || '', isRecurring:!!tx.isRecurring, isInstallment:!!tx.isInstallment, installmentMonths:tx.installmentMonths || '', sharedExpense:App._sharedExpenseFromTx?.(tx) || { enabled:false, peopleCount:2, myShare:0, reimbursableAmount:0, status:'pending' }, splitBillId:tx.splitBillId || '', splitBillPaybackId:tx.splitBillPaybackId || '', splitBillOwnerPersonId:tx.splitBillOwnerPersonId || '', splitBillOwnerShare:Number(tx.ledgerAmount || 0), splitBillOwnerPaidAmount:Number(tx.amount || 0), reimbursesSharedExpenseTxId:tx.reimbursesSharedExpenseTxId || '', reimbursementSource:tx.reimbursementSource || '', incomeTreatment:tx.incomeTreatment || '', reimbursementSplitBillId:tx.reimbursementSplitBillId || '', fromSplitPersonId:tx.fromSplitPersonId || '', toSplitPersonId:tx.toSplitPersonId || '', rewardRuleIds:Array.isArray(tx.rewardRuleIds)?tx.rewardRuleIds:[], rewardRulesTouched:tx.rewardRulesTouched === true, txSuggestedFields:{}, rewardEstimate:tx.rewardEstimate || null, rewardIncludePoints:tx.rewardIncludePoints !== false, rewardIncludeCashback:tx.rewardIncludeCashback !== false }
    App.closeOverlay('overlay-tx-detail')
    App._renderAddTxDetail()
    App.openOverlay('overlay-add-tx')
  }

  App.openDuplicateTx = function(id) {
    const tx = S.transactions.find(t => t.id === id)
    if (!tx) return
    if (tx.type === 'cc_payment' && App.openCCPay) {
      App.closeOverlay('overlay-tx-detail')
      App.openCCPay(tx.toWalletId)
      return
    }
    if (tx.type === 'bnpl_payment') {
      toast('รายการจ่ายค่างวด BNPL ไม่สามารถทำซ้ำได้ กรุณาจ่ายผ่านหน้าแผน BNPL', 'info')
      return
    }
    if (((tx.type === 'investment_buy' || tx.type === 'investment_sell') && App.openInvestTrade)) {
      App.closeOverlay('overlay-tx-detail')
      App.openInvestTrade(tx.walletId, tx.type === 'investment_sell' ? 'sell' : 'buy', { copyFrom: tx.id })
      return
    }
    S.txMode = 'duplicate'
    S.editingTxId = null
    S.tx = { step:'amount', type:tx.type, amount:String(tx.benefitBaseAmount || tx.amount), calcOp:'', calcLeft:'', walletId:tx.walletId || '', toWalletId:tx.toWalletId || '', categoryId:tx.categoryId || '', merchant:tx.merchant || '', channel:tx.channel || '', note:tx.note || '', date:getTODAY(), benefitDateOverride:'', isRecurring:!!tx.isRecurring, isInstallment:!!tx.isInstallment, installmentMonths:tx.installmentMonths || '', sharedExpense:App._sharedExpenseFromTx?.(tx) || { enabled:false, peopleCount:2, myShare:0, reimbursableAmount:0, status:'pending' }, splitBillId:'', splitBillOwnerPersonId:'', splitBillOwnerShare:0, splitBillOwnerPaidAmount:0, rewardRuleIds:Array.isArray(tx.rewardRuleIds)?tx.rewardRuleIds:[], rewardRulesTouched:false, txSuggestedFields:{}, rewardEstimate:tx.rewardEstimate || null, rewardIncludePoints:tx.rewardIncludePoints !== false, rewardIncludeCashback:tx.rewardIncludeCashback !== false }
    App.closeOverlay('overlay-tx-detail')
    App._renderAddTxAmount()
    App.openOverlay('overlay-add-tx')
    toast('คัดลอกแล้ว แก้รายละเอียดก่อนบันทึกได้', 'info')
  }

  // P1-20: the three things people come to a wallet to do.
  function walletQuickActions(w) {
    const I = window.MTIcons
    const arg = MTSafeRender.jsArg(w.id)
    const canTransfer = ['bank', 'cash', 'ewallet', 'saving'].includes(String(w.type || '').toLowerCase())
    const btn = (icon, label, run) => `<button type="button" class="cm-btn ghost wallet-quick-btn" onclick="${run}">${I.glyph(icon, 18)}<span>${label}</span></button>`
    return `<div class="wallet-detail-actions wallet-quick-actions" role="group" aria-label="ทำรายการกับกระเป๋านี้">
      ${btn('plus', 'เพิ่มรายการ', `App.openAddTxForWallet(${arg})`)}
      ${canTransfer ? btn('swap', 'โอน', `App.openAddTxForWallet(${arg}, 'transfer')`) : ''}
      ${btn('edit', 'ปรับยอด', `App.openBalanceReconcileScreen(${arg})`)}
    </div>`
  }

  // Add form that starts on this wallet (as the source of a transfer).
  App.openAddTxForWallet = function(walletId, type = 'expense') {
    App.openAddTx()
    if (!S.tx) return
    if (type !== 'expense' && typeof App._setTxType === 'function') App._setTxType(type)
    S.tx.walletId = walletId
    S.tx._walletManuallySet = true
    S.tx._walletAutoSet = false
    if (S.tx.type === 'transfer') {
      if (S.tx.toWalletId === walletId) S.tx.toWalletId = ''
      App._normalizeTransferDraft?.()
    }
    App._renderAddTxAmount?.()
  }

  App.openWalletDetail = function(id, animate = true) {
    const w = S.wallets.find(x => x.id === id)
    if (!w) return
    if (w.type === 'bnpl' && typeof BNPL !== 'undefined') {
      BNPL.ui.openPlanList(id)
      return
    }
    // A range picked on another wallet does not carry over (P2-9).
    if (S.walletDetailId !== id) { S.walletTxRange = 'all'; S.walletTxStart = ''; S.walletTxEnd = '' }
    S.walletDetailId = id
    S.walletTxRange ||= 'all'
    const tx = App._filterWalletTx ? App._filterWalletTx(id) : S.transactions.filter(t => t.walletId === id || t.toWalletId === id).sort((a,b) => (b.date || '').localeCompare(a.date || ''))
    const inv = isInvest(w)
    const unitPrice = inv ? App._investmentUnitPriceTHB(w) : 0
    const chips = [['all','ทั้งหมด'],['month','เดือนนี้'],['3m','3 เดือน'],['year','ปีนี้'],['custom','กำหนดเอง']].map(([k,l]) => `<button class="chip${S.walletTxRange === k ? ' active' : ''}" onclick="App.setWalletTxRange('${k}',${MTSafeRender.jsArg(id)})">${l}</button>`).join('')
    const custom = S.walletTxRange === 'custom' ? `<div class="wallet-filter-custom"><input class="form-input" type="date" id="wallet-filter-start" value="${esc(S.walletTxStart || '')}"><input class="form-input" type="date" id="wallet-filter-end" value="${esc(S.walletTxEnd || '')}"><button class="cm-btn sm" onclick="App.setWalletTxCustom(${MTSafeRender.jsArg(id)})" style="width:auto;min-width:60px">ดู</button></div>` : ''
    // Calm Minimal wallet detail (spec §4.5): ← name แก้ไข → balance → history.
    // Keeps .wallet-detail-screen / .wallet-detail-hero so the availability
    // block and the tx-row bindings still find their places.
    const I = window.MTIcons
    const value = walletValue(w)
    const color = App._walletDotColor ? App._walletDotColor(w) : ''
    const unit = w.type === 'gold' ? 'บาททอง' : (w.symbol || 'หน่วย')
    const tradeable = (w.type === 'gold' || w.type === 'fcd') && typeof App.openInvestTrade === 'function'
    const gp = w.type === 'gold' ? ((S.marketPrices || {}).thaiGold || (S.marketPrices || {}).auroraGold) : null
    const goldCard = w.type === 'gold'
      ? `<div class="cm-card wallet-gold-price"><div class="cm-stats"><div class="cm-stat"><span class="cm-stat-label">รับซื้อ</span><b>${gp?.jewelryBuy ? esc(Calc.fmt(gp.jewelryBuy)) : '-'}</b></div><div class="cm-stat"><span class="cm-stat-label">ขายออก</span><b>${gp?.jewelrySell ? esc(Calc.fmt(gp.jewelrySell)) : '-'}</b></div></div><div class="wallet-gold-price-foot"><span class="cm-caption">${gp?.fetchedAt ? `อัปเดต ${esc(new Date(gp.fetchedAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }))}` : 'ยังไม่ Sync ราคา'}</span><button type="button" class="cm-btn text sm" onclick="App.refreshMarketPrices()">อัปเดตราคา</button></div></div>`
      : ''
    const stats = inv
      ? `<div class="cm-stats wallet-detail-stats"><div class="cm-stat"><span class="cm-stat-label">จำนวน</span><b class="cm-num">${S.settings.hideMoney ? '*****' : `${Number(w.units || 0).toLocaleString('en-US', { maximumFractionDigits: 4 })} ${esc(unit)}`}</b></div><div class="cm-stat"><span class="cm-stat-label">ราคา/หน่วย</span><b class="cm-num">${unitPrice ? fmt(unitPrice) : 'ยังไม่ Sync'}</b></div></div>`
      : ''
    App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button><h2>${esc(w.name)}</h2><button type="button" class="cm-btn text sm wallet-detail-edit" onclick="App.openWalletForm(${MTSafeRender.jsArg(w.id)})">แก้ไข</button></div>
      <div class="sub-scroll wallet-detail-screen wallet-detail-calm" data-wallet-id="${esc(id)}">
        <div class="wallet-detail-hero">
          ${I.tile(I.iconFor(w, 'wallet'), { size: 'lg', dot: color })}
          <span class="cm-caption">${inv ? 'มูลค่าตามราคารับซื้อ' : 'ยอดคงเหลือ'}</span>
          <div class="cm-hero md${value < 0 ? ' cm-out' : ''}">${value < 0 && !S.settings.hideMoney ? '-' : ''}${fmt(Math.abs(value))}</div>
          <span class="cm-caption">${esc(App._walletTypeLabel ? App._walletTypeLabel(w.type) : w.type)}</span>
          ${stats}
        </div>
        ${tradeable ? `<div class="wallet-detail-actions"><button type="button" class="cm-btn" onclick="App.openInvestTrade(${MTSafeRender.jsArg(w.id)}, 'buy')">ซื้อ</button><button type="button" class="cm-btn ghost" onclick="App.openInvestTrade(${MTSafeRender.jsArg(w.id)}, 'sell')"${Number(w.units || 0) > 0 ? '' : ' disabled'}>ขาย</button></div>` : ''}
        ${!inv && !w.archived ? walletQuickActions(w) : ''}
        ${goldCard}
        <div class="cm-label"><span>ประวัติ</span><span>${tx.length} รายการ</span></div>
        <div class="chips wallet-detail-range" role="group" aria-label="ช่วงเวลา">${chips}</div>
        ${custom}
        <div class="cm-card wallet-detail-history"><div class="wallet-detail-history-inner">${tx.length ? tx.map(t => App._txRow(t, { showDate: true, inWalletId: id })).join('') : App._emptyState('clipboard', 'ไม่พบรายการ', 'ลองเปลี่ยนช่วงเวลา')}</div></div>
      </div>`, { animate })
    setTimeout(() => App._bindTxRows('sub-screen'), 0)
  }

  App._txDetailRowsHtml = function(tx) {
    // Calm Minimal (spec §4.2 detail): tile hero, no emoji in rows; same data.
    const cat = App._findCat(tx.categoryId)
    const wallet = S.wallets.find(w => w.id === tx.walletId)
    const toWal = S.wallets.find(w => w.id === tx.toWalletId)
    const r = App._rewardForTx ? App._rewardForTx(tx) : {points:0,cashback:0}
    const transferLine = tx.type === 'transfer' && wallet && toWal ? (`${wallet.name} → ${toWal.name}`) : ''
    const todayNow = getTODAY()
    const isScheduledFuture = tx.scheduled === true && String(tx.date || '') > todayNow
    const ccCashAmount = tx.type === 'cc_payment' ? (App.getCCPaymentCashAmount ? App.getCCPaymentCashAmount(tx) : Number(tx.cashAmount || tx.amount || 0)) : 0
    const ccDiscount = tx.type === 'cc_payment' ? Number(tx.discountAmount || 0) : 0
    const headerAmount = tx.type === 'cc_payment' ? ccCashAmount : tx.amount
    const shared = tx.type === 'expense' && tx.sharedExpense?.enabled ? (App._sharedExpenseFromTx?.(tx) || tx.sharedExpense) : null
    const receivable = tx.type === 'expense' ? (App.getSharedReceivableForTx?.(tx.id) || null) : null
    const sharedSettlement = receivable || (shared ? (App.getSharedExpenseSettlement?.(tx.id) || null) : null)
    const splitBillLink = tx.type === 'expense' && tx.splitBillId && App.getSplitBillLinkStateByTxId ? App.getSplitBillLinkStateByTxId(tx.id) : null
    const splitBillExpected = splitBillLink?.expected || null
    const reimbursementParent = tx.reimbursesSharedExpenseTxId ? (S.transactions || []).find(t => t.id === tx.reimbursesSharedExpenseTxId) : null
    const reimbursementParentTitle = reimbursementParent ? (reimbursementParent.merchant || reimbursementParent.note || 'บิลร่วม') : ''
    const splitBillRows = splitBillLink ? [
      `<div class="detail-row"><span class="detail-label">บิลหารที่เชื่อม</span><span class="detail-value">${esc(splitBillLink.billTitle || 'บิลร่วม')}</span></div>`,
      splitBillExpected ? `<div class="detail-row"><span class="detail-label">เราจ่ายจริง</span><span class="detail-value">${fmt(splitBillExpected.paidAmount || tx.amount)}</span></div>` : '',
      splitBillExpected ? `<div class="detail-row"><span class="detail-label">ส่วนของเรา</span><span class="detail-value">${fmt(splitBillExpected.shareAmount || tx.ledgerAmount || 0)}</span></div>` : '',
      splitBillExpected && Number(splitBillExpected.reimbursableAmount || 0) > 0 ? `<div class="detail-row"><span class="detail-label">เพื่อนค้างเรา</span><span class="detail-value" style="color:var(--income)">${fmt(splitBillExpected.reimbursableAmount)}</span></div>` : '',
      receivable && Number(receivable.received || 0) > 0 ? `<div class="detail-row"><span class="detail-label">รับคืนแล้ว</span><span class="detail-value" style="color:var(--income)">${fmt(receivable.received)}</span></div>` : '',
      receivable && Number(receivable.expectedReimbursement || 0) > 0 ? `<div class="detail-row"><span class="detail-label">คงเหลือรอรับคืน</span><span class="detail-value" style="color:${receivable.remaining > 0 ? 'var(--income)' : receivable.status === 'over_reimbursed' ? 'var(--warning,#f59e0b)' : 'var(--muted)'}">${fmt(receivable.remaining)}${receivable.status === 'over_reimbursed' ? ' · รับเกิน' : ''}</span></div>` : '',
      splitBillLink.status === 'mismatch' ? `<div class="detail-row" style="background:rgba(245,158,11,.10);border-radius:8px;padding:8px 12px;margin:6px 0"><span class="detail-label" style="color:var(--warning,#f59e0b)">สถานะ</span><span class="detail-value" style="color:var(--warning,#f59e0b)">${esc(splitBillLink.message || 'ข้อมูลหารบิลกับรายการจ่ายยังไม่ตรงกัน')}</span></div>` : '',
      splitBillLink.status === 'missing_bill' ? `<div class="detail-row" style="background:rgba(239,68,68,.08);border-radius:8px;padding:8px 12px;margin:6px 0"><span class="detail-label" style="color:var(--expense)">สถานะ</span><span class="detail-value" style="color:var(--expense)">${esc(splitBillLink.message || 'ไม่พบบิลหารที่เคยเชื่อมไว้')}</span></div>` : '',
      splitBillLink.billId && splitBillLink.status !== 'missing_bill' ? `<div class="detail-row"><span class="detail-label">เปิดหารบิล</span><span class="detail-value"><button type="button" class="cm-btn ghost sm" onclick="App.ensureFeatureAndCall('advanced','openSplitBillDetail',[${MTSafeRender.jsArg(splitBillLink.billId)}])">${splitBillLink.status === 'mismatch' ? 'อัปเดตจากบิล' : 'ดูรายละเอียด'}</button></span></div>` : '',
    ].filter(Boolean).join('') : ''
    const quickSharedRows = !splitBillLink && shared
      ? `<div class="detail-row"><span class="detail-label">จ่ายแทนทั้งหมด</span><span class="detail-value">${fmt(tx.amount)}</span></div><div class="detail-row"><span class="detail-label">นับเข้างบของเรา</span><span class="detail-value">${fmt(shared.myShare || 0)}</span></div><div class="detail-row"><span class="detail-label">รับคืนแล้ว</span><span class="detail-value" style="color:var(--income)">${fmt(sharedSettlement?.received || shared.reimbursedAmount || 0)}</span></div><div class="detail-row"><span class="detail-label">คงเหลือรอรับคืน</span><span class="detail-value" style="color:${(sharedSettlement?.remaining || shared.remainingReimbursableAmount || shared.reimbursableAmount || 0) > 0 ? 'var(--income)' : 'var(--muted)'}">${fmt(sharedSettlement?.remaining ?? shared.remainingReimbursableAmount ?? shared.reimbursableAmount ?? 0)}</span></div>`
      : ''
    const benefitDate = typeof App._resolveBenefitTxDate === 'function' ? App._resolveBenefitTxDate(tx) : String(tx.benefitDateOverride || tx.date || '').slice(0, 10)
    const benefitDateRow = tx.type === 'expense' && tx.benefitDateOverride && benefitDate && benefitDate !== String(tx.date || '').slice(0, 10)
      ? `<div class="detail-row"><span class="detail-label">วันที่นับสิทธิ์</span><span class="detail-value">${esc(Calc.labelDate(benefitDate))}</span></div>`
      : ''
    const merchantTitle = tx.type === 'transfer'
      ? 'โอนเงิน'
      : tx.type === 'cc_payment'
        ? 'ชำระบัตรเครดิต'
        : (tx.merchant || tx.note || cat?.label || App._txTypeLabel(tx.type))
    const heroMeta = [
      esc(Calc.labelDate(tx.date)),
      esc(App._txTypeLabel(tx.type)),
      cat ? `${esc(cat.label)}` : '',
      wallet ? `${esc(wallet.name)}` : '',
    ].filter(Boolean).join(' · ')
    const section = (title, rows) => rows.filter(Boolean).length
      ? `<section class="tx-detail-section"><h3>${esc(title)}</h3>${rows.filter(Boolean).join('')}</section>`
      : ''
    const detailRow = (label, value, cls = '') => value
      ? `<div class="detail-row ${cls}"><span class="detail-label">${esc(label)}</span><span class="detail-value">${value}</span></div>`
      : ''
    const rewardValue = (r.points || r.cashback)
      ? `${r.points ? '+' + esc(App.formatPointsWithEstimatedValue?.(tx.walletId, r.points) || (r.points.toLocaleString('en-US') + ' คะแนน')) : ''}${r.points && r.cashback ? ' · ' : ''}${r.cashback ? '+' + fmt(r.cashback) : ''}`
      : ''
    const summaryRows = [
      isScheduledFuture ? `<div class="tx-detail-alert neutral"><span>ตามแผน</span><strong>ยังไม่กระทบยอดกระเป๋า</strong></div>` : '',
      benefitDateRow,
      transferLine ? detailRow('รายการโอน', esc(transferLine), 'wrap') : '',
      tx.type === 'cc_payment' ? detailRow('ตัดยอดบัตร', fmt(tx.amount)) + detailRow('เงินที่จ่ายจริง', fmt(ccCashAmount)) : '',
      ccDiscount > 0 ? detailRow('ส่วนลดตอนชำระ', fmt(ccDiscount), 'positive') : '',
      cat ? detailRow('หมวดหมู่', `${esc(cat.label)}`) : '',
      wallet ? detailRow(tx.type === 'transfer' ? 'จากบัญชี' : 'กระเป๋าเงิน', `${esc(wallet.name)}`) : '',
      toWal ? detailRow(tx.type === 'transfer' ? 'ไปบัญชี' : 'ไปยัง', `${esc(toWal.name)}`) : '',
    ]
    const benefitRows = [
      tx.isInstallment ? detailRow('ผ่อนชำระ', `งวด ${esc(tx.installmentNo || 1)}/${esc(tx.installmentMonths || '?')}`) : '',
      rewardValue ? detailRow('สิทธิประโยชน์โดยประมาณ', rewardValue, 'wrap positive') : '',
      splitBillRows,
      quickSharedRows,
      reimbursementParent ? `<div class="detail-row wrap"><span class="detail-label">รับคืนจากบิล</span><span class="detail-value"><button type="button" class="cm-btn ghost sm" onclick="App.openTxDetail(${MTSafeRender.jsArg(reimbursementParent.id)})">${esc(reimbursementParentTitle)}</button></span></div>` : '',
      receivable && (receivable.remaining ?? 0) > 0 ? `<button class="cm-btn ghost tx-detail-inline-action" onclick="App.openSharedExpenseReimbursement(${MTSafeRender.jsArg(tx.id)})">บันทึกรับคืน ${fmt(receivable.remaining)}</button>` : '',
    ]
    const extraRows = [
      tx.type !== 'transfer' && tx.merchant ? detailRow('ร้านค้า / ที่มา', esc(tx.merchant), 'wrap') : '',
      tx.note ? detailRow('หมายเหตุ', esc(tx.note), 'wrap') : '',
      tx.isRecurring ? detailRow('รายการประจำ', 'เปิดใช้') : '',
      detailRow('ประเภท', esc(Calc.isCardCreditTx?.(tx) ? 'ลดหนี้บัตร (ไม่นับเป็นรายรับ)' : App._txTypeLabel(tx.type))),
    ]
    const I = window.MTIcons
    const v = App._txVisual ? App._txVisual(tx) : null
    const reimb = App.isReimbursementTx?.(tx)
    const fallback = reimb ? 'people' : ({ income: 'salary', transfer: 'transfer', cc_payment: 'card', bnpl_payment: 'installment', investment_buy: 'invest', investment_sell: 'invest' })[tx.type] || 'other'
    const key = (v?.merchant && I.keyForEmoji(v.merchant.emoji)) || (cat ? I.iconFor(cat, fallback) : fallback)
    const tone = isScheduledFuture ? '' : (reimb || tx.type === 'income') ? ' cm-in' : ['expense', 'cc_payment', 'bnpl_payment'].includes(tx.type) ? ' cm-out' : ''
    const calmBadges = [
      isScheduledFuture ? '<span class="cm-badge">ตามแผน</span>' : '',
      tx.isRecurring ? '<span class="cm-badge">ประจำ</span>' : '',
      tx.isInstallment ? `<span class="cm-badge primary">ผ่อน ${esc(tx.installmentNo || 1)}/${esc(tx.installmentMonths || '?')}</span>` : '',
      shared ? '<span class="cm-badge income">หาร/รับคืน</span>' : '',
    ].filter(Boolean).join('')
    return `<div class="tx-detail-layout tx-detail-calm">
      <section class="tx-detail-hero ${esc(tx.type)}">
        ${I.tile(key, { size: 'lg' })}
        <div class="tx-detail-title">${esc(merchantTitle)}</div>
        <div class="cm-hero md tx-detail-amount${tone}">${esc(signedFmt(headerAmount, tx.type).replace(/^-/, '\u2212'))}</div>
        <div class="tx-detail-meta">${heroMeta}</div>
        ${calmBadges ? `<div class="tx-detail-badges">${calmBadges}</div>` : ''}
      </section>
      ${tx.type === 'transfer' && wallet && toWal && window.MTMotion ? `<div class="tx-detail-flow">${MTMotion.flowHtml({ tile: I.tile(I.iconFor(wallet, 'wallet'), { size: 'sm' }), label: wallet.name }, { tile: I.tile(I.iconFor(toWal, 'wallet'), { size: 'sm' }), label: toWal.name }, '')}</div>` : ''}
      ${section('สรุป', summaryRows)}
      ${section('สิทธิประโยชน์และเงื่อนไข', benefitRows)}
      ${section('รายละเอียดเพิ่มเติม', extraRows)}
    </div>`
  }

  App._renderTxDetail = function() {
    const tx = S.transactions.find(t => t.id === S.selectedTxId)
    const box = document.getElementById('tx-detail-content')
    if (!tx || !box) return
    box.innerHTML = `<div class="tx-detail-scroll">${App._txDetailRowsHtml(tx)}${S.deleteConfirm ? (`<div class="tx-detail-danger cm-card"><p class="cm-caption">ลบรายการนี้? ยอดกระเป๋าจะคำนวณใหม่</p><button type="button" class="cm-btn danger" onclick="App.confirmDeleteTx()">ยืนยันการลบ</button><button type="button" class="cm-btn ghost" onclick="App._cancelDelete()">ยกเลิก</button></div>`) : ''}</div>
      ${`<div class="tx-detail-actions tx-detail-actions-calm">
        <button type="button" class="cm-btn" onclick="App.openEditTx(${MTSafeRender.jsArg(tx.id)})">${tx.installmentGroupId ? 'แก้ไขชุดผ่อน' : 'แก้ไขรายการ'}</button>
        <div class="tx-detail-actions-row"><button type="button" class="cm-btn ghost" onclick="App.openDuplicateTx(${MTSafeRender.jsArg(tx.id)})">ทำซ้ำ</button>${S.deleteConfirm ? '' : `<button type="button" class="cm-btn danger-soft tx-detail-delete" onclick="App.deleteTx()">ลบรายการ</button>`}</div>
        <button type="button" class="tx-detail-more" aria-expanded="true" aria-controls="tx-detail-content" onclick="App._toggleTxSheet?.()">${window.MTIcons.glyph('chevD', 18)}<span>ย่อ</span></button>
      </div>`}`
    // Animated Beam (spec §6.1): a transfer's beam runs once when its detail opens.
    const flow = box.querySelector('.tx-detail-flow .cm-flow')
    if (flow && App._txFlowPlayed !== tx.id) { App._txFlowPlayed = tx.id; window.MTMotion?.playFlow(flow) }
  }
})();

