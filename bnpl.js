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
  function isCalm() {
    return typeof document !== 'undefined' && !!document.documentElement?.classList.contains('ui-v2') && typeof window !== 'undefined' && !!window.MTIcons
  }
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
      const item = plan.schedule.find(s => s.no === no)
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

      const total = unpaid.reduce((s, i) => s + Number(i.amount || 0), 0)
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
      if (merchant !== undefined) {
        plan.merchant = merchant
        if (srcTx) srcTx.merchant = merchant
      }
      const newTotal = totalAmount != null && totalAmount !== '' ? Number(totalAmount) : Number(plan.totalAmount)
      const rawN = installments != null && installments !== '' ? installments : plan.installments
      const newN = BNPLCalc.normalizeInstallments(rawN, 2)
      if (!(newTotal > 0) || !Number.isFinite(newTotal)) return { error:'invalid_values' }
      if (newN === null) return { error:'invalid_installments' }
      const structureChanged = newTotal !== plan.totalAmount || newN !== plan.installments
      if (structureChanged) {
        const wallet = (typeof S !== 'undefined' ? S.wallets : [])?.find(w => w.id === plan.walletId)
        const rebuilt = BNPLCalc.rebuildSchedulePreservingPayments(plan, newTotal, newN, wallet?.payDay || null)
        if (rebuilt.error) return rebuilt
        plan.schedule = rebuilt.schedule
        plan.totalAmount = rebuilt.totalAmount
        plan.installments = rebuilt.installments
        plan.status = plan.schedule.every(s => s.paidTxId) ? 'paid_off' : 'active'
        if (srcTx && newTotal !== Number(srcTx.amount)) {
          srcTx.amount = newTotal
          delete srcTx.ledgerAmount
          srcTx.ledgerAmount = typeof App !== 'undefined' && typeof App._expectedLedgerAmountForTx === 'function'
            ? App._expectedLedgerAmountForTx(srcTx)
            : newTotal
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
              walletIcon: wallet?.icon || '🛍️',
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

    // ── Wallet card HTML (structure mirrors CC card in app_v2.js _walletCard) ──
    walletCard(w, ctx = {}) {
      const used = BNPLCalc.getUsedCredit(w)
      const avail = BNPLCalc.getAvailableCredit(w)
      const pct = BNPLCalc.getUsagePct(w)
      const activePlans = BNPLStore.getByWallet(w.id).filter(p => p.status === 'active')

      const nextDueItem = activePlans
        .flatMap(p => p.schedule.filter(s => !s.paidTxId).map(s => ({ ...s, planId: p.id, installments: p.installments, merchant: p.merchant })))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] || null

      const t = todayStr()
      const daysLeft = nextDueItem ? daysBetween(nextDueItem.dueDate, t) : null
      const isOverdue = daysLeft !== null && daysLeft < 0
      const isDueSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 7

      const bgColor = w.color || '#6c48c5'
      const colorStyle = `--wallet-color:${bgColor};--wallet-color-2:${bgColor}BB`

      const name = `${w.icon || '🛍️'} ${w.name || ''}`.trim()
      const planBadge = activePlans.length > 0 ? ` · ${activePlans.length} แผน` : ''
      const typeLabel = `BNPL${w.provider ? ` · ${esc(w.provider)}` : ''}${planBadge}`

      const payBtn = nextDueItem && !ctx.reorderMode
        ? `<button type="button" class="wallet-chip-btn wc-card-pay-btn" onclick="event.stopPropagation();BNPL.ui.openPayModal(${jsArg(nextDueItem.planId)},${nextDueItem.no})">จ่ายงวด</button>`
        : ''

      const limitSection = w.creditLimit
        ? `<div class="wc-limit"><div class="wc-prog-bar"><div class="wc-prog-fill" style="width:${pct}%;background:${pct > 80 ? 'rgba(252,165,165,.95)' : 'rgba(255,255,255,.9)'}"></div></div><div class="wc-prog-info"><span>ค้าง ${money(used)}</span><span>คงเหลือ ${money(avail)}</span></div></div>`
        : ''

      const dueStrip = nextDueItem
        ? `<div class="cc-due-strip${isOverdue ? ' urgent' : isDueSoon ? ' soon' : ''}"><span>${money(nextDueItem.amount)}</span><span>งวด ${nextDueItem.no}/${nextDueItem.installments} ${fmtDate(nextDueItem.dueDate)}</span><span class="wc-days-left${isOverdue ? ' overdue' : isDueSoon ? ' soon' : ''}">${isOverdue ? 'เกินกำหนด' : daysLeft === 0 ? 'วันนี้' : daysLeft + ' วัน'}</span></div>`
        : ''

      return `<div ${ctx.dataAttrs || ''} class="wallet-card wallet-card-colored wallet-card-bnpl${ctx.dragCls || ''}" style="${colorStyle}"${ctx.reorderMode ? '' : ` onclick="BNPL.ui.openPlanList(${jsArg(w.id)})"`}>
        ${ctx.dragHandle || ''}
        <div class="wc-header">
          <div><div class="wc-name">${esc(name)}</div><div class="wc-type">${typeLabel}</div></div>
          <div class="wc-card-actions">${payBtn}${ctx.editBtn || ''}</div>
        </div>
        <div class="wc-balance">-${money(used)}</div>
        ${limitSection}
        ${dueStrip}
      </div>`
    },

    // ── Plan list sub-screen ──
    openPlanList(walletId) {
      if (typeof App === 'undefined' || typeof S === 'undefined') return
      S._bnplPlanListWalletId = walletId
      const wallet = S.wallets?.find(w => w.id === walletId) || {}
      if (isCalm()) {
        App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${window.MTIcons.glyph('chevL', 22)}</button><h2>${esc(wallet.name || 'BNPL')}</h2><button type="button" class="cm-btn text sm bnpl-head-edit" onclick="App.openWalletForm(${jsArg(walletId)})">แก้ไข</button></div><div class="sub-scroll bnpl-calm"><div id="bnpl-plan-hero">${BNPLui._heroHtml(wallet)}</div><div id="bnpl-plans-content">${BNPLui._planListHtml(walletId)}${BNPLui._paymentHistoryHtml(walletId)}</div></div>`)
        return
      }
      App.openSubScreen(`<div class="sub-header"><button class="btn-icon" onclick="App.closeSubScreen()">←</button><h2>${esc(wallet.icon || '🛍️')} ${esc(wallet.name || 'BNPL')}</h2><button class="btn btn-secondary btn-sm" onclick="App.openWalletForm(${jsArg(walletId)})" style="width:auto">แก้ไข</button></div><div class="sub-scroll"><div id="bnpl-plan-hero">${BNPLui._heroHtml(wallet)}</div><div id="bnpl-plans-content" style="padding:12px 16px 40px">${BNPLui._planListHtml(walletId)}${BNPLui._paymentHistoryHtml(walletId)}</div></div>`)
    },

    // Re-render plan list (+ history) and hero in-place without closing the sub-screen.
    _refreshPlanScreen() {
      const walletId = typeof S !== 'undefined' ? S._bnplPlanListWalletId : null
      if (!walletId) return
      const plansEl = document.getElementById('bnpl-plans-content')
      if (plansEl) plansEl.innerHTML = BNPLui._planListHtml(walletId) + BNPLui._paymentHistoryHtml(walletId)
      const heroEl = document.getElementById('bnpl-plan-hero')
      const w = typeof S !== 'undefined' ? S.wallets?.find(x => x.id === walletId) : null
      if (heroEl && w) heroEl.innerHTML = BNPLui._heroHtml(w)
    },

    // ── M6: payment history for this BNPL wallet ──
    _paymentHistoryHtml(walletId) {
      if (isCalm()) return '' // Calm: a row in "อื่น ๆ" opens the history sheet
      const txs = ((typeof S !== 'undefined' ? S.transactions : []) || [])
        .filter(t => t.type === 'bnpl_payment' && t.toWalletId === walletId)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      if (!txs.length) return ''
      const rows = txs.map(t => `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);font-size:13px"><span style="flex:1;min-width:0">${fmtDate(t.date)} · ${esc(t.note || 'จ่าย BNPL')}</span><span style="font-weight:500;white-space:nowrap;margin-left:8px">-${money(t.amount)}</span></div>`).join('')
      return `<details style="margin-top:14px"><summary style="font-size:13px;opacity:.6;cursor:pointer;padding:8px 0;list-style:none">ประวัติการจ่าย (${txs.length})</summary><div style="margin-top:4px">${rows}</div></details>`
    },

    _heroHtml(wallet) {
      if (isCalm()) return BNPLui._calmHeroHtml(wallet)
      const used = BNPLCalc.getUsedCredit(wallet)
      const avail = BNPLCalc.getAvailableCredit(wallet)
      const pct = BNPLCalc.getUsagePct(wallet)
      const color = wallet.color || '#6c48c5'
      return `<div class="cc-hero" style="background:linear-gradient(135deg,${color},${color}BB);color:#fff;border:0"><div style="font-size:13px;opacity:.75;margin-bottom:4px">ยอดค้างชำระ</div><div class="big">${money(used)}</div>${wallet.creditLimit ? `<div style="background:rgba(255,255,255,.2);border-radius:999px;height:8px;overflow:hidden;margin:12px 0 6px"><div style="height:100%;width:${pct}%;background:${pct > 80 ? '#FCA5A5' : 'rgba(255,255,255,.88)'};border-radius:999px"></div></div><div style="font-size:12px;opacity:.78">ใช้ ${pct.toFixed(0)}% · คงเหลือ ${money(avail)}</div>` : `<div style="font-size:12px;opacity:.65;margin-top:6px">ไม่ได้ตั้งวงเงิน</div>`}</div>`
    },

    _planListHtml(walletId) {
      if (isCalm()) return BNPLui._calmPlanListHtml(walletId)
      const plans = BNPLStore.getByWallet(walletId)
      const active = plans.filter(p => p.status === 'active')
      const done = plans.filter(p => p.status === 'paid_off')
      const t = todayStr()

      const planCard = (plan) => {
        const paidCount = plan.schedule.filter(s => s.paidTxId).length
        const pct = Math.round(paidCount / plan.installments * 100)
        const next = plan.schedule.find(s => !s.paidTxId)
        const nextLabel = next
          ? `<div style="font-size:12px;opacity:.65;margin-top:3px">ถัดไป: งวด ${next.no} · ${fmtDate(next.dueDate)} · ${money(next.amount)}</div>`
          : `<div style="font-size:12px;color:#22c55e;margin-top:3px">ชำระครบแล้ว ✓</div>`

        const scheduleRows = plan.schedule.map(s => {
          const isPaid = !!s.paidTxId
          const isOver = !isPaid && s.dueDate < t
          return `<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;font-size:13px;border-bottom:1px solid var(--border)${isPaid ? ';opacity:.45' : isOver ? ';color:#ef4444' : ''}"><span>${isPaid ? '✓' : isOver ? '⚠️' : '○'} งวด ${s.no}/${plan.installments} · ${fmtDate(s.dueDate)}</span><span style="font-weight:500">${money(s.amount)}</span></div>`
        }).join('')

        const payBtn = next && plan.status === 'active'
          ? `<button type="button" class="btn btn-primary btn-sm" style="margin-top:10px;width:100%" onclick="BNPL.ui.openPayModal(${jsArg(plan.id)},${next.no})">จ่ายงวด ${next.no}/${plan.installments}</button>`
          : ''
        const editBtn = `<button type="button" class="btn btn-secondary btn-sm" style="margin-top:8px;width:100%" onclick="BNPL.ui.openEditPlan(${jsArg(plan.id)})">แก้ไขแผน</button>`

        return `<div class="card card-pad" style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
            <div style="flex:1;min-width:0">
              <div style="font-weight:600;font-size:15px">${esc(plan.merchant || 'ไม่ระบุร้าน')}</div>
              <div style="font-size:12px;opacity:.6;margin-top:2px">${fmtDate(plan.purchaseDate)} · ${money(plan.totalAmount)}</div>
            </div>
            <span style="font-size:11px;background:var(--surface-soft,#F8FAFC);padding:3px 8px;border-radius:20px;white-space:nowrap">${paidCount}/${plan.installments} งวด</span>
          </div>
          <div class="wc-prog-bar" style="margin:8px 0 2px"><div class="wc-prog-fill" style="width:${pct}%;background:${pct >= 100 ? '#22c55e' : 'var(--accent,#6c48c5)'}"></div></div>
          ${nextLabel}
          <details style="margin-top:10px"><summary style="font-size:12px;cursor:pointer;opacity:.6;list-style:none;display:flex;align-items:center;gap:4px"><span>▸</span> รายละเอียดงวด</summary><div style="margin-top:6px">${scheduleRows}</div></details>
          ${payBtn}
          ${editBtn}
        </div>`
      }

      if (active.length === 0 && done.length === 0) {
        return '<div style="text-align:center;padding:48px 16px;opacity:.5;font-size:14px">ยังไม่มีแผนผ่อน<br><small>บันทึกรายจ่ายผ่าน BNPL แล้วเลือกจำนวนงวด</small></div>'
      }

      return `${active.map(planCard).join('')}${done.length > 0 ? `<details style="margin-top:4px"><summary style="font-size:13px;opacity:.55;cursor:pointer;padding:8px 0">ชำระแล้ว (${done.length})</summary><div style="margin-top:8px">${done.map(planCard).join('')}</div></details>` : ''}`
    },

    closePlanList() {
      if (typeof App !== 'undefined') App.closeSubScreen?.()
      if (typeof S !== 'undefined') S._bnplPlanListWalletId = null
    },

    // ── Pay installment modal ──
    openPayModal(planId, no) {
      const plan = BNPLStore.getById(planId)
      if (!plan) return
      const item = plan.schedule.find(s => s.no === no)
      if (!item || item.paidTxId) return
      if (isCalm() && typeof App !== 'undefined' && App.openDynamicSheet) {
        App.openDynamicSheet('bnpl-pay-sheet', 'จ่ายงวด', BNPLui._calmPayHtml(plan, item))
        return
      }

      const overlay = document.getElementById('overlay-bnpl-pay')
      if (!overlay) return
      const content = document.getElementById('bnpl-pay-content')
      if (content) content.innerHTML = BNPLui._payModalHtml(plan, item)
      overlay.classList.add('open')
    },

    _payModalHtml(plan, item) {
      const wallets = (typeof S !== 'undefined' ? S.wallets : []) || []
      const sourceWallets = wallets.filter(w => ['bank', 'cash', 'ewallet', 'saving'].includes(w.type) && !w.hiddenFromWalletList)
      const walletOpts = sourceWallets.map(w =>
        `<option value="${esc(w.id)}">${esc(w.icon || '')} ${esc(w.name)}</option>`
      ).join('')
      const t = todayStr()
      const isOverdue = item.dueDate < t
      const dueLabel = isOverdue
        ? `<div style="margin-top:4px;font-size:12px;color:#ef4444">⚠️ เกินกำหนด ${fmtDate(item.dueDate)}</div>`
        : `<div style="margin-top:4px;font-size:12px;opacity:.65">ครบกำหนด ${fmtDate(item.dueDate)}</div>`

      // M2: offer pay-off-all when more than one installment remains
      const remaining = plan.schedule.filter(s => !s.paidTxId)
      const remainingTotal = remaining.reduce((s, i) => s + Number(i.amount || 0), 0)
      const payoffOption = remaining.length > 1
        ? `<label style="display:flex;align-items:center;gap:8px;padding:10px 12px;background:var(--surface-soft,#F8FAFC);border-radius:10px;margin-bottom:12px;cursor:pointer;font-size:13px">
            <input type="checkbox" id="bnpl-payoff-all" onchange="BNPL.ui._togglePayoff(${MTSafeRender.jsArg(plan.id)},${item.no})" style="width:auto">
            <span>ปิดยอดทั้งหมด (${remaining.length} งวดที่เหลือ · ${money(remainingTotal)})</span>
          </label>`
        : ''

      return `<div style="padding:4px 0">
        <div style="text-align:center;padding:20px 0 16px">
          <div style="font-size:14px;font-weight:600">${esc(plan.merchant || 'BNPL')}</div>
          <div style="font-size:13px;opacity:.65;margin-top:2px" id="bnpl-pay-sub">งวด ${item.no} จาก ${plan.installments} งวด</div>
          ${dueLabel}
          <div class="big" style="margin-top:10px" id="bnpl-pay-amount">${money(item.amount)}</div>
        </div>
        ${payoffOption}
        <div class="form-group">
          <label class="form-label">จากบัญชี</label>
          <select class="form-input" id="bnpl-pay-wallet">${walletOpts}</select>
        </div>
        <div class="form-group">
          <label class="form-label">วันที่จ่าย</label>
          <input class="form-input" type="date" id="bnpl-pay-date" min="${esc(plan.purchaseDate || '')}" max="${t}" value="${t}">
        </div>
        <div style="display:flex;gap:8px;margin-top:16px">
          <button type="button" class="btn btn-secondary" style="flex:1" onclick="BNPL.ui.closePayModal()">ยกเลิก</button>
          <button type="button" class="btn btn-primary" style="flex:1" onclick="BNPL.ui._confirmPay(${jsArg(plan.id)},${item.no})">ยืนยันจ่าย</button>
        </div>
      </div>`
    },

    // M2: live-update amount/subtitle when toggling pay-off-all
    _togglePayoff(planId, no) {
      const plan = BNPLStore.getById(planId)
      if (!plan) return
      const item = plan.schedule.find(s => s.no === no)
      const payoff = payoffChecked()
      const remaining = plan.schedule.filter(s => !s.paidTxId)
      const remainingTotal = remaining.reduce((s, i) => s + Number(i.amount || 0), 0)
      const amountEl = document.getElementById('bnpl-pay-amount')
      const subEl = document.getElementById('bnpl-pay-sub')
      const total = payoff ? remainingTotal : Number(item?.amount || 0)
      if (amountEl) amountEl.textContent = money(total)
      if (isCalm()) {
        if (subEl) subEl.textContent = payoff ? `ปิดยอดทั้งหมด ${remaining.length} งวด · ${plan.merchant || 'BNPL'}` : `จ่ายงวด ${no} จาก ${plan.installments} · ${plan.merchant || 'BNPL'}`
        const submit = document.getElementById('bnpl-pay-submit')
        if (submit) submit.textContent = `${payoff ? 'ยืนยันปิดยอด' : 'ยืนยันจ่าย'} ${money(total)}`
        return
      }
      if (subEl) subEl.textContent = payoff ? `ปิดยอดทั้งหมด ${remaining.length} งวด` : `งวด ${no} จาก ${plan.installments} งวด`
    },

    _confirmPay(planId, no) {
      const sourceWalletId = document.getElementById('bnpl-pay-wallet')?.value
      const date = document.getElementById('bnpl-pay-date')?.value
      if (!sourceWalletId) {
        if (typeof App !== 'undefined') App.toast?.('กรุณาเลือกบัญชีที่จ่าย', 'error')
        return
      }
      const payoff = payoffChecked()
      const tx = payoff
        ? BNPLStore.payoffAll(planId, { walletId: sourceWalletId, date })
        : BNPLStore.payInstallment(planId, no, { walletId: sourceWalletId, date })
      if (tx) {
        BNPLui.closePayModal()
        BNPLui._refreshPlanScreen()
        try { App?.render?.() } catch (_) {}
        try { App?.toast?.(payoff ? 'ปิดยอดทั้งหมดแล้ว ✓' : 'บันทึกการชำระงวดแล้ว ✓', 'success') } catch (_) {}
      }
    },

    closePayModal() {
      if (document.getElementById('bnpl-pay-sheet') && typeof App !== 'undefined') App.closeDynamicSheet?.('bnpl-pay-sheet')
      document.getElementById('overlay-bnpl-pay')?.classList.remove('open')
    },

    // ── M3: edit plan modal ──
    openEditPlan(planId) {
      const plan = BNPLStore.getById(planId)
      if (!plan) return
      if (isCalm() && typeof App !== 'undefined' && App.openDynamicSheet) {
        App.openDynamicSheet('bnpl-edit-sheet', 'แก้ไขแผนผ่อน', BNPLui._calmEditHtml(plan))
        return
      }
      const overlay = document.getElementById('overlay-bnpl-edit')
      if (!overlay) return
      const content = document.getElementById('bnpl-edit-content')
      if (content) content.innerHTML = BNPLui._editPlanHtml(plan)
      overlay.classList.add('open')
    },

    _editPlanHtml(plan) {
      const paidCount = plan.schedule.filter(s => s.paidTxId).length
      const minInstallments = Math.max(2, paidCount)
      const note = paidCount > 0
        ? `<div style="font-size:12px;opacity:.6;margin-top:6px">จ่ายไปแล้ว ${paidCount} งวด — ลดจำนวนงวดต่ำกว่านี้ไม่ได้ และงวดที่จ่ายแล้วจะคงไว้</div>`
        : ''
      return `<div style="padding:4px 0">
        <div class="form-group">
          <label class="form-label">ชื่อร้าน / รายการ</label>
          <input class="form-input" type="text" id="bnpl-edit-merchant" value="${esc(plan.merchant || '')}">
        </div>
        <div class="form-group">
          <label class="form-label">ยอดรวม</label>
          <input class="form-input" type="number" min="0" inputmode="decimal" id="bnpl-edit-total" value="${Number(plan.totalAmount)}">
          <div style="font-size:12px;opacity:.6;margin-top:6px">เปลี่ยนยอดรวมจะอัปเดตรายจ่ายต้นทางด้วย</div>
        </div>
        <div class="form-group">
          <label class="form-label">จำนวนงวด</label>
          <input class="form-input" type="number" min="${minInstallments}" max="600" step="1" inputmode="numeric" id="bnpl-edit-installments" value="${Number(plan.installments)}">
          ${note}
        </div>
        <div style="display:flex;gap:8px;margin-top:16px">
          <button type="button" class="btn btn-secondary" style="flex:1" onclick="BNPL.ui.closeEditModal()">ยกเลิก</button>
          <button type="button" class="btn btn-primary" style="flex:1" onclick="BNPL.ui._confirmEdit(${jsArg(plan.id)})">บันทึก</button>
        </div>
      </div>`
    },

    _confirmEdit(planId) {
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
        try { App?.toast?.(msg, 'error') } catch (_) {}
        return
      }
      if (result) {
        BNPLui.closeEditModal()
        BNPLui._refreshPlanScreen()
        try { App?.render?.() } catch (_) {}
        try { App?.toast?.('แก้ไขแผนแล้ว ✓', 'success') } catch (_) {}
      }
    },

    closeEditModal() {
      if (document.getElementById('bnpl-edit-sheet') && typeof App !== 'undefined') App.closeDynamicSheet?.('bnpl-edit-sheet')
      document.getElementById('overlay-bnpl-edit')?.classList.remove('open')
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
      return `<button type="button" class="cm-row bnpl-plan-row${overdue ? ' is-overdue' : ''}" data-plan-id="${esc(plan.id)}" onclick="BNPL.ui.openPlanSheet(${jsArg(plan.id)})">${I.tile(opts.done ? 'success' : 'shopping', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">${esc(plan.merchant || 'ไม่ระบุร้าน')}</span><span class="cm-row-sub">${esc(sub)}</span>${opts.done ? '' : `<span class="cm-meter bnpl-thin" role="progressbar" aria-label="จ่ายแล้ว ${paidCount} จาก ${plan.installments} งวด" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" style="--v:${pct}%"><i></i></span>`}</span><span class="cm-row-value${overdue ? ' is-overdue' : ''}">${value}</span><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>`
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
      const sources = wallets.filter(w => ['bank', 'cash', 'ewallet', 'saving'].includes(w.type) && !w.hiddenFromWalletList)
      const t = todayStr()
      const isOverdue = item.dueDate < t
      const remaining = plan.schedule.filter(s => !s.paidTxId)
      const remainingTotal = remaining.reduce((s, i) => s + Number(i.amount || 0), 0)
      const opts = sources.map(w => `<option value="${esc(w.id)}">${esc(w.name)} · ${money(w.balance || 0)}</option>`).join('')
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

    // ── Inject overlay HTML into DOM (pay + edit modals — plan list uses sub-screen) ──
    injectOverlays() {
      if (document.getElementById('overlay-bnpl-pay')) return
      document.body.insertAdjacentHTML('beforeend', `
        <div class="overlay" id="overlay-bnpl-pay" onclick="if(event.target===this||event.target.classList.contains('overlay-backdrop'))BNPL.ui.closePayModal()">
          <div class="overlay-backdrop"></div>
          <div class="sheet">
            <div class="sheet-handle"></div>
            <div class="sheet-header">
              <span class="sheet-title">จ่ายงวด BNPL</span>
              <button class="sheet-close" onclick="BNPL.ui.closePayModal()">✕</button>
            </div>
            <div class="sheet-body" id="bnpl-pay-content"></div>
          </div>
        </div>
        <div class="overlay" id="overlay-bnpl-edit" onclick="if(event.target===this||event.target.classList.contains('overlay-backdrop'))BNPL.ui.closeEditModal()">
          <div class="overlay-backdrop"></div>
          <div class="sheet">
            <div class="sheet-handle"></div>
            <div class="sheet-header">
              <span class="sheet-title">แก้ไขแผนผ่อน</span>
              <button class="sheet-close" onclick="BNPL.ui.closeEditModal()">✕</button>
            </div>
            <div class="sheet-body" id="bnpl-edit-content"></div>
          </div>
        </div>
      `)
    },
  }

  // ── Global exposure ─────────────────────────────────────────────────────────
  const api = { store: BNPLStore, calc: BNPLCalc, ui: BNPLui }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof window !== 'undefined') window.BNPL = api

  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => BNPLui.injectOverlays())
  } else if (typeof document !== 'undefined') {
    BNPLui.injectOverlays()
  }
})()
