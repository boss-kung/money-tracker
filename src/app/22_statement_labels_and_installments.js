/* ============================================================
   V4.2 UX fixes + installment group editing
   - transaction summary cards restored
   - iOS keyboard/select chrome guard
   - Thai statement labels/date formatting
   - reports AI advisor restored
   - installment group edit flow
   ============================================================ */
;(function(){
  const esc = MTSafeRender.escapeHtml
  const nowISO = () => new Date().toISOString()
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const today = () => getTODAY()
  const walletById = App.utils.walletById
  const catById = id => App._findCat?.(id) || null
  const isInvestWallet = w => ['gold','crypto','fcd'].includes(w?.type)
  const TH_MONTHS = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']

  function addMonths(dateStr, months) {
    const [y,m,d] = String(dateStr || today()).split('-').map(Number)
    const dt = new Date(y, (m || 1) - 1 + Number(months || 0), 1)
    const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate()
    return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(Math.min(d || 1, last)).padStart(2,'0')}`
  }

  function thaiDateShort(dateStr) {
    const [y,m,d] = String(dateStr || '').split('-').map(Number)
    if (!y || !m || !d) return esc(dateStr || '-')
    const yy = String((y + 543) % 100).padStart(2,'0')
    return `${d} ${TH_MONTHS[(m || 1) - 1] || ''} ${yy}`
  }

  const TX_LIST_PAGE_SIZE = 40

  function resetTxListWindow() {
    S.txListLimit = TX_LIST_PAGE_SIZE
  }

  function currentTxFilteredV42() {
    const q = String(S.txSearch || '').trim().toLowerCase()
    const amtMin = S.txAmtMin ? Number(S.txAmtMin) : null
    const amtMax = S.txAmtMax ? Number(S.txAmtMax) : null
    return (S.transactions || []).filter(t => {
      // A search looks through every month; the month picker is hidden while it runs.
      if (!q && S.txMonth !== 'all' && !String(t.date || '').startsWith(S.txMonth)) return false
      if (S.txType !== 'all' && t.type !== S.txType) return false
      if (S.txWalletFilter && t.walletId !== S.txWalletFilter && t.toWalletId !== S.txWalletFilter && t.cashWalletId !== S.txWalletFilter) return false
      if (S.txCategoryFilter && t.categoryId !== S.txCategoryFilter) return false
      if (amtMin !== null && Number(t.amount || 0) < amtMin) return false
      if (amtMax !== null && Number(t.amount || 0) > amtMax) return false
      if (!q) return true
      const c = catById(t.categoryId), w = walletById(t.walletId), to = walletById(t.toWalletId)
      return [t.merchant,t.note,c?.label,w?.name,to?.name,t.date,String(t.amount||''), App._txTypeLabel?.(t.type)].some(v => String(v||'').toLowerCase().includes(q))
    }).sort((a,b) => String(b.date || '').localeCompare(String(a.date || '')))
  }

  function txActiveFilterCount() {
    return [S.txType && S.txType !== 'all', S.txWalletFilter, S.txCategoryFilter, S.txAmtMin, S.txAmtMax].filter(Boolean).length
  }

  // ── Calm Minimal transactions page (spec §4.2) ─────────────────────────
  function isoLocal(dt) { return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}` }
  // Daily expense for the 14 days that end today (or at the end of a past month).
  function txDailyExpense14() {
    const todayIso = today()
    let end = todayIso
    if (S.txMonth && S.txMonth !== 'all' && !todayIso.startsWith(S.txMonth)) {
      const [y, m] = S.txMonth.split('-').map(Number)
      const last = isoLocal(new Date(y, m, 0))
      end = last < todayIso ? last : todayIso
    }
    const [ey, em, ed] = end.split('-').map(Number)
    const days = Array.from({ length: 14 }, (_, i) => isoLocal(new Date(ey, em - 1, ed - 13 + i)))
    const totals = Object.fromEntries(days.map(d => [d, 0]))
    ;(S.transactions || []).forEach(t => {
      if (t.type !== 'expense' || !(t.date in totals)) return
      if (t.scheduled === true && String(t.date) > todayIso) return
      totals[t.date] += Number(Calc.getExpenseLedgerAmount?.(t) ?? t.ledgerAmount ?? t.amount ?? 0)
    })
    return days.map(d => ({ date: d, amount: totals[d], today: d === todayIso }))
  }
  function txCalmChartHtml() {
    const rows = txDailyExpense14()
    const max = Math.max(...rows.map(r => r.amount), 0)
    const total = rows.reduce((sum, r) => sum + r.amount, 0)
    const hide = Boolean(S.settings?.hideMoney)
    const bars = rows.map(r => `<i class="${r.today ? 'is-today' : ''}${r.amount > 0 ? '' : ' is-zero'}" style="--h:${max > 0 ? Math.max(4, Math.round(r.amount / max * 100)) : 4}%"></i>`).join('')
    return `<div class="cm-card tx-chart"><div class="tx-chart-head"><span class="cm-caption">รายจ่าย 14 วัน</span><b class="cm-num">${money(total)}</b></div><div class="tx-chart-bars" role="img" aria-label="รายจ่ายรายวัน 14 วัน รวม ${hide ? 'ซ่อนยอด' : esc(money(total))}">${bars}</div><div class="tx-chart-axis"><span>${esc(thaiDateShort(rows[0].date))}</span><span>${esc(thaiDateShort(rows[rows.length - 1].date))}</span></div></div>`
  }
  function txCalmStaticHtml(months) {
    const walletOpts = `<option value="">ทุกกระเป๋า</option>` + (S.wallets || []).map(w => `<option value="${esc(w.id)}"${S.txWalletFilter===w.id?' selected':''}>${esc(w.name)}</option>`).join('')
    const catOpts = `<option value="">ทุกหมวด</option>` + [...(S.categories.expense || []), ...(S.categories.income || [])].map(c => `<option value="${esc(c.id)}"${S.txCategoryFilter===c.id?' selected':''}>${esc(c.label)}</option>`).join('')
    const seg = [['all','ทั้งหมด'],['income','รายรับ'],['expense','รายจ่าย']].map(([v,l]) => `<button type="button" aria-pressed="${S.txType===v}" onclick="App.setTxType('${v}')">${l}</button>`).join('')
    const moreTypes = [['all','ทุกประเภท'],['transfer','โอน'],['cc_payment','ชำระบัตร']].map(([v,l]) => `<button type="button" aria-pressed="${S.txType===v}" onclick="App.setTxType('${v}')">${l}</button>`).join('')
    const monthSeg = [['all','ทุกเดือน'], ...months.map(m => [m, Calc.monthLabel(m)])].map(([m,l]) => `<button type="button" aria-pressed="${S.txMonth===m}" onclick="App.setTxMonth('${m}')">${esc(l)}</button>`).join('')
    return `<div class="tx-list-static-head tx-calm-static">
      <div class="cm-stats tx-calm-totals"><div class="cm-stat"><span class="cm-stat-label">รายรับ</span><b class="cm-num cm-in" id="tx-income-total">${money(0)}</b></div><div class="cm-stat"><span class="cm-stat-label">รายจ่าย</span><b class="cm-num cm-out" id="tx-expense-total">${money(0)}</b></div></div>
      ${txCalmChartHtml()}
      <div class="cm-seg scroll tx-month-seg" id="tx-month-chips" role="group" aria-label="เดือน">${monthSeg}</div>
      <div class="cm-seg tx-type-seg" role="group" aria-label="ประเภทรายการ">${seg}</div>
      <div id="tx-filter-panel" class="tx-filter-panel cm-card${S.txFilterOpen ? ' open' : ''}">
        <div class="cm-seg scroll" id="tx-type-chips" role="group" aria-label="ประเภทอื่น">${moreTypes}</div>
        <div class="tx-filter-grid"><select class="form-input" aria-label="กระเป๋า" onchange="App.setTxWalletFilter(this.value)">${walletOpts}</select><select class="form-input" aria-label="หมวด" onchange="App.setTxCategoryFilter(this.value)">${catOpts}</select></div>
        <div class="tx-filter-grid"><input class="form-input" type="number" inputmode="numeric" aria-label="ยอดต่ำสุด" placeholder="฿ ต่ำสุด" value="${esc(S.txAmtMin || '')}" oninput="App.setTxAmountFilter('min', this.value)"><input class="form-input" type="number" inputmode="numeric" aria-label="ยอดสูงสุด" placeholder="฿ สูงสุด" value="${esc(S.txAmtMax || '')}" oninput="App.setTxAmountFilter('max', this.value)"></div>
        <button type="button" class="cm-btn ghost sm" onclick="App.clearTxFilters()">ล้างตัวกรอง</button>
      </div>
      <p class="cm-caption tx-calm-count" id="tx-compact-summary" aria-live="polite">กำลังคำนวณ...</p>
    </div>`
  }

  function txStaticControlsHtml(months) {
    return txCalmStaticHtml(months)
  }

  function updateTxFilterToggleLabel() {
    const btn = document.querySelector('#page-transactions .tx-filter-toggle')
    if (!btn) return
    const count = txActiveFilterCount()
    if (btn.classList.contains('tx-head-btn')) {
      const badge = btn.querySelector('.tx-filter-count')
      if (badge) { badge.textContent = count ? String(count) : ''; badge.hidden = !count }
      btn.setAttribute('aria-label', `ตัวกรอง${count ? ` ${count} รายการ` : ''}`)
      return
    }
    btn.textContent = `ตัวกรอง${count ? ` (${count})` : ''}`
  }

  // 1) Restore compact 2-column income/expense summary cards in Transactions.
  App.renderTransactions = function() {
    const header = document.querySelector('#page-transactions .page-header')
    if (!header) return
    const activeCount = txActiveFilterCount()
    const I = window.MTIcons
    // Seek search (spec §4.2): a round button beside the filter grows into the field over the title.
    const seeking = Boolean(S.txSeekOpen || S.txSearch)
    header.innerHTML = `<div class="tx-calm-head"><div class="tx-title-row"><div class="tx-calm-titlebar tx-seek${seeking ? ' is-open' : ''}"><h1 class="cm-title">รายการ</h1>
        <div class="search-field-wrap cm-search tx-compact-search"><button type="button" class="tx-seek-btn" aria-label="ค้นหารายการ" aria-expanded="${seeking}" aria-controls="tx-search" onclick="App.openTxSeek()">${I.glyph('search', 20)}</button><input class="cm-input" id="tx-search" type="search" autocomplete="off" enterkeyhint="search" placeholder="ค้นหารายการ ร้านค้า หมวด จำนวนเงิน" aria-label="ค้นหารายการ ร้านค้า หมวด จำนวนเงิน" value="${esc(S.txSearch || '')}"${seeking ? '' : ' tabindex="-1"'}><button type="button" class="search-clear-btn mt-search-clear" aria-label="ปิดการค้นหา"${seeking ? '' : ' hidden'}>${I.glyph('x', 18)}</button></div><button type="button" class="tx-head-btn tx-filter-toggle${S.txFilterOpen ? ' is-on' : ''}" aria-expanded="${Boolean(S.txFilterOpen)}" aria-label="ตัวกรอง${activeCount ? ` ${activeCount} รายการ` : ''}" onclick="App.toggleTxFilterPanel()">${I.glyph('filter', 20)}<span class="tx-filter-count"${activeCount ? '' : ' hidden'}>${activeCount || ''}</span></button></div>${App._avatarSlot()}</div></div>`
    const search = document.getElementById('tx-search')
    const searchClear = header.querySelector('.mt-search-clear')
    if (search) search.oninput = e => {
      S.txSearch = e.target.value
      resetTxListWindow()
      App.renderTransactionsList({ keepControls: true })
    }
    if (search) search.onkeydown = e => {
      if (e.key === 'Escape') { e.preventDefault(); App.closeTxSeek() }
      else if (e.key === 'Enter') search.blur()
    }
    if (searchClear) searchClear.onclick = () => App.closeTxSeek()
    App.renderTransactionsList()
  }

  function syncTxSeek(open) {
    const bar = document.querySelector('#page-transactions .tx-seek')
    if (!bar) return null
    bar.classList.toggle('is-open', open)
    const input = document.getElementById('tx-search')
    const btn = bar.querySelector('.tx-seek-btn')
    const close = bar.querySelector('.mt-search-clear')
    if (input) input.tabIndex = open ? 0 : -1
    if (btn) btn.setAttribute('aria-expanded', String(open))
    if (close) close.hidden = !open
    return { input, btn }
  }
  App.openTxSeek = function() {
    S.txSeekOpen = true
    const els = syncTxSeek(true)
    // Focus in the same tap so iOS raises the keyboard.
    els?.input?.focus({ preventScroll: true })
  }
  App.closeTxSeek = function() {
    S.txSeekOpen = false
    const had = Boolean(S.txSearch)
    S.txSearch = ''
    const els = syncTxSeek(false)
    if (els?.input) els.input.value = ''
    if (had) { resetTxListWindow(); App.renderTransactionsList({ keepControls: true }) }
    els?.btn?.focus({ preventScroll: true })
  }

  App.renderTransactionsList = function(opts = {}) {
    const months = Calc.getMonths(6)
    const filtered = currentTxFilteredV42()
    if (!Number.isFinite(Number(S.txListLimit)) || Number(S.txListLimit) < TX_LIST_PAGE_SIZE) resetTxListWindow()
    const expenseAmountForList = tx => tx.type === 'expense'
      ? Number(Calc.getExpenseLedgerAmount?.(tx) ?? tx.ledgerAmount ?? tx.amount ?? 0)
      : Number(tx.amount || 0)
    const income = filtered.filter(t => t.type === 'income' && !(Calc.isNonIncomeTx?.(t) || App.isReimbursementTx?.(t))).reduce((s,t) => s + Number(t.amount || 0), 0)
    const expense = filtered
      .filter(t => t.type === 'expense')
      .reduce((s,t) => s + expenseAmountForList(t), 0)
    updateTxFilterToggleLabel()
    const visibleFiltered = filtered.slice(0, S.txListLimit)
    const byDate = {}; visibleFiltered.forEach(t => { (byDate[t.date] ||= []).push(t) })
    const dates = Object.keys(byDate).sort((a,b) => b.localeCompare(a))
    let rowsHtml = dates.length ? '' : App._emptyState('clipboard','ไม่มีรายการ', S.txSearch ? 'ไม่พบผลการค้นหา' : 'ยังไม่มีรายการในช่วงนี้')
    dates.forEach(date => {
      const rows = byDate[date]
      const dayInc = rows.filter(t => t.type === 'income' && !(Calc.isNonIncomeTx?.(t) || App.isReimbursementTx?.(t))).reduce((s,t) => s + Number(t.amount || 0), 0)
      const dayExp = rows
        .filter(t => t.type === 'expense')
        .reduce((s,t) => s + expenseAmountForList(t), 0)
      const label = Calc.labelDate ? Calc.labelDate(date) : date
      const dayTotal = [dayInc ? `<b class="cm-in">+${money(dayInc)}</b>` : '', dayExp ? `<b class="cm-out">\u2212${money(dayExp)}</b>` : ''].join('')
      rowsHtml += `<div class="cm-label tx-date-header"><span>${esc(label)}</span><span class="tx-day-total cm-num">${dayTotal}</span></div><div class="cm-card tx-group-card">${rows.map(t => App._txRow(t)).join('')}</div>`
      return
    })
    if (visibleFiltered.length < filtered.length) {
      rowsHtml += `<div class="tx-load-more-wrap"><button type="button" class="${'cm-btn ghost'} tx-load-more" aria-controls="tx-list-content" aria-label="แสดงรายการเพิ่มเติม" onclick="App.loadMoreTransactions()">แสดงรายการเพิ่มเติม (${visibleFiltered.length}/${filtered.length})</button></div>`
    }
    const el = document.getElementById('tx-list-content')
    if (el) {
      const rowsEl = opts?.keepControls ? el.querySelector('#tx-list-rows') : null
      if (rowsEl) {
        rowsEl.innerHTML = rowsHtml
      } else {
        const saved = el.scrollTop
        el.innerHTML = txStaticControlsHtml(months) + `<div id="tx-list-rows">${rowsHtml}</div>`
        if (saved > 0) el.scrollTop = saved
      }
    }
    const query = String(S.txSearch || '').trim()
    document.getElementById('page-transactions')?.classList.toggle('is-seeking', Boolean(query))
    const summary = document.getElementById('tx-compact-summary')
    if (summary) summary.textContent = query ? `พบ ${filtered.length} รายการ สำหรับ “${query}”` : `${filtered.length} รายการ`
    const incEl = document.getElementById('tx-income-total'), expEl = document.getElementById('tx-expense-total')
    if (incEl) incEl.textContent = '+' + money(income)
    if (expEl) expEl.textContent = ('\u2212') + money(expense)
    App._bindTxRows?.('tx-list-content')
  }
  App.loadMoreTransactions = function() {
    const current = Number(S.txListLimit) || TX_LIST_PAGE_SIZE
    S.txListLimit = current + TX_LIST_PAGE_SIZE
    App.renderTransactionsList({ keepControls: true })
  }
  App.setTxWalletFilter = function(value) { S.txWalletFilter = value || ''; resetTxListWindow(); App.renderTransactionsList({ keepControls: true }) }
  App.setTxCategoryFilter = function(value) { S.txCategoryFilter = value || ''; resetTxListWindow(); App.renderTransactionsList({ keepControls: true }) }
  App.setTxAmountFilter = function(kind, value) {
    if (kind === 'min') S.txAmtMin = value || ''
    if (kind === 'max') S.txAmtMax = value || ''
    resetTxListWindow()
    App.renderTransactionsList({ keepControls: true })
  }
  App.setTxMonth = function(m) { S.txMonth = m; resetTxListWindow(); App.renderTransactions() }
  App.setTxType = function(t) { S.txType = t; resetTxListWindow(); App.renderTransactions() }

  // iOS keyboard/select guard: hide nav/FAB while form controls are active.
  function isFormControl(el) { return !!el && (el.matches?.('input:not([type="button"]):not([type="submit"]):not([type="reset"]), textarea, [contenteditable="true"]')) }
  function syncKeyboardClass(force) {
    const active = isFormControl(document.activeElement)
    const vv = window.visualViewport
    const keyboardByViewport = vv ? (window.innerHeight - vv.height > 120) : false
    document.body.classList.toggle('keyboard-open', force ?? (active || keyboardByViewport))
  }
  document.addEventListener('focusin', ev => { if (isFormControl(ev.target)) syncKeyboardClass(true) }, true)
  document.addEventListener('focusout', () => setTimeout(() => syncKeyboardClass(false), 180), true)
  window.visualViewport?.addEventListener('resize', () => syncKeyboardClass(), { passive:true })
  window.visualViewport?.addEventListener('scroll', () => syncKeyboardClass(), { passive:true })

  // Keep --app-height stable after keyboard class changes.
  const reassertStableAppHeight = () => {
    const standalone = !!(
      window.navigator?.standalone === true ||
      window.matchMedia?.('(display-mode: standalone)')?.matches
    )
    const h = Math.round(
      standalone
        ? Math.max(
            Math.round(window.innerHeight || document.documentElement.clientHeight || 0),
            Math.round(window.screen?.height || 0)
          )
        : (window.innerHeight || document.documentElement.clientHeight || 0)
    )
    if (h > 0) document.documentElement.style.setProperty('--app-height', `${h}px`)
  }
  document.addEventListener('focusin', ev => {
    if (isFormControl(ev.target)) requestAnimationFrame(reassertStableAppHeight)
  }, true)
  window.visualViewport?.addEventListener('resize', () => {
    if (document.body.classList.contains('keyboard-open')) requestAnimationFrame(reassertStableAppHeight)
  }, { passive:true })

  // ── Calm Minimal recurring (atlas "รายการประจำ") ─────────────────
  // Totals per month, then one row shape: tile · name · frequency · next date
  // · status badge, signed amount, and one action (บันทึก when due, else a
  // chevron). Everything else (ข้าม, เลื่อน, แก้ไข, หยุด, ลบ) is in the row menu.
  function recDateCalm(dateStr) {
    const [y, m, d] = String(dateStr || '').split('-').map(Number)
    if (!y || !m || !d) return esc(dateStr || '-')
    return `${d} ${TH_MONTHS[m - 1] || ''}${String(y) === today().slice(0, 4) ? '' : ` ${String((y + 543) % 100).padStart(2, '0')}`}`
  }

  function recFrequencyCalm(r) {
    const monthly = r.recurrenceType === 'monthly' || r.recurringDayOfMonth || r.durationMonths || r.totalOccurrences
    if (monthly) return `ทุกเดือน วันที่ ${Number(r.recurringDayOfMonth || String(r.startDate || r.nextDueDate || '').slice(-2)) || 1}`
    const days = Math.max(1, Number(r.everyDays || 30) || 30)
    return days === 7 ? 'ทุกสัปดาห์' : `ทุก ${days} วัน`
  }

  // Normalises any frequency to one month so the two totals can be compared.
  function recPerMonth(r) {
    const monthly = r.recurrenceType === 'monthly' || r.recurringDayOfMonth || r.durationMonths || r.totalOccurrences
    const amount = Number(r.amount || 0)
    return monthly ? amount : amount * (365 / 12) / Math.max(1, Number(r.everyDays || 30) || 30)
  }

  function recStatusCalm(r) {
    if (r.paused) return r.completedAt ? { badge: 'ครบแล้ว', tone: '' } : { badge: 'หยุดชั่วคราว', tone: '' }
    const due = r.nextDueDate || today()
    const late = Math.round((new Date(`${today()}T00:00:00`) - new Date(`${due}T00:00:00`)) / 86400000)
    if (late > 0) return { badge: `เลยกำหนด ${late} วัน`, tone: 'expense', due: true }
    if (late === 0) return { badge: 'ถึงกำหนดวันนี้', tone: 'amber', due: true }
    return { badge: '', tone: '' }
  }

  function recRowCalm(r) {
    const I = window.MTIcons
    const st = recStatusCalm(r)
    const income = r.type === 'income'
    const sub = `${recFrequencyCalm(r)}${r.paused ? '' : ` · ถัดไป ${recDateCalm(r.nextDueDate || today())}`}`
    const amount = S.settings?.hideMoney ? money(r.amount) : `${income ? '+' : '−'}${money(r.amount)}`
    const action = st.due
      ? `<button type="button" class="cm-btn sm rec-row-post" onclick="event.stopPropagation();App.postRecurringNow(${MTSafeRender.jsArg(r.id)})">บันทึก</button>`
      : `<span class="cm-chev">${I.glyph('chevR', 18)}</span>`
    return `<div class="cm-row rec-row${r.paused ? ' is-paused' : ''}" role="button" tabindex="0" data-recurring-id="${esc(r.id)}" aria-label="${esc(r.name || 'รายการประจำ')} ตัวเลือกเพิ่มเติม" onclick="App.openRecurringActions(${MTSafeRender.jsArg(r.id)})">
      ${I.tile(I.iconFor({ icon: r.icon }, 'recurring'))}
      <div class="cm-row-main"><div class="cm-row-title">${esc(r.name || 'ไม่ระบุชื่อ')}</div><div class="cm-row-sub">${esc(sub)}</div>${st.badge ? `<div class="cm-row-badges"><span class="cm-badge${st.tone ? ` ${st.tone}` : ''}">${esc(st.badge)}</span></div>` : ''}</div>
      <div class="bill-row-end${st.due ? '' : ' is-chev'}"><div class="cm-row-value${income ? ' cm-in' : ' cm-out'}">${amount}</div>${action}</div>
    </div>`
  }

  App.openRecurringScreen = function(animate = true) {
    const I = window.MTIcons
    const all = S.recurring || []
    // Active first (by next date), then paused, then completed.
    const rank = r => r.paused ? (r.completedAt ? 2 : 1) : 0
    const rows = all.slice().sort((a, b) => rank(a) - rank(b) || String(a.nextDueDate || '').localeCompare(String(b.nextDueDate || '')))
    const active = all.filter(r => !r.paused)
    const out = active.filter(r => r.type !== 'income').reduce((sum, r) => sum + recPerMonth(r), 0)
    const inc = active.filter(r => r.type === 'income').reduce((sum, r) => sum + recPerMonth(r), 0)
    const body = rows.length
      ? `<section class="rec-stats" aria-label="สรุปต่อเดือน">
          <div><span class="cm-caption">รายจ่ายประจำ/เดือน</span><b class="cm-num">${money(Math.round(out))}</b></div>
          <div><span class="cm-caption">รายรับประจำ/เดือน</span><b class="cm-num cm-in">${money(Math.round(inc))}</b></div>
        </section>
        <div class="cm-card rec-list">${rows.map(recRowCalm).join('')}</div>
        <p class="cm-caption rec-hint">แตะที่แถวเพื่อข้าม เลื่อน แก้ไข หรือหยุดชั่วคราว</p>`
      : `<div class="cm-empty">${I.tile('recurring', { size: 'xl' })}<b>ยังไม่มีรายการประจำ</b><p>เช่น ค่าเช่า Netflix หรือเงินเดือน แอปจะเตือนเมื่อถึงกำหนดและบันทึกให้ในแตะเดียว</p><button type="button" class="cm-btn sm" onclick="App.openRecurringForm()">${I.glyph('plus', 18)}เพิ่มรายการประจำ</button></div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>รายการประจำ</h2>
        <button type="button" class="btn-icon" aria-label="เพิ่มรายการประจำ" onclick="App.openRecurringForm()">${I.glyph('plus', 22)}</button>
      </div>
      <div class="sub-scroll rec-calm">${body}</div>`, { animate: animate !== false })
  }

  function openRecurringActionsCalm(r) {
    const st = recStatusCalm(r)
    const sub = `${money(r.amount)} · ${r.paused ? recFrequencyCalm(r) : `ถัดไป ${recDateCalm(r.nextDueDate || today())}`}`
    const actions = [
      r.paused ? null : { label: st.due ? 'บันทึกรอบนี้' : 'บันทึกรอบนี้ตอนนี้', icon: 'check', run: () => App.postRecurringNow(r.id) },
      r.paused ? null : { label: 'ข้ามรอบนี้', icon: 'chevR', run: () => App.skipRecurring(r.id) },
      r.paused ? null : { label: 'เลื่อน +7 วัน', icon: 'cal', run: () => App.snoozeRecurring(r.id, 7) },
      { label: 'แก้ไข', icon: 'edit', run: () => App.openRecurringForm(r.id) },
      { label: r.paused ? 'เริ่มใช้งานอีกครั้ง' : 'หยุดชั่วคราว', icon: 'clock', run: () => App.toggleRecurring(r.id) },
      { label: 'ลบ', icon: 'trash', tone: 'text danger', run: () => App.deleteRecurring(r.id) },
    ].filter(Boolean)
    App.openActionSheet({ title: r.name || 'รายการประจำ', sub, actions })
  }

  App.openRecurringActions = function(id) {
    const r = (S.recurring || []).find(x => x.id === id)
    if (!r) return
    return openRecurringActionsCalm(r)
  }

  // 6) Restore AI financial advisor card on the rolled-back Reports screen.

  // 8) Installment group edit flow.
  function installmentGroups() { return App.getInstallmentGroups?.() || [] }
  function groupById(groupId) { return installmentGroups().find(g => g.id === groupId) || null }
  function splitRows(g) {
    const rows = [...(g?.rows || [])].sort((a,b) => Number(a.installmentNo || 0) - Number(b.installmentNo || 0))
    return { rows, past: rows.filter(t => String(t.date || '') <= today()), future: rows.filter(t => String(t.date || '') > today()) }
  }
  // The row whose wallet/category/merchant/note are the plan's current ones:
  // the next unpaid installment, else the last one.
  function installmentCurrentRow(rows) {
    const sorted = [...(rows || [])].sort((a,b) => Number(a.installmentNo || 0) - Number(b.installmentNo || 0))
    return sorted.find(t => String(t.date || '') > today()) || sorted[sorted.length - 1] || {}
  }
  function distributeAmounts(total, count) {
    const n = Math.max(0, Number(count || 0))
    if (!n) return []
    const base = Math.floor((Number(total || 0) / n) * 100) / 100
    const list = []
    let allocated = 0
    for (let i = 0; i < n; i++) {
      const amt = i === n - 1 ? Math.round((Number(total || 0) - allocated) * 100) / 100 : base
      allocated += amt
      list.push(amt)
    }
    return list
  }

  // ── Calm Minimal edit sheet (atlas "แก้แผนผ่อน") ─────────────────
  // Same ieg-* ids as the legacy sheet, so saveInstallmentGroupEdit is
  // unchanged; the scope segmented control writes the hidden ieg-scope.
  // A live summary shows ต่องวด / รวมทั้งหมด / คงเหลือ as numbers change.

  App._installmentEditPreviewCalm = function() {
    const box = document.getElementById('ieg-preview')
    if (!box) return
    const total = Number(document.getElementById('ieg-total')?.value || 0)
    const months = Math.round(Number(document.getElementById('ieg-months')?.value || 0))
    const scope = document.getElementById('ieg-scope')?.value || 'future'
    const pastCount = Number(box.dataset.pastCount || 0)
    const paidKept = Number(box.dataset.paidKept || 0)
    const left = scope === 'future' ? Math.max(0, months - pastCount) : Math.max(0, months)
    const leftAmount = scope === 'future' ? Math.max(0, total - paidKept) : Math.max(0, total)
    const per = left > 0 ? leftAmount / left : 0
    const set = (key, text) => { const el = box.querySelector(`[data-k="${key}"]`); if (el) el.textContent = text }
    set('per', left > 0 ? money(Math.round(per * 100) / 100) : '-')
    set('total', money(total))
    set('left', `${money(Math.round(leftAmount * 100) / 100)} · ${left} งวด`)
  }

  App._installmentEditScopeCalm = function(btn, scope) {
    const input = document.getElementById('ieg-scope')
    if (input) input.value = scope
    btn?.parentElement?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'))
    const hint = document.getElementById('ieg-scope-hint')
    if (hint) hint.textContent = scope === 'all'
      ? 'แก้ทั้งชุด ยอดย้อนหลังในรายงานและกระเป๋าจะถูกคำนวณใหม่ด้วย'
      : 'งวดที่ผ่านไปแล้วคงเดิม แบ่งยอดที่เหลือให้งวดถัดไป'
    App._installmentEditPreviewCalm()
  }

  App._deleteInstallmentGroupCalm = function(groupId) {
    App.closeDynamicSheet('installment-edit-overlay')
    App.deleteInstallmentGroup(groupId)
  }

  function openEditInstallmentGroupCalm(g, groupId, cardId, rows, past, first, total, paidKept) {
    // "งวดที่เหลือ" leaves past rows' wallet as it was, so the next unpaid row
    // carries the plan's current wallet; pre-filling from installment 1 made a
    // saved change look lost. Every editable field comes from that row.
    const current = installmentCurrentRow(rows)
    const w = (S.wallets || []).find(x => x.id === current.walletId)
    const months = rows.length || first.installmentMonths || 2
    const walletOpts = (S.wallets || []).filter(x => !isInvestWallet(x)).map(x => `<option value="${esc(x.id)}"${current.walletId === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')
    const catOpts = (S.categories.expense || []).map(c => `<option value="${esc(c.id)}"${current.categoryId === c.id ? ' selected' : ''}>${esc(c.label)}</option>`).join('')
    const recalc = 'oninput="App._installmentEditPreviewCalm()"'
    const body = `<div class="inst-edit-calm">
      <p class="cm-caption inst-edit-sub">${esc([g.merchant || 'ผ่อนชำระ', w?.name].filter(Boolean).join(' · '))}</p>
      <div class="inst-pair">
        <div class="form-group"><label class="form-label" for="ieg-months">จำนวนงวด</label><input class="form-input" type="number" min="2" max="600" step="1" inputmode="numeric" id="ieg-months" value="${esc(months)}" ${recalc}></div>
        <div class="form-group"><span class="form-label">จ่ายแล้ว</span><div class="inst-readonly" aria-label="จ่ายแล้ว ${past.length} งวด"><b class="cm-num">${past.length}</b><span>งวด</span></div></div>
      </div>
      <div class="form-group"><label class="form-label" for="ieg-total">ยอดรวมทั้งชุด</label><div class="inst-suffix"><input class="form-input" type="number" min="0" step="0.01" inputmode="decimal" id="ieg-total" value="${esc(total)}" ${recalc}><span>บาท</span></div></div>
      <input type="hidden" id="ieg-scope" value="future">
      <div class="cm-seg inst-scope" role="group" aria-label="ขอบเขตการแก้ไข">
        <button type="button" aria-pressed="true" onclick="App._installmentEditScopeCalm(this, 'future')">งวดที่เหลือ</button>
        <button type="button" aria-pressed="false" onclick="App._installmentEditScopeCalm(this, 'all')">ทั้งชุด</button>
      </div>
      <p class="cm-hint inst-scope-hint" id="ieg-scope-hint">งวดที่ผ่านไปแล้วคงเดิม แบ่งยอดที่เหลือให้งวดถัดไป</p>
      <div class="inst-preview" id="ieg-preview" data-past-count="${past.length}" data-paid-kept="${esc(paidKept)}">
        <div class="inst-fact"><span>ต่องวด</span><b class="cm-num" data-k="per"></b></div>
        <div class="inst-fact"><span>รวมทั้งหมด</span><b class="cm-num" data-k="total"></b></div>
        <div class="inst-fact"><span>คงเหลือ</span><b class="cm-num" data-k="left"></b></div>
      </div>
      <div class="cm-label inst-more-label"><span>รายละเอียด</span></div>
      <div class="form-group"><label class="form-label" for="ieg-merchant">ชื่อร้านค้า / รายการ</label><input class="form-input" id="ieg-merchant" value="${esc(current.merchant || g.merchant || '')}"></div>
      <div class="inst-pair">
        <div class="form-group"><label class="form-label" for="ieg-start">วันที่งวดแรก</label><input class="form-input" type="date" id="ieg-start" value="${esc(rows[0]?.date || today())}"></div>
        <div class="form-group"><label class="form-label" for="ieg-wallet">บัตร / กระเป๋า</label><select class="form-input" id="ieg-wallet">${walletOpts}</select></div>
      </div>
      <div class="form-group"><label class="form-label" for="ieg-category">หมวดหมู่</label><select class="form-input" id="ieg-category">${catOpts}</select></div>
      <div class="form-group"><label class="form-label" for="ieg-note">หมายเหตุ</label><input class="form-input" id="ieg-note" value="${esc(current.note || '')}"></div>
      <div class="inst-edit-actions">
        <button type="button" class="cm-btn danger-soft" onclick="App._deleteInstallmentGroupCalm(${MTSafeRender.jsArg(groupId)})">ลบแผนผ่อน</button>
        <button type="button" class="cm-btn" onclick="App.saveInstallmentGroupEdit(${MTSafeRender.jsArg(groupId)},${MTSafeRender.jsArg(cardId)})">บันทึก</button>
      </div>
    </div>`
    App.openDynamicSheet('installment-edit-overlay', 'แก้แผนผ่อน', body)
    App._installmentEditPreviewCalm()
  }

  App.openEditInstallmentGroup = function(groupId, cardId = '') {
    const g = groupById(groupId)
    if (!g) { toast('ไม่พบชุดผ่อนนี้', 'error'); return }
    const { rows, past } = splitRows(g)
    const first = rows[0] || {}
    const total = Number(g.total || rows.reduce((s,t)=>s+Number(t.amount||0),0))
    const paidKept = past.reduce((s,t)=>s+Number(t.amount||0),0)
    return openEditInstallmentGroupCalm(g, groupId, cardId, rows, past, first, total, paidKept)
  }

  App.saveInstallmentGroupEdit = function(groupId, cardId = '') {
    const scope = document.getElementById('ieg-scope')?.value || 'future'
    const total = Number(document.getElementById('ieg-total')?.value || 0)
    const months = App._normalizeInstallmentCount(document.getElementById('ieg-months')?.value, 2)
    const startDate = document.getElementById('ieg-start')?.value || today()
    const walletId = document.getElementById('ieg-wallet')?.value || ''
    const categoryId = document.getElementById('ieg-category')?.value || ''
    const merchant = document.getElementById('ieg-merchant')?.value?.trim() || 'ผ่อนชำระ'
    const note = document.getElementById('ieg-note')?.value || ''
    const g = groupById(groupId)
    if (!g) { toast('ไม่พบชุดผ่อนนี้', 'error'); return }
    const firstRow = g.rows?.[0] || {}
    if (!(total > 0)) { App._showFieldError('ieg-total', 'ระบุยอดรวมมากกว่า 0'); return }
    if (months === null) { App._showFieldError('ieg-months', 'ระบุจำนวนงวดเป็นจำนวนเต็มตั้งแต่ 2 ถึง 600'); return }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) { App._showFieldError('ieg-start', 'ระบุวันที่งวดแรก'); return }
    if (!walletId) { App._showFieldError('ieg-wallet', 'เลือกกระเป๋า / บัตร'); return }
    if (!categoryId) { App._showFieldError('ieg-category', 'เลือกหมวดหมู่'); return }

    const apply = () => {
      const { past } = splitRows(groupById(groupId))
      const paidKept = past.reduce((s,t)=>s+Number(t.amount||0),0)
      let keep = []
      let count = months
      let amountPool = total
      let startOffset = 0
      if (scope === 'future') {
        if (months < past.length) { toast(`จำนวนงวดต้องไม่น้อยกว่างวดที่เกิดขึ้นแล้ว (${past.length} งวด)`, 'error'); return }
        if (total < paidKept - 0.01) { toast(`ยอดรวมใหม่ต้องไม่น้อยกว่ายอดที่เกิดขึ้นแล้ว ${money(paidKept)}`, 'error'); return }
        // Category, merchant and note label the whole plan, so they change on
        // past rows too; only money (amount, wallet, date) stays as it was.
        keep = past.map(t => ({ ...t, categoryId, merchant, note, installmentMonths:months, installmentTotalAmount:total }))
        count = months - past.length
        amountPool = Math.round((total - paidKept) * 100) / 100
        startOffset = past.length
        if (count === 0 && amountPool > 0.01) {
          toast(`จำนวนงวดใหม่ไม่พอรองรับเงินต้นคงเหลือ ${money(amountPool)} กรุณาเพิ่มจำนวนงวด`, 'error')
          return
        }
        // Past rows keep their wallet and dates in this scope. A change that
        // only those rows could carry would be dropped without a word.
        if (count === 0 && past.some(t => t.walletId !== walletId)) {
          App._showFieldError('ieg-wallet', 'ไม่มีงวดที่เหลือให้เปลี่ยนบัตร เลือก “ทั้งชุด” เพื่อเปลี่ยนทุกงวด')
          return
        }
        if (past.length && past[0].date && startDate !== past[0].date) {
          App._showFieldError('ieg-start', 'งวดแรกผ่านไปแล้ว เลือก “ทั้งชุด” เพื่อเปลี่ยนวันที่งวดแรก')
          return
        }
      }
      let futureBaseDate = addMonths(startDate, startOffset)
      if (scope === 'future') {
        let guard = 0
        while (futureBaseDate <= today() && guard < 120) { futureBaseDate = addMonths(futureBaseDate, 1); guard++ }
      }
      const amounts = distributeAmounts(amountPool, count)
      const sequenceBase = nextTransactionCreationSequence()
      const generated = amounts.map((amount, idx) => {
        const date = scope === 'future' ? addMonths(futureBaseDate, idx) : addMonths(startDate, startOffset + idx)
        const no = startOffset + idx + 1
        return {
          id:Calc.genId(), type:'expense', amount, walletId, categoryId, merchant, note, date,
          isInstallment:true, installmentGroupId:groupId, installmentNo:no,
          installmentMonths:months, installmentTotalAmount:total, scheduled:date > today(),
          createdAt:nowISO(), createdSequence:sequenceBase + idx,
          rewardRuleIds:Array.isArray(firstRow.rewardRuleIds) ? [...firstRow.rewardRuleIds] : [],
          rewardRulesTouched:firstRow.rewardRulesTouched === true,
          rewardIncludePoints:firstRow.rewardIncludePoints !== false,
          rewardIncludeCashback:firstRow.rewardIncludeCashback !== false,
        }
      })
      S.transactions = (S.transactions || []).filter(t => t.installmentGroupId !== groupId).concat(keep, generated)
      S.transactions.sort((a,b) => String(b.date || '').localeCompare(String(a.date || '')))
      App.refreshTransactionRewardEstimates?.()
      App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
      persist(); App.closeDynamicSheet('installment-edit-overlay'); App.openInstallmentCenter(cardId); toast('บันทึกแผนผ่อนแล้ว', 'success')
    }

    if (scope === 'all') {
      App.showConfirm({ title:'ยืนยันแก้ทั้งชุดผ่อน', danger:true, body:'การแก้ทั้งชุดจะคำนวณยอดย้อนหลังใหม่ รวมถึงงวดที่ผ่านไปแล้ว ต้องการดำเนินการต่อหรือไม่?', confirmLabel:'แก้ทั้งชุด', onConfirm:apply })
    } else apply()
  }

})();

