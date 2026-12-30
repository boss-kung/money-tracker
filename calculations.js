const Calc = {
  // Monetary values are persisted as decimal numbers for backwards
  // compatibility, but every aggregate is normalized through integer satang.
  // This prevents binary floating point drift (for example 0.1 + 0.2).
  toMoneyCents(value) {
    const number = Number(value)
    if (!Number.isFinite(number)) return null
    const cents = Math.round(number * 100)
    return Number.isSafeInteger(cents) ? cents : null
  },

  fromMoneyCents(cents) {
    return Number.isSafeInteger(Number(cents)) ? Number(cents) / 100 : 0
  },

  isSafeMoneyAmount(value) {
    return Calc.toMoneyCents(value) !== null
  },

  roundMoney(value) {
    const cents = Calc.toMoneyCents(value)
    return cents === null ? 0 : Calc.fromMoneyCents(cents)
  },

  sumMoney(values) {
    let cents = 0
    for (const value of values || []) {
      const next = Calc.toMoneyCents(value)
      if (next === null || !Number.isSafeInteger(cents + next)) return 0
      cents += next
    }
    return Calc.fromMoneyCents(cents)
  },

  // ── Formatting ──────────────────────────────────────────────
  fmt(n) {
    const val = Math.abs(Number(n) || 0)
    const isWhole = val === Math.floor(val)
    return '฿' + val.toLocaleString('en-US', { minimumFractionDigits: isWhole ? 0 : 2, maximumFractionDigits: 2 })
  },

  fmtNum(n) {
    const val = Math.abs(Number(n) || 0)
    const isWhole = val === Math.floor(val)
    return val.toLocaleString('en-US', { minimumFractionDigits: isWhole ? 0 : 2, maximumFractionDigits: 2 })
  },

  fmtSigned(n, type) {
    if (type === 'income')     return '+' + Calc.fmt(n)
    if (type === 'expense')    return '\u2212' + Calc.fmt(n)
    if (type === 'cc_payment') return '\u2212' + Calc.fmt(n)
    return Calc.fmt(n)
  },

  monthLabel(ym) {
    if (!ym) return ''
    const [y, m] = ym.split('-').map(Number)
    const names = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
    return `${names[m - 1]} ${y + 543}`
  },

  labelDate(dateStr) {
    if (!dateStr) return ''
    const today = (typeof getTODAY === 'function') ? getTODAY() : Calc.todayLocalISO()
    const [ty, tm, td] = String(today).split('-').map(Number)
    const yesterday = new Date(ty, tm - 1, td - 1)
    const yStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth()+1).padStart(2,'0')}-${String(yesterday.getDate()).padStart(2,'0')}`
    if (dateStr === today)  return 'วันนี้'
    if (dateStr === yStr)   return 'เมื่อวาน'
    const [y, m, d] = dateStr.split('-').map(Number)
    const months = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
    return `${d} ${months[m - 1]} ${y + 543}`
  },

  shortDate(dateStr) {
    if (!dateStr) return ''
    const [, m, d] = dateStr.split('-').map(Number)
    const months = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
    return `${d} ${months[m - 1]}`
  },

  fmtAssetUnits(n, decimals = 8) {
    const value = Number(n || 0)
    if (!Number.isFinite(value)) return '0'
    if (value === 0) return '0'
    const abs = Math.abs(value)
    const maxDigits = Math.min(8, Math.max(0, Number(decimals || 8)))
    const minDigits = abs > 0 && abs < 1 ? Math.min(maxDigits, 8) : 0
    return value.toLocaleString('en-US', {
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
    // Trim insignificant fractional zeroes only. A plain integer such as
    // 1,000 must keep its integer zeroes.
    }).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
  },

  clampDay(year, monthIndex, day) {
    const last = new Date(year, Number(monthIndex || 0) + 1, 0).getDate()
    return Math.max(1, Math.min(Number(day) || 1, last))
  },

  getCreditCardDueDate(statementEndDate, dueAfterCycleDays = 10) {
    const [y, m, d] = String(statementEndDate || '').split('-').map(Number)
    if (!y || !m || !d) return ''
    const end = new Date(y, m - 1, d)
    end.setDate(end.getDate() + Math.max(1, Number(dueAfterCycleDays || 10)))
    return `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`
  },

  getDaysUntilDate(dateStr, refDate = null) {
    const [y, m, d] = String(dateStr || '').split('-').map(Number)
    if (!y || !m || !d) return { daysLeft: 0, dueStr: '' }
    let base
    if (typeof refDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(refDate)) {
      const [ry, rm, rd] = refDate.split('-').map(Number)
      base = new Date(ry, rm - 1, rd)
    } else {
      base = refDate ? new Date(refDate) : new Date()
    }
    const today = new Date(base.getFullYear(), base.getMonth(), base.getDate())
    const dueDate = new Date(y, m - 1, d)
    const daysLeft = Math.round((dueDate - today) / 86400000)
    const months = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
    return { daysLeft, dueStr: `${dueDate.getDate()} ${months[dueDate.getMonth()]}`, dateStr: `${dueDate.getFullYear()}-${String(dueDate.getMonth()+1).padStart(2,'0')}-${String(dueDate.getDate()).padStart(2,'0')}` }
  },

  // Last n months as 'YYYY-MM' strings (newest first)
  getMonths(n = 6) {
    const months = []
    const d = new Date()
    d.setDate(1)
    for (let i = 0; i < n; i++) {
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
      d.setMonth(d.getMonth() - 1)
    }
    return months
  },

  genId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2)
  },

  // Recurring rules carry their cadence as recurrenceType 'monthly' (or the
  // monthly-only fields) or as 'days' with everyDays; there is no frequency
  // field. Returns the monthly equivalent of one rule's amount.
  recurringMonthlyAmount(r) {
    const amount = Math.abs(Number(r?.amount || 0)) || 0
    if (!amount) return 0
    const monthly = r.recurrenceType === 'monthly' || !!r.recurringDayOfMonth || !!r.durationMonths || !!r.totalOccurrences
    if (monthly) return amount
    const everyDays = Math.max(1, Number(r.everyDays || 30) || 30)
    return amount * (365 / 12) / everyDays
  },

  // Fixed monthly outflow from active recurring expenses. Income rules are not
  // a fixed expense, and paused or ended rules no longer cost anything.
  getRecurringMonthlyExpense(recurring = []) {
    return (Array.isArray(recurring) ? recurring : [])
      .filter(r => r && (r.type || 'expense') === 'expense' && !r.paused && !['inactive', 'cancelled'].includes(r.status))
      .reduce((sum, r) => sum + Calc.recurringMonthlyAmount(r), 0)
  },

  todayLocalISO() {
    if (typeof getTODAY === 'function') return getTODAY()
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  },

  daysUntilDate(dateStr, refDate = null) {
    const [y, m, d] = String(dateStr || '').split('-').map(Number)
    const [ry, rm, rd] = String(refDate || Calc.todayLocalISO()).split('-').map(Number)
    if (!y || !m || !d || !ry || !rm || !rd) return 0
    const target = new Date(y, m - 1, d)
    const base = new Date(ry, rm - 1, rd)
    return Math.round((target - base) / 86400000)
  },

  getWeeklyNetSeries(transactions, opts = {}) {
    const {
      weeks = 8,
      refDate = Calc.todayLocalISO(),
      weekStartsOn = 1,
    } = opts
    const totalWeeks = Math.max(1, Number(weeks) || 8)
    const [ry, rm, rd] = String(refDate || Calc.todayLocalISO()).split('-').map(Number)
    if (!ry || !rm || !rd) return []

    const ref = new Date(ry, rm - 1, rd)
    const refDay = ref.getDay()
    const weekOffset = (refDay - weekStartsOn + 7) % 7
    const currentWeekStart = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - weekOffset)
    const rows = []

    for (let i = totalWeeks - 1; i >= 0; i--) {
      const start = new Date(currentWeekStart.getFullYear(), currentWeekStart.getMonth(), currentWeekStart.getDate() - (i * 7))
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6)
      const startIso = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`
      const endIso = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`

      let income = 0
      let expense = 0
      ;(transactions || []).forEach(t => {
        const date = String(t?.date || '')
        if (!date || date < startIso || date > endIso) return
        if (!Calc.isPostedTx(t)) return
        if (t.type === 'income') {
          if (!Calc.isNonIncomeTx(t)) income += Number(t.amount || 0)
        } else if (t.type === 'expense') {
          expense += Calc.getExpenseLedgerAmount(t)
        }
      })

      rows.push({
        start: startIso,
        end: endIso,
        income: Math.round(income * 100) / 100,
        expense: Math.round(expense * 100) / 100,
        netCashflow: Math.round((income - expense) * 100) / 100,
      })
    }

    return rows
  },

  // ── Business logic ──────────────────────────────────────────

  // Returns true for transactions that have actually been posted (not future-scheduled).
  // Transactions with scheduled !== true are always posted (backward-compatible with
  // existing data that has no scheduled field).
  // A scheduled transaction whose date has arrived is also treated as posted.
  isPostedTx(t) {
    const todayStr = (typeof getTODAY === 'function' ? getTODAY() : Calc.todayLocalISO())
    if (globalThis.MTLedger?.isPostedTx) return globalThis.MTLedger.isPostedTx(t, todayStr)
    if (!t) return false
    const d = String(t.date || '')
    return !d || d <= todayStr
  },

  getExpenseLedgerAmount(t) {
    if (!t) return 0
    if (t.type !== 'expense') return Number(t.amount || 0)
    if (globalThis.MTLedger?.getLedgerAmountForTx) return Number(globalThis.MTLedger.getLedgerAmountForTx(t) || 0)
    if ('ledgerAmount' in t && Number.isFinite(Number(t.ledgerAmount))) {
      return Number(t.ledgerAmount || 0)
    }
    return Number(t.amount || 0)
  },

  isReimbursementTx(t) {
    if (!t) return false
    return !!t.reimbursesSharedExpenseTxId
      || t.incomeTreatment === 'reimbursement'
      || t.reimbursementSource === 'quick_shared'
      || t.reimbursementSource === 'split_bill'
  },

  // Money a bank puts back on a credit card (cashback, refund). It lowers the
  // debt and is not income. Rows made by "ลดหนี้บัตร" before r276 carry no mark,
  // only the note that screen wrote.
  isCardCreditTx(t) {
    if (!t || t.type !== 'income') return false
    return t.incomeTreatment === 'card_credit'
      || (t.isRewardReceived === true && /^Statement Credit\b/.test(String(t.note || '')))
  },

  // Stored as income because it adds to a wallet, but not earned.
  isNonIncomeTx(t) {
    return Calc.isReimbursementTx(t) || Calc.isCardCreditTx(t)
  },

  getCCPaymentCashAmount(t) {
    if (globalThis.MTLedger?.getCCPaymentCashAmount) return globalThis.MTLedger.getCCPaymentCashAmount(t)
    if (!t || t.type !== 'cc_payment') return Number(t?.amount || 0)
    const cashAmount = Number(t.cashAmount)
    if (Number.isFinite(cashAmount) && cashAmount > 0) return cashAmount
    return Number(t.amount || 0)
  },

  getPostedTransactions(transactions) {
    return (transactions || []).filter(t => Calc.isPostedTx(t))
  },

  getPreviousMonth(month) {
    const [y, m] = String(month || '').split('-').map(Number)
    if (!y || !m) return ''
    const dt = new Date(y, m - 2, 1)
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`
  },

  // Net worth now vs the last snapshot of the previous month ("จากสิ้นเดือนที่แล้ว").
  // Null when no snapshot falls in the previous month, so the home hero never
  // labels an older baseline as last month's.
  getNetWorthMonthDelta(snapshots, currentNet, today) {
    const month = String(today || '').slice(0, 7)
    const prev = Calc.getPreviousMonth(month)
    if (!prev) return null
    const base = (snapshots || [])
      .filter(s => s && String(s.date || '').startsWith(prev) && Number.isFinite(Number(s.net ?? s.netWorth)))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .at(-1)
    if (!base) return null
    const delta = Math.round((Number(currentNet || 0) - Number(base.net ?? base.netWorth)) * 100) / 100
    return { delta, since: String(base.date) }
  },

  getMonthlyTransactions(transactions, month, opts = {}) {
    const { types = null, includeScheduled = false } = opts
    const allowed = Array.isArray(types) ? new Set(types) : null
    return (transactions || []).filter(t => {
      if (!t || !String(t.date || '').startsWith(month)) return false
      if (!includeScheduled && !Calc.isPostedTx(t)) return false
      if (allowed && !allowed.has(t.type)) return false
      return true
    })
  },

  getMonthlyIncomeExpense(transactions, month, loans = [], wallets = [], cryptoTransactions = []) {
    const txns = Calc.getMonthlyTransactions(transactions, month)
    const walletTypes = new Map((Array.isArray(wallets) ? wallets : []).map(wallet => [String(wallet?.id || ''), String(wallet?.type || '').toLowerCase()]))
    const isDebtWallet = id => ['credit', 'bnpl'].includes(walletTypes.get(String(id || '')))
    let income = 0
    let expense = 0
    let cashInflow = 0
    let cashOutflow = 0
    let reimbursementInflow = 0
    let transfer = 0
    let ccPayment = 0
    let bnplPayment = 0
    txns.forEach(t => {
      if (t.type === 'income') {
        const amount = Number(t.amount || 0)
        if (Calc.isReimbursementTx(t)) reimbursementInflow += amount
        else if (!Calc.isCardCreditTx(t)) income += amount
        if (!isDebtWallet(t.walletId)) cashInflow += amount
      }
      else if (t.type === 'expense') {
        const personalAmount = Calc.getExpenseLedgerAmount(t)
        expense += personalAmount
        // The wallet pays the stored cash amount; shared-expense allocation is
        // a personal reporting view and must not make the cash outflow smaller.
        if (!isDebtWallet(t.walletId)) {
          cashOutflow += Number(t.cashAmount ?? t.amount ?? personalAmount) || 0
        }
      }
      else if (t.type === 'transfer') {
        const amount = Number(t.amount || 0)
        transfer += amount
        if (walletTypes.size > 0) {
          const fromDebt = isDebtWallet(t.walletId)
          const toDebt = isDebtWallet(t.toWalletId)
          if (fromDebt && !toDebt) cashInflow += amount
          else if (!fromDebt && toDebt) cashOutflow += amount
        }
      }
      else if (t.type === 'cc_payment') {
        const amount = Calc.getCCPaymentCashAmount(t)
        ccPayment += amount
        if (!isDebtWallet(t.walletId)) cashOutflow += amount
      }
      else if (t.type === 'bnpl_payment') {
        const amount = Number(t.amount || 0)
        bnplPayment += amount
        if (!isDebtWallet(t.walletId)) cashOutflow += amount
      }
      else if (t.type === 'investment_buy') cashOutflow += Number(t.amount || 0)
      else if (t.type === 'investment_sell') cashInflow += Number(t.amount || 0)
    })
    // Loans are ledger movements rather than normal income/expense
    // transactions: principal leaves the lending wallet and repayments return
    // to the selected wallet, capped at principal like MTLedger.compute.
    ;(Array.isArray(loans) ? loans : []).forEach(loan => {
      if (!loan || !Calc.isPostedTx(loan)) return
      let remaining = Math.max(0, Calc.roundMoney(loan.amount || 0))
      if (String(loan?.date || '').startsWith(month)) {
        cashOutflow += remaining
      }
      ;[...(Array.isArray(loan?.repayments) ? loan.repayments : [])]
        .filter(repayment => repayment && Calc.isPostedTx(repayment) && (!loan.date || !repayment.date || String(repayment.date) >= String(loan.date)))
        .sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || '')))
        .forEach(repayment => {
          const credited = Math.min(remaining, Math.max(0, Calc.roundMoney(repayment.amount || 0)))
          if (!(credited > 0)) return
          if (String(repayment?.date || '').startsWith(month)) {
            cashInflow += credited
          }
          remaining = Calc.roundMoney(remaining - credited)
        })
    })
    ;(Array.isArray(cryptoTransactions) ? cryptoTransactions : []).forEach(trade => {
      if (!trade || !String(trade.date || '').startsWith(month) || !Calc.isPostedTx(trade)) return
      const delta = globalThis.MTLedger?.getCryptoTradeCashDelta
        ? globalThis.MTLedger.getCryptoTradeCashDelta(trade)
        : (trade.cashLedger === true && trade.sourceWalletId && Number.isFinite(Number(trade.cashDeltaTHB))
            ? Calc.roundMoney(Number(trade.cashDeltaTHB))
            : 0)
      if (delta > 0) cashInflow += delta
      else if (delta < 0) cashOutflow += Math.abs(delta)
    })
    const netCashflow = income - expense
    const cashNetCashflow = cashInflow - cashOutflow
    const savingsRate = income > 0 ? (netCashflow / income) * 100 : null
    return {
      income: Calc.roundMoney(income),
      expense: Calc.roundMoney(expense),
      reimbursementInflow: Calc.roundMoney(reimbursementInflow),
      transfer: Calc.roundMoney(transfer),
      ccPayment: Calc.roundMoney(ccPayment),
      bnplPayment: Calc.roundMoney(bnplPayment),
      netCashflow: Calc.roundMoney(netCashflow),
      cashNetCashflow: Calc.roundMoney(cashNetCashflow),
      savingsRate: savingsRate === null ? null : Math.round(savingsRate * 10) / 10,
    }
  },

  // Future scheduled rows are projections, not actuals. Consumers that need
  // a forward-looking view should request this explicitly instead of changing
  // the semantics of the posted-only monthly reporting contract.
  getMonthlyScheduledTotals(transactions, month) {
    const txns = (transactions || []).filter(t => String(t?.date || '').startsWith(month) && !Calc.isPostedTx(t))
    let income = 0
    let expense = 0
    txns.forEach(t => {
      if (t.type === 'income' && !Calc.isNonIncomeTx(t)) income += Number(t.amount || 0)
      else if (t.type === 'expense') expense += Calc.getExpenseLedgerAmount(t)
    })
    return { income:Calc.roundMoney(income), expense:Calc.roundMoney(expense), net:Calc.roundMoney(income - expense) }
  },

  getCategoryBreakdown(transactions, month, opts = {}) {
    const {
      type = 'expense',
      categories = [],
      uncategorizedLabel = 'ไม่ระบุหมวดหมู่',
      uncategorizedIcon = '📦',
      uncategorizedColor = '#94A3B8',
      includeReimbursements = false,
    } = opts
    const txns = Calc.getMonthlyTransactions(transactions, month, { types: [type] })
      .filter(t => type !== 'income' || (!Calc.isCardCreditTx(t) && (includeReimbursements || !Calc.isReimbursementTx(t))))
    const total = txns.reduce((sum, t) => {
      const amount = type === 'expense' ? Calc.getExpenseLedgerAmount(t) : Number(t.amount || 0)
      return sum + amount
    }, 0)
    const map = new Map()
    txns.forEach(t => {
      const key = t.categoryId || '__uncategorized__'
      const current = map.get(key) || { id: key, amount: 0, count: 0 }
      current.amount += type === 'expense' ? Calc.getExpenseLedgerAmount(t) : Number(t.amount || 0)
      current.count += 1
      map.set(key, current)
    })
    return [...map.values()]
      .map(row => {
        const cat = row.id === '__uncategorized__' ? null : (categories || []).find(c => c.id === row.id)
        const amount = Math.round(Number(row.amount || 0) * 100) / 100
        return {
          id: row.id,
          amount,
          count: row.count,
          pct: total > 0 ? (amount / total) * 100 : 0,
          label: cat?.label || uncategorizedLabel,
          icon: cat?.icon || uncategorizedIcon,
          color: cat?.color || uncategorizedColor,
        }
      })
      .sort((a, b) => b.amount - a.amount || b.count - a.count)
  },

  getMerchantBreakdown(transactions, month, opts = {}) {
    const {
      uncategorizedLabel = 'ไม่ระบุร้านค้า',
    } = opts
    const txns = Calc.getMonthlyTransactions(transactions, month, { types: ['expense'] })
    const total = txns.reduce((sum, t) => sum + Calc.getExpenseLedgerAmount(t), 0)
    const map = new Map()
    txns.forEach(t => {
      const key = String(t.merchant || '').trim() || '__unknown_merchant__'
      const current = map.get(key) || { merchant: key, amount: 0, count: 0 }
      current.amount += Calc.getExpenseLedgerAmount(t)
      current.count += 1
      map.set(key, current)
    })
    return [...map.values()]
      .map(row => {
        const amount = Math.round(Number(row.amount || 0) * 100) / 100
        return {
          merchant: row.merchant === '__unknown_merchant__' ? uncategorizedLabel : row.merchant,
          amount,
          count: row.count,
          pct: total > 0 ? (amount / total) * 100 : 0,
        }
      })
      .sort((a, b) => b.amount - a.amount || b.count - a.count || String(a.merchant).localeCompare(String(b.merchant)))
  },

  getMonthComparison(transactions, month, opts = {}) {
    const previousMonth = opts.previousMonth || Calc.getPreviousMonth(month)
    const current = Calc.getMonthlyIncomeExpense(transactions, month, opts.loans, opts.wallets)
    const previous = previousMonth ? Calc.getMonthlyIncomeExpense(transactions, previousMonth, opts.loans, opts.wallets) : null
    const expCats = Calc.getCategoryBreakdown(transactions, month, { type: 'expense', categories: opts.expenseCategories || [] })
    const prevExpCats = previousMonth
      ? Calc.getCategoryBreakdown(transactions, previousMonth, { type: 'expense', categories: opts.expenseCategories || [] })
      : []
    const prevMap = new Map(prevExpCats.map(row => [row.id, row]))
    const topCategory = expCats[0] || null
    const topCategoryDelta = topCategory
      ? Math.round((topCategory.amount - Number(prevMap.get(topCategory.id)?.amount || 0)) * 100) / 100
      : 0
    const compare = (cur, prev) => {
      if (!previous || !(Math.abs(Number(prev || 0)) > 0)) return null
      return ((Number(cur || 0) - Number(prev || 0)) / Math.abs(Number(prev || 0))) * 100
    }
    return {
      month,
      previousMonth,
      current,
      previous,
      incomePctChange: compare(current.income, previous?.income),
      expensePctChange: compare(current.expense, previous?.expense),
      netCashflowDelta: previous ? Math.round((current.netCashflow - Number(previous.netCashflow || 0)) * 100) / 100 : null,
      topCategory,
      topCategoryDelta,
    }
  },

  getAssetBreakdown(wallets, opts = {}) {
    const { cryptoTotal = 0 } = opts
    const rows = Array.isArray(wallets) ? wallets : []
    let cash = 0
    let investment = 0
    let gold = 0
    let fcd = 0
    let liabilities = 0
    rows.forEach(w => {
      if (!w || w.excludeFromNetWorth) return
      const type = String(w.type || '').toLowerCase()
      const value = Number(w.balance || 0)
      if (type === 'credit' || type === 'bnpl') {
        liabilities += Math.abs(Math.min(0, value))
        return
      }
      if (type === 'crypto') return
      if (value < 0) {
        liabilities += Math.abs(value)
        return
      }
      if (['cash', 'bank', 'ewallet', 'saving'].includes(type)) cash += value
      else if (type === 'gold') gold += value
      else if (type === 'fcd') fcd += value
      else investment += value
    })
    const crypto = Math.max(0, Number(cryptoTotal || 0))
    const assets = cash + investment + gold + fcd + crypto
    return {
      cash: Math.round(cash * 100) / 100,
      investment: Math.round(investment * 100) / 100,
      gold: Math.round(gold * 100) / 100,
      fcd: Math.round(fcd * 100) / 100,
      crypto: Math.round(crypto * 100) / 100,
      liabilities: Math.round(liabilities * 100) / 100,
      assets: Math.round(assets * 100) / 100,
      netWorth: Math.round((assets - liabilities) * 100) / 100,
    }
  },

  getCreditLiabilitySummary(wallets, opts = {}) {
    const cards = (wallets || []).filter(w => w && w.type === 'credit' && !w.excludeFromNetWorth)
    const items = cards.map(card => {
      const billing = typeof App !== 'undefined' && App.getCreditCardBillingState ? App.getCreditCardBillingState(card, opts.refDate) : null
      const statement = billing
        ? billing.statements.find(row => row.end < (opts.refDate || Calc.todayLocalISO())) || null
        : (typeof App !== 'undefined' && typeof App.getCardStatement === 'function' ? App.getCardStatement(card.id, opts.refDate) : null)
      const dueStatement = billing?.payableStatements?.[0] || null
      const due = dueStatement
        ? { dateStr:dueStatement.dueDate, dueStr:Calc.getDaysUntilDate(dueStatement.dueDate, opts.refDate).dueStr, daysLeft:dueStatement.daysLeft, statement:dueStatement }
        : (billing ? null : (typeof App !== 'undefined' && typeof App.getCreditCardDueInfo === 'function' ? App.getCreditCardDueInfo(card, opts.refDate) : null))
      const committed = typeof App !== 'undefined' && typeof App._getUnpostedInstallmentDebt === 'function' ? Number(App._getUnpostedInstallmentDebt(card.id) || 0) : 0
      const availableLimit = typeof App !== 'undefined' && typeof App.getAvailableCreditForCard === 'function'
        ? Number(App.getAvailableCreditForCard(card) || 0)
        : Math.max(0, Number(card.limit || 0) - Math.max(0, -Number(card.balance || 0)) - committed)
      return {
        card,
        statementDue: Math.round(Number(billing ? billing.payableStatements.reduce((sum,st)=>sum+st.balanceDue,0) : statement?.balanceDue || 0) * 100) / 100,
        currentCycleSpending: Math.round(Number(billing?.openStatement?.purchaseTotal ?? statement?.purchaseTotal ?? 0) * 100) / 100,
        committedInstallments: Math.round(committed * 100) / 100,
        availableLimit: Math.round(availableLimit * 100) / 100,
        nextDueDate: due?.dateStr || statement?.dueDate || '',
        nextDueLabel: due?.dueStr || '',
        daysLeft: Number(due?.daysLeft ?? 9999),
      }
    })
    const totals = items.reduce((sum, row) => {
      sum.statementDue += row.statementDue
      sum.currentCycleSpending += row.currentCycleSpending
      sum.committedInstallments += row.committedInstallments
      return sum
    }, { statementDue: 0, currentCycleSpending: 0, committedInstallments: 0 })
    return {
      cards: items.sort((a, b) => a.daysLeft - b.daysLeft || String(a.card.name).localeCompare(String(b.card.name))),
      totals: {
        statementDue: Math.round(totals.statementDue * 100) / 100,
        currentCycleSpending: Math.round(totals.currentCycleSpending * 100) / 100,
        committedInstallments: Math.round(totals.committedInstallments * 100) / 100,
        totalLiability: Math.round((items.reduce((sum,row)=>sum+Math.max(0,-Number(row.card.balance||0)),0) + totals.committedInstallments) * 100) / 100,
      },
    }
  },

  getMonthlyStats(transactions, month, loans = [], wallets = []) {
    // Only count posted transactions — future-scheduled items (installments, etc.)
    // must not inflate or deflate the reported income/expense for the month.
    const txns = (transactions || []).filter(t => String(t?.date || '').startsWith(month) && Calc.isPostedTx(t))
    let income = 0, expense = 0, reimbursementInflow = 0
    const byCategory = {}

    txns.forEach(t => {
      if (t.type === 'income') {
        if (Calc.isReimbursementTx(t)) reimbursementInflow += Number(t.amount || 0)
        else if (!Calc.isCardCreditTx(t)) income += Number(t.amount || 0)
      }
      if (t.type === 'expense') {
        const amount = Calc.getExpenseLedgerAmount(t)
        expense += amount
        byCategory[t.categoryId] = (byCategory[t.categoryId] || 0) + amount
      }
    })

    const monthly = Calc.getMonthlyIncomeExpense(transactions, month, loans, wallets)
    const byCategoryRounded = Object.fromEntries(Object.entries(byCategory).map(([id, amount]) => [id, Calc.roundMoney(amount)]))
    return {
      income: monthly.income,
      expense: monthly.expense,
      reimbursementInflow: monthly.reimbursementInflow,
      net: monthly.netCashflow,
      cashNet: monthly.cashNetCashflow,
      savingsRate: monthly.savingsRate,
      byCategory: byCategoryRounded,
    }
  },

  getBudgetProgress(transactions, budgets, categories, month) {
    // A row without a date (old import, hand-edited backup) must not throw and
    // blank the whole budget screen; it simply belongs to no month.
    const txns = (transactions || []).filter(t => t && t.type === 'expense' && String(t.date || '').startsWith(month) && Calc.isPostedTx(t))
    return (budgets || []).map(b => {
      const spent = Calc.roundMoney(txns
        .filter(t => t.categoryId === b.categoryId)
        .reduce((s, t) => s + Calc.getExpenseLedgerAmount(t), 0))
      const cat   = (categories?.expense || []).find(c => c.id === b.categoryId)
      const limitCents = Calc.toMoneyCents(b.monthlyLimit)
      const spentCents = Calc.toMoneyCents(spent)
      const rawPct = limitCents > 0 && spentCents !== null ? (spentCents / limitCents) * 100 : 0
      const pct   = Math.min(rawPct, 100)  // สำหรับ CSS bar width (ไม่ overflow layout)
      const over  = limitCents !== null && spentCents !== null ? spentCents > limitCents : false
      return { ...b, spent, pct, rawPct, over, icon: cat?.icon || '📦', label: cat?.label || b.categoryId, color: cat?.color || '#6B7280' }
    }).filter(b => b.monthlyLimit > 0)
  },

  getNetWorth(wallets) {
    let assets = 0, debt = 0
    ;(wallets || []).forEach(w => {
      if (!w || w.excludeFromNetWorth) return
      const balance = Number(w.balance || 0)
      if (w.type === 'credit' || w.type === 'bnpl') {
        // A positive credit-card balance is an overpayment/credit, not debt.
        // Keep debt liability-only; the card itself is not a cash asset.
        if (balance < 0) debt += Math.abs(balance)
      } else if (balance >= 0) assets += balance
      else debt += Math.abs(balance)
    })
    return { assets, debt, net: assets - debt }
  },

  getPendingUpcomingBills(state) {
    return (state?.upcomingBills || []).filter(b => b && b.status === 'pending')
  },

  getUpcomingReservedTotal(state) {
    return Math.round(Calc.getPendingUpcomingBills(state)
      .reduce((sum, bill) => sum + Number(bill.amount || 0), 0) * 100) / 100
  },

  getUpcomingReservedByWallet(state, walletId) {
    if (!walletId) return 0
    return Math.round(Calc.getPendingUpcomingBills(state)
      .filter(bill => bill.walletId === walletId)
      .reduce((sum, bill) => sum + Number(bill.amount || 0), 0) * 100) / 100
  },

  getSpendableCashWallets(state) {
    const spendableTypes = new Set(['bank', 'cash', 'ewallet', 'saving'])
    return (state?.wallets || []).filter(wallet =>
      wallet &&
      !wallet.hiddenFromWalletList &&
      spendableTypes.has(String(wallet.type || '').toLowerCase())
    )
  },

  getTotalActualSpendableCash(state) {
    return Math.round(Calc.getSpendableCashWallets(state)
      .reduce((sum, wallet) => sum + Number(wallet.balance || 0), 0) * 100) / 100
  },

  getTotalAvailableCash(state) {
    const spendableIds = new Set(Calc.getSpendableCashWallets(state).map(w => String(w.id || '')))
    const reserved = Math.round(Calc.getPendingUpcomingBills(state)
      .filter(bill => !bill.walletId || spendableIds.has(String(bill.walletId)))
      .reduce((sum, bill) => sum + Number(bill.amount || 0), 0) * 100) / 100
    return Math.round((Calc.getTotalActualSpendableCash(state) - reserved) * 100) / 100
  },

  getWalletAvailableBalance(state, wallet) {
    if (!wallet) return 0
    const actual = Number(wallet.balance || 0)
    const spendableTypes = new Set(['bank', 'cash', 'ewallet', 'saving'])
    if (!spendableTypes.has(String(wallet.type || '').toLowerCase())) return Math.round(actual * 100) / 100
    return Math.round((actual - Calc.getUpcomingReservedByWallet(state, wallet.id)) * 100) / 100
  },

  groupByDate(transactions) {
    const groups = {}
    transactions.forEach(t => {
      const label = Calc.labelDate(t.date)
      if (!groups[label]) groups[label] = []
      groups[label].push(t)
    })
    return groups
  },
}

if (typeof module !== 'undefined') module.exports = Calc
