/* ============================================================
   Finance Intelligence Platform
   Phase 1: unified context + health scoring
   Phase 2: forecasts + scenarios + goal optimization
   Phase 3: behavior profile + memory + adaptive coaching
   Phase 4: personal learning engine + finance cockpit signals
   ============================================================ */
'use strict'

const FinanceIntelligence = (() => {
  const PROFILE_KEY = 'mt_financial_profile'
  const MEMORY_KEY = 'mt_financial_memory'
  const FEEDBACK_KEY = 'mt_financial_recommendation_feedback'
  const FEATURE_KEY = 'mt_monthly_financial_features'
  const FEATURE_META_KEY = 'mt_finance_feature_store_meta'
  const FEATURE_SCHEMA_VERSION = 2
  const FEEDBACK_RATINGS = new Set(['helpful','not_relevant','already_knew','acted','snoozed','hide_type'])
  const ACTION_LOG_KEY = 'mt_financial_action_log'
  const LIFE_PLAN_KEY = 'mt_financial_life_plans'

  const round2 = n => Math.round((Number(n) || 0) * 100) / 100
  const formatNumber = (n, digits = 0) => Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  const avg = arr => {
    const rows = (arr || []).map(Number).filter(Number.isFinite)
    return rows.length ? rows.reduce((s,v)=>s+v,0) / rows.length : 0
  }
  const pct = (cur, prev) => Math.abs(Number(prev || 0)) > 0 ? ((Number(cur || 0) - Number(prev || 0)) / Math.abs(Number(prev || 0))) * 100 : null
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number(n || 0)))

  function mark(name, extra = {}) {
    try { window.MTBoot?.mark?.(`finance.${name}`, extra) } catch(_) {}
  }

  // THIS_MONTH is fixed when the app loads; a PWA left open past the end of
  // the month must move on, and the fallback uses the local month, not UTC.
  function currentMonth() {
    if (typeof getTHISMONTH === 'function') return getTHISMONTH()
    if (typeof THIS_MONTH !== 'undefined') return THIS_MONTH
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  }

  function prevMonth(month) {
    return Calc.getPreviousMonth ? Calc.getPreviousMonth(month) : ''
  }

  const USER_KEYS = new Set([MEMORY_KEY, LIFE_PLAN_KEY, PROFILE_KEY, FEEDBACK_KEY, ACTION_LOG_KEY])

  function loadJson(key, fallback) {
    try {
      if (globalThis.MTStorage?.loadCollection) return globalThis.MTStorage.loadCollection(key, fallback)
      return JSON.parse(localStorage.getItem(key) || '') || fallback
    } catch(_) { return fallback }
  }

  function saveJson(key, value) {
    try {
      if (globalThis.MTStorage?.saveCollection) {
        if (globalThis.MTStorage.saveCollection(key, value) !== true) return false
      } else localStorage.setItem(key, JSON.stringify(value))
      if (USER_KEYS.has(key)) {
        // Special events change the average the health score is built on.
        if (typeof App !== 'undefined') App.invalidateDerivedState?.('finance-memory')
        // These rows do not go through persist(), so the cloud copy has to be
        // told. The rebuilt feature rows are left out: they change on their own.
        globalThis.MTAuthSync?.markDirty?.()
      }
      return true
    } catch(_) { return false }
  }


  function normalizeMemory(entry = {}) {
    const month = entry.month || String(entry.startDate || '').slice(0,7) || currentMonth()
    return {
      id: entry.id || `mem-${Date.now().toString(36)}`,
      type: entry.type || 'general',
      title: entry.title || 'เหตุการณ์',
      note: entry.note || '',
      month,
      startDate: entry.startDate || `${month}-01`,
      endDate: entry.endDate || entry.startDate || `${month}-28`,
      amount: round2(entry.amount || 0),
      direction: entry.direction || (entry.type === 'bonus' ? 'income' : 'expense'),
      categoryIds: Array.isArray(entry.categoryIds) ? entry.categoryIds : [],
      merchantNames: Array.isArray(entry.merchantNames) ? entry.merchantNames : [],
      excludeFromBaseline: entry.excludeFromBaseline !== false,
      at: entry.at || new Date().toISOString(),
    }
  }

  function memoryForMonth(month) {
    return loadMemory().map(normalizeMemory).filter(m => m.month === month)
  }

  function memoryById(id) {
    return loadMemory().find(m => m.id === id) || null
  }

  function updateMemory(id, patch) {
    const rows = loadMemory().map(m => m.id === id ? normalizeMemory({ ...m, ...patch, id }) : m)
    saveJson(MEMORY_KEY, rows)
    return rows.find(m => m.id === id) || null
  }

  function deleteMemory(id) {
    const rows = loadMemory().filter(m => m.id !== id)
    saveJson(MEMORY_KEY, rows)
    return rows
  }

  function excludedAmountForMonth(month, direction) {
    return memoryForMonth(month)
      .filter(m => m.excludeFromBaseline && (!direction || m.direction === direction))
      .reduce((s,m)=>s+Number(m.amount || 0),0)
  }

  function* contextSteps(S, opts = {}) {
    const state = S || {}
    const month = currentMonth()
    const previousMonth = prevMonth(month)
    const txs = state.transactions || []
    const cats = state.categories || { expense: [], income: [] }
    const months = Calc.getMonths?.(6) || [month]
    const monthly = Calc.getMonthlyIncomeExpense(txs, month, state.loans, state.wallets)
    yield
    const previous = Calc.getMonthlyIncomeExpense(txs, previousMonth, state.loans, state.wallets)
    yield
    const history = []
    for (const m of months) {
      const s = Calc.getMonthlyIncomeExpense(txs, m, state.loans, state.wallets)
      const excludedExpense = excludedAmountForMonth(m, 'expense')
      const excludedIncome = excludedAmountForMonth(m, 'income')
      const adjustedIncome = Math.max(0, Number(s.income || 0) - excludedIncome)
      const adjustedExpense = Math.max(0, Number(s.expense || 0) - excludedExpense)
      history.push({
        month:m, income:s.income, expense:s.expense, net:s.netCashflow, savingsRate:s.savingsRate,
        excludedExpense, excludedIncome,
        adjustedIncome, adjustedExpense, adjustedNet: adjustedIncome - adjustedExpense,
      })
      yield
    }
    const pastHistory = history.filter(h => h.month !== month && (h.income > 0 || h.expense > 0))
    const expenseCategories = Calc.getCategoryBreakdown(txs, month, { type:'expense', categories:cats.expense || [] })
    yield
    const previousExpenseCategories = Calc.getCategoryBreakdown(txs, previousMonth, { type:'expense', categories:cats.expense || [] })
    yield
    const merchantBreakdown = Calc.getMerchantBreakdown?.(txs, month) || []
    yield
    const budgets = Calc.getBudgetProgress(txs, state.budgets || [], cats, month) || []
    yield
    // Aggregate liquidity/upcoming calls can request every card. Populate their
    // shared billing memo one card at a time while running in the background.
    if (opts.prewarmBilling && typeof App !== 'undefined' && App.getCreditCardBillingState) {
      for (const card of (state.wallets || []).filter(wallet => wallet?.type === 'credit')) {
        App.getCreditCardBillingState(card)
        yield
      }
    }
    const usable = Calc.getUsableMoney?.(state.wallets || [], state) || { liquid:0, creditDebt:0, upcomingReserved:0, net:0 }
    yield
    const credit = Calc.getCreditLiabilitySummary?.(state.wallets || []) || { cards:[], totals:{ statementDue:0, currentCycleSpending:0, committedInstallments:0, totalLiability:0 } }
    yield
    const upcoming = typeof App !== 'undefined' && App.getUpcomingItems ? App.getUpcomingItems(30) : []
    yield
    const upcomingCommitted = typeof App?.getUpcomingCashRequirement === 'function' ? App.getUpcomingCashRequirement(upcoming) : upcoming.filter(r=>['expense','settlement'].includes(r.cashflowKind) || (!r.cashflowKind && ['credit_due','recurring','scheduled','installment','bnpl_due','upcoming_bill'].includes(r.type))).reduce((sum,r)=>sum+Number(r.cashRequired ?? r.amount ?? 0),0)
    const monthEndUpcoming = upcoming.filter(row => {
      const date = String(row.date || '')
      // Include overdue cash obligations too; they still need funding before
      // this month closes even when their original due date was last month.
      return Boolean(date && date <= `${month}-31`)
    })
    const monthEndKnownIncome = monthEndUpcoming
      .filter(row => row.cashflowKind === 'income')
      .reduce((sum, row) => sum + Number(row.amount || 0), 0)
    const monthEndKnownExpense = monthEndUpcoming
      .filter(row => row.cashflowKind === 'expense')
      .reduce((sum, row) => sum + Number(row.cashRequired ?? row.amount ?? 0), 0)
    const monthEndSettlementOutflows = monthEndUpcoming
      .filter(row => row.cashflowKind === 'settlement')
      .reduce((sum, row) => sum + Number(row.cashRequired ?? row.amount ?? 0), 0)
    const recurring = (state.recurring || []).filter(r => !r.paused && !['inactive','cancelled'].includes(r.status))
    const recurringMonthlyTotal = Calc.getRecurringMonthlyExpense(recurring)
    const goals = (state.goals || []).filter(g => g.status === 'active').map(goal => {
      let progress = null
      try { progress = App.getGoalProgress?.(goal) || null } catch(_) {}
      return { goal, progress }
    })
    const avgExpense = avg(pastHistory.map(h => h.adjustedExpense))
    const avgIncome = avg(pastHistory.map(h => h.adjustedIncome))
    const avgNet = avg(pastHistory.map(h => h.adjustedNet))
    const day = new Date().getDate()
    const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth()+1, 0).getDate()
    const elapsedRatio = clamp(day / daysInMonth, 0.05, 1)
    const currentEvents = memoryForMonth(month)
    const currentAdjustedExpense = Math.max(0, monthly.expense - excludedAmountForMonth(month, 'expense'))
    const currentAdjustedIncome = Math.max(0, monthly.income - excludedAmountForMonth(month, 'income'))
    const projectedExpense = currentAdjustedExpense / elapsedRatio
    const projectedIncome = Math.max(currentAdjustedIncome, avgIncome)
    const remainingExpense = Math.max(0, projectedExpense - currentAdjustedExpense)
    const remainingIncome = Math.max(0, projectedIncome - currentAdjustedIncome)
    const snapshots = [...(state.netWorthSnapshots || [])].sort((a,b)=>String(a.date).localeCompare(String(b.date)))
    const assets = (typeof App !== 'undefined' && App.getFinancialPosition?.())
      || Calc.getAssetBreakdown?.(state.wallets || [], { cryptoTotal:typeof App !== 'undefined' ? App.getCryptoPortfolioSummary?.()?.totalValueTHB || 0 : 0 })
      || null
    yield

    return {
      month, previousMonth, txs, cats, wallets: state.wallets || [], monthly, previous, history, pastHistory,
      expenseCategories, previousExpenseCategories, merchantBreakdown, budgets,
      usable, credit, upcoming, upcomingCommitted, recurring, recurringMonthlyTotal,
      goals, avgExpense, avgIncome, avgNet, day, daysInMonth, elapsedRatio,
      currentAdjustedExpense, currentAdjustedIncome, projectedExpense, projectedIncome,
      remainingExpense, remainingIncome, monthEndKnownIncome, monthEndKnownExpense, monthEndSettlementOutflows,
      snapshots, assets, events:currentEvents,
    }
  }

  function buildContext(S) {
    const steps = contextSteps(S)
    let step
    do { step = steps.next() } while (!step.done)
    return step.value
  }

  function abortBackground() {
    const error = new Error('Finance background work cancelled')
    error.name = 'AbortError'
    throw error
  }

  function checkCancelled(opts = {}) {
    if (opts.shouldCancel?.()) abortBackground()
  }

  async function yieldBackground(opts = {}) {
    checkCancelled(opts)
    if (opts.yieldControl) await opts.yieldControl()
    // Unqualified scheduler.yield() boosts the continuation above ordinary
    // queued work. Finance runs at background priority so foreground timers,
    // rendering, and input can progress between its calculation phases.
    else if (globalThis.scheduler?.postTask) await globalThis.scheduler.postTask(() => {}, { priority:'background' })
    else await new Promise(resolve => setTimeout(resolve, 0))
    checkCancelled(opts)
  }

  async function drainBackground(steps, opts) {
    while (true) {
      await yieldBackground(opts)
      const step = steps.next()
      if (step.done) {
        checkCancelled(opts)
        return step.value
      }
    }
  }

  async function buildContextAsync(S, opts = {}) {
    return drainBackground(contextSteps(S, { prewarmBilling:true }), opts)
  }

  // Before payday this month's income says nothing about how much is saved or
  // how heavy the debt is. Until half of the usual income is in, the score uses
  // last month, or the average when last month had none.
  function incomeBasis(ctx) {
    const income = Number(ctx.monthly.income || 0)
    const usual = Number(ctx.avgIncome || 0)
    const own = { basis:'month', income, savingsRate:Number(ctx.monthly.savingsRate ?? 0) }
    if (usual <= 0 || income >= usual * 0.5) return own
    const last = ctx.previous || {}
    if (Number(last.income || 0) > 0) return { basis:'previous', income:Number(last.income), savingsRate:Number(last.savingsRate ?? 0) }
    return { basis:'average', income:usual, savingsRate:Number(ctx.avgNet || 0) / usual * 100 }
  }

  function healthScore(ctx) {
    const liquidMonths = ctx.avgExpense > 0 ? ctx.usable.liquid / ctx.avgExpense : null
    const { basis, income: normalizedIncome, savingsRate } = incomeBasis(ctx)
    const bnplDebt = (ctx.wallets || [])
      .filter(w => w && w.type === 'bnpl' && !w.excludeFromNetWorth && Number(w.balance || 0) < 0)
      .reduce((s, w) => s + Math.abs(Number(w.balance || 0)), 0)
    const totalDebt = Number(ctx.credit?.totals?.totalLiability || 0) + bnplDebt
    const debtRatio = normalizedIncome > 0 ? totalDebt / normalizedIncome : null
    const budgetOverruns = ctx.budgets.filter(b => b.monthlyLimit > 0 && b.spent > b.monthlyLimit).length
    const goalsOnTrack = ctx.goals.filter(({goal, progress}) => {
      if (!progress) return false
      if (goal.targetDate && progress.daysLeft < 0) return false
      if (progress.suggestedMonthly && goal.monthlyContribution > 0 && progress.suggestedMonthly > goal.monthlyContribution * 1.2) return false
      return true
    }).length
    const commitmentCovered = ctx.upcomingCommitted <= 0
      ? ctx.usable.liquid > 0
      : ctx.usable.liquid >= ctx.upcomingCommitted
    const components = {
      liquidity: liquidMonths === null ? 50 : clamp(liquidMonths / 3 * 100, 0, 100),
      savings: clamp(savingsRate / 20 * 100, 0, 100),
      debt: debtRatio === null ? (totalDebt <= 0 ? 100 : 70) : clamp((1 - debtRatio) * 100, 0, 100),
      discipline: clamp(100 - budgetOverruns * 25, 0, 100),
      goals: ctx.goals.length ? clamp(goalsOnTrack / ctx.goals.length * 100, 0, 100) : 60,
      resilience: clamp(((liquidMonths || 0) / 3 * 60) + (commitmentCovered ? 40 : 0), 0, 100),
    }
    const total = avg(Object.values(components))
    const level = total >= 70 ? { label:'ดี', tone:'income' } : total >= 40 ? { label:'ควรปรับ', tone:'amber' } : { label:'ต้องระวัง', tone:'expense' }
    return { total:round2(total), level, components, liquidMonths, debtRatio, budgetOverruns, goalsOnTrack, incomeBasis:basis }
  }

  // The one score every screen shows. null until there is something to score.
  function currentHealth(S) {
    const ctx = buildContext(S)
    const has = row => Number(row?.income || 0) > 0 || Number(row?.expense || 0) > 0
    return has(ctx.monthly) || ctx.pastHistory.length ? healthScore(ctx) : null
  }

  function forecasts(ctx) {
    const budgetLimit = ctx.budgets.reduce((s,b)=>s+Number(b.monthlyLimit || 0),0)
    const budgetSpent = ctx.budgets.reduce((s,b)=>s+Number(b.spent || 0),0)
    const remainingDays = Math.max(0, ctx.daysInMonth - ctx.day)
    const adjustedExpenses = ctx.pastHistory.map(h => Number(h.adjustedExpense || 0)).filter(v => v > 0)
    const variance = avg(adjustedExpenses.map(v => (v - ctx.avgExpense) ** 2))
    const stdev = Math.sqrt(variance || 0)
    const spendForecast = round2(ctx.projectedExpense)
    const lowerBound = round2(Math.max(0, spendForecast - stdev))
    const upperBound = round2(spendForecast + stdev)
    const accuracy = forecastAccuracySummary()
    const confidence = adjustedExpenses.length >= 5 && (accuracy.mape === null || accuracy.mape <= 0.2)
      ? 'high'
      : adjustedExpenses.length >= 3 ? 'medium' : 'low'
    const derivedRemainingIncome = Math.max(0, Number(ctx.projectedIncome || 0) - Number(ctx.monthly?.income || 0))
    const derivedRemainingExpense = Math.max(0, Number(ctx.projectedExpense || 0) - Number(ctx.monthly?.expense || 0))
    const remainingIncome = Number.isFinite(Number(ctx.remainingIncome)) ? Math.max(0, Number(ctx.remainingIncome)) : derivedRemainingIncome
    const remainingExpense = Number.isFinite(Number(ctx.remainingExpense)) ? Math.max(0, Number(ctx.remainingExpense)) : derivedRemainingExpense
    const forecastIncome = Math.max(remainingIncome, Math.max(0, Number(ctx.monthEndKnownIncome || 0)))
    const forecastExpense = Math.max(remainingExpense, Math.max(0, Number(ctx.monthEndKnownExpense || 0)))
    const settlementOutflows = Math.max(0, Number(ctx.monthEndSettlementOutflows || 0))
    const monthEndCash = round2(Number(ctx.usable?.liquid || 0) + forecastIncome - forecastExpense - settlementOutflows)
    const categories = ctx.expenseCategories.map(c => ({
      ...c,
      seasonality: categorySeasonality(c.id),
      projected: round2((c.amount / ctx.elapsedRatio) * categorySeasonality(c.id).factor),
      previousAmount: Number(ctx.previousExpenseCategories.find(p => p.id === c.id)?.amount || 0),
    })).map(c => ({ ...c, deltaPct:pct(c.amount, c.previousAmount), accuracy:categoryForecastAccuracy(c.id) }))
    const budgetRisk = ctx.budgets.map(b => {
      const projected = round2(Number(b.spent || 0) / ctx.elapsedRatio)
      const probability = b.monthlyLimit > 0 ? clamp(projected / b.monthlyLimit * 100, 0, 100) : 0
      return { ...b, projected, probability, risk: probability >= 100 ? 'high' : probability >= 85 ? 'medium' : 'low' }
    }).sort((a,b)=>b.probability-a.probability)
    const goalForecasts = ctx.goals.map(({goal, progress}) => {
      const remaining = Number(progress?.remaining || 0)
      const contribution = Number(goal.monthlyContribution || progress?.suggestedMonthly || 0)
      const monthsToGoal = remaining <= 0 ? 0 : (contribution > 0 ? Math.ceil(remaining / contribution) : null)
      return { goal, progress, monthsToGoal }
    })
    return {
      spendForecast, lowerBound, upperBound, confidence, accuracy, monthEndCash,
      remainingIncome:round2(forecastIncome), remainingExpense:round2(forecastExpense), settlementOutflows:round2(settlementOutflows),
      remainingDays, budgetLimit, budgetSpent,
      budgetRemaining: round2(budgetLimit - budgetSpent),
      categories, budgetRisk, goalForecasts,
    }
  }

  function confidenceMeta(level) {
    return ({
      high: { level:'high', label:'มั่นใจสูง', tone:'good', reason:'มีข้อมูลย้อนหลังเพียงพอและ error เดิมอยู่ในระดับรับได้' },
      medium: { level:'medium', label:'มั่นใจปานกลาง', tone:'warn', reason:'มีข้อมูลย้อนหลังพอประมาณ แต่ยังควรดูช่วงคาดการณ์ประกอบ' },
      low: { level:'low', label:'มั่นใจต่ำ', tone:'danger', reason:'ข้อมูลย้อนหลังยังน้อยหรือความคลาดเคลื่อนเดิมสูง' },
    }[level] || { level:'low', label:'มั่นใจต่ำ', tone:'danger', reason:'ข้อมูลยังไม่พอสำหรับประเมินเต็มที่' })
  }

  function forecastExplanation(ctx, forecast = forecasts(ctx)) {
    const accuracy = forecast.accuracy || { count:0, mape:null, bias:null }
    return {
      id:'cashflow-forecast',
      title:'เหตุผลของคาดการณ์',
      confidence: confidenceMeta(forecast.confidence),
      sources:['เงินสดและบัญชี','รายรับ/รายจ่ายเดือนนี้','บิล/รายการที่จะถึง','ประวัติย้อนหลัง','เหตุการณ์พิเศษ'],
      formula:'เงินสิ้นเดือน = เงินสดและบัญชีตอนนี้ + รายรับที่เหลือ - รายจ่ายที่เหลือ - ยอดชำระหนี้ที่เหลือ',
      assumptions:[
        `รายรับที่เหลือ ${formatNumber(forecast.remainingIncome || 0)} บาท`,
        `รายจ่ายที่เหลือ ${formatNumber(forecast.remainingExpense || 0)} บาท`,
        `ยอดชำระหนี้ที่เหลือ ${formatNumber(forecast.settlementOutflows || 0)} บาท`,
        `ใช้ข้อมูลผ่านไป ${Math.round((ctx.elapsedRatio || 0) * 100)}% ของเดือน`,
      ],
      signals:[
        `ช่วงคาดการณ์ ${formatNumber(forecast.lowerBound || 0)}-${formatNumber(forecast.upperBound || 0)} บาท`,
        accuracy.mape === null ? 'ยังไม่มีประวัติ error พอสำหรับเทียบย้อนหลัง' : `error เฉลี่ยย้อนหลัง ${(accuracy.mape * 100).toFixed(0)}%`,
        ctx.events?.length ? `มีเหตุการณ์พิเศษเดือนนี้ ${ctx.events.length} รายการ` : 'ยังไม่มีเหตุการณ์พิเศษเดือนนี้',
      ],
    }
  }

  function recommendationExplanation(rec, ctx, refs = {}) {
    const h = refs.health || healthScore(ctx)
    const f = refs.forecast || forecasts(ctx)
    const g = refs.goals || goalOptimization(ctx)
    const b = refs.behavior || behaviorProfile(ctx)
    const base = {
      id:rec?.id || 'recommendation',
      title:'เหตุผลของคำแนะนำ',
      confidence: confidenceMeta(f.confidence || 'medium'),
      sources:['สุขภาพการเงิน','คาดการณ์เงินสด','งบประมาณ','เป้าหมาย','พฤติกรรมใช้จ่าย','สิ่งที่คุณเคยกดบอก'],
      formula:'ลำดับคำแนะนำ = ความเสี่ยงตอนนี้ + ผลต่อเงินสด/เป้าหมาย + สิ่งที่คุณเคยกดบอก',
      assumptions:[
        `คะแนนสุขภาพ ${Math.round(h.total || 0)}/100`,
        `เงินสิ้นเดือนคาดการณ์ ${formatNumber(f.monthEndCash || 0)} บาท`,
      ],
      signals:[],
    }
    if (!rec) return base
    const signalMap = {
      'build-emergency-fund': [`สภาพคล่อง ${Math.round(h.components.liquidity || 0)}/100`, 'เงินสำรองต่ำกว่าเกณฑ์พื้นฐาน'],
      'protect-cashflow': [`เงินสิ้นเดือนคาดการณ์ ${formatNumber(f.monthEndCash || 0)} บาท`, 'มีโอกาสที่เงินเดือนนี้จะตึงตัว'],
      'fix-budget-overrun': f.budgetRisk[0] ? [`งบ ${f.budgetRisk[0].label} ใช้คาดการณ์ ${formatNumber(f.budgetRisk[0].projected)} บาท`, `ความเสี่ยง ${f.budgetRisk[0].risk}`] : ['งบประมาณบางหมวดมีความเสี่ยง'],
      'repair-goal-plan': g.priorities[0] ? [`เป้าหมาย ${g.priorities[0].goal.name}`, `ควรเพิ่ม ${formatNumber(g.priorities[0].gap || 0)} บาท/เดือน`] : ['เป้าหมายบางรายการยังตามไม่ทัน'],
      'watch-weekend-spend': [`วันหยุดใช้มากกว่าวันธรรมดา ${Math.round(((b.weekendBias || 1) - 1) * 100)}%`],
      'trim-micro-spend': [`รายการเล็กสะสม ${formatNumber(b.microSpendTotal || 0)} บาท`, `จำนวน ${b.microSpendCount || 0} รายการ`],
      'reduce-marketplace-drift': [`Marketplace รวม ${formatNumber(b.merchantRules?.marketplace || 0)} บาท`],
    }
    return { ...base, signals: signalMap[rec.id] || [rec.title || 'คำแนะนำนี้มาจากภาพรวมความเสี่ยงและสิ่งที่คุณเคยกดบอก'] }
  }

  function categorySeasonality(categoryId) {
    const rows = loadFeatureStore().rows
    const currentMonthNo = Number(currentMonth().slice(-2))
    const sameMonth = rows.map(r => ({
      month:r.month,
      amount:Number(r.categoryActuals?.[categoryId] || 0),
      monthNo:Number(String(r.month || '').slice(-2)),
    })).filter(r => r.amount > 0)
    const sameMonthRows = sameMonth.filter(r => r.monthNo === currentMonthNo)
    const baseline = avg(sameMonth.map(r => r.amount))
    const sameMonthAvg = avg(sameMonthRows.map(r => r.amount))
    const factor = baseline > 0 && sameMonthAvg > 0 ? clamp(sameMonthAvg / baseline, 0.75, 1.35) : 1
    return { factor:round2(factor), sampleSize:sameMonthRows.length }
  }

  function categoryForecastAccuracy(categoryId) {
    const rows = loadFeatureStore().rows
      .map(r => ({
        predicted:Number(r.categoryForecasts?.[categoryId]),
        actual:Number(r.categoryActuals?.[categoryId]),
      }))
      .filter(r => Number.isFinite(r.predicted) && r.predicted > 0 && Number.isFinite(r.actual) && r.actual >= 0)
    if (!rows.length) return { count:0, mape:null }
    return {
      count:rows.length,
      mape:round2(avg(rows.map(r => Math.abs(r.actual-r.predicted) / Math.max(1, r.actual)))),
    }
  }

  function runScenario(ctx, input = {}) {
    const incomeDelta = Number(input.incomeDelta || 0)
    const expenseDelta = Number(input.expenseDelta || 0)
    const oneOffExpense = Number(input.oneOffExpense || 0)
    const savingsDelta = Number(input.savingsDelta || 0)
    const debtPayment = Number(input.debtPayment || 0)
    const futureIncome = ctx.projectedIncome + incomeDelta
    const futureExpense = ctx.projectedExpense + expenseDelta + oneOffExpense
    const baseline = forecasts(ctx)
    const monthEndCash = baseline.monthEndCash + incomeDelta - expenseDelta - oneOffExpense - savingsDelta - debtPayment
    const savingsRate = futureIncome > 0 ? ((futureIncome - futureExpense) / futureIncome) * 100 : null
    return {
      input,
      projectedIncome:round2(futureIncome),
      projectedExpense:round2(futureExpense),
      monthEndCash:round2(monthEndCash),
      savingsRate:savingsRate === null ? null : round2(savingsRate),
      debtAfterPayment:round2(Math.max(0, ctx.credit.totals.totalLiability - debtPayment)),
      risk: monthEndCash < 0 ? 'high' : monthEndCash < ctx.usable.liquid * 0.2 ? 'medium' : 'low',
    }
  }

  function compareScenarios(ctx, scenarios = []) {
    const baseline = runScenario(ctx, {})
    return scenarios.map((scenario, index) => {
      const result = runScenario(ctx, scenario.input || {})
      return {
        id: scenario.id || `scenario-${index + 1}`,
        name: scenario.name || `Scenario ${index + 1}`,
        note: scenario.note || '',
        ...result,
        deltaCash: round2(result.monthEndCash - baseline.monthEndCash),
        deltaSavingsRate: result.savingsRate === null || baseline.savingsRate === null
          ? null
          : round2(result.savingsRate - baseline.savingsRate),
      }
    })
  }

  function goalOptimization(ctx) {
    const rows = ctx.goals.map(({goal, progress}) => {
      const daysLeft = Number(progress?.daysLeft ?? 9999)
      const current = Number(goal.monthlyContribution || 0)
      const required = Number(progress?.suggestedMonthly || 0)
      const pressure = daysLeft < 0 ? 100 : daysLeft <= 90 ? 80 : daysLeft <= 180 ? 60 : 40
      const gap = Math.max(0, required - current)
      const type = /ฉุกเฉิน/.test(goal.name || '') ? 'emergency'
        : /หนี้|debt/.test(goal.name || '') ? 'debt'
        : daysLeft <= 180 ? 'near_term'
        : 'long_term'
      const typeBoost = { emergency:40, debt:30, near_term:20, long_term:0 }[type]
      const score = pressure + Math.min(20, gap > 0 ? 20 : 0) + typeBoost
      const minContribution = Number(goal.minimumContribution || 0)
      return { goal, progress, gap, score, type, minContribution }
    }).sort((a,b)=>b.score-a.score)
    const availableMonthly = Math.max(0, Number(ctx.projectedIncome || 0) - Number(ctx.projectedExpense || 0))
    let remainingCapacity = availableMonthly
    const allocation = rows.map(r => {
      const baseline = Math.min(r.minContribution, remainingCapacity)
      remainingCapacity -= baseline
      const allocated = Math.min(r.gap, remainingCapacity)
      remainingCapacity -= allocated
      return {
        goalId:r.goal.id,
        goalName:r.goal.name,
        type:r.type,
        baselineContribution:round2(baseline),
        suggestedIncrease:round2(allocated),
        unmetGap:round2(Math.max(0, r.gap - allocated)),
      }
    })
    return {
      priorities: rows,
      totalSuggestedIncrease: round2(rows.reduce((s,r)=>s+r.gap,0)),
      availableMonthly: round2(availableMonthly),
      allocation,
    }
  }

  function goalRebalanceScenarios(ctx) {
    const base = goalOptimization(ctx)
    const makeScenario = (name, factorMap) => {
      const rows = base.priorities.map(r => {
        const factor = factorMap[r.type] ?? 1
        return { ...r, adjustedGap:round2(r.gap * factor) }
      })
      let remaining = base.availableMonthly
      const allocation = rows.map(r => {
        const amount = Math.min(r.adjustedGap, remaining)
        remaining -= amount
        return { goalId:r.goal.id, goalName:r.goal.name, type:r.type, amount:round2(amount) }
      })
      return { name, allocation, unallocated:round2(remaining), availableMonthly:base.availableMonthly }
    }
    return [
      makeScenario('สมดุล', {}),
      makeScenario('เร่งความมั่นคง', { emergency:1.3, long_term:0.7 }),
      makeScenario('เร่งเป้าหมายใกล้ถึง', { near_term:1.3, long_term:0.7 }),
    ]
  }

  function behaviorProfile(ctx) {
    const byWeekday = Array.from({ length:7 }, () => 0)
    const postedExpenses = Calc.getPostedTransactions?.(ctx.txs)?.filter(t => t.type === 'expense') || []
    const monthPrefix = String(ctx.month || '')
    const monthlyExpenses = monthPrefix
      ? postedExpenses.filter(t => String(t.date || '').startsWith(monthPrefix))
      : postedExpenses
    postedExpenses.forEach(t => {
      const d = new Date(t.date)
      byWeekday[d.getDay()] += Calc.getExpenseLedgerAmount(t)
    })
    const weekdays = byWeekday.slice(1,6)
    const weekend = byWeekday[0] + byWeekday[6]
    const weekdayAvg = weekdays.reduce((s,v)=>s+v,0) / 5 || 0
    const weekendAvg = weekend / 2 || 0
    const merchantCounts = {}
    postedExpenses.forEach(t => {
      const key = String(t.merchant || '').trim()
      if (!key) return
      merchantCounts[key] = (merchantCounts[key] || 0) + 1
    })
    const microSpend = monthlyExpenses.filter(t => Calc.getExpenseLedgerAmount(t) <= 200)
    const microSpendTotal = microSpend.reduce((s,t)=>s+Calc.getExpenseLedgerAmount(t),0)
    const currentTop = ctx.expenseCategories[0]
    const previousMap = new Map(ctx.previousExpenseCategories.map(c => [c.id, c]))
    const lifestyleInflation = ctx.expenseCategories
      .map(c => ({ ...c, delta: c.amount - Number(previousMap.get(c.id)?.amount || 0) }))
      .filter(c => c.delta > 0)
      .sort((a,b)=>b.delta-a.delta)[0] || null
    const essentialIds = new Set(['utility','health','education','transport'])
    const semiEssentialIds = new Set(['food'])
    const classified = ctx.expenseCategories.map(c => ({
      ...c,
      class: essentialIds.has(c.id) ? 'essential' : semiEssentialIds.has(c.id) ? 'semi_essential' : 'discretionary',
    }))
    const essential = classified.filter(c => c.class === 'essential').reduce((s,c)=>s+Number(c.amount || 0),0)
    const semiEssential = classified.filter(c => c.class === 'semi_essential').reduce((s,c)=>s+Number(c.amount || 0),0)
    const discretionary = Math.max(0, ctx.monthly.expense - essential - semiEssential)
    const recurringMerchantNames = new Set((ctx.recurring || []).map(r => String(r.merchant || r.name || '').toLowerCase()))
    const merchantRecurrence = Object.entries(merchantCounts)
      .filter(([name, count]) => count >= 2 && !recurringMerchantNames.has(name.toLowerCase()))
      .map(([name, count]) => ({ name, count }))
      .sort((a,b)=>b.count-a.count)
    const txByDay = {}
    monthlyExpenses.forEach(t => { const day = String(t.date || '').slice(-2); txByDay[day] = (txByDay[day] || 0) + Calc.getExpenseLedgerAmount(t) })
    const merchantRules = monthlyExpenses.reduce((acc, t) => {
      const merchant = String(t.merchant || '').toLowerCase()
      if (/netflix|spotify|youtube|apple/.test(merchant)) acc.subscriptionLike += Calc.getExpenseLedgerAmount(t)
      if (/grab|bolt|taxi/.test(merchant)) acc.transportConvenience += Calc.getExpenseLedgerAmount(t)
      if (/shopee|lazada/.test(merchant)) acc.marketplace += Calc.getExpenseLedgerAmount(t)
      return acc
    }, { subscriptionLike:0, transportConvenience:0, marketplace:0 })
    return {
      weekendBias: weekdayAvg > 0 ? round2(weekendAvg / weekdayAvg) : null,
      microSpendCount: microSpend.length,
      microSpendTotal: round2(microSpendTotal),
      mostFrequentMerchant: Object.entries(merchantCounts).sort((a,b)=>b[1]-a[1])[0] || null,
      topCategory: currentTop || null,
      lifestyleInflation,
      essentialSpend: round2(essential),
      semiEssentialSpend: round2(semiEssential),
      discretionarySpend: round2(discretionary),
      discretionaryRatio: ctx.monthly.expense > 0 ? round2(discretionary / ctx.monthly.expense) : null,
      categoryClasses: classified,
      recurringCandidates: merchantRecurrence,
      paydayWindowSpend: round2(Object.entries(txByDay).filter(([day]) => Number(day) <= 5).reduce((s,[,v])=>s+v,0)),
      merchantRules:{
        subscriptionLike:round2(merchantRules.subscriptionLike),
        transportConvenience:round2(merchantRules.transportConvenience),
        marketplace:round2(merchantRules.marketplace),
      },
    }
  }

  function inferredArchetype(ctx) {
    const h = healthScore(ctx)
    const b = behaviorProfile(ctx)
    const normalizedIncome = incomeBasis(ctx).income
    if (h.components.liquidity < 45) return { id:'stabilizer', label:'สายตั้งหลัก', focus:'resilience' }
    if (normalizedIncome > 0 && (ctx.credit?.totals?.totalLiability || 0) > normalizedIncome * 0.5) return { id:'debt_clearer', label:'สายเคลียร์หนี้', focus:'debt' }
    if ((ctx.goals || []).length >= 2) return { id:'goal_builder', label:'สายพิชิตเป้าหมาย', focus:'goals' }
    if ((ctx.assets?.netWorth || 0) > (ctx.avgExpense || 0) * 6) return { id:'wealth_builder', label:'สายต่อยอดสินทรัพย์', focus:'growth' }
    if ((b.discretionaryRatio || 0) > 0.45) return { id:'optimizer', label:'สายปรับพฤติกรรม', focus:'discipline' }
    return { id:'balanced', label:'สายสมดุล', focus:'balanced' }
  }

  function personalizedGuidance(ctx) {
    const profile = loadProfile()
    const archetype = inferredArchetype(ctx)
    const h = healthScore(ctx)
    const b = behaviorProfile(ctx)
    const topLever = h.components.liquidity < 60
      ? 'กันเงินสำรองก่อน'
      : b.microSpendTotal > ctx.monthly.expense * 0.15
        ? 'ลดรายจ่ายย่อยสะสม'
        : profile.primaryFocus === 'goals'
          ? 'เร่งเป้าหมายหลัก'
        : 'รักษาเงินเข้าออกให้เสถียร'
    return {
      archetype,
      preferredTone: profile.coachingStyle,
      scorecard: {
        resilience: round2(h.components.resilience),
        discipline: round2(h.components.discipline),
        goalReadiness: round2(h.components.goals),
      },
      topLever,
      recommendedFocus: profile.primaryFocus === 'resilience' && archetype.focus !== 'balanced'
        ? archetype.focus
        : profile.primaryFocus,
    }
  }

  function focusLabel(id) {
    return ({
      resilience:'เงินสำรอง',
      goals:'เป้าหมาย',
      debt:'ลดหนี้',
      growth:'ต่อยอดสินทรัพย์',
      discipline:'คุมพฤติกรรม',
      balanced:'สมดุล',
    })[id] || 'สมดุล'
  }

  function sharedFinance(state = {}) {
    const bills = (state.splitBills || []).filter(bill => bill && !bill.archived)
    const peopleList = state.splitPeople || []
    const people = new Map(peopleList.map(p => [p.id, p]))
    const defaultSelfId = String(peopleList.find(p => p && (p.isSelf || p.isOwner))?.id || '')
    let receivable = 0
    let payable = 0
    let sharedExpense = 0
    const balances = {}
    bills.forEach(bill => {
      try {
        const result = typeof SplitBillCalc !== 'undefined' ? SplitBillCalc.calcResult(bill) : null
        if (!result) return
        sharedExpense += Number(result.finalTotal || 0)
        if (bill.settled) return
        const ownerId = String(bill.ownerPersonId || defaultSelfId || '')
        if (!ownerId) return
        ;(result.transfers || []).forEach(t => {
          const amt = Number(t.amount || 0)
          if (!(amt > 0.005)) return
          if (String(t.to) === ownerId) {
            const otherId = String(t.from)
            balances[otherId] = (balances[otherId] || 0) + amt
          } else if (String(t.from) === ownerId) {
            const otherId = String(t.to)
            balances[otherId] = (balances[otherId] || 0) - amt
          }
        })
      } catch(_) {}
    })
    Object.values(balances).forEach(v => {
      if (v > 0.005) receivable += v
      if (v < -0.005) payable += Math.abs(v)
    })
    // For the app's own data the shared-bill screen's ledger is the one formula:
    // it also takes off refunds and pay-backs that are already recorded.
    const ledger = typeof S !== 'undefined' && state === S && typeof SplitBillCalc !== 'undefined' ? SplitBillCalc.sharedLedger?.() : null
    if (ledger) {
      return {
        billCount:ledger.billCount,
        receivable:round2(ledger.waiting),
        payable:round2(ledger.owe),
        netSettlement:round2(ledger.net),
        sharedExpense:round2(sharedExpense),
        balances:ledger.people.filter(p => Math.abs(p.net) > 0.005).map(p => ({ id:p.id, name:p.name, net:round2(p.net) })),
      }
    }
    const rows = Object.entries(balances).map(([id, net]) => ({
      id, name:people.get(id)?.name || 'ไม่ทราบชื่อ', net:round2(net),
    })).sort((a,b)=>Math.abs(b.net)-Math.abs(a.net))
    return {
      billCount:bills.length,
      receivable:round2(receivable),
      payable:round2(payable),
      netSettlement:round2(receivable - payable),
      sharedExpense:round2(sharedExpense),
      balances:rows,
    }
  }

  function alertPriority(level) {
    return ({ high:100, medium:70, info:40, low:20 })[level] || 30
  }

  function normalizeCopilotAlert(alert = {}, index = 0) {
    const level = alert.level || 'info'
    const priority = Number(alert.priority ?? alertPriority(level))
    return {
      id: alert.id || `alert-${index + 1}`,
      level,
      severity: level,
      priority,
      title: alert.title || 'เรื่องที่ควรดู',
      body: alert.body || '',
      source: alert.source || 'copilot',
      actionLabel: alert.actionLabel || (level === 'high' ? 'จัดการตอนนี้' : 'ดูรายละเอียด'),
      metric: alert.metric || null,
    }
  }

  function proactiveAlertQueue(ctx, refs = {}) {
    const h = refs.health || healthScore(ctx)
    const f = refs.forecast || forecasts(ctx)
    const shared = refs.shared || sharedFinance(typeof S !== 'undefined' ? S : {})
    const alerts = []
    if (f.monthEndCash < 0) alerts.push({
      id:'cashflow-negative',
      level:'high',
      title:'เงินสดสิ้นเดือนเสี่ยงติดลบ',
      body:`คาดการณ์ ${formatNumber(f.monthEndCash)} บาท หลังหักรายจ่ายและภาระที่จะถึง`,
      source:'forecast',
      actionLabel:'กันเงินสดก่อน',
      metric:f.monthEndCash,
    })
    if (f.monthEndCash >= 0 && f.monthEndCash < Math.max(1000, Number(ctx.usable?.liquid || 0) * 0.15)) alerts.push({
      id:'cash-buffer-thin',
      level:'medium',
      title:'เงินสดปลายเดือนค่อนข้างบาง',
      body:`เหลือ buffer คาดการณ์ ${formatNumber(f.monthEndCash)} บาท`,
      source:'forecast',
      actionLabel:'ดูเงินสำรอง',
      metric:f.monthEndCash,
    })
    ;(f.budgetRisk || []).filter(b => ['high','medium'].includes(b.risk)).slice(0, 2).forEach((b, i) => {
      alerts.push({
        id:`budget-${b.id || b.categoryId || i}`,
        level:b.risk === 'high' ? 'high' : 'medium',
        priority:(b.risk === 'high' ? 90 : 62) + Math.min(8, i),
        title:`งบ ${b.label || b.name || 'หมวดนี้'} ${b.risk === 'high' ? 'เสี่ยงเกิน' : 'ใกล้เต็ม'}`,
        body:`แนวโน้ม ${formatNumber(b.projected)} บาท จากวงเงิน ${formatNumber(b.monthlyLimit || 0)} บาท`,
        source:'budget',
        actionLabel:'คุมงบ',
        metric:b.probability,
      })
    })
    if (ctx.upcomingCommitted > 0 && ctx.upcomingCommitted > Math.max(1, Number(ctx.usable?.liquid || 0)) * 0.6) alerts.push({
      id:'upcoming-heavy',
      level:'medium',
      title:'ภาระที่จะถึงกินเงินสดสูง',
      body:`อีก 30 วันมีรายการรอจ่ายประมาณ ${formatNumber(ctx.upcomingCommitted)} บาท`,
      source:'upcoming',
      actionLabel:'กันเงินจ่ายบิล',
      metric:ctx.upcomingCommitted,
    })
    if (shared.receivable > 0) alerts.push({
      id:'shared-receivable',
      level:'info',
      title:'มีเงินรอรับจากหารบิล',
      body:`ยอดรอรับประมาณ ${formatNumber(shared.receivable)} บาท`,
      source:'shared',
      actionLabel:'ดูยอดหารบิล',
      metric:shared.receivable,
    })
    const offTrackGoal = (f.goalForecasts || []).find(g => g.monthsToGoal === null || Number(g.progress?.daysLeft || 9999) < 0)
    if (offTrackGoal) alerts.push({
      id:`goal-${offTrackGoal.goal?.id || 'off-track'}`,
      level:'medium',
      title:`เป้าหมาย ${offTrackGoal.goal?.name || ''} ต้องทบทวน`,
      body: offTrackGoal.monthsToGoal === null ? 'ยังไม่มีเงินออมต่อเดือนที่พาไปถึงเป้าหมายได้' : 'เลยกำหนดหรือใกล้พลาดจากแผนเดิม',
      source:'goal',
      actionLabel:'ปรับแผนเป้าหมาย',
    })
    if (f.confidence === 'low') alerts.push({
      id:'forecast-low-confidence',
      level:'low',
      priority:18,
      title:'คาดการณ์ยังต้องใช้ข้อมูลเพิ่ม',
      body:'ระบบจะมั่นใจขึ้นเมื่อมีประวัติรายเดือนมากขึ้น',
      source:'explainability',
      actionLabel:'ดูเหตุผล',
    })
    if (h.total < 55) alerts.push({
      id:'health-watch',
      level:'medium',
      title:'สุขภาพการเงินต้องดูแลใกล้ชิด',
      body:`คะแนนรวม ${Math.round(h.total)}/100 ควรดูจุดที่อ่อนที่สุดก่อน`,
      source:'health',
      actionLabel:'ดูคะแนน',
      metric:h.total,
    })
    return alerts.map(normalizeCopilotAlert).sort((a,b)=>b.priority-a.priority)
  }

  function txDateValue(t) {
    const d = new Date(t?.date || '')
    return Number.isFinite(d.getTime()) ? d.getTime() : 0
  }

  function weeklyReview(ctx, refs = {}) {
    const b = refs.behavior || behaviorProfile(ctx)
    const f = refs.forecast || forecasts(ctx)
    const now = new Date()
    const postedExpenses = Calc.getPostedTransactions?.(ctx.txs)?.filter(t => t.type === 'expense') || []
    const last7Start = now.getTime() - 7 * 24 * 60 * 60 * 1000
    const prev7Start = now.getTime() - 14 * 24 * 60 * 60 * 1000
    const last7 = postedExpenses.filter(t => txDateValue(t) >= last7Start)
    const prev7 = postedExpenses.filter(t => txDateValue(t) >= prev7Start && txDateValue(t) < last7Start)
    const last7Total = round2(last7.reduce((s,t)=>s+Calc.getExpenseLedgerAmount(t),0))
    const prev7Total = round2(prev7.reduce((s,t)=>s+Calc.getExpenseLedgerAmount(t),0))
    const deltaPct = pct(last7Total, prev7Total)
    const direction = deltaPct === null ? 'ยังเทียบสัปดาห์ก่อนไม่ได้' : deltaPct > 10 ? 'ใช้เพิ่มจากสัปดาห์ก่อน' : deltaPct < -10 ? 'ใช้ลดลงจากสัปดาห์ก่อน' : 'ค่อนข้างนิ่ง'
    const top = b.topCategory
    const highlights = [
      `7 วันล่าสุดใช้ ${formatNumber(last7Total)} บาท`,
      top ? `หมวดเด่นคือ ${top.label || top.name || top.id}` : 'ยังไม่มีหมวดเด่น',
      b.weekendBias && b.weekendBias > 1.2 ? `วันหยุดสูงกว่าวันธรรมดา ${Math.round((b.weekendBias - 1) * 100)}%` : 'พฤติกรรมวันธรรมดา/วันหยุดไม่ต่างมาก',
    ]
    const focus = f.budgetRisk?.[0]?.risk === 'high'
      ? `คุมงบ ${f.budgetRisk[0].label || f.budgetRisk[0].name || 'หมวดเสี่ยง'}`
      : b.microSpendTotal > ctx.monthly.expense * 0.15
        ? 'ลดรายจ่ายเล็กสะสม'
        : 'รักษาจังหวะใช้เงินให้คงที่'
    return {
      title: direction,
      body: deltaPct === null ? 'ระบบเริ่มเก็บจังหวะรายสัปดาห์ให้แล้ว' : `เปลี่ยน ${Math.round(deltaPct)}% จากสัปดาห์ก่อน`,
      last7Total,
      prev7Total,
      highlights,
      focus,
    }
  }

  function monthlyCloseBrief(ctx, refs = {}) {
    const h = refs.health || healthScore(ctx)
    const f = refs.forecast || forecasts(ctx)
    const recs = refs.recommendations || adaptiveRecommendations(ctx)
    const checklist = [
      { id:'reserve-bills', label:'กันเงินสำหรับบิลที่กำลังจะถึง', done: ctx.upcomingCommitted <= 0 || Number(ctx.usable?.liquid || 0) >= ctx.upcomingCommitted },
      { id:'review-budget', label:'เช็กงบหมวดที่เสี่ยงเกิน', done: !f.budgetRisk?.some(b => b.risk === 'high') },
      { id:'review-goals', label:'ทบทวนเป้าหมายที่ต้องเพิ่มเงินออม', done: !f.goalForecasts?.some(g => g.monthsToGoal === null) },
      { id:'learn-next-action', label:'เลือกสิ่งที่ควรทำต่อของเดือนนี้', done: !recs[0] },
    ]
    return {
      title: h.total >= 70 ? 'ปิดเดือนได้ค่อนข้างมั่นใจ' : 'ควรปิดเดือนแบบระวัง',
      body:`เงินสิ้นเดือนคาดการณ์ ${formatNumber(f.monthEndCash)} บาท · คะแนน ${Math.round(h.total)}/100`,
      projectedMonthEndCash:f.monthEndCash,
      checklist,
    }
  }

  function copilotBrief(ctx) {
    const h = healthScore(ctx)
    const f = forecasts(ctx)
    const b = behaviorProfile(ctx)
    const recs = adaptiveRecommendations(ctx)
    const shared = sharedFinance(typeof S !== 'undefined' ? S : {})
    const monthly = monthlyAutopilot(ctx)
    const refs = { health:h, forecast:f, behavior:b, recommendations:recs, shared }
    const alerts = proactiveAlertQueue(ctx, refs)
    const weekly = weeklyReview(ctx, refs)
    const closing = monthlyCloseBrief(ctx, refs)
    const nextBestAction = recs[0] || null
    const actionQueue = [
      nextBestAction ? { id:`rec-${nextBestAction.id}`, type:'recommendation', title:nextBestAction.title, body:nextBestAction.body, priority:nextBestAction.learnedPriority || nextBestAction.priority || 50 } : null,
      alerts[0] ? { id:`alert-${alerts[0].id}`, type:'alert', title:alerts[0].title, body:alerts[0].body, priority:alerts[0].priority } : null,
      { id:'weekly-review', type:'review', title:weekly.focus, body:weekly.body, priority:45 },
    ].filter(Boolean).sort((a,b)=>b.priority-a.priority)
    return {
      generatedAt:new Date().toISOString(),
      headline: alerts.some(a => a.level === 'high')
        ? 'มีเรื่องสำคัญที่ควรดูวันนี้'
        : h.total >= 70 ? 'ภาพรวมยังแข็งแรง' : 'มีจุดที่ควรดูแลวันนี้',
      priority: alerts[0]?.level || (h.total >= 70 ? 'low' : 'medium'),
      today: {
        health:h,
        projectedMonthEndCash:f.monthEndCash,
        remainingBudget:f.budgetRemaining,
        confidence:f.confidence,
      },
      alerts,
      nextBestAction,
      weeklyReview: weekly,
      monthlyClose: closing,
      actionQueue,
      notificationReady: {
        schedule:'daily',
        channels:['in_app'],
        alertCount:alerts.length,
        highPriorityCount:alerts.filter(a => a.level === 'high').length,
      },
      openingBrief: monthly.openingPlan,
      closingBrief: monthly.closingReview,
    }
  }

  function proactiveBrief(ctx) {
    return copilotBrief(ctx)
  }

  function decisionLab(ctx, customScenarios = []) {
    const defaults = [
      { id:'baseline', name:'ฐานปัจจุบัน', note:'ไม่เปลี่ยนอะไร', input:{}, intent:'stability' },
      { id:'save-more', name:'ออมเพิ่ม', note:'เพิ่มเงินออม 5,000 บาท', input:{ savingsDelta:5000 }, intent:'goals' },
      { id:'cut-spend', name:'ลดรายจ่าย', note:'ลดรายจ่าย 5,000 บาท', input:{ expenseDelta:-5000 }, intent:'discipline' },
      { id:'income-up', name:'เพิ่มรายรับ', note:'รายรับเพิ่ม 10,000 บาท', input:{ incomeDelta:10000 }, intent:'growth' },
      { id:'purchase', name:'ซื้อของก้อนใหญ่', note:'ค่าใช้จ่ายก้อนเดียว 30,000 บาท', input:{ oneOffExpense:30000 }, intent:'spend' },
    ]
    const scenarios = compareScenarios(ctx, customScenarios.length ? customScenarios : defaults)
    const baseline = scenarios.find(s => s.id === 'baseline') || runScenario(ctx, {})
    const bufferBase = Math.max(1, Math.abs(Number(baseline.monthEndCash || 0)), Number(ctx.avgExpense || 0), Number(ctx.usable?.liquid || 0))
    const options = scenarios.map(s => {
      const cashScore = clamp((Number(s.monthEndCash || 0) / bufferBase) * 45 + 35, 0, 55)
      const savingsScore = s.savingsRate === null ? 12 : clamp(Number(s.savingsRate || 0), 0, 35)
      const riskPenalty = s.risk === 'high' ? 28 : s.risk === 'medium' ? 12 : 0
      const deltaBoost = clamp(Number(s.deltaCash || 0) / Math.max(1, ctx.avgExpense || 1) * 12, -12, 12)
      const score = round2(clamp(cashScore + savingsScore + deltaBoost - riskPenalty, 0, 100))
      const tradeoffs = []
      if (s.monthEndCash < 0) tradeoffs.push('เงินสิ้นเดือนติดลบ')
      else if (s.monthEndCash < Math.max(1000, Number(ctx.usable?.liquid || 0) * 0.15)) tradeoffs.push('เงินสำรองปลายเดือนบาง')
      if (s.savingsRate !== null && s.savingsRate < 10) tradeoffs.push('อัตราออมต่ำกว่าเกณฑ์สบายใจ')
      if (s.input?.oneOffExpense > 0) tradeoffs.push('มีค่าใช้จ่ายก้อนเดียว')
      if (s.deltaCash > 0) tradeoffs.push(`เงินสดดีขึ้น ${formatNumber(s.deltaCash)} บาท`)
      const why = s.risk === 'low'
        ? 'เงินเดือนนี้ยังรับไหวและความเสี่ยงต่ำ'
        : s.risk === 'medium'
          ? 'ทำได้แต่ควรเผื่อ buffer'
          : 'กระทบเงินสดแรงกว่าระดับที่ควรรับ'
      return {
        ...s,
        score,
        verdict: score >= 75 ? 'น่าเลือก' : score >= 55 ? 'เลือกได้แบบระวัง' : 'ยังไม่ควรเลือก',
        why,
        tradeoffs: tradeoffs.length ? tradeoffs : ['ยังไม่มีข้อควรระวังเด่นจากข้อมูลตอนนี้'],
      }
    }).sort((a,b)=>b.score-a.score)
    const recommended = options[0] || null
    const sensitivity = [
      {
        id:'expense-plus-5000',
        label:'ถ้ารายจ่ายเพิ่มอีก 5,000',
        result:runScenario(ctx, { expenseDelta:5000 }),
      },
      {
        id:'income-minus-5000',
        label:'ถ้ารายรับลดลง 5,000',
        result:runScenario(ctx, { incomeDelta:-5000 }),
      },
      {
        id:'bill-plus-5000',
        label:'ถ้ามีภาระก้อนเพิ่ม 5,000',
        result:runScenario(ctx, { oneOffExpense:5000 }),
      },
    ].map(row => ({
      ...row,
      monthEndCash:row.result.monthEndCash,
      risk:row.result.risk,
    }))
    return {
      generatedAt:new Date().toISOString(),
      recommended,
      options,
      sensitivity,
      guardrails:[
        `รักษาเงินสิ้นเดือนให้มากกว่า ${formatNumber(Math.max(1000, Number(ctx.usable?.liquid || 0) * 0.15))} บาท`,
        `ภาระที่จะถึง 30 วันประมาณ ${formatNumber(ctx.upcomingCommitted || 0)} บาท`,
        `รายจ่ายคาดการณ์เดือนนี้ ${formatNumber(ctx.projectedExpense || 0)} บาท`,
      ],
    }
  }

  function normalizeLifePlan(plan = {}) {
    const targetDate = plan.targetDate || ''
    const targetAmount = round2(plan.targetAmount || 0)
    const currentAmount = round2(plan.currentAmount || 0)
    return {
      // Random suffix: two plans saved in the same millisecond must not share an id.
      id: plan.id || `life-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      type: plan.type || 'other',
      title: plan.title || 'แผนชีวิต',
      targetAmount,
      currentAmount,
      targetDate,
      priority: plan.priority || 'medium',
      linkedGoalId: plan.linkedGoalId || '',
      createdAt: plan.createdAt || new Date().toISOString(),
    }
  }

  function loadLifePlans() {
    return loadJson(LIFE_PLAN_KEY, []).map(normalizeLifePlan)
  }

  function saveLifePlan(plan) {
    const rows = loadLifePlans()
    const next = normalizeLifePlan(plan)
    const idx = rows.findIndex(r => r.id === next.id)
    if (idx >= 0) rows[idx] = next
    else rows.unshift(next)
    saveJson(LIFE_PLAN_KEY, rows.slice(0,100))
    return next
  }

  function deleteLifePlan(id) {
    const rows = loadLifePlans().filter(p => p.id !== id)
    saveJson(LIFE_PLAN_KEY, rows)
    return rows
  }

  function lifePlanningSummary(ctx) {
    const today = new Date()
    const plans = loadLifePlans().map(plan => {
      const remaining = Math.max(0, plan.targetAmount - plan.currentAmount)
      const monthsLeft = plan.targetDate
        ? Math.max(1, Math.ceil((new Date(plan.targetDate) - today) / (1000 * 60 * 60 * 24 * 30.4375)))
        : null
      const requiredMonthly = monthsLeft ? round2(remaining / monthsLeft) : null
      return { ...plan, remaining, monthsLeft, requiredMonthly }
    })
    const requiredMonthlyTotal = round2(plans.reduce((s,p)=>s+Number(p.requiredMonthly || 0),0))
    const availableMonthly = round2(Math.max(0, Number(ctx.projectedIncome || 0) - Number(ctx.projectedExpense || 0)))
    return {
      plans,
      requiredMonthlyTotal,
      availableMonthly,
      gap: round2(Math.max(0, requiredMonthlyTotal - availableMonthly)),
      feasible: requiredMonthlyTotal <= availableMonthly,
    }
  }

  function actionProposals(ctx) {
    const rows = []
    const recurringNames = new Set((ctx.recurring || []).map(r => String(r.merchant || r.name || '').toLowerCase()))
    const repeatedMerchant = ctx.merchantBreakdown?.find(m => Number(m.count || 0) >= 2 && m.merchant !== 'ไม่ระบุร้านค้า' && !recurringNames.has(String(m.merchant || '').toLowerCase()))
    if (repeatedMerchant) {
      rows.push({
        id:'create-recurring-from-merchant',
        type:'create_recurring',
        title:`เพิ่ม "${repeatedMerchant.merchant}" เป็นรายการประจำ`,
        rationale:'พบหลายครั้งในเดือนนี้และยังไม่ได้ตั้งเป็น recurring',
        preview:`สร้างรายการประจำประมาณ ${formatNumber(repeatedMerchant.amount / repeatedMerchant.count)} บาท`,
        payload:{ merchant:repeatedMerchant.merchant, amount:round2(repeatedMerchant.amount / repeatedMerchant.count) },
      })
    }
    const h = healthScore(ctx)
    if (h.components.liquidity < 60 && !(ctx.goals || []).some(({goal}) => /ฉุกเฉิน/.test(goal.name || ''))) {
      rows.push({
        id:'create-emergency-goal',
        type:'create_goal',
        title:'สร้างเป้าหมายเงินสำรองฉุกเฉิน',
        rationale:'เงินสำรองยังต่ำกว่าเกณฑ์พื้นฐาน',
        preview:`ตั้งเป้า ${formatNumber((ctx.avgExpense || 0) * 3)} บาท`,
        payload:{ targetAmount:round2((ctx.avgExpense || 0) * 3) },
      })
    }
    return rows
  }

  function loadProfile() {
    return loadJson(PROFILE_KEY, {
      riskPreference:'balanced',
      primaryFocus:'resilience',
      preferredSavingsRate:20,
      coachingStyle:'balanced',
      updatedAt:null,
    })
  }

  function saveProfile(profile) {
    const next = { ...loadProfile(), ...profile, updatedAt:new Date().toISOString() }
    saveJson(PROFILE_KEY, next)
    return next
  }

  function loadMemory() {
    return loadJson(MEMORY_KEY, []).map(normalizeMemory)
  }

  function remember(entry) {
    const list = loadMemory()
    list.unshift(normalizeMemory(entry))
    saveJson(MEMORY_KEY, list.slice(0, 100))
    return list[0]
  }

  function recommendationFeedback(id, rating, meta = {}) {
    const mapped = rating === 'not_helpful' ? 'not_relevant' : rating
    const normalizedRating = FEEDBACK_RATINGS.has(mapped) ? mapped : 'not_relevant'
    const list = loadJson(FEEDBACK_KEY, [])
    const next = list.filter(x => !(x.id === id && x.rating === normalizedRating))
    next.push({
      id,
      rating: normalizedRating,
      type:meta.type || '',
      source:meta.source || '',
      reason:meta.reason || '',
      context:meta.context || null,
      at:new Date().toISOString(),
    })
    saveJson(FEEDBACK_KEY, next.slice(-200))
  }

  function recommendationFeedbackMap() {
    const rows = loadJson(FEEDBACK_KEY, [])
    const map = new Map()
    rows.forEach(r => {
      const cur = map.get(r.id) || { helpful:0, not_relevant:0, already_knew:0, acted:0, snoozed:0, hide_type:0 }
      if (r.rating === 'helpful') cur.helpful++
      if (r.rating === 'not_relevant') cur.not_relevant++
      if (r.rating === 'already_knew') cur.already_knew++
      if (r.rating === 'acted') cur.acted++
      if (r.rating === 'snoozed') cur.snoozed++
      if (r.rating === 'hide_type') cur.hide_type++
      map.set(r.id, cur)
    })
    return map
  }

  function recommendationFeedbackSummary() {
    const rows = loadJson(FEEDBACK_KEY, [])
    const byType = {}
    rows.forEach(r => {
      const key = r.type || r.id || 'unknown'
      const cur = byType[key] || { helpful:0, not_relevant:0, already_knew:0, acted:0, snoozed:0, hide_type:0 }
      if (r.rating in cur) cur[r.rating]++
      byType[key] = cur
    })
    return byType
  }

  function loadActionLog() {
    return loadJson(ACTION_LOG_KEY, [])
  }

  function recordActionLog(entry) {
    const rows = loadActionLog()
    rows.unshift({ id:`act-${Date.now().toString(36)}`, at:new Date().toISOString(), undoneAt:null, ...entry })
    saveJson(ACTION_LOG_KEY, rows.slice(0,100))
    return rows[0]
  }

  function markActionUndone(id) {
    const rows = loadActionLog().map(r => r.id === id ? { ...r, undoneAt:new Date().toISOString() } : r)
    saveJson(ACTION_LOG_KEY, rows)
  }

  function adaptiveRecommendations(ctx) {
    const profile = loadProfile()
    const h = healthScore(ctx)
    const f = forecasts(ctx)
    const g = goalOptimization(ctx)
    const b = behaviorProfile(ctx)
    const rows = []
    if (h.components.liquidity < 60) rows.push({ id:'build-emergency-fund', priority:profile.primaryFocus === 'resilience' ? 105 : 95, title:'เร่งสร้างเงินสำรอง', body:'เงินสำรองยังต่ำกว่าเกณฑ์พื้นฐาน ควรกันเงินก่อนลงทุนเพิ่ม' })
    if (f.monthEndCash < 0) rows.push({ id:'protect-cashflow', priority:100, title:'ป้องกันเงินสดติดลบ', body:'คาดการณ์สิ้นเดือนอาจติดลบ ควรลดรายจ่ายและกันเงินสำหรับบิลก่อน' })
    if (f.budgetRisk[0]?.risk === 'high') rows.push({ id:'fix-budget-overrun', priority:85, title:`คุมงบ ${f.budgetRisk[0].label}`, body:`แนวโน้มอาจใช้ถึง ${formatNumber(f.budgetRisk[0].projected)} บาท` })
    if (g.priorities[0]?.gap > 0) rows.push({ id:'repair-goal-plan', priority:profile.primaryFocus === 'goals' ? 90 : 70, title:`เร่งเป้าหมาย ${g.priorities[0].goal.name}`, body:`ควรเพิ่มเงินออมอีกประมาณ ${formatNumber(g.priorities[0].gap)} บาทต่อเดือน` })
    if (b.weekendBias && b.weekendBias > 1.25) rows.push({ id:'watch-weekend-spend', priority:50, title:'จับตารายจ่ายช่วงวันหยุด', body:'ค่าใช้จ่ายเฉลี่ยวันหยุดสูงกว่าวันธรรมดาชัดเจน' })
    if (b.microSpendTotal > ctx.monthly.expense * 0.2 && ctx.monthly.expense > 0) rows.push({ id:'trim-micro-spend', priority:55, title:'รายจ่ายเล็กสะสมสูง', body:`รายการไม่เกิน 200 บาทรวม ${formatNumber(b.microSpendTotal)} บาท` })
    const personalization = personalizedGuidance(ctx)
    if (personalization.archetype.id === 'optimizer' && b.merchantRules.marketplace > 0) rows.push({ id:'reduce-marketplace-drift', priority:58, title:'ช้อป marketplace เริ่มเด่น', body:`เดือนนี้รวม ${formatNumber(b.merchantRules.marketplace)} บาท` })
    const feedback = recommendationFeedbackMap()
    return rows.map(r => {
      const fb = feedback.get(r.id)
      const outcomeBoost = loadJson(FEEDBACK_KEY, []).filter(x => x.id === r.id && x.source === 'outcome').length * 6
      const learned = (fb ? (fb.helpful * 8) + (fb.acted * 12) - (fb.not_relevant * 14) - (fb.already_knew * 5) - (fb.snoozed * 3) - (fb.hide_type * 100) : 0) + outcomeBoost
      const ranked = { ...r, learnedPriority: r.priority + learned, feedback:fb || null }
      return { ...ranked, explanation: recommendationExplanation(ranked, ctx, { health:h, forecast:f, goals:g, behavior:b }) }
    }).sort((a,b)=>b.learnedPriority-a.learnedPriority)
  }

  function recordRecommendationOutcome(id, outcome, metrics = {}) {
    recommendationFeedback(id, 'acted', { source:'outcome', context:{ outcome, metrics } })
  }

  function learningEngine(ctx) {
    const profile = loadProfile()
    const guide = personalizedGuidance(ctx)
    const behavior = behaviorProfile(ctx)
    const feedbackRows = loadJson(FEEDBACK_KEY, [])
    const feedbackSummary = recommendationFeedbackSummary()
    const actions = loadActionLog()
    const memories = loadMemory()
    const recommendations = adaptiveRecommendations(ctx).slice(0, 3)
    const activeActions = actions.filter(a => !a.undoneAt)
    const feedbackTotals = feedbackRows.reduce((acc, r) => {
      acc.total++
      acc[r.rating] = (acc[r.rating] || 0) + 1
      return acc
    }, { total:0, helpful:0, not_relevant:0, already_knew:0, acted:0, snoozed:0, hide_type:0 })
    const typeScores = Object.entries(feedbackSummary).map(([type, v]) => ({
      type,
      score: Number(v.helpful || 0) * 2 + Number(v.acted || 0) * 3 - Number(v.not_relevant || 0) * 2 - Number(v.snoozed || 0) - Number(v.hide_type || 0) * 4,
      stats:v,
    })).sort((a,b)=>b.score-a.score)
    const usefulTypes = typeScores.filter(x => x.score > 0).slice(0, 3).map(x => x.type)
    const avoidedTypes = typeScores.filter(x => x.score < 0).slice(-3).map(x => x.type)
    const signalCount = feedbackTotals.total + activeActions.length + memories.length + Math.min(4, recommendations.length)
    const learningScore = clamp(
      24 +
      feedbackTotals.helpful * 6 +
      feedbackTotals.acted * 10 +
      activeActions.length * 6 +
      memories.length * 3 -
      feedbackTotals.not_relevant * 3 -
      feedbackTotals.hide_type * 8,
      0,
      100
    )
    const confidence = signalCount >= 12
      ? { level:'high', label:'มั่นใจสูง', tone:'good', reason:'มีสิ่งที่คุณเคยกดบอกและกดทำมากพอให้จัดลำดับคำแนะนำได้ดีขึ้น' }
      : signalCount >= 5
        ? { level:'medium', label:'มั่นใจกลาง', tone:'info', reason:'เริ่มเห็นรูปแบบจากสิ่งที่คุณกดบอกและพฤติกรรมแล้ว' }
        : { level:'low', label:'กำลังเรียนรู้', tone:'warn', reason:'ยังต้องใช้สิ่งที่คุณกดบอกหรือกดทำเพิ่ม เพื่อปรับคำแนะนำให้แม่นขึ้น' }
    const adaptations = [
      feedbackTotals.acted > 0 ? `ให้ความสำคัญกับเรื่องที่คุณเคยกดทำจริง (${feedbackTotals.acted} ครั้ง)` : 'รอดูว่าคำแนะนำแบบไหนที่คุณกดทำจริง',
      usefulTypes.length ? `แนะนำเรื่องที่เคยช่วยได้ก่อน: ${usefulTypes.join(', ')}` : `เริ่มจากโฟกัสหลัก: ${focusLabel(guide.recommendedFocus)}`,
      avoidedTypes.length ? `ลดเรื่องที่คุณบอกว่ายังไม่ตรง: ${avoidedTypes.join(', ')}` : `ใช้โทนคำแนะนำแบบ${profile.coachingStyle === 'direct' ? 'ตรงไปตรงมา' : profile.coachingStyle === 'gentle' ? 'นุ่มนวล' : 'สมดุล'}`,
      behavior.discretionaryRatio > 0.35 ? 'จับตารายจ่ายยืดหยุ่น เพราะมีสัดส่วนเด่นในเดือนนี้' : 'ใช้ภาพรวมเงินเข้าออกเป็นสัญญาณหลัก',
    ]
    const nextExperiments = recommendations.map((r, i) => ({
      id:r.id,
      rank:i + 1,
      title:r.title,
      body:r.body,
      priority:round2(r.learnedPriority || r.priority || 0),
    }))
    return {
      learningScore:round2(learningScore),
      confidence,
      profile:{
        archetype:guide.archetype,
        focus:guide.recommendedFocus,
        focusLabel:focusLabel(guide.recommendedFocus),
        tone:profile.coachingStyle,
        savingsRate:profile.preferredSavingsRate,
      },
      learnedPreferences:{
        usefulTypes,
        avoidedTypes,
        actedCount:feedbackTotals.acted,
        helpfulCount:feedbackTotals.helpful,
        notRelevantCount:feedbackTotals.not_relevant,
        activeActionCount:activeActions.length,
        memoryCount:memories.length,
      },
      adaptations,
      nextExperiments,
      signals:{
        feedbackCount:feedbackTotals.total,
        actionCount:actions.length,
        activeActionCount:activeActions.length,
        memoryCount:memories.length,
      },
    }
  }

  function learningNudges(ctx) {
    const learning = learningEngine(ctx)
    const rows = []
    if (learning.signals.feedbackCount < 3) rows.push({ id:'add-feedback', title:'บอกระบบเพิ่มอีกนิด', body:'กดว่าคำแนะนำไหนช่วยได้หรือยังไม่ตรง ระบบจะจัดลำดับได้แม่นขึ้น' })
    if (learning.learnedPreferences.notRelevantCount > learning.learnedPreferences.helpfulCount) rows.push({ id:'clarify-preference', title:'ปรับโฟกัสคำแนะนำ', body:'มีสัญญาณว่าบางคำแนะนำไม่ตรง อาจปรับโฟกัสหรือสไตล์โค้ช' })
    if (!learning.nextExperiments.length) rows.push({ id:'add-data', title:'เติมข้อมูลให้เห็น pattern', body:'เพิ่มรายการ เป้าหมาย หรืองบ เพื่อให้ระบบทดลองคำแนะนำถัดไปได้' })
    if (!rows.length) rows.push({ id:'keep-learning', title:'ระบบเริ่มจับทางได้แล้ว', body:'กดบอกหลังลองทำต่อไป เพื่อให้คำแนะนำรอบถัดไปเฉียบขึ้น' })
    return rows
  }

  function monthlyAutopilot(ctx) {
    const h = healthScore(ctx)
    const f = forecasts(ctx)
    const recs = adaptiveRecommendations(ctx)
    return {
      openingPlan: {
        reserveForBills: round2(ctx.upcomingCommitted),
        suggestedSavings: round2(Math.max(0, ctx.projectedIncome * (loadProfile().preferredSavingsRate || 20) / 100)),
        topFocus: recs[0] || null,
      },
      closingReview: {
        health: h,
        projectedMonthEndCash: f.monthEndCash,
        topLearning: recs[0]?.title || 'ยังไม่มีประเด็นเด่น',
      },
    }
  }

  function featureForMonth(S, month, previousRow = null, currentContext = null) {
    const state = S || {}
    const txs = state.transactions || []
    const cats = state.categories || { expense: [], income: [] }
    const isCurrent = month === currentMonth()
    const ctx = isCurrent ? (currentContext || buildContext(state)) : null
    const monthly = ctx?.monthly || Calc.getMonthlyIncomeExpense(txs, month, state.loans, state.wallets)
    const expenseCategories = ctx?.expenseCategories || Calc.getCategoryBreakdown(txs, month, { type:'expense', categories:cats.expense || [] })
    const previousExpenseCategories = ctx?.previousExpenseCategories || Calc.getCategoryBreakdown(txs, prevMonth(month), { type:'expense', categories:cats.expense || [] })
    const previousMap = new Map(previousExpenseCategories.map(c => [c.id, c]))
    const categoryActuals = Object.fromEntries(expenseCategories.map(c => [c.id, round2(c.amount)]))
    const categoryForecasts = isCurrent
      ? Object.fromEntries(expenseCategories.map(c => [c.id, round2(c.amount / Math.max(0.05, ctx.elapsedRatio || 1))]))
      : { ...(previousRow?.categoryForecasts || {}) }
    return {
      schemaVersion:FEATURE_SCHEMA_VERSION,
      month,
      generatedAt:new Date().toISOString(),
      metrics:{
        income:round2(monthly.income),
        expense:round2(monthly.expense),
        adjustedIncome:round2(Math.max(0, monthly.income - excludedAmountForMonth(month, 'income'))),
        adjustedExpense:round2(Math.max(0, monthly.expense - excludedAmountForMonth(month, 'expense'))),
        savingsRate:monthly.savingsRate,
      },
      behavior:{
        topCategory:expenseCategories[0] || null,
        biggestCategoryIncrease: expenseCategories
          .map(c => ({ ...c, delta:c.amount - Number(previousMap.get(c.id)?.amount || 0) }))
          .sort((a,b)=>b.delta-a.delta)[0] || null,
      },
      categoryActuals,
      categoryForecasts,
      events:memoryForMonth(month),
      health:isCurrent ? healthScore(ctx) : (previousRow?.health || null),
      forecast:{
        // Kept from mid-month on: a forecast redone on the last day would always
        // look right when it is scored against the month.
        predictedExpense:isCurrent && !(ctx.day > 15 && Number.isFinite(previousRow?.forecast?.predictedExpense)) ? forecasts(ctx).spendForecast : (previousRow?.forecast?.predictedExpense ?? null),
        actualExpense:round2(Math.max(0, monthly.expense - excludedAmountForMonth(month, 'expense'))),
      },
    }
  }

  function loadFeatureStore() {
    const raw = loadJson(FEATURE_KEY, { version:FEATURE_SCHEMA_VERSION, rows:[] })
    if (Array.isArray(raw)) return { version:1, rows:raw }
    return raw && Array.isArray(raw.rows) ? raw : { version:FEATURE_SCHEMA_VERSION, rows:[] }
  }

  function saveFeatureStore(rows) {
    saveJson(FEATURE_KEY, { version:FEATURE_SCHEMA_VERSION, rows })
  }

  function loadFeatureStoreMeta() {
    return loadJson(FEATURE_META_KEY, {
      schemaVersion: FEATURE_SCHEMA_VERSION,
      builtForMonth: '',
      lastBuiltAt: '',
      monthsBack: 0,
      sourceHash: '',
    })
  }

  function saveFeatureStoreMeta(meta) {
    saveJson(FEATURE_META_KEY, {
      schemaVersion: FEATURE_SCHEMA_VERSION,
      builtForMonth: currentMonth(),
      lastBuiltAt: new Date().toISOString(),
      monthsBack: 12,
      sourceHash: '',
      ...meta,
    })
  }

  function* sourceSignatureSteps(S = {}) {
    // Include every row's content: count/latest-marker signatures miss edits to
    // an older purchase, a budget, or a card's billing settings. Hash small
    // records separately so background callers can pause during large ledgers.
    let hash = 2166136261
    const multiply = Math.imul
    const add = value => {
      const text = JSON.stringify(value) ?? 'undefined'
      for (let i = 0; i < text.length; i++) hash = multiply(hash ^ text.charCodeAt(i), 16777619) >>> 0
      hash = multiply(hash ^ 255, 16777619) >>> 0
    }
    const fields = ['transactions','wallets','categories','budgets','incomeBudgets','settings','recurring','upcomingBills','merchants','ccBenefits','ccBenefitRules','goals','loans','bnplPlans','creditLimitGroups','netWorthSnapshots','marketPrices','cryptoAssets','cryptoHoldings','cryptoTransactions','splitBills','privileges']
    for (const key of fields) {
      add(key)
      const value = S[key]
      if (Array.isArray(value)) {
        add(value.length)
        for (let i = 0; i < value.length; i++) {
          add(value[i])
          if ((i + 1) % 200 === 0) yield
        }
      } else add(value)
      yield
    }
    for (const key of [MEMORY_KEY,PROFILE_KEY,FEEDBACK_KEY,ACTION_LOG_KEY,LIFE_PLAN_KEY]) {
      add(key)
      add(loadJson(key, null))
      yield
    }
    const date = Calc.todayLocalISO?.() || new Date().toISOString().slice(0,10)
    return `${FEATURE_SCHEMA_VERSION}||${currentMonth()}||${date}||${hash.toString(16)}`
  }

  function sourceSignature(S = {}) {
    const steps = sourceSignatureSteps(S)
    let step
    do { step = steps.next() } while (!step.done)
    return step.value
  }

  function hasFeatureMonths(store, months = []) {
    const available = new Set((store?.rows || []).map(row => row.month))
    return months.every(month => available.has(month))
  }

  function isFeatureStoreFresh(S, opts = {}) {
    const month = currentMonth()
    const requiredMonths = opts.requiredMonths || [month, prevMonth(month)].filter(Boolean)
    const store = loadFeatureStore()
    const meta = loadFeatureStoreMeta()
    const sourceHash = sourceSignature(S)
    return Boolean(
      meta.schemaVersion === FEATURE_SCHEMA_VERSION &&
      meta.builtForMonth === month &&
      meta.sourceHash === sourceHash &&
      hasFeatureMonths(store, requiredMonths)
    )
  }

  function rebuildFeatureStore(S, monthsBack = 12) {
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now()
    mark('rebuildFull.start', { monthsBack })
    const months = Calc.getMonths?.(monthsBack) || [currentMonth()]
    const previousRows = new Map((loadFeatureStore().rows || []).map(row => [row.month, row]))
    const rows = months.map(m => featureForMonth(S, m, previousRows.get(m)))
    saveFeatureStore(rows)
    saveFeatureStoreMeta({
      schemaVersion: FEATURE_SCHEMA_VERSION,
      builtForMonth: currentMonth(),
      monthsBack,
      sourceHash: sourceSignature(S),
      rebuiltMonths: months,
      mode: 'full',
    })
    mark('rebuildFull.done', { months: rows.length, duration: Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started) * 10) / 10 })
    return rows
  }

  function rebuildFeatureStoreIncremental(S, opts = {}) {
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const monthsBack = Number(opts.monthsBack || 12)
    const month = currentMonth()
    const previous = prevMonth(month)
    const requested = Array.isArray(opts.months) ? opts.months : []
    const months = [...new Set([month, previous, ...requested].filter(Boolean))]
    const sourceHash = sourceSignature(S)
    const store = loadFeatureStore()
    const meta = loadFeatureStoreMeta()

    if (opts.forceFull || store.version !== FEATURE_SCHEMA_VERSION || !(store.rows || []).length) {
      mark('rebuildIncremental.fullFallback', { reason: opts.forceFull ? 'forceFull' : !(store.rows || []).length ? 'missing-store' : 'schema' })
      return rebuildFeatureStore(S, monthsBack)
    }

    if (!opts.force && meta.schemaVersion === FEATURE_SCHEMA_VERSION && meta.builtForMonth === month && meta.sourceHash === sourceHash && hasFeatureMonths(store, months)) {
      mark('rebuildIncremental.skip', { reason: 'fresh', month })
      return store.rows
    }

    mark('rebuildIncremental.start', { months })
    const rebuilt = new Map((store.rows || []).map(row => [row.month, row]))
    months.forEach(m => rebuilt.set(m, featureForMonth(S, m, rebuilt.get(m))))

    const allowed = new Set(Calc.getMonths?.(monthsBack) || [month])
    const rows = [...rebuilt.values()]
      .filter(row => allowed.has(row.month))
      .sort((a, b) => String(b.month || '').localeCompare(String(a.month || '')))
      .slice(0, monthsBack)

    saveFeatureStore(rows)
    saveFeatureStoreMeta({
      schemaVersion: FEATURE_SCHEMA_VERSION,
      builtForMonth: month,
      monthsBack,
      sourceHash,
      rebuiltMonths: months,
      mode: 'incremental',
    })
    mark('rebuildIncremental.done', { months: months.length, totalRows: rows.length, duration: Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started) * 10) / 10 })
    return rows
  }

  async function rebuildFeatureStoreIncrementalAsync(S, opts = {}) {
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now()
    await yieldBackground(opts)
    const monthsBack = Number(opts.monthsBack || 12)
    const month = currentMonth()
    const requested = Array.isArray(opts.months) ? opts.months : []
    const sourceHash = await drainBackground(sourceSignatureSteps(S), opts)
    const store = loadFeatureStore()
    const meta = loadFeatureStoreMeta()
    const full = opts.forceFull || store.version !== FEATURE_SCHEMA_VERSION || !(store.rows || []).length
    const allowedMonths = Calc.getMonths?.(monthsBack) || [month]
    const months = full ? allowedMonths : [...new Set([month, prevMonth(month), ...requested].filter(Boolean))]
    if (!full && !opts.force && meta.schemaVersion === FEATURE_SCHEMA_VERSION && meta.builtForMonth === month && meta.sourceHash === sourceHash && hasFeatureMonths(store, months)) {
      checkCancelled(opts)
      if (sourceSignature(S) !== sourceHash) abortBackground()
      checkCancelled(opts)
      mark('rebuildIncremental.skip', { reason:'fresh', month })
      return store.rows
    }

    mark(full ? 'rebuildFull.start' : 'rebuildIncremental.start', { months, background:true })
    const previousRows = new Map((store.rows || []).map(row => [row.month, row]))
    const rebuilt = full ? new Map() : new Map(previousRows)
    const ctx = opts.ctx || await buildContextAsync(S, opts)
    for (const featureMonth of months) {
      await yieldBackground(opts)
      rebuilt.set(featureMonth, featureForMonth(S, featureMonth, previousRows.get(featureMonth), ctx))
    }
    const allowed = new Set(allowedMonths)
    const rows = [...rebuilt.values()]
      .filter(row => allowed.has(row.month))
      .sort((a,b) => String(b.month || '').localeCompare(String(a.month || '')))
      .slice(0, monthsBack)
    await yieldBackground(opts)
    checkCancelled(opts)
    // Keep this final comparison and both writes in one turn. Yielding while
    // validating could miss an edit to a row already hashed in that pass.
    if (sourceSignature(S) !== sourceHash) abortBackground()
    checkCancelled(opts)
    saveFeatureStore(rows)
    saveFeatureStoreMeta({
      schemaVersion:FEATURE_SCHEMA_VERSION, builtForMonth:month, monthsBack,
      sourceHash, rebuiltMonths:months, mode:full ? 'full' : 'incremental',
    })
    mark(full ? 'rebuildFull.done' : 'rebuildIncremental.done', { months:months.length, totalRows:rows.length, background:true, duration:Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started) * 10) / 10 })
    return rows
  }

  function forecastAccuracyRows() {
    return loadFeatureStore().rows
      .map(r => ({
        month:r.month,
        predicted:Number(r.forecast?.predictedExpense),
        actual:Number(r.forecast?.actualExpense),
      }))
      .filter(r => Number.isFinite(r.predicted) && r.predicted > 0 && Number.isFinite(r.actual) && r.actual >= 0)
  }

  function forecastAccuracySummary() {
    const rows = forecastAccuracyRows()
    if (!rows.length) return { count:0, mape:null, bias:null }
    const ape = rows.map(r => Math.abs(r.actual - r.predicted) / Math.max(1, r.actual))
    const bias = rows.map(r => r.predicted - r.actual)
    return {
      count:rows.length,
      mape:round2(avg(ape)),
      bias:round2(avg(bias)),
    }
  }

  return {
    buildContext, buildContextAsync, healthScore, currentHealth, forecasts, runScenario, compareScenarios, goalOptimization, goalRebalanceScenarios,
    behaviorProfile, inferredArchetype, personalizedGuidance, loadProfile, saveProfile, loadMemory, remember,
    memoryForMonth, memoryById, updateMemory, deleteMemory,
    recommendationFeedback, recommendationFeedbackMap, recommendationFeedbackSummary, recordRecommendationOutcome,
    loadActionLog, recordActionLog, markActionUndone,
    adaptiveRecommendations, monthlyAutopilot, proactiveBrief, copilotBrief, proactiveAlertQueue, weeklyReview, monthlyCloseBrief, decisionLab, learningEngine, learningNudges, sharedFinance, actionProposals, featureForMonth,
    loadLifePlans, saveLifePlan, deleteLifePlan, lifePlanningSummary,
    loadFeatureStore, loadFeatureStoreMeta, isFeatureStoreFresh, rebuildFeatureStore, rebuildFeatureStoreIncremental, rebuildFeatureStoreIncrementalAsync, forecastAccuracyRows, forecastAccuracySummary, categoryForecastAccuracy, categorySeasonality,
    confidenceMeta, forecastExplanation, recommendationExplanation,
  }
})()

if (typeof module !== 'undefined') module.exports = FinanceIntelligence
