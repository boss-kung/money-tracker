/* ============================================================
   Feature Pack: Filter Fix · Quick Amounts · Trend Chart ·
                 Card Picker · More Page Grouping
   ============================================================ */
;(function(){
  'use strict'
  const esc = MTSafeRender.escapeHtml
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : ('฿' + Math.abs(Number(n||0)).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2})))
  const today = () => getTODAY()

  // ── 3.2 Filter State Bug ──────────────────────────────────
  // Reset transaction filters when navigating away from transactions tab
  const _prevShowPage = App.showPage?.bind(App)
  App.showPage = function(page) {
    if (S.page === 'transactions' && page !== 'transactions') {
      S.txWalletFilter = ''
      S.txCategoryFilter = ''
      S.txAmtMin = ''
      S.txAmtMax = ''
      S.txFilterOpen = false
    }
    _prevShowPage?.(page)
  }

  // ── 3.1 Quick Amounts — customizable + haptic ─────────────


  // Haptic feedback on every numpad key press
  const _prevNumpad = App._numpad?.bind(App)
  App._numpad = function(key) {
    try { navigator.vibrate?.(6) } catch(_) {}
    _prevNumpad?.(key)
  }

  // ── 3.6 Reports — Trend Chart ─────────────────────────────
  App._reportViewExtensions ||= {}
  // Calm trend (spec §4.7): diverging bars per category vs last month
  // (right = spending more), then 6-month totals, then the monthly list.
  function renderTrendCalm(RC) {
    const I = window.MTIcons
    const hide = !!S.settings?.hideMoney
    const month = S.rptMonth || Calc.getMonths(1)[0]
    const prev = RC.prevMonth(month)
    const months = [month]
    while (months.length < 6) months.unshift(RC.prevMonth(months[0]))
    const data = months.map(m => {
      const s = Calc.getMonthlyIncomeExpense(S.transactions, m, S.loans, S.wallets)
      return { month: m, income: s.income, expense: s.expense, net: s.netCashflow, rate: s.savingsRate }
    })
    const cats = S.categories?.expense || []
    const byId = new Map()
    Calc.getCategoryBreakdown(S.transactions, prev, { type: 'expense', categories: cats }).forEach(r => byId.set(r.id, { row: r, cur: 0, prev: r.amount }))
    Calc.getCategoryBreakdown(S.transactions, month, { type: 'expense', categories: cats }).forEach(r => {
      const e = byId.get(r.id) || { row: r, cur: 0, prev: 0 }
      e.row = r
      e.cur = r.amount
      byId.set(r.id, e)
    })
    const deltas = [...byId.values()].map(e => ({ ...e, delta: e.cur - e.prev })).filter(e => Math.abs(e.delta) > 0.005)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 6)
    const maxAbs = Math.max(1, ...deltas.map(e => Math.abs(e.delta)))
    const signedAmt = (n, plus = true) => `${hide ? '' : Number(n) < 0 ? '\u2212' : plus && Number(n) > 0 ? '+' : ''}${money(Math.abs(Number(n) || 0))}`
    const chart = deltas.length
      ? `<div class="rpt-diverge" role="img" aria-label="หมวดที่ใช้จ่ายเปลี่ยนจาก ${esc(Calc.monthLabel(prev))}">${deltas.map(e => {
        const more = e.delta > 0
        return `<div class="rpt-div-row"><span class="rpt-div-label">${esc(e.row.label)}</span><div class="rpt-div-track"><i class="${more ? 'is-more' : 'is-less'}" style="--w:${Math.max(4, Math.round(Math.abs(e.delta) / maxAbs * 100))}%"></i></div><b class="cm-num ${more ? 'cm-out' : 'cm-in'}">${signedAmt(e.delta)}</b></div>`
      }).join('')}</div><p class="cm-caption rpt-div-note">เทียบกับ ${esc(Calc.monthLabel(prev))} · ขวา = ใช้มากขึ้น</p>`
      : '<p class="cm-caption rpt-chart-note">ยังไม่มีหมวดที่ใช้จ่ายเปลี่ยนจากเดือนก่อน</p>'
    const totalIncome = data.reduce((sum, d) => sum + d.income, 0)
    const totalExpense = data.reduce((sum, d) => sum + d.expense, 0)
    const rates = data.filter(d => d.rate !== null && d.rate !== undefined).map(d => d.rate)
    const avgRate = rates.length ? rates.reduce((sum, r) => sum + r, 0) / rates.length : 0
    const best = data.length > 1 ? [...data].sort((a, b) => b.net - a.net)[0] : null
    const html = RC.chart('หมวดที่เปลี่ยนจากเดือนก่อน', chart)
      + RC.summary({
        label: `กระแสเงินสด 6 เดือน ถึง ${Calc.monthLabel(month)}`,
        hero: signedAmt(totalIncome - totalExpense),
        caption: best ? `เดือนที่ดีที่สุด ${esc(Calc.monthLabel(best.month))} <span class="${best.net >= 0 ? 'cm-in' : 'cm-out'}">${signedAmt(best.net)}</span>` : '',
        stats: [['รายรับ', money(totalIncome), 'cm-in'], ['รายจ่าย', money(totalExpense), 'cm-out'], ['ออมเฉลี่ย', `${avgRate.toFixed(1)}%`]],
      })
      + RC.section('สรุปรายเดือน', `<div class="cm-card rpt-list">${[...data].reverse().map(d => `<div class="cm-row rpt-month-row">${I.tile('calendar', { size: 'sm' })}<div class="cm-row-main"><div class="cm-row-title">${esc(Calc.monthLabel(d.month))}</div><div class="cm-row-sub">รายรับ ${money(d.income)} · รายจ่าย ${money(d.expense)}</div></div><div class="rpt-month-value"><b class="cm-num ${d.net >= 0 ? 'cm-in' : 'cm-out'}">${signedAmt(d.net)}</b><span class="cm-caption">ออม ${d.rate !== null && d.rate !== undefined ? `${Number(d.rate).toFixed(1)}%` : '—'}</span></div></div>`).join('')}</div>`)
    // Same AI Coach strip as every other report view (filled by insights.upgrade).
    const coach = typeof InsightEngine !== 'undefined' ? '<div class="cm-card ai-advisor-card rpt-coach"></div>' : ''
    const content = document.getElementById('reports-content')
    if (content) content.innerHTML = `<div class="rpt-body rpt-view-trend">${html}${coach}</div>`
  }

  App._reportViewExtensions.trend = {
    label: 'แนวโน้ม',
    render() { renderTrendCalm(App._rptCalm) },
  }

  // ── 4.15 Pre-Transaction Card Picker ─────────────────────
  MTScreenHooks.register('addTransactionDetail', 'cards.picker', function () {
    _injectCardPicker()
    const _box = document.getElementById('add-tx-content')
    if (_box) {
      const _mg = _box.querySelector('#tx-merchant')?.closest('.form-group')
      const _cp = _box.querySelector('.card-picker-widget')
      const _wg = _box.querySelector('#tx-wallet')?.closest('.form-group')
      if (_mg) (_cp || _wg)?.before(_mg)
    }
  }, { priority: 50 })

  function _injectCardPicker() {
    if (!S.tx || S.tx.type !== 'expense') return
    const amount = Number(S.tx.amount || 0)
    if (!amount) return
    const creditCards = (S.wallets || []).filter(w => w.type === 'credit' && !w.archived)
    if (creditCards.length < 2) return

    const box = document.getElementById('add-tx-content')
    if (!box) return
    box.querySelector('.card-picker-widget')?.remove()

    const draftBase = {
      id: S.editingTxId || '',
      type: 'expense', amount,
      categoryId: S.tx.categoryId, merchant: S.tx.merchant,
      note: S.tx.note, date: S.tx.date || today(), benefitDateOverride: S.tx.benefitDateOverride || '', channel: S.tx.channel || '',
      _forSuggestion: true,
    }
    const ruleChannelCandidates = rules => {
      if (draftBase.channel) return [draftBase.channel]
      const channels = []
      ;(rules || []).forEach(rule => {
        ;(rule.suggestedConditions?.channels || []).forEach(ch => channels.push(ch))
        ;(rule.rewardTrigger?.trackChannels || []).forEach(ch => channels.push(ch))
        if (rule.rewardTrigger?.trackChannel) channels.push(rule.rewardTrigger.trackChannel)
      })
      return ['', ...new Set(channels.map(ch => String(ch || '').trim()).filter(Boolean))]
    }
    const chooseSuggestionDraft = (card, rules) => {
      const candidates = ruleChannelCandidates(rules).map(channel => ({ ...draftBase, walletId: card.id, channel }))
      return candidates
        .map(draft => {
          const optimal = App.getOptimalBenefitSelection?.(draft) || { selectedRuleIds: [], estimate: { cashback:0, points:0, discount:0 }, applicableRules: [], rankingScore: 0 }
          const est = optimal.estimate || { cashback:0, points:0, discount:0 }
          return { draft, optimal, est, score: Number(optimal.rankingScore || 0), potentialValue: Number(est.rewardPotentialValue || 0) }
        })
        .sort((a, b) =>
          Number(b.score || 0) - Number(a.score || 0)
          || Number(b.potentialValue || 0) - Number(a.potentialValue || 0)
          || Number(b.est?.rewardNowValue || 0) - Number(a.est?.rewardNowValue || 0)
        )[0] || { draft: { ...draftBase, walletId: card.id }, optimal: {}, est: {}, score: 0, potentialValue: 0 }
    }

    const estimates = creditCards.map(card => {
      try {
        const cardRules = App.getCreditCardBenefitRules?.(card.id) || []
        const chosen = chooseSuggestionDraft(card, cardRules)
        const optimal = chosen.optimal || { selectedRuleIds: [], estimate: { cashback:0, points:0, discount:0 }, applicableRules: [], rankingScore: 0 }
        const est = chosen.est || optimal.estimate || { cashback:0, points:0, discount:0 }
        const applicableRules = optimal.applicableRules || []
        const selectedRuleIds = optimal.selectedRuleIds || []
        return {
          card,
          est,
          applicableRules,
          selectedRuleIds,
          value: Number(est.cashback||0) + Number(est.discount||0),
          pts: Number(est.points||0),
          score: Number(optimal.rankingScore || 0),
          potentialValue: Number(est.rewardPotentialValue || 0),
        }
      } catch(e) {
        console.error('[CardPicker]', card?.name, e)
        return { card, est:{cashback:0,points:0,discount:0}, applicableRules: [], selectedRuleIds: [], value:0, pts:0, score:0, potentialValue:0 }
      }
    })
    const rankedEstimates = estimates
      .filter(item => item.applicableRules?.length && (item.value > 0 || item.pts > 0 || item.potentialValue > 0 || item.score > 0))
      .sort((a,b) => Number(b.score || 0) - Number(a.score || 0))
      .slice(0, 5)

    if (!rankedEstimates.length) return

    const currentId = S.tx.walletId
    const rows = rankedEstimates.map((item, idx) => {
      const isSel = item.card.id === currentId
      const isBest = idx === 0 && (item.score > 0 || item.potentialValue > 0)
      const ruleNames = (item.applicableRules || [])
        .filter(rule => (item.selectedRuleIds || []).includes(rule.id))
        .slice(0, 2)
        .map(rule => rule.name)
      const pending = !!item.est.rewardPending
      const cashbackShown = pending ? Number(item.est.potentialCashback || 0) : Number(item.est.cashback || 0)
      const discountShown = pending ? Number(item.est.potentialDiscount || 0) : Number(item.est.discount || 0)
      const pointsShown = pending ? Number(item.est.potentialPoints || 0) : Number(item.est.points || 0)
      const rewardParts = [
        cashbackShown > 0 ? `${pending ? 'ปลดแล้วได้' : 'เงินคืน'} ฿${Number(cashbackShown).toFixed(2)}` : '',
        discountShown > 0 ? `${pending ? 'ปลดแล้วลด' : 'ส่วนลด'} ฿${Number(discountShown).toFixed(2)}`  : '',
        pointsShown > 0 ? (App.formatPointsWithEstimatedValue?.(item.card.id, pointsShown) || `${Number(pointsShown).toLocaleString('en-US')} คะแนน`) : '',
      ].filter(Boolean)
      const detailText = [...rewardParts, ...ruleNames].slice(0, 2).join(' · ')
      const I = window.MTIcons
      return `<button type="button" class="cp-card${isSel ? ' is-selected' : ''}" aria-pressed="${isSel}"
        onclick='App.applyRecommendedCardSelection(${JSON.stringify(item.card.id)}, ${JSON.stringify(item.selectedRuleIds || [])})'>
        <span class="cp-card-top">${I.tile(I.iconFor(item.card, 'card'), { size: 'sm' })}${isBest ? '<span class="cm-badge income">ดีสุด</span>' : ''}${isSel ? `<span class="cp-check" aria-hidden="true">${I.glyph('check', 14)}</span>` : ''}</span>
        <span class="cp-name">${esc(item.card.name)}</span>
        ${detailText ? `<span class="cp-reward">${esc(detailText)}</span>` : '<span class="cp-none">ไม่มีสิทธิพิเศษ</span>'}
      </button>`
    }).join('')

    const widget = `<div class="card-picker-widget cm-card pad">
      <div class="cp-label">ใช้บัตรไหนดีสุด?</div>
      <div class="cp-scroll">${rows}</div>
    </div>`

    const walletGroup = box.querySelector('#tx-wallet')?.closest('.form-group')
    walletGroup?.insertAdjacentHTML('beforebegin', widget)
  }
})()

