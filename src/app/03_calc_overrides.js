/* ============================================================
   Core Calculation Overrides
   Shared Calc/App helpers required before later feature blocks
   ============================================================ */
Object.assign(Calc, {
  getIncomeBudgetProgress(transactions, budgets, categories, month) {
    const txns = transactions.filter(t => t.date.startsWith(month) && t.type === 'income' && !(Calc.isNonIncomeTx?.(t) || App.isReimbursementTx?.(t)) && (typeof App._isPostedTx === 'function' ? App._isPostedTx(t) : t.scheduled !== true))
    return (budgets || []).map(b => {
      const received = txns.filter(t => t.categoryId === b.categoryId).reduce((s,t) => s + Number(t.amount || 0), 0)
      const cat = categories.income.find(c => c.id === b.categoryId)
      const pct = b.monthlyLimit > 0 ? Math.min((received / b.monthlyLimit) * 100, 100) : 0
      return { ...b, spent: received, pct, over: false, kind: 'income', icon: cat?.icon || '💰', label: cat?.label || b.categoryId, color: cat?.color || '#10B981' }
    }).filter(b => b.monthlyLimit > 0)
  },
  getWalletGroups(wallets) {
    const assets = wallets.filter(w => ['bank','cash','ewallet','saving'].includes(w.type))
    const liabilities = wallets.filter(w => w.type === 'credit')
    const investments = wallets.filter(w => ['gold','crypto','fcd'].includes(w.type))
    return {
      assets, liabilities, investments,
      assetTotal: [...assets, ...investments].reduce((s,w) => s + Math.max(0, w.balance || 0), 0),
      liabilityTotal: liabilities.reduce((s,w) => s + Math.abs(Math.min(0, w.balance || 0)), 0),
    }
  },
  getMerchantUsage(transactions) {
    return transactions.reduce((m,t) => { if (t.merchant) m[t.merchant] = (m[t.merchant] || 0) + 1; return m }, {})
  },
  getStatementPeriod(cycleDay = 25) {
    const now = new Date()
    const yr = now.getFullYear(), mo = now.getMonth(), day = now.getDate()
    let endY = yr, endM = mo
    if (day <= cycleDay) { const prev = new Date(yr, mo - 1, 1); endY = prev.getFullYear(); endM = prev.getMonth() }
    const endD = Calc.clampDay(endY, endM, cycleDay)
    // Start = day after the previous cycle's end (avoids setMonth+setDate rollover for high cycleDays)
    const prevM = new Date(endY, endM - 1, 1)
    const startY = prevM.getFullYear(), startM = prevM.getMonth()
    const prevEndD = Calc.clampDay(startY, startM, cycleDay)
    const startDate = new Date(startY, startM, prevEndD)
    startDate.setDate(startDate.getDate() + 1)  // explicit +1 day so JS handles month overflow correctly
    const localStr = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
    return { start: localStr(startDate), end: `${endY}-${String(endM+1).padStart(2,'0')}-${String(endD).padStart(2,'0')}` }
  },
  getCardRewards(txns, benefit) {
    if (!benefit?.enabled) return { points: 0, cashback: 0 }
    const p = benefit.points || {}, c = benefit.cashback || {}
    let points = 0, cashback = 0
    txns.forEach(t => {
      let pt = 0
      if (p.bahtPerPoint) pt += Math.floor(t.amount / p.bahtPerPoint)
      if (p.pointPerBahtEvery) pt += Math.floor(t.amount / p.pointPerBahtEvery)
      pt *= (p.multiplier || 1)
      if (p.maxPerTxn) pt = Math.min(pt, p.maxPerTxn)
      points += pt
      if (!c.minSpend || t.amount >= c.minSpend) {
        const base = c.everyBaht ? Math.floor(t.amount / c.everyBaht) * c.everyBaht : t.amount
        let cb = base * ((c.percent || 0) / 100)
        if (c.tierThreshold && t.amount < c.tierThreshold) cb = 0
        if (c.maxPerTxn) cb = Math.min(cb, c.maxPerTxn)
        cashback += cb
      }
    })
    if (p.maxPerCycle) points = Math.min(points, p.maxPerCycle)
    if (c.maxPerCycle) cashback = Math.min(cashback, c.maxPerCycle)
    return { points: Math.floor(points), cashback: Math.round(cashback * 100) / 100 }
  },
})

