/* ============================================================
   Spending Calendar (heatmap view in Reports)
   Color-fill calendar grid + day bottom sheet
   ============================================================ */
;(function () {
  'use strict'

  const esc = MTSafeRender.escapeHtml
  const money = n => moneyFmt(Number(n) || 0)
  const TH_MONTHS  = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
  const TH_DAYS    = ['อา','จ','อ','พ','พฤ','ศ','ส']
  const TH_DAYLONG = ['วันอาทิตย์','วันจันทร์','วันอังคาร','วันพุธ','วันพฤหัสบดี','วันศุกร์','วันเสาร์']

  function thaiFullDate(dateStr) {
    if (!dateStr) return ''
    const [y, m, d] = dateStr.split('-').map(Number)
    const dow = new Date(y, m - 1, d).getDay()
    return `${TH_DAYLONG[dow]}ที่ ${d} ${TH_MONTHS[m - 1]} ${y + 543}`
  }

  // ── Calendar renderer ─────────────────────────────────────────
  function renderSpendCalendar(month) {
    const [year, monthNo] = month.split('-').map(Number)
    const totalDays  = new Date(year, monthNo, 0).getDate()
    const firstDow   = new Date(year, monthNo - 1, 1).getDay()
    const todayStr   = getTODAY()
    const isThisMonth = month === todayStr.slice(0, 7)

    const txs = (S.transactions || []).filter(t =>
      String(t.date || '').startsWith(month) &&
      (t.type === 'expense' || t.type === 'cc_payment') &&
      (typeof App._isPostedTx === 'function' ? App._isPostedTx(t) : t.scheduled !== true)
    )

    const dailySpend = {}
    txs.forEach(t => {
      const dk = String(t.date || '').slice(8, 10)
      if (dk) {
        const spendAmount = t.type === 'expense'
          ? Number(Calc.getExpenseLedgerAmount?.(t) ?? t.ledgerAmount ?? t.amount ?? 0)
          : (t.type === 'cc_payment' && App.getCCPaymentCashAmount ? App.getCCPaymentCashAmount(t) : Number(t.amount || 0))
        dailySpend[dk] = (dailySpend[dk] || 0) + spendAmount
      }
    })

    const vals       = Object.values(dailySpend)
    const totalSpend = vals.reduce((s, v) => s + v, 0)
    const daysWithSpend = vals.filter(v => v > 0).length
    const avgSpend   = daysWithSpend > 0 ? totalSpend / daysWithSpend : 0

    let maxDayKey = '', maxDayAmt = 0
    Object.entries(dailySpend).forEach(([k, v]) => { if (v > maxDayAmt) { maxDayAmt = v; maxDayKey = k } })
    const maxDayStr = maxDayKey ? `${month}-${maxDayKey}` : ''

    function level(amount) {
      if (!amount || amount <= 0 || avgSpend <= 0) return 0
      const r = amount / avgSpend
      if (r <= 0.5)  return 1
      if (r <= 1.0)  return 2
      if (r <= 1.5)  return 3
      if (r <= 2.5)  return 4
      return 5
    }

    const RC = App._rptCalm
    const I = window.MTIcons
    const hide = !!S.settings?.hideMoney
    let grid = ''
    for (let i = 0; i < firstDow; i++) grid += '<span class="rpt-heat-cell is-empty"></span>'
    for (let d = 1; d <= totalDays; d++) {
      const dk = String(d).padStart(2, '0')
      const dateStr = `${month}-${dk}`
      const isFuture = isThisMonth && dateStr > todayStr
      const cls = ['rpt-heat-cell', `l${level(dailySpend[dk] || 0)}`, isFuture ? 'is-future' : '', dateStr === todayStr ? 'is-today' : ''].filter(Boolean).join(' ')
      grid += isFuture
        ? `<span class="${cls}">${d}</span>`
        : `<button type="button" class="${cls}" onclick="App.openDaySheet('${dateStr}')" aria-label="${d} ${TH_MONTHS[monthNo - 1]}${dailySpend[dk] ? ` ใช้ ${hide ? 'ซ่อนยอด' : esc(money(dailySpend[dk]))}` : ''}">${d}</button>`
    }
    const heat = `<div class="rpt-heat"><div class="rpt-heat-head">${TH_DAYS.map(d => `<span>${d}</span>`).join('')}</div><div class="rpt-heat-grid">${grid}</div></div>`
    const legend = `<div class="rpt-heat-legend"><span>น้อย</span>${[0, 1, 2, 3, 4, 5].map(l => `<i class="rpt-heat-cell l${l}"></i>`).join('')}<span>มาก</span></div>`
    const topDays = Object.entries(dailySpend).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 5)
    const counts = {}
    txs.forEach(t => { const dk = String(t.date || '').slice(8, 10); counts[dk] = (counts[dk] || 0) + 1 })
    return `<div class="rpt-body rpt-view-calendar">${RC.chart('ใช้จ่ายรายวัน', heat, '', legend)}${RC.summary({
      label: `รายจ่าย ${Calc.monthLabel(month)}`,
      hero: `${totalSpend > 0 && !hide ? '\u2212' : ''}${money(totalSpend)}`,
      caption: `${daysWithSpend} วันที่มีรายจ่าย · รวมชำระบัตร`,
      stats: [['เฉลี่ยต่อวัน', money(avgSpend)], ['ใช้มากสุด', maxDayStr ? `${parseInt(maxDayKey, 10)} ${TH_MONTHS[monthNo - 1]}` : '—']],
    })}${RC.section('วันที่ใช้มากที่สุด', topDays.length
      ? `<div class="cm-card rpt-list">${topDays.map(([dk, v]) => `<div class="cm-row rpt-day-row" role="button" tabindex="0" onclick="App.openDaySheet('${month}-${dk}')">${I.tile('calendar', { size: 'sm' })}<div class="cm-row-main"><div class="cm-row-title">${parseInt(dk, 10)} ${TH_MONTHS[monthNo - 1]}</div><div class="cm-row-sub">${counts[dk] || 0} รายการ</div></div><div class="cm-row-value">${money(v)}</div></div>`).join('')}</div>`
      : RC.empty('calendar', 'ยังไม่มีรายจ่ายในเดือนนี้', 'แตะวันในปฏิทินเพื่อดูรายการของวันนั้น'))}</div>`
  }

  // ── Day bottom sheet ──────────────────────────────────────────
  App.openDaySheet = function (dateStr) {
    const todayStr = getTODAY()
    const txs = (S.transactions || [])
      .filter(t =>
        t.date === dateStr &&
        (typeof App._isPostedTx === 'function' ? App._isPostedTx(t) : t.scheduled !== true)
      )
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))

    const expense = txs.filter(t => t.type === 'expense').reduce((s, t) => s + Number(Calc.getExpenseLedgerAmount?.(t) ?? t.ledgerAmount ?? t.amount ?? 0), 0)
    const income  = txs.filter(t => t.type === 'income' && !(Calc.isNonIncomeTx?.(t) || App.isReimbursementTx?.(t))).reduce((s, t) => s + Number(t.amount || 0), 0)
    // The heatmap counts card payments ("รวมชำระบัตร"), so the day sheet
    // shows them as their own stat and the totals agree.
    const ccPaid = txs.filter(t => t.type === 'cc_payment').reduce((s, t) => s + Number(App.getCCPaymentCashAmount ? App.getCCPaymentCashAmount(t) : (t.amount || 0)), 0)

    const dateLabel = dateStr === todayStr ? 'วันนี้' : thaiFullDate(dateStr)
    // Calm Minimal: stat line with the spec sign + rows in a list card (rows are already Calm).
    const stats = [
      expense > 0 ? `<div class="cm-stat"><span class="cm-stat-label">รายจ่าย</span><b class="cm-out">\u2212${money(expense)}</b></div>` : '',
      ccPaid > 0 ? `<div class="cm-stat"><span class="cm-stat-label">ชำระบัตร</span><b class="cm-out">\u2212${money(ccPaid)}</b></div>` : '',
      income > 0 ? `<div class="cm-stat"><span class="cm-stat-label">รายรับ</span><b class="cm-in">+${money(income)}</b></div>` : '',
    ].filter(Boolean).join('')
    const h2c = document.querySelector('#overlay-tx-detail .sheet-header h2')
    if (h2c) h2c.textContent = dateLabel
    const bodyc = document.getElementById('tx-detail-content')
    if (!bodyc) return
    bodyc.innerHTML = `<div class="tx-detail-scroll day-sheet-calm">${stats ? `<div class="cm-stats day-sheet-stats">${stats}</div>` : ''}${txs.length
        ? `<div class="cm-card tx-group-card">${txs.map(t => App._txRow(t)).join('')}</div>`
        : App._emptyState('clipboard', 'ไม่มีรายการวันนี้', 'แตะ + เพื่อเพิ่มรายการ')}</div>`
    App.openOverlay('overlay-tx-detail')
    setTimeout(() => App._bindTxRows?.('tx-detail-content'), 0)
  }

  // ── Report view extension: ปฏิทิน ───────────────────────────
  App._reportViewExtensions ||= {}
  App._reportViewExtensions.calendar = {
    label: 'ปฏิทิน',
    render() {
      const content = document.getElementById('reports-content')
      if (content) content.innerHTML = renderSpendCalendar(S.rptMonth)
    },
  }

})()

