;(function () {
  'use strict'

  // ── helpers ────────────────────────────────────────────────────────────────
  function genId() { return 'bnpl_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36) }
  function pad2(n) { return String(n).padStart(2, '0') }
  function todayStr() { return typeof getTODAY === 'function' ? getTODAY() : new Date().toISOString().slice(0, 10) }
  const SafeRender = globalThis.MTSafeRender || (typeof require === 'function' ? require('./safe_render.js') : null)
  const esc = SafeRender.escapeHtml
  const jsArg = SafeRender.jsArg
  function money(n) {
    if (typeof moneyFmt === 'function') return moneyFmt(Number(n) || 0)
    if (typeof Calc !== 'undefined' && Calc.fmt) return Calc.fmt(n)
    return '฿' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }
  function fmtDate(d) {
    if (!d) return ''
    try {
      const [y, m, day] = d.split('-').map(Number)
      const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
      return `${day} ${months[m - 1]} ${y + 543}`
    } catch (_) { return d }
  }
  function addMonths(dateStr, months) {
    const [y, m, d] = String(dateStr || '').slice(0, 10).split('-').map(Number)
    if (!y || !m || !d) return dateStr
    let newM = (m - 1) + months
    let newY = y + Math.floor(newM / 12)
    newM = ((newM % 12) + 12) % 12
    const maxDay = new Date(newY, newM + 1, 0).getDate()
    return `${newY}-${pad2(newM + 1)}-${pad2(Math.min(d, maxDay))}`
  }
  // Calm Minimal (the default look) when ui-v2 is on and the icon module is loaded.
  // The pay-off switch is a checkbox in the legacy modal and a cm-toggle in Calm.
  function payoffChecked() {
    const el = typeof document !== 'undefined' ? document.getElementById('bnpl-payoff-all') : null
    if (!el) return false
    return el.type === 'checkbox' ? !!el.checked : el.getAttribute('aria-checked') === 'true'
  }
  function daysBetween(a, b) {
    return Math.round((new Date(a) - new Date(b)) / 86400000)
  }

  // ── BNPLCalc ────────────────────────────────────────────────────────────────
  const BNPLCalc = {
    MAX_INSTALLMENTS: 600,

    normalizeInstallments(value, min = 1) {
      const raw = typeof value === 'string' ? value.trim() : value
      if (raw === '' || raw === null || raw === undefined) return null
      const n = Number(raw)
      return Number.isSafeInteger(n) && n >= min && n <= BNPLCalc.MAX_INSTALLMENTS ? n : null
    },

    distributeAmounts(totalAmount, installments) {
      const total = Math.round(Number(totalAmount) * 100) / 100
      const n = BNPLCalc.normalizeInstallments(installments, 1)
      if (!Number.isFinite(total) || total < 0 || n === null) return []
      const unitAmt = Math.floor((total / n) * 100) / 100
      return Array.from({ length:n }, (_, index) => index === n - 1
        ? Math.round((total - unitAmt * (n - 1)) * 100) / 100
        : unitAmt)
    },

    buildSchedule(totalAmount, installments, purchaseDate, payDay) {
      const total = Number(totalAmount)
      const n = BNPLCalc.normalizeInstallments(installments, 1)
      if (!Number.isFinite(total) || total < 0 || n === null) return []
      const amounts = BNPLCalc.distributeAmounts(total, n)
      return Array.from({ length: n }, (_, i) => {
        // If payDay is set, use that fixed day-of-month instead of purchase day
        let dueDate = addMonths(purchaseDate, i + 1)
        if (payDay && payDay >= 1 && payDay <= 28) {
          dueDate = dueDate.slice(0, 8) + String(payDay).padStart(2, '0')
        }
        return { no: i + 1, dueDate, amount: amounts[i], paidTxId: null }
      })
    },

    rebuildSchedulePreservingPayments(plan, totalAmount, installments, payDay) {
      const newTotal = Math.round(Number(totalAmount) * 100) / 100
      const newN = BNPLCalc.normalizeInstallments(installments, 1)
      if (!(newTotal > 0) || newN === null) return { error:'invalid_values' }
      const oldSchedule = Array.isArray(plan?.schedule) ? plan.schedule : []
      const paidByNo = new Map(oldSchedule.filter(row => row?.paidTxId).map(row => [Number(row.no), row]))
      const maxPaidNo = Math.max(0, ...paidByNo.keys())
      if (newN < maxPaidNo) return { error:'installments_below_paid' }
      const paidTotal = Math.round([...paidByNo.values()].reduce((sum, row) => sum + Math.max(0, Number(row.amount || 0)), 0) * 100) / 100
      if (newTotal + 0.005 < paidTotal) return { error:'total_below_paid', paidTotal }

      const datedSchedule = BNPLCalc.buildSchedule(newTotal, newN, plan?.purchaseDate || todayStr(), payDay)
      const unpaidRows = datedSchedule.filter(row => !paidByNo.has(row.no))
      const remainingTotal = Math.round((newTotal - paidTotal) * 100) / 100
      if (!unpaidRows.length && Math.abs(remainingTotal) > 0.005) return { error:'paid_plan_total_locked', paidTotal }
      if (unpaidRows.length && remainingTotal <= 0) return { error:'zero_remaining_with_unpaid', paidTotal }
      const unpaidAmounts = unpaidRows.length ? BNPLCalc.distributeAmounts(remainingTotal, unpaidRows.length) : []
      let unpaidIndex = 0
      const schedule = datedSchedule.map(row => {
        const paid = paidByNo.get(row.no)
        if (paid) return { ...paid, no:row.no }
        return { ...row, amount:unpaidAmounts[unpaidIndex++] }
      })
      return { schedule, totalAmount:newTotal, installments:newN, paidTotal }
    },
    getUsedCredit(wallet) {
      return Math.abs(Math.min(0, Number(wallet?.balance || 0)))
    },
    getAvailableCredit(wallet) {
      const limit = Number(wallet?.creditLimit || 0)
      return Math.max(0, limit + Number(wallet?.balance || 0))
    },
    getUsagePct(wallet) {
      const limit = Number(wallet?.creditLimit || 0)
      if (limit <= 0) return 0
      return Math.min(100, Math.round(BNPLCalc.getUsedCredit(wallet) / limit * 100))
    },
  }

  // ── BNPLStore ───────────────────────────────────────────────────────────────
  const BNPLStore = {
    getAll() { return (typeof S !== 'undefined' ? S.bnplPlans : null) || [] },
    getActive() { return BNPLStore.getAll().filter(p => p.status === 'active') },
    getByWallet(walletId) { return BNPLStore.getAll().filter(p => p.walletId === walletId) },
    getById(id) { return BNPLStore.getAll().find(p => p.id === id) || null },

    getRemainingAmount(plan) {
      return (plan?.schedule || []).filter(s => !s.paidTxId).reduce((sum, s) => sum + Number(s.amount || 0), 0)
    },

    createPlan({ walletId, txId, merchant, purchaseDate, totalAmount, installments }, { save = true } = {}) {
      const wallet = (typeof S !== 'undefined' ? S.wallets : [])?.find(w => w.id === walletId)
      const payDay = wallet?.payDay || null
      const total = Math.round(Number(totalAmount) * 100) / 100
      const n = BNPLCalc.normalizeInstallments(installments, 2)
      if (!(total > 0) || !Number.isFinite(total)) return { error:'invalid_values' }
      if (n === null) return { error:'invalid_installments' }
      const plan = {
        id: genId(),
        walletId,
        txId,
        merchant: merchant || '',
        purchaseDate: purchaseDate || todayStr(),
        totalAmount: total,
        installments: n,
        interestRate: 0,
        schedule: BNPLCalc.buildSchedule(total, n, purchaseDate || todayStr(), payDay),
        status: 'active',
        createdAt: new Date().toISOString(),
      }
      if (typeof S !== 'undefined') {
        S.bnplPlans = S.bnplPlans || []
        S.bnplPlans.unshift(plan)
      }
      if (save && typeof persist === 'function') persist()
      return plan
    },

    payInstallment(planId, no, { walletId: sourceWalletId, date } = {}) {
      const plan = BNPLStore.getById(planId)
      if (!plan) return null
      const targetNo = Number(no)
      const item = plan.schedule.find(s => Number(s.no) === targetNo)
      if (!item || item.paidTxId) return null

      // Defense-in-depth: validate source wallet type
      const sourceWallet = (typeof S !== 'undefined' ? S.wallets : [])?.find(w => w.id === sourceWalletId)
      const validSourceTypes = new Set(['bank', 'cash', 'ewallet', 'saving'])
      if (!sourceWallet || !validSourceTypes.has(sourceWallet.type)) {
        console.warn('[BNPL] payInstallment: invalid source wallet')
        return null
      }
      const paymentDate = date || todayStr()
      if (paymentDate > todayStr() || paymentDate < String(plan.purchaseDate || '')) return null

      const txId = 'tx_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
      const tx = {
        id: txId,
        type: 'bnpl_payment',
        amount: Number(item.amount),
        walletId: sourceWalletId,
        toWalletId: plan.walletId,
        bnplPlanId: planId,
        bnplInstallmentNo: no,
        date: paymentDate,
        note: `จ่ายงวด ${no}/${plan.installments} ${plan.merchant || 'BNPL'}`.trim(),
      }
      if (typeof S !== 'undefined') {
        S.transactions = S.transactions || []
        S.transactions.unshift(tx)
      }

      item.paidTxId = txId
      if (plan.schedule.every(s => s.paidTxId)) plan.status = 'paid_off'

      try { App?.recalculateWalletBalances?.({ save: false }) } catch (_) {}
      if (typeof persist === 'function') persist()
      return tx
    },

    deletePlan(planId) {
      if (typeof S === 'undefined') return
      S.bnplPlans = (S.bnplPlans || []).filter(p => p.id !== planId)
      if (typeof persist === 'function') persist()
    },

    // ── H1: unlink installment(s) when their bnpl_payment tx is deleted ──
    // Clears every schedule item whose paidTxId === txId (single pay OR payoff-all
    // share one txId). Returns an undo token, or null if nothing matched.
    unlinkPaymentByTxId(txId) {
      if (typeof S === 'undefined' || !txId) return null
      for (const plan of (S.bnplPlans || [])) {
        const items = (plan.schedule || []).filter(s => s.paidTxId === txId)
        if (items.length) {
          const prevStatus = plan.status
          items.forEach(it => { it.paidTxId = null })
          if (plan.status === 'paid_off') plan.status = 'active'
          return { planId: plan.id, nos: items.map(i => i.no), prevStatus }
        }
      }
      return null
    },

    // Undo counterpart: re-link paidTxId on the captured installments + restore status.
    relinkPayment(token, txId) {
      if (!token || typeof S === 'undefined') return
      const plan = (S.bnplPlans || []).find(p => p.id === token.planId)
      if (!plan) return
      ;(token.nos || []).forEach(no => {
        const item = (plan.schedule || []).find(s => s.no === no)
        if (item) item.paidTxId = txId
      })
      if (token.prevStatus) plan.status = token.prevStatus
    },

    // ── M2: pay off all remaining installments in one transaction ──
    payoffAll(planId, { walletId: sourceWalletId, date } = {}) {
      const plan = BNPLStore.getById(planId)
      if (!plan) return null
      const unpaid = plan.schedule.filter(s => !s.paidTxId)
      if (!unpaid.length) return null

      const sourceWallet = (typeof S !== 'undefined' ? S.wallets : [])?.find(w => w.id === sourceWalletId)
      const validSourceTypes = new Set(['bank', 'cash', 'ewallet', 'saving'])
      if (!sourceWallet || !validSourceTypes.has(sourceWallet.type)) {
        console.warn('[BNPL] payoffAll: invalid source wallet')
        return null
      }
      const paymentDate = date || todayStr()
      if (paymentDate > todayStr() || paymentDate < String(plan.purchaseDate || '')) return null

      const total = Math.round(unpaid.reduce((s, i) => s + Number(i.amount || 0), 0) * 100) / 100
      const txId = 'tx_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
      const tx = {
        id: txId,
        type: 'bnpl_payment',
        amount: Number(total),
        walletId: sourceWalletId,
        toWalletId: plan.walletId,
        bnplPlanId: planId,
        bnplPayoffAll: true,
        date: paymentDate,
        note: `ปิดยอดทั้งหมด ${plan.merchant || 'BNPL'}`.trim(),
      }
      if (typeof S !== 'undefined') {
        S.transactions = S.transactions || []
        S.transactions.unshift(tx)
      }
      unpaid.forEach(i => { i.paidTxId = txId })
      plan.status = 'paid_off'

      try { App?.recalculateWalletBalances?.({ save: false }) } catch (_) {}
      if (typeof persist === 'function') persist()
      return tx
    },

    // ── M3: edit an existing plan (merchant / total / installments) ──
    // Rebuilds the schedule when total or installment count changes, preserving
    // already-paid installments, and syncs the source expense tx amount/merchant.
    updatePlan(planId, { merchant, totalAmount, installments } = {}) {
      const plan = BNPLStore.getById(planId)
      if (!plan) return null
      const srcTx = (typeof S !== 'undefined' ? S.transactions : [])?.find(t => t.id === plan.txId)
      const newTotal = totalAmount != null && totalAmount !== '' ? Number(totalAmount) : Number(plan.totalAmount)
      const rawN = installments != null && installments !== '' ? installments : plan.installments
      const newN = BNPLCalc.normalizeInstallments(rawN, 2)
      if (!(newTotal > 0) || !Number.isFinite(newTotal)) return { error:'invalid_values' }
      if (newN === null) return { error:'invalid_installments' }
      const structureChanged = newTotal !== plan.totalAmount || newN !== plan.installments
      let rebuilt = null
      if (structureChanged) {
        const wallet = (typeof S !== 'undefined' ? S.wallets : [])?.find(w => w.id === plan.walletId)
        rebuilt = BNPLCalc.rebuildSchedulePreservingPayments(plan, newTotal, newN, wallet?.payDay || null)
        if (rebuilt.error) return rebuilt
      }
      if (merchant !== undefined) {
        plan.merchant = merchant
        if (srcTx) srcTx.merchant = merchant
      }
      if (rebuilt) {
        plan.schedule = rebuilt.schedule
        plan.totalAmount = rebuilt.totalAmount
        plan.installments = rebuilt.installments
        plan.status = plan.schedule.every(s => s.paidTxId) ? 'paid_off' : 'active'
        if (srcTx && rebuilt.totalAmount !== Number(srcTx.amount)) {
          srcTx.amount = rebuilt.totalAmount
          delete srcTx.ledgerAmount
          srcTx.ledgerAmount = typeof App !== 'undefined' && typeof App._expectedLedgerAmountForTx === 'function'
            ? App._expectedLedgerAmountForTx(srcTx)
            : rebuilt.totalAmount
        }
      }
      try { App?.recalculateWalletBalances?.({ save: false }) } catch (_) {}
      if (typeof persist === 'function') persist()
      return plan
    },

    getUpcomingInstallments(days = 60) {
      const t = todayStr()
      const result = []
      BNPLStore.getActive().forEach(plan => {
        const wallet = (typeof S !== 'undefined' ? S.wallets : [])?.find(w => w.id === plan.walletId)
        plan.schedule.forEach(item => {
          if (item.paidTxId) return
          const diff = daysBetween(item.dueDate, t) // positive = future
          if (diff <= days && diff >= -90) {
            result.push({
              planId: plan.id,
              no: item.no,
              installments: plan.installments,
              dueDate: item.dueDate,
              amount: item.amount,
              merchant: plan.merchant,
              walletId: plan.walletId,
              walletName: wallet?.name || 'BNPL',
              isOverdue: item.dueDate < t,
            })
          }
        })
      })
      return result.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    },
  }

  // ── BNPLui ─────────────────────────────────────────────────────────────────
  const BNPLui = {

    // ── Plan list sub-screen ──
    openPlanList(walletId) {
      if (typeof App === 'undefined' || typeof S === 'undefined') return
      S._bnplPlanListWalletId = walletId
      const wallet = S.wallets?.find(w => w.id === walletId) || {}
      App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${window.MTIcons.glyph('chevL', 22)}</button><h2>${esc(wallet.name || 'BNPL')}</h2><button type="button" class="cm-btn text sm bnpl-head-edit" onclick="App.openWalletForm(${jsArg(walletId)})">แก้ไข</button></div><div class="sub-scroll bnpl-calm"><div id="bnpl-plan-hero">${BNPLui._calmHeroHtml(wallet)}</div><div id="bnpl-plans-content">${BNPLui._calmPlanListHtml(walletId)}</div></div>`)
    },

    // Re-render plan list (+ history) and hero in-place without closing the sub-screen.
    _refreshPlanScreen() {
      const walletId = typeof S !== 'undefined' ? S._bnplPlanListWalletId : null
      if (!walletId) return
      const plansEl = document.getElementById('bnpl-plans-content')
      if (plansEl) plansEl.innerHTML = BNPLui._calmPlanListHtml(walletId)
      const heroEl = document.getElementById('bnpl-plan-hero')
      const w = typeof S !== 'undefined' ? S.wallets?.find(x => x.id === walletId) : null
      if (heroEl && w) heroEl.innerHTML = BNPLui._calmHeroHtml(w)
    },

    closePlanList() {
      if (typeof App !== 'undefined') App.closeSubScreen?.()
      if (typeof S !== 'undefined') S._bnplPlanListWalletId = null
    },

    // ── Pay installment modal ──
    openPayModal(planId, no) {
      const plan = BNPLStore.getById(planId)
      if (!plan) return
      const targetNo = Number(no)
      const item = plan.schedule.find(s => Number(s.no) === targetNo)
      if (!item || item.paidTxId) return
      App.openDynamicSheet('bnpl-pay-sheet', 'จ่ายงวด', BNPLui._calmPayHtml(plan, item))
    },

    // M2: live-update amount/subtitle when toggling pay-off-all
    _togglePayoff(planId, no) {
      const plan = BNPLStore.getById(planId)
      if (!plan) return
      const targetNo = Number(no)
      const item = plan.schedule.find(s => Number(s.no) === targetNo)
      const payoff = payoffChecked()
      const remaining = plan.schedule.filter(s => !s.paidTxId)
      const remainingTotal = remaining.reduce((s, i) => s + Number(i.amount || 0), 0)
      const amountEl = document.getElementById('bnpl-pay-amount')
      const subEl = document.getElementById('bnpl-pay-sub')
      const total = payoff ? remainingTotal : Number(item?.amount || 0)
      if (amountEl) amountEl.textContent = money(total)
      {
        if (subEl) subEl.textContent = payoff ? `ปิดยอดทั้งหมด ${remaining.length} งวด · ${plan.merchant || 'BNPL'}` : `จ่ายงวด ${targetNo} จาก ${plan.installments} · ${plan.merchant || 'BNPL'}`
        const submit = document.getElementById('bnpl-pay-submit')
        if (submit) submit.textContent = `${payoff ? 'ยืนยันปิดยอด' : 'ยืนยันจ่าย'} ${money(total)}`
        return
      }
    },

    _confirmPay(planId, no) {
      const targetNo = Number(no)
      const notify = (msg, type = 'info') => {
        try {
          if (typeof toast === 'function') toast(msg, type)
          else if (typeof App !== 'undefined') App.showToast?.(msg, type)
        } catch (_) {}
      }
      const sourceWalletId = document.getElementById('bnpl-pay-wallet')?.value
      const date = document.getElementById('bnpl-pay-date')?.value
      if (!sourceWalletId) {
        if (typeof App !== 'undefined' && App._showFieldError) App._showFieldError('bnpl-pay-wallet', 'กรุณาเลือกบัญชีที่จ่าย')
        else notify('กรุณาเลือกบัญชีที่จ่าย', 'error')
        return
      }
      const payoff = payoffChecked()
      const tx = payoff
        ? BNPLStore.payoffAll(planId, { walletId: sourceWalletId, date })
        : BNPLStore.payInstallment(planId, targetNo, { walletId: sourceWalletId, date })
      if (!tx) {
        const plan = BNPLStore.getById(planId)
        const today = todayStr()
        const errMsg = !date
          ? 'กรุณาเลือกวันที่ชำระ'
          : date > today
            ? 'วันที่ชำระต้องไม่เกินวันนี้'
            : (plan?.purchaseDate && date < plan.purchaseDate)
              ? 'วันที่ชำระต้องไม่ก่อนวันที่ซื้อ'
              : 'ไม่สามารถบันทึกการชำระได้ กรุณาตรวจสอบข้อมูล'
        if (typeof App !== 'undefined' && App._showFieldError) App._showFieldError('bnpl-pay-date', errMsg)
        else notify(errMsg, 'error')
        return
      }
      BNPLui.closePayModal()
      BNPLui._refreshPlanScreen()
      try { App?.render?.() } catch (_) {}
      notify(payoff ? 'ปิดยอดทั้งหมดแล้ว' : 'บันทึกการชำระงวดแล้ว', 'success')
      // Last instalment paid: the plan is done, a milestone (spec §6.1 Confetti).
      const plan = BNPLStore.getById(planId)
      if (window.MTMotion && plan && plan.schedule.every(s => s.paidTxId)) {
        requestAnimationFrame(() => {
          const at = document.querySelector('#sub-screen .bnpl-calm, #sub-screen .sub-scroll')
          if (at) window.MTMotion.confettiAt(at.querySelector('.cm-hero') || at)
          else window.MTMotion.confetti(window.innerWidth / 2, window.innerHeight / 3)
        })
      }
    },

    closePayModal() {
      if (document.getElementById('bnpl-pay-sheet') && typeof App !== 'undefined') App.closeDynamicSheet?.('bnpl-pay-sheet')
    },

    // ── M3: edit plan modal ──
    openEditPlan(planId) {
      const plan = BNPLStore.getById(planId)
      if (!plan) return
      App.openDynamicSheet('bnpl-edit-sheet', 'แก้ไขแผนผ่อน', BNPLui._calmEditHtml(plan))
    },

    _confirmEdit(planId) {
      const notify = (msg, type = 'info') => {
        try {
          if (typeof toast === 'function') toast(msg, type)
          else if (typeof App !== 'undefined') App.showToast?.(msg, type)
        } catch (_) {}
      }
      const merchant = document.getElementById('bnpl-edit-merchant')?.value ?? ''
      const totalAmount = document.getElementById('bnpl-edit-total')?.value
      const installments = document.getElementById('bnpl-edit-installments')?.value
      const result = BNPLStore.updatePlan(planId, { merchant, totalAmount, installments })
      if (result && result.error) {
        const msg = result.error === 'installments_below_paid'
          ? 'ลดจำนวนงวดต่ำกว่างวดที่จ่ายแล้วไม่ได้'
          : result.error === 'total_below_paid'
            ? `ยอดรวมต้องไม่น้อยกว่ายอดที่จ่ายแล้ว ${money(result.paidTotal)}`
            : result.error === 'paid_plan_total_locked'
              ? 'แผนที่จ่ายครบแล้วเปลี่ยนยอดรวมไม่ได้'
              : result.error === 'zero_remaining_with_unpaid'
                ? 'หากยอดคงเหลือเป็นศูนย์ ต้องลดจำนวนงวดให้เท่ากับงวดที่จ่ายแล้ว'
                : 'กรุณากรอกยอดรวมและจำนวนงวดให้ถูกต้อง'
        const fieldId = (result.error === 'installments_below_paid' || result.error === 'zero_remaining_with_unpaid')
          ? 'bnpl-edit-installments'
          : 'bnpl-edit-total'
        if (typeof App !== 'undefined' && App._showFieldError) App._showFieldError(fieldId, msg)
        else notify(msg, 'error')
        return
      }
      if (result) {
        BNPLui.closeEditModal()
        BNPLui._refreshPlanScreen()
        try { App?.render?.() } catch (_) {}
        notify('แก้ไขแผนแล้ว', 'success')
      }
    },

    closeEditModal() {
      if (document.getElementById('bnpl-edit-sheet') && typeof App !== 'undefined') App.closeDynamicSheet?.('bnpl-edit-sheet')
    },

    // ── Calm Minimal (gap atlas "BNPL · หน้าแผนผ่อน, จ่ายงวด, แก้ไขแผน") ──
    // Summary card + plan rows on the sub-screen; the schedule, payment,
    // edit, paid-off and history views are sheets. Same store calls and
    // input ids as the legacy modals (bnpl-pay-wallet, bnpl-pay-date,
    // bnpl-payoff-all, bnpl-edit-*).
    _calmPlanRow(plan, opts = {}) {
      const I = window.MTIcons
      const t = todayStr()
      const paidCount = plan.schedule.filter(s => s.paidTxId).length
      const next = plan.schedule.find(s => !s.paidTxId)
      const pct = Math.round(paidCount / Math.max(1, plan.installments) * 100)
      const overdue = !!next && next.dueDate < t
      const sub = next
        ? `งวด ${paidCount}/${plan.installments} · ${overdue ? 'เกินกำหนด ' : 'ถัดไป '}${fmtDate(next.dueDate)}`
        : `ซื้อ ${fmtDate(plan.purchaseDate)} · ${plan.installments} งวด`
      const value = next && !opts.done ? money(next.amount) : money(plan.totalAmount)
      // Progress ring with n/N in place of the tile (spec §6.1); the meter stays when motion_v2.js is missing.
      const ring = !opts.done && typeof App !== 'undefined' && App._cmRing && window.MTMotion
        ? App._cmRing(pct, { size: 44, label: `${paidCount}/${plan.installments}`, aria: `จ่ายแล้ว ${paidCount} จาก ${plan.installments} งวด`, tone: overdue ? 'expense' : 'primary', key: `bnpl:${plan.id}:${paidCount}` })
        : ''
      return `<button type="button" class="cm-row bnpl-plan-row${overdue ? ' is-overdue' : ''}" data-plan-id="${esc(plan.id)}" onclick="BNPL.ui.openPlanSheet(${jsArg(plan.id)})">${ring || I.tile(opts.done ? 'success' : 'shopping', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">${esc(plan.merchant || 'ไม่ระบุร้าน')}</span><span class="cm-row-sub">${esc(sub)}</span>${opts.done || ring ? '' : `<span class="cm-meter bnpl-thin" role="progressbar" aria-label="จ่ายแล้ว ${paidCount} จาก ${plan.installments} งวด" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" style="--v:${pct}%"><i></i></span>`}</span><span class="cm-row-value${overdue ? ' is-overdue' : ''}">${value}</span><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>`
    },

    _calmHeroHtml(wallet) {
      const used = BNPLCalc.getUsedCredit(wallet)
      const avail = BNPLCalc.getAvailableCredit(wallet)
      const pct = BNPLCalc.getUsagePct(wallet)
      const active = BNPLStore.getByWallet(wallet.id).filter(p => p.status === 'active')
      const next = active
        .flatMap(p => p.schedule.filter(s => !s.paidTxId))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
      const meta = [active.length ? `${active.length} แผน` : 'ไม่มีแผนที่ผ่อนอยู่', next ? `งวดถัดไป ${fmtDate(next.dueDate)} · ${money(next.amount)}` : ''].filter(Boolean).join(' · ')
      const tone = pct > 90 ? 'over' : pct > 70 ? 'warn' : 'ok'
      const limit = wallet.creditLimit
        ? `<span class="cm-meter ${tone}" role="progressbar" aria-label="ใช้วงเงิน" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" style="--v:${Math.min(100, pct).toFixed(0)}%"><i></i></span><div class="bnpl-hero-line"><span>${esc(`ใช้ ${pct.toFixed(0)}% ของวงเงิน ${money(wallet.creditLimit)}`)}</span><b>${esc(`เหลือ ${money(avail)}`)}</b></div>`
        : '<p class="cm-caption bnpl-hero-meta">ไม่ได้ตั้งวงเงิน</p>'
      return `<div class="cm-card pad bnpl-hero-calm"><div class="bnpl-hero-top"><span class="cm-caption">ยอดค้างผ่อน</span><b class="cm-num bnpl-hero-amount">${money(used)}</b><span class="cm-caption">${esc(meta)}</span></div>${limit}</div>`
    },

    _calmPlanListHtml(walletId) {
      const I = window.MTIcons
      const plans = BNPLStore.getByWallet(walletId)
      const active = plans.filter(p => p.status === 'active')
        .sort((a, b) => String(a.schedule.find(s => !s.paidTxId)?.dueDate || '').localeCompare(String(b.schedule.find(s => !s.paidTxId)?.dueDate || '')))
      const done = plans.filter(p => p.status === 'paid_off')
      const history = ((typeof S !== 'undefined' ? S.transactions : []) || []).filter(t => t.type === 'bnpl_payment' && t.toWalletId === walletId)
      if (!active.length && !done.length) {
        return `<div class="cm-empty bnpl-empty">${I.tile('shopping', { size: 'lg' })}<b>ยังไม่มีแผนผ่อน</b><p>บันทึกรายจ่ายด้วยกระเป๋านี้แล้วเลือกจำนวนงวด แผนผ่อนจะขึ้นที่นี่</p></div>`
      }
      const activeHtml = active.length
        ? `<div class="cm-label">กำลังผ่อน</div><div class="cm-card bnpl-plan-list">${active.map(p => BNPLui._calmPlanRow(p)).join('')}</div>`
        : ''
      const more = [
        done.length ? `<button type="button" class="cm-row bnpl-more-row" onclick="BNPL.ui.openDonePlans(${jsArg(walletId)})">${I.tile('success', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">ชำระครบแล้ว</span><span class="cm-row-sub">${done.length} แผน</span></span><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>` : '',
        history.length ? `<button type="button" class="cm-row bnpl-more-row" onclick="BNPL.ui.openPaymentHistory(${jsArg(walletId)})">${I.tile('clock', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">ประวัติการจ่าย</span><span class="cm-row-sub">${history.length} รายการ</span></span><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>` : '',
      ].filter(Boolean).join('')
      return `${activeHtml}${more ? `<div class="cm-label">อื่น ๆ</div><div class="cm-card">${more}</div>` : ''}`
    },

    openPlanSheet(planId) {
      const plan = BNPLStore.getById(planId)
      if (!plan || typeof App === 'undefined') return
      const t = todayStr()
      const paid = plan.schedule.filter(s => s.paidTxId)
      const paidTotal = paid.reduce((sum, s) => sum + Number(s.amount || 0), 0)
      const remaining = BNPLStore.getRemainingAmount(plan)
      const next = plan.schedule.find(s => !s.paidTxId)
      const SHOW = 4
      const nextIdx = next ? plan.schedule.indexOf(next) : plan.schedule.length
      const start = Math.max(0, Math.min(nextIdx, plan.schedule.length - SHOW))
      const rows = plan.schedule.map((s, i) => {
        const isPaid = !!s.paidTxId
        const isOver = !isPaid && s.dueDate < t
        const badge = isPaid ? '<span class="cm-badge income">จ่ายแล้ว</span>'
          : isOver ? '<span class="cm-badge expense">เกินกำหนด</span>'
          : s === next ? '<span class="cm-badge primary">ถัดไป</span>' : ''
        const hidden = i < start || i >= start + SHOW
        return `<div class="cm-row bnpl-sched-row${isPaid ? ' is-paid' : ''}${hidden ? ' is-extra' : ''}"><span class="cm-row-main"><span class="cm-row-title">งวด ${s.no}/${plan.installments}</span><span class="cm-row-sub">${fmtDate(s.dueDate)}</span></span>${badge}<span class="cm-row-value">${money(s.amount)}</span></div>`
      }).join('')
      const extra = plan.schedule.length - Math.min(SHOW, plan.schedule.length)
      const moreBtn = extra > 0 ? `<button type="button" class="cm-btn text sm bnpl-sched-more" onclick="this.closest('.bnpl-sched').classList.add('show-all');this.remove()">ดูอีก ${extra} งวด</button>` : ''
      const pay = next && plan.status === 'active'
        ? `<button type="button" class="cm-btn bnpl-sheet-primary" onclick="BNPL.ui._calmPayFromSheet(${jsArg(plan.id)},${next.no})">จ่ายงวด ${next.no}/${plan.installments} · ${money(next.amount)}</button>`
        : '<p class="cm-caption bnpl-sheet-done">ชำระครบทุกงวดแล้ว</p>'
      App.openDynamicSheet('bnpl-plan-sheet', plan.merchant || 'แผนผ่อน', `<div class="bnpl-calm-sheet">
          <p class="cm-caption bnpl-sheet-sub">${esc(`ซื้อ ${fmtDate(plan.purchaseDate)} · ${money(plan.totalAmount)}`)}</p>
          <div class="cm-card"><div class="cm-stats bnpl-stats"><div class="cm-stat"><span class="cm-stat-label">จ่ายแล้ว</span><b class="cm-stat-value">${money(paidTotal)}</b></div><div class="cm-stat"><span class="cm-stat-label">คงเหลือ</span><b class="cm-stat-value">${money(remaining)}</b></div><div class="cm-stat"><span class="cm-stat-label">งวด</span><b class="cm-stat-value">${paid.length}/${plan.installments}</b></div></div></div>
          <div class="cm-label">ตารางงวด</div>
          <div class="cm-card bnpl-sched">${rows}${moreBtn}</div>
          ${pay}
        </div>`, `<button type="button" class="cm-btn text sm" onclick="BNPL.ui._calmEditFromSheet(${jsArg(plan.id)})">แก้ไข</button>`)
    },

    _calmPayFromSheet(planId, no) {
      App.closeDynamicSheet?.('bnpl-plan-sheet')
      BNPLui.openPayModal(planId, no)
    },

    _calmEditFromSheet(planId) {
      App.closeDynamicSheet?.('bnpl-plan-sheet')
      BNPLui.openEditPlan(planId)
    },

    openDonePlans(walletId) {
      if (typeof App === 'undefined') return
      const done = BNPLStore.getByWallet(walletId).filter(p => p.status === 'paid_off')
      App.openDynamicSheet('bnpl-done-sheet', 'ชำระครบแล้ว', `<div class="bnpl-calm-sheet"><div class="cm-card">${done.map(p => BNPLui._calmPlanRow(p, { done: true })).join('')}</div></div>`)
    },

    openPaymentHistory(walletId) {
      if (typeof App === 'undefined') return
      const txs = ((typeof S !== 'undefined' ? S.transactions : []) || [])
        .filter(t => t.type === 'bnpl_payment' && t.toWalletId === walletId)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      const wallets = (typeof S !== 'undefined' ? S.wallets : []) || []
      const rows = txs.map(t => {
        const from = wallets.find(w => w.id === t.walletId)?.name || ''
        return `<div class="cm-row"><span class="cm-row-main"><span class="cm-row-title">${esc(t.note || 'จ่าย BNPL')}</span><span class="cm-row-sub">${esc([fmtDate(t.date), from].filter(Boolean).join(' · '))}</span></span><span class="cm-row-value">-${money(t.amount)}</span></div>`
      }).join('')
      App.openDynamicSheet('bnpl-history-sheet', 'ประวัติการจ่าย', `<div class="bnpl-calm-sheet"><div class="cm-card">${rows}</div></div>`)
    },

    _calmPayHtml(plan, item) {
      const I = window.MTIcons
      const wallets = (typeof S !== 'undefined' ? S.wallets : []) || []
      const sources = wallets.filter(w => ['bank', 'cash', 'ewallet', 'saving'].includes(w.type) && !w.hiddenFromWalletList && !w.archived)
      const t = todayStr()
      const isOverdue = item.dueDate < t
      const remaining = plan.schedule.filter(s => !s.paidTxId)
      const remainingTotal = remaining.reduce((s, i) => s + Number(i.amount || 0), 0)
      const opts = sources.map(w => `<option value="${esc(w.id)}">${esc(w.name)} · ${signedMoneyFmt(w.balance || 0)}</option>`).join('')
      const payoff = remaining.length > 1
        ? `<div class="cm-row bnpl-switch-row"><span class="cm-row-main"><span class="cm-row-title" id="bnpl-payoff-label">ปิดยอดทั้งหมด</span><span class="cm-row-sub">${esc(`${remaining.length} งวดที่เหลือ · ${money(remainingTotal)}`)}</span></span><button type="button" class="cm-toggle" id="bnpl-payoff-all" role="switch" aria-checked="false" aria-labelledby="bnpl-payoff-label" onclick="this.classList.toggle('on');this.setAttribute('aria-checked',String(this.classList.contains('on')));BNPL.ui._togglePayoff(${jsArg(plan.id)},${item.no})"></button></div>`
        : ''
      return `<div class="bnpl-calm-sheet bnpl-pay-calm">
          <div class="bnpl-pay-head"><span class="cm-caption" id="bnpl-pay-sub">${esc(`จ่ายงวด ${item.no} จาก ${plan.installments} · ${plan.merchant || 'BNPL'}`)}</span><b class="cm-num bnpl-pay-amount" id="bnpl-pay-amount">${money(item.amount)}</b>${isOverdue ? `<span class="cm-badge expense">${esc(`เกินกำหนด ${fmtDate(item.dueDate)}`)}</span>` : `<span class="cm-caption">${esc(`ครบกำหนด ${fmtDate(item.dueDate)}`)}</span>`}</div>
          <div class="cm-card">
            <label class="cm-row bnpl-pick">${I.tile('bank', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-sub">จากบัญชี</span>${sources.length ? `<select class="bnpl-select" id="bnpl-pay-wallet">${opts}</select>` : '<span class="cm-row-title">ยังไม่มีบัญชีที่จ่ายได้</span>'}</span><span class="cm-chev">${I.glyph('chevR', 18)}</span></label>
            <label class="cm-row bnpl-pick">${I.tile('calendar', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-sub">วันที่จ่าย</span><input class="bnpl-select" type="date" id="bnpl-pay-date" min="${esc(plan.purchaseDate || '')}" max="${t}" value="${t}"></span><span class="cm-chev">${I.glyph('chevR', 18)}</span></label>
            ${payoff}
          </div>
          <button type="button" class="cm-btn bnpl-sheet-primary" id="bnpl-pay-submit" onclick="BNPL.ui._confirmPay(${jsArg(plan.id)},${item.no})">${esc(`ยืนยันจ่าย ${money(item.amount)}`)}</button>
        </div>`
    },

    _calmEditHtml(plan) {
      const paidCount = plan.schedule.filter(s => s.paidTxId).length
      const minInstallments = Math.max(2, paidCount)
      return `<div class="bnpl-calm-sheet bnpl-edit-calm">
          <div class="form-group"><label class="form-label" for="bnpl-edit-merchant">ชื่อร้าน / รายการ</label><input class="form-input" type="text" id="bnpl-edit-merchant" value="${esc(plan.merchant || '')}"></div>
          <div class="form-group"><label class="form-label" for="bnpl-edit-total">ยอดรวม</label><input class="form-input" type="number" min="0" inputmode="decimal" id="bnpl-edit-total" value="${Number(plan.totalAmount)}"><span class="cm-hint">เปลี่ยนยอดรวมจะแก้รายจ่ายต้นทางด้วย</span></div>
          <div class="form-group"><label class="form-label" for="bnpl-edit-installments">จำนวนงวด</label><input class="form-input" type="number" min="${minInstallments}" max="600" step="1" inputmode="numeric" id="bnpl-edit-installments" value="${Number(plan.installments)}">${paidCount > 0 ? `<span class="cm-hint">${esc(`จ่ายไปแล้ว ${paidCount} งวด ลดจำนวนงวดต่ำกว่านี้ไม่ได้ และงวดที่จ่ายแล้วจะคงไว้`)}</span>` : ''}</div>
          <button type="button" class="cm-btn bnpl-sheet-primary" onclick="BNPL.ui._confirmEdit(${jsArg(plan.id)})">บันทึก</button>
        </div>`
    },
  }

  // ── Global exposure ─────────────────────────────────────────────────────────
  const api = { store: BNPLStore, calc: BNPLCalc, ui: BNPLui }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof window !== 'undefined') window.BNPL = api
})()
