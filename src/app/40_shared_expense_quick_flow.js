/* ============================================================
   Shared expense quick flow (final hook after all render wrappers)
   ============================================================ */
;(function(){
  'use strict'
  if (typeof App === 'undefined' || typeof S === 'undefined') return

  const esc = MTSafeRender.escapeHtml
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const round2 = n => Math.round((Number(n) || 0) * 100) / 100
  const defaultShared = () => ({ enabled:false, peopleCount:2, myShare:0, reimbursableAmount:0, status:'pending' })

  function txAmount() {
    return round2(Number(String(S.tx?.amount || '0').replace(/,/g, '')) || 0)
  }

  function normalizeShared() {
    S.tx ||= {}
    S.tx.sharedExpense ||= defaultShared()
    if (typeof App._normalizeSharedExpenseDraft === 'function') {
      S.tx.sharedExpense = App._normalizeSharedExpenseDraft(S.tx)
      return S.tx.sharedExpense
    }
    const amount = txAmount()
    const raw = S.tx.sharedExpense || {}
    if (!raw.enabled || S.tx.type !== 'expense' || S.tx.isInstallment) return defaultShared()
    const peopleCount = Math.max(1, Math.round(Number(raw.peopleCount || 2)))
    const equalShare = peopleCount > 1 ? round2(amount / peopleCount) : 0
    const rawMyShare = Number(raw.myShare)
    const myShare = Number.isFinite(rawMyShare) ? round2(Math.max(0, Math.min(amount, rawMyShare))) : equalShare
    return { enabled:true, mode:Math.abs(myShare - equalShare) > 0.005 ? 'custom' : 'equal', peopleCount, myShare, reimbursableAmount:round2(amount - myShare), status:raw.status || 'pending' }
  }

  App.setSharedExpenseEnabled = function(enabled) {
    const amount = txAmount()
    const peopleCount = Math.max(1, Number(S.tx?.sharedExpense?.peopleCount || 2))
    const myShare = enabled ? (peopleCount > 1 ? round2(amount / peopleCount) : 0) : 0
    S.tx ||= {}
    S.tx.sharedExpense = {
      enabled: !!enabled,
      mode: 'equal',
      peopleCount,
      myShare,
      reimbursableAmount: enabled ? round2(Math.max(0, amount - myShare)) : 0,
      status: 'pending',
    }
    if (enabled) {
      S.tx.isInstallment = false
      S.tx.installmentMonths = ''
    }
    App._renderAddTxDetail?.()
  }

  App.setSharedExpenseField = function(field, value) {
    S.tx ||= {}
    S.tx.sharedExpense ||= defaultShared()
    const amount = txAmount()
    const toNumber = v => Number(String(v ?? '').replace(/,/g, '')) || 0
    if (field === 'peopleCount') {
      S.tx.sharedExpense.peopleCount = Math.max(1, Math.min(99, Math.round(Number(value || 2))))
      S.tx.sharedExpense.myShare = S.tx.sharedExpense.peopleCount > 1 ? round2(amount / S.tx.sharedExpense.peopleCount) : 0
      S.tx.sharedExpense.mode = 'equal'
    } else if (field === 'myShare') {
      S.tx.sharedExpense.myShare = round2(Math.max(0, Math.min(amount, toNumber(value))))
      S.tx.sharedExpense.mode = 'custom'
    }
    S.tx.sharedExpense.reimbursableAmount = round2(Math.max(0, amount - Number(S.tx.sharedExpense.myShare || 0)))
    App._renderAddTxDetail?.()
  }

  App.openSharedExpenseReimbursement = function(txId, opts = {}) {
    const sourceTx = (S.transactions || []).find(t => t.id === txId)
    if (!sourceTx) return
    const settlement = App._syncSharedExpenseSettlement(txId) || App.getSharedReceivableForTx?.(txId) || App.getSharedExpenseSettlement(txId)
    const amount = round2(Number(opts.amount ?? settlement?.remaining ?? 0))
    if (!(amount > 0)) return
    const incomeCats = (S.categories?.income || []).filter(c => !c.archived)
    const preferredCat = incomeCats.find(c => /คืน|refund|other/i.test(`${c.id} ${c.label}`)) || incomeCats[0]
    const walletId = (S.wallets || []).find(w => w.type !== 'credit' && !w.archived)?.id || sourceTx.walletId || ''
    const splitBillId = opts.splitBillId || settlement?.splitBillId || sourceTx.splitBillId || ''
    const sourceName = opts.sourceName || sourceTx.merchant || sourceTx.note || 'บิลร่วม'
    S.txMode = 'add'
    S.editingTxId = null
    S.tx = {
      step: 'detail',
      type: 'income',
      amount: String(amount),
      calcOp: '',
      calcLeft: '',
      walletId,
      toWalletId: '',
      categoryId: preferredCat?.id || '',
      merchant: 'คืนเงินจากเพื่อน',
      channel: '',
      note: `รับคืนจาก ${sourceName}${settlement?.received ? ` (รับแล้ว ${money(settlement.received)})` : ''}`,
      date: getTODAY(),
      isRecurring: false,
      isInstallment: false,
      installmentMonths: '',
      sharedExpense: defaultShared(),
      rewardRuleIds: [],
      txSuggestedFields: {},
      rewardEstimate: null,
      rewardIncludePoints: true,
      rewardIncludeCashback: true,
      reimbursesSharedExpenseTxId: txId,
      reimbursementSource: splitBillId || sourceTx.splitBillId ? 'split_bill' : 'quick_shared',
      incomeTreatment: 'reimbursement',
      reimbursementSplitBillId: splitBillId || '',
      fromSplitPersonId: opts.fromSplitPersonId || '',
      toSplitPersonId: opts.toSplitPersonId || settlement?.ownerPersonId || sourceTx.splitBillOwnerPersonId || '',
    }
    App.closeOverlay?.('overlay-tx-detail')
    App._renderAddTxDetail?.()
    App.openOverlay?.('overlay-add-tx')
  }

  function injectSharedExpenseControls() {
    try {
      if (!S.tx || S.tx.type !== 'expense') return
      const box = document.getElementById('add-tx-content')
      if (!box || box.querySelector('.shared-expense-panel')) return
      if (S.tx.splitBillId || S.tx.splitBillPaybackId) return
      const gross = txAmount()
      const shared = normalizeShared()
      const disabled = S.tx.isInstallment === true
      const enabled = shared.enabled && !disabled
      const panel = document.createElement('div')
      panel.className = 'shared-expense-panel'
      panel.innerHTML = `
        <div class="shared-expense-head">
          <div>
            <div class="shared-expense-title">จ่ายแทน / หารกับเพื่อน</div>
          </div>
          <button type="button" class="toggle${enabled ? ' on' : ''}" ${disabled ? 'disabled' : ''} onclick="App.setSharedExpenseEnabled(${enabled ? 'false' : 'true'})" aria-label="สลับการจ่ายแทน / หารกับเพื่อน" aria-pressed="${enabled ? 'true' : 'false'}"></button>
        </div>
        ${disabled ? `<div class="form-hint">รายการผ่อนชำระยังไม่รองรับการหารบิลแบบเร็ว</div>` : ''}
        ${enabled ? `
          <div class="shared-expense-grid">
            <div><label class="form-label">จำนวนคนทั้งหมด</label><input class="form-input" type="number" min="1" max="99" inputmode="numeric" value="${esc(shared.peopleCount || 2)}" onchange="App.setSharedExpenseField('peopleCount', this.value)"></div>
            <div><label class="form-label">ส่วนของเรา</label><input class="form-input shared-expense-share-input" type="number" min="0" max="${esc(gross)}" step="0.01" inputmode="decimal" value="${esc(shared.myShare || '')}" onchange="App.setSharedExpenseField('myShare', this.value)"></div>
          </div>
          <div class="shared-expense-preview">
            <span>หักกระเป๋า <strong>${money(gross)}</strong></span>
            <span>เข้างบ <strong>${money(shared.myShare || 0)}</strong></span>
            <span>รอรับคืน <strong>${money(shared.reimbursableAmount || 0)}</strong></span>
          </div>
        ` : ''}
      `
      const target = box.querySelector('.ins-budget-chip')
        || box.querySelector('#cat-grid')?.closest('.form-group')
        || box.querySelector('#tx-channel')?.closest('.form-group')
        || box.querySelector('.amount-summary-card')
      target?.insertAdjacentElement('afterend', panel)
    } catch (err) {
      console.warn('shared expense controls failed', err)
    }
  }

  MTScreenHooks.register('addTransactionDetail', 'shared-expense.controls', function () {
    injectSharedExpenseControls()
  }, { priority: 140 })

  const prevGoToDetail = App._goToDetail?.bind(App)
  App._goToDetail = function(...args) {
    S.tx ||= {}
    S.tx.sharedExpense ||= defaultShared()
    return prevGoToDetail?.(...args)
  }

  const prevSetTxType = App._setTxType?.bind(App)
  App._setTxType = function(type) {
    if (type !== 'expense' && S.tx) {
      S.tx.sharedExpense = defaultShared()
      S.tx.splitBillId = ''
      S.tx.splitBillOwnerPersonId = ''
      S.tx.splitBillOwnerShare = 0
      S.tx.splitBillOwnerPaidAmount = 0
    }
    return prevSetTxType?.(type)
  }

  const prevToggleTxFlag = App._toggleTxFlag?.bind(App)
  App._toggleTxFlag = function(key) {
    const result = prevToggleTxFlag?.(key)
    if (key === 'isInstallment' && S.tx?.isInstallment && S.tx.sharedExpense?.enabled) {
      S.tx.sharedExpense = defaultShared()
      App._renderAddTxDetail?.()
    }
    return result
  }

  function finalizeSharedDelete({ closeDetail = false, backType = '', backId = '' } = {}) {
    App.refreshTransactionRewardEstimates?.()
    App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
    try { persist() } catch (_) {}
    if (closeDetail) App.closeOverlay?.('overlay-tx-detail')
    if (backType === 'cc' && backId) App.openCCDetail?.(backId)
    else if (backType === 'wallet' && backId) App.openWalletDetail?.(backId)
    else if (backType) App.closeSubScreen?.()
    else App.render?.()
  }

  function deleteTxOnly(tx) {
    S.transactions = (S.transactions || []).filter(t => t.id !== tx.id)
    S.rewardLedger = (S.rewardLedger || []).filter(r => r.transactionId !== tx.id)
    if (typeof BNPL !== 'undefined') {
      App._takeBnplPlanPayments?.((S.bnplPlans || []).find(p => p.txId === tx.id))
      S.bnplPlans = (S.bnplPlans || []).filter(p => p.txId !== tx.id)
      BNPL.store.unlinkPaymentByTxId(tx.id)
    }
    S.deleteConfirm = false
  }

  function openDeleteSharedSourceChoice(tx, context = {}) {
    const settlement = App.getSharedReceivableForTx?.(tx.id)
    const scheduledAware = App.getSharedExpenseReimbursements?.(tx.id, { includeScheduled:true }) || []
    const reimbursements = scheduledAware.length ? scheduledAware : (settlement?.reimbursements || [])
    if (!reimbursements.length) return false
    const refundTotal = reimbursements.reduce((s,t)=>s+Number(t.amount||0),0)
    const keepOnly = () => {
      deleteTxOnly(tx)
      finalizeSharedDelete({ ...context, closeDetail:true })
    }
    const deleteAll = () => {
      const ids = new Set([tx.id, ...reimbursements.map(t => t.id)])
      S.transactions = (S.transactions || []).filter(t => !ids.has(t.id))
      S.rewardLedger = (S.rewardLedger || []).filter(r => !ids.has(r.transactionId))
      if (typeof BNPL !== 'undefined') {
        ;(S.bnplPlans || []).filter(p => ids.has(p.txId)).forEach(p => App._takeBnplPlanPayments?.(p))
        S.bnplPlans = (S.bnplPlans || []).filter(p => !ids.has(p.txId))
        ids.forEach(_id => BNPL.store.unlinkPaymentByTxId(_id))
      }
      S.deleteConfirm = false
      finalizeSharedDelete({ ...context, closeDetail:true })
    }
    // Calm: the shared dialog; delete with refunds is the main action,
    // delete only this one is the extra, cancel last.
    if ((typeof App.showConfirm === 'function')) {
      App.showConfirm({
        title: 'ลบรายการที่มีเงินคืน',
        body: `รายการนี้มีเงินคืนผูกอยู่ ${reimbursements.length} รายการ รวม ${money(refundTotal)} ลบเงินคืนไปด้วย หรือเก็บเงินคืนไว้แล้วลบเฉพาะรายการนี้ก็ได้`,
        confirmLabel: 'ลบพร้อมเงินคืน',
        danger: true,
        extraLabel: 'ลบเฉพาะรายการนี้',
        extraDanger: true,
        onExtra: () => { keepOnly(); toast('ลบรายการแล้ว เงินคืนที่ผูกไว้ยังอยู่', 'success') },
        onConfirm: () => { deleteAll(); toast('ลบรายการพร้อมเงินคืนแล้ว', 'success') },
      })
      return true
    }
    document.getElementById('shared-delete-choice-overlay')?.remove()
    const el = document.createElement('div')
    el.id = 'shared-delete-choice-overlay'
    el.className = 'v23-confirm-overlay'
    el.innerHTML = `<div class="v23-confirm-sheet" role="alertdialog" aria-modal="true">
      <div class="v23-confirm-title">ลบรายการที่มีเงินคืน</div>
      <div class="v23-confirm-body">รายการนี้มีเงินคืนที่ผูกอยู่ ${reimbursements.length} รายการ รวม ${money(refundTotal)}</div>
      <div class="v23-confirm-actions" style="flex-direction:column">
        <button class="cm-btn ghost" data-action="keep">ลบเฉพาะรายการนี้</button>
        <button class="cm-btn v23-btn-danger" data-action="all">ลบพร้อมรายการรับคืน</button>
        <button class="cm-btn danger-soft" data-action="cancel">ยกเลิก</button>
      </div>
    </div>`
    document.body.appendChild(el)
    el.querySelector('[data-action="cancel"]').onclick = () => el.remove()
    el.querySelector('[data-action="keep"]').onclick = () => {
      el.remove()
      keepOnly()
      toast('ลบรายการแล้ว รายการรับคืนจะถูกแสดงเป็น orphan หากเปิดดูย้อนหลัง', 'success')
    }
    el.querySelector('[data-action="all"]').onclick = () => {
      el.remove()
      deleteAll()
      toast('ลบรายการพร้อมเงินคืนที่เกี่ยวข้องแล้ว', 'success')
    }
    return true
  }

  App.registerDeleteTxMiddleware?.('confirm', 'shared-reimbursement', ctx => {
    const tx = (S.transactions || []).find(t => t.id === S.selectedTxId)
    if (tx && App.isReimbursementTx?.(tx)) {
      const parentId = tx.reimbursesSharedExpenseTxId
      deleteTxOnly(tx)
      App._syncSharedExpenseSettlement?.(parentId)
      finalizeSharedDelete({ closeDetail:true })
      toast('ลบรายการรับคืนแล้ว และอัปเดตยอดค้างแล้ว', 'success')
      return true
    }
    if (tx && openDeleteSharedSourceChoice(tx, {})) return
    return ctx.next()
  }, { priority: 300 })

  App.registerDeleteTxMiddleware?.('sub', 'shared-reimbursement', ctx => {
    const [id, backType = '', backId = ''] = ctx.args
    const tx = (S.transactions || []).find(t => t.id === id)
    if (tx && App.isReimbursementTx?.(tx)) {
      const parentId = tx.reimbursesSharedExpenseTxId
      deleteTxOnly(tx)
      App._syncSharedExpenseSettlement?.(parentId)
      finalizeSharedDelete({ backType, backId })
      toast('ลบรายการรับคืนแล้ว และอัปเดตยอดค้างแล้ว', 'success')
      return true
    }
    if (tx && openDeleteSharedSourceChoice(tx, { backType, backId })) return
    return ctx.next()
  }, { priority: 300 })

  App.repairSharedExpenseData = function({ save = false } = {}) {
    let changed = 0
    ;(S.transactions || []).forEach(tx => {
      if (!tx) return
      if (tx.type === 'expense' && tx.sharedExpense?.enabled) {
        const shared = App._sharedExpenseFromTx?.(tx)
        if (shared && Math.abs(Number(tx.ledgerAmount || 0) - Number(shared.myShare || 0)) > 0.005) {
          tx.ledgerAmount = round2(shared.myShare)
          changed++
        }
      }
      if (tx.type === 'expense' && tx.splitBillId) {
        const share = Number(tx.splitBillOwnerShare ?? tx.ledgerAmount)
        if (Number.isFinite(share) && Math.abs(Number(tx.ledgerAmount || 0) - share) > 0.005) {
          // Marked once: counting it again would save and sync on every open.
          if (tx.splitBillMismatch !== true) { tx.splitBillMismatch = true; changed++ }
        }
      }
      if (tx.type === 'income' && tx.reimbursesSharedExpenseTxId) {
        if (tx.incomeTreatment !== 'reimbursement') { tx.incomeTreatment = 'reimbursement'; changed++ }
        if (!tx.reimbursementSource) {
          const parent = (S.transactions || []).find(row => row.id === tx.reimbursesSharedExpenseTxId)
          tx.reimbursementSource = parent?.splitBillId || tx.reimbursementSplitBillId ? 'split_bill' : 'quick_shared'
          changed++
        }
        if (!tx.reimbursementOrphaned) {
          const parent = (S.transactions || []).find(row => row.id === tx.reimbursesSharedExpenseTxId)
          if (!parent) { tx.reimbursementOrphaned = true; changed++ }
        }
      }
    })
    ;(S.transactions || []).forEach(tx => {
      if (tx?.type === 'expense' && (tx.sharedExpense?.enabled || tx.splitBillId)) App._syncSharedExpenseSettlement?.(tx.id)
    })
    if (changed && save) {
      App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
      try { persist() } catch (_) {}
    }
    return changed
  }

  const scheduleSharedExpenseRepair = () => {
    try { App.repairSharedExpenseData?.({ save:true }) } catch (err) { console.warn('shared expense repair failed', err) }
  }
  if (typeof requestIdleCallback === 'function') requestIdleCallback(scheduleSharedExpenseRepair, { timeout: 5000 })
  else setTimeout(scheduleSharedExpenseRepair, 3500)
})()

