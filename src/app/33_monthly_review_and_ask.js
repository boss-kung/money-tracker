/* ============================================================
   Phase 3: Monthly Review  |  Phase 4: Ask My Money
   ============================================================ */
;(function(){
  'use strict'

  const esc = MTSafeRender.escapeHtml
  const fmt  = n => (S.settings?.hideMoney && typeof moneyFmt === 'function')
    ? moneyFmt(Math.round(Math.abs(Number(n) || 0)))
    : ('฿' + Math.round(Math.abs(Number(n)||0)).toLocaleString('en-US'))
  const mlbl = m => Calc.monthLabel?.(m) || m
  const now  = () => getTHISMONTH()
  const prevM = m => {
    if (Calc.getPreviousMonth) return Calc.getPreviousMonth(m)
    const d = new Date(m+'-01'); d.setMonth(d.getMonth()-1)
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`
  }
  const nextM = m => {
    const d = new Date(m+'-01'); d.setMonth(d.getMonth()+1)
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`
  }

  // ─────────────────────────────────────────────────────────────
  // PHASE 3 — Monthly Review
  // ─────────────────────────────────────────────────────────────

  function savingLevel(sr, overruns) {
    const s = Number(sr) || 0
    const o = Number(overruns) || 0
    if (s >= 25 && o === 0) return { tone:'income',  label:'ยอดเยี่ยม' }
    if (s >= 20 && o <= 1)  return { tone:'income',  label:'ดีมาก' }
    if (s >= 15 && o <= 2)  return { tone:'income',  label:'ดี' }
    if (s >= 10 && o <= 3)  return { tone:'income',  label:'ดี' }
    if (s >=  5 && o <= 4)  return { tone:'amber',   label:'พอใช้' }
    if (s >=  0)            return { tone:'amber',   label:'ควรปรับปรุง' }
    if (s >= -10)           return { tone:'expense', label:'ระวัง' }
    return                 { tone:'expense', label:'วิกฤต' }
  }

  App.openMonthlyReview = function(month, animate = true) {
    month = month || now()
    const today = getTHISMONTH()
    const isCurrent    = month === today
    const prev         = prevM(month)
    const next         = nextM(month)
    const isNextFuture = next > today

    const txs  = S.transactions || []
    const cats = S.categories || {}
    const bds  = S.budgets || []
    const gls  = (S.goals||[]).filter(g => g.status === 'active')

    let monthly = { income:0, expense:0, netCashflow:0, savingsRate:null }
    let prevMon = { income:0, expense:0 }
    let budProg = [], expCats = []
    try { monthly = Calc.getMonthlyIncomeExpense(txs, month, S.loans, S.wallets) }       catch(_) {}
    try { prevMon = Calc.getMonthlyIncomeExpense(txs, prev, S.loans, S.wallets) }        catch(_) {}
    try { budProg = Calc.getBudgetProgress(txs, bds, cats, month) || [] }              catch(_) {}
    try { expCats = Calc.getCategoryBreakdown(txs, month, { type:'expense', categories: cats.expense||[] }) || [] } catch(_) {}

    const income   = Number(monthly.income)  || 0
    const expense  = Number(monthly.expense) || 0
    const net      = income - expense
    const sr       = income > 0 ? net/income*100 : null
    const overruns = budProg.filter(b => (b.monthlyLimit||0) > 0 && (b.spent||0) > (b.monthlyLimit||0))
    const level    = (income > 0 || expense > 0) ? savingLevel(sr, overruns.length) : null

    const expDelta = (prevMon.expense||0) > 0 ? (expense - prevMon.expense) / prevMon.expense * 100 : null
    const incDelta = (prevMon.income||0)  > 0 ? (income  - prevMon.income)  / prevMon.income  * 100 : null
    const totBdg   = budProg.reduce((s,b) => s+(b.monthlyLimit||0), 0)
    const totSpent = budProg.reduce((s,b) => s+(b.spent||0), 0)

    return openMonthlyReviewCalm({
      month, prev, next, isCurrent, isNextFuture, income, expense, net, sr, level, overruns,
      expDelta, incDelta, prevMon, expCats, gls, totBdg, totSpent,
      budRows: budProg.filter(b => (b.monthlyLimit || 0) > 0),
    }, animate)
  }

  // ─────────────────────────────────────────────────────────────
  // PHASE 4 — Ask My Money
  // ─────────────────────────────────────────────────────────────

  const ASK_CTX = { lastIntent:null, lastCategoryId:null, lastMerchant:null, lastRange:null }

  function avg(nums) {
    const rows = (nums || []).filter(v => Number.isFinite(Number(v)))
    return rows.length ? rows.reduce((s,v)=>s+Number(v||0),0) / rows.length : 0
  }

  function pct(cur, prev) {
    return Math.abs(Number(prev||0)) > 0 ? ((Number(cur||0) - Number(prev||0)) / Math.abs(Number(prev||0))) * 100 : null
  }

  function askPlainText(html) {
    return String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  }

  function askEvidence(ctx, label) {
    const months = ctx.range.kind === 'window' ? ctx.range.months || [] : [ctx.range.month]
    const txCount = months.reduce((n, m) => n + (Calc.getMonthlyTransactions?.(ctx.txs, m)?.length || 0), 0)
    return `<br><span style="font-size:12px;color:var(--muted)">อิงจาก ${esc(label || (ctx.range.kind === 'window' ? ctx.range.label : mlbl(ctx.range.month)))} · ${txCount} รายการที่บันทึกแล้ว</span>`
  }

  function askFindCategory(q, cats) {
    const all = [...(cats.expense || []), ...(cats.income || [])]
    return all.find(c => {
      const label = String(c.label || '').toLowerCase()
      return label && q.includes(label)
    }) || null
  }

  function askParseRange(q) {
    return AskMyMoneyCore.parseRange(q, {
      now,
      prevMonth: prevM,
      monthLabel: mlbl,
      getMonths: n => Calc.getMonths?.(n) || [now()],
    })
  }

  function askParseIntent(q, category, merchant) {
    return AskMyMoneyCore.parseIntent(q, { category, merchant, lastIntent:ASK_CTX.lastIntent })
  }

  function buildAskContext(query) {
    const q = (query || '').trim().toLowerCase()
    const txs  = S.transactions || []
    const wals = S.wallets || []
    const cats = S.categories || {}
    const gls  = (S.goals || []).filter(g => g.status === 'active')
    const category = askFindCategory(q, cats) || ((ASK_CTX.lastCategoryId && /แล้ว.*ล่ะ|เทียบเดือนก่อน|เดือนก่อน|3 เดือน|6 เดือน/.test(q))
      ? [...(cats.expense || []), ...(cats.income || [])].find(c => c.id === ASK_CTX.lastCategoryId)
      : null)
    const merchant = (S.merchants || []).find(m => {
        const name = String(m?.name || '').trim().toLowerCase()
        return Boolean(name) && q.includes(name)
      })?.name
      || (ASK_CTX.lastMerchant && /แล้ว.*ล่ะ|เทียบเดือนก่อน/.test(q) ? ASK_CTX.lastMerchant : null)
    const range = askParseRange(q)
    const intelligence = typeof FinanceIntelligence !== 'undefined'
      ? FinanceIntelligence.buildContext(S)
      : null
    const payload = typeof InsightEngine !== 'undefined' && InsightEngine.buildPayload
      ? InsightEngine.buildPayload(S)
      : null
    const monthly = range.kind === 'window'
      ? (() => {
          const ms = (range.months || []).map(m => Calc.getMonthlyIncomeExpense(txs, m, S.loans, S.wallets))
          const income = ms.reduce((s, r) => s + Number(r.income || 0), 0)
          const expense = ms.reduce((s, r) => s + Number(r.expense || 0), 0)
          const netCashflow = income - expense
          return {
            income: Math.round(income * 100) / 100,
            expense: Math.round(expense * 100) / 100,
            netCashflow: Math.round(netCashflow * 100) / 100,
            savingsRate: income > 0 ? Math.round((netCashflow / income) * 1000) / 10 : null,
          }
        })()
      : Calc.getMonthlyIncomeExpense(txs, range.month, S.loans, S.wallets)
    const prevMonth = range.month ? prevM(range.month) : prevM(now())
    const previous = Calc.getMonthlyIncomeExpense(txs, prevMonth, S.loans, S.wallets)
    const expCats = range.kind === 'window'
      ? (() => {
          const byId = new Map()
          ;(range.months || []).forEach(m => {
            ;(Calc.getCategoryBreakdown(txs, m, { type:'expense', categories:cats.expense || [] }) || []).forEach(c => {
              const cur = byId.get(c.id) || { ...c, amount: 0, count: 0 }
              cur.amount = Math.round((cur.amount + Number(c.amount || 0)) * 100) / 100
              cur.count += Number(c.count || 0)
              byId.set(c.id, cur)
            })
          })
          const rows = [...byId.values()].sort((a, b) => b.amount - a.amount)
          const total = rows.reduce((s, r) => s + r.amount, 0)
          rows.forEach(r => { r.pct = total > 0 ? Math.round((r.amount / total) * 1000) / 10 : 0 })
          return rows
        })()
      : Calc.getCategoryBreakdown(txs, range.month, { type:'expense', categories:cats.expense || [] })
    const history = (payload?.history || Calc.getMonths?.(6)?.map(m => {
      const s = Calc.getMonthlyIncomeExpense(txs, m, S.loans, S.wallets)
      return { month:m, income:s.income, expense:s.expense, net:s.netCashflow, rate:s.savingsRate }
    }) || [])
    const recentHistory = history.filter(h => h.month !== now() && (h.income > 0 || h.expense > 0))
    const current = monthly || intelligence?.monthly || Calc.getMonthlyIncomeExpense(txs, now(), S.loans, S.wallets)
    const budget = payload?.budget || Calc.getBudgetProgress(txs, S.budgets || [], cats, now()) || []
    const topInsights = (() => { try { return InsightEngine.getTopN?.(3, 'reports', S) || [] } catch(_) { return [] } })()
    const netSnapshots = [...(S.netWorthSnapshots || [])].sort((a,b)=>String(a.date).localeCompare(String(b.date)))
    const firstNet = netSnapshots[0]?.netWorth ?? netSnapshots[0]?.net ?? null
    const lastNet  = netSnapshots.at(-1)?.netWorth ?? netSnapshots.at(-1)?.net ?? null
    const avgExpense = avg(recentHistory.map(h => h.expense))
    const usable = Calc.getUsableMoney(wals, S)
    const liquid = usable.liquid
    return {
      q, txs, wals, cats, gls, category, merchant, range, payload,
      monthly, previous, current, expCats, history, recentHistory, budget, topInsights,
      avgExpense, liquid, usable, netSnapshots, firstNet, lastNet, intelligence,
    }
  }

  function askRecommendationLines(ctx) {
    return (ctx.topInsights || []).slice(0, 3).map((ins, i) =>
      `${i+1}. ${esc(ins.title)}${ins.body ? ` — ${esc(askPlainText(ins.body))}` : ''}`
    )
  }

  function buildAskAnswer(query) {
    const ctx = buildAskContext(query)
    const { q, cats, gls, txs, wals, expCats, range, payload } = ctx
    const mo      = range.month || now()
    const windowed = range.kind === 'window'
    // What every answer calls the period it added up: one month, or "3 เดือนล่าสุด".
    const per     = windowed ? range.label : 'เดือน' + mlbl(mo)
    const inPer   = windowed ? 'ใน ' + per : 'ใน' + per
    const income  = Number(ctx.current.income)  || 0
    const expense = Number(ctx.current.expense) || 0
    const net     = income - expense
    const sr      = income > 0 ? net/income*100 : null
    const ans     = (icon, title, body) => ({ icon, title, body })
    const intent  = askParseIntent(q, ctx.category, ctx.merchant)
    ASK_CTX.lastIntent = intent
    ASK_CTX.lastRange = range
    if (ctx.category) ASK_CTX.lastCategoryId = ctx.category.id
    if (ctx.merchant) ASK_CTX.lastMerchant = ctx.merchant

    if (intent === 'priorities') {
      const recs = ctx.intelligence ? FinanceIntelligence.adaptiveRecommendations(ctx.intelligence) : []
      const rows = recs.length
        ? recs.slice(0,3).map((r,i)=>`${i+1}. ${esc(r.title)} — ${esc(r.body)}<br><button class="chip" onclick="App.recordRecommendationFeedback(${MTSafeRender.jsArg(r.id)},'helpful')">มีประโยชน์</button> <button class="chip" onclick="App.recordRecommendationFeedback(${MTSafeRender.jsArg(r.id)},'not_relevant')">ไม่เกี่ยวข้อง</button> <button class="chip" onclick="App.recordRecommendationFeedback(${MTSafeRender.jsArg(r.id)},'already_knew')">รู้อยู่แล้ว</button> <button class="chip" onclick="App.recordRecommendationFeedback(${MTSafeRender.jsArg(r.id)},'acted')">ทำแล้ว</button>`)
        : askRecommendationLines(ctx)
      return ans('compass', 'สิ่งที่ควรโฟกัสตอนนี้',
        rows.length
          ? rows.join('<br>') + askEvidence(ctx, 'ข้อมูลล่าสุด')
          : 'ตอนนี้ยังไม่พบความเสี่ยงเด่นชัดจากข้อมูลที่มี')
    }

    if (intent === 'memory') {
      const rows = FinanceIntelligence.memoryForMonth(now()).slice(0,5)
      return ans('memory', 'บริบทเดือนนี้',
        rows.length
          ? rows.map(m => `• ${esc(m.title)}${m.note ? ` — ${esc(m.note)}` : ''}`).join('<br>')
          : 'ยังไม่มีบันทึกเหตุการณ์สำหรับเดือนนี้')
    }

    if (intent === 'shared_finance') {
      const sh = FinanceIntelligence.sharedFinance(S)
      return ans('split', 'การเงินร่วม',
        `มีบิลหารกัน ${sh.billCount} บิล<br>`
        + `ค้างรับ ${fmt(sh.receivable)} · ค้างจ่าย ${fmt(sh.payable)}<br>`
        + `สุทธิ ${signedMoneyFmt(Math.round(sh.netSettlement), { plus: true })}`
        + (sh.balances[0] ? `<br>ยอดเด่นสุด: ${esc(sh.balances[0].name)} ${signedMoneyFmt(Math.round(sh.balances[0].net), { plus: true })}` : ''))
    }

    if (intent === 'scenario') {
      const sim = ctx.intelligence ? FinanceIntelligence.runScenario(ctx.intelligence, { incomeDelta:-0.2 * Number(ctx.intelligence.projectedIncome || 0) }) : null
      return ans('flask', 'สถานการณ์จำลอง',
        sim
          ? `ตัวอย่าง: ถ้ารายได้ลด 20%<br>รายรับคาดการณ์ ${fmt(sim.projectedIncome)} · รายจ่ายคาดการณ์ ${fmt(sim.projectedExpense)}<br>เงินสิ้นเดือน ${signedMoneyFmt(Math.round(sim.monthEndCash))} · ความเสี่ยง ${esc(sim.risk)}`
          : 'ยังไม่สามารถจำลองสถานการณ์ได้')
    }

    if (intent === 'actions') {
      const actions = ctx.intelligence ? FinanceIntelligence.actionProposals(ctx.intelligence) : []
      // The Calm thread shows each proposal as an approval card (askApproveCalm).
      return { ...ans('sparkle', 'สิ่งที่ระบบช่วยทำได้',
        actions.length
          ? actions.map((a,i)=>`${i+1}. ${esc(a.title)} — ${esc(a.preview)}<br><button class="chip" onclick="App.openFinanceActionPreview(${MTSafeRender.jsArg(a.id)})">ดูตัวอย่าง</button>`).join('<br>')
          : 'ตอนนี้ยังไม่มีสิ่งที่เหมาะจะให้ระบบช่วยทำ'),
        actions: actions.map(a => ({ id: a.id, type: a.type, title: a.title, preview: a.preview })) }
    }

    if (intent === 'health_score') {
      const h = App._healthNow()
      if (!h) return ans('health', 'สุขภาพการเงิน', 'ยังไม่มีรายการพอสำหรับประเมินสุขภาพการเงิน')
      return ans('health', 'สุขภาพการเงิน',
        `คะแนนรวม <strong>${Math.round(h.total)}/100 · ${esc(h.level.label)}</strong><br>`
        + `สภาพคล่อง ${h.components.liquidity.toFixed(0)} · การออม ${h.components.savings.toFixed(0)} · หนี้ ${h.components.debt.toFixed(0)}<br>`
        + `วินัยงบ ${h.components.discipline.toFixed(0)} · เป้าหมาย ${h.components.goals.toFixed(0)} · ความยืดหยุ่น ${h.components.resilience.toFixed(0)}`
        + (App._healthBasisText?.(h) ? `<br>${esc(App._healthBasisText(h))}` : ''))
    }

    if (intent === 'behavior') {
      const b = ctx.intelligence ? FinanceIntelligence.behaviorProfile(ctx.intelligence) : null
      if (!b) return ans('sparkle', 'พฤติกรรมการเงิน', 'ยังไม่มีข้อมูลพอสำหรับวิเคราะห์พฤติกรรม')
      return ans('sparkle', 'พฤติกรรมการเงิน',
        `${b.topCategory ? `หมวดที่ใช้มากสุดคือ ${esc(b.topCategory.label)} ${fmt(b.topCategory.amount)}<br>` : ''}`
        + `${b.weekendBias ? `วันหยุดใช้เฉลี่ย ${b.weekendBias > 1 ? 'มากกว่า' : 'น้อยกว่า'} วันธรรมดา ${Math.abs((b.weekendBias-1)*100).toFixed(0)}%<br>` : ''}`
        + `รายการเล็กไม่เกิน 200 บาท ${b.microSpendCount} รายการ รวม ${fmt(b.microSpendTotal)}`
        + `<br>รายจ่ายจำเป็น ${fmt(b.essentialSpend)} · กึ่งจำเป็น ${fmt(b.semiEssentialSpend)} · ไม่จำเป็น ${fmt(b.discretionarySpend)}`
        + (b.recurringCandidates?.length ? `<br>อาจเป็นรายการประจำ: ${esc(b.recurringCandidates[0].name)}` : '')
        + (b.merchantRules?.subscriptionLike ? `<br>ค่าใช้จ่ายคล้าย subscription ${fmt(b.merchantRules.subscriptionLike)}` : '')
        + (b.lifestyleInflation ? `<br>หมวดที่โตเด่นสุดจากเดือนก่อน: ${esc(b.lifestyleInflation.label)} ${fmt(b.lifestyleInflation.delta)}` : ''))
    }

    if (intent === 'autopilot') {
      const a = ctx.intelligence ? FinanceIntelligence.monthlyAutopilot(ctx.intelligence) : null
      if (!a) return ans('compass', 'แผนอัตโนมัติ', 'ยังไม่สามารถสร้างแผนได้')
      return ans('compass', 'แผนอัตโนมัติประจำเดือน',
        `ต้นเดือนควรกันบิล ${fmt(a.openingPlan.reserveForBills)}<br>`
        + `แนะนำออมอย่างน้อย ${fmt(a.openingPlan.suggestedSavings)}<br>`
        + `โฟกัสหลัก: ${esc(a.openingPlan.topFocus?.title || 'ยังไม่มีประเด็นเร่งด่วน')}<br>`
        + `สิ้นเดือนคาดว่าเงินสดจะเหลือ ${signedMoneyFmt(Math.round(a.closingReview.projectedMonthEndCash))}`)
    }

    if (intent === 'savings_scenario') {
      const targetMatch = q.match(/(\d[\d,]*)/)
      const target = Number(String(targetMatch?.[1] || '').replace(/,/g, '')) || 5000
      const rows = [...expCats]
        .filter(c => c.amount > 0)
        .sort((a,b)=>b.amount-a.amount)
        .slice(0, 3)
      const avgCut = rows.length ? target / rows.length : target
      return ans('budget', 'จำลองการออมเพิ่ม',
        `ถ้าอยากออมเพิ่ม ${fmt(target)}/เดือน`
        + (rows.length
          ? `<br>ลองลดจากหมวดที่ใช้สูงสุด 3 หมวดนี้หมวดละประมาณ ${fmt(avgCut)}:<br>`
            + rows.map(c => `• ${esc(c.label)} ปัจจุบัน ${fmt(c.amount)}`).join('<br>')
          : '<br>ยังไม่มีข้อมูลรายจ่ายพอสำหรับเสนอแผนลดรายจ่าย')
        + `<br>หลังทำได้ อัตราออมโดยประมาณจะเพิ่มจาก ${(sr||0).toFixed(1)}% เป็น ${income > 0 ? (((net + target) / income) * 100).toFixed(1) : 'N/A'}%`)
    }

    if (intent === 'cashflow_forecast') {
      const f = ctx.intelligence ? FinanceIntelligence.forecasts(ctx.intelligence) : null
      const obligations = Number(payload?.upcomingCommitted ?? ctx.intelligence?.upcomingCommitted ?? 0)
      const projectedExpense = Number(f?.spendForecast ?? payload?.projectedExpense ?? expense)
      const projectedGap = income - projectedExpense
      const afterObligations = ctx.liquid - obligations
      const risk = afterObligations < 0 ? 'สูง' : afterObligations < ctx.liquid * 0.2 ? 'กลาง' : 'ต่ำ'
      return ans('calendar', 'คาดการณ์ถึงสิ้นเดือน',
        `เงินสดและบัญชีตอนนี้ <strong>${fmt(ctx.liquid)}</strong><br>`
        + `ภาระใน 14 วันข้างหน้า ${fmt(obligations)} · หลังหักภาระเหลือ ${signedMoneyFmt(Math.round(afterObligations))}<br>`
        + `คาดว่ารายจ่ายสิ้นเดือนจะอยู่ที่ ${fmt(projectedExpense)}`
        + (f ? ` (ช่วง ${fmt(f.lowerBound)}–${fmt(f.upperBound)} · ${esc(FinanceIntelligence.confidenceMeta(f.confidence).label)}${f.accuracy.mape !== null ? ` · คลาดเคลื่อนเฉลี่ย ${(f.accuracy.mape*100).toFixed(0)}%` : ''})` : '')
        + (income > 0 ? ` · กระแสเงินสดคาดการณ์ ${signedMoneyFmt(Math.round(projectedGap), { plus: true })}` : '')
        + `<br>ระดับความเสี่ยงสภาพคล่อง: <strong>${risk}</strong>`
        + (risk !== 'ต่ำ' ? '<br>แนะนำให้ชะลอรายจ่ายไม่จำเป็นและกันเงินสำหรับบิลที่จะถึงก่อน' : '<br>ตอนนี้ยังมีเงินสำรองพอสมควร')
        + askEvidence(ctx, 'เดือนปัจจุบัน'))
    }

    if (intent === 'upcoming') {
      const items = (payload?.upcoming || []).slice(0, 6)
      if (!items.length) return ans('calendar', 'รายการที่จะถึง', 'ยังไม่มีรายการที่จะถึงในช่วงใกล้ ๆ')
      return ans('calendar', 'รายการที่จะถึง',
        items.map(r => `${esc(r.date || '')} ${esc(r.title || 'รายการ')} ${fmt(r.amount || 0)}`).join('<br>')
        + `<br>รวมภาระที่ผูกพันแล้ว ${fmt(payload?.upcomingCommitted || 0)}`)
    }

    if (intent === 'emergency_fund') {
      const months = ctx.avgExpense > 0 ? ctx.liquid / ctx.avgExpense : null
      if (months === null) return ans('shield', 'เงินสำรองฉุกเฉิน', 'ยังมีข้อมูลย้อนหลังไม่พอสำหรับประเมินเงินสำรอง')
      return ans('shield', 'เงินสำรองฉุกเฉิน',
        `เงินสดและบัญชี ${fmt(ctx.liquid)} เทียบกับค่าใช้จ่ายเฉลี่ย ${fmt(ctx.avgExpense)}/เดือน<br>`
        + `ครอบคลุมได้ประมาณ <strong>${months.toFixed(1)} เดือน</strong>`
        + (months < 1 ? '<br>ระดับเสี่ยงสูง ควรเร่งสร้างเงินสำรองก่อนลงทุนเพิ่ม'
          : months < 3 ? '<br>ยังต่ำกว่าเป้าหมายพื้นฐาน 3 เดือน'
          : '<br>อยู่เหนือเกณฑ์พื้นฐาน 3 เดือนแล้ว')
        + askEvidence(ctx, `${ctx.recentHistory.length} เดือนย้อนหลัง`))
    }

    if (intent === 'fixed_cost') {
      const fixed = Number(payload?.monthlyRecurringTotal || 0)
      const ratio = income > 0 ? fixed / income * 100 : null
      return ans('recurring', 'รายจ่ายประจำ',
        `รายจ่ายประจำประมาณ <strong>${fmt(fixed)}</strong>/เดือน`
        + (ratio !== null ? `<br>คิดเป็น ${ratio.toFixed(0)}% ของรายรับเดือนนี้` : '')
        + (ratio !== null && ratio > 55 ? '<br>สัดส่วนค่อนข้างสูง เหลือความยืดหยุ่นน้อย ควรทบทวนรายการที่ตัดได้' : '<br>ยังอยู่ในระดับที่ควบคุมได้'))
    }

    if (intent === 'goal_feasibility') {
      const optimized = ctx.intelligence ? FinanceIntelligence.goalOptimization(ctx.intelligence) : null
      const rows = optimized?.priorities?.length
        ? optimized.priorities.map(({goal, progress, gap}) => {
            const risk = progress.daysLeft < 0 || gap > 0
            return `${esc(goal.name)}: เหลือ ${fmt(progress.remaining || 0)}${gap > 0 ? ` · ควรเพิ่มอีก ${fmt(gap)}/เดือน` : ''}`
          })
        : (payload?.goalProgress || []).filter(x => x.progress).map(({goal, progress}) => {
        const risk = progress.daysLeft < 0 || (progress.suggestedMonthly && goal.monthlyContribution > 0 && progress.suggestedMonthly > goal.monthlyContribution * 1.2)
        return `${esc(goal.name)}: เหลือ ${fmt(progress.remaining || 0)}${progress.suggestedMonthly ? ` · ควรออม ${fmt(progress.suggestedMonthly)}/เดือน` : ''}`
      })
      return ans('target', 'ความเป็นไปได้ของเป้าหมาย',
        rows.length
          ? rows.join('<br>') + (optimized?.allocation?.length ? `<br>จัดสรรได้ตอนนี้ ${optimized.allocation.map(a => `${esc(a.goalName)} ${fmt(a.suggestedIncrease)}`).join(' · ')}` : '')
          : 'ยังไม่มีเป้าหมายที่ประเมินได้')
    }

    if (/ปรับสมดุลเป้าหมาย|rebalance goal|จัดแผนเป้าหมาย/.test(q)) {
      const plans = ctx.intelligence ? FinanceIntelligence.goalRebalanceScenarios(ctx.intelligence) : []
      return ans('review', 'ทางเลือกการจัดสรรเป้าหมาย',
        plans.length ? plans.map(p => `${esc(p.name)}: ${p.allocation.map(a => `${esc(a.goalName)} ${fmt(a.amount)}`).join(' · ')}`).join('<br>') : 'ยังไม่มีข้อมูลพอสำหรับจัดแผน')
    }

    if (intent === 'net_worth') {
      const trend = (ctx.firstNet !== null && ctx.lastNet !== null)
        ? Number(ctx.lastNet) - Number(ctx.firstNet)
        : null
      return ans('invest', 'สินทรัพย์สุทธิ',
        trend === null
          ? 'ยังไม่มี snapshot เพียงพอสำหรับดูแนวโน้มสินทรัพย์สุทธิ'
          : `ล่าสุด ${signedMoneyFmt(Math.round(ctx.lastNet))}<br>เปลี่ยนแปลงจาก snapshot แรก ${signedMoneyFmt(Math.round(trend), { plus: true })}`
            + `<br>มี snapshot ${ctx.netSnapshots.length} จุดสำหรับติดตามแนวโน้ม`)
    }

    if (intent === 'anomaly') {
      const curCats = Calc.getCategoryBreakdown(txs, now(), { type:'expense', categories:cats.expense || [] })
      const prevCats = Calc.getCategoryBreakdown(txs, prevM(now()), { type:'expense', categories:cats.expense || [] })
      const prevMap = new Map(prevCats.map(c => [c.id, c]))
      const jumps = curCats.map(c => ({ ...c, diff:c.amount - Number(prevMap.get(c.id)?.amount || 0), pct:pct(c.amount, prevMap.get(c.id)?.amount || 0) }))
        .filter(c => c.diff > 0)
        .sort((a,b)=>b.diff-a.diff)
      const top = jumps[0]
      return ans('warn', 'สิ่งที่ผิดปกติ',
        top
          ? `หมวดที่เพิ่มขึ้นเด่นสุดคือ ${esc(top.label)} เพิ่ม ${fmt(top.diff)} จากเดือนก่อน`
            + (top.pct !== null ? ` (${top.pct.toFixed(0)}%)` : '')
            + `<br>เดือนนี้รายจ่ายรวม ${expense > ctx.avgExpense ? 'สูงกว่า' : 'ใกล้เคียงหรือต่ำกว่า'} ค่าเฉลี่ยย้อนหลัง`
            + (ctx.intelligence?.events?.length ? `<br>มีเหตุการณ์พิเศษที่ไม่นับเป็นพฤติกรรมปกติ ${ctx.intelligence.events.length} รายการ` : '')
            + askEvidence(ctx, 'เทียบเดือนก่อน')
          : 'ยังไม่พบหมวดที่เพิ่มขึ้นเด่นชัดจากเดือนก่อน')
    }

    if (intent === 'comparison') {
      const targetCat = ctx.category
      if (targetCat) {
        const cur = Calc.getCategoryBreakdown(txs, now(), { type:'expense', categories:cats.expense || [] }).find(c => c.id === targetCat.id)?.amount || 0
        const prev = Calc.getCategoryBreakdown(txs, prevM(now()), { type:'expense', categories:cats.expense || [] }).find(c => c.id === targetCat.id)?.amount || 0
        const d = cur - prev
        return ans('review', `เทียบหมวด ${targetCat.label}`,
          `${mlbl(now())}: ${fmt(cur)}<br>${mlbl(prevM(now()))}: ${fmt(prev)}<br>`
          + `${d>=0?'เพิ่ม':'ลด'} ${fmt(d)}${prev > 0 ? ` (${Math.abs(d/prev*100).toFixed(0)}%)` : ''}`)
      }
      const thisMonth = Number(Calc.getMonthlyIncomeExpense(txs, now(), S.loans, S.wallets)?.expense || 0)
      const lastMonth = Number(Calc.getMonthlyIncomeExpense(txs, prevM(now()), S.loans, S.wallets)?.expense || 0)
      const d = thisMonth - lastMonth
      return ans('review', 'เทียบเดือนก่อน',
        `รายจ่ายเดือน${mlbl(now())} ${fmt(thisMonth)} เทียบกับ ${fmt(lastMonth)} ในเดือน${mlbl(prevM(now()))}<br>`
        + `${d>=0?'เพิ่ม':'ลด'} ${fmt(d)}${lastMonth > 0 ? ` (${Math.abs(d/lastMonth*100).toFixed(0)}%)` : ''}`)
    }

    if (intent === 'budget_forecast') {
      const f = ctx.intelligence ? FinanceIntelligence.forecasts(ctx.intelligence) : null
      const totalLimit = f?.budgetLimit ?? ctx.budget.reduce((s,b)=>s+(b.monthlyLimit||0),0)
      const totalSpent = f?.budgetSpent ?? ctx.budget.reduce((s,b)=>s+(b.spent||0),0)
      const daysLeft = Number(f?.remainingDays ?? payload?.daysLeft ?? 0)
      const remaining = totalLimit - totalSpent
      const daily = daysLeft > 0 ? remaining / daysLeft : 0
      return ans('budget', 'แนวโน้มงบประมาณ',
        totalLimit > 0
          ? `ใช้ไป ${fmt(totalSpent)} จากงบ ${fmt(totalLimit)}<br>เหลือ ${fmt(Math.max(0,remaining))}`
            + (daysLeft > 0 ? ` · ใช้ได้วันละประมาณ ${fmt(Math.max(0,daily))}` : '')
            + (remaining < 0 ? '<br>ตอนนี้เกินงบรวมแล้ว' : Number(f?.spendForecast ?? payload?.projectedExpense ?? 0) > totalLimit ? '<br>แนวโน้มสิ้นเดือนอาจเกินงบ' : '<br>ยังมีโอกาสจบเดือนในงบ')
          : 'ยังไม่ได้ตั้งงบประมาณ')
    }

    if (intent === 'budget_risk') {
      const rows = [...ctx.budget]
        .filter(b => Number(b.monthlyLimit || 0) > 0)
        .map(b => ({ ...b, ratio:(b.spent || 0) / (b.monthlyLimit || 1), gap:(b.monthlyLimit || 0) - (b.spent || 0) }))
        .sort((a,b)=>b.ratio-a.ratio)
        .slice(0, 5)
      if (!rows.length) return ans('warn', 'หมวดที่เสี่ยงเกินงบ', 'ยังไม่ได้ตั้งงบประมาณ')
      return ans('warn', 'หมวดที่เสี่ยงเกินงบ',
        rows.map(b => `<i class="ask-dot ${b.ratio >= 1 ? 'over' : b.ratio >= .85 ? 'warn' : 'ok'}" aria-hidden="true"></i> ${esc(b.label)}: ${(b.ratio*100).toFixed(0)}%${b.gap >= 0 ? ` · เหลือ ${fmt(b.gap)}` : ` · เกิน ${fmt(b.gap)}`}`).join('<br>'))
    }

    // ── Expense ──────────────────────────────────────────────────
    if (intent === 'expense') {
      const top = expCats[0]
      return ans('cash', 'รายจ่าย'+(windowed ? ' ' : '')+per,
        `ใช้จ่ายไป <strong>${fmt(expense)}</strong> ${inPer}`
        + (top ? `<br>หมวดสูงสุด: ${esc(top.label)} ${fmt(top.amount)}` : '')
        + (income > 0 ? `<br>คิดเป็น ${(expense/income*100).toFixed(0)}% ของรายรับ` : '')
        + askEvidence(ctx))
    }

    // ── Income ───────────────────────────────────────────────────
    if (intent === 'income') {
      return ans('salary', 'รายรับ'+(windowed ? ' ' : '')+per,
        `รายรับทั้งหมด <strong>${fmt(income)}</strong> ${inPer}`
        + (net >= 0 ? `<br>หักรายจ่ายแล้วเหลือ ${fmt(net)}` : `<br>รายจ่ายเกินรายรับ ${fmt(Math.abs(net))}`))
    }

    // ── Cash balance ────────────────────────────────────────────
    if (intent === 'cash') {
      const u = ctx.usable
      const cash = wals.filter(w => ['cash','bank'].includes(w.type) && !w.archived)
        .sort((a,b) => (b.balance||0)-(a.balance||0)).slice(0,4)
      return ans('bank', 'เงินพร้อมใช้',
        `เงินพร้อมใช้ <strong>${signedMoneyFmt(Math.round(u.net))}</strong>`
        + `<br>เงินสดและบัญชี ${fmt(u.liquid)} · หักหนี้บัตร ${fmt(u.creditDebt)} · หักบิลรอจ่าย ${fmt(u.upcomingReserved)}`
        + (cash.length ? '<br>'+cash.map(w => `${esc(w.name)}: ${signedMoneyFmt(Math.round(w.balance||0))}`).join('<br>') : ''))
    }

    // ── Goals (before savings to avoid "ออม" prefix match) ──────
    if (intent === 'goals') {
      if (!gls.length) return ans('target', 'เป้าหมาย', 'ยังไม่มีเป้าหมาย — ไปตั้งได้ที่เมนูวางแผน')
      const rows = gls.map(g => {
        let p = null
        try { if (typeof App.getGoalProgress === 'function') p = App.getGoalProgress(g) } catch(_) {}
        const saved  = Number(p?.current ?? p?.saved ?? p?.currentAmount ?? g.currentAmount ?? 0)
        const target = Number(p?.target ?? g.targetAmount ?? g.target ?? 0)
        const pv     = p?.pct != null ? Number(p.pct) : (target > 0 ? Math.min(100, saved/target*100) : 0)
        return `${esc(g.name)}: ${pv.toFixed(0)}% (${fmt(saved)}/${fmt(target)})`
      })
      return ans('target', 'เป้าหมายการออม', rows.join('<br>'))
    }

    // ── Savings ──────────────────────────────────────────────────
    if (intent === 'savings') {
      const msg = income > 0
        ? `ออมได้ <strong>${fmt(Math.max(0,net))}</strong> อัตราออม ${(sr||0).toFixed(1)}%`
          + (net < 0 ? '<br>รายจ่ายเกินรายรับ ควรทบทวนรายจ่าย'
            : (sr||0) >= 20 ? '<br>อัตราออมอยู่ในเกณฑ์ดี'
            : '<br>เป้าหมายออม 20%+ ต่อเดือน')
        : `ยังไม่มีรายรับ${inPer}`
      return ans('wallet', 'การออม'+(windowed ? ' ' : '')+per, msg)
    }

    // ── Budget ───────────────────────────────────────────────────
    if (intent === 'budget') {
      const totL = ctx.budget.reduce((s,b) => s+(b.monthlyLimit||0), 0)
      const totS = ctx.budget.reduce((s,b) => s+(b.spent||0), 0)
      const over = ctx.budget.filter(b => (b.monthlyLimit||0)>0 && (b.spent||0)>(b.monthlyLimit||0))
      if (!totL) return ans('budget', 'งบประมาณ', 'ยังไม่ได้ตั้งงบประมาณ — ไปตั้งได้ที่เมนูงบประมาณ')
      return ans('budget', 'งบประมาณเดือน'+mlbl(now()),
        `ใช้ไป <strong>${fmt(totS)}</strong> / ${fmt(totL)}<br>เหลือ ${fmt(Math.max(0,totL-totS))}`
        + (over.length ? `<br>เกินงบ: ${over.map(b=>esc(b.label)).join(', ')}` : '<br>ทุกหมวดอยู่ในงบ'))
    }

    // ── Credit card ──────────────────────────────────────────────
    if (intent === 'credit') {
      const summary = Calc.getCreditLiabilitySummary?.(wals) || null
      const ccs = summary?.cards || wals.filter(w => w.type === 'credit' && !w.archived).map(card => ({ card, statementDue:creditDebtBalance(card), committedInstallments:0, availableLimit:Math.max(0, Number(card.limit||0)-creditDebtBalance(card)) }))
      if (!ccs.length) return ans('card', 'บัตรเครดิต', 'ไม่พบบัตรเครดิตในระบบ')
      const total = summary?.totals?.totalLiability ?? ccs.reduce((s,row) => s + Number(row.statementDue||0) + Number(row.committedInstallments||0), 0)
      return ans('card', 'ยอดบัตรเครดิต',
        `ค้างชำระรวม <strong>${fmt(total)}</strong><br>`
        + ccs.map(row => `${esc(row.card.name)}: ${fmt(row.statementDue||0)}${row.availableLimit != null ? ` · วงเงินเหลือ ${fmt(row.availableLimit)}` : ''}`).join('<br>'))
    }

    // ── Top merchant ─────────────────────────────────────────────
    if (intent === 'merchant') {
      let ms = []
      try {
        const byName = new Map()
        ;(windowed ? range.months || [] : [mo]).forEach(m => (Calc.getMerchantBreakdown?.(txs, m) || []).forEach(row => {
          const cur = byName.get(row.merchant) || { merchant: row.merchant, amount: 0 }
          cur.amount = Math.round((cur.amount + Number(row.amount || 0)) * 100) / 100
          byName.set(row.merchant, cur)
        }))
        ms = [...byName.values()].sort((a, b) => b.amount - a.amount)
      } catch(_) {}
      if (!ms.length) return ans('store', 'ร้านค้า', `ยังไม่มีข้อมูลร้านค้า${inPer}`)
      return ans('store', 'ร้านค้าที่ใช้เงินมากสุด'+(windowed ? ' '+per : ''),
        ms.slice(0,5).map((m,i) => `${i+1}. ${esc(m.merchant||m.name||'')}: <strong>${fmt(m.amount||0)}</strong>`).join('<br>'))
    }

    // ── Top category / specific category ─────────────────────────
    if (intent === 'category') {
      if (ctx.category) {
        const hit = expCats.find(c => c.id === ctx.category.id)
        const amt = Number(hit?.amount || 0)
        const share = expense > 0 ? (amt / expense * 100).toFixed(0) : '0'
        const prevHit = (ctx.prevExpCats || []).find(c => c.id === ctx.category.id)
        const prevAmt = Number(prevHit?.amount || 0)
        const diffLine = prevAmt > 0 ? `<br>เดือนก่อน ${fmt(prevAmt)} (${amt >= prevAmt ? '+' : '−'}${fmt(Math.abs(amt - prevAmt))})` : ''
        return ans('other', `หมวด${ctx.category.label} · ${windowed ? per : mlbl(mo)}`,
          amt > 0
            ? `ใช้ไป <strong>${fmt(amt)}</strong> ${inPer} (${share}% ของรายจ่ายทั้งหมด)${diffLine}${askEvidence(ctx)}`
            : `ยังไม่มีรายจ่ายหมวด${esc(ctx.category.label)} ${inPer}${diffLine}`)
      }
      if (!expCats.length) return ans('other', 'หมวดรายจ่าย', `ยังไม่มีข้อมูล${inPer}`)
      return ans('other', 'หมวดรายจ่ายสูงสุด'+(windowed ? ' ' : '')+per,
        expCats.slice(0,5).map((c,i) => `${i+1}. ${esc(c.label)}: <strong>${fmt(c.amount)}</strong>`).join('<br>'))
    }

    // ── Recent transactions ──────────────────────────────────────
    if (intent === 'recent') {
      const posted = typeof Calc?.getPostedTransactions === 'function' ? Calc.getPostedTransactions(txs) : txs
      const recent = [...posted].sort((a,b) => (b.date||'').localeCompare(a.date||'')).slice(0,5)
      if (!recent.length) return ans('clipboard', 'รายการล่าสุด', 'ยังไม่มีรายการ')
      return ans('clipboard', 'รายการล่าสุด 5 รายการ',
        recent.map(t => {
          const sign = t.type==='expense'?'-':t.type==='income'?'+':''
          const label = (Calc.isReimbursementTx?.(t) || App.isReimbursementTx?.(t))
            ? `เงินคืนจากเพื่อน${t.merchant ? ` · ${t.merchant}` : ''}`
            : (t.merchant||t.note||t.type||'')
          return `${esc(t.date||'')} <strong>${sign}${fmt(t.amount)}</strong> ${esc(label)}`
        }).join('<br>'))
    }

    // ── Health / overview ────────────────────────────────────────
    if (intent === 'overview') {
      const g = income > 0 || expense > 0
      const h = App._healthNow()
      const emergencyMonths = h?.liquidMonths ?? (ctx.avgExpense > 0 ? ctx.liquid / ctx.avgExpense : null)
      const fixedRatio = income > 0 ? Number(payload?.monthlyRecurringTotal || 0) * (windowed ? (range.months || []).length || 1 : 1) / income * 100 : null
      const obligationCover = Number(payload?.upcomingCommitted || 0) > 0 ? ctx.liquid / Number(payload.upcomingCommitted || 1) : null
      const memories = FinanceIntelligence.memoryForMonth(now())
      return ans('invest', 'ภาพรวม'+(windowed ? ' ' : '')+per,
        g ? (h ? `สุขภาพการเงินตอนนี้ <strong class="ask-grade ${h.level.tone}">${Math.round(h.total)}/100 · ${esc(h.level.label)}</strong><br>` : '')
            + `รายรับ ${fmt(income)} · รายจ่าย ${fmt(expense)}<br>`
            + `สุทธิ ${signedMoneyFmt(Math.round(net), { plus: true })}`
            + (sr !== null ? ` · ออม ${sr.toFixed(1)}%` : '')
            + `<br>สภาพคล่อง ${obligationCover === null ? 'ยังไม่มีข้อมูล' : obligationCover >= 1 ? 'พอรองรับภาระใกล้ถึง' : 'ตึงตัว'}`
            + ` · เงินสำรอง ${emergencyMonths === null ? 'ยังไม่มีข้อมูล' : emergencyMonths.toFixed(1)+' เดือน'}`
            + ` · รายจ่ายประจำ ${fixedRatio === null ? 'ยังไม่มีข้อมูล' : fixedRatio.toFixed(0)+'%'}`
            + (memories.length ? `<br>บริบทเดือนนี้: ${esc(memories[0].title)}` : '')
            + (ctx.topInsights.length ? `<br>ประเด็นเด่น: ${esc(ctx.topInsights[0].title)}` : '')
          : `ยังไม่มีข้อมูล${inPer}`)
    }

    const chatIcon = 'chat'
    if (intent === 'help') {
      return ans(chatIcon, 'ถามได้เรื่องเหล่านี้',
        '• เงินพอถึงสิ้นเดือนไหม<br>• หมวดไหนเสี่ยงเกินงบ<br>• ตอนนี้ควรกังวลอะไร<br>• เงินสำรองฉุกเฉินพอไหม<br>• เป้าหมายไหนตามไม่ทัน<br>• เดือนนี้ใช้จ่ายเท่าไร<br>• พฤติกรรมใช้เงินของฉัน')
    }

    // ── Fallback ─────────────────────────────────────────────────
    return ans(chatIcon, 'ไม่เข้าใจคำถาม',
      'ลองถามเช่น:<br>• ตอนนี้ควรกังวลอะไร<br>• เงินพอถึงสิ้นเดือนไหม<br>• หมวดไหนเสี่ยงเกินงบ<br>• เงินสำรองฉุกเฉินพอไหม<br>• เป้าหมายไหนตามไม่ทัน<br>• เดือนนี้ใช้จ่ายเท่าไร')
  }

  App._financeMeter = function(value, max, tone = 'var(--primary)') {
    const pct = max > 0 ? Math.max(0, Math.min(100, Number(value || 0) / max * 100)) : 0
    return `<div class="progress-bar"><div class="progress-fill" style="width:${pct}%;background:${tone}"></div></div>`
  }

  App._financeMiniStat = function(label, value, tone = '') {
    const displayValue = typeof value === 'number'
      ? Number(value).toLocaleString('en-US')
      : value
    return `<div class="card card-pad finance-mini-stat">
      <div style="font-size:11px;color:var(--muted)">${esc(label)}</div>
      <div style="font-size:16px;font-weight:700${tone ? `;color:${tone}` : ''}">${displayValue}</div>
    </div>`
  }

  App._financeRing = function(value, max, label, caption, tone = 'var(--primary)') {
    const pct = max > 0 ? Math.max(0, Math.min(100, Number(value || 0) / max * 100)) : 0
    return `<div class="finance-ring-wrap">
      <div class="finance-ring" style="--pct:${pct};--tone:${tone}">
        <div><b>${Math.round(pct)}%</b><span>${esc(label)}</span></div>
      </div>
      <div class="finance-ring-copy">${caption}</div>
    </div>`
  }

  // ── Calm Minimal assistant (atlas "ภาพรวมการเงิน" / "ผู้ช่วยส่วนตัว" /
  // "รีวิวรายเดือน" / "ความจำการเงิน" / "ถามได้เลย" / "บอกเหตุผล" / "พรีวิวก่อนทำ").
  // Same FinanceIntelligence data and save paths as the legacy screens; only
  // the markup changes, behind the .ui-v2 flag.
  const jsArgF = MTSafeRender.jsArg
  const moneyC = n => moneyFmt(Math.round(Math.abs(Number(n) || 0)))
  const signedC = n => `${Number(n) < 0 ? '−' : ''}${moneyC(n)}`
  const EMOJI_RE = /\p{Extended_Pictographic}️?/gu
  const plainC = s => String(s || '').replace(EMOJI_RE, '').replace(/\s{2,}/g, ' ').trim()
  const TH_MONTHS_C = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
  const monthC = (m, withYear = true) => {
    const [y, mo] = String(m || '').split('-').map(Number)
    if (!y || !mo) return esc(m || '')
    return `${TH_MONTHS_C[mo - 1]}${withYear ? ` ${y + 543}` : ''}`
  }

  function finHeadCalm(title, right = '') {
    return `<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${window.MTIcons.glyph('chevL', 22)}</button>
        <h2>${esc(title)}</h2>${right}
      </div>`
  }
  const finSectionC = title => `<h3 class="fin-section">${esc(title)}</h3>`
  function finLinksCalm(items) {
    const I = window.MTIcons
    return `<div class="fin-links">${items.map(([label, onclick, glyph]) => `<button type="button" class="cm-btn ghost" onclick="${onclick}">${I.glyph(glyph, 18)}${esc(label)}</button>`).join('')}</div>`
  }
  function finCheckRowC(text, done, glyph) {
    const I = window.MTIcons
    return `<div class="cm-row fin-check${done ? ' is-done' : ''}"><span class="fin-check-ic" aria-hidden="true">${I.glyph(glyph || (done ? 'check' : 'warn'), 16)}</span><div class="cm-row-main"><div class="cm-row-title">${esc(text)}</div></div></div>`
  }

  // ── Overview ──────────────────────────────────────────────────────────
  const ALERT_LEVEL_CALM = { high: ['ด่วน', 'expense'], medium: ['ควรดู', 'amber'], low: ['ข้อมูลเพิ่ม', 'primary'], info: ['แจ้งไว้', ''] }
  const ALERT_GO_CALM = {
    forecast: ['calendar', 'App.openUpcomingBillsScreen()'],
    budget: ['budget', 'App.openBudgetScreen()'],
    upcoming: ['clipboard', 'App.openUpcomingBillsScreen()'],
    shared: ['people', 'App.openSharedFinanceDashboard()'],
    goal: ['target', 'App.openGoalsScreen()'],
    explainability: ['summary', 'App.openFeatureHistory()'],
    health: ['sparkle', 'App.openCoachingHub()'],
  }

  function finAlertRowCalm(a) {
    const I = window.MTIcons
    const [label, tone] = ALERT_LEVEL_CALM[a.level] || ALERT_LEVEL_CALM.info
    const [tile, go] = ALERT_GO_CALM[a.source] || ['sparkle', '']
    const inner = `${I.tile(tile)}<div class="cm-row-main"><div class="cm-row-title">${esc(a.title)}</div>${a.body ? `<div class="cm-row-sub">${esc(a.body)}</div>` : ''}<div class="cm-row-badges"><span class="cm-badge${tone ? ` ${tone}` : ''}">${label}</span></div></div>`
    return go
      ? `<button type="button" class="cm-row fin-alert-row" onclick="${go}" aria-label="${esc(a.title)} · ${esc(a.actionLabel || 'ดูรายละเอียด')}">${inner}<span class="cm-chev">${I.glyph('chevR', 18)}</span></button>`
      : `<div class="cm-row fin-alert-row">${inner}</div>`
  }

  function finExplainCalm(trace) {
    if (!trace) return ''
    const conf = trace.confidence || {}
    const tone = { good: 'income', info: 'primary', warn: 'amber', danger: 'expense' }[conf.tone] || ''
    const lines = [
      trace.formula ? ['สูตรย่อ', [trace.formula]] : null,
      trace.assumptions?.length ? ['สมมติฐาน', trace.assumptions] : null,
      trace.signals?.length ? ['สัญญาณที่ใช้', trace.signals] : null,
    ].filter(Boolean)
    return `<details class="fin-explain">
        <summary><span>ทำไมแนะนำแบบนี้</span>${conf.label ? `<span class="cm-badge${tone ? ` ${tone}` : ''}">${esc(conf.label)}</span>` : ''}${window.MTIcons.glyph('chevD', 16)}</summary>
        ${conf.reason ? `<p class="cm-caption">${esc(conf.reason)}</p>` : ''}
        ${lines.map(([label, rows]) => `<div class="fin-explain-line"><b>${esc(label)}</b>${rows.map(r => `<span>${esc(r)}</span>`).join('')}</div>`).join('')}
        ${trace.sources?.length ? `<div class="cm-chips fin-explain-src">${trace.sources.map(s => `<span class="cm-badge">${esc(s)}</span>`).join('')}</div>` : ''}
      </details>`
  }

  // One action per recommendation: tapping it opens the feedback menu.
  App._finRecActionsCalm = function(id) {
    const rec = FinanceIntelligence.adaptiveRecommendations(FinanceIntelligence.buildContext(S)).find(r => r.id === id)
    if (!rec) return
    App.openActionSheet({
      title: rec.title,
      sub: rec.body,
      actions: [
        { label: 'ทำแล้ว', icon: 'check', run: () => App.recordRecommendationFeedback(id, 'acted') },
        { label: 'มีประโยชน์', icon: 'sparkle', run: () => App.recordRecommendationFeedback(id, 'helpful') },
        { label: 'รู้อยู่แล้ว', icon: 'info', run: () => App.recordRecommendationFeedback(id, 'already_knew') },
        { label: 'ยังไม่ตรงกับฉัน', icon: 'x', run: () => App.recordRecommendationFeedback(id, 'not_relevant') },
      ].filter(Boolean),
    })
  }

  App.openFinanceSummary = function(animate = true) {
    const I = window.MTIcons
    const ctx = FinanceIntelligence.buildContext(S)
    const brief = FinanceIntelligence.proactiveBrief(ctx)
    const today = brief.today || {}
    const cash = Number(today.projectedMonthEndCash || 0)
    const cashMax = Math.max(1, Math.abs(cash), Number(ctx.usable?.liquid || 0), Number(ctx.monthly?.income || 0))
    const [statusLabel, statusTone] = cash < 0 ? ['ต้องแก้ทันที', 'expense'] : cash < cashMax * 0.2 ? ['ควรระวัง', 'amber'] : ['ปลอดภัย', 'income']
    const alerts = (brief.alerts || []).slice(0, 3)
    const next = brief.nextBestAction
    const weekly = brief.weeklyReview || {}
    const close = brief.monthlyClose || {}
    App.openSubScreen(`${finHeadCalm('ภาพรวมการเงิน')}
      <div class="sub-scroll fin-calm">
        <section class="fin-hero">
          <span class="cm-caption">เงินสิ้นเดือน (คาดการณ์)</span>
          <div class="cm-hero">${signedC(cash)}</div>
          <div class="fin-hero-badges"><span class="cm-badge ${statusTone}">${statusLabel}</span>${today.confidence ? `<span class="cm-caption">ความมั่นใจ${{ high: 'สูง', medium: 'กลาง', low: 'ต่ำ' }[today.confidence] || esc(today.confidence)}</span>` : ''}</div>
        </section>
        <div class="cm-stats fin-stats">
          <div class="cm-stat"><span class="cm-stat-label">สุขภาพการเงิน</span><b class="cm-stat-value">${App._healthNow() ? `${Math.round(App._healthNow().total)}/100` : '—'}</b></div>
          <div class="cm-stat"><span class="cm-stat-label">งบคงเหลือ</span><b class="cm-stat-value">${signedC(today.remainingBudget)}</b></div>
        </div>
        ${finSectionC('สิ่งที่ควรดูวันนี้')}
        ${alerts.length ? `<div class="cm-card fin-list">${alerts.map(finAlertRowCalm).join('')}</div>` : `<p class="cm-caption fin-empty-line">ยังไม่มีเรื่องที่ต้องดูวันนี้</p>`}
        ${next ? `${finSectionC('แนะนำวันนี้')}
        <div class="cm-card fin-list">
          <button type="button" class="cm-row fin-rec-row" onclick="App._finRecActionsCalm(${jsArgF(next.id)})" aria-label="${esc(next.title)} ตัวเลือกเพิ่มเติม">
            ${I.tile('sparkle')}<div class="cm-row-main"><div class="cm-row-title">${esc(next.title)}</div>${next.body ? `<div class="cm-row-sub">${esc(next.body)}</div>` : ''}</div><span class="cm-chev">${I.glyph('dots', 18)}</span>
          </button>
        </div>
        ${finExplainCalm(next.explanation)}` : ''}
        ${finSectionC('รีวิว 7 วัน')}
        <div class="cm-card pad fin-weekly">
          <b>${esc(weekly.title || 'ยังไม่มีรีวิวสัปดาห์')}</b>
          ${weekly.body ? `<p class="cm-caption">${esc(weekly.body)}</p>` : ''}
          ${(weekly.highlights || []).length ? `<div class="cm-chips">${weekly.highlights.slice(0, 3).map(h => `<span class="cm-chip">${esc(h)}</span>`).join('')}</div>` : ''}
        </div>
        ${(close.checklist || []).length ? `${finSectionC('เช็กก่อนปิดเดือน')}
        <p class="cm-caption fin-section-note">${esc(close.title || '')}</p>
        <div class="cm-card fin-list">${close.checklist.map(r => finCheckRowC(r.label, r.done)).join('')}</div>` : ''}
        ${finLinksCalm([['ถามได้เลย', 'App.openAskMyMoney()', 'sparkle'], ['ลองและเทียบแผน', 'App.openPlanningLab()', 'chart']])}
      </div>`, { animate })
  }

  // ── Coaching hub + action log ─────────────────────────────────────────
  const ACTION_TYPE_CALM = { create_goal: ['target', 'สร้างเป้าหมาย'], create_recurring: ['recurring', 'เพิ่มรายการประจำ'] }

  function finActionRowCalm(r, from) {
    const I = window.MTIcons
    const [tile, label] = ACTION_TYPE_CALM[r.type] || ['sparkle', 'รายการ']
    const when = r.at ? new Date(r.at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : ''
    return `<div class="cm-row fin-action-row${r.undoneAt ? ' is-undone' : ''}">
        ${I.tile(tile)}
        <div class="cm-row-main"><div class="cm-row-title">${esc(r.title || label)}</div><div class="cm-row-sub">${esc([label, when].filter(Boolean).join(' · '))}</div></div>
        ${r.undoneAt ? '<span class="cm-badge">ย้อนกลับแล้ว</span>' : `<button type="button" class="cm-btn sm ghost" onclick="App._undoFinanceActionCalm(${jsArgF(r.id)},${jsArgF(from)})">ย้อนกลับ</button>`}
      </div>`
  }

  App._undoFinanceActionCalm = function(logId, from = 'log') {
    const row = FinanceIntelligence.loadActionLog().find(r => r.id === logId)
    if (!row || row.undoneAt) return
    App.showConfirm({
      title: 'ย้อนกลับรายการนี้?',
      body: row.type === 'create_goal' ? 'เป้าหมายที่ผู้ช่วยสร้างไว้จะถูกลบ' : 'รายการประจำที่ผู้ช่วยสร้างไว้จะถูกลบ',
      confirmLabel: 'ย้อนกลับ',
      danger: true,
      onConfirm: () => App.undoFinanceAction(logId, from),
    })
  }

  App._coachStyleCalm = function(btn, value) {
    const input = document.getElementById('coach-style')
    if (input) input.value = value
    btn?.parentElement?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'))
  }

  App.openCoachingHub = function(animate = true) {
    const I = window.MTIcons
    const p = FinanceIntelligence.loadProfile()
    const ctx = FinanceIntelligence.buildContext(S)
    const guide = FinanceIntelligence.personalizedGuidance(ctx)
    const learning = FinanceIntelligence.learningEngine(ctx)
    const health = App._healthNow()
    const actions = FinanceIntelligence.loadActionLog()
    const score = Math.round(Number(learning.learningScore || 0))
    const focus = [['resilience', 'เงินสำรอง / ความมั่นคง'], ['goals', 'เป้าหมาย'], ['debt', 'ลดหนี้'], ['growth', 'เติบโตสินทรัพย์']]
    const style = [['gentle', 'นุ่มนวล'], ['balanced', 'สมดุล'], ['direct', 'ตรงไปตรงมา']]
    const current = style.some(([v]) => v === p.coachingStyle) ? p.coachingStyle : 'balanced'
    App.openSubScreen(`${finHeadCalm('ผู้ช่วยส่วนตัว')}
      <div class="sub-scroll fin-calm">
        <div class="cm-card pad fin-identity">
          ${I.tile('compass', { size: 'lg' })}
          <div><span class="cm-caption">ผู้ช่วยที่รู้จักคุณ</span><b>ตอนนี้คุณเป็น${esc(guide.archetype?.label || 'สายสมดุล')}</b><span class="cm-caption">สุขภาพการเงิน ${health ? `${Math.round(health.total)}/100 · ${esc(health.level.label)}` : '—'}</span></div>
        </div>
        <div class="cm-stats fin-stats">
          <div class="cm-stat"><span class="cm-stat-label">เงินสำรอง</span><b class="cm-stat-value">${Math.round(Number(guide.scorecard?.resilience || 0))}</b></div>
          <div class="cm-stat"><span class="cm-stat-label">วินัยใช้จ่าย</span><b class="cm-stat-value">${Math.round(Number(guide.scorecard?.discipline || 0))}</b></div>
          <div class="cm-stat"><span class="cm-stat-label">เป้าหมาย</span><b class="cm-stat-value">${Math.round(Number(guide.scorecard?.goalReadiness || 0))}</b></div>
        </div>
        <div class="cm-card pad fin-learn">
          <div class="fin-learn-head"><span>ผู้ช่วยเรียนรู้จากคุณ</span><b class="cm-num">${score}/100</b></div>
          <div class="cm-meter ink" role="progressbar" aria-label="ผู้ช่วยเรียนรู้จากคุณ" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${score}"><i style="--v:${score}%"></i></div>
          <p class="cm-caption">${esc(learning.confidence?.reason || 'บอกว่าคำแนะนำไหนช่วยได้ ผู้ช่วยจะแม่นขึ้น')}</p>
        </div>
        ${finSectionC('สไตล์ผู้ช่วย')}
        <div class="cm-card pad fin-style">
          <div class="form-group"><label class="form-label" for="coach-focus">โฟกัสหลัก</label><select id="coach-focus" class="form-input">${focus.map(([v, l]) => `<option value="${v}"${p.primaryFocus === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="form-group"><span class="form-label" id="coach-style-label">สไตล์คำแนะนำ</span>
            <input type="hidden" id="coach-style" value="${current}">
            <div class="cm-seg" role="group" aria-labelledby="coach-style-label">${style.map(([v, l]) => `<button type="button" aria-pressed="${v === current}" onclick="App._coachStyleCalm(this, '${v}')">${l}</button>`).join('')}</div>
          </div>
          <button type="button" class="cm-btn fin-save" onclick="App.saveFinanceCoachProfile()">บันทึก</button>
        </div>
        ${finSectionC('สิ่งที่เคยให้ระบบทำ')}
        ${actions.length ? `<div class="cm-card fin-list">${actions.slice(0, 3).map(r => finActionRowCalm(r, 'hub')).join('')}</div>
        ${actions.length > 3 ? `<button type="button" class="cm-btn text fin-more" onclick="App.openActionAuditLog()">ดูทั้งหมด ${actions.length} รายการ</button>` : ''}` : '<p class="cm-caption fin-empty-line">ยังไม่มีรายการ เมื่อให้ผู้ช่วยสร้างเป้าหมายหรือรายการประจำ จะย้อนกลับได้ที่นี่</p>'}
      </div>`, { animate })
  }

  App.openActionAuditLog = function(animate = true) {
    const I = window.MTIcons
    const rows = FinanceIntelligence.loadActionLog()
    App.openSubScreen(`${finHeadCalm('สิ่งที่ระบบเคยช่วยทำ')}
      <div class="sub-scroll fin-calm">
        ${rows.length
          ? `<p class="cm-caption fin-section-note">ย้อนกลับได้ทุกรายการที่ยังไม่ได้ย้อน</p><div class="cm-card fin-list">${rows.map(r => finActionRowCalm(r, 'log')).join('')}</div>`
          : `<div class="cm-empty">${I.tile('clipboard', { size: 'xl' })}<b>ยังไม่มีรายการ</b><p>เมื่อให้ผู้ช่วยสร้างเป้าหมายหรือรายการประจำ จะเห็นและย้อนกลับได้ที่นี่</p></div>`}
      </div>`, { animate })
  }

  // ── Monthly review ────────────────────────────────────────────────────
  function openMonthlyReviewCalm(d, animate) {
    const I = window.MTIcons
    const has = d.income > 0 || d.expense > 0
    const highlights = []
    const top = d.expCats[0]
    if (top && d.expense > 0) highlights.push({ tile: I.iconFor(top, 'other'), title: `${top.label} มากสุด ${moneyC(top.amount)}`, sub: `${Math.round(Number(top.amount || 0) / d.expense * 100)}% ของรายจ่าย` })
    if (d.expDelta !== null && Math.abs(d.expDelta) >= 5) highlights.push({ tile: 'review', title: `รายจ่าย${d.expDelta > 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${Math.abs(d.expDelta).toFixed(0)}%`, sub: `เทียบ ${monthC(d.prev)} ที่ ${moneyC(d.prevMon.expense)}`, tone: d.expDelta > 0 ? 'cm-out' : 'cm-in' })
    if (d.incDelta !== null && Math.abs(d.incDelta) >= 5) highlights.push({ tile: 'salary', title: `รายรับ${d.incDelta > 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${Math.abs(d.incDelta).toFixed(0)}%`, sub: `เทียบ ${monthC(d.prev)} ที่ ${moneyC(d.prevMon.income)}`, tone: d.incDelta > 0 ? 'cm-in' : 'cm-out' })
    const hlRow = h => `<div class="cm-row">${I.tile(h.tile)}<div class="cm-row-main"><div class="cm-row-title${h.tone ? ` ${h.tone}` : ''}">${esc(h.title)}</div><div class="cm-row-sub">${esc(h.sub)}</div></div></div>`
    const catRow = c => {
      const p = d.expense > 0 ? Number(c.amount || 0) / d.expense * 100 : 0
      return `<div class="cm-row">${I.tile(I.iconFor(c, 'other'))}<div class="cm-row-main"><div class="cm-row-title">${esc(c.label)}</div><div class="cm-row-sub">${p.toFixed(0)}% ของรายจ่าย</div></div><div class="cm-row-value">${moneyC(c.amount)}</div></div>`
    }
    const budRow = b => {
      const p = Number(b.spent || 0) / Math.max(1, Number(b.monthlyLimit || 0)) * 100
      const tone = p >= 100 ? 'over' : p >= 85 ? 'warn' : 'ok'
      return `<div class="cm-row fin-meter-row"><div class="cm-row-main"><div class="fin-meter-head"><span class="cm-row-title">${esc(b.label)}</span><span class="cm-row-value${p >= 100 ? ' cm-out' : ''}">${moneyC(b.spent)}<small>จาก ${moneyC(b.monthlyLimit)}</small></span></div>
        <div class="cm-meter ${tone}" role="progressbar" aria-label="${esc(b.label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.round(p))}"><i style="--v:${Math.min(100, p)}%"></i></div></div></div>`
    }
    const goalRow = g => {
      let pr = null
      try { pr = App.getGoalProgress(g) } catch (_) {}
      if (!pr) return ''
      const saved = Number(pr.saved || pr.current || pr.currentAmount || 0)
      const target = Number(g.targetAmount || g.target || 0)
      const p = target > 0 ? Math.min(100, saved / target * 100) : Math.min(100, Number(pr.pct || pr.percent || 0))
      return `<div class="cm-row fin-meter-row"><div class="cm-row-main"><div class="fin-meter-head"><span class="cm-row-title">${esc(g.name)}</span><span class="cm-row-value">${p.toFixed(0)}%<small>${moneyC(saved)} / ${moneyC(target)}</small></span></div>
        <div class="cm-meter ${p >= 100 ? 'ok' : 'ink'}" role="progressbar" aria-label="${esc(g.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p)}"><i style="--v:${p}%"></i></div></div></div>`
    }
    const goals = d.gls.map(goalRow).filter(Boolean)
    // One suggestion for the month: fix the worst overrun, or set a first budget.
    const worst = d.overruns.slice().sort((a, b) => (b.spent - b.monthlyLimit) - (a.spent - a.monthlyLimit))[0]
    const tryRow = worst
      ? { title: `ปรับงบ ${worst.label}`, sub: `ใช้ ${moneyC(worst.spent)} เกินงบ ${moneyC(worst.monthlyLimit)} ไป ${moneyC(worst.spent - worst.monthlyLimit)}`, tile: I.iconFor(worst, 'budget') }
      : !d.budRows.length && top && d.expense > 0 ? { title: `ตั้งงบให้หมวด ${top.label}`, sub: 'หมวดที่ใช้มากสุดของเดือนนี้ ตั้งงบไว้จะเห็นก่อนเกิน', tile: 'budget' } : null
    const body = has ? `
        <section class="fin-hero">
          <span class="cm-caption">ออมได้</span>
          <div class="cm-hero">${d.sr === null ? '—' : `${Math.round(d.sr)}%`}</div>
          <span class="cm-caption">รายรับ ${moneyC(d.income)} · รายจ่าย ${moneyC(d.expense)} · ${d.net < 0 ? 'ใช้เกินรายรับ' : 'เหลือ'} ${moneyC(d.net)}</span>
        </section>
        ${d.level ? `<div class="fin-grade ${d.level.tone}"><b>การออมเดือนนี้ ${esc(d.level.label)}</b><span>${d.sr === null ? 'ยังไม่มีรายรับ' : `ออม ${Math.round(d.sr)}% ของรายรับ`}${d.overruns.length ? ` · เกินงบ ${d.overruns.length} หมวด` : d.budRows.length ? ' · งบอยู่ในเกณฑ์' : ''}</span></div>` : ''}
        ${highlights.length ? `${finSectionC('ไฮไลต์')}<div class="cm-card fin-list">${highlights.map(hlRow).join('')}</div>` : ''}
        ${tryRow ? `${finSectionC('ลองทำเดือนนี้')}<div class="cm-card fin-list"><div class="cm-row has-btn">${I.tile(tryRow.tile)}<div class="cm-row-main"><div class="cm-row-title">${esc(tryRow.title)}</div><div class="cm-row-sub">${esc(tryRow.sub)}</div></div><button type="button" class="cm-btn sm" onclick="App.openBudgetScreen()">ตั้งเลย</button></div></div>` : ''}
        ${d.expCats.length && d.expense > 0 ? `${finSectionC('หมวดรายจ่ายสูงสุด')}<div class="cm-card fin-list">${d.expCats.slice(0, 5).map(catRow).join('')}</div>` : ''}
        ${d.budRows.length ? `${finSectionC('งบประมาณ')}<p class="cm-caption fin-section-note">ใช้ ${moneyC(d.totSpent)} จากงบรวม ${moneyC(d.totBdg)}</p><div class="cm-card fin-list">${d.budRows.slice(0, 8).map(budRow).join('')}</div>` : ''}
        ${goals.length ? `${finSectionC('เป้าหมายการออม')}<div class="cm-card fin-list">${goals.join('')}</div>` : ''}`
      : `<div class="cm-empty">${I.tile('review', { size: 'xl' })}<b>ยังไม่มีรายการในเดือนนี้</b><p>บันทึกรายรับรายจ่ายแล้ว รีวิวจะสรุปให้ว่าเดือนนี้ออมได้เท่าไรและใช้ไปกับอะไร</p></div>`
    App.openSubScreen(`${finHeadCalm('รีวิวรายเดือน')}
      <div class="sub-scroll fin-calm">
        <div class="cm-month-step">
          <button type="button" class="cm-month-nav" aria-label="เดือนก่อน ${esc(monthC(d.prev))}" onclick="App.openMonthlyReview(${jsArgF(d.prev)}, false)">${I.glyph('chevL', 20)}</button>
          <b>${esc(monthC(d.month))}${d.isCurrent ? ' <span class="cm-badge primary">เดือนนี้</span>' : ''}</b>
          <button type="button" class="cm-month-nav" aria-label="เดือนถัดไป ${esc(monthC(d.next))}"${d.isNextFuture ? ' disabled' : ` onclick="App.openMonthlyReview(${jsArgF(d.next)}, false)"`}>${I.glyph('chevR', 20)}</button>
        </div>
        ${body}
        ${finLinksCalm([['เพิ่มเหตุการณ์พิเศษ', 'App.openFinancialMemory()', 'plus'], ['ถามเรื่องเดือนนี้', 'App.openAskMyMoney()', 'sparkle']])}
      </div>`, { animate })
  }

  // ── Financial memory (special events) ─────────────────────────────────
  const MEMORY_TYPES_CALM = [['general', 'ทั่วไป', 'memory'], ['trip', 'ทริป', 'travel'], ['bonus', 'โบนัส', 'salary'], ['medical', 'ค่ารักษา', 'health'], ['repair', 'ซ่อมแซม', 'wrench'], ['large_purchase', 'ซื้อของชิ้นใหญ่', 'shopping']]

  function memoryRowCalm(m) {
    const I = window.MTIcons
    const type = MEMORY_TYPES_CALM.find(t => t[0] === m.type) || MEMORY_TYPES_CALM[0]
    const sub = [monthC(m.month), Number(m.amount) > 0 ? `${m.direction === 'income' ? 'รายรับ' : 'รายจ่าย'} ${moneyC(m.amount)}` : type[1], m.note].filter(Boolean).join(' · ')
    return `<div class="cm-row fin-mem-row" role="button" tabindex="0" data-memory-id="${esc(m.id)}" aria-label="${esc(m.title)} ตัวเลือกเพิ่มเติม" onclick="App._finMemoryActionsCalm(${jsArgF(m.id)})">
        ${I.tile(type[2])}
        <div class="cm-row-main"><div class="cm-row-title">${esc(m.title)}</div><div class="cm-row-sub">${esc(sub)}</div></div>
        <button type="button" class="cm-toggle" role="switch" aria-checked="${!!m.excludeFromBaseline}" aria-label="ไม่นับ ${esc(m.title)} เป็นการใช้จ่ายปกติ" onclick="event.stopPropagation();App._finMemoryToggleCalm(${jsArgF(m.id)})"></button>
      </div>`
  }

  App.openFinancialMemory = function(animate = true) {
    const I = window.MTIcons
    const rows = FinanceIntelligence.loadMemory().slice().sort((a, b) => String(b.month).localeCompare(String(a.month)) || String(b.at).localeCompare(String(a.at)))
    App.openSubScreen(`${finHeadCalm('ความจำการเงิน', `<button type="button" class="btn-icon" aria-label="เพิ่มเหตุการณ์" onclick="App._finMemoryFormCalm()">${I.glyph('plus', 22)}</button>`)}
      <div class="sub-scroll fin-calm">
        ${rows.length ? `<p class="cm-caption fin-section-note">เหตุการณ์ที่ไม่ปกติของแต่ละเดือน เปิดสวิตช์ไว้ ผู้ช่วยจะไม่นับยอดนั้นเป็นการใช้จ่ายปกติ</p>
        <div class="cm-card fin-list">${rows.map(memoryRowCalm).join('')}</div>
        <button type="button" class="cm-btn danger-soft fin-clear" onclick="App._finMemoryClearCalm()">ล้างความจำทั้งหมด</button>`
        : `<div class="cm-empty">${I.tile('memory', { size: 'xl' })}<b>ยังไม่มีเหตุการณ์ที่บันทึกไว้</b><p>เพิ่มเฉพาะเดือนที่มีเรื่องไม่ปกติ เช่น ทริป โบนัส หรือค่ารักษา ผู้ช่วยจะได้ไม่นับเป็นการใช้จ่ายปกติ</p><button type="button" class="cm-btn sm" onclick="App._finMemoryFormCalm()">${I.glyph('plus', 18)}เพิ่มเหตุการณ์</button></div>`}
      </div>`, { animate })
  }

  App._finMemoryToggleCalm = function(id) {
    const m = FinanceIntelligence.memoryById(id)
    if (!m) return
    FinanceIntelligence.updateMemory(id, { excludeFromBaseline: !(m.excludeFromBaseline !== false) })
    App.scheduleFinanceFeatureRebuild({ reason: 'memory-save', force: true, months: [m.month || now()] })
    App.openFinancialMemory(false)
  }

  App._finMemoryActionsCalm = function(id) {
    const m = FinanceIntelligence.loadMemory().find(x => x.id === id)
    if (!m) return
    App.openActionSheet({
      title: m.title,
      sub: monthC(m.month),
      actions: [
        { label: 'แก้ไข', icon: 'edit', run: () => App._finMemoryFormCalm(id) },
        { label: 'ลบ', icon: 'trash', tone: 'text danger', run: () => App.showConfirm({ title: `ลบ "${m.title}"?`, body: 'ผู้ช่วยจะกลับไปนับยอดของเดือนนั้นตามปกติ', confirmLabel: 'ลบ', danger: true, onConfirm: () => App.deleteFinancialMemory(id) }) },
      ].filter(Boolean),
    })
  }

  App._finMemoryClearCalm = function() {
    const rows = FinanceIntelligence.loadMemory()
    if (!rows.length) return
    App.showConfirm({
      title: 'ล้างความจำทั้งหมด?',
      body: `ลบ ${rows.length} เหตุการณ์ ผู้ช่วยจะกลับไปนับทุกยอดเป็นการใช้จ่ายปกติ`,
      confirmLabel: 'ล้างทั้งหมด',
      danger: true,
      onConfirm: () => {
        rows.forEach(m => FinanceIntelligence.deleteMemory(m.id))
        App.scheduleFinanceFeatureRebuild({ reason: 'memory-delete', force: true, months: [...new Set(rows.map(m => m.month).filter(Boolean))] })
        App.openFinancialMemory(false)
        toast('ล้างความจำแล้ว')
      },
    })
  }

  App._finMemoryDirCalm = function(btn, value) {
    const input = document.getElementById('financial-memory-direction')
    if (input) input.value = value
    btn?.parentElement?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'))
  }

  App._finMemoryPresetCalm = function(title, type, direction) {
    App.prefillFinancialMemory(title, type, direction)
    document.querySelectorAll('#fin-memory-dir > button').forEach(b => b.setAttribute('aria-pressed', b.dataset.dir === direction ? 'true' : 'false'))
  }

  App._finMemoryExcludeCalm = function(btn) {
    const box = document.getElementById('financial-memory-exclude')
    if (!box) return
    box.checked = !box.checked
    btn.setAttribute('aria-checked', String(box.checked))
  }

  App._finMemoryFormCalm = function(id = '') {
    const m = id ? FinanceIntelligence.loadMemory().find(x => x.id === id) : null
    const v = m || { type: 'general', direction: 'expense', excludeFromBaseline: true, categoryIds: [] }
    const cats = S.categories?.expense || []
    const dir = v.direction === 'income' ? 'income' : 'expense'
    const presets = [['ทริป', 'trip', 'expense'], ['โบนัส', 'bonus', 'income'], ['ค่ารักษา', 'medical', 'expense'], ['ซื้อของชิ้นใหญ่', 'large_purchase', 'expense']]
    const exclude = v.excludeFromBaseline !== false
    App.openDynamicSheet('fin-memory-sheet', m ? 'แก้ไขเหตุการณ์' : 'เพิ่มเหตุการณ์', `<div class="fin-mem-form">
        <input type="hidden" id="financial-memory-id" value="${esc(m?.id || '')}">
        ${m ? '' : `<div class="cm-chips fin-mem-presets">${presets.map(([t, ty, d]) => `<button type="button" class="cm-chip" onclick="App._finMemoryPresetCalm(${jsArgF(t)},'${ty}','${d}')">${esc(t)}</button>`).join('')}</div>`}
        <div class="form-group"><label class="form-label" for="financial-memory-title">เหตุการณ์</label><input id="financial-memory-title" class="form-input" maxlength="80" value="${esc(m?.title || '')}" placeholder="เช่น ทริปญี่ปุ่น โบนัส ซ่อมรถ" autocomplete="off"></div>
        <div class="form-group"><label class="form-label" for="financial-memory-type">ประเภท</label><select id="financial-memory-type" class="form-input">${MEMORY_TYPES_CALM.map(([val, label]) => `<option value="${val}"${v.type === val ? ' selected' : ''}>${label}</option>`).join('')}</select></div>
        <div class="form-group"><span class="form-label" id="fin-memory-dir-label">ผลต่อการเงิน</span>
          <input type="hidden" id="financial-memory-direction" value="${dir}">
          <div class="cm-seg" id="fin-memory-dir" role="group" aria-labelledby="fin-memory-dir-label">${[['expense', 'รายจ่าย'], ['income', 'รายรับ']].map(([val, label]) => `<button type="button" data-dir="${val}" aria-pressed="${dir === val}" onclick="App._finMemoryDirCalm(this,'${val}')">${label}</button>`).join('')}</div>
        </div>
        <div class="form-group"><label class="form-label" for="financial-memory-amount">จำนวนเงินโดยประมาณ (฿)</label><input id="financial-memory-amount" class="form-input" type="number" inputmode="decimal" min="0" value="${Number(m?.amount) > 0 ? Number(m.amount) : ''}" placeholder="0"></div>
        <div class="form-group"><label class="form-label" for="financial-memory-category">หมวดที่เกี่ยวข้อง</label><select id="financial-memory-category" class="form-input"><option value="">ไม่ระบุ</option>${cats.map(c => `<option value="${esc(c.id)}"${(v.categoryIds || [])[0] === c.id ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div>
        <div class="fin-toggle-line">
          <span><b>ไม่นับเป็นการใช้จ่ายปกติ</b><small class="cm-caption">ผู้ช่วยจะไม่เอายอดนี้ไปคิดค่าเฉลี่ยรายเดือน</small></span>
          <button type="button" class="cm-toggle" role="switch" aria-checked="${exclude}" aria-label="ไม่นับเป็นการใช้จ่ายปกติ" onclick="App._finMemoryExcludeCalm(this)"></button>
          <input type="checkbox" id="financial-memory-exclude" hidden${exclude ? ' checked' : ''}>
        </div>
        <div class="form-group"><label class="form-label" for="financial-memory-note">หมายเหตุ</label><textarea id="financial-memory-note" class="form-input" rows="3" maxlength="200" placeholder="ช่วยให้ผู้ช่วยเข้าใจบริบทของเดือนนั้น">${esc(m?.note || '')}</textarea></div>
      </div>`,
      '<button type="button" class="cm-btn sm" onclick="App.saveFinancialMemory()">บันทึก</button>')
  }

  // ── Ask My Money ──────────────────────────────────────────────────────
  const ASK_PRESETS_CALM = ['เงินพอสิ้นเดือนไหม?', 'หมวดไหนที่ใช้เกิน?', 'ต้องระวังอะไรบ้าง?', 'เป้าหมายไหนตามไม่ทัน?', 'พฤติกรรมใช้เงินของฉัน', 'ช่วยฉันได้อะไรบ้าง?']
  const ASK_THREAD_CALM = []
  // Answers are HTML: drop any emoji that comes in with user data and restyle
  // the inline chips.
  function askBodyCalm(html) {
    return String(html || '')
      .replace(EMOJI_RE, '')
      .replace(/class="chip"/g, 'class="cm-chip ask-chip"')
      .replace(/(^|>)[ \t]+/g, '$1')
  }

  // Approval card (spec §4.8): a proposal the user says yes or no to in the
  // chat; yes runs it here (App.applyFinanceAction with stay), and the card
  // keeps the outcome.
  const ASK_DONE_CALM = { goal: 'สร้างเป้าหมายแล้ว · ดูได้ที่ เป้าหมาย', recurring: 'เพิ่มรายการประจำแล้ว · ดูได้ที่ รายการประจำ' }
  function askApproveCalm(m, i, a) {
    const I = window.MTIcons
    const goal = a.type === 'create_goal'
    const done = m.decisions?.[a.id]
    const foot = done
      ? `<p class="ask-approve-done${done === 'skip' ? '' : ' cm-in'}" role="status">${done === 'skip' ? 'ข้ามไปแล้ว' : `${I.glyph('check', 16)}${esc(ASK_DONE_CALM[done] || 'ทำแล้ว')}`}</p>`
      : `<div class="ask-approve-actions"><button type="button" class="cm-btn ghost" onclick="App._askDecide(${i}, ${jsArgF(a.id)}, false)">ไม่ใช่ตอนนี้</button><button type="button" class="cm-btn" onclick="App._askDecide(${i}, ${jsArgF(a.id)}, true)">${goal ? 'สร้างเป้าหมาย' : 'ตั้งเป็นประจำ'}</button></div><button type="button" class="cm-btn text sm ask-approve-why" onclick="App.openFinanceActionPreview(${jsArgF(a.id)})">ดูเหตุผล</button>`
    return `<div class="ask-approve" data-action="${esc(a.id)}"><div class="ask-approve-head">${I.tile(goal ? 'target' : 'recurring', { size: 'sm' })}<span class="ask-approve-text"><b>${esc(plainC(a.title))}</b><small>${esc(plainC(a.preview))}</small></span></div>${foot}</div>`
  }

  function askAnswerCalm(m, i) {
    const I = window.MTIcons
    const cards = (m.actions || []).length
      ? `<p>อนุมัติทีละอย่าง ทุกอย่างย้อนกลับได้ที่ ผู้ช่วยส่วนตัว</p>${m.actions.map(a => askApproveCalm(m, i, a)).join('')}`
      : ''
    const body = cards || askBodyCalm(m.body).split(/<br\s*\/?>/i).filter(part => part.trim()).map(part => `<p>${part}</p>`).join('')
    return `<div class="ask-msg is-a${cards ? ' has-cards' : ''}${m.fresh ? ' is-new' : ''}" data-i="${i}"><div class="ask-a-wrap"><div><div class="ask-a-head">${I.tile(I.has(m.icon) ? m.icon : 'chat', { size: 'sm' })}<b>${esc(plainC(m.title))}</b></div><div class="ask-a-body">${body}</div></div></div></div>`
  }

  function askThreadCalm() {
    return ASK_THREAD_CALM.map((m, i) => m.role === 'q'
      ? `<div class="ask-msg is-q${m.fresh ? ' is-new' : ''}"><p>${esc(m.text)}</p></div>`
      : askAnswerCalm(m, i)).join('')
  }

  App._askDecide = function(i, id, yes) {
    const m = ASK_THREAD_CALM[i]
    if (!m || m.decisions?.[id]) return
    let outcome = 'skip'
    if (yes) {
      outcome = App.applyFinanceAction(id, { stay: true })
      if (outcome === 'form') return
      if (!outcome) { toast('ทำรายการนี้ไม่ได้แล้ว ข้อมูลอาจเปลี่ยนไป', 'info'); return }
      window.MTSound?.play('paid')
    }
    m.decisions = { ...(m.decisions || {}), [id]: outcome }
    const card = document.querySelector(`#ask-answer-box .ask-msg[data-i="${i}"] .ask-approve[data-action="${CSS.escape(id)}"]`)
    const a = (m.actions || []).find(x => x.id === id)
    if (card && a) {
      card.outerHTML = askApproveCalm(m, i, a)
      document.querySelector(`#ask-answer-box .ask-msg[data-i="${i}"] .ask-approve[data-action="${CSS.escape(id)}"] .ask-approve-done`)?.setAttribute('tabindex', '-1')
      document.querySelector(`#ask-answer-box .ask-msg[data-i="${i}"] .ask-approve[data-action="${CSS.escape(id)}"] .ask-approve-done`)?.focus({ preventScroll: true })
    }
  }

  App.openAskMyMoney = function() {
    const I = window.MTIcons
    const started = ASK_THREAD_CALM.length > 0
    App.openSubScreen(`${finHeadCalm('ถามได้เลย')}
      <div class="sub-scroll fin-calm ask-calm" id="ask-scroll">
        <div class="ask-intro"${started ? ' hidden' : ''}>
          <div class="cm-empty ask-hello">${I.tile('chat', { size: 'xl' })}<b>ถามเรื่องเงินของคุณ</b><p>คำตอบคำนวณจากข้อมูลในเครื่องนี้ ไม่ส่งข้อมูลออกไปข้างนอก</p></div>
          ${finSectionC('ลองถาม')}
          <div class="cm-card fin-list">${ASK_PRESETS_CALM.map(p => `<button type="button" class="cm-row ask-preset" onclick="App._askPreset(${jsArgF(p)})"><span class="ask-preset-ic" aria-hidden="true">${I.glyph('sparkle', 16)}</span><div class="cm-row-main"><div class="cm-row-title">${esc(p)}</div></div><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>`).join('')}</div>
        </div>
        <div class="ask-quick"${started ? '' : ' hidden'}><div class="cm-chips ask-quick-chips">${ASK_PRESETS_CALM.map(p => `<button type="button" class="cm-chip" onclick="App._askPreset(${jsArgF(p)})">${esc(p)}</button>`).join('')}</div></div>
        <div id="ask-answer-box" class="ask-thread" aria-live="polite">${askThreadCalm()}</div>
      </div>
      <form class="ask-composer" onsubmit="event.preventDefault();App.submitAskQuery()">
        <div class="ask-input-wrap"><input id="ask-q-input" class="form-input" placeholder="พิมพ์คำถามของคุณ…" maxlength="160" autocomplete="off" aria-label="คำถาม" enterkeyhint="send"><span class="cm-wr" aria-hidden="true" hidden></span></div>
        <button id="ask-submit-btn" type="submit" class="ask-send" aria-label="ถาม">${I.glyph('send', 20)}</button>
      </form>`)
    const scroll = document.getElementById('ask-scroll')
    if (scroll && started) scroll.scrollTop = scroll.scrollHeight
    if (!started) startAskRotateCalm()
  }

  // Word Rotate (spec §6.1): before the first question the empty input cycles
  // through example questions; focus or typing shows the normal placeholder.
  let askRotateStop = null
  function startAskRotateCalm() {
    const input = document.getElementById('ask-q-input')
    const overlay = input?.parentElement?.querySelector('.cm-wr')
    if (!window.MTMotion || !input || !overlay) return
    const placeholder = input.placeholder
    const sync = () => { input.placeholder = overlay.hidden ? placeholder : '' }
    askRotateStop?.()
    const stop = window.MTMotion.rotateWords(input, overlay, ASK_PRESETS_CALM, { prefix: 'ลองถาม:' })
    ;['focus', 'blur', 'input'].forEach(type => input.addEventListener(type, () => setTimeout(sync, 0)))
    sync()
    askRotateStop = () => { stop(); overlay.hidden = true; overlay.remove(); input.placeholder = placeholder; askRotateStop = null }
  }

  // A new answer (spec §4.8): three dots while it "thinks", then the answer
  // opens downward (grid rows 0fr → 1fr) and its key figure is highlighted.
  // Screen readers hear the finished answer once.
  function playAskAnswerCalm(msgEl) {
    const M = window.MTMotion
    if (!msgEl) return
    const first = Array.from(msgEl.querySelectorAll('.ask-a-body > p')).find(p => !p.children.length && p.textContent.trim())
    const idx = ASK_THREAD_CALM.length
    const highlight = () => { if (first && App._highlightFigureHtml) first.innerHTML = App._highlightFigureHtml(first.textContent, `ask:${idx}`) }
    if (!M || M.reduced()) { msgEl.classList.remove('is-new'); msgEl.classList.add('is-open'); highlight(); return }
    const live = msgEl.closest('[aria-live]')
    live?.setAttribute('aria-busy', 'true')
    msgEl.classList.add('is-thinking')
    msgEl.insertAdjacentHTML('afterbegin', '<span class="ask-dots" role="status" aria-label="กำลังคิด"><i></i><i></i><i></i></span>')
    setTimeout(() => {
      if (!msgEl.isConnected) return
      msgEl.querySelector('.ask-dots')?.remove()
      msgEl.classList.remove('is-thinking')
      void msgEl.offsetHeight // start the open from 0fr at full width
      msgEl.classList.add('is-open')
      highlight()
      live?.removeAttribute('aria-busy')
      setTimeout(() => msgEl.classList.remove('is-new'), 450)
    }, 450)
  }

  function submitAskCalm(q) {
    const input = document.getElementById('ask-q-input')
    q = String(q || input?.value || '').trim()
    if (!q) return
    let r
    try { r = buildAskAnswer(q) } catch (_) { r = { icon: '', title: 'ยังตอบไม่ได้', body: 'ประมวลผลคำถามนี้ไม่สำเร็จ ลองถามใหม่อีกครั้ง' } }
    ASK_THREAD_CALM.forEach(m => { m.fresh = false })
    ASK_THREAD_CALM.push({ role: 'q', text: q, fresh: true }, { role: 'a', icon: r.icon, title: r.title, body: r.body, actions: r.actions || null, fresh: true })
    while (ASK_THREAD_CALM.length > 20) ASK_THREAD_CALM.shift()
    if (input) input.value = ''
    askRotateStop?.()
    const box = document.getElementById('ask-answer-box')
    if (box) box.innerHTML = askThreadCalm()
    ASK_THREAD_CALM.forEach(m => { m.fresh = false })
    document.querySelector('.ask-calm .ask-intro')?.setAttribute('hidden', '')
    document.querySelector('.ask-calm .ask-quick')?.removeAttribute('hidden')
    const scroll = document.getElementById('ask-scroll')
    const last = box?.lastElementChild
    if (scroll && last) scroll.scrollTop = Math.max(0, last.offsetTop - 12)
    playAskAnswerCalm(last)
  }

  // ── Feedback reason dialog ────────────────────────────────────────────
  const FEEDBACK_REASONS_CALM = [['not_my_priority', 'ไม่ใช่เรื่องที่โฟกัสตอนนี้'], ['already_handled', 'จัดการแล้ว'], ['missing_context', 'ข้อมูลไม่ครบ'], ['too_generic', 'กว้างเกินไป']]

  App.openRecommendationFeedbackReason = function(id, rating) {
    const picked = { reason: '', note: '' }
    App._fbReasonPickCalm = function(btn, value) {
      picked.reason = value
      btn?.parentElement?.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', b === btn ? 'true' : 'false'))
    }
    App._fbReasonNoteCalm = function(el) { picked.note = String(el?.value || '').slice(0, 200) }
    const send = withReason => FinanceIntelligence.recommendationFeedback(id, rating, {
      source: 'ask_my_money',
      reason: withReason ? picked.reason : '',
      context: withReason && picked.note.trim() ? { note: picked.note.trim() } : null,
    })
    App.showConfirm({
      title: 'คำแนะนำนี้ไม่ช่วยเพราะอะไร',
      bodyHtml: true,
      body: `<div class="cm-chips fin-reason-chips" role="radiogroup" aria-label="เหตุผล">${FEEDBACK_REASONS_CALM.map(([v, l]) => `<button type="button" class="cm-chip" role="radio" aria-checked="false" onclick="App._fbReasonPickCalm(this,'${v}')">${l}</button>`).join('')}</div>
        <textarea class="form-input fin-reason-note" rows="3" maxlength="200" placeholder="บอกเพิ่มได้ (ไม่บังคับ)" aria-label="บอกเพิ่มได้" oninput="App._fbReasonNoteCalm(this)"></textarea>`,
      cancelLabel: 'ข้าม',
      confirmLabel: 'ส่ง',
      onCancel: () => { send(false); toast('รับทราบแล้ว') },
      onConfirm: () => { send(true); toast('บันทึกเหตุผลแล้ว') },
    })
  }

  // ── Action preview ────────────────────────────────────────────────────
  function openFinanceActionPreviewCalm(action) {
    const I = window.MTIcons
    const p = action.payload || {}
    const goal = action.type === 'create_goal'
    const impact = goal
      ? { tile: 'target', title: 'เป้าหมาย: เงินสำรองฉุกเฉิน', sub: 'เริ่มจาก ฿0 ตั้งยอดออมต่อเดือนได้ภายหลัง', value: moneyC(p.targetAmount) }
      : { tile: 'recurring', title: `รายการประจำ: ${p.merchant || ''}`, sub: 'ทุกเดือน · แอปจะเตือนเมื่อถึงกำหนด', value: `${moneyC(p.amount)}<small>ต่อเดือน</small>` }
    App.openDynamicSheet('fin-action-sheet', 'พรีวิวก่อนทำ', `<div class="fin-preview">
        <h3 class="fin-preview-title">${esc(action.title)}</h3>
        <div class="cm-card fin-list"><div class="cm-row">${I.tile(impact.tile)}<div class="cm-row-main"><div class="cm-row-title">${esc(impact.title)}</div><div class="cm-row-sub">${esc(impact.sub)}</div></div><div class="cm-row-value">${impact.value}</div></div></div>
        ${finSectionC('ทำไมแนะนำ')}
        <div class="cm-card fin-list">
          ${finCheckRowC(action.rationale, true)}
          ${finCheckRowC(action.preview, true)}
          ${finCheckRowC('ย้อนกลับได้ที่ ผู้ช่วยส่วนตัว › สิ่งที่เคยให้ระบบทำ', true, 'refresh')}
        </div>
        <div class="fin-preview-actions">
          <button type="button" class="cm-btn ghost" onclick="App.closeDynamicSheet('fin-action-sheet')">ยกเลิก</button>
          <button type="button" class="cm-btn" onclick="App.applyFinanceAction(${jsArgF(action.id)})">${goal ? 'สร้างเป้าหมาย' : 'ตั้งเป็นประจำ'}</button>
        </div>
      </div>`)
  }

  // ── Spending history ──────────────────────────────────────────────────
  App._renderFeatureHistory = function(store, loading = false) {
    const I = window.MTIcons
    // Months before the first entry carry no data; leave them out of the trend.
    const all = store.rows || []
    const hasData = r => Number(r.metrics?.income || 0) > 0 || Number(r.metrics?.expense || 0) > 0
    const lastIdx = all.map(hasData).lastIndexOf(true)
    const rows = lastIdx >= 0 ? all.slice(0, lastIdx + 1) : []
    const avgOf = list => list.length ? list.reduce((s, r) => s + Number(r.metrics?.expense || 0), 0) / list.length : 0
    const recentAvg = avgOf(rows.slice(0, 3))
    const olderAvg = avgOf(rows.slice(3, 6))
    const trendPct = rows.slice(3, 6).length && olderAvg > 0 ? Math.round((recentAvg - olderAvg) / olderAvg * 100) : null
    const [trendLabel, trendTone] = trendPct === null ? ['ข้อมูลยังไม่พอดูเทรนด์', '']
      : trendPct < -5 ? [`ลดลง ${Math.abs(trendPct)}% จาก 3 เดือนก่อนหน้า`, 'income']
      : trendPct > 5 ? [`เพิ่มขึ้น ${Math.abs(trendPct)}% จาก 3 เดือนก่อนหน้า`, 'expense']
      : ['ค่อนข้างคงที่', '']
    const chart = rows.slice(0, 12).reverse()
    const max = Math.max(1, ...chart.map(r => Number(r.metrics?.expense || 0)))
    const monthRow = r => {
      const m = r.metrics || {}
      const sr = m.savingsRate === null || m.savingsRate === undefined ? '' : ` · ออม ${Math.round(Number(m.savingsRate))}%`
      return `<div class="cm-row"><div class="cm-row-main"><div class="cm-row-title">${esc(monthC(r.month))}</div><div class="cm-row-sub">รายรับ ${moneyC(m.income)}${sr}</div>${(r.events || []).length ? `<div class="cm-row-badges"><span class="cm-badge amber">เหตุการณ์พิเศษ ${r.events.length}</span></div>` : ''}</div><div class="cm-row-value">${moneyC(m.expense)}</div></div>`
    }
    const body = loading
      ? `<div class="fin-hero" role="status"><span class="cm-caption">กำลังเตรียมข้อมูลย้อนหลัง…</span><div class="cm-skel fin-skel-hero"></div><div class="cm-skel fin-skel-chart"></div></div>`
      : rows.length ? `
        <section class="fin-hero">
          <span class="cm-caption">รายจ่ายเฉลี่ย ${Math.min(3, rows.length)} เดือนล่าสุด</span>
          <div class="cm-hero">${moneyC(recentAvg)}</div>
          <div class="fin-hero-badges"><span class="cm-badge${trendTone ? ` ${trendTone}` : ''}">${trendLabel}</span></div>
        </section>
        <div class="cm-card pad fin-bars" role="img" aria-label="รายจ่ายรายเดือน ${chart.length} เดือนล่าสุด">${chart.map((r, i) => `<div class="fin-bar${i === chart.length - 1 ? ' is-now' : ''}${(r.events || []).length ? ' has-event' : ''}"><i style="--h:${Math.max(4, Number(r.metrics?.expense || 0) / max * 100)}%"></i><span>${monthC(r.month, false)}</span></div>`).join('')}</div>
        ${rows.some(r => (r.events || []).length) ? '<p class="cm-caption fin-section-note">จุดใต้เดือนคือเดือนที่มีเหตุการณ์พิเศษ</p>' : ''}
        ${finSectionC('รายเดือน')}
        <div class="cm-card fin-list">${rows.slice(0, 12).map(monthRow).join('')}</div>`
      : `<div class="cm-empty">${I.tile('summary', { size: 'xl' })}<b>ยังไม่มีข้อมูลย้อนหลัง</b><p>ใช้งานต่ออีกสักระยะ แล้วแอปจะสรุปเทรนด์รายจ่ายรายเดือนให้</p></div>`
    const reopen = !!document.getElementById('finance-feature-history')
    App.openSubScreen(`${finHeadCalm('ประวัติย้อนหลัง')}
      <div id="finance-feature-history" class="sub-scroll fin-calm" aria-busy="${loading}">
        ${body}
        ${loading ? '' : finLinksCalm([['ถามได้เลย', 'App.openAskMyMoney()', 'sparkle'], ['เหตุการณ์พิเศษ', 'App.openFinancialMemory()', 'cal']])}
      </div>`, { animate: !reopen })
  }

  // #ask-answer-box only exists inside the Ask screen, so outside it these do nothing
  App._askPreset = function(q) {
    if (document.querySelector('.ask-calm')) return submitAskCalm(q)
  }

  App.submitAskQuery = function(q) {
    if (document.querySelector('.ask-calm')) return submitAskCalm(q)
  }

  App.openFeatureHistory = function() {
    const store = FinanceIntelligence.loadFeatureStore()
    App._renderFeatureHistory(store, !store.rows?.length)
    if (!store.rows?.length) {
      App.rebuildFinanceFeaturesIfNeeded({ reason: 'feature-history', force: true, forceFull: true })
    }
  }

  // ── Calm Minimal planning (atlas "แผนชีวิต" / "เพิ่มแผนชีวิต" /
  // "ลองและเทียบแผน" / "จำลองสถานการณ์"). Same FinanceIntelligence engine,
  // input ids and save paths as the legacy screens, behind the .ui-v2 flag.
  const LIFE_TYPES_CALM = [
    ['home', 'บ้าน/คอนโด', 'home'],
    ['car', 'รถ', 'car'],
    ['family', 'ครอบครัว', 'people'],
    ['education', 'การศึกษา', 'education'],
    ['retirement', 'เกษียณ', 'clock'],
    ['travel', 'ท่องเที่ยว', 'travel'],
    ['health', 'สุขภาพ', 'health'],
    ['other', 'อื่น ๆ', 'other'],
  ]
  const lifeTypeC = type => LIFE_TYPES_CALM.find(t => t[0] === type) || LIFE_TYPES_CALM[LIFE_TYPES_CALM.length - 1]
  const yearBE = d => { const y = Number(String(d || '').slice(0, 4)); return y ? y + 543 : 0 }
  const dateC = d => {
    const [y, m, day] = String(d || '').split('-').map(Number)
    return y && m && day ? `${day} ${TH_MONTHS_C[m - 1]} ${y + 543}` : ''
  }
  // Same month count as FinanceIntelligence.lifePlanningSummary.
  const lifeMonthsLeftC = date => date ? Math.max(1, Math.ceil((new Date(date) - new Date()) / (1000 * 60 * 60 * 24 * 30.4375))) : null

  function lifePlanCardCalm(p, feasible) {
    const I = window.MTIcons
    const t = lifeTypeC(p.type)
    const target = Number(p.targetAmount || 0)
    const have = Number(p.currentAmount || 0)
    const done = target > 0 && have >= target
    const badges = [
      done ? ['ครบแล้ว', 'income'] : have > 0 && target > 0 ? [`มีแล้ว ${Math.floor(have / target * 100)}%`, 'primary'] : ['ยังไม่เริ่ม', ''],
      !done && Number(p.requiredMonthly) > 0 ? [`ออม ${moneyC(p.requiredMonthly)}/เดือน`, feasible ? '' : 'amber'] : null,
    ].filter(Boolean)
    return `<button type="button" class="cm-card cm-row life-card" data-life-id="${esc(p.id)}" aria-label="${esc(p.title)} ตัวเลือกเพิ่มเติม" onclick="App._lifePlanActionsCalm(${jsArgF(p.id)})">
        ${I.tile(t[2])}
        <span class="cm-row-main"><span class="cm-row-title">${esc(p.title)}</span><span class="cm-row-sub">${moneyC(target)}${have > 0 && !done ? ` · มีแล้ว ${moneyC(have)}` : ''}</span><span class="cm-row-badges">${badges.map(([label, tone]) => `<span class="cm-badge${tone ? ` ${tone}` : ''}">${esc(label)}</span>`).join('')}</span></span>
      </button>`
  }

  App.openLifePlanning = function(animate = true) {
    const I = window.MTIcons
    const sum = FinanceIntelligence.lifePlanningSummary(FinanceIntelligence.buildContext(S))
    const plans = sum.plans
    const groups = new Map()
    plans.slice().sort((a, b) => (a.targetDate || '9999').localeCompare(b.targetDate || '9999')).forEach(p => {
      const key = yearBE(p.targetDate)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(p)
    })
    const lastYear = Math.max(0, ...plans.map(p => yearBE(p.targetDate)))
    const add = `<button type="button" class="btn-icon" aria-label="เพิ่มแผน" onclick="App.openAddLifePlanForm()">${I.glyph('plus', 22)}</button>`
    const body = plans.length ? `<section class="fin-hero">
          <div class="cm-hero">${plans.length} แผน${lastYear ? ` · ถึงปี ${lastYear}` : ''}</div>
          <p class="cm-caption">ออมรวมที่ต้องใช้ ${moneyC(sum.requiredMonthlyTotal)}/เดือน · ออมได้ราว ${moneyC(sum.availableMonthly)}/เดือน</p>
        </section>
        ${sum.requiredMonthlyTotal > 0 ? `<div class="cm-banner${sum.feasible ? ' ok' : ''} life-banner">${I.glyph(sum.feasible ? 'check' : 'warn', 18)}<span>${sum.feasible ? 'แผนรวมยังไหว ออมตามนี้ทันทุกแผน' : `ยังขาด ${moneyC(sum.gap)}/เดือน ลองเลื่อนวันเป้าหมาย หรือจัดลำดับแผนใหม่`}</span></div>` : ''}
        <ol class="life-timeline">${[...groups].map(([year, rows]) => `<li><span class="life-year">${year || 'ไม่กำหนด'}</span><div class="life-year-plans">${rows.map(p => lifePlanCardCalm(p, sum.feasible)).join('')}</div></li>`).join('')}</ol>`
      : `<div class="cm-empty">${I.tile('compass', { size: 'xl' })}<b>ยังไม่มีแผนชีวิต</b><p>ใส่สิ่งที่อยากมีในอนาคต เช่น บ้าน รถ หรือเกษียณ แล้วแอปจะบอกว่าต้องออมเดือนละเท่าไร</p><button type="button" class="cm-btn sm" onclick="App.openAddLifePlanForm()">${I.glyph('plus', 18)}เพิ่มแผน</button></div>`
    App.openSubScreen(`${finHeadCalm('แผนชีวิต', add)}<div class="sub-scroll fin-calm life-calm">${body}</div>`, { animate })
  }

  App._lifePlanDeleteCalm = function(id) {
    const p = FinanceIntelligence.loadLifePlans().find(x => x.id === id)
    if (!p) return
    App.showConfirm({
      title: `ลบ "${p.title}"?`,
      body: 'ยอดออมที่ต้องใช้ของแผนนี้จะไม่ถูกนับรวมอีก',
      confirmLabel: 'ลบแผน',
      danger: true,
      onConfirm: () => { App.closeDynamicSheet?.('life-plan-sheet'); App.deleteLifePlan(id) },
    })
  }

  App._lifePlanActionsCalm = function(id) {
    const p = FinanceIntelligence.loadLifePlans().find(x => x.id === id)
    if (!p) return
    App.openActionSheet({
      title: p.title,
      sub: p.targetDate ? `ภายใน ${dateC(p.targetDate)}` : 'ไม่กำหนดวัน',
      actions: [
        { label: 'แก้ไข', icon: 'edit', run: () => App.openAddLifePlanForm(id) },
        { label: 'ลบแผน', icon: 'trash', tone: 'text danger', run: () => App._lifePlanDeleteCalm(id) },
      ],
    })
  }

  App._lifeTypeCalm = function(btn, type) {
    const input = document.getElementById('life-type')
    if (input) input.value = type
    btn?.parentElement?.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b === btn)))
  }

  App._lifeHintCalm = function() {
    const el = document.querySelector('#life-hint > span')
    if (!el) return
    const target = readNumberInput('life-target', 0)
    const need = Math.max(0, target - readNumberInput('life-current', 0))
    const months = lifeMonthsLeftC(document.getElementById('life-date')?.value)
    el.textContent = !(target > 0) ? 'ใส่ยอดที่ต้องใช้ แล้วแอปจะคำนวณยอดออมต่อเดือนให้'
      : !need ? 'มีเงินครบตามเป้าแล้ว'
      : months ? `ต้องออมเดือนละ ${moneyC(need / months)} จึงทัน`
      : 'เลือกวันที่อยากได้ แล้วแอปจะคำนวณยอดออมต่อเดือนให้'
  }

  App.openAddLifePlanForm = function(id = '') {
    const I = window.MTIcons
    const p = id ? FinanceIntelligence.loadLifePlans().find(x => x.id === id) : null
    const type = lifeTypeC(p?.type || 'home')[0]
    const sync = 'oninput="App._lifeHintCalm()"'
    App.openDynamicSheet('life-plan-sheet', p ? 'แก้ไขแผนชีวิต' : 'เพิ่มแผนชีวิต', `<div class="life-form">
        <input type="hidden" id="life-id" value="${esc(p?.id || '')}">
        <input type="hidden" id="life-type" value="${esc(type)}">
        <div class="life-type-grid" role="radiogroup" aria-label="ประเภทแผน">${LIFE_TYPES_CALM.map(([val, label, tile]) => `<button type="button" role="radio" aria-checked="${val === type}" onclick="App._lifeTypeCalm(this,'${val}')">${I.tile(tile)}<span>${label}</span></button>`).join('')}</div>
        <div class="form-group"><label class="form-label" for="life-title">ชื่อแผน</label><input id="life-title" class="form-input" maxlength="80" value="${esc(p?.title || '')}" placeholder="เช่น ดาวน์คอนโด" autocomplete="off"></div>
        <div class="life-form-pair">
          <div class="form-group"><label class="form-label" for="life-target">ต้องใช้ (฿)</label><input id="life-target" class="form-input" type="number" inputmode="decimal" min="0" value="${Number(p?.targetAmount) > 0 ? Number(p.targetAmount) : ''}" placeholder="0" ${sync}></div>
          <div class="form-group"><label class="form-label" for="life-current">มีแล้ว (฿)</label><input id="life-current" class="form-input" type="number" inputmode="decimal" min="0" value="${Number(p?.currentAmount) > 0 ? Number(p.currentAmount) : ''}" placeholder="0" ${sync}></div>
        </div>
        <div class="form-group"><label class="form-label" for="life-date">อยากได้ภายใน</label><input id="life-date" class="form-input" type="date" value="${esc(p?.targetDate || '')}" onchange="App._lifeHintCalm()"></div>
        <div class="cm-banner info" id="life-hint" aria-live="polite">${I.glyph('info', 18)}<span></span></div>
        ${p ? `<button type="button" class="cm-btn text danger life-form-delete" onclick="App._lifePlanDeleteCalm(${jsArgF(p.id)})">ลบแผน</button>` : ''}
      </div>`,
      '<button type="button" class="cm-btn sm" onclick="App.saveLifePlan()">บันทึก</button>')
    App._lifeHintCalm()
  }

  // ── Planning lab ──────────────────────────────────────────────────────
  const PLAN_TABS_CALM = [['try', 'ลองดู'], ['compare', 'เทียบกัน'], ['decision', 'แนะให้'], ['goals', 'เป้าหมาย']]
  // [key, label, tile, amount, values in scenario-income/-expense/-oneoff/-savings order]
  const SCN_PRESETS_CALM = [
    ['save', 'ออมเพิ่ม', 'target', 5000, [0, 0, 0, 5000]],
    ['income', 'รายรับเพิ่ม', 'invest', 10000, [10000, 0, 0, 0]],
    ['purchase', 'ซื้อของก้อนใหญ่', 'shopping', 30000, [0, 0, 30000, 0]],
  ]
  const SCN_TILE_CALM = { baseline: 'calendar', 'save-more': 'target', 'cut-spend': 'budget', 'income-up': 'invest', purchase: 'shopping' }
  const RISK_CALM = { low: ['ปลอดภัย', 'income', 'ok'], medium: ['ควรระวัง', 'amber', 'warn'], high: ['เสี่ยง', 'expense', 'over'] }
  const bahtC = n => `฿${Number(n).toLocaleString('en-US')}`

  function scenarioFieldsCalm() {
    const field = (id, label) => `<div class="form-group"><label class="form-label" for="${id}">${label}</label><input id="${id}" class="form-input" type="number" inputmode="decimal" value="0" oninput="App.renderScenarioPreview()"></div>`
    return `<div class="scn-fields">${field('scenario-income', 'รายรับเพิ่ม/ลด ต่อเดือน (฿)')}${field('scenario-expense', 'รายจ่ายเพิ่ม/ลด ต่อเดือน (฿)')}${field('scenario-oneoff', 'จ่ายก้อนเดียว (฿)')}${field('scenario-savings', 'ออมเพิ่ม (฿)')}</div>
      <p class="cm-caption scn-note">ใส่ติดลบได้ถ้ารายรับหรือรายจ่ายลดลง</p>`
  }

  function planTryCalm() {
    const I = window.MTIcons
    return `<div class="scn-presets" role="group" aria-label="ตัวอย่างแผน">${SCN_PRESETS_CALM.map(([key, label, tile, amount]) => `<button type="button" class="cm-card scn-preset" data-preset="${key}" aria-pressed="false" onclick="App.applyScenarioPreset('${key}')">${I.tile(tile)}<span>${label}</span><b class="cm-num">${bahtC(amount)}</b></button>`).join('')}</div>
      ${scenarioFieldsCalm()}
      <div id="scenario-preview" data-calm="lab" aria-live="polite"></div>`
  }

  function planCompareCalm(ctx) {
    const scenarios = FinanceIntelligence.compareScenarios(ctx, [
      { id: 'baseline', name: 'ฐานปัจจุบัน', note: 'ไม่เปลี่ยนอะไร', input: {} },
      { id: 'save-more', name: 'ออมเพิ่ม', note: 'ออมเพิ่ม 5,000', input: { savingsDelta: 5000 } },
      { id: 'income-up', name: 'รายรับเพิ่ม', note: 'รายรับเพิ่ม 10,000', input: { incomeDelta: 10000 } },
    ])
    const max = Math.max(1, ...scenarios.map(s => Math.abs(Number(s.monthEndCash || 0))))
    const I = window.MTIcons
    return `<p class="cm-caption fin-section-note">เงินสิ้นเดือนของแต่ละทางเลือก เทียบกับถ้าไม่เปลี่ยนอะไร</p>
      <div class="cm-card fin-list">${scenarios.map(s => {
        const [, , meter] = RISK_CALM[s.risk] || RISK_CALM.low
        const pct = Math.max(0, Math.min(100, Math.max(0, Number(s.monthEndCash || 0)) / max * 100))
        const delta = s.id === 'baseline' ? ['ฐาน', ''] : [`${s.deltaCash >= 0 ? '+' : '−'}${moneyC(s.deltaCash)}`, s.deltaCash >= 0 ? 'income' : 'expense']
        return `<div class="cm-row fin-meter-row">${I.tile(SCN_TILE_CALM[s.id] || 'flask')}
          <div class="cm-row-main">
            <div class="fin-meter-head"><div class="cm-row-title">${esc(s.name)}<div class="cm-row-sub">${esc(s.note)}</div></div><b class="cm-row-value cm-num${s.monthEndCash < 0 ? ' cm-out' : ''}">${signedC(s.monthEndCash)}</b></div>
            <div class="cm-meter ${meter}" role="progressbar" aria-label="เงินสิ้นเดือน ${esc(s.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="--v:${pct.toFixed(1)}%"></i></div>
            <div class="cm-row-badges"><span class="cm-badge${delta[1] ? ` ${delta[1]}` : ''}">${delta[0]}</span><span class="cm-badge">ออม ${s.savingsRate === null ? '—' : `${s.savingsRate.toFixed(1)}%`}</span></div>
          </div></div>`
      }).join('')}</div>`
  }

  function planDecisionCalm(ctx) {
    const I = window.MTIcons
    const d = FinanceIntelligence.decisionLab(ctx)
    const rec = d.recommended
    const verdictTone = s => s >= 75 ? 'income' : s >= 55 ? 'amber' : 'expense'
    if (!rec) return `<div class="cm-empty">${I.tile('flask', { size: 'xl' })}<b>ยังแนะนำไม่ได้</b><p>บันทึกรายรับรายจ่ายอีกสักระยะ แล้วแอปจะเทียบทางเลือกให้</p></div>`
    return `<section class="fin-hero">
        <span class="cm-caption">น่าเริ่ม</span>
        <div class="cm-hero">${esc(rec.name)}</div>
        <div class="fin-hero-badges"><span class="cm-badge ${verdictTone(rec.score)}">${esc(rec.verdict)}</span><span class="cm-caption">${esc(rec.why)}</span></div>
      </section>
      <div class="cm-card fin-list">${rec.tradeoffs.map(t => finCheckRowC(t, true, 'info')).join('')}</div>
      ${finSectionC('ทางเลือกทั้งหมด')}
      <div class="cm-card fin-list">${d.options.map(o => `<div class="cm-row">${I.tile(SCN_TILE_CALM[o.id] || 'flask')}<div class="cm-row-main"><div class="cm-row-title">${esc(o.name)}</div><div class="cm-row-sub">${esc(o.note)}</div><div class="cm-row-badges"><span class="cm-badge ${verdictTone(o.score)}">${esc(o.verdict)}</span><span class="cm-badge">คะแนน ${Math.round(o.score)}</span></div></div><b class="cm-row-value cm-num${o.monthEndCash < 0 ? ' cm-out' : ''}">${signedC(o.monthEndCash)}</b></div>`).join('')}</div>
      ${finSectionC('ถ้าเกิดเรื่องไม่คาดคิด')}
      <div class="cm-card fin-list">${d.sensitivity.map(r => { const [label, tone] = RISK_CALM[r.risk] || RISK_CALM.low; return `<div class="cm-row"><div class="cm-row-main"><div class="cm-row-title">${esc(r.label)}</div><div class="cm-row-badges"><span class="cm-badge ${tone}">${label}</span></div></div><b class="cm-row-value cm-num${r.monthEndCash < 0 ? ' cm-out' : ''}">${signedC(r.monthEndCash)}</b></div>` }).join('')}</div>
      ${finSectionC('เกณฑ์ที่ใช้')}
      <div class="cm-card fin-list">${d.guardrails.map(g => finCheckRowC(g, true, 'shield')).join('')}</div>`
  }

  function planGoalsCalm(ctx) {
    const I = window.MTIcons
    const plans = FinanceIntelligence.goalRebalanceScenarios(ctx)
    if (!plans.some(p => p.allocation?.length)) return `<div class="cm-empty">${I.tile('target', { size: 'xl' })}<b>ยังไม่มีเป้าหมายให้จัดสรร</b><p>เพิ่มเป้าหมายก่อน แล้วแอปจะเทียบแผนการออมให้</p><button type="button" class="cm-btn sm" onclick="App.openGoalsScreen()">ไปที่เป้าหมาย</button></div>`
    return `<p class="cm-caption fin-section-note">เงินที่คาดว่าเหลือ ${moneyC(plans[0].availableMonthly)}/เดือน แบ่งให้แต่ละเป้าหมายได้แบบนี้</p>
      ${plans.map(p => `${finSectionC(p.name)}<div class="cm-card fin-list">${p.allocation.map(a => `<div class="cm-row"><div class="cm-row-main"><div class="cm-row-title">${esc(a.goalName)}</div></div><b class="cm-row-value cm-num">${Number(a.amount) > 0 ? `+${moneyC(a.amount)}/เดือน` : 'ไม่ต้องเพิ่ม'}</b></div>`).join('')}${p.unallocated > 0 ? `<div class="cm-row"><div class="cm-row-main"><div class="cm-row-sub">เหลือไม่ได้จัดสรร</div></div><b class="cm-row-value cm-num">${moneyC(p.unallocated)}</b></div>` : ''}</div>`).join('')}
      <button type="button" class="cm-btn fin-more" onclick="App.openGoalRebalanceCompare()">เทียบและใช้แผนกับเป้าหมาย</button>`
  }

  App.openPlanningLab = function(mode = 'try', animate = true) {
    const tab = PLAN_TABS_CALM.some(t => t[0] === mode) ? mode : 'try'
    const ctx = FinanceIntelligence.buildContext(S)
    const body = tab === 'try' ? planTryCalm() : tab === 'compare' ? planCompareCalm(ctx) : tab === 'decision' ? planDecisionCalm(ctx) : planGoalsCalm(ctx)
    App.openSubScreen(`${finHeadCalm('ลองและเทียบแผน')}
      <div class="sub-scroll fin-calm scn-calm">
        <div class="cm-seg scn-tabs" role="group" aria-label="มุมมอง">${PLAN_TABS_CALM.map(([key, label]) => `<button type="button" aria-pressed="${key === tab}" onclick="App.openPlanningLab('${key}', false)">${label}</button>`).join('')}</div>
        ${body}
      </div>`, { animate })
    if (tab === 'try') App.renderScenarioPreview()
  }

  function renderScenarioPreviewCalm(box, ctx, sim) {
    const I = window.MTIcons
    const vals = ['income', 'expense', 'oneoff', 'savings'].map(k => readNumberInput(`scenario-${k}`, 0))
    document.querySelectorAll('.scn-calm .scn-preset').forEach(b => {
      const preset = SCN_PRESETS_CALM.find(p => p[0] === b.dataset.preset)
      b.setAttribute('aria-pressed', String(!!preset && preset[4].every((v, i) => v === vals[i])))
    })
    const end = Number(sim.monthEndCash || 0)
    const [, , tone] = RISK_CALM[sim.risk] || RISK_CALM.low
    const verdict = sim.risk === 'high' ? 'แผนนี้เสี่ยงเกินไปสำหรับเดือนนี้' : sim.risk === 'medium' ? 'ทำได้ แต่เงินสำรองปลายเดือนจะบางลง' : 'แผนนี้ยังปลอดภัย'
    const banner = `<div class="cm-banner ${{ ok: 'ok', warn: '', over: 'error' }[tone]} scn-verdict">${I.glyph(sim.risk === 'low' ? 'check' : 'warn', 18)}<span>${verdict} · สิ้นเดือน${end < 0 ? 'ติดลบ' : 'เหลือ'} ${moneyC(end)}</span></div>`
    const stats = `<div class="cm-stats fin-stats scn-stats">
        <div class="cm-stat"><span class="cm-stat-label">รายรับ</span><b class="cm-stat-value">${moneyC(sim.projectedIncome)}</b></div>
        <div class="cm-stat"><span class="cm-stat-label">รายจ่าย</span><b class="cm-stat-value">${moneyC(sim.projectedExpense)}</b></div>
        <div class="cm-stat"><span class="cm-stat-label">อัตราออม</span><b class="cm-stat-value">${sim.savingsRate === null ? '—' : `${sim.savingsRate.toFixed(1)}%`}</b></div>
      </div>`
    if (box.dataset.calm !== 'scenario') { box.innerHTML = banner + stats; return }
    const base = Number(FinanceIntelligence.runScenario(ctx, {}).monthEndCash || 0)
    const avg = Number(ctx.avgExpense || 0)
    const months = n => (Math.max(0, n) / avg).toFixed(1)
    const hero = avg > 0
      ? `<span class="cm-caption">เงินสิ้นเดือนพอใช้</span><div class="cm-hero">${months(end)} เดือน</div><p class="cm-caption">จาก ${months(base)} เดือนถ้าไม่มีอะไรเปลี่ยน · คิดจากรายจ่ายเฉลี่ย ${moneyC(avg)}/เดือน</p>`
      : `<span class="cm-caption">เงินสิ้นเดือน</span><div class="cm-hero">${signedC(end)}</div><p class="cm-caption">จาก ${signedC(base)} ถ้าไม่มีอะไรเปลี่ยน</p>`
    const max = Math.max(1, Math.abs(base), Math.abs(end))
    const bar = (label, n, cls) => `<div class="scn-bar ${cls}"><span>${label}</span><div class="scn-bar-track"><i style="--v:${(Math.max(0, n) / max * 100).toFixed(1)}%"></i></div><b class="cm-num${n < 0 ? ' cm-out' : ''}">${signedC(n)}</b></div>`
    box.innerHTML = `<section class="fin-hero">${hero}</section>
      <div class="cm-card scn-bars" role="img" aria-label="เงินสิ้นเดือน ถ้าไม่เปลี่ยน ${esc(signedC(base))} แผนนี้ ${esc(signedC(end))}">${bar('ถ้าไม่เปลี่ยน', base, 'is-base')}${bar('แผนนี้', end, `is-plan ${tone}`)}</div>
      ${banner}${stats}`
  }

  App.openSharedFinanceDashboard = function() {
    return App.ensureFeatureAndCall('advanced', '_openSharedFinanceDashboardCalm')
  }

  App.saveLifePlan = function() {
    const title = document.getElementById('life-title')?.value?.trim()
    const targetAmount = readNumberInput('life-target')
    if (!title) return App._showFieldError('life-title', 'ใส่ชื่อแผน')
    if (!(targetAmount > 0)) return App._showFieldError('life-target', 'ใส่ยอดที่ต้องใช้')
    // Editing keeps the plan's id, createdAt, priority and linked goal.
    const id = document.getElementById('life-id')?.value || ''
    const existing = id ? FinanceIntelligence.loadLifePlans().find(p => p.id === id) : null
    FinanceIntelligence.saveLifePlan({
      ...(existing || {}),
      title,
      type:document.getElementById('life-type')?.value || 'other',
      targetAmount,
      currentAmount:readNumberInput('life-current'),
      targetDate:document.getElementById('life-date')?.value || '',
    })
    App.closeDynamicSheet?.('life-plan-sheet')
    App.openLifePlanning(false)
    toast(existing ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มแผนแล้ว')
  }

  App.deleteLifePlan = function(id) {
    FinanceIntelligence.deleteLifePlan(id)
    App.openLifePlanning(false)
    toast('ลบแผนแล้ว')
  }

  App.renderScenarioPreview = function() {
    const ctx = FinanceIntelligence.buildContext(S)
    const sim = FinanceIntelligence.runScenario(ctx, {
      incomeDelta:readNumberInput('scenario-income'),
      expenseDelta:readNumberInput('scenario-expense'),
      oneOffExpense:readNumberInput('scenario-oneoff'),
      savingsDelta:readNumberInput('scenario-savings'),
    })
    const box = document.getElementById('scenario-preview')
    if (!box) return
    if (box.dataset.calm) return renderScenarioPreviewCalm(box, ctx, sim)
    const verdict = sim.risk === 'high'
      ? 'แผนนี้เสี่ยงเกินไปสำหรับเงินเดือนนี้'
      : sim.risk === 'medium'
        ? 'แผนนี้ยังพอทำได้ แต่เงินสำรองปลายเดือนจะบางลง'
        : 'แผนนี้ยังอยู่ในระดับปลอดภัย'
    box.innerHTML = `
      <div class="finance-refresh-soft">
        <div style="font-weight:700;margin-bottom:8px">${esc(verdict)}</div>
        ${App._financeRing(Math.max(0, sim.monthEndCash), Math.max(1, sim.projectedIncome), 'buffer', `สิ้นเดือน ${sim.monthEndCash>=0?fmt(sim.monthEndCash):'-'+fmt(Math.abs(sim.monthEndCash))}`, sim.risk === 'high' ? 'var(--expense)' : sim.risk === 'medium' ? '#D97706' : 'var(--income)')}
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:10px;margin-top:10px">
          ${App._financeMiniStat('รายรับ', fmt(sim.projectedIncome), 'var(--income)')}
          ${App._financeMiniStat('รายจ่าย', fmt(sim.projectedExpense), 'var(--expense)')}
        </div>
        ${App._financeMeter(Math.max(0, sim.monthEndCash), Math.max(1, sim.projectedIncome), sim.risk === 'high' ? 'var(--expense)' : sim.risk === 'medium' ? '#D97706' : 'var(--income)')}
        <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-top:8px"><span>สิ้นเดือน ${sim.monthEndCash>=0?fmt(sim.monthEndCash):'-'+fmt(Math.abs(sim.monthEndCash))}</span><span>ออม ${sim.savingsRate===null?'N/A':sim.savingsRate.toFixed(1)+'%'}</span></div>
      </div>`
  }

  App.applyScenarioPreset = function(type) {
    const vals = {
      save:{ income:0, expense:0, oneoff:0, savings:5000 },
      income:{ income:10000, expense:0, oneoff:0, savings:0 },
      purchase:{ income:0, expense:0, oneoff:30000, savings:0 },
    }[type]
    if (!vals) return
    const map = { 'scenario-income':vals.income, 'scenario-expense':vals.expense, 'scenario-oneoff':vals.oneoff, 'scenario-savings':vals.savings }
    Object.entries(map).forEach(([id, value]) => { const el = document.getElementById(id); if (el) el.value = value })
    App.renderScenarioPreview()
    formatNumberInputsIn(document.getElementById('sub-screen') || document)
  }

  App.openFinanceActionPreview = function(actionId) {
    const ctx = FinanceIntelligence.buildContext(S)
    const action = FinanceIntelligence.actionProposals(ctx).find(a => a.id === actionId)
    if (!action) return
    return openFinanceActionPreviewCalm(action)
  }

  // A recurring row needs a wallet, category and due date like one made in the
  // form; take them from the latest expense at the same merchant.
  function financeRecurringFromMerchant(payload = {}) {
    const name = String(payload.merchant || '').trim()
    const key = name.toLowerCase()
    const last = (S.transactions || [])
      .filter(t => t.type === 'expense' && t.walletId && t.categoryId && String(t.merchant || '').trim().toLowerCase() === key)
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0]
    if (!name || !last) return null
    const cat = (S.categories?.expense || []).find(c => c.id === last.categoryId)
    const day = Math.max(1, Math.min(31, Number(String(last.date || '').slice(8, 10)) || 1))
    const t = new Date()
    let y = t.getFullYear()
    let m = t.getMonth() + (day <= t.getDate() ? 1 : 0)
    if (m > 11) { m = 0; y += 1 }
    const dd = Math.min(day, new Date(y, m + 1, 0).getDate())
    return {
      id: `rec-${Date.now().toString(36)}`,
      name, merchant: name, type: 'expense',
      amount: Number(payload.amount || 0), everyDays: 30,
      categoryId: last.categoryId, categoryName: cat?.label, icon: cat?.icon, color: cat?.color,
      walletId: last.walletId,
      nextDueDate: `${y}-${String(m + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`,
      paused: false, recurrenceType: 'monthly', recurringDayOfMonth: day,
    }
  }

  // opts.stay (the Ask approval card): do it without leaving the chat and
  // report what happened: 'goal' | 'recurring' | 'form' (the form opened) | false.
  App.applyFinanceAction = function(actionId, opts = {}) {
    const ctx = FinanceIntelligence.buildContext(S)
    const action = FinanceIntelligence.actionProposals(ctx).find(a => a.id === actionId)
    if (!action) return false
    App.closeDynamicSheet?.('fin-action-sheet')
    if (action.type === 'create_goal') {
      S.goals ||= []
      S.goals.unshift({
        id: `goal-${Date.now().toString(36)}`,
        name: 'เงินสำรองฉุกเฉิน',
        targetAmount: Number(action.payload.targetAmount || 0),
        currentAmount: 0,
        monthlyContribution: 0,
        status: 'active',
      })
      persist('finance-action')
      FinanceIntelligence.recordRecommendationOutcome(action.id, 'goal_created', { goalId:S.goals[0].id })
      FinanceIntelligence.recordActionLog({ type:'create_goal', title:action.title, payload:{ goalId:S.goals[0].id } })
      if (opts.stay) return 'goal'
      toast('สร้างเป้าหมายเงินสำรองแล้ว', 'success')
      App.openGoalsScreen?.()
      return 'goal'
    }
    if (action.type === 'create_recurring') {
      const rec = financeRecurringFromMerchant(action.payload)
      if (!rec) {
        // No earlier expense to copy the wallet and category from: finish it in the form.
        App.openRecurringForm?.()
        const nameEl = document.getElementById('rec-name')
        const amountEl = document.getElementById('rec-amount')
        if (nameEl) nameEl.value = action.payload.merchant || ''
        if (amountEl) amountEl.value = Math.round(Number(action.payload.amount || 0)) || ''
        toast('เลือกกระเป๋าและหมวดหมู่ แล้วกดบันทึก')
        return 'form'
      }
      S.recurring ||= []
      S.recurring.unshift(rec)
      persist('finance-action')
      FinanceIntelligence.recordRecommendationOutcome(action.id, 'recurring_created', { recurringId:rec.id })
      FinanceIntelligence.recordActionLog({ type:'create_recurring', title:action.title, payload:{ recurringId:rec.id } })
      if (opts.stay) return 'recurring'
      toast('เพิ่มรายการประจำแล้ว', 'success')
      App.openRecurringScreen?.()
      return 'recurring'
    }
    return false
  }

  App.saveFinanceCoachProfile = function() {
    const existing = FinanceIntelligence.loadProfile()
    FinanceIntelligence.saveProfile({
      primaryFocus: document.getElementById('coach-focus')?.value || 'resilience',
      preferredSavingsRate: existing.preferredSavingsRate ?? 20,
      coachingStyle: document.getElementById('coach-style')?.value || 'balanced',
    })
    toast('บันทึกสไตล์ผู้ช่วยแล้ว', 'success')
    App.closeSubScreen()
  }

  App.prefillFinancialMemory = function(title, type, direction) {
    const titleEl = document.getElementById('financial-memory-title')
    const typeEl = document.getElementById('financial-memory-type')
    const dirEl = document.getElementById('financial-memory-direction')
    if (titleEl) titleEl.value = title
    if (typeEl) typeEl.value = type
    if (dirEl) dirEl.value = direction
  }

  // These screens need finance_intelligence.js and ask_my_money_core.js. When the
  // first visit loses one of them on the way, say so and offer a reload.
  ;['openFinanceSummary', 'openCoachingHub', 'openFinancialMemory', 'openAskMyMoney', 'openFeatureHistory', 'openLifePlanning', 'openPlanningLab', 'openFinanceActionPreview'].forEach(name => {
    const open = App[name]
    App[name] = function(...args) {
      if (typeof FinanceIntelligence !== 'undefined' && typeof AskMyMoneyCore !== 'undefined') return open.apply(this, args)
      toast('แอปโหลดมาไม่ครบ ต้องโหลดใหม่ก่อนเปิดหน้านี้', 'error', { action: { label: 'โหลดใหม่', run: () => location.reload() } })
    }
  })

  function financeMark(name, extra = {}) {
    try { window.MTBoot?.mark?.(`financeApp.${name}`, extra) } catch (_) {}
  }

  function runWhenIdle(callback, timeout = 5000) {
    if (typeof requestIdleCallback === 'function') return requestIdleCallback(callback, { timeout })
    return setTimeout(callback, Math.min(timeout, 1500))
  }

  function currentFinanceMonth() {
    return now()
  }

  let financeDataRevision = 0
  let financeRebuildGeneration = 0
  let financeBriefGeneration = 0

  function mergeFinanceRebuildOptions(previous, next) {
    return {
      ...previous, ...next,
      force: Boolean(previous?.force || next?.force),
      forceFull: Boolean(previous?.forceFull || next?.forceFull),
      months: [...new Set([...(previous?.months || []), ...(next?.months || [])])],
    }
  }

  App.rebuildFinanceFeaturesIfNeeded = async function(opts = {}) {
    if (window.MT_DEBUG_FLAGS?.noFinanceRebuild) {
      financeMark('rebuild.skip', { reason: 'flag' })
      return []
    }
    const force = Boolean(opts.force)
    const months = Array.isArray(opts.months) ? opts.months : []
    const started = performance.now()
    const revision = financeDataRevision
    const generation = ++financeRebuildGeneration
    const month = currentFinanceMonth()
    const shouldCancel = () => revision !== financeDataRevision || generation !== financeRebuildGeneration
      || document.visibilityState !== 'visible' || month !== currentFinanceMonth()
    App._financeActiveRebuild = opts
    try {
      if (shouldCancel()) return []
      const rows = await FinanceIntelligence.rebuildFeatureStoreIncrementalAsync(S, {
        force, forceFull: Boolean(opts.forceFull), months, monthsBack: 12, shouldCancel,
      })
      if (shouldCancel()) return []
      // An initial history request can be superseded by a commit or suspended
      // while hidden. Its replacement must finish the same visible screen.
      const history = document.getElementById('finance-feature-history')
      if (history?.getAttribute?.('aria-busy') === 'true') App._renderFeatureHistory?.({ rows }, false)
      financeMark('rebuild.done', { reason: opts.reason || '', rows: rows?.length || 0, duration: Math.round((performance.now() - started) * 10) / 10 })
      return rows
    } catch (err) {
      if (err?.name === 'AbortError') {
        financeMark('rebuild.cancel', { reason: opts.reason || '' })
        return []
      }
      financeMark('rebuild.error', { message: err?.message || String(err || '') })
      const history = document.getElementById('finance-feature-history')
      if (!shouldCancel() && history?.getAttribute?.('aria-busy') === 'true') {
        App._renderFeatureHistory?.(FinanceIntelligence.loadFeatureStore(), false)
      }
      return []
    } finally {
      if (generation === financeRebuildGeneration) App._financeActiveRebuild = null
    }
  }

  App.scheduleFinanceFeatureRebuild = function(opts = {}) {
    // A save can edit an existing row without changing transaction count.
    financeDataRevision += 1
    financeRebuildGeneration += 1
    financeBriefGeneration += 1
    App._financeBriefCache = null
    const isDataChange = opts.reason && opts.reason !== 'boot' && opts.reason !== 'resume'
    const requested = {
      ...opts,
      force: Boolean(opts.force || isDataChange),
      months: opts.months || (isDataChange ? Calc.getMonths?.(12) || [] : []),
    }
    App._financePendingRebuild = mergeFinanceRebuildOptions(
      mergeFinanceRebuildOptions(App._financePendingRebuild, App._financeActiveRebuild), requested,
    )
    App._financeActiveRebuild = null
    if (window.MT_DEBUG_FLAGS?.noFinanceRebuild) {
      financeMark('rebuild.schedule.skip', { reason: 'flag' })
      return
    }
    clearTimeout(App._financeFeatureRebuildTimer)
    const generation = financeRebuildGeneration
    const delay = Number(opts.delayMs ?? (opts.reason === 'boot' ? 7000 : 1200))
    financeMark('rebuild.schedule', { reason: opts.reason || '', delay })
    App._financeFeatureRebuildTimer = setTimeout(() => {
      if (generation !== financeRebuildGeneration) return
      if (document.visibilityState !== 'visible') {
        financeMark('rebuild.skip', { reason: 'hidden' })
        return
      }
      runWhenIdle(() => {
        if (generation !== financeRebuildGeneration || document.visibilityState !== 'visible') return
        const pending = App._financePendingRebuild
        App._financePendingRebuild = null
        App.rebuildFinanceFeaturesIfNeeded(pending || requested)
      }, 8000)
    }, delay)
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') {
      financeRebuildGeneration += 1
      financeBriefGeneration += 1
      if (App._financeActiveRebuild) {
        App._financePendingRebuild = mergeFinanceRebuildOptions(App._financePendingRebuild, App._financeActiveRebuild)
        App._financeActiveRebuild = null
      }
      return
    }
    if (App._financePendingRebuild) App.scheduleFinanceFeatureRebuild({ reason:'resume', delayMs:0 })
    if (document.getElementById('finance-summary-row')) App.scheduleFinanceBriefRefresh('resume')
  }, { passive:true })

  async function computeFinanceBriefCached(shouldCancel) {
    const started = performance.now()
    const ctx = await FinanceIntelligence.buildContextAsync(S, { shouldCancel })
    if (shouldCancel()) return null
    const brief = FinanceIntelligence.proactiveBrief(ctx)
    if (shouldCancel()) return null
    App._financeBriefCache = {
      month: currentFinanceMonth(),
      revision: financeDataRevision,
      sourceSize: (S.transactions || []).length,
      brief,
      at: Date.now(),
    }
    financeMark('brief.done', { alerts: brief.alerts?.length || 0, duration: Math.round((performance.now() - started) * 10) / 10 })
    return brief
  }

  App.getCachedFinanceBrief = function() {
    const cache = App._financeBriefCache
    if (cache && cache.revision === financeDataRevision && cache.month === currentFinanceMonth() && cache.sourceSize === (S.transactions || []).length) return cache.brief
    return null
  }

  App.scheduleFinanceBriefRefresh = function(reason = 'more-render') {
    clearTimeout(App._financeBriefTimer)
    const generation = ++financeBriefGeneration
    const revision = financeDataRevision
    const month = currentFinanceMonth()
    const shouldCancel = () => generation !== financeBriefGeneration || revision !== financeDataRevision
      || document.visibilityState !== 'visible' || month !== currentFinanceMonth()
    financeMark('brief.schedule', { reason })
    App._financeBriefTimer = setTimeout(() => {
      if (shouldCancel()) return financeMark('brief.skip', { reason: 'cancelled' })
      runWhenIdle(async () => {
        if (shouldCancel()) return
        let brief
        try {
          brief = await computeFinanceBriefCached(shouldCancel)
        } catch (err) {
          if (err?.name !== 'AbortError') financeMark('brief.error', { message:err?.message || String(err) })
          return
        }
        if (!brief || shouldCancel()) return
        const row = document.getElementById('finance-summary-row')
        if (!row) return
        // Legacy row: .s-value + div inside .s-label; Calm Minimal row: .cm-row-value + .cm-row-sub.
        const value = row.querySelector('.s-value, .cm-row-value')
        if (value) value.textContent = brief.alerts?.length ? `${brief.alerts.length} เรื่อง` : ''
        const desc = row.querySelector('.cm-row-sub') || row.querySelector('.s-label')?.querySelector('div')
        if (desc) desc.textContent = brief.headline || 'พร้อมดูภาพรวม'
      }, 5000)
    }, 900)
  }

  App.saveFinancialMemory = function() {
    const title = document.getElementById('financial-memory-title')?.value?.trim()
    const note = document.getElementById('financial-memory-note')?.value?.trim()
    if (!title) {
      App._showFieldError?.('financial-memory-title', 'กรุณาบอกชื่อเหตุการณ์')
      return
    }
    const categoryId = document.getElementById('financial-memory-category')?.value || ''
    const id = document.getElementById('financial-memory-id')?.value || ''
    const existing = id ? FinanceIntelligence.memoryById(id) : null
    const entry = {
      title,
      note,
      type: document.getElementById('financial-memory-type')?.value || 'general',
      // The blur formatter adds thousands commas, so read through readNumberInput.
      amount: readNumberInput('financial-memory-amount', 0),
      direction: document.getElementById('financial-memory-direction')?.value || 'expense',
      categoryIds: categoryId ? [categoryId] : [],
      excludeFromBaseline: !!document.getElementById('financial-memory-exclude')?.checked,
    }
    const month = existing?.month || now()
    if (existing) FinanceIntelligence.updateMemory(id, entry)
    else FinanceIntelligence.remember({ ...entry, month })
    App.scheduleFinanceFeatureRebuild({ reason: 'memory-save', force: true, months: [month] })
    App.closeDynamicSheet?.('fin-memory-sheet')
    App.openFinancialMemory(false)
    toast(existing ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มเหตุการณ์แล้ว', 'success')
  }

  App.deleteFinancialMemory = function(id) {
    const month = FinanceIntelligence.memoryById(id)?.month || currentFinanceMonth()
    FinanceIntelligence.deleteMemory(id)
    App.scheduleFinanceFeatureRebuild({ reason: 'memory-delete', force: true, months: [month] })
    App.openFinancialMemory(false)
  }

  App.recordRecommendationFeedback = function(id, rating) {
    if (rating === 'not_relevant' || rating === 'already_knew') return App.openRecommendationFeedbackReason(id, rating)
    FinanceIntelligence.recommendationFeedback(id, rating, { source:'ask_my_money' })
    toast(rating === 'acted' ? 'บันทึกว่าทำแล้ว' : rating === 'helpful' ? 'ขอบคุณที่บอกนะ' : 'รับทราบแล้ว', 'success')
  }

  App.undoFinanceAction = function(logId, reopen = 'log') {
    const row = FinanceIntelligence.loadActionLog().find(r => r.id === logId)
    if (!row || row.undoneAt) return
    if (row.type === 'create_goal') S.goals = (S.goals || []).filter(g => g.id !== row.payload.goalId)
    if (row.type === 'create_recurring') S.recurring = (S.recurring || []).filter(r => r.id !== row.payload.recurringId)
    FinanceIntelligence.markActionUndone(logId)
    persist('finance-action-undo')
    toast('ย้อนกลับรายการแล้ว', 'success')
    if (reopen === 'hub') return App.openCoachingHub(false)
    App.openActionAuditLog(false)
  }

  MTScreenHooks.register('reports', 'finance.category-forecast', function () {
    if (S.rptView !== 'expense') return
    // Only the current month has a forecast (P2-11).
    if (S.rptMonth && typeof getTHISMONTH === 'function' && S.rptMonth !== getTHISMONTH()) return
    const content = document.getElementById('reports-content')
    if (!content || content.querySelector('.mt-category-forecast-card')) return
    const forecast = FinanceIntelligence.forecasts(FinanceIntelligence.buildContext(S))
    content.insertAdjacentHTML('beforeend', `<div class="card card-pad mt-category-forecast-card" style="margin-bottom:12px">
      <div class="report-category-title">คาดการณ์รายจ่ายตามหมวด</div>
      ${forecast.categories.slice(0,5).map(c => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border)">
        <span>${esc(c.label)}</span>
        <span>${fmt(c.projected)}${c.accuracy?.mape !== null ? ` · error ${(c.accuracy.mape*100).toFixed(0)}%` : ''}</span>
      </div>`).join('') || '<div class="list-item-sub">ยังไม่มีข้อมูลคาดการณ์</div>'}
    </div>`)
  }, { priority: 40 })

  App.scheduleFinanceFeatureRebuild?.({ reason: 'boot' })

  getStateCommit()?.addAfterCommit((_state, context) => {
    App.scheduleFinanceFeatureRebuild?.({ reason: context.reason || 'saveAll' })
  })
})()