Object.assign(App, {
  _ensureV2State() { S.recurring ||= []; S.upcomingBills ||= []; S.merchants ||= []; S.ccBenefits ||= {}; S.ccDetailCycleOffsets ||= {}; S.incomeBudgets ||= []; S.marketPrices ||= {}; S.privileges ||= [] },
  _syncSearchClear(input) {
    const wrap = input?.closest?.('.search-field-wrap, .tx-compact-search')
    const clear = wrap?.querySelector?.('.search-clear-btn, .mt-search-clear')
    if (clear) clear.hidden = !String(input?.value || '')
  },

  toggleRecurring(id) { const r = S.recurring.find(x => x.id === id); if (!r) return; r.paused = !r.paused; persist(); (App._refreshRecurringSurface || (() => App.openRecurringScreen(false)))(); toast(r.paused ? 'หยุดรายการประจำชั่วคราวแล้ว' : 'เริ่มใช้รายการประจำอีกครั้งแล้ว', 'info') },

  saveCategory(id) {
    const type = S.catManageType || 'expense'
    const label = document.getElementById('cat-name').value.trim()
    const icon = document.getElementById('cat-icon').value.trim() || '📦'
    const color = document.getElementById('cat-color').value || '#2563EB'
    if (!label) { App._showFieldError('cat-name', 'กรุณากรอกชื่อหมวดหมู่'); return }
    const _cErr = _fieldTooLong(label, FIELD_MAX.label, 'ชื่อหมวดหมู่')
    if (_cErr) { App._showFieldError('cat-name', _cErr); return }
    const previousCategories = (S.categories[type] || []).map(category => ({ ...category }))
    commitMutation({
      mutate: () => {
        if (id) {
          const idx = S.categories[type].findIndex(c => c.id === id)
          if (idx >= 0) S.categories[type][idx] = { ...S.categories[type][idx], label, icon, color }
        } else S.categories[type].push({ id:Calc.genId(), label, icon, color })
      },
      rollback: () => { S.categories[type] = previousCategories },
      onSuccess: () => {
        App.closeDynamicSheet('category-form-overlay')
        App.openCategoryScreen(type)
        toast('บันทึกหมวดหมู่แล้ว','success')
      },
    })
  },

  saveMerchant(id) {
    const data = {
      name:document.getElementById('mer-name').value.trim(),
      emoji:document.getElementById('mer-emoji').value.trim() || '🏪',
      color:document.getElementById('mer-color').value || '#2563EB',
    }
    if (!data.name) { App._showFieldError('mer-name', 'กรุณากรอกชื่อร้านค้า'); return }
    const _merErr = _fieldTooLong(data.name, FIELD_MAX.name, 'ชื่อร้านค้า')
    if (_merErr) { App._showFieldError('mer-name', _merErr); return }
    const previousMerchants = (S.merchants || []).map(merchant => ({ ...merchant }))
    commitMutation({
      mutate: () => {
        if (id) {
          const idx = S.merchants.findIndex(m => m.id === id)
          if (idx >= 0) S.merchants[idx] = { ...S.merchants[idx], ...data }
        } else S.merchants.push({ id:Calc.genId(), ...data })
      },
      rollback: () => { S.merchants = previousMerchants },
      onSuccess: () => {
        App.closeDynamicSheet('merchant-form-overlay')
        App.openMerchantScreen()
        toast('บันทึกร้านค้าแล้ว','success')
      },
    })
  },
  _registerMerchantFromTx(tx) {
  App._ensureV2State()

  const name = String(tx?.merchant || '').trim()
  if (!name) return

  const exists = (S.merchants || []).some(m =>
    String(m.name || '').trim().toLowerCase() === name.toLowerCase()
  )

  if (!exists) {
    S.merchants.push({
      id: Calc.genId(),
      name,
      emoji: '🏪',
      color: '#64748B',
    })
  }
},

})

