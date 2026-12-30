/* ============================================================
   Phase 2: AI Insight Cards UI
   Dashboard "วันนี้ต้องรู้" · Reports upgrade · Add-tx budget chip
   ============================================================ */
;(function(){
  'use strict'
  if (typeof InsightEngine === 'undefined') return

  const esc = MTSafeRender.escapeHtml
  const SEV_TILE = { critical: 'danger', warning: 'warn', info: 'sparkle', positive: 'success' }

  // ── Insight action handlers (global) ─────────────────────
  App.insightDismiss = function(id) {
    InsightEngine.markDismissed(id)
    App._dropInsight(id)
  }

  App.insightSnooze = function(id, days) {
    InsightEngine.snooze(id, days)
    App._dropInsight(id)
  }

  const _INSIGHT_ACTION_MAP = {
    "App.openBudgetScreen()":        () => App.openBudgetScreen?.(),
    "App.openGoalsScreen()":         () => App.openGoalsScreen?.(),
    "App.openUpcomingBillsScreen()": () => App.openUpcomingBillsScreen?.(),
    "App.openUpcomingScreen()":      () => App.openUpcomingScreen?.(),
    "App.openUpcomingScreen?.()":    () => App.openUpcomingScreen?.(),
    "App.openRecurringScreen()":     () => App.openRecurringScreen?.(),
  }

  App.insightAct = function(id, fn) {
    InsightEngine.markActed(id)
    App.closeReportsCoach?.()
    if (!fn || typeof fn !== 'string') return
    const direct = _INSIGHT_ACTION_MAP[fn]
    if (direct) { direct(); return }
    const showPageMatch = fn.match(/^App\.showPage(?:\?\.)?\('([a-zA-Z0-9_-]{1,32})'\)$/)
    if (showPageMatch) { App.showPage?.(showPageMatch[1]); return }
    const privilegesMatch = fn.match(/^App\.openPrivilegesScreen(?:\?\.)?\('([a-zA-Z0-9_-]{1,32})'\)$/)
    if (privilegesMatch) { App.openPrivilegesScreen?.(privilegesMatch[1]); return }
    const ccPayMatch = fn.match(/^App\.openCCPay(?:Overlay)?(?:\?\.)?\('([a-zA-Z0-9_-]{1,64})'\)$/)
    if (ccPayMatch) { App.openCCPay?.(ccPayMatch[1]); return }
    console.warn('[Insight] Unsupported action', fn)
  }

  App.openReportsCoach = function() {
    const insights = _getReportCoachInsights()
    if (!insights.length) return

    document.getElementById('overlay-reports-coach')?.remove()
    const overlay = document.createElement('div')
    overlay.id = 'overlay-reports-coach'
    overlay.className = 'overlay reports-coach-overlay'
    overlay.setAttribute('role', 'dialog')
    overlay.setAttribute('aria-modal', 'true')
    overlay.setAttribute('aria-label', 'AI Financial Coach')

    const primary = insights[0]
    const monthLabel = Calc.monthLabel?.(S.rptMonth) || S.rptMonth || ''
    const viewLabel = _reportViewLabel(S.rptView)

    const CI = window.MTIcons
    overlay.innerHTML = `
    <div class="overlay-backdrop" onclick="App.closeReportsCoach()" aria-hidden="true"></div>
    <div class="sheet reports-coach-sheet rpt-coach-sheet">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="sheet-header reports-coach-sheet-head">
        <div><h2>AI Coach</h2><div class="cm-caption">${esc([monthLabel, viewLabel].filter(Boolean).join(' · '))}</div></div>
        <div class="reports-coach-head-actions">
          <button type="button" class="cm-btn ghost sm" onclick="InsightEngine.invalidate();App.closeReportsCoach();App.renderReports()">วิเคราะห์ใหม่</button>
          <button type="button" class="btn-icon" onclick="App.closeReportsCoach()" aria-label="ปิด">${CI.glyph('x', 20)}</button>
        </div>
      </div>
      <div class="sheet-body reports-coach-body">
        <div class="cm-card rpt-coach-primary severity-${esc(primary.severity)}">
          ${CI.tile(SEV_TILE[primary.severity] || 'sparkle')}
          <div class="rpt-coach-primary-copy">
            <span class="cm-caption">คำแนะนำหลัก</span>
            <strong>${esc(primary.title)}</strong>
            <p>${highlightFigureHtml(primary.body, 'coach:' + primary.id)}</p>
            ${primary.action ? `<button type="button" class="cm-btn sm ins-action-primary" data-ins-fn="${esc(primary.action.fn)}" onclick="App.insightAct(${MTSafeRender.jsArg(primary.id)}, this.dataset.insFn)">${esc(primary.action.label)}</button>` : ''}
          </div>
        </div>
        ${insights.length > 1 ? `<div class="rpt-sec-head"><h3>คำแนะนำอื่น</h3></div><div class="ins-reports-list rpt-coach-list">${insights.slice(1).map(insightCardCalmHtml).join('')}</div>` : ''}
      </div>
    </div>`
    document.body.appendChild(overlay)
    overlay.classList.add('open')
  }

  App.closeReportsCoach = function() {
    const overlay = document.getElementById('overlay-reports-coach')
    if (!overlay || overlay.classList.contains('mt-closing')) return
    overlay.classList.add('mt-closing')
    setTimeout(() => overlay.remove(), 380)
  }

  // ── Card HTML builder ─────────────────────────────────────
  // Calm card (home "วันนี้ต้องรู้" and the reports coach sheet)
  // The first money or percent figure in a line of insight text is set in
  // plain bold. The marker stroke it had read as a spelling underline (P1-23).
  const FIGURE_RE = /[-−+]?฿\s?[\d,]+(?:\.\d+)?|[\d,]+(?:\.\d+)?\s?(?:%|บาท)/
  const maskMoneyText = text => {
    const t = String(text || '')
    if (!S.settings?.hideMoney) return t
    return t
      .replace(/[-−+]?฿\s?[\d,]+(?:\.\d+)?/g, '฿*****')
      .replace(/[\d,]+(?:\.\d+)?\s?บาท/g, '***** บาท')
  }
  function highlightFigureHtml(text, key) {
    const t = maskMoneyText(text)
    const hit = t.match(FIGURE_RE)
    if (!hit) return esc(t)
    return `${esc(t.slice(0, hit.index))}<b class="ins-fig cm-num">${esc(hit[0])}</b>${esc(t.slice(hit.index + hit[0].length))}`
  }
  App._highlightFigureHtml = highlightFigureHtml

  function insightCardCalmHtml(ins) {
    const I = window.MTIcons
    const ev = ins.evidence || {}
    const source = `${ev.billId ? ` data-bill-id="${esc(ev.billId)}"` : ''}${ev.cardId ? ` data-card-id="${esc(ev.cardId)}"` : ''}`
    return `<div class="cm-card ins-card ins-card-calm severity-${esc(ins.severity)}" id="ins-${esc(ins.id)}"${source}>
        <div class="ins-card-top">
          ${I.tile(SEV_TILE[ins.severity] || 'sparkle', { size: 'sm' })}
          <div class="ins-text"><div class="ins-title">${esc(maskMoneyText(ins.title))}</div><div class="ins-body">${highlightFigureHtml(ins.body, 'ins:' + ins.id)}</div></div>
          <button type="button" class="ins-dismiss-btn" onclick="App.insightDismiss(${MTSafeRender.jsArg(ins.id)})" aria-label="ปิด">${I.glyph('x', 18)}</button>
        </div>
        <div class="ins-card-actions">
          ${ins.action ? `<button type="button" class="cm-btn sm ins-action-primary" data-ins-fn="${esc(ins.action.fn)}" onclick="App.insightAct(${MTSafeRender.jsArg(ins.id)}, this.dataset.insFn)">${esc(ins.action.label)}</button>` : ''}
          <button type="button" class="cm-btn text sm ins-snooze-btn" onclick="App.openInsightSnooze(${MTSafeRender.jsArg(ins.id)})">เตือนอีกครั้ง</button>
        </div>
      </div>`
  }

  // ── Home: insights sit behind the สุขภาพการเงิน row ───────
  let _homeInsights = []
  MTScreenHooks.register('dashboard', 'insights.summary', function () {
    try { _homeInsights = InsightEngine.getTopN(5, 'dashboard', S) } catch (_) { _homeInsights = [] }
    App._arrangeHomeNeeds?.()
  }, { priority: 30 })

  // P1-23: a bill or card already in "ต้องจัดการ" (with its pay button) is not
  // repeated as an insight.
  function homeInsightList() {
    const needs = document.querySelector('#dashboard-content #home-needs')
    const ids = attr => new Set([...(needs?.querySelectorAll(`[data-${attr}-id]`) || [])].map(el => el.dataset[`${attr}Id`]))
    const bills = ids('bill'), cards = ids('card')
    return _homeInsights.filter(ins => !bills.has(ins.evidence?.billId) && !cards.has(ins.evidence?.cardId)).slice(0, 3)
  }

  App._refreshHomeInsights = function () {
    const sub = document.querySelector('#dashboard-content .home-health .cm-row-sub')
    if (!sub) return
    const list = homeInsightList()
    const level = App._healthNow?.()?.level?.label || ''
    sub.textContent = list.length ? `${maskMoneyText(list[0].title)}${list.length > 1 ? ` · อีก ${list.length - 1} เรื่อง` : ''}` : level
  }

  // One place for the score (r273, U-08): the สุขภาพ group of the reports.
  App.openHomeHealth = function () { App.setRptView('health'); App.showPage('reports') }

  // The lowest part, when it needs a look, with the screen that can change it.
  const HEALTH_FIX = {
    liquidity: ['สภาพคล่อง', 'ดูกระเป๋า', "App.showPage('wallets')"],
    savings: ['การออม', 'ดูเงินเข้าออก', "App.setRptView('cashflow')"],
    debt: ['ภาระหนี้', 'ดูบัตร/หนี้', "App.setRptView('credit')"],
    discipline: ['วินัยงบ', 'ดูงบ', 'App.openBudgetScreen()'],
    goals: ['เป้าหมาย', 'ดูเป้าหมาย', 'App.openGoalsScreen()'],
    resilience: ['ความยืดหยุ่น', 'ดูบิลที่จะถึง', "App.showPage('plan')"],
  }
  function healthWeakestHtml(health) {
    const [key, score] = Object.keys(HEALTH_FIX)
      .map(k => [k, Math.round(Math.max(0, Math.min(100, Number(health.components?.[k]) || 0)))])
      .sort((a, b) => a[1] - b[1])[0]
    if (score >= 70) return ''
    const [name, action, onclick] = HEALTH_FIX[key]
    return `<button type="button" class="cm-banner info" onclick="${onclick}">${MTIcons.glyph('info', 20)}<span>คะแนนต่ำสุดคือ${name} ${score}/100</span><b>${action}</b></button>`
  }

  App._reportViewExtensions ||= {}
  App._reportViewExtensions.health = {
    label: 'สุขภาพ',
    render() {
      const content = document.getElementById('reports-content')
      if (!content) return
      const health = App._healthNow?.()
      try { _homeInsights = InsightEngine.getTopN(5, 'dashboard', S) } catch (_) { _homeInsights = [] }
      const list = homeInsightList()
      if (S.page === 'reports') list.forEach(ins => { try { InsightEngine.markSeen(ins.id) } catch (_) {} })
      const rows = App._moreInsightSections?.() || []
      content.innerHTML = `<div class="rpt-body rpt-view-health">
        ${health ? `<section class="cm-card pad">${App._healthBreakdownCalmHtml(health)}</section>${healthWeakestHtml(health)}` : App._rptCalm.empty('summary', 'ยังไม่มีคะแนนสุขภาพการเงิน', 'เริ่มบันทึกรายรับรายจ่ายเพื่อดูคะแนน')}
        ${list.length ? `<section class="rpt-sec home-insights"><div class="rpt-sec-head"><h3>วันนี้ต้องรู้</h3></div>${list.map(insightCardCalmHtml).join('')}</section>` : ''}
        ${rows.map(sec => App._rptCalm.section(sec.title, `<div class="cm-card more-card">${sec.rows.map(row => App._moreRowHtml(row)).join('')}</div>`)).join('')}
      </div>`
    },
  }

  // An insight was dismissed or snoozed: drop its card and its line on home.
  function dropInsight(id) {
    document.getElementById('ins-' + id)?.remove()
    _homeInsights = _homeInsights.filter(ins => ins.id !== id)
    const section = document.querySelector('#reports-content .home-insights')
    if (section && !section.querySelector('.ins-card')) section.remove()
    App._refreshHomeInsights()
  }
  App._dropInsight = dropInsight

  // Snooze choices in a Calm action sheet instead of a native <select>.
  App.openInsightSnooze = function(id) {
    App.openActionSheet({
      title: 'เตือนอีกครั้ง',
      sub: 'ซ่อนคำแนะนำนี้ไว้ก่อน แล้วกลับมาเตือนตามเวลาที่เลือก',
      actions: [[1, 'พรุ่งนี้'], [3, 'อีก 3 วัน'], [7, 'อีก 1 สัปดาห์']].map(([days, label]) => ({
        label, icon: 'clock', run: () => App.insightSnooze(id, days),
      })),
    })
  }

  // ── Reports: upgrade AI Financial Coach section ───────────
  document.addEventListener('click', e => {
    const trigger = e.target?.closest?.('[data-reports-coach-trigger]')
    if (!trigger) return
    e.preventDefault()
    App.openReportsCoach?.()
  })

  MTScreenHooks.register('reports', 'insights.upgrade', function () {
    _upgradeReportsAI()
  }, { priority: 30 })

  const _prevSetRptView = App.setRptView?.bind(App)
  App.setRptView = function(v) {
    App.closeReportsCoach?.()
    if (_prevSetRptView) return _prevSetRptView(v)
    S.rptView = v
    App.renderReports?.()
  }

  const _prevSetRptMonth = App.setRptMonth?.bind(App)
  App.setRptMonth = function(m) {
    App.closeReportsCoach?.()
    if (_prevSetRptMonth) return _prevSetRptMonth(m)
    S.rptMonth = m
    App.renderReports?.()
  }

  function _upgradeReportsAI() {
    const content = document.getElementById('reports-content')
    if (!content) return

    const advisorCard = content.querySelector('.ai-advisor-card')
    if (!advisorCard) return

    const insights = _getReportCoachInsights()

    if (!insights.length) {
      advisorCard.remove()
      return
    }

    const primary = insights[0]
    const countText = insights.length > 1 ? `+${insights.length - 1}` : ''

    const CI = window.MTIcons
    advisorCard.className = 'cm-card ai-advisor-card ai-coach-card rpt-coach'
    advisorCard.innerHTML = `<button type="button" class="rpt-coach-strip" data-reports-coach-trigger aria-haspopup="dialog">
      ${CI.tile(SEV_TILE[primary.severity] || 'sparkle', { size: 'sm' })}
      <span class="rpt-coach-copy"><span class="cm-label">AI Coach</span><strong>${esc(primary.title)}</strong><span class="cm-caption">${highlightFigureHtml(primary.body, 'strip:' + primary.id)}</span></span>
      ${countText ? `<span class="cm-badge">${countText}</span>` : ''}
      ${CI.glyph('chevR', 18)}
    </button>`
  }

  function _getReportCoachInsights() {
    let insights = []
    try { insights = InsightEngine.getTopN(50, 'reports', S) } catch(_) { return [] }
    return _filterReportInsights(insights)
  }

  function _reportViewLabel(view) {
    return ({
      assets: 'สินทรัพย์',
      expense: 'ใช้จ่าย',
      income: 'รายรับ',
      cashflow: 'กระแสเงินสด',
      credit: 'บัตร/หนี้',
      budget: 'งบประมาณ',
      trend: 'แนวโน้ม',
      calendar: 'ปฏิทิน',
    })[view || 'assets'] || ''
  }

  function _filterReportInsights(insights) {
    const view = S.rptView || 'assets'
    const byView = {
      expense:  ['07','08','10','12','13'],
      income:   ['13','16'],
      cashflow: ['01','12','13','14','15','16'],
      assets:   ['05','11','14'],
      credit:   ['03'],
      budget:   ['02','09','12'],
      trend:    ['01','12','13','16'],
    }
    const allowed = byView[view]
    if (!allowed) return []
    const filtered = (insights || []).filter(ins => allowed.includes(String(ins.type || '')))
    return filtered.slice(0, 5)
  }

  // ── Add-tx detail: budget impact chip ────────────────────
  MTScreenHooks.register('addTransactionDetail', 'budgets.impact', function () {
    _injectBudgetChip()
  }, { priority: 60 })

  // What a spend would leave of its category's budget this month.
  App._budgetImpact = function (catId, amount) {
    if (!catId || !(amount > 0)) return null
    const items = Calc.getBudgetProgress(S.transactions||[], S.budgets||[], S.categories||[], getTHISMONTH()) || []
    const b = items.find(row => row.categoryId === catId)
    if (!b || !b.monthlyLimit) return null
    // While editing, the saved row is already inside b.spent: take it out first.
    const editing = S.txMode === 'edit' && S.editingTxId ? (S.transactions || []).find(t => t.id === S.editingTxId) : null
    const counted = editing && editing.type === 'expense' && editing.categoryId === catId
      && String(editing.date || '').startsWith(getTHISMONTH()) && Calc.isPostedTx(editing) ? Calc.getExpenseLedgerAmount(editing) : 0
    const after = Math.round((b.monthlyLimit - b.spent + counted - amount) * 100) / 100
    const exceeds = after < 0
    return {
      exceeds,
      tone: exceeds ? 'expense' : after < b.monthlyLimit * 0.15 ? 'amber' : 'income',
      text: S.settings?.hideMoney ? `${exceeds ? 'เกินงบ' : 'อยู่ในงบ'} ${b.label}`
        : exceeds ? `เกินงบ ${b.label} ฿${Math.round(Math.abs(after)).toLocaleString('en-US')}` : `งบ ${b.label} คงเหลือ ฿${Math.round(after).toLocaleString('en-US')}`,
    }
  }

  function _injectBudgetChip() {
    try {
      if (!S.tx || S.tx.type !== 'expense') return
      const grossAmount = Number(S.tx.amount || 0)
      const shared = App._normalizeSharedExpenseDraft?.(S.tx)
      const impact = App._budgetImpact(S.tx.categoryId, shared?.enabled ? Number(shared.myShare || 0) : grossAmount)
      if (!impact) return
      const box = document.getElementById('add-tx-content')
      if (!box) return
      box.querySelector('.ins-budget-chip')?.remove()
      const { tone, text, exceeds: willExceed } = impact

      const chip = document.createElement('div')
      chip.className = `ins-budget-chip cm-badge ${tone}`
      chip.innerHTML = `${willExceed ? MTIcons.glyph('warn', 14) : ''}<span></span>`
      chip.lastElementChild.textContent = shared?.enabled ? `${text} · จ่ายจริง ฿${Math.round(grossAmount).toLocaleString('en-US')}` : text

      const catGroup = box.querySelector('#cat-grid')?.closest('.form-group')
        || box.querySelector('.cat-grid')?.closest('.form-group')
      if (catGroup) catGroup.insertAdjacentElement('afterend', chip)
    } catch(_) {}
  }

  // Invalidate derived insights only after the durable State Commit succeeds.
  getStateCommit()?.addAfterCommit(() => {
    try { InsightEngine.invalidate() } catch (_) {}
  })
})()

