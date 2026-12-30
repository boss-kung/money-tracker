/* ============================================================
   Recurring-Lite Posting / Delete Flow
   Recurring instance lifecycle, delete variants, sub-screen callbacks
   ============================================================ */

/* ============================================================
   Recurring-lite ledger
   Occurrence metadata, skipped exceptions, recurring delete choices
   ============================================================ */
;(function(){
  const esc = MTSafeRender.escapeHtml
  const today = () => getTODAY()
  const notify = (msg, type='info') => { try { toast(msg, type) } catch { try { App.showToast?.(msg, type) } catch { console.log(msg) } } }
  const money = n => { try { return moneyFmt(Number(n) || 0) } catch { return `฿${(Number(n)||0).toLocaleString('th-TH')}` } }
  const dateLabel = d => { try { return Calc.labelDate(d) } catch { return d || '' } }

  function parseDateParts(dateStr) {
    const [y, m, d] = String(dateStr || today()).split('-').map(Number)
    return { y: y || new Date().getFullYear(), m: m || 1, d: d || 1 }
  }
  function pad(n) { return String(n).padStart(2, '0') }
  function clampDay(year, monthIndex, day) {
    return Math.max(1, Math.min(Number(day) || 1, new Date(year, monthIndex + 1, 0).getDate()))
  }
  function addDays(dateStr, days) {
    const { y, m, d } = parseDateParts(dateStr)
    const dt = new Date(y, m - 1, d)
    dt.setDate(dt.getDate() + Number(days || 0))
    return `${dt.getFullYear()}-${pad(dt.getMonth()+1)}-${pad(dt.getDate())}`
  }
  function addMonths(dateStr, months, preferredDay) {
    const { y, m, d } = parseDateParts(dateStr)
    const target = new Date(y, (m - 1) + Number(months || 0), 1)
    const day = clampDay(target.getFullYear(), target.getMonth(), preferredDay || d || 1)
    return `${target.getFullYear()}-${pad(target.getMonth()+1)}-${pad(day)}`
  }
  function recType(r) {
    return (r?.recurrenceType === 'monthly' || r?.recurringDayOfMonth || r?.durationMonths || r?.totalOccurrences) ? 'monthly' : 'days'
  }
  function recStartDate(r) {
    if (!r) return today()
    if (r.startDate) return r.startDate
    const createdTx = (S.transactions || []).find(t => t.id && t.id === r.createdFromTxId)
    if (createdTx?.recurringDueDate) return createdTx.recurringDueDate
    if (createdTx?.date) return createdTx.date
    const firstTx = (S.transactions || [])
      .filter(t => t.sourceRecurringId === r.id || t.recurringId === r.id)
      .sort((a,b) => String(a.recurringDueDate || a.date || '').localeCompare(String(b.recurringDueDate || b.date || '')))[0]
    if (firstTx?.recurringDueDate) return firstTx.recurringDueDate
    if (firstTx?.date) return firstTx.date
    return r.nextDueDate || r.createdAt?.slice?.(0,10) || today()
  }
  function preferredDay(r) {
    return Math.max(1, Math.min(31, Number(r?.recurringDayOfMonth || String(recStartDate(r)).slice(-2) || 1) || 1))
  }
  function totalOccurrences(r) {
    const n = Number(r?.totalOccurrences || r?.durationMonths || 0)
    return n > 0 ? n : null
  }
  function occurrenceDate(r, occurrenceNo) {
    const start = recStartDate(r)
    const n = Math.max(1, Number(occurrenceNo || 1))
    if (recType(r) === 'monthly') return addMonths(start, n - 1, preferredDay(r))
    const days = Math.max(1, Number(r?.everyDays || 30) || 30)
    return addDays(start, (n - 1) * days)
  }
  function instanceKey(recurringId, occurrenceNo, scheduledDate) {
    return `${recurringId}__${occurrenceNo}__${scheduledDate}`
  }
  function ensureExceptions(r) {
    if (!Array.isArray(r.recurringExceptions)) r.recurringExceptions = []
    return r.recurringExceptions
  }
  function isSkipped(r, occurrenceNo, scheduledDate) {
    return ensureExceptions(r).some(e =>
      e && e.status === 'skipped' &&
      (Number(e.occurrenceNo) === Number(occurrenceNo) || e.instanceKey === instanceKey(r.id, occurrenceNo, scheduledDate) || e.scheduledDate === scheduledDate)
    )
  }
  function txMatchesOccurrence(t, r, occurrenceNo, scheduledDate) {
    if (!t || !r) return false
    const key = instanceKey(r.id, occurrenceNo, scheduledDate)
    if (t.recurringInstanceKey && t.recurringInstanceKey === key) return true
    if (t.sourceRecurringId !== r.id && t.recurringId !== r.id) {
      // Fallback for legacy transactions that predate sourceRecurringId/recurringInstanceKey fields.
      // Match only when the legacy tuple is unambiguous. A generic transaction
      // must never silently satisfy two recurring templates with the same tuple.
      const sameDate   = String(t.date || '') === String(scheduledDate || '')
      const sameAmt    = Math.abs(Number(t.amount || 0) - Number(r.amount || 0)) < 0.01
      const sameWallet = String(t.walletId || '') === String(r.walletId || '')
      const sameType   = String(t.type || '') === String(r.type || 'expense')
      if (!(sameDate && sameAmt && sameWallet && sameType)) return false
      const candidates = (S.recurring || []).filter(other => other && other.id !== r.id && !other.paused &&
        String(other.walletId || '') === String(r.walletId || '') &&
        String(other.type || 'expense') === String(r.type || 'expense') &&
        Math.abs(Number(other.amount || 0) - Number(r.amount || 0)) < 0.01 &&
        occurrenceDate(other, Number(occurrenceNo || 1)) === String(scheduledDate || ''))
      return candidates.length === 0
    }
    if (Number(t.recurringOccurrenceNo || 0) === Number(occurrenceNo)) return true
    return String(t.recurringDueDate || '') === String(scheduledDate)
  }
  function hasOccurrenceTx(r, occurrenceNo, scheduledDate) {
    return (S.transactions || []).some(t => txMatchesOccurrence(t, r, occurrenceNo, scheduledDate))
  }
  function usedQuota(r) {
    if (!r?.id) return 0
    const keys = new Set()
    ;(S.transactions || []).forEach(t => {
      if (t.sourceRecurringId !== r.id && t.recurringId !== r.id) return
      const occurrenceNo = Number(t.recurringOccurrenceNo || 0)
      const scheduledDate = t.recurringDueDate || (occurrenceNo ? occurrenceDate(r, occurrenceNo) : t.date)
      keys.add(t.recurringInstanceKey || (occurrenceNo ? instanceKey(r.id, occurrenceNo, scheduledDate) : `${r.id}__date__${scheduledDate}`))
    })
    ensureExceptions(r).forEach(e => { if (e.status === 'skipped') keys.add(e.instanceKey || `${r.id}__skip__${e.occurrenceNo || ''}__${e.scheduledDate || ''}`) })
    return keys.size
  }
  function nextOccurrence(r, opts = {}) {
    const includeFuture = opts.includeFuture !== false
    const t = today()
    const total = totalOccurrences(r)
    const overrideDate = String(r?.nextDueDateOverride || '')
    const overrideNo = Number(r?.nextOccurrenceNoOverride || r?.nextOccurrenceNo || 0)
    if (overrideDate && overrideNo > 0) {
      if (!hasOccurrenceTx(r, overrideNo, overrideDate) && !isSkipped(r, overrideNo, overrideDate)) {
        if (includeFuture || overrideDate <= t) return { occurrenceNo: overrideNo, scheduledDate: overrideDate, instanceKey: instanceKey(r.id, overrideNo, overrideDate), due: overrideDate <= t, totalOccurrences: total }
      }
      delete r.nextDueDateOverride
      delete r.nextOccurrenceNoOverride
    }
    // Unlimited series use a bounded search window only as a safety guard. The
    // window expands with the number of consumed occurrences, so occurrence 241
    // (and later) can never be mistaken for completion.
    const limit = total || Math.max(240, usedQuota(r) + 240)
    for (let no = 1; no <= limit; no++) {
      const scheduledDate = occurrenceDate(r, no)
      if (hasOccurrenceTx(r, no, scheduledDate)) continue
      if (isSkipped(r, no, scheduledDate)) continue
      if (!includeFuture && scheduledDate > t) return null
      return { occurrenceNo: no, scheduledDate, instanceKey: instanceKey(r.id, no, scheduledDate), due: scheduledDate <= t, totalOccurrences: total }
    }
    return null
  }
  function updateRecurringNext(r) {
    if (!r?.id) return null
    const info = nextOccurrence(r, { includeFuture: true })
    r._postedCount = usedQuota(r)
    if (info) {
      r.nextDueDate = info.scheduledDate
      r.nextOccurrenceNo = info.occurrenceNo
      return info
    }
    if (totalOccurrences(r)) {
      r.paused = true
      r.completedAt ||= new Date().toISOString()
    }
    return null
  }

  App._recurringOccurrenceDate = occurrenceDate
  App._recurringInstanceKey = instanceKey
  App._updateRecurringNext = updateRecurringNext
  // The recurring form saves "ครบกำหนดถัดไป", but the engine derives every due
  // date from startDate, so a bare nextDueDate edit was recomputed away on the
  // next launch. Move the series anchor so the next unposted occurrence falls
  // on the date the user chose; posted rows keep their occurrence numbers.
  // A snooze the user left untouched stays a one-off override.
  App._anchorRecurringNext = function(r, nextDueDate, enteredDate = nextDueDate) {
    if (!r?.id || !/^\d{4}-\d{2}-\d{2}$/.test(String(nextDueDate || ''))) return
    if (r.nextDueDateOverride && (r.nextDueDateOverride === nextDueDate || r.nextDueDateOverride === enteredDate)) {
      updateRecurringNext(r)
      return
    }
    delete r.nextDueDateOverride
    delete r.nextOccurrenceNoOverride
    r.startDate = recStartDate(r)
    const info = nextOccurrence(r, { includeFuture: true })
    if (!info) return
    if (info.scheduledDate !== nextDueDate) {
      const back = info.occurrenceNo - 1
      r.startDate = recType(r) === 'monthly'
        ? addMonths(nextDueDate, -back, preferredDay(r))
        : addDays(nextDueDate, -back * Math.max(1, Number(r.everyDays || 30) || 30))
    }
    updateRecurringNext(r)
  }
  function migrateRecurringLite() {
    if (!Array.isArray(S.recurring)) S.recurring = []
    if (!Array.isArray(S.transactions)) S.transactions = []
    let changed = false
    S.recurring.forEach(r => {
      if (!r || !r.id) return
      if (!Array.isArray(r.recurringExceptions)) { r.recurringExceptions = []; changed = true }
      const start = recStartDate(r)
      if (!r.startDate) { r.startDate = start; changed = true }
      if (r.durationMonths && !r.totalOccurrences) { r.totalOccurrences = Number(r.durationMonths); changed = true }
      if (r.recurrenceType === 'monthly' && !r.recurringDayOfMonth) { r.recurringDayOfMonth = Number(String(start).slice(-2)) || 1; changed = true }
      const related = S.transactions
        .filter(t => t.id === r.createdFromTxId || t.sourceRecurringId === r.id || t.recurringId === r.id)
        .sort((a,b) => String(a.recurringDueDate || a.date || '').localeCompare(String(b.recurringDueDate || b.date || '')))
      related.forEach((t, idx) => {
        let no = Number(t.recurringOccurrenceNo || 0)
        if (!no && t.id === r.createdFromTxId) no = 1
        if (!no && t.recurringDueDate) {
          const total = totalOccurrences(r) || Math.max(related.length + 6, 24)
          for (let i = 1; i <= total; i++) {
            if (occurrenceDate(r, i) === t.recurringDueDate) { no = i; break }
          }
        }
        if (!no) no = idx + 1
        const scheduledDate = t.recurringDueDate || occurrenceDate(r, no)
        if (t.sourceRecurringId !== r.id) { t.sourceRecurringId = r.id; changed = true }
        if (!t.recurringDueDate) { t.recurringDueDate = scheduledDate; changed = true }
        if (!t.recurringOccurrenceNo) { t.recurringOccurrenceNo = no; changed = true }
        const key = instanceKey(r.id, no, t.recurringDueDate)
        if (!t.recurringInstanceKey) { t.recurringInstanceKey = key; changed = true }
        if (!t.isRecurring) { t.isRecurring = true; changed = true }
      })
      const oldNext = r.nextDueDate
      updateRecurringNext(r)
      if (oldNext !== r.nextDueDate) changed = true
    })
    if (changed) { try { persist() } catch (_) {} }
    return changed
  }

  function addSkippedException(r, info) {
    const ex = ensureExceptions(r)
    const key = info.instanceKey || instanceKey(r.id, info.occurrenceNo, info.scheduledDate)
    if (!ex.some(e => e.instanceKey === key || (Number(e.occurrenceNo) === Number(info.occurrenceNo) && e.scheduledDate === info.scheduledDate))) {
      ex.push({ instanceKey: key, occurrenceNo: info.occurrenceNo, scheduledDate: info.scheduledDate, status: 'skipped', createdAt: new Date().toISOString() })
    }
  }
  function removeSkippedException(r, info) {
    if (!r || !Array.isArray(r.recurringExceptions) || !info) return
    const key = info.instanceKey || instanceKey(r.id, info.occurrenceNo, info.scheduledDate)
    r.recurringExceptions = r.recurringExceptions.filter(e => !(e.instanceKey === key || (Number(e.occurrenceNo) === Number(info.occurrenceNo) && e.scheduledDate === info.scheduledDate)))
  }
  function infoFromTx(tx) {
    const r = (S.recurring || []).find(x => x.id === tx?.sourceRecurringId || x.id === tx?.recurringId)
    if (!r) return { recurring: null, occurrence: null }
    let no = Number(tx.recurringOccurrenceNo || 0)
    let scheduledDate = tx.recurringDueDate || ''
    if (!no && scheduledDate) {
      const limit = totalOccurrences(r) || Math.max(240, usedQuota(r) + 240)
      for (let i = 1; i <= limit; i++) {
        if (occurrenceDate(r, i) === scheduledDate) { no = i; break }
      }
    }
    if (!no) no = 1
    if (!scheduledDate) scheduledDate = occurrenceDate(r, no)
    return { recurring: r, occurrence: { occurrenceNo: no, scheduledDate, instanceKey: instanceKey(r.id, no, scheduledDate), totalOccurrences: totalOccurrences(r) } }
  }
  function isRecurringTx(tx) { return !!(tx && (tx.sourceRecurringId || tx.recurringId || tx.recurringInstanceKey)) }
  function cleanupRewardReceived(tx) {
    if (!tx || !tx.isRewardReceived) return
    S.rewardLedger = (S.rewardLedger || []).filter(r => {
      if (tx.rewardLedgerId && r.id === tx.rewardLedgerId) return false
      if (tx.statementId && r.statementId === tx.statementId && r.type === 'cashback_received') return false
      return true
    })
  }
  // Removes a received-cashback row with its transaction and returns what it
  // removed, so an undo can put exactly those rows back.
  function takeRewardReceivedRows(tx) {
    const before = S.rewardLedger || []
    cleanupRewardReceived(tx)
    const kept = new Set(S.rewardLedger || [])
    return before.filter(row => !kept.has(row))
  }
  function restoreRewardReceivedRows(rows) {
    if (!rows?.length) return
    const ids = new Set((S.rewardLedger || []).map(row => row?.id).filter(Boolean))
    S.rewardLedger = [...(S.rewardLedger || []), ...rows.filter(row => !row?.id || !ids.has(row.id))]
  }
  // A BNPL purchase owns its installment payments: deleting the purchase and
  // its plan must take them too, or they keep moving cash into a wallet whose
  // debt no longer exists. Returns the removed rows for undo.
  function takeBnplPlanPayments(plan) {
    if (!plan) return []
    const paidIds = new Set((plan.schedule || []).map(row => row?.paidTxId).filter(Boolean))
    const removed = []
    S.transactions = (S.transactions || []).filter(row => {
      const owned = row?.type === 'bnpl_payment' && (row.bnplPlanId === plan.id || paidIds.has(row.id))
      if (owned) removed.push(row)
      return !owned
    })
    return removed
  }
  App._takeBnplPlanPayments = takeBnplPlanPayments
  function deleteOnlyTx(tx) {
    cleanupRewardReceived(tx)
    S.transactions = (S.transactions || []).filter(t => t.id !== tx.id)
    if (typeof BNPL !== 'undefined') {
      App._takeBnplPlanPayments?.((S.bnplPlans || []).find(p => p.txId === tx.id))
      S.bnplPlans = (S.bnplPlans || []).filter(p => p.txId !== tx.id)
      BNPL.store.unlinkPaymentByTxId(tx.id)
    }
  }
  function finalizeDelete({ tx, backType = '', backId = '', message = 'ลบรายการแล้ว' }) {
    const { recurring } = infoFromTx(tx)
    if (recurring) updateRecurringNext(recurring)
    S.deleteConfirm = false
    App.refreshTransactionRewardEstimates?.()
    App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
    try { persist() } catch (_) {}
    if (document.getElementById('overlay-tx-detail')?.classList.contains('open')) App.closeOverlay?.('overlay-tx-detail')
    if (backType === 'cc' && backId) App.openCCDetail?.(backId)
    else if (backType === 'wallet' && backId) App.openWalletDetail?.(backId)
    else if (backType) App.closeSubScreen?.()
    else App.render?.()
    notify(message, 'success')
  }
  function deleteRecurringTxWithMode(tx, mode, context = {}) {
    const { recurring, occurrence } = infoFromTx(tx)
    if (!recurring || !occurrence) {
      deleteOnlyTx(tx)
      finalizeDelete({ tx, ...context })
      return
    }
    if (mode === 'refund') {
      deleteOnlyTx(tx)
      removeSkippedException(recurring, occurrence)
      finalizeDelete({ tx, ...context, message:'ลบรายการและคืนรอบประจำแล้ว' })
      return
    }
    if (mode === 'skip') {
      deleteOnlyTx(tx)
      addSkippedException(recurring, occurrence)
      finalizeDelete({ tx, ...context, message:'ลบรายการและข้ามรอบนี้แล้ว' })
      return
    }
    if (mode === 'disable') {
      deleteOnlyTx(tx)
      recurring.paused = true
      recurring.disabledAt = new Date().toISOString()
      recurring.disabledReason = 'disabled_from_transaction_delete'
      finalizeDelete({ tx, ...context, message:'ลบรายการนี้และหยุดรายการประจำแล้ว' })
    }
  }
  function showRecurringDeleteChoice(tx, context = {}) {
    migrateRecurringLite()
    const { recurring, occurrence } = infoFromTx(tx)
    if (!recurring || !occurrence) {
      App.showConfirm?.({ title:'ลบรายการ', danger:true, body:`ยืนยันลบรายการ ${money(tx.amount)}?`, confirmLabel:'ลบ', onConfirm(){ deleteOnlyTx(tx); finalizeDelete({ tx, ...context }) } })
      return
    }
    document.getElementById('v65-rec-delete-overlay')?.remove()
    // Calm (App.openActionSheet): each way out says what happens; the
    // destructive one is last and red; ปิด cancels.
    const totalCount = totalOccurrences(recurring)
    const total = totalCount ? `/${totalCount}` : ''
    App.openActionSheet({
      title: 'ลบรายการประจำ',
      sub: `จาก "${recurring.name || tx.merchant || 'รายการประจำ'}" · รอบที่ ${occurrence.occurrenceNo}${total} · ${dateLabel(occurrence.scheduledDate)}`,
      actions: [
        { label: 'ลบและคืนรอบนี้', sub: 'รอบนี้จะกลับไปรอบันทึกอีกครั้ง', icon: 'refresh', run: () => deleteRecurringTxWithMode(tx, 'refund', context) },
        { label: 'ลบและข้ามรอบนี้', sub: 'รอบถัดไปมาตามปกติ', icon: 'chevR', run: () => deleteRecurringTxWithMode(tx, 'skip', context) },
        { label: 'ลบและหยุดรายการประจำ', sub: 'จะไม่สร้างรอบถัดไปอีก', icon: 'trash', tone: 'danger-soft', run: () => deleteRecurringTxWithMode(tx, 'disable', context) },
      ],
    })
  }

  // นับ occurrence ที่เกินกำหนด (date ≤ today, ยังไม่ได้บันทึก/ข้าม)
  function _countOverdueOccurrences(r) {
    const t = today()
    const total = totalOccurrences(r)
    const limit = total || Math.max(240, usedQuota(r) + 240)
    let count = 0
    for (let no = 1; no <= limit; no++) {
      const scheduledDate = occurrenceDate(r, no)
      if (scheduledDate > t) break  // ผ่าน future แล้ว หยุด
      if (!hasOccurrenceTx(r, no, scheduledDate) && !isSkipped(r, no, scheduledDate)) count++
    }
    return count
  }

  App._getOverdueRecurringLite = function() {
    migrateRecurringLite()
    const t = today()
    return (S.recurring || []).filter(r => {
      if (!r || r.paused) return false
      const info = nextOccurrence(r, { includeFuture: true })
      if (!info) return false
      r.nextDueDate = info.scheduledDate
      r.nextOccurrenceNo = info.occurrenceNo
      if (info.scheduledDate > t) return false
      // นับ backlog occurrences เพื่อแสดง badge
      r._overdueCount = _countOverdueOccurrences(r)
      return true
    })
  }

  // Repaint whichever screen the action came from: the bills calendar stays
  // the bills calendar, the recurring list stays the recurring list.
  App._refreshRecurringSurface = function() {
    const ss = document.getElementById('sub-screen')
    if (ss?.classList.contains('open')) {
      if (ss.querySelector('.upcoming-calm')) (App._refreshUpcomingScreen || App.openUpcomingScreen)?.()
      else if (ss.querySelector('.rec-calm')) App.openRecurringScreen?.(false)
      else App.render?.()
    } else {
      App.render?.()
    }
  }

  App.postRecurringNow = function(id) {
    migrateRecurringLite()
    const r = (S.recurring || []).find(x => x.id === id)
    if (!r) return
    if (r.paused) { notify('รายการประจำนี้ถูกหยุดไว้', 'warn'); return }
    const info = nextOccurrence(r, { includeFuture: true })
    if (!info) { r.paused = true; persist(); notify('รายการประจำนี้ครบจำนวนรอบแล้ว', 'info'); return }
    if ((S.transactions || []).some(t => txMatchesOccurrence(t, r, info.occurrenceNo, info.scheduledDate))) {
      notify('รายการนี้ถูกบันทึกสำหรับรอบนี้แล้ว', 'warn')
      updateRecurringNext(r); persist(); return
    }
    const currentDate = today()
    // If the recurring due date is past or today, use today so the transaction
    // posts immediately. If the user deliberately pre-posts a future occurrence
    // (e.g. from the recurring management screen), keep the future date but mark
    // it scheduled=true so it does not affect the real ledger balance yet.
    const txDate = info.scheduledDate <= currentDate ? currentDate : info.scheduledDate
    const isFuturePost = txDate > currentDate
    const tx = {
      id: Calc.genId(),
      type: r.type || 'expense',
      amount: Number(r.amount || 0),
      walletId: r.walletId,
      categoryId: r.categoryId,
      merchant: r.name,
      note: 'รายการประจำ',
      date: txDate,
      ...(isFuturePost ? { scheduled: true } : {}),
      isRecurring: true,
      sourceRecurringId: id,
      recurringDueDate: info.scheduledDate,
      recurringOccurrenceNo: info.occurrenceNo,
      recurringInstanceKey: info.instanceKey,
      createdAt: new Date().toISOString(),
      createdSequence: nextTransactionCreationSequence(),
    }
    if (r.sharedExpense?.enabled) {
      const gross = Number(r.amount || 0)
      const myShare = Math.max(0, Math.min(gross, Number(r.sharedExpense.myShare || 0)))
      tx.sharedExpense = {
        enabled: true,
        mode: r.sharedExpense.mode || 'custom',
        peopleCount: Math.max(1, Number(r.sharedExpense.peopleCount || 2)),
        myShare,
        reimbursableAmount: Math.max(0, gross - myShare),
        status: 'pending',
      }
      tx.ledgerAmount = myShare
      tx.reimbursementStatus = 'pending'
      tx.remainingReimbursableAmount = tx.sharedExpense.reimbursableAmount
    }
    const err = App.validateTransactionDraft?.(tx)
    if (err) { notify(err, 'error'); return }
    const previousRec = { lastPostedAt: r.lastPostedAt, nextDueDate: r.nextDueDate, nextOccurrenceNo: r.nextOccurrenceNo }
    S.transactions.unshift(tx)
    r.lastPostedAt = info.scheduledDate  // บันทึกวันที่ due จริง ไม่ใช่วันที่กดปุ่ม
    updateRecurringNext(r)
    App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
    let saved = false
    try { saved = persist() === true } catch (_) {}
    if (!saved) {
      // persist() already showed the error. Keep memory equal to storage, so
      // the row does not look recorded and vanish on the next reload.
      S.transactions = (S.transactions || []).filter(row => row.id !== tx.id)
      Object.assign(r, previousRec)
      updateRecurringNext(r)
      App.recalculateWalletBalances?.({ save:false, recordSnapshot:false })
      App._refreshRecurringSurface()
      return
    }
    App._markNeedDone?.(id)
    window.MTSound?.play(tx.type === 'income' ? 'till' : 'paid')
    const refresh = () => App._refreshRecurringSurface()
    refresh()
    // One tap records it (spec §4.1 small bills), so เลิกทำ stays for 5 seconds.
    App._withUndo(`บันทึก “${r.name || 'รายการประจำ'}” แล้ว`, () => {
      S.transactions = (S.transactions || []).filter(row => row.id !== tx.id)
      Object.assign(r, previousRec)
      updateRecurringNext(r)
      App._unmarkNeedDone?.(id)
      App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
      try { persist('recurring-post-undo') } catch (_) {}
      refresh()
    }, () => {})
  }

  App.skipRecurringNow = function(id) {
    migrateRecurringLite()
    const r = (S.recurring || []).find(x => x.id === id)
    if (!r) return
    const info = nextOccurrence(r, { includeFuture: true })
    if (!info) { r.paused = true; persist(); notify('รายการประจำนี้ครบจำนวนรอบแล้ว', 'info'); return }

    // บันทึก state ก่อน skip สำหรับ undo
    const prevLastSkippedAt = r.lastSkippedAt
    const prevNextDueDate = r.nextDueDate
    const prevNextOccurrenceNo = r.nextOccurrenceNo

    addSkippedException(r, info)
    r.lastSkippedAt = today()
    updateRecurringNext(r)

    App._refreshRecurringSurface()

    App._withUndo(
      `ข้าม "${r.name}" แล้ว`,
      () => {
        removeSkippedException(r, info)
        r.lastSkippedAt = prevLastSkippedAt
        r.nextDueDate = prevNextDueDate
        r.nextOccurrenceNo = prevNextOccurrenceNo
        App._refreshRecurringSurface()
      },
      () => { try { persist() } catch (_) {} }
    )
  }
  App.skipRecurring = function(id) { App.skipRecurringNow(id) }

  // Delete flows have several feature-specific concerns (recurring rows,
  // upcoming bills, shared reimbursements, and presentation animation). Keep
  // one public entry point and let those features register ordered seams
  // instead of wrapping one another at module-evaluation time.
  App._deleteTxMiddleware ||= { confirm: [], sub: [] }
  App.registerDeleteTxMiddleware ||= function(kind, id, handler, { priority = 0 } = {}) {
    if (!['confirm', 'sub'].includes(kind) || !id || typeof handler !== 'function') return () => {}
    const list = App._deleteTxMiddleware[kind] ||= []
    const entry = { id, handler, priority: Number(priority) || 0 }
    const existing = list.findIndex(item => item.id === id)
    if (existing >= 0) list[existing] = entry
    else list.push(entry)
    list.sort((a, b) => b.priority - a.priority)
    return () => {
      const index = list.indexOf(entry)
      if (index >= 0) list.splice(index, 1)
    }
  }
  App._runDeleteTxMiddleware ||= function(kind, args, terminal) {
    const list = [...(App._deleteTxMiddleware?.[kind] || [])]
    let index = -1
    const next = () => {
      index += 1
      const entry = list[index]
      return entry ? entry.handler({ args, next }) : terminal(...args)
    }
    return next()
  }

  App.deleteTx = function() {
    const tx = (S.transactions || []).find(t => t.id === S.selectedTxId)
    if (isRecurringTx(tx)) { showRecurringDeleteChoice(tx); return }
    S.deleteConfirm = true
    App._renderTxDetail?.()
  }

  App._confirmDeleteTxCore = function() {
    const tx = (S.transactions || []).find(t => t.id === S.selectedTxId)
    if (isRecurringTx(tx)) { showRecurringDeleteChoice(tx); return }
    if (!tx) return
    if (tx.installmentGroupId) {
      App.showConfirm?.({
        title:'ลบรายการผ่อน', danger:true,
        body:'ต้องการลบเฉพาะงวดนี้ หรือทั้งชุดผ่อน? หากต้องการลบทั้งชุดให้ใช้ปุ่ม “ลบทั้งชุด” ในหน้า Installments',
        confirmLabel:'ลบงวดนี้',
        onConfirm() {
          const previousTransactions = S.transactions
          const previousWallets = cloneCommitValue(S.wallets || [])
          commitMutation({
            mutate: () => {
              S.transactions = (S.transactions || []).filter(t => t.id !== tx.id)
              S.deleteConfirm = false
              App.refreshTransactionRewardEstimates?.()
              App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
            },
            rollback: () => {
              S.transactions = previousTransactions
              S.wallets = previousWallets
            },
            onSuccess: () => {
              App.closeOverlay?.('overlay-tx-detail')
              App.render?.()
              notify('ลบงวดนี้แล้ว', 'success')
            },
          })
        }
      })
      return
    }
    const idx = (S.transactions || []).findIndex(t => t.id === tx.id)
    if (idx < 0) return
    const removed = S.transactions[idx]
    const label = removed.merchant || removed.note || App._findCat?.(removed.categoryId)?.label || (typeof moneyFmt === 'function' ? moneyFmt(removed.amount) : Calc.fmt(removed.amount))
    const previousTransactions = S.transactions.slice()
    const previousWallets = cloneCommitValue(S.wallets || [])
    const previousBnplPlans = cloneCommitValue(S.bnplPlans || [])
    const previousRewardLedger = S.rewardLedger
    const removedRewardRows = takeRewardReceivedRows(removed)
    const _removedBNPLPlan = typeof BNPL !== 'undefined' ? (S.bnplPlans || []).find(p => p.txId === removed.id) : null
    const _bnplUnlink = typeof BNPL !== 'undefined' ? BNPL.store.unlinkPaymentByTxId(removed.id) : null
    S.transactions.splice(idx, 1)
    const removedBnplPayments = takeBnplPlanPayments(_removedBNPLPlan)
    if (_removedBNPLPlan) S.bnplPlans = (S.bnplPlans || []).filter(p => p !== _removedBNPLPlan)
    S.deleteConfirm = false
    App.refreshTransactionRewardEstimates?.()
    App.recalculateWalletBalances?.({ save:false })
    App.closeOverlay?.('overlay-tx-detail')
    App.render?.()
    App._withUndo(
      removedBnplPayments.length ? `ลบ "${label}" และงวดที่จ่ายแล้ว ${removedBnplPayments.length} รายการ` : `ลบ "${label}" แล้ว`,
      () => {
        S.transactions.splice(idx, 0, removed)
        if (removedBnplPayments.length) S.transactions.push(...removedBnplPayments)
        restoreRewardReceivedRows(removedRewardRows)
        if (_removedBNPLPlan) S.bnplPlans = [_removedBNPLPlan, ...(S.bnplPlans || [])]
        if (_bnplUnlink) BNPL.store.relinkPayment(_bnplUnlink, removed.id)
        App.refreshTransactionRewardEstimates?.()
        App.recalculateWalletBalances?.({ save:false })
        App.render?.()
      },
      () => {
        commitMutation({
          mutate: () => { App.recalculateWalletBalances?.({ save:false, recordSnapshot:true }) },
          rollback: () => {
            S.transactions = previousTransactions
            S.wallets = previousWallets
            S.bnplPlans = previousBnplPlans
            S.rewardLedger = previousRewardLedger
            if (_bnplUnlink) BNPL.store.relinkPayment(_bnplUnlink, removed.id)
            App.refreshTransactionRewardEstimates?.()
            App.render?.()
          },
          onSuccess: () => {},
        })
      }
    )
  }

  App._deleteTxFromSubCore = function(id, backType = '', backId = '') {
    const tx = (S.transactions || []).find(t => t.id === id)
    if (!tx) return
    if (isRecurringTx(tx)) { showRecurringDeleteChoice(tx, { backType, backId }); return }
    const idx = (S.transactions || []).findIndex(t => t.id === id)
    if (idx < 0) return
    const removed = S.transactions[idx]
    const label = removed.merchant || removed.note || App._findCat?.(removed.categoryId)?.label || (typeof moneyFmt === 'function' ? moneyFmt(removed.amount) : Calc.fmt(removed.amount))
    const previousTransactions = S.transactions.slice()
    const previousWallets = cloneCommitValue(S.wallets || [])
    const previousBnplPlans = cloneCommitValue(S.bnplPlans || [])
    const previousRewardLedger = S.rewardLedger
    const removedRewardRows = takeRewardReceivedRows(removed)
    const _removedBNPLPlan = typeof BNPL !== 'undefined' ? (S.bnplPlans || []).find(p => p.txId === removed.id) : null
    const _bnplUnlink = typeof BNPL !== 'undefined' ? BNPL.store.unlinkPaymentByTxId(removed.id) : null
    S.transactions.splice(idx, 1)
    const removedBnplPayments = takeBnplPlanPayments(_removedBNPLPlan)
    if (_removedBNPLPlan) S.bnplPlans = (S.bnplPlans || []).filter(p => p !== _removedBNPLPlan)
    App.refreshTransactionRewardEstimates?.()
    App.recalculateWalletBalances?.({ save:false })
    if (backType === 'cc' && backId) App.openCCDetail?.(backId)
    else if (backType === 'wallet' && backId) App.openWalletDetail?.(backId)
    else App.closeSubScreen?.()
    App._withUndo(
      removedBnplPayments.length ? `ลบ "${label}" และงวดที่จ่ายแล้ว ${removedBnplPayments.length} รายการ` : `ลบ "${label}" แล้ว`,
      () => {
        S.transactions.splice(idx, 0, removed)
        if (removedBnplPayments.length) S.transactions.push(...removedBnplPayments)
        restoreRewardReceivedRows(removedRewardRows)
        if (_removedBNPLPlan) S.bnplPlans = [_removedBNPLPlan, ...(S.bnplPlans || [])]
        if (_bnplUnlink) BNPL.store.relinkPayment(_bnplUnlink, removed.id)
        App.refreshTransactionRewardEstimates?.()
        App.recalculateWalletBalances?.({ save:false })
        if (backType === 'cc' && backId) App.openCCDetail?.(backId)
        else if (backType === 'wallet' && backId) App.openWalletDetail?.(backId)
      },
      () => {
        commitMutation({
          mutate: () => { App.recalculateWalletBalances?.({ save:false, recordSnapshot:true }) },
          rollback: () => {
            S.transactions = previousTransactions
            S.wallets = previousWallets
            S.bnplPlans = previousBnplPlans
            S.rewardLedger = previousRewardLedger
            if (_bnplUnlink) BNPL.store.relinkPayment(_bnplUnlink, removed.id)
            App.refreshTransactionRewardEstimates?.()
          },
          onSuccess: () => {},
        })
      }
    )
  }

  App.confirmDeleteTx = function(...args) {
    return App._runDeleteTxMiddleware('confirm', args, (...innerArgs) => App._confirmDeleteTxCore(...innerArgs))
  }

  App.deleteTxFromSub = function(...args) {
    return App._runDeleteTxMiddleware('sub', args, (...innerArgs) => App._deleteTxFromSubCore(...innerArgs))
  }

  try { migrateRecurringLite() } catch (err) { console.warn('V6.5 recurring migration failed', err) }
})()

