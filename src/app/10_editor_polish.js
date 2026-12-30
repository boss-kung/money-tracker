/* ============================================================
   Add-tx interaction + editor polish
   Number formatting, wallet editor stacking, budget tabs, color pickers
   ============================================================ */
;(function(){
  const esc = MTSafeRender.escapeHtml
  const fmt = n => moneyFmt(Number(n) || 0)

  // ── Calm Minimal budget (atlas "ตั้งงบประมาณ") ────────────────────
  // Totals (budget per month, used this month), then one row per category:
  // tile · name · used (or over budget), and the limit field on the right.
  // Same field ids, so App.saveBudgets is unchanged. Values typed on one tab
  // are kept when switching tabs and saved together.
  const BUDGET_TH_MONTH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']

  function budgetFieldValues(kind) {
    const values = {}
    ;(S.categories[kind] || []).forEach(cat => {
      const el = document.getElementById(`budget-${kind}-${cat.id}`)
      if (el) values[cat.id] = stripNumberCommas(el.value)
    })
    return values
  }

  // Applies one tab's values the way App.saveBudgets does (0 or empty removes).
  function applyBudgetValues(kind, values) {
    const key = kind === 'income' ? 'incomeBudgets' : 'budgets'
    S[key] ||= []
    Object.entries(values || {}).forEach(([categoryId, raw]) => {
      const val = Math.max(0, parseFloat(stripNumberCommas(raw)) || 0)
      const idx = S[key].findIndex(b => b.categoryId === categoryId)
      if (val > 0) {
        if (idx >= 0) S[key][idx].monthlyLimit = val
        else S[key].push({ categoryId, monthlyLimit: val })
      } else if (idx >= 0) {
        S[key].splice(idx, 1)
      }
    })
  }

  App._budgetCalmSwitch = function(kind) {
    const active = S.budgetTab === 'income' ? 'income' : 'expense'
    S._budgetDraft ||= {}
    S._budgetDraft[active] = budgetFieldValues(active)
    App.openBudgetScreen(kind, false)
  }

  // A budget is never negative: "-500" would lower the total.
  const budgetNum = raw => Math.max(0, parseFloat(stripNumberCommas(raw)) || 0)

  // Live: total, and each row's meter and over-budget line while typing.
  App._budgetCalmTotal = function(input) {
    const active = S.budgetTab === 'income' ? 'income' : 'expense'
    const sums = budgetSums([...document.querySelectorAll('.budget-calm-row')].map(r => ({ spent: Number(r.dataset.spent || 0), limit: budgetNum(r.querySelector('input')?.value) })))
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text }
    set('budget-calm-total', fmt(sums.total))
    set('budget-calm-used', fmt(sums.used))
    set('budget-calm-outside', budgetOutsideText(active === 'income', sums.outside))
    const row = input?.closest?.('.budget-calm-row')
    if (!row) return
    const spent = Number(row.dataset.spent || 0)
    const limit = budgetNum(input.value)
    const sub = row.querySelector('.cm-row-sub')
    if (sub) sub.innerHTML = budgetRowSub(active === 'income', spent, limit)
    const meter = row.querySelector('.cm-meter')
    if (meter) {
      const m = budgetMeter(active === 'income', spent, limit)
      meter.className = `cm-meter budget-calm-meter ${m.tone}`
      meter.hidden = !limit
      meter.setAttribute('aria-valuenow', String(Math.round(m.pct)))
      meter.querySelector('i')?.style.setProperty('--v', `${m.pct}%`)
    }
  }
  // The header compares like with like: only categories that have a budget count
  // as used. Spending in the others is named on its own line.
  function budgetSums(rows) {
    const cents = n => Math.round(n * 100) / 100
    return {
      total: cents(rows.reduce((sum, r) => sum + r.limit, 0)),
      used: cents(rows.reduce((sum, r) => sum + (r.limit > 0 ? r.spent : 0), 0)),
      outside: cents(rows.reduce((sum, r) => sum + (r.limit > 0 ? 0 : r.spent), 0)),
    }
  }
  const budgetOutsideText = (income, outside) => outside > 0 ? ` · หมวดที่ไม่มี${income ? 'เป้า' : 'งบ'} ${income ? 'รับ' : 'ใช้'} ${fmt(outside)}` : ''
  function budgetRowSub(income, spent, limit) {
    if (!income && limit > 0 && spent > limit) return `<span class="cm-out">เกินงบ ${fmt(spent - limit)}</span>`
    return `${income ? 'รับแล้ว' : 'ใช้แล้ว'} ${fmt(spent)}${limit > 0 ? ` จาก ${fmt(limit)}` : ''}`
  }
  function budgetMeter(income, spent, limit) {
    const pct = limit > 0 ? Math.min(100, spent / limit * 100) : 0
    const tone = income ? 'ok' : (limit > 0 && spent > limit ? 'over' : pct >= 80 ? 'warn' : 'ok')
    return { pct: Math.round(pct * 10) / 10, tone }
  }

  App._saveBudgetsCalm = function(kind) {
    const active = kind === 'income' ? 'income' : 'expense'
    const other = active === 'income' ? 'expense' : 'income'
    if (S._budgetDraft?.[other]) applyBudgetValues(other, S._budgetDraft[other])
    S._budgetDraft = null
    App.saveBudgets(active)
  }

  function openBudgetScreenCalm(active, rows, animate) {
    const I = window.MTIcons
    if (animate) S._budgetDraft = null
    const draft = S._budgetDraft?.[active] || null
    const income = active === 'income'
    const month = BUDGET_TH_MONTH[Number(getTHISMONTH().slice(5, 7)) - 1] || ''
    const valueOf = r => draft && r.cat.id in draft ? draft[r.cat.id] : (r.limit || '')
    const { total, used, outside } = budgetSums(rows.map(r => ({ spent: Number(r.spent) || 0, limit: budgetNum(valueOf(r)) })))
    const row = r => {
      const limit = budgetNum(valueOf(r))
      const m = budgetMeter(income, r.spent, limit)
      return `<div class="cm-row budget-calm-row" data-spent="${Number(r.spent) || 0}">
        ${I.tile(I.iconFor(r.cat, 'other'))}
        <div class="cm-row-main"><div class="cm-row-title" id="budget-label-${esc(r.cat.id)}">${esc(r.cat.label || '')}</div><div class="cm-row-sub">${budgetRowSub(income, r.spent, limit)}</div>
          <div class="cm-meter budget-calm-meter ${m.tone}" role="progressbar" aria-labelledby="budget-label-${esc(r.cat.id)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(m.pct)}"${limit ? '' : ' hidden'}><i style="--v:${m.pct}%"></i></div></div>
        <input class="form-input budget-calm-input" type="number" inputmode="decimal" min="0" id="budget-${active}-${esc(r.cat.id)}" value="${esc(valueOf(r))}" placeholder="0" aria-labelledby="budget-label-${esc(r.cat.id)}" oninput="App._budgetCalmTotal(this)">
      </div>`
    }
    const body = rows.length
      ? `<section class="budget-calm-stats" aria-label="สรุปงบ">
          <div><span class="cm-caption">${income ? 'เป้ารายรับ/เดือน' : 'งบรวม/เดือน'}</span><b class="cm-num" id="budget-calm-total">${fmt(total)}</b></div>
          <div><span class="cm-caption">${income ? 'รับแล้ว' : 'ใช้แล้ว'} ${esc(month)}</span><b class="cm-num" id="budget-calm-used">${fmt(used)}</b></div>
        </section>
        <p class="cm-caption budget-calm-hint">ใส่ 0 = ไม่กำหนด${income ? 'เป้า' : 'งบ'}<span id="budget-calm-outside">${budgetOutsideText(income, outside)}</span></p>
        <div class="cm-card budget-calm-list">${rows.map(row).join('')}</div>`
      : `<div class="cm-empty">${I.tile('budget', { size: 'xl' })}<b>ยังไม่มีหมวด${income ? 'รายรับ' : 'รายจ่าย'}</b><p>เพิ่มหมวดก่อน แล้วกลับมาตั้ง${income ? 'เป้า' : 'งบ'}รายเดือน</p><button type="button" class="cm-btn sm" onclick="App.openCategoryScreen('${active}')">จัดการหมวดหมู่</button></div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>ตั้งงบประมาณ</h2>
        ${rows.length ? `<button type="button" class="cm-btn sm" onclick="App._saveBudgetsCalm('${active}')">บันทึก</button>` : ''}
      </div>
      <div class="sub-scroll budget-calm">
        <div class="cm-seg budget-calm-seg" role="group" aria-label="ประเภทงบ">
          <button type="button" aria-pressed="${!income}" onclick="App._budgetCalmSwitch('expense')">รายจ่าย</button>
          <button type="button" aria-pressed="${income}" onclick="App._budgetCalmSwitch('income')">รายรับ</button>
        </div>
        ${body}
      </div>`, { animate })
  }

  // Budget screen with separate income/expense tabs.
  App.openBudgetScreen = function(kind = S.budgetTab || 'expense', animate = true) {
    S.budgetTab = kind === 'income' ? 'income' : 'expense'
    const active = S.budgetTab
    const listKey = active === 'income' ? 'incomeBudgets' : 'budgets'
    S[listKey] ||= []
    // Hidden categories take no new budget; their saved limit is kept as is.
    const cats = (S.categories[active] || []).filter(cat => !cat.archived)
    const posted = (S.transactions || []).filter(t => (typeof Calc.isPostedTx === 'function' ? Calc.isPostedTx(t) : App._isPostedTx?.(t) !== false))
    const currentMonth = getTHISMONTH()
    const rows = cats.map(cat => {
      const b = S[listKey].find(x => x.categoryId === cat.id)
      const spent = posted
        .filter(t => (t.date || '').startsWith(currentMonth) && t.type === active && t.categoryId === cat.id)
        .filter(t => active !== 'income' || !(Calc.isNonIncomeTx?.(t) || App.isReimbursementTx?.(t)))
        .reduce((sum, t) => sum + (active === 'expense' ? Number(Calc.getExpenseLedgerAmount?.(t) ?? t.ledgerAmount ?? t.amount ?? 0) : Number(t.amount || 0)), 0)
      return { cat, limit: b?.monthlyLimit || 0, spent }
    })
    return openBudgetScreenCalm(active, rows, animate)
  }

  App.saveBudgets = function(kind = S.budgetTab || 'expense') {
    const active = kind === 'income' ? 'income' : 'expense'
    const key = active === 'income' ? 'incomeBudgets' : 'budgets'
    S[key] ||= []
    ;(S.categories[active] || []).forEach(cat => {
      const field = document.getElementById(`budget-${active}-${cat.id}`)
      if (!field) return // not on screen (hidden category): leave its budget alone
      const val = budgetNum(field.value)
      const idx = S[key].findIndex(b => b.categoryId === cat.id)
      if (val > 0) {
        if (idx >= 0) S[key][idx].monthlyLimit = val
        else S[key].push({ categoryId: cat.id, monthlyLimit: val })
      } else if (idx >= 0) {
        S[key].splice(idx, 1)
      }
    })
    persist()
    App.closeSubScreen()
    // Home, Reports and More all show budgets: repaint the page underneath.
    try { App.render?.() } catch (_) {}
    toast(`บันทึกงบ${active === 'income' ? 'รายรับ' : 'รายจ่าย'}แล้ว`, 'success')
  }

})();

