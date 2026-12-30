/* ============================================================
   Upcoming Bills / รายการรอจ่าย
   Manual future payables that reserve available cash only
   ============================================================ */
window.__mountUpcomingBillsFeature = function() {
  const esc = MTSafeRender.escapeHtml
  const jsArg = MTSafeRender.jsArg
  const today = () => getTODAY()
  const nowISO = () => new Date().toISOString()
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const round2 = n => Math.round((Number(n) || 0) * 100) / 100
  const spendableWalletTypes = new Set(['bank', 'cash', 'ewallet', 'saving'])
  window.__mtUpcomingBillsHydrated ||= false

  function ensureUpcomingBillsState() {
    if (!Array.isArray(S.upcomingBills)) S.upcomingBills = []
    S.upcomingBills = S.upcomingBills.map(normalizeUpcomingBill)
    S.upcomingBillsFilter ||= 'pending'
    return S.upcomingBills
  }

  function ensureUpcomingBillsStorageKey() {
    try {
      if (!window.__mtUpcomingBillsHydrated) return
      if (typeof localStorage === 'undefined' || typeof Storage?.save !== 'function' || typeof KEYS?.upcomingBills === 'undefined') return
      if (localStorage.getItem(KEYS.upcomingBills) !== null) return
      Storage.save(KEYS.upcomingBills, S.upcomingBills || [])
    } catch (_) {}
  }

  function persistUpcomingBillsKeyOnly() {
    try {
      ensureUpcomingBillsState()
      if (typeof Storage?.save !== 'function' || typeof KEYS?.upcomingBills === 'undefined') return false
      return Storage.save(KEYS.upcomingBills, S.upcomingBills || [])
    } catch (_) {
      return false
    }
  }

  function persistUpcomingPaymentKeys() {
    try {
      ensureUpcomingBillsState()
      const txSaved = typeof Storage?.save === 'function' && typeof KEYS?.transactions !== 'undefined'
        ? Storage.save(KEYS.transactions, S.transactions || [])
        : false
      const billsSaved = typeof Storage?.save === 'function' && typeof KEYS?.upcomingBills !== 'undefined'
        ? Storage.save(KEYS.upcomingBills, S.upcomingBills || [])
        : false
      return txSaved && billsSaved
    } catch (_) {
      return false
    }
  }

  function normalizeUpcomingBill(raw = {}) {
    const reminderDaysBefore = Array.isArray(raw.reminderDaysBefore)
      ? [...new Set(raw.reminderDaysBefore.map(v => Number(v)).filter(v => [1, 3, 7].includes(v)))].sort((a, b) => a - b)
      : []
    return {
      id: raw.id || `bill_${Calc.genId()}`,
      title: String(raw.title || '').trim(),
      amount: round2(Number(raw.amount || 0)),
      amountType: raw.amountType === 'estimated' ? 'estimated' : 'fixed',
      dueDate: String(raw.dueDate || today()),
      categoryId: raw.categoryId || null,
      walletId: raw.walletId || null,
      merchantId: raw.merchantId || null,
      merchant: String(raw.merchant || '').trim(),
      status: ['pending', 'paid', 'cancelled'].includes(raw.status) ? raw.status : 'pending',
      reminderDaysBefore,
      note: String(raw.note || '').trim(),
      source: raw.source || 'manual',
      createdAt: raw.createdAt || nowISO(),
      updatedAt: raw.updatedAt || raw.createdAt || nowISO(),
      paidAt: raw.paidAt || null,
      transactionId: raw.transactionId || null,
      // Partial payments (UX audit r257 P1-23): amount is what is still owed;
      // paidAmount is the running total paid and payments lists each one.
      paidAmount: round2(Math.max(0, Number(raw.paidAmount || 0))),
      payments: Array.isArray(raw.payments)
        ? raw.payments.filter(row => row && row.txId).map(row => ({ txId: String(row.txId), amount: round2(Number(row.amount || 0)), date: String(row.date || '') }))
        : [],
    }
  }

  function merchantNameToId(name = '') {
    const normalized = String(name || '').trim().toLowerCase()
    if (!normalized) return null
    return (S.merchants || []).find(m => String(m.name || '').trim().toLowerCase() === normalized)?.id || null
  }

  // Wallets a bill can be paid from. A hidden wallet is only offered while the
  // bill being edited still points at it.
  function upcomingWallets(selectedId = '') {
    const list = typeof Calc.getSpendableCashWallets === 'function'
      ? Calc.getSpendableCashWallets(S)
      : (S.wallets || []).filter(w => w && !w.hiddenFromWalletList && spendableWalletTypes.has(String(w.type || '').toLowerCase()))
    return list.filter(w => !w.archived || (selectedId && w.id === selectedId))
  }

  function upcomingCategories() {
    return S.categories?.expense || []
  }

  function walletById(id) {
    return (S.wallets || []).find(w => w.id === id) || null
  }

  function categoryById(id) {
    return (S.categories?.expense || []).find(c => c.id === id) || null
  }

  function getBillMerchantLabel(bill) {
    if (!bill) return ''
    if (bill.merchantId) {
      const merchant = (S.merchants || []).find(m => m.id === bill.merchantId)
      if (merchant?.name) return merchant.name
    }
    return String(bill.merchant || '').trim()
  }

  function daysDiff(dateStr, refDate = today()) {
    const [dy, dm, dd] = String(dateStr || '').split('-').map(Number)
    const [ry, rm, rd] = String(refDate || today()).split('-').map(Number)
    if (!dy || !dm || !dd || !ry || !rm || !rd) return 0
    const due = new Date(dy, dm - 1, dd)
    const ref = new Date(ry, rm - 1, rd)
    return Math.round((due - ref) / 86400000)
  }

  function formatThaiDate(dateStr) {
    return Calc.labelDate ? Calc.labelDate(dateStr) : dateStr
  }

  function getBillDueMeta(bill) {
    const diff = daysDiff(bill?.dueDate, today())
    if (bill?.status !== 'pending') {
      return { diff, kind: bill?.status || 'pending', label: bill?.status === 'paid' ? 'จ่ายแล้ว' : bill?.status === 'cancelled' ? 'ยกเลิกแล้ว' : '' }
    }
    if (diff < 0) return { diff, kind: 'overdue', label: `เลยกำหนด ${Math.abs(diff)} วัน` }
    if (diff === 0) return { diff, kind: 'today', label: 'ครบกำหนดวันนี้' }
    return { diff, kind: 'future', label: `เหลือ ${diff} วัน` }
  }

  function getPendingBillsSorted() {
    ensureUpcomingBillsState()
    const order = { overdue: 0, today: 1, future: 2, paid: 3, cancelled: 4 }
    return [...(S.upcomingBills || [])]
      .map(bill => ({ bill, meta: getBillDueMeta(bill) }))
      .sort((a, b) => {
        const ak = order[a.meta.kind] ?? 9
        const bk = order[b.meta.kind] ?? 9
        if (ak !== bk) return ak - bk
        if (a.meta.kind === 'overdue') return String(a.bill.dueDate || '').localeCompare(String(b.bill.dueDate || ''))
        if (a.meta.kind === 'paid' || a.meta.kind === 'cancelled') return String(b.bill.updatedAt || '').localeCompare(String(a.bill.updatedAt || ''))
        return String(a.bill.dueDate || '').localeCompare(String(b.bill.dueDate || ''))
      })
      .map(row => row.bill)
  }

  function getBillsForFilter(filter = 'pending') {
    const rows = getPendingBillsSorted()
    if (filter === 'all') return rows
    if (filter === 'overdue') return rows.filter(b => b.status === 'pending' && daysDiff(b.dueDate, today()) < 0)
    if (filter === 'paid') return rows.filter(b => b.status === 'paid')
    if (filter === 'cancelled') return rows.filter(b => b.status === 'cancelled')
    return rows.filter(b => b.status === 'pending')
  }

  function getUpcomingSummary() {
    const pending = typeof Calc.getPendingUpcomingBills === 'function' ? Calc.getPendingUpcomingBills(S) : (S.upcomingBills || []).filter(b => b.status === 'pending')
    const overdue = pending.filter(b => daysDiff(b.dueDate, today()) < 0)
    const dueSoon = pending.filter(b => {
      const diff = daysDiff(b.dueDate, today())
      return diff >= 0 && diff <= 7
    })
    return {
      pendingTotal: typeof Calc.getUpcomingReservedTotal === 'function' ? Calc.getUpcomingReservedTotal(S) : pending.reduce((sum, b) => sum + Number(b.amount || 0), 0),
      overdueCount: overdue.length,
      overdueTotal: overdue.reduce((sum, b) => sum + Number(b.amount || 0), 0),
      dueSoonCount: dueSoon.length,
      dueSoonTotal: dueSoon.reduce((sum, b) => sum + Number(b.amount || 0), 0),
      // Same figure as the home screen: cash minus card debt minus these bills.
      usableNet: Number(Calc.getUsableMoney(S.wallets, S).net || 0),
    }
  }

  function getUpcomingReminderAlerts(limit = 3) {
    const pending = getPendingBillsSorted().filter(bill => bill.status === 'pending')
    const rows = pending.filter(bill => {
      const diff = daysDiff(bill.dueDate, today())
      const reminders = Array.isArray(bill.reminderDaysBefore) ? bill.reminderDaysBefore : []
      return diff < 0 || diff === 0 || reminders.includes(diff)
    })
    return rows.slice(0, Math.max(1, Number(limit || 3)))
  }

  function openUpcomingDialog(title, body, actionsHtml, opts = {}) {
    App.closeUpcomingDialog?.()
    const el = document.createElement('div')
    el.id = 'upcoming-bill-overlay'
    el.className = `v23-confirm-overlay${opts.calm ? ' cm-dialog' : ''}`
    el.innerHTML = `<div class="v23-confirm-sheet upcoming-bill-dialog" role="dialog" aria-modal="true" aria-labelledby="upcoming-bill-dialog-title">
      ${opts.icon ? `<div class="cm-dialog-icon">${opts.icon}</div>` : ''}
      <div class="v23-confirm-title" id="upcoming-bill-dialog-title">${esc(title)}</div>
      <div class="v23-confirm-body upcoming-bill-dialog-body">${body}</div>
      <div class="v23-confirm-actions upcoming-bill-dialog-actions">${actionsHtml}</div>
    </div>`
    el.addEventListener('click', e => {
      if (e.target === el) App.closeUpcomingDialog()
    })
    document.body.appendChild(el)
  }

  App.closeUpcomingDialog = function() {
    document.getElementById('upcoming-bill-overlay')?.remove()
    if (document.getElementById('upcoming-pay-sheet')) App.closeDynamicSheet?.('upcoming-pay-sheet')
  }

  App._updateUpcomingBillDraft = function(field, value) {
    S.upcomingBillDraft ||= {}
    S.upcomingBillDraft[field] = value
  }

  // ── Calm Minimal bills (spec §3, atlas "บิลและรายการประจำ") ──────────
  // Under the `.ui-v2` flag the bills screen, form, pay sheet and reschedule
  // dialog draw cm- markup. Saving, paying and rescheduling still go through
  // the functions above and below, with the same element ids, so the ledger,
  // reserves and rollbacks are unchanged. Every row has one action (จ่าย);
  // the rest (เลื่อน / แก้ไข / ยกเลิก) sit in the row's tap menu.
  const BILL_FILTERS_CALM = [['pending', 'รอจ่าย'], ['overdue', 'เลยกำหนด'], ['paid', 'จ่ายแล้ว'], ['cancelled', 'ยกเลิก'], ['all', 'ทั้งหมด']]

  function billDueBadgeCalm(meta) {
    const tone = meta.kind === 'overdue' ? 'expense'
      : meta.kind === 'today' || (meta.kind === 'future' && meta.diff <= 3) ? 'amber'
        : meta.kind === 'paid' ? 'income' : ''
    const label = meta.kind === 'future' ? `อีก ${meta.diff} วัน` : meta.label
    return `<span class="cm-badge${tone ? ` ${tone}` : ''}">${esc(label)}</span>`
  }

  function billTileCalm(bill) {
    return window.MTIcons.tile(window.MTIcons.iconFor(categoryById(bill.categoryId) || {}, 'calendar'))
  }

  function billRowCalm(bill) {
    const I = window.MTIcons
    const meta = getBillDueMeta(bill)
    const wallet = walletById(bill.walletId)
    const sub = [getBillMerchantLabel(bill), wallet ? wallet.name : 'ยังไม่ระบุกระเป๋า', formatThaiDate(bill.dueDate)].filter(Boolean).join(' · ')
    const partial = bill.status === 'pending' && Number(bill.paidAmount || 0) > 0
      ? `<span class="cm-badge">จ่ายแล้ว ${esc(money(bill.paidAmount))}</span>` : ''
    const badges = `${billDueBadgeCalm(meta)}${bill.amountType === 'estimated' ? '<span class="cm-badge">ประมาณการ</span>' : ''}${partial}`
    const pay = bill.status === 'pending'
      ? `<button type="button" class="cm-btn sm bill-row-pay" onclick="event.stopPropagation();App.openUpcomingBillPayment(${jsArg(bill.id)})">จ่าย</button>`
      : ''
    return `<div class="cm-row bill-row${bill.status !== 'pending' ? ' is-done' : ''}" role="button" tabindex="0" data-bill-id="${esc(bill.id)}" aria-label="${esc(bill.title || 'บิล')} ตัวเลือกเพิ่มเติม" onclick="App.openUpcomingBillActions(${jsArg(bill.id)})">
      ${billTileCalm(bill)}
      <div class="cm-row-main"><div class="cm-row-title">${esc(bill.title || 'ไม่ระบุชื่อ')}</div><div class="cm-row-sub">${esc(sub)}</div><div class="cm-row-badges">${badges}</div></div>
      <div class="bill-row-end"><div class="cm-row-value">${money(bill.amount)}</div>${pay}</div>
    </div>`
  }

  function openBillsScreenCalm(filter, animate) {
    const I = window.MTIcons
    const rows = getBillsForFilter(filter)
    const summary = getUpcomingSummary()
    const pendingCount = getBillsForFilter('pending').length
    const overdueCount = getBillsForFilter('overdue').length
    const count = { pending: pendingCount, overdue: overdueCount }
    const seg = BILL_FILTERS_CALM.map(([key, label]) => `<button type="button" aria-pressed="${filter === key}" onclick="App.openUpcomingBillsScreen('${key}', false)">${label}${count[key] ? ` ${count[key]}` : ''}</button>`).join('')
    const empty = filter === 'pending'
      ? `<div class="cm-empty">${I.tile('calendar', { size: 'xl' })}<b>ไม่มีบิลรอจ่าย</b><p>เพิ่มบิลที่ต้องกันเงินไว้จ่าย แอปจะเตือนก่อนครบกำหนด</p><button type="button" class="cm-btn sm" onclick="App.openUpcomingBillForm()">${I.glyph('plus', 18)}เพิ่มบิล</button></div>`
      : `<div class="cm-empty">${I.tile('calendar', { size: 'lg' })}<b>ไม่มีรายการในตัวกรองนี้</b></div>`
    const list = rows.length
      ? `<div class="cm-card bills-list">${rows.map(billRowCalm).join('')}</div>${filter === 'pending' || filter === 'overdue' ? '<p class="cm-caption bills-hint">แตะที่แถวเพื่อเลื่อน แก้ไข หรือยกเลิก</p>' : ''}`
      : empty
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>รายการรอจ่าย</h2>
        <span class="bills-head-actions">
          <button type="button" class="btn-icon" aria-label="ปฏิทินบิล" onclick="App.openUpcomingScreen()">${I.glyph('cal', 22)}</button>
          <button type="button" class="btn-icon" aria-label="เพิ่มบิล" onclick="App.openUpcomingBillForm()">${I.glyph('plus', 22)}</button>
        </span>
      </div>
      <div class="sub-scroll bills-calm upcoming-bills-screen">
        <section class="bills-hero" aria-label="สรุปบิล">
          <span class="cm-caption">ต้องจ่ายอีก</span>
          <div class="cm-hero md">${money(summary.pendingTotal)}</div>
          <span class="cm-caption">เงินพร้อมใช้หลังกันบิล ${signedMoneyFmt(summary.usableNet)}${summary.overdueCount ? ` · <span class="cm-out">เลยกำหนด ${summary.overdueCount} รายการ</span>` : ''}</span>
        </section>
        <div class="cm-seg scroll bills-seg" role="group" aria-label="ตัวกรองบิล">${seg}</div>
        ${list}
      </div>`, { animate })
  }

  // Row tap menu: one bottom action sheet, closures instead of inline code.
  App.openActionSheet = function ({ title = '', sub = '', bodyHtml = '', actions = [] } = {}) {
    document.getElementById('mt-action-sheet')?.remove()
    const I = window.MTIcons
    const el = document.createElement('div')
    el.id = 'mt-action-sheet'
    el.className = 'v23-confirm-overlay cm-dialog cm-action-sheet'
    el.innerHTML = `<div class="v23-confirm-sheet" role="dialog" aria-modal="true" aria-labelledby="mt-action-sheet-title" tabindex="-1">
      <div class="cm-action-head"><div class="v23-confirm-title" id="mt-action-sheet-title">${esc(title)}</div>${sub ? `<div class="cm-caption">${esc(sub)}</div>` : ''}</div>
      ${bodyHtml}
      <div class="cm-action-list">${actions.map((a, i) => `<button type="button" class="cm-btn ${a.tone || 'ghost'}${a.sub ? ' has-sub' : ''}" data-action-index="${i}">${a.icon && I ? I.glyph(a.icon, 20) : ''}${a.sub ? `<span class="cm-action-text"><span>${esc(a.label)}</span><small>${esc(a.sub)}</small></span>` : esc(a.label)}</button>`).join('')}<button type="button" class="cm-btn text cm-action-close">ปิด</button></div>
    </div>`
    const close = () => el.remove()
    el.addEventListener('click', e => {
      if (e.target === el || e.target.closest('.cm-action-close')) return close()
      const btn = e.target.closest('[data-action-index]')
      if (!btn) return
      close()
      actions[Number(btn.dataset.actionIndex)]?.run?.()
    })
    el.addEventListener('keydown', e => { if (e.key === 'Escape') close() })
    document.body.appendChild(el)
    el.querySelector('.v23-confirm-sheet')?.focus?.({ preventScroll: true })
  }

  App.openUpcomingBillActions = function(billId) {
    const bill = (S.upcomingBills || []).find(b => b.id === billId)
    if (!bill) return
    const sub = `${money(bill.amount)} · ${bill.status === 'pending' ? `ครบกำหนด ${formatThaiDate(bill.dueDate)}` : getBillDueMeta(bill).label}`
    const actions = bill.status === 'pending'
      ? [
          { label: 'บันทึกการจ่าย', icon: 'check', run: () => App.openUpcomingBillPayment(bill.id) },
          { label: 'เลื่อนกำหนด', icon: 'cal', run: () => App.openUpcomingBillReschedule(bill.id) },
          { label: 'แก้ไข', icon: 'edit', run: () => App.openUpcomingBillForm(bill.id) },
          { label: 'ยกเลิกบิล', tone: 'text danger', run: () => App.cancelUpcomingBill(bill.id) },
        ]
      : [
          bill.transactionId && (S.transactions || []).some(t => t.id === bill.transactionId) && App.openTxDetailSub
            ? { label: 'ดูรายการที่บันทึก', icon: 'list', run: () => App.openTxDetailSub(bill.transactionId) } : null,
          { label: 'แก้ไข', icon: 'edit', run: () => App.openUpcomingBillForm(bill.id) },
        ].filter(Boolean)
    App.openActionSheet({ title: bill.title || 'บิล', sub, actions })
  }

  function billOptionsCalm(list, selected, emptyLabel) {
    return `<option value="">${esc(emptyLabel)}</option>${list.map(row => `<option value="${esc(row.id)}"${selected === row.id ? ' selected' : ''}>${esc(row.name || row.label || '')}</option>`).join('')}`
  }

  function openBillFormCalm(billId, existing, animate) {
    const I = window.MTIcons
    const d = S.upcomingBillDraft || {}
    const estimated = d.amountType === 'estimated'
    const reminders = new Set(d.reminderDaysBefore || [])
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.openUpcomingBillsScreen(${jsArg(S.upcomingBillsFilter || 'pending')})">${I.glyph('chevL', 22)}</button>
        <h2>${existing ? 'แก้ไขบิล' : 'เพิ่มบิล'}</h2>
        <button type="button" class="cm-btn sm" onclick="App.saveUpcomingBill(${jsArg(billId)})">บันทึก</button>
      </div>
      <div class="sub-scroll bill-form-calm">
        <div class="form-group"><label class="form-label" for="bill-f-title">ชื่อบิล</label><input class="form-input" id="bill-f-title" value="${esc(d.title || '')}" oninput="App._updateUpcomingBillDraft('title', this.value)" placeholder="เช่น ค่าไฟ" autocomplete="off"></div>
        <div class="form-group"><label class="form-label" for="bill-f-amount">จำนวนเงิน (฿)</label><input class="form-input" id="bill-f-amount" type="number" inputmode="decimal" value="${esc(d.amount || '')}" oninput="App._updateUpcomingBillDraft('amount', this.value)" placeholder="0"></div>
        <div class="cm-card bill-form-toggle-row"><span id="bill-f-est-label">ยอดไม่แน่นอน (ประมาณการ)</span><button type="button" class="cm-toggle" role="switch" aria-checked="${estimated}" aria-labelledby="bill-f-est-label" onclick="const on=this.getAttribute('aria-checked')!=='true';this.setAttribute('aria-checked',on);App._updateUpcomingBillDraft('amountType', on ? 'estimated' : 'fixed')"></button></div>
        <div class="form-group"><label class="form-label" for="bill-f-due">ครบกำหนด</label><input class="form-input" id="bill-f-due" type="date" value="${esc(d.dueDate || '')}" onchange="App._updateUpcomingBillDraft('dueDate', this.value)"></div>
        <div class="bill-form-pair">
          <div class="form-group"><label class="form-label" for="bill-f-wallet">จ่ายจาก</label><select class="form-input" id="bill-f-wallet" onchange="App._updateUpcomingBillDraft('walletId', this.value || null)">${billOptionsCalm(upcomingWallets(d.walletId), d.walletId, 'ยังไม่ระบุ')}</select></div>
          <div class="form-group"><label class="form-label" for="bill-f-cat">หมวด</label><select class="form-input" id="bill-f-cat" onchange="App._updateUpcomingBillDraft('categoryId', this.value || null)">${billOptionsCalm(upcomingCategories(), d.categoryId, 'ยังไม่ระบุ')}</select></div>
        </div>
        <div class="form-group"><label class="form-label" for="bill-f-merchant">ร้านค้า / ผู้รับชำระ</label><input class="form-input" id="bill-f-merchant" list="upcoming-merchant-list" value="${esc(d.merchant || '')}" oninput="App._updateUpcomingBillDraft('merchant', this.value)" placeholder="เช่น MEA, True Move H" autocomplete="off"><datalist id="upcoming-merchant-list">${(S.merchants || []).map(m => `<option value="${esc(m.name)}"></option>`).join('')}</datalist></div>
        <div class="form-group"><span class="form-label" id="bill-f-remind-label">เตือนล่วงหน้า</span><div class="cm-chips" role="group" aria-labelledby="bill-f-remind-label">${[1, 3, 7].map(day => `<button type="button" class="cm-chip" aria-pressed="${reminders.has(day)}" onclick="App._toggleBillReminderCalm(this, ${day})">${day} วัน</button>`).join('')}</div></div>
        <div class="form-group"><label class="form-label" for="bill-f-note">หมายเหตุ</label><textarea class="form-input" id="bill-f-note" rows="3" oninput="App._updateUpcomingBillDraft('note', this.value)" placeholder="ไม่บังคับ">${esc(d.note || '')}</textarea></div>
      </div>`, { animate })
  }

  // Toggles in place: re-rendering the form would drop focus and scroll.
  App._toggleBillReminderCalm = function(btn, day) {
    S.upcomingBillDraft ||= {}
    const set = new Set(S.upcomingBillDraft.reminderDaysBefore || [])
    if (set.has(day)) set.delete(day)
    else set.add(day)
    S.upcomingBillDraft.reminderDaysBefore = [...set].sort((a, b) => a - b)
    btn?.setAttribute('aria-pressed', set.has(day) ? 'true' : 'false')
  }

  function payDiffText(bill, amount) {
    const diff = round2(amount - Number(bill.amount || 0))
    if (!(amount > 0) || !diff) return ''
    if (diff < 0 && App._billPayPartialOn?.()) return `จ่ายบางส่วน · บิลยังค้าง ${money(Math.abs(diff))}`
    return `${bill.amountType === 'estimated' ? 'ต่างจากประมาณการ' : 'ต่างจากยอดบิล'} ${diff > 0 ? '+' : '−'}${money(Math.abs(diff))}`
  }

  App._syncBillPayCalm = function(billId) {
    const bill = (S.upcomingBills || []).find(b => b.id === billId)
    if (!bill) return
    const amount = round2(readNumberInput('upcoming-pay-amount', 0))
    const partialRow = document.getElementById('upcoming-pay-partial-row')
    if (partialRow) partialRow.hidden = !(amount > 0 && amount < Number(bill.amount || 0))
    const hint = document.getElementById('upcoming-pay-diff')
    if (hint) hint.textContent = payDiffText(bill, amount)
    const btn = document.getElementById('upcoming-pay-confirm')
    if (btn) {
      btn.textContent = amount > 0 ? `ยืนยันการจ่าย ${money(amount)}` : 'ยืนยันการจ่าย'
      btn.disabled = !(amount > 0)
    }
  }

  // Short pay sheet (P1-12): amount and wallet up front; date, merchant and
  // note fold into "รายละเอียดเพิ่ม". Category stays up front when the bill
  // has none, since an expense needs one.
  function openBillPaymentCalm(bill) {
    const I = window.MTIcons
    const payWallets = (S.wallets || []).filter(w => w && !w.hiddenFromWalletList && !w.archived && new Set(['bank', 'cash', 'ewallet', 'saving', 'credit']).has(String(w.type || '').toLowerCase()))
    const merchant = getBillMerchantLabel(bill)
    const categoryField = `<div class="form-group"><label class="form-label" for="upcoming-pay-category">หมวด</label><select class="form-input" id="upcoming-pay-category">${billOptionsCalm(upcomingCategories(), bill.categoryId, 'เลือกหมวดหมู่')}</select></div>`
    const needsCategory = !bill.categoryId
    App.openDynamicSheet('upcoming-pay-sheet', 'บันทึกการจ่าย', `<div class="bill-pay-calm">
        <p class="cm-caption bill-pay-for">${esc([bill.title, merchant].filter(Boolean).join(' · '))}</p>
        <div class="form-group"><label class="form-label" for="upcoming-pay-amount">จำนวนที่จ่ายจริง (฿)</label><input class="form-input" type="number" inputmode="decimal" id="upcoming-pay-amount" value="${esc(bill.amount)}" oninput="App._syncBillPayCalm(${jsArg(bill.id)})"><span class="cm-hint" id="upcoming-pay-diff" aria-live="polite"></span></div>
        <div class="form-group"><label class="form-label" for="upcoming-pay-wallet">จากกระเป๋า</label><select class="form-input" id="upcoming-pay-wallet">${billOptionsCalm(payWallets, bill.walletId, 'เลือกกระเป๋า')}</select></div>
        <div class="cm-card bill-form-toggle-row" id="upcoming-pay-partial-row" hidden><span id="upcoming-pay-partial-label">จ่ายบางส่วน (เก็บยอดที่เหลือไว้จ่ายต่อ)</span><button type="button" class="cm-toggle" role="switch" id="upcoming-pay-partial" aria-checked="${bill.amountType === 'estimated' ? 'false' : 'true'}" aria-labelledby="upcoming-pay-partial-label" onclick="this.setAttribute('aria-checked', this.getAttribute('aria-checked') !== 'true');App._syncBillPayCalm(${jsArg(bill.id)})"></button></div>
        ${needsCategory ? categoryField : ''}
        <details class="bill-pay-more">
          <summary class="cm-row"><span class="cm-row-main"><span class="cm-row-title">รายละเอียดเพิ่ม</span><span class="cm-row-sub">จ่ายวันนี้${needsCategory ? '' : ' · หมวด'} · ร้าน · หมายเหตุ</span></span><span class="cm-chev bill-pay-more-chev">${I.glyph('chevD', 18)}</span></summary>
          <div class="bill-pay-more-body">
            <div class="form-group"><label class="form-label" for="upcoming-pay-date">วันที่จ่าย</label><input class="form-input" type="date" id="upcoming-pay-date" value="${esc(today())}"></div>
            ${needsCategory ? '' : categoryField}
            <div class="form-group"><label class="form-label" for="upcoming-pay-merchant">ร้านค้า / ผู้รับชำระ</label><input class="form-input" list="upcoming-pay-merchants" id="upcoming-pay-merchant" value="${esc(merchant)}" placeholder="เช่น MEA" autocomplete="off"><datalist id="upcoming-pay-merchants">${(S.merchants || []).map(m => `<option value="${esc(m.name)}"></option>`).join('')}</datalist></div>
            <div class="form-group"><label class="form-label" for="upcoming-pay-note">หมายเหตุ</label><textarea class="form-input" id="upcoming-pay-note" rows="2" placeholder="ไม่บังคับ">${esc(bill.note || '')}</textarea></div>
          </div>
        </details>
        <button type="button" class="cm-btn bill-pay-confirm" id="upcoming-pay-confirm" onclick="App.confirmUpcomingBillPayment(${jsArg(bill.id)})">ยืนยันการจ่าย ${money(bill.amount)}</button>
      </div>`)
    App._syncBillPayCalm(bill.id)
  }

  App._billPayPartialOn = function() {
    const row = document.getElementById('upcoming-pay-partial-row')
    return !!row && !row.hidden && document.getElementById('upcoming-pay-partial')?.getAttribute('aria-checked') === 'true'
  }

  function shiftDate(dateStr, days) {
    const [y, m, d] = String(dateStr || today()).split('-').map(Number)
    const dt = new Date(y, (m || 1) - 1, d || 1)
    dt.setDate(dt.getDate() + days)
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
  }

  App._shiftBillRescheduleCalm = function(btn, base, days) {
    const input = document.getElementById('upcoming-reschedule-date')
    if (input) input.value = shiftDate(base, days)
    btn?.parentElement?.querySelectorAll('.cm-chip').forEach(chip => chip.setAttribute('aria-pressed', chip === btn ? 'true' : 'false'))
  }

  function openBillRescheduleCalm(bill) {
    const I = window.MTIcons
    // Shift from the later of the due date and today, so an overdue bill
    // moves into the future.
    const base = String(bill.dueDate || today()) < today() ? today() : String(bill.dueDate)
    const chips = [[1, '+1 วัน'], [3, '+3 วัน'], [7, '+1 สัปดาห์']]
      .map(([days, label]) => `<button type="button" class="cm-chip" aria-pressed="false" onclick="App._shiftBillRescheduleCalm(this, ${jsArg(base)}, ${days})">${label}</button>`).join('')
    openUpcomingDialog(
      `เลื่อน${bill.title || 'บิล'}`,
      `<div class="form-group"><label class="form-label" for="upcoming-reschedule-date">วันครบกำหนดใหม่</label><input class="form-input" type="date" id="upcoming-reschedule-date" value="${esc(bill.dueDate || today())}"></div>
       <div class="cm-chips bill-resched-chips">${chips}</div>`,
      `<button type="button" class="cm-btn v23-cancel-btn" onclick="App.closeUpcomingDialog()">ยกเลิก</button><button type="button" class="cm-btn v23-ok-btn" onclick="App.confirmUpcomingBillReschedule(${jsArg(bill.id)})">เลื่อน</button>`,
      { calm: true, icon: I.tile('calendar', { size: 'lg' }) }
    )
  }

  App.openUpcomingBillsScreen = function(filter = S.upcomingBillsFilter || 'pending', animate = true) {
    ensureUpcomingBillsState()
    S.upcomingBillsFilter = filter
    return openBillsScreenCalm(filter, animate)
  }

  App.openUpcomingBillForm = function(billId = '', preserveDraft = false, animate = true) {
    ensureUpcomingBillsState()
    S.editingUpcomingBillId = billId || ''
    const existing = billId ? (S.upcomingBills || []).find(b => b.id === billId) : null
    if (!preserveDraft) {
      S.upcomingBillDraft = existing
        ? { ...normalizeUpcomingBill(existing), merchant: getBillMerchantLabel(existing) }
        : {
            title: '',
            amount: '',
            amountType: 'fixed',
            dueDate: today(),
            walletId: null,
            categoryId: null,
            merchantId: null,
            merchant: '',
            reminderDaysBefore: [1, 3, 7],
            note: '',
          }
    }
    return openBillFormCalm(billId, existing, animate)
  }

  App.saveUpcomingBill = function(billId = '') {
    ensureUpcomingBillsState()
    const draft = { ...(S.upcomingBillDraft || {}) }
    const title = String(draft.title || '').trim()
    const amount = round2(Number(draft.amount || 0))
    const dueDate = String(draft.dueDate || '')
    if (!title) return toast('กรุณากรอกชื่อรายการรอจ่าย', 'error')
    const _billTErr = _fieldTooLong(title, FIELD_MAX.title, 'ชื่อรายการรอจ่าย')
    if (_billTErr) return toast(_billTErr, 'error')
    if (!(amount > 0)) return toast('กรุณาระบุจำนวนเงินมากกว่า 0', 'error')
    if (!dueDate) return toast('กรุณาเลือกวันครบกำหนด', 'error')
    const normalized = normalizeUpcomingBill({
      ...(billId ? (S.upcomingBills || []).find(b => b.id === billId) : {}),
      ...draft,
      id: billId || undefined,
      title,
      amount,
      dueDate,
      walletId: draft.walletId || null,
      categoryId: draft.categoryId || null,
      merchant: String(draft.merchant || '').trim(),
      merchantId: merchantNameToId(draft.merchant || ''),
      updatedAt: nowISO(),
    })
    const previousBills = (S.upcomingBills || []).map(b => ({ ...b }))
    const idx = (S.upcomingBills || []).findIndex(b => b.id === normalized.id)
    if (idx >= 0) S.upcomingBills[idx] = normalized
    else S.upcomingBills.unshift(normalized)
    const directSaved = persistUpcomingBillsKeyOnly()
    const fullSaved = persist()
    if (!directSaved && !fullSaved) {
      S.upcomingBills = previousBills
      toast('บันทึกรายการรอจ่ายไม่สำเร็จ', 'error')
      return
    }
    App.render?.()
    App.openUpcomingBillsScreen(S.upcomingBillsFilter || 'pending')
    toast(idx >= 0 ? 'แก้ไขรายการรอจ่ายแล้ว' : 'เพิ่มรายการรอจ่ายแล้ว', 'success')
  }

  App.openUpcomingBillReschedule = function(billId) {
    const bill = (S.upcomingBills || []).find(b => b.id === billId)
    if (!bill) return
    return openBillRescheduleCalm(bill)
  }

  App.confirmUpcomingBillReschedule = function(billId) {
    const bill = (S.upcomingBills || []).find(b => b.id === billId)
    const dueDate = document.getElementById('upcoming-reschedule-date')?.value || ''
    if (!bill) return
    if (!dueDate) return toast('กรุณาเลือกวันครบกำหนดใหม่', 'error')
    const previousBill = { ...bill }
    bill.dueDate = dueDate
    bill.updatedAt = nowISO()
    const directSaved = persistUpcomingBillsKeyOnly()
    const fullSaved = persist()
    if (!directSaved && !fullSaved) {
      Object.assign(bill, previousBill)
      toast('เลื่อนกำหนดจ่ายไม่สำเร็จ', 'error')
      return
    }
    App.closeUpcomingDialog()
    App.render?.()
    App.openUpcomingBillsScreen(S.upcomingBillsFilter || 'pending')
    toast('เลื่อนกำหนดจ่ายแล้ว', 'success')
  }

  App.cancelUpcomingBill = function(billId) {
    const bill = (S.upcomingBills || []).find(b => b.id === billId)
    if (!bill) return
    App.showConfirm?.({
      title: 'ยกเลิกรายการรอจ่าย',
      body: `ต้องการยกเลิก “${bill.title}” ใช่หรือไม่?`,
      confirmLabel: 'ยกเลิกบิล',
      danger: true,
      onConfirm() {
        const previousBill = { ...bill }
        bill.status = 'cancelled'
        bill.updatedAt = nowISO()
        const directSaved = persistUpcomingBillsKeyOnly()
        const fullSaved = persist()
        if (!directSaved && !fullSaved) {
          Object.assign(bill, previousBill)
          toast('ยกเลิกรายการรอจ่ายไม่สำเร็จ', 'error')
          return
        }
        App.render?.()
        App.openUpcomingBillsScreen(S.upcomingBillsFilter || 'pending')
        toast('ยกเลิกรายการรอจ่ายแล้ว', 'success')
      },
    })
  }

  App.openUpcomingBillPayment = function(billId) {
    const bill = (S.upcomingBills || []).find(b => b.id === billId)
    if (!bill) return
    return openBillPaymentCalm(bill)
  }

  // Records a bill payment as an expense and marks the bill paid, in one save.
  // Returns { tx } on success, { error, field } when the input is not valid,
  // and { failed: true } when the save did not go through (state restored).
  function recordUpcomingBillPayment(bill, { amount, paidDate, walletId, categoryId, merchant, note, partial = false }) {
    if (!paidDate) return { error: 'กรุณาเลือกวันที่จ่ายจริง', field: 'upcoming-pay-date' }
    if (!(amount > 0)) return { error: 'กรุณาระบุจำนวนที่จ่ายจริงมากกว่า 0', field: 'upcoming-pay-amount' }
    if (!walletId) return { error: 'กรุณาเลือกกระเป๋าที่จะจ่าย', field: 'upcoming-pay-wallet' }
    const tx = {
      id: Calc.genId(),
      type: 'expense',
      amount,
      walletId,
      categoryId,
      merchant,
      note,
      date: paidDate,
      createdAt: nowISO(),
      createdSequence: nextTransactionCreationSequence(),
      upcomingBillId: bill.id,
      sourceUpcomingBillId: bill.id,
    }
    tx.ledgerAmount = App.getLedgerAmountForTx?.(tx)
    const err = App.validateTransactionDraft?.(tx)
    if (err) return { error: err, field: !categoryId && /หมวดหมู่/.test(err) ? 'upcoming-pay-category' : /กระเป๋า|วงเงิน|ยอดเงิน/.test(err) ? 'upcoming-pay-wallet' : 'upcoming-pay-amount' }

    const previousBill = { ...bill }
    try {
      S.transactions.unshift(tx)
      App._registerMerchantFromTx?.(tx)
      const isPartial = !!partial && amount < Number(bill.amount || 0)
      bill.paidAmount = round2(Number(bill.paidAmount || 0) + amount)
      if (isPartial) {
        bill.amount = round2(Number(bill.amount || 0) - amount)
        bill.payments = [...(bill.payments || []), { txId: tx.id, amount, date: paidDate }]
      } else {
        bill.status = 'paid'
        bill.paidAt = nowISO()
        bill.transactionId = tx.id
      }
      bill.walletId = walletId || bill.walletId || null
      bill.categoryId = categoryId || bill.categoryId || null
      bill.merchant = merchant
      bill.merchantId = merchantNameToId(merchant)
      bill.note = note
      bill.updatedAt = nowISO()
      App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
      const directSaved = persistUpcomingPaymentKeys()
      const fullSaved = persist()
      if (!directSaved && !fullSaved) throw new Error('persist failed')
      return { tx, previousBill }
    } catch (errCaught) {
      console.error('upcoming bill payment failed', errCaught)
      S.transactions = (S.transactions || []).filter(row => row.id !== tx.id)
      Object.assign(bill, previousBill)
      App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
      return { failed: true }
    }
  }

  App.confirmUpcomingBillPayment = function(billId) {
    const bill = (S.upcomingBills || []).find(b => b.id === billId)
    if (!bill) return
    // readNumberInput strips the thousands comma the field gets on blur;
    // Number('1,912') is NaN, which rejected payments of ฿1,000 or more.
    const result = recordUpcomingBillPayment(bill, {
      amount: round2(readNumberInput('upcoming-pay-amount', 0)),
      paidDate: document.getElementById('upcoming-pay-date')?.value || '',
      walletId: document.getElementById('upcoming-pay-wallet')?.value || '',
      categoryId: document.getElementById('upcoming-pay-category')?.value || '',
      merchant: String(document.getElementById('upcoming-pay-merchant')?.value || '').trim(),
      note: String(document.getElementById('upcoming-pay-note')?.value || '').trim(),
      partial: App._billPayPartialOn(),
    })
    if (result.error) {
      // The field may sit in the folded "รายละเอียดเพิ่ม" part: open it first.
      const field = document.getElementById(result.field)
      const fold = field?.closest?.('details')
      if (fold) fold.open = true
      if (field) App._showFieldError(result.field, result.error)
      else toast(result.error, 'error')
      return
    }
    if (result.failed) return toast('บันทึกการจ่ายไม่สำเร็จ', 'error')
    const stillOwed = bill.status === 'pending'
    App.closeUpcomingDialog()
    if (!stillOwed) App._markNeedDone?.(bill.id)
    App.render?.()
    if (document.getElementById('sub-screen')?.classList.contains('open')) {
      if (document.querySelector('#sub-screen .upcoming-calm')) App._refreshUpcomingScreen?.()
      else App.openUpcomingBillsScreen(S.upcomingBillsFilter || 'pending', false)
    }
    toast(stillOwed ? `บันทึกการจ่ายบางส่วนแล้ว · ยังค้าง ${money(bill.amount)}` : 'บันทึกการจ่ายและสร้างรายการรายจ่ายแล้ว', 'success')
    window.MTSound?.play('paid')
  }

  // A bill that already knows its wallet, category and a fixed amount is paid
  // in one tap from home, with an undo (P1-12). Anything missing opens the
  // short pay sheet instead.
  App._canQuickPayBill = function(bill) {
    if (!bill || bill.status === 'paid' || bill.status === 'cancelled') return false
    if (bill.amountType === 'estimated' || !(Number(bill.amount) > 0) || !bill.categoryId) return false
    const wallet = walletById(bill.walletId)
    return !!wallet && !wallet.archived
  }

  App.payUpcomingBillFromHome = function(billId, btn = null) {
    const bill = (S.upcomingBills || []).find(b => b.id === billId)
    if (!bill) return
    if (!App._canQuickPayBill(bill)) return App.openUpcomingBillPayment(billId)
    const result = recordUpcomingBillPayment(bill, {
      amount: round2(Number(bill.amount)),
      paidDate: today(),
      walletId: bill.walletId,
      categoryId: bill.categoryId,
      merchant: getBillMerchantLabel(bill),
      note: bill.note || '',
    })
    // Not enough in the wallet, over the card limit, …: the sheet says why.
    if (result.error) {
      App.openUpcomingBillPayment(billId)
      const field = document.getElementById(result.field)
      if (field) App._showFieldError(result.field, result.error)
      else toast(result.error, 'error')
      return
    }
    if (result.failed) return toast('บันทึกการจ่ายไม่สำเร็จ', 'error')
    const { tx, previousBill } = result
    App._markNeedDone?.(bill.id)
    App.render?.()
    window.MTSound?.play('paid')
    App._withUndo(`จ่าย${bill.title || 'บิล'} ${money(tx.amount)} แล้ว`, () => {
      S.transactions = (S.transactions || []).filter(row => row.id !== tx.id)
      // Rendering re-normalizes the bills into new objects: restore the live one.
      const live = (S.upcomingBills || []).find(row => row.id === billId)
      if (live) Object.assign(live, previousBill)
      App._unmarkNeedDone?.(bill.id)
      App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
      persistUpcomingPaymentKeys()
      App.render?.()
    })
  }

  App._rollbackUpcomingBillPayment = function(tx) {
    const billId = tx?.upcomingBillId || tx?.sourceUpcomingBillId || ''
    if (!billId) return
    const bill = (S.upcomingBills || []).find(row => row.id === billId)
    if (!bill) return
    const amount = round2(Number(tx.amount || 0))
    const partialRow = (bill.payments || []).find(row => row.txId === tx.id)
    if (partialRow) {
      // A partial payment goes back onto what is owed.
      bill.payments = bill.payments.filter(row => row.txId !== tx.id)
      bill.amount = round2(Number(bill.amount || 0) + Number(partialRow.amount || amount))
      bill.paidAmount = round2(Math.max(0, Number(bill.paidAmount || 0) - Number(partialRow.amount || amount)))
      bill.updatedAt = nowISO()
      return
    }
    if (bill.status !== 'paid' || bill.transactionId !== tx.id) return
    bill.status = 'pending'
    bill.paidAt = null
    bill.transactionId = null
    bill.paidAmount = round2(Math.max(0, Number(bill.paidAmount || 0) - amount))
    bill.updatedAt = nowISO()
  }

  App.registerDeleteTxMiddleware?.('confirm', 'upcoming-bill', ctx => {
    const tx = (S.transactions || []).find(t => t.id === S.selectedTxId)
    if (tx && (tx.upcomingBillId || tx.sourceUpcomingBillId) && !tx.installmentGroupId) {
      App.showConfirm?.({
        title:'ลบรายการ',
        danger:true,
        body:`ยืนยันลบรายการ ${money(tx.amount)}? รายการรอจ่ายที่เชื่อมไว้จะกลับมาเป็น “รอจ่าย”`,
        confirmLabel:'ลบ',
        onConfirm() {
          const previousTransactions = S.transactions
          const previousWallets = cloneCommitValue(S.wallets || [])
          const bill = (S.upcomingBills || []).find(row => row.id === (tx.upcomingBillId || tx.sourceUpcomingBillId))
          const previousBill = bill ? cloneCommitValue(bill) : null
          commitMutation({
            mutate: () => {
              App._rollbackUpcomingBillPayment(tx)
              S.transactions = (S.transactions || []).filter(t => t.id !== tx.id)
              S.deleteConfirm = false
              App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
            },
            rollback: () => {
              S.transactions = previousTransactions
              S.wallets = previousWallets
              if (bill && previousBill) Object.assign(bill, previousBill)
            },
            onSuccess: () => {
              App.closeOverlay?.('overlay-tx-detail')
              App.render?.()
              toast('ลบรายการแล้ว และคืนสถานะรายการรอจ่ายแล้ว', 'success')
            },
          })
        }
      })
      return true
    }
    return ctx.next()
  }, { priority: 100 })

  App.registerDeleteTxMiddleware?.('sub', 'upcoming-bill', ctx => {
    const [id, backType = '', backId = ''] = ctx.args
    const tx = (S.transactions || []).find(t => t.id === id)
    if (tx && (tx.upcomingBillId || tx.sourceUpcomingBillId)) {
      App.showConfirm?.({
        title:'ลบรายการ',
        danger:true,
        body:`ยืนยันลบรายการ ${money(tx.amount)}? รายการรอจ่ายที่เชื่อมไว้จะกลับมาเป็น “รอจ่าย”`,
        confirmLabel:'ลบ',
        onConfirm() {
          const previousTransactions = S.transactions
          const previousWallets = cloneCommitValue(S.wallets || [])
          const previousBnplPlans = cloneCommitValue(S.bnplPlans || [])
          const bill = (S.upcomingBills || []).find(row => row.id === (tx.upcomingBillId || tx.sourceUpcomingBillId))
          const previousBill = bill ? cloneCommitValue(bill) : null
          commitMutation({
            mutate: () => {
              App._rollbackUpcomingBillPayment(tx)
              S.transactions = (S.transactions || []).filter(t => t.id !== id)
              if (typeof BNPL !== 'undefined') {
                S.bnplPlans = (S.bnplPlans || []).filter(p => p.txId !== id)
                BNPL.store.unlinkPaymentByTxId(id)
              }
              App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
            },
            rollback: () => {
              S.transactions = previousTransactions
              S.wallets = previousWallets
              S.bnplPlans = previousBnplPlans
              if (bill && previousBill) Object.assign(bill, previousBill)
            },
            onSuccess: () => {
              if (backType === 'cc' && backId) App.openCCDetail?.(backId)
              else if (backType === 'wallet' && backId) App.openWalletDetail?.(backId)
              else App.closeSubScreen?.()
              toast('ลบรายการแล้ว และคืนสถานะรายการรอจ่ายแล้ว', 'success')
            },
          })
        }
      })
      return true
    }
    return ctx.next()
  }, { priority: 100 })

  function injectWalletAvailabilityRows() {
    document.querySelectorAll('#wallets-content .wallet-card[onclick*="App.openWalletDetail"]').forEach(card => {
      const match = String(card.getAttribute('onclick') || '').match(/App\.openWalletDetail\('([^']+)'\)/)
      if (!match) return
      const wallet = walletById(match[1])
      if (!wallet || !spendableWalletTypes.has(String(wallet.type || '').toLowerCase())) return
      card.querySelector('.wallet-available-block')?.remove()
      const reserved = typeof Calc.getUpcomingReservedByWallet === 'function' ? Calc.getUpcomingReservedByWallet(S, wallet.id) : 0
      const available = typeof Calc.getWalletAvailableBalance === 'function' ? Calc.getWalletAvailableBalance(S, wallet) : Number(wallet.balance || 0)
      const block = document.createElement('div')
      block.className = 'wallet-available-block'
      block.innerHTML = `<div><span>กันไว้จ่าย</span><strong>${money(reserved)}</strong></div><div><span>ใช้ได้จริง</span><strong>${signedMoneyFmt(available)}</strong></div>`
      card.appendChild(block)
    })
  }

  function injectWalletDetailAvailability(walletId) {
    const wallet = walletById(walletId)
    if (!wallet || !spendableWalletTypes.has(String(wallet.type || '').toLowerCase())) return
    const hero = document.querySelector(`#sub-screen .wallet-detail-screen[data-wallet-id="${walletId}"] .wallet-detail-hero`)
    if (!hero) return
    hero.querySelector('.wallet-detail-availability')?.remove()
    const reserved = typeof Calc.getUpcomingReservedByWallet === 'function' ? Calc.getUpcomingReservedByWallet(S, wallet.id) : 0
    const available = typeof Calc.getWalletAvailableBalance === 'function' ? Calc.getWalletAvailableBalance(S, wallet) : Number(wallet.balance || 0)
    const block = document.createElement('div')
    block.className = 'wallet-detail-availability'
    // P1-20: the reserved figure opens the bills it is held for.
    const reservedCell = reserved > 0
      ? `<button type="button" class="wallet-reserved-btn" onclick="App.openWalletReservedBills(${MTSafeRender.jsArg(wallet.id)})" aria-label="กันไว้จ่าย ${esc(money(reserved))} ดูรายการ"><span>กันไว้จ่าย ${window.MTIcons ? MTIcons.glyph('chevR', 14) : ''}</span><strong>${money(reserved)}</strong></button>`
      : `<div><span>กันไว้จ่าย</span><strong>${money(reserved)}</strong></div>`
    block.innerHTML = `${reservedCell}<div><span>ใช้ได้จริง</span><strong${available < 0 ? ' class="cm-out"' : ''}>${signedMoneyFmt(available)}</strong></div>`
    hero.appendChild(block)
  }

  App.openWalletReservedBills = function(walletId) {
    const wallet = walletById(walletId)
    const bills = (typeof Calc.getPendingUpcomingBills === 'function' ? Calc.getPendingUpcomingBills(S) : [])
      .filter(bill => bill.walletId === walletId)
      .sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')))
    if (!bills.length) return toast('ไม่มีบิลที่กันเงินจากกระเป๋านี้', 'info')
    App.openActionSheet({
      title: `กันไว้จ่าย ${money(bills.reduce((sum, bill) => sum + Number(bill.amount || 0), 0))}`,
      sub: `บิลที่รอจ่ายจาก ${wallet?.name || 'กระเป๋านี้'} · แตะเพื่อบันทึกการจ่าย`,
      actions: [
        ...bills.map(bill => ({
          label: `${bill.title || 'บิล'} · ${money(bill.amount)}`,
          sub: getBillDueMeta(bill).label,
          icon: 'cal',
          run: () => App.openUpcomingBillPayment(bill.id),
        })),
        { label: 'ดูบิลทั้งหมด', icon: 'list', run: () => App.openUpcomingBillsScreen() },
      ],
    })
  }

  function injectDashboardUpcomingAlerts() {
    const container = document.getElementById('dashboard-content')
    if (!container) return
    // Bills join the "ต้องจัดการ" list, with a pay button in the row.
    const list = container.querySelector('#home-needs .home-needs-list')
    if (!list) return
    list.querySelectorAll('.home-bill-row').forEach(row => (row.closest('.home-need-beam') || row).remove())
    const I = window.MTIcons
    list.insertAdjacentHTML('beforeend', getUpcomingReminderAlerts(50).map(bill => {
      const meta = getBillDueMeta(bill)
      const wallet = walletById(bill.walletId)
      const tone = meta.kind === 'overdue' ? 'expense' : meta.kind === 'today' ? 'amber' : ''
      return `<div class="cm-row home-need-row home-bill-row" role="button" tabindex="0" data-due="${Number(meta.diff) || 0}" data-bill-id="${esc(bill.id)}" onclick="App.openUpcomingBillsScreen()">
            ${I.tile('calendar', { size: 'sm' })}
            <div class="cm-row-main"><div class="cm-row-title mt-alert-row-name">${esc(bill.title)}</div><div class="cm-row-sub">${tone ? `<span class="cm-badge ${tone}">${esc(meta.label)}</span>` : esc(meta.label)} · ${wallet ? esc(wallet.name) : 'ยังไม่ระบุกระเป๋า'}</div></div>
            <div class="cm-row-value">${money(bill.amount)}</div>
            <button type="button" class="cm-btn sm home-need-pay" aria-label="จ่าย${esc(bill.title || 'บิล')}" onclick="event.stopPropagation();App.payUpcomingBillFromHome(${MTSafeRender.jsArg(bill.id)}, this)">จ่าย</button>
          </div>`
    }).join(''))
    App._arrangeHomeNeeds?.()
  }

  const prevRenderWallets = App.renderWallets?.bind(App)
  App.renderWallets = function() {
    prevRenderWallets?.()
    injectWalletAvailabilityRows()
  }

  const prevOpenWalletDetail = App.openWalletDetail?.bind(App)
  App.openWalletDetail = function(id, ...rest) {
    prevOpenWalletDetail?.(id, ...rest)
    try { injectWalletDetailAvailability(id) } catch (_) {}
  }

  const prevRenderDashboard = App.renderDashboard?.bind(App)
  App.renderDashboard = function() {
    prevRenderDashboard?.()
    injectDashboardUpcomingAlerts()
  }

  App.ensureUpcomingBillsState = ensureUpcomingBillsState
  App.ensureUpcomingBillsStorageKey = ensureUpcomingBillsStorageKey

  try { ensureUpcomingBillsState() } catch (_) {}
  try { ensureUpcomingBillsStorageKey() } catch (_) {}
  try { if (S.page === 'dashboard' || S.page === 'wallets') App.requestRender?.('upcoming-bills-ready') } catch (_) {}
}

