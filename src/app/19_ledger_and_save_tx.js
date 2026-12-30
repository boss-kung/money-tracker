/* ============================================================
   Ledger / validation / recurring / installments foundation
   Recalculation, backup state, reports helpers, investment tx flows
   ============================================================ */
;(function(){
  const VERSION = APP_VERSION
  const INVEST_TYPES = new Set(['gold','crypto','fcd'])
  const esc = MTSafeRender.escapeHtml
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const today = () => getTODAY()
  const localNow = () => new Date().toISOString()
  const round2 = n => Math.round((Number(n) || 0) * 100) / 100

  App.getBenefitCalculationAmount = function(tx = {}) {
    const base = Number(tx.benefitBaseAmount)
    if (Number.isFinite(base) && base > 0) return round2(base)
    return round2(Number(tx.amount || 0))
  }

  function addMonths(dateStr, months) {
    const [y, m, d] = String(dateStr || today()).split('-').map(Number)
    const target = new Date(y, (m || 1) - 1 + months, 1)
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
    return `${target.getFullYear()}-${String(target.getMonth()+1).padStart(2,'0')}-${String(Math.min(d || 1, last)).padStart(2,'0')}`
  }

  function addDays(dateStr, days) {
    const [y,m,d] = String(dateStr || today()).split('-').map(Number)
    const dt = new Date(y, (m || 1) - 1, d || 1)
    dt.setDate(dt.getDate() + Number(days || 0))
    return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`
  }

  function clampDay(year, monthIndex, day) {
    const last = new Date(year, monthIndex + 1, 0).getDate()
    return Math.max(1, Math.min(Number(day) || 1, last))
  }

  function catById(id) { return App._findCat?.(id) || null }
  function walletById(id) { return (S.wallets || []).find(w => w.id === id) || null }
  function isInvestWallet(w) { return INVEST_TYPES.has(w?.type) }
  // ── Extra persisted state outside early Storage keys ───────
  function loadJSON(key, fallback) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback } catch { return fallback } }

  function ensureV4State() {
    S.settings ||= {}
    S.settings.storageMeta ||= {}
    S.settings.storageMeta.storageMode ||= 'local-only'
    S.settings.storageMeta.appVersion = VERSION
    S.rewardLedger ||= loadJSON('mt_reward_ledger', [])
    S.netWorthSnapshots ||= loadJSON('mt_net_worth_snapshots', [])
    S.investmentSnapshots ||= loadJSON('mt_investment_snapshots', [])
    S.transactions ||= []
    S.wallets ||= []
    S.recurring ||= []
    S.upcomingBills ||= []
    S.ccBenefits ||= {}
    S.marketPrices ||= {}
  }

  ensureV4State()

  App._beforePersistV40 = function() {
    ensureV4State()
    try { App.recalculateWalletBalances?.({ save:false, recordSnapshot:true }) } catch (_) {}
    S.settings.storageMeta.lastSavedAt = localNow()
    S.settings.storageMeta.storageMode = 'local-only'
  }

  // ── Ledger balance source of truth ──────────────────────────
  // Only Posted Transactions affect real Wallet balances. Any future-dated
  // Transaction remains Scheduled until its date, regardless of legacy flags.
  App._isPostedTx = function(tx) {
    const todayStr = getTODAY()
    return window.MTLedger.isPostedTx(tx, todayStr)
  }

  App.getLedgerAmountForTx = function(tx) {
    return window.MTLedger.getLedgerAmountForTx(tx, {
      wallets:S.wallets || [],
      rewardForTx:row => (typeof MT_BOOT_FAST_LEDGER !== 'undefined' && MT_BOOT_FAST_LEDGER) ? row.rewardEstimate : (typeof App.getTransactionRewardEstimate === 'function' ? App.getTransactionRewardEstimate(row) : row.rewardEstimate),
      preferStored:true,
    })
  }

  App.getCCPaymentCashAmount = function(tx) {
    return window.MTLedger.getCCPaymentCashAmount(tx)
  }

  App._expectedLedgerAmountForTx = function(tx) {
    return window.MTLedger.getLedgerAmountForTx(tx, {
      wallets:S.wallets || [],
      rewardForTx:row => (typeof MT_BOOT_FAST_LEDGER !== 'undefined' && MT_BOOT_FAST_LEDGER) ? row.rewardEstimate : (typeof App.getTransactionRewardEstimate === 'function' ? App.getTransactionRewardEstimate(row) : row.rewardEstimate),
      preferStored:false,
    })
  }

  App._repairInstallmentLedgerAmounts = function() {
    let repaired = 0
    ;(S.transactions || []).forEach(tx => {
      if (!tx || !tx.installmentGroupId || tx.type !== 'expense') return
      const expected = App._expectedLedgerAmountForTx(tx)
      const current = Number(tx.ledgerAmount)
      if (!Number.isFinite(current) || Math.abs(round2(current) - expected) > 0.0001) {
        tx.ledgerAmount = expected
        repaired++
      }
    })
    return repaired
  }

  // Derived amount fields that only belong on some rows. Older builds kept them
  // after an edit changed the type or wallet (P0 audit, Dec 2026):
  //   - ledgerAmount on a non-expense row,
  //   - benefitBaseAmount / instantDiscountAmount off a credit card expense.
  // A wallet that no longer exists is left alone: its history stays as saved.
  App._repairStaleDerivedTxFields = function() {
    let repaired = 0
    ;(S.transactions || []).forEach(tx => {
      if (!tx) return
      let changed = false
      if (tx.type !== 'expense') {
        ;['ledgerAmount', 'benefitBaseAmount', 'instantDiscountAmount'].forEach(key => {
          if (key in tx) { delete tx[key]; changed = true }
        })
      } else if ('benefitBaseAmount' in tx || 'instantDiscountAmount' in tx) {
        const wallet = walletById(tx.walletId)
        if (wallet && wallet.type !== 'credit') {
          App._clearInstantDiscountFields(tx)
          changed = true
        }
      }
      if (changed) repaired++
    })
    return repaired
  }

  App._ledgerFlows = function() {
    return window.MTLedger.compute({
      transactions:S.transactions || [],
      wallets:S.wallets || [],
      loans:S.loans || [],
      cryptoTransactions:S.cryptoTransactions || [],
      today:today(),
      rewardForTx:tx => (typeof MT_BOOT_FAST_LEDGER !== 'undefined' && MT_BOOT_FAST_LEDGER) ? tx.rewardEstimate : (typeof App.getTransactionRewardEstimate === 'function' ? App.getTransactionRewardEstimate(tx) : tx.rewardEstimate),
    })
  }

  // Cash a wallet holds today, optionally as if one saved transaction did not
  // exist (the row being edited). Every balance check goes through this so an
  // edit is judged against the real Ledger, whatever the old row's type,
  // posting state or personal share was.
  App.getAvailableCashBalance = function(walletId, { excludeTxId = '' } = {}) {
    const wallet = walletById(walletId)
    if (!wallet) return 0
    if (!excludeTxId || wallet.openingBalance === undefined) return Number(wallet.balance || 0)
    const flows = window.MTLedger.compute({
      transactions:(S.transactions || []).filter(tx => tx.id !== excludeTxId),
      wallets:S.wallets || [],
      loans:S.loans || [],
      cryptoTransactions:S.cryptoTransactions || [],
      today:today(),
      rewardForTx:tx => (typeof MT_BOOT_FAST_LEDGER !== 'undefined' && MT_BOOT_FAST_LEDGER) ? tx.rewardEstimate : (typeof App.getTransactionRewardEstimate === 'function' ? App.getTransactionRewardEstimate(tx) : tx.rewardEstimate),
    })
    return round2(Number(wallet.openingBalance || 0) + Number(flows.cash?.[walletId] || 0))
  }

  App.ensureLedgerBaselines = function(force = false, flows = App._ledgerFlows()) {
    ;(S.wallets || []).forEach(w => {
      if (isInvestWallet(w)) {
        if (force || w.openingUnits === undefined) {
          w.openingUnits = Math.round((Number(w.units || 0) - (flows.units[w.id] || 0)) * 1e8) / 1e8
        }
      } else if (force || w.openingBalance === undefined) {
        w.openingBalance = Math.round((Number(w.balance || 0) - (flows.cash[w.id] || 0)) * 100) / 100
      }
    })
  }

  App._investmentUnitPriceV4 = function(w) {
    if (!w) return 0
    if (typeof App._investmentUnitPriceTHB === 'function') return Number(App._investmentUnitPriceTHB(w) || 0)
    return Number(w.manualPrice || 0)
  }

  App._validateLedgerIntegrity = function() {
    const issues = window.MTLedger.validateIntegrity({
      transactions:S.transactions || [],
      wallets:S.wallets || [],
      today:today(),
    })
    // บันทึกเพื่อแสดง warning บน dashboard
    S._ledgerIssues = issues.length > 0 ? issues : null
    return issues
  }

  App.recalculateWalletBalances = function({ save = false, recordSnapshot = false } = {}) {
    App.invalidateDerivedState?.('ledger-reconciliation')
    ensureV4State()
    const issues = App._validateLedgerIntegrity()
    if (issues.length > 0) console.warn('[MoneyTracker] ledger integrity issues found:', issues)
    const flows = App._ledgerFlows()
    App.ensureLedgerBaselines(false, flows)
    const reconciled = window.MTLedger.reconcileWallets({
      wallets:S.wallets || [],
      flows,
      investmentUnitPrice:w => App._investmentUnitPriceV4(w),
    })
    const byId = new Map(reconciled.map(row => [row.id, row]))
    ;(S.wallets || []).forEach(w => {
      const next = byId.get(w.id)
      if (!next) return
      if ('units' in next) w.units = next.units
      w.balance = next.balance
    })
    if (recordSnapshot) App.recordNetWorthSnapshot?.()
    if (save) persist()
  }

  App.recordNetWorthSnapshot = function() {
    ensureV4State()
    const nw = App.getFinancialPosition()
    const date = today()
    const row = { date, assets: Math.round((nw.assets || 0) * 100) / 100, debt: Math.round((nw.debt || 0) * 100) / 100, net: Math.round((nw.net || 0) * 100) / 100 }
    const list = (S.netWorthSnapshots || []).filter(x => x.date !== date)
    list.push(row)
    S.netWorthSnapshots = list.sort((a,b) => String(a.date).localeCompare(String(b.date))).slice(-370)
  }

  const repairedStaleTxFields = App._repairStaleDerivedTxFields()
  const repairedInstallmentLedgerAmounts = App._repairInstallmentLedgerAmounts()
  App.ensureLedgerBaselines(false)
  App.recalculateWalletBalances({ save:false, recordSnapshot:true })
  if (repairedInstallmentLedgerAmounts > 0 || repairedStaleTxFields > 0) persist()


  // ── Validation / import / backup status ─────────────────────

  App._rewardEstimateForTx = function(tx) {
    const card = walletById(tx.walletId)
    if (!card || card.type !== 'credit' || tx.type !== 'expense') return null
    const rewardTx = { ...tx, amount: App.getBenefitCalculationAmount?.(tx) ?? Number(tx.amount || 0) }
    // This value is written onto the tx and persisted — always slim it (single
    // choke point for all _rewardEstimateForTx callers) to keep localStorage small.
    if (Array.isArray(tx.rewardRuleIds) && App.calculateSelectedRewardEstimate) {
      const estimate = App.calculateSelectedRewardEstimate(rewardTx, tx.rewardRuleIds)
      return estimate && (estimate.points || estimate.cashback || estimate.rules?.length)
        ? App._slimRewardEstimate(App.decorateRewardEstimateValues?.(card.id, estimate) || estimate)
        : null
    }
    const benefit = App._benefit?.(card.id) || S.ccBenefits?.[card.id] || {}
    const reward = Calc.getCardRewards ? Calc.getCardRewards([rewardTx], benefit) : { points:0, cashback:0 }
    if (!reward.points && !reward.cashback) return null
    return App._slimRewardEstimate(App.decorateRewardEstimateValues?.(card.id, {
      points: Number(reward.points || 0),
      cashback: Math.round(Number(reward.cashback || 0) * 100) / 100,
      status:'estimated',
      calculatedAt: localNow(),
      source:'legacy',
    }) || null)
  }

  // An instant discount only exists on a credit card expense. Any other type or
  // wallet must not keep the gross/discount pair: the edit form pre-fills
  // benefitBaseAmount, so a stale one would bring back the old gross amount.
  App._clearInstantDiscountFields = function(tx) {
    if (!tx) return tx
    delete tx.benefitBaseAmount
    delete tx.instantDiscountAmount
    return tx
  }

  App._applyInstantDiscountToTx = function(tx, grossAmount = null) {
    if (!tx) return tx
    if (tx.type !== 'expense') return App._clearInstantDiscountFields(tx)
    const wallet = walletById(tx.walletId)
    if (!wallet || wallet.type !== 'credit') return App._clearInstantDiscountFields(tx)
    const gross = round2(Number(grossAmount ?? tx.benefitBaseAmount ?? tx.amount ?? 0))
    const discount = Math.min(gross, Math.max(0, round2(Number(tx.rewardEstimate?.discount || 0))))
    if (discount > 0) {
      tx.benefitBaseAmount = gross
      tx.instantDiscountAmount = discount
      tx.amount = round2(Math.max(0, gross - discount))
    } else {
      delete tx.benefitBaseAmount
      delete tx.instantDiscountAmount
    }
    return tx
  }

  // Reward caps and threshold triggers are scoped by card and statement cycle.
  // Replaying only those cycles preserves durable ordering while avoiding a
  // full transaction scan for every ordinary save.
  App.getAffectedRewardTransactionIds = function({ changedTxs = [], previousTxs = [] } = {}) {
    const seeds = [...(Array.isArray(changedTxs) ? changedTxs : [changedTxs]), ...(Array.isArray(previousTxs) ? previousTxs : [previousTxs])].filter(Boolean)
    const cardIds = new Set(seeds.map(tx => String(tx.walletId || '')).filter(Boolean))
    if (!cardIds.size) return []
    const rules = typeof App.ensureCCBenefitRulesState === 'function' ? (App.ensureCCBenefitRulesState(), S.ccBenefitRules || []) : []
    const cycles = []
    cardIds.forEach(cardId => {
      const cardRules = rules.filter(rule => String(rule.cardId || '') === cardId && rule.active !== false)
      const cardSeeds = seeds.filter(tx => String(tx.walletId || '') === cardId)
      const dates = cardSeeds.map(tx => App._resolveBenefitTxDate?.(tx) || String(tx.date || '').slice(0, 10)).filter(Boolean)
      const cycleRules = cardRules.length ? cardRules : [null]
      cycleRules.forEach(rule => dates.forEach(effectiveDate => {
        const cycle = App.getCyclePeriodForDate(cardId, effectiveDate, rule) || {}
        if (cycle.start && cycle.end) cycles.push({ cardId, start: cycle.start, end: cycle.end })
      }))
    })
    const transactionIds = new Set()
    ;(S.transactions || []).forEach(tx => {
      const cardId = String(tx.walletId || '')
      if (!cardIds.has(cardId)) return
      const effectiveDate = App._resolveBenefitTxDate?.(tx) || String(tx.date || '').slice(0, 10)
      if (cycles.some(cycle => cycle.cardId === cardId && effectiveDate >= cycle.start && effectiveDate <= cycle.end)) {
        if (tx.id) transactionIds.add(tx.id)
      }
    })
    seeds.forEach(tx => { if (tx.id) transactionIds.add(tx.id) })
    return [...transactionIds]
  }

  App.refreshTransactionRewardEstimates = function(options = {}) {
    App.invalidateDerivedState?.('reward-refresh')
    const save = options?.save === true
    const txs = Array.isArray(S.transactions) ? S.transactions : []
    const transactionIds = Array.isArray(options?.transactionIds) ? new Set(options.transactionIds.map(String)) : null
    const targetTxs = transactionIds ? txs.filter(tx => transactionIds.has(String(tx.id || ''))) : txs
    let changed = 0
    targetTxs.forEach(tx => {
      const before = tx?.rewardEstimate ? JSON.stringify(tx.rewardEstimate) : ''
      const next = App._rewardEstimateForTx?.(tx) || null
      if (next) tx.rewardEstimate = next
      else if ('rewardEstimate' in tx) delete tx.rewardEstimate
      const after = tx?.rewardEstimate ? JSON.stringify(tx.rewardEstimate) : ''
      if (before !== after) changed += 1
    })
    App.invalidateDerivedState?.('reward-refresh-complete')
    if (save) {
      try { persist() } catch (_) {}
    }
    return changed
  }

  function normalizeSharedExpenseDraft(draft = {}) {
    const amount = round2(Number(draft.amount || 0))
    const raw = draft.sharedExpense || {}
    const enabled = draft.type === 'expense' && raw.enabled === true && draft.isInstallment !== true && amount > 0
    if (!enabled) return { enabled:false, peopleCount:2, myShare:0, reimbursableAmount:0, status:'pending' }
    const peopleCount = Math.max(1, Math.min(99, Math.round(Number(raw.peopleCount || 2))))
    const equalShare = peopleCount > 1 ? round2(amount / peopleCount) : 0
    const rawMyShare = Number(raw.myShare)
    const myShare = Number.isFinite(rawMyShare)
      ? round2(Math.max(0, Math.min(amount, rawMyShare)))
      : equalShare
    return {
      enabled:true,
      mode: Math.abs(myShare - equalShare) > 0.005 ? 'custom' : 'equal',
      peopleCount,
      myShare,
      reimbursableAmount: round2(Math.max(0, amount - myShare)),
      status: raw.status === 'settled' || raw.status === 'partial' ? raw.status : 'pending',
    }
  }

  App._normalizeSharedExpenseDraft = normalizeSharedExpenseDraft
  App._sharedExpenseFromTx = function(tx = {}) {
    const shared = tx.sharedExpense || {}
    const enabled = tx.type === 'expense' && shared.enabled === true
    const amount = round2(Number(tx.amount || 0))
    const myShare = enabled
      ? round2(Number(shared.myShare ?? tx.ledgerAmount ?? amount))
      : round2(Number(tx.ledgerAmount ?? amount))
    const normalized = normalizeSharedExpenseDraft({
      type: 'expense',
      amount,
      sharedExpense: {
        ...shared,
        enabled,
        peopleCount: shared.peopleCount || 2,
        myShare,
        mode: 'equal',
      },
    })
    normalized.reimbursedAmount = round2(Number(shared.reimbursedAmount || 0))
    normalized.remainingReimbursableAmount = round2(Math.max(0, Number(shared.remainingReimbursableAmount ?? normalized.reimbursableAmount) || 0))
    return normalized
  }

  App.isReimbursementTx = function(tx) {
    return !!tx?.reimbursesSharedExpenseTxId
      || tx?.incomeTreatment === 'reimbursement'
      || tx?.reimbursementSource === 'quick_shared'
      || tx?.reimbursementSource === 'split_bill'
  }

  App.getSharedExpenseReimbursements = function(txId, opts = {}) {
    const { fromSplitPersonId = '', splitBillId = '', includeScheduled = false } = opts || {}
    return (S.transactions || []).filter(t => {
      if (!App.isReimbursementTx(t) || t.reimbursesSharedExpenseTxId !== txId) return false
      if (fromSplitPersonId && t.fromSplitPersonId !== fromSplitPersonId) return false
      if (splitBillId && (t.reimbursementSplitBillId || t.splitBillId || '') !== splitBillId) return false
      if (!includeScheduled && typeof App._isPostedTx === 'function' && !App._isPostedTx(t)) return false
      return true
    })
  }

  App.getSharedReceivableForTx = function(txId) {
    const tx = (S.transactions || []).find(t => t.id === txId)
    if (!tx) {
      const reimbursements = App.getSharedExpenseReimbursements?.(txId) || []
      return { source:'missing', grossPaid:0, personalShare:0, expectedReimbursement:0, received:round2(reimbursements.reduce((s,t)=>s+Number(t.amount||0),0)), remaining:0, status:'orphaned', reimbursements }
    }
    if (tx.type !== 'expense') return null

    let source = 'none'
    let grossPaid = round2(Number(tx.amount || 0))
    let personalShare = round2(Number(tx.ledgerAmount ?? tx.amount ?? 0))
    let expectedReimbursement = 0
    let splitBillId = tx.splitBillId || ''
    let ownerPersonId = tx.splitBillOwnerPersonId || ''
    let warnings = []
    let transferSettlements = []

    if (tx.splitBillId) {
      source = 'split_bill'
      const link = App.getSplitBillLinkStateByTxId?.(tx.id) || null
      const expected = link?.expected || null
      if (expected) {
        grossPaid = round2(Number(expected.paidAmount || grossPaid))
        personalShare = round2(Number(expected.shareAmount ?? personalShare))
        expectedReimbursement = round2(Math.max(0, Number(expected.reimbursableAmount || 0)))
        ownerPersonId = expected.ownerId || ownerPersonId
      } else {
        expectedReimbursement = round2(Math.max(0, grossPaid - personalShare))
      }
      if (link?.status && !['linked','mismatch'].includes(link.status)) warnings.push(link.message || link.status)
      if (link?.status === 'mismatch') warnings.push(link.message || 'ข้อมูลหารบิลกับรายการจ่ายยังไม่ตรงกัน')

      const bill = typeof SbStore !== 'undefined' && splitBillId ? SbStore.getBill(splitBillId) : null
      const result = bill && typeof SplitBillCalc !== 'undefined' ? SplitBillCalc.calcResult(bill) : null
      if (result?.transfers?.length) {
        transferSettlements = result.transfers
          .filter(t => !ownerPersonId || t.to === ownerPersonId)
          .map(t => {
            const reimbursements = App.getSharedExpenseReimbursements(tx.id, { fromSplitPersonId:t.from, splitBillId })
            const received = round2(reimbursements.reduce((s,row)=>s+Number(row.amount||0),0))
            const expected = round2(Number(t.amount || 0))
            const remaining = round2(Math.max(0, expected - received))
            const status = received > expected + 0.005 ? 'over_reimbursed' : remaining <= 0.005 ? 'settled' : received > 0 ? 'partial' : 'pending'
            return { ...t, expected, received, remaining, status, reimbursements }
          })
      }
    } else if (tx.sharedExpense?.enabled) {
      source = 'quick'
      const shared = App._sharedExpenseFromTx?.(tx) || tx.sharedExpense
      personalShare = round2(Number(shared.myShare ?? personalShare))
      expectedReimbursement = round2(Number(shared.reimbursableAmount ?? Math.max(0, grossPaid - personalShare)))
    }

    if (source === 'none') return null
    const reimbursements = App.getSharedExpenseReimbursements(tx.id)
    const received = round2(reimbursements.reduce((sum, row) => sum + Number(row.amount || 0), 0))
    const remaining = round2(Math.max(0, expectedReimbursement - received))
    const status = received > expectedReimbursement + 0.005
      ? 'over_reimbursed'
      : remaining <= 0.005
        ? 'settled'
        : received > 0 ? 'partial' : 'pending'
    return { source, grossPaid, personalShare, expectedReimbursement, received, remaining, status, reimbursements, splitBillId, ownerPersonId, warnings, transferSettlements }
  }

  App.getSharedExpenseSettlement = function(txId) {
    const s = App.getSharedReceivableForTx?.(txId)
    if (!s || s.source === 'none' || s.source === 'missing') return null
    return { expected:s.expectedReimbursement, received:s.received, remaining:s.remaining, status:s.status, reimbursements:s.reimbursements, source:s.source }
  }

  App._syncSharedExpenseSettlement = function(txId) {
    const parent = (S.transactions || []).find(t => t.id === txId)
    const settlement = App.getSharedReceivableForTx?.(txId)
    if (!parent || !settlement) return settlement || null
    if (parent.sharedExpense?.enabled) {
      parent.sharedExpense.reimbursedAmount = settlement.received
      parent.sharedExpense.remainingReimbursableAmount = settlement.remaining
      parent.sharedExpense.status = settlement.status
    }
    parent.reimbursementStatus = settlement.status
    parent.reimbursedAmount = settlement.received
    parent.remainingReimbursableAmount = settlement.remaining
    return settlement
  }

  function normalizeShortcutExternalCapture(value) {
    const raw = value && typeof value === 'object' ? value : null
    const captureId = String(raw?.captureId || raw?.capture_id || '').trim()
    if (!captureId) return undefined
    const dedupeVersion = Number(raw?.dedupeVersion ?? raw?.dedupe_version ?? 1)
    const dedupeKey = String(raw?.dedupeKey || raw?.dedupe_key || '').trim()
    if (!Number.isSafeInteger(dedupeVersion) || dedupeVersion < 1 || !/^[0-9a-f]{64}$/.test(dedupeKey)) return undefined
    return {
      provider: String(raw?.provider || raw?.source || 'shortcut').trim().slice(0, 64),
      captureId,
      dedupeVersion,
      dedupeKey,
    }
  }

  function cleanTxFromDraft(id) {
    const existingTx = (S.transactions || []).find(row => row.id === id)
    const externalCapture = normalizeShortcutExternalCapture(S.tx?.externalCapture || existingTx?.externalCapture)
    const wallet = walletById(S.tx.walletId)
    const useRewardRules = !!(wallet && wallet.type === 'credit' && S.tx.type === 'expense')
    let sharedExpense = normalizeSharedExpenseDraft(S.tx)
    const grossAmount = round2(Number(S.tx.amount || 0))
    let rewardRuleIds = useRewardRules && Array.isArray(S.tx.rewardRuleIds) ? [...new Set(S.tx.rewardRuleIds.filter(Boolean))] : []
    const rewardDraft = useRewardRules
      ? {
        id,
        type: 'expense',
        amount: Number(S.tx.amount || 0),
        walletId: S.tx.walletId,
        categoryId: S.tx.categoryId || '',
        merchant: S.tx.merchant || '',
        note: S.tx.note || '',
        date: S.tx.date || today(),
        benefitDateOverride: S.tx.benefitDateOverride || '',
        channel: S.tx.channel || '',
      }
      : null
    if (useRewardRules && S.tx.rewardRulesTouched !== true && App.getOptimalBenefitSelection) {
      const optimal = App.getOptimalBenefitSelection(rewardDraft)
      if (optimal?.selectedRuleIds?.length) rewardRuleIds = [...new Set(optimal.selectedRuleIds.filter(Boolean))]
    }
    if (useRewardRules && rewardDraft) {
      const disabledIds = new Set((App.getSuggestedBenefitRules?.(rewardDraft) || []).filter(rule => rule.fullyUsed).map(rule => rule.id))
      if (disabledIds.size) rewardRuleIds = rewardRuleIds.filter(id => !disabledIds.has(id))
    }
    const paybackBillId = S.tx.type === 'expense' ? (S.tx.splitBillPaybackId || '') : ''
    const tx = {
      id,
      type: S.tx.type,
      amount: grossAmount,
      walletId: S.tx.walletId,
      toWalletId: S.tx.toWalletId || undefined,
      categoryId: S.tx.categoryId || undefined,
      merchant: S.tx.type === 'transfer' ? '' : (() => {
        const raw = String(S.tx.merchant || '').trim()
        if (!raw) return ''
        const canonical = (S.merchants || []).find(m => String(m.name || '').trim().toLowerCase() === raw.toLowerCase())
        return canonical ? canonical.name : raw
      })(),
      channel: S.tx.type === 'expense' ? String(S.tx.channel || '').trim() : '',
      note: S.tx.note || '',
      date: S.tx.date || today(),
      createdAt: existingTx?.createdAt || new Date().toISOString(),
      createdSequence: existingTx?.createdSequence || nextTransactionCreationSequence(),
      scheduled: String(S.tx.date || today()) > today(),
      benefitDateOverride: S.tx.benefitDateOverride || undefined,
      isRecurring: !!S.tx.isRecurring,
      isInstallment: !!S.tx.isInstallment,
      reimbursesSharedExpenseTxId: S.tx.reimbursesSharedExpenseTxId || undefined,
      reimbursementSource: S.tx.reimbursesSharedExpenseTxId
        ? (S.tx.reimbursementSource || (S.tx.splitBillId ? 'split_bill' : 'quick_shared'))
        : undefined,
      // A card credit stays one while it is money into a credit card.
      incomeTreatment: S.tx.reimbursesSharedExpenseTxId ? 'reimbursement'
        : S.tx.type === 'income' && existingTx && Calc.isCardCreditTx?.(existingTx) && (S.wallets || []).find(w => w.id === S.tx.walletId)?.type === 'credit' ? 'card_credit' : undefined,
      fromSplitPersonId: S.tx.reimbursesSharedExpenseTxId || paybackBillId ? (S.tx.fromSplitPersonId || undefined) : undefined,
      toSplitPersonId: S.tx.reimbursesSharedExpenseTxId || paybackBillId ? (S.tx.toSplitPersonId || undefined) : undefined,
      // Paying a friend back for a split bill (split_bill.js App._sbOpenPayback).
      splitBillPaybackId: paybackBillId || undefined,
      splitBillId: S.tx.type === 'expense' ? (S.tx.splitBillId || undefined) : undefined,
      reimbursementSplitBillId: S.tx.reimbursesSharedExpenseTxId ? (S.tx.reimbursementSplitBillId || S.tx.splitBillId || undefined) : undefined,
      splitBillOwnerPersonId: S.tx.type === 'expense' ? (S.tx.splitBillOwnerPersonId || undefined) : undefined,
      rewardRuleIds,
      rewardRulesTouched: useRewardRules ? S.tx.rewardRulesTouched === true : undefined,
      rewardIncludePoints: S.tx.rewardIncludePoints !== false,
      rewardIncludeCashback: S.tx.rewardIncludeCashback !== false,
      externalCapture,
    }
    const reward = App._rewardEstimateForTx(tx)
    if (reward) tx.rewardEstimate = reward
    App._applyInstantDiscountToTx?.(tx, grossAmount)
    if (tx.type === 'expense' && sharedExpense.enabled && Number(tx.instantDiscountAmount || 0) > 0) {
      sharedExpense = normalizeSharedExpenseDraft({ ...S.tx, amount: tx.amount })
    }
    if (tx.type === 'expense' && tx.splitBillId) {
      tx.sharedExpense = null
      tx.ledgerAmount = round2(Math.max(0, Number(S.tx.splitBillOwnerShare ?? tx.amount) || 0))
    } else if (tx.type === 'expense' && sharedExpense.enabled) {
      tx.sharedExpense = sharedExpense
      tx.ledgerAmount = sharedExpense.myShare
    } else {
      tx.sharedExpense = null
      if (tx.type === 'expense') tx.ledgerAmount = App.getLedgerAmountForTx(tx)
    }
    return tx
  }

  // Fields that cleanTxFromDraft derives afresh on every save. An edit keeps the
  // row's other saved fields, but one of these that the new draft no longer
  // carries is stale (a type or wallet change) and must not survive the merge.
  const EDIT_DERIVED_TX_FIELDS = ['ledgerAmount', 'benefitBaseAmount', 'instantDiscountAmount', 'rewardEstimate']
  App._mergeEditedTx = function(previous, next) {
    const merged = { ...(previous || {}), ...(next || {}) }
    EDIT_DERIVED_TX_FIELDS.forEach(key => {
      if (next?.[key] === undefined) delete merged[key]
    })
    return merged
  }

  // Undo of a one-tap repeat: the row goes, balances and rewards follow.
  App._undoSavedTx = function (id) {
    const before = S.transactions || []
    if (!before.some(row => row.id === id)) return
    S.transactions = before.filter(row => row.id !== id)
    App.refreshTransactionRewardEstimates?.()
    App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
    persist('transaction-undo')
    App.render?.()
  }

  App.saveTx = function(forceSkipDuplicateCheck) {
    if (typeof MT_BOOT_FAST_LEDGER !== 'undefined') MT_BOOT_FAST_LEDGER = false
    // Keep the rapid double-submit and duplicate warning at the transaction
    // boundary itself so later feature packs cannot accidentally bypass it.
    if (App._txSaveInProgress) return false
    App._txSaveInProgress = true
    if (typeof setTimeout === 'function') {
      setTimeout(() => { App._txSaveInProgress = false }, 600)
    }

    const isEdit = S.txMode === 'edit' && !!S.editingTxId
    if (!forceSkipDuplicateCheck && !isEdit && typeof App._detectDuplicateTx === 'function') {
      const duplicateDraft = { ...S.tx, amount: Number(S.tx?.amount || 0) }
      const duplicate = App._detectDuplicateTx(duplicateDraft, null)
      if (duplicate) {
        const wallet = (S.wallets || []).find(row => row.id === duplicate.walletId)
        const duplicateDescription = [
          duplicate.merchant,
          Calc.fmt(duplicate.amount),
          duplicate.date,
          wallet?.name,
        ].filter(Boolean).join(' · ')
        App.showConfirm?.({
          title: 'รายการที่คล้ายกัน',
          body: `พบรายการที่ตรงกัน:\n${duplicateDescription}\n\nต้องการบันทึกซ้ำหรือไม่?`,
          confirmLabel: 'บันทึกต่อไป',
          onConfirm: () => {
            App._txSaveInProgress = false
            App.saveTx(true)
          },
          onCancel: () => { App._txSaveInProgress = false },
        })
        return false
      }
    }

    let saved = false
    const draftForRetry = S.tx ? cloneCommitValue(S.tx) : null
    const formForRetry = { txMode:S.txMode, editingTxId:S.editingTxId }
    const beforeTxIds = new Set((S.transactions || []).map(t => t.id))
    const beforeRecIds = new Set((S.recurring || []).map(r => r.id))
    const transactionDirtyKeys = ['transactions', 'wallets', 'merchants', 'recurring', 'bnplPlans', 'splitBills', 'splitPeople', 'netWorthSnapshots']
    const commitTransaction = (dirtyKeys = transactionDirtyKeys) => commitMutation({
      mutate: () => {},
      persist: () => persist('transaction', { dirtyKeys: dirtyKeys }),
      onSuccess: () => { saved = true },
      // Storage rolled back the durable snapshot; restore financial state while
      // keeping the draft and open form available for another attempt.
      rollback: () => {
        Object.assign(S, Storage.init())
        if (draftForRetry) S.tx = cloneCommitValue(draftForRetry)
        Object.assign(S, formForRetry)
      },
    })
    const draft = { ...S.tx, amount:Number(S.tx.amount || 0) }
    const externalCapture = typeof normalizeShortcutExternalCapture === 'function'
      ? normalizeShortcutExternalCapture(draft.externalCapture)
      : undefined
    const modeBefore = S.txMode
    const resetAfterSaveChrome = () => {
      try { document.activeElement?.blur?.() } catch (_) {}
      try { document.body?.classList.remove('keyboard-open') } catch (_) {}
    }
    if (draft.isRecurring) {
      App._initRecurringLiteDefaults?.()
      Object.assign(draft, {
        recurrenceType: S.tx.recurrenceType,
        recurringDayOfMonth: S.tx.recurringDayOfMonth,
        durationMonths: S.tx.durationMonths,
        everyDays: S.tx.everyDays,
      })
    }
    try {
      const err = App.validateTransactionDraft(draft, { isEdit, editingTxId: S.editingTxId })
      if (err) {
        // Nothing was saved, so the next tap (right after picking the category
        // that was missing) is a new attempt, not a double submit.
        App._txSaveInProgress = false
        // A missing category is shown on the category row itself, which is
        // scrolled into view, instead of only in a toast.
        if (!draft.categoryId && /หมวดหมู่/.test(err) && document.getElementById('cat-grid')) {
          App._showFieldError('cat-grid', 'เลือกหมวดหมู่ก่อนบันทึก')
          return false
        }
        toast(err, 'error'); return false
      }
      if (externalCapture && (draft.isRecurring || draft.isInstallment)) {
        toast('รายการจาก Shortcut ต้องบันทึกเป็นรายการเดียว ไม่รองรับรายการประจำหรือผ่อนหลายงวด', 'error')
        return false
      }
      if (externalCapture && !isEdit) {
        const existingCapture = (S.transactions || []).find(tx =>
          tx.id !== S.editingTxId && tx.externalCapture?.captureId === externalCapture.captureId,
        )
        if (existingCapture) {
          toast('รายการจาก Shortcut นี้ถูกบันทึกแล้ว', 'warn')
          return false
        }
      }
      if (draft.type === 'income' && draft.reimbursesSharedExpenseTxId) {
        const parentSettlement = App.getSharedReceivableForTx?.(draft.reimbursesSharedExpenseTxId)
        const currentEditingAmount = isEdit
          ? Number((S.transactions || []).find(t => t.id === S.editingTxId)?.amount || 0)
          : 0
        const maxSafe = round2(Number(parentSettlement?.remaining || 0) + currentEditingAmount)
        if (maxSafe >= 0 && Number(draft.amount || 0) > maxSafe + 0.005 && S.tx.allowOverReimbursement !== true) {
          S.tx.allowOverReimbursement = true
          toast(`ยอดรับคืนเกินยอดค้าง ${money(Number(draft.amount || 0) - maxSafe)} กดบันทึกอีกครั้งเพื่อยืนยัน`, 'warn')
          return false
        }
      }

      const months = S.tx.isInstallment
        ? App._normalizeInstallmentCount(S.tx.installmentMonths, 2)
        : 0
      if (!isEdit && S.tx.type === 'expense' && S.tx.isInstallment && months >= 2) {
        const total = Number(S.tx.amount || 0)
        const base = Math.floor((total / months) * 100) / 100
        let allocated = 0
        const groupId = Calc.genId()
        const baseDate = S.tx.date || today()
        const sequenceBase = nextTransactionCreationSequence()
        const txs = []
        for (let i = 0; i < months; i++) {
          const amount = i === months - 1 ? Math.round((total - allocated) * 100) / 100 : base
          allocated += amount
          const tx = cleanTxFromDraft(Calc.genId())
          Object.assign(tx, {
            amount,
            date: addMonths(baseDate, i),
            installmentGroupId: groupId,
            installmentNo: i + 1,
            installmentMonths: months,
            installmentTotalAmount: total,
            scheduled: addMonths(baseDate, i) > today(),
            createdSequence: sequenceBase + i,
          })
          delete tx.benefitBaseAmount
          delete tx.instantDiscountAmount
          delete tx.rewardEstimate
          const shiftOption = App.getBenefitCycleShiftOption?.(tx)
          if (!shiftOption?.available || tx.benefitDateOverride !== shiftOption.nextCycleStart) delete tx.benefitDateOverride
          const reward = App._rewardEstimateForTx(tx)
          if (reward) tx.rewardEstimate = reward
          App._applyInstantDiscountToTx?.(tx, amount)
          // Recompute it after splitting the installment so each row uses its own month amount.
          delete tx.ledgerAmount
          tx.ledgerAmount = App.getLedgerAmountForTx?.(tx)
          txs.push(tx)
        }
        S.transactions.unshift(...txs)
        App._registerMerchantFromTx?.(txs[0])
        const transactionIds = App.getAffectedRewardTransactionIds?.({ changedTxs: txs }) || txs.map(row => row.id)
        App.refreshTransactionRewardEstimates?.({ transactionIds })
        if (!commitTransaction()) {
          App._txSaveInProgress = false
          return false
        }
        resetAfterSaveChrome()
        App.closeOverlay('overlay-add-tx')
        if (S.txMode === 'add') {
          App.showPage('transactions')
          App._syncPageChrome?.('transactions')
        }
        else App.render()
        toast(`สร้างรายการผ่อน ${months} งวดแล้ว`, 'success')
        App._flashTxRow?.(txs[0]?.id)
        S.txMode = 'add'; S.editingTxId = null
        return true
      }

      const tx = cleanTxFromDraft(isEdit ? S.editingTxId : (externalCapture ? `shortcut:${externalCapture.captureId}` : Calc.genId()))
      const previousTx = isEdit ? (S.transactions || []).find(t => t.id === S.editingTxId) : null
      if (isEdit) {
        const idx = S.transactions.findIndex(t => t.id === S.editingTxId)
        if (idx >= 0) S.transactions[idx] = App._mergeEditedTx(S.transactions[idx], tx)
      } else {
        S.transactions.unshift(tx)
      }
      if (tx.type === 'income' && tx.reimbursesSharedExpenseTxId) {
        App._syncSharedExpenseSettlement?.(tx.reimbursesSharedExpenseTxId)
      }
      if (previousTx?.reimbursesSharedExpenseTxId && previousTx.reimbursesSharedExpenseTxId !== tx.reimbursesSharedExpenseTxId) {
        App._syncSharedExpenseSettlement?.(previousTx.reimbursesSharedExpenseTxId)
      }
      if (tx.type === 'expense' && tx.splitBillId) {
        App.linkSplitBillToTransaction?.(tx.splitBillId, tx.id, { save:false })
      }
      App._registerMerchantFromTx?.(tx)
      const transactionIds = App.getAffectedRewardTransactionIds?.({ changedTxs: [tx], previousTxs: [previousTx] }) || [tx.id]
      App.refreshTransactionRewardEstimates?.({ transactionIds })

      // Create BNPL plan when saving a new expense on a BNPL wallet with installments
      if (!isEdit && tx.type === 'expense' && typeof BNPL !== 'undefined') {
        const _bnplWallet = (S.wallets || []).find(w => w.id === tx.walletId)
        const _bnplN = BNPL.calc?.normalizeInstallments?.(draft.bnplInstallments, 2) || null
        if (_bnplWallet?.type === 'bnpl' && _bnplN !== null) {
          const _bnplResult = BNPL.store.createPlan({ walletId: tx.walletId, txId: tx.id, merchant: tx.merchant || '', purchaseDate: tx.date, totalAmount: Number(tx.amount), installments: _bnplN }, { save:false })
          if (_bnplResult?.error) {
            S.transactions = (S.transactions || []).filter(row => row.id !== tx.id)
            toast('สร้างแผน BNPL ไม่สำเร็จ กรุณาตรวจสอบจำนวนงวด', 'error')
            return false
          }
        }
      }

      let createdRecurring = null
      if (modeBefore !== 'edit' && draft.isRecurring && draft.type === 'expense') {
        const createdTx = (S.transactions || []).find(t => {
          if (beforeTxIds.has(t.id) || t.type !== draft.type || t.walletId !== draft.walletId) return false
          const txBaseAmount = App.getBenefitCalculationAmount?.(t) ?? Number(t.amount || 0)
          return Math.abs(Number(txBaseAmount || 0) - Number(draft.amount || 0)) < 0.01
        })
        createdRecurring = App._createRecurringFromDraft?.({ ...draft, amount: Number(draft.amount || 0), _savedTxId: createdTx?.id }) || null
        if (createdRecurring) S.recurring.push(createdRecurring)
        if (createdTx && createdRecurring) {
          const startDate = draft.date || createdTx.date || today()
          createdRecurring.startDate = startDate
          if (createdRecurring.durationMonths && !createdRecurring.totalOccurrences) createdRecurring.totalOccurrences = Number(createdRecurring.durationMonths)
          if (createdRecurring.recurrenceType === 'monthly' && !createdRecurring.recurringDayOfMonth) createdRecurring.recurringDayOfMonth = Number(draft.recurringDayOfMonth || String(startDate).slice(-2)) || 1
          const scheduledDate = App._recurringOccurrenceDate?.(createdRecurring, 1) || createdRecurring.nextDueDate || startDate
          createdTx.sourceRecurringId = createdRecurring.id
          createdTx.recurringDueDate = scheduledDate
          createdTx.recurringOccurrenceNo = 1
          createdTx.recurringInstanceKey = App._recurringInstanceKey?.(createdRecurring.id, 1, scheduledDate) || `${createdRecurring.id}__1__${scheduledDate}`
          createdTx.isRecurring = true
          App._updateRecurringNext?.(createdRecurring)
          App.refreshTransactionRewardEstimates?.()
        }
      }

      if (!commitTransaction()) {
        App._txSaveInProgress = false
        return false
      }
      resetAfterSaveChrome()
      App.closeOverlay('overlay-add-tx')
      // Added from a wallet's screen (its quick actions): stay there, where
      // the new row shows, instead of jumping to the transactions page.
      const walletScreenId = !isEdit && document.getElementById('sub-screen')?.classList.contains('open')
        ? (document.querySelector('#sub-screen .wallet-detail-screen')?.dataset.walletId || '')
        : ''
      if (isEdit) App.render()
      else if (walletScreenId) {
        App.render()
        App.openWalletDetail?.(walletScreenId, false)
      } else {
        // Stay on the page the + was tapped on. Jumping to the transactions
        // page was undone a moment later by the sheet's own step back in the
        // history, which also closed the undo bar.
        App.render()
      }
      if (createdRecurring) toast('บันทึกรายการและสร้างรายการประจำแล้ว', 'success')
      else {
        // P1-11: say where it went (the row flashes) and offer a way back in.
        const savedId = tx.id
        if (draft._repeat && !isEdit) App._withUndo(`จดแล้ว ${tx.merchant || App._findCat?.(tx.categoryId)?.label || ''} ${money(draft.amount)}`, () => App._undoSavedTx(savedId), () => {})
        else toast(isEdit ? 'แก้ไขรายการแล้ว' : 'บันทึกรายการแล้ว', 'success', {
          action: { label: 'แก้ไข', run: () => App.openEditTx?.(savedId) },
        })
        App._flashTxRow?.(savedId)
      }
      if (createdRecurring) App.openRecurringScreen?.()
      S.txMode = 'add'; S.editingTxId = null
    } catch (err) {
      console.error('saveTx failed', err)
      toast(`บันทึกรายการไม่สำเร็จ: ${err?.message || err}`, 'error')
      console.warn('V6.5 recurring metadata sync failed', err)
      App._txSaveInProgress = false
    }
    return saved
  }

  function isValidImportDate(value) {
    const text = String(value || '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
    const parsed = new Date(`${text}T00:00:00Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text
  }

  App._validateImportPayload = function(data) {
    const errors = [], warnings = []
    if (!data || typeof data !== 'object') errors.push('ไฟล์ไม่ใช่ JSON object')
    if (!Array.isArray(data?.transactions)) errors.push('ไม่พบ transactions')
    if (!Array.isArray(data?.wallets)) errors.push('ไม่พบ wallets')
    if (errors.length) return { ok:false, errors, warnings, data:null }
    const walletIds = new Set(data.wallets.map(w => w.id).filter(Boolean))
    const validTypes = new Set(['income','expense','transfer','cc_payment','bnpl_payment','investment_buy','investment_sell','investment_adjust'])
    const transactions = data.transactions.filter(t => {
      if (!validTypes.has(t.type)) { warnings.push(`ข้ามรายการ type ผิด: ${t.type}`); return false }
      const amount = Number(t.amount)
      if (!Number.isFinite(amount) || !App._isSafeMoneyAmount(amount) || (!(amount > 0) && !['investment_adjust'].includes(t.type))) { warnings.push('ข้ามรายการจำนวนเงินไม่ถูกต้อง'); return false }
      if (!isValidImportDate(t.date)) { warnings.push('ข้ามรายการวันที่ไม่ถูกต้อง'); return false }
      const referenceIssues = window.MTLedger?.validateTransactionWalletReferences?.(t, walletIds) || []
      if (referenceIssues.length) { warnings.push('ข้ามรายการที่อ้างอิงกระเป๋าไม่ครบถ้วนหรือไม่พบ'); return false }
      if (t.isInstallment) {
        const installmentNo = Number(t.installmentNo)
        const installmentMonths = App._normalizeInstallmentCount(t.installmentMonths, 2)
        if (!t.installmentGroupId || installmentMonths === null || !Number.isSafeInteger(installmentNo) || installmentNo < 1 || installmentNo > installmentMonths) {
          warnings.push('ข้ามรายการผ่อนที่มี metadata ไม่ครบถ้วน')
          return false
        }
      }
      if (t.installmentGroupId && !t.isInstallment) {
        warnings.push('ข้ามรายการผ่อนที่ไม่มี isInstallment flag')
        return false
      }
      if (t.type === 'transfer' && (!t.walletId || !t.toWalletId || t.walletId === t.toWalletId)) {
        warnings.push('ข้ามรายการโอนที่ไม่มีกระเป๋าต้นทาง/ปลายทางครบถ้วน'); return false
      }
      if (['cc_payment', 'bnpl_payment'].includes(t.type) && (!t.walletId || !t.toWalletId)) {
        warnings.push('ข้ามรายการชำระหนี้ที่ไม่มีกระเป๋าต้นทาง/ปลายทางครบถ้วน'); return false
      }
      return true
    })
    return { ok:true, errors, warnings, originalTransactionCount: data.transactions.length, data:{ ...data, transactions } }
  }

  App.saveCCPay = function() {
    if (typeof MT_BOOT_FAST_LEDGER !== 'undefined') MT_BOOT_FAST_LEDGER = false
    const parsePayNumber = value => Number(String(value || '0').replace(/,/g, '')) || 0
    const isSafeAmount = value => typeof App._isSafeMoneyAmount === 'function'
      ? App._isSafeMoneyAmount(value)
      : (typeof Calc !== 'undefined' && typeof Calc.isSafeMoneyAmount === 'function'
        ? Calc.isSafeMoneyAmount(value)
        : Number.isFinite(Number(value)) && Number.isSafeInteger(Math.round(Number(value) * 100)))
    const editId = S.editingCCPaymentId
    const existingTx = editId
      ? (S.transactions || []).find(t => t.id === editId && t.type === 'cc_payment')
      : null
    const sourceId = document.getElementById('cc-pay-wallet')?.value
    const amount = parsePayNumber(document.getElementById('cc-pay-amount')?.value)
    const hasDiscount = !!document.getElementById('cc-pay-has-discount')?.classList?.contains('on')
    const rawDiscount = hasDiscount ? parsePayNumber(document.getElementById('cc-pay-discount')?.value) : 0
    const rawCashAmount = hasDiscount ? parsePayNumber(document.getElementById('cc-pay-cash-amount')?.value) : amount
    const discountAmount = Math.max(0, Math.min(amount, rawDiscount))
    const cashAmount = hasDiscount ? Math.max(0, rawCashAmount) : amount
    const card = walletById(S.payingCardId)
    const source = walletById(sourceId)
    if (!card || card.type !== 'credit') { toast('ไม่พบบัตรเครดิต', 'error'); return }
    if (!sourceId || !source) { App._showFieldError('cc-pay-wallet', 'กรุณาเลือกกระเป๋าต้นทาง'); return }
    if (!Number.isFinite(amount) || !isSafeAmount(amount) || !(amount > 0)) { App._showFieldError('cc-pay-amount', 'กรุณาระบุยอดชำระที่ถูกต้อง'); return }
    if (!Number.isFinite(cashAmount) || !isSafeAmount(cashAmount) || !(cashAmount > 0)) { App._showFieldError('cc-pay-cash-amount', 'กรุณาระบุเงินที่จ่ายจริงที่ถูกต้อง'); return }
    if (cashAmount > amount + 0.01) { App._showFieldError('cc-pay-cash-amount', 'เงินที่จ่ายจริงต้องไม่เกินยอดที่ตัดจากบัตร'); return }
    if (hasDiscount && Math.abs((amount - cashAmount) - discountAmount) > 0.01) { App._showFieldError('cc-pay-discount', 'ส่วนลดต้องตรงกับยอดตัดบัตรลบเงินที่จ่ายจริง'); return }
    const due = App.getCreditCardDueInfo?.(card)
    if (!isCCPaymentSourceWallet(source)) { App._showFieldError('cc-pay-wallet', 'ชำระบัตรได้จากกระเป๋าเงินสด ธนาคาร E-Wallet หรือออมทรัพย์เท่านั้น'); return }
    const availableSourceBalance = App.getAvailableCashBalance(sourceId, { excludeTxId: existingTx?.id || '' })
    if (availableSourceBalance < cashAmount) { App._showFieldError(hasDiscount ? 'cc-pay-cash-amount' : 'cc-pay-amount', 'ยอดเงินในกระเป๋าไม่เพียงพอ'); return }
    // อนุญาตให้ชำระเกินหรือน้อยกว่ายอดที่ระบบแจ้งได้ (ยอดจริงอาจมากกว่าที่ระบบคำนวณ)
    // The payment is dated when it happened, not when it was recorded: a late
    // entry dated today would land in the wrong statement and due check.
    const payDate = String(document.getElementById('cc-pay-date')?.value || existingTx?.date || today())
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payDate)) { App._showFieldError('cc-pay-date', 'กรุณาเลือกวันที่ชำระ'); return }
    const selectedStatementId = document.getElementById('cc-pay-statement')?.value || S.payingStatementId || existingTx?.statementId
    const st = App.getCreditCardBillingState?.(card)?.statements.find(st=>st.id===selectedStatementId) || due?.statement || App.getCardStatement(card.id)
    const tx = {
      id: editId || Calc.genId(), type:'cc_payment', amount, walletId:sourceId,
      toWalletId:card.id, date:payDate,
      note:existingTx?.note || `ชำระ ${card.name}`,
      statementId:st?.id || existingTx?.statementId,
      createdAt: existingTx?.createdAt || localNow(),
      createdSequence: existingTx?.createdSequence || nextTransactionCreationSequence(),
    }
    if (hasDiscount && discountAmount > 0) {
      tx.cashAmount = Math.round(cashAmount * 100) / 100
      tx.discountAmount = Math.round(discountAmount * 100) / 100
      tx.discountSource = 'platform'
    }
    const subScreenCardId = document.querySelector('#sub-screen.open .cc-detail-screen')?.dataset.cardId || ''
    if (existingTx) {
      const index = S.transactions.findIndex(row => row.id === editId)
      if (index < 0) { toast('ไม่พบรายการชำระบัตรที่ต้องการแก้ไข', 'error'); return }
      S.transactions[index] = tx
    } else {
      S.transactions.unshift(tx)
    }
    S.editingCCPaymentId = null
    App.recalculateWalletBalances({ save:false, recordSnapshot:true })
    if (!persist()) {
      if (existingTx) {
        const rollbackIndex = S.transactions.findIndex(row => row.id === editId)
        if (rollbackIndex >= 0) S.transactions[rollbackIndex] = existingTx
      } else {
        S.transactions = S.transactions.filter(row => row.id !== tx.id)
      }
      S.editingCCPaymentId = editId || null
      App.recalculateWalletBalances({ save:false, recordSnapshot:false })
      return
    }
    // After a slide, the slider shows the paid state for a moment and then closes the sheet.
    if (!App._ccPayPaidThenClose?.()) App.closeOverlay('overlay-cc-pay')
    // Card detail plays the payment beam (source → card), then rolls the due amount.
    App._lastCCPay = existingTx ? null : { cardId: card.id, fromId: sourceId, amount: cashAmount }
    if (!existingTx) { App._playSound?.('paid'); App._markNeedDone?.(card.id) }
    if (subScreenCardId && subScreenCardId === card.id) {
      App.openCCDetail(card.id)
    }
    if (S.page === 'dashboard') App.renderDashboard?.()
    else if (S.page === 'wallets') App.renderWallets?.()
    else App.render()
    toast(`${existingTx ? 'แก้ไขการชำระ' : 'ชำระ'} ${money(amount)} สำเร็จ${discountAmount > 0 ? ` · จ่ายจริง ${money(cashAmount)}` : ''}`, 'success', existingTx ? undefined : { action: { label: 'เลิกทำ', run: () => {
      App._undoSavedTx(tx.id)
      App._unmarkNeedDone?.(card.id)
      App._lastCCPay = null
      if (document.querySelector('#sub-screen.open .cc-detail-screen')?.dataset.cardId === card.id) App.openCCDetail(card.id)
    } } })
  }

  // ── Installment center + recurring due schedule ─────────────
  App.getInstallmentGroups = function() {
    const map = {}
    ;(S.transactions || []).filter(t => t.installmentGroupId).forEach(t => {
      const g = map[t.installmentGroupId] ||= { id:t.installmentGroupId, rows:[], total:Number(t.installmentTotalAmount || 0), merchant:t.merchant || t.note || 'ผ่อนชำระ', walletId:t.walletId, categoryId:t.categoryId }
      g.rows.push(t); g.total = Math.max(g.total || 0, Number(t.installmentTotalAmount || 0))
    })
    return Object.values(map).map(g => {
      g.rows.sort((a,b) => Number(a.installmentNo || 0) - Number(b.installmentNo || 0))
      g.paid = g.rows.filter(t => String(t.date) <= today()).reduce((s,t) => s + Number(t.amount || 0), 0)
      g.remaining = g.rows.filter(t => String(t.date) > today()).reduce((s,t) => s + Number(t.amount || 0), 0)
      g.next = g.rows.find(t => String(t.date) > today()) || null
      const current = g.next || g.rows[g.rows.length - 1]
      if (current) {
        g.walletId = current.walletId
        g.categoryId = current.categoryId
        g.merchant = current.merchant || current.note || 'ผ่อนชำระ'
      }
      return g
    }).sort((a,b) => String(a.next?.date || '9999').localeCompare(String(b.next?.date || '9999')))
  }

  App.deleteInstallmentGroup = function(groupId) {
    const g = App.getInstallmentGroups().find(x => x.id === groupId)
    if (!g) return
    App.showConfirm({ title:'ลบชุดผ่อน', danger:true, body:`ลบรายการผ่อน “${g.merchant}” ทั้ง ${g.rows.length} งวด?`, confirmLabel:'ลบทั้งชุด', onConfirm() {
      const removed = S.transactions.filter(t => t.installmentGroupId === groupId)
      S.transactions = S.transactions.filter(t => t.installmentGroupId !== groupId)
      App.recalculateWalletBalances({ save:false, recordSnapshot:true })
      App.openInstallmentCenter(App._installmentCenterCardId || '')
      App._withUndo(`ลบชุดผ่อน “${g.merchant}” แล้ว`, () => {
        S.transactions = S.transactions.concat(removed).sort((a,b) => String(b.date||'').localeCompare(String(a.date||'')))
        App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
        App.openInstallmentCenter(App._installmentCenterCardId || '')
      }, () => persist())
    }})
  }

  // ── Calm Minimal recurring form (atlas "แก้รายการประจำ") ──────────
  // Same field ids as the legacy form, so App.saveRecurring is unchanged:
  // the segmented controls write the hidden rec-type / rec-rectype inputs.
  // "รายสัปดาห์" is the days rule with 7 days.
  function recCategoryOptionsCalm(type, selected) {
    return (S.categories?.[type] || []).map(c => `<option value="${esc(c.id)}"${selected === c.id ? ' selected' : ''}>${esc(c.label || '')}</option>`).join('')
  }

  App._recFormTypeCalm = function(btn, type) {
    const input = document.getElementById('rec-type')
    if (input) input.value = type
    btn?.parentElement?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'))
    const cat = document.getElementById('rec-cat')
    if (cat) cat.innerHTML = recCategoryOptionsCalm(type, cat.value)
  }

  App._recFormFreqCalm = function(btn, freq) {
    const rectype = document.getElementById('rec-rectype')
    if (rectype) rectype.value = freq === 'monthly' ? 'monthly' : 'days'
    const days = document.getElementById('rec-days')
    if (days && freq === 'weekly') days.value = '7'
    const monthly = document.getElementById('rec-monthly-fields')
    if (monthly) monthly.hidden = freq !== 'monthly'
    const daysField = document.getElementById('rec-days-field')
    if (daysField) daysField.hidden = freq !== 'days'
    btn?.parentElement?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'))
  }

  function openRecurringFormCalm(id, r) {
    const I = window.MTIcons
    const type = r?.type === 'income' ? 'income' : 'expense'
    const monthly = r ? (r.recurrenceType === 'monthly' || !!r.recurringDayOfMonth || !!r.durationMonths || !!r.totalOccurrences) : true
    const everyDays = Math.max(1, Number(r?.everyDays || 30) || 30)
    const freq = monthly ? 'monthly' : everyDays === 7 ? 'weekly' : 'days'
    const dayOfMonth = Number(r?.recurringDayOfMonth || String(r?.nextDueDate || today()).slice(-2)) || 1
    const seg = (items, current, fn) => items.map(([key, label]) => `<button type="button" aria-pressed="${current === key}" onclick="${fn}(this, '${key}')">${label}</button>`).join('')
    const wallets = (S.wallets || []).filter(w => !isInvestWallet(w) && (!w.archived || w.id === r?.walletId))
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.openRecurringScreen()">${I.glyph('chevL', 22)}</button>
        <h2>${r ? 'แก้รายการประจำ' : 'เพิ่มรายการประจำ'}</h2>
        <button type="button" class="cm-btn sm" onclick="App.saveRecurring(${MTSafeRender.jsArg(id || '')})">บันทึก</button>
      </div>
      <div class="sub-scroll rec-form-calm">
        <input type="hidden" id="rec-type" value="${type}">
        <div class="cm-seg rec-form-seg" role="group" aria-label="ประเภท">${seg([['expense', 'รายจ่าย'], ['income', 'รายรับ']], type, 'App._recFormTypeCalm')}</div>
        <div class="form-group"><label class="form-label" for="rec-name">ชื่อรายการ</label><input class="form-input" id="rec-name" value="${esc(r?.name || '')}" placeholder="เช่น ค่าเช่าห้อง, เงินเดือน" autocomplete="off"></div>
        <div class="form-group"><label class="form-label" for="rec-amount">จำนวนเงิน (฿)</label><input class="form-input" type="number" inputmode="decimal" id="rec-amount" value="${esc(r?.amount || '')}" placeholder="0"></div>
        <input type="hidden" id="rec-rectype" value="${monthly ? 'monthly' : 'days'}">
        <div class="form-group"><span class="form-label" id="rec-freq-label">ความถี่</span><div class="cm-seg rec-form-seg" role="group" aria-labelledby="rec-freq-label">${seg([['monthly', 'รายเดือน'], ['weekly', 'รายสัปดาห์'], ['days', 'ทุกกี่วัน']], freq, 'App._recFormFreqCalm')}</div></div>
        <div id="rec-monthly-fields" class="bill-form-pair"${freq === 'monthly' ? '' : ' hidden'}>
          <div class="form-group"><label class="form-label" for="rec-day-of-month">ทุกวันที่</label><select class="form-input" id="rec-day-of-month">${Array.from({ length: 31 }, (_, i) => i + 1).map(d => `<option value="${d}"${d === dayOfMonth ? ' selected' : ''}>${d}</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label" for="rec-duration-months">จำนวนเดือน</label><input class="form-input" type="number" inputmode="numeric" id="rec-duration-months" min="1" value="${esc(r?.durationMonths || '')}" placeholder="ไม่จำกัด"></div>
        </div>
        <div id="rec-days-field"${freq === 'days' ? '' : ' hidden'}><div class="form-group"><label class="form-label" for="rec-days">ทุกกี่วัน</label><input class="form-input" type="number" inputmode="numeric" id="rec-days" min="1" value="${everyDays}"></div></div>
        <div class="form-group"><label class="form-label" for="rec-next">ครบกำหนดถัดไป</label><input class="form-input" type="date" id="rec-next" value="${esc(r?.nextDueDate || r?.startDate || today())}"><span class="cm-hint">รายเดือน: ถ้าเดือนไหนไม่มีวันที่นั้น จะใช้วันสุดท้ายของเดือน</span></div>
        <div class="bill-form-pair">
          <div class="form-group"><label class="form-label" for="rec-wallet">บัญชี</label><select class="form-input" id="rec-wallet">${wallets.map(w => `<option value="${esc(w.id)}"${r?.walletId === w.id ? ' selected' : ''}>${esc(w.name || '')}</option>`).join('')}</select></div>
          <div class="form-group"><label class="form-label" for="rec-cat">หมวด</label><select class="form-input" id="rec-cat">${recCategoryOptionsCalm(type, r?.categoryId)}</select></div>
        </div>
      </div>`)
  }

  App.openRecurringForm = function(id) {
    const r = id ? (S.recurring || []).find(x => x.id === id) : null
    return openRecurringFormCalm(id, r)
  }

  App.saveRecurring = function(id) {
    const g = i => document.getElementById(i)
    const name = g('rec-name')?.value?.trim() || ''
    const type = g('rec-type')?.value || 'expense'
    // The blur formatter adds a thousands comma; Number('1,200') is NaN.
    const amount = readNumberInput('rec-amount', 0)
    const recType = g('rec-rectype')?.value || 'days'
    const everyDays = Math.max(1, parseInt(stripNumberCommas(g('rec-days')?.value || '30'), 10) || 30)
    const dayOfMonth = Math.max(1, Math.min(31, parseInt(g('rec-day-of-month')?.value || 1) || 1))
    const durationMonths = parseInt(g('rec-duration-months')?.value || 0) || null
    const categoryId = g('rec-cat')?.value || ''
    const walletId = g('rec-wallet')?.value || ''
    const nextDueDateRaw = g('rec-next')?.value || today()
    const cat = catById(categoryId)
    if (!name) { App._showFieldError('rec-name', 'กรุณากรอกชื่อรายการ'); return }
    const _recErr = _fieldTooLong(name, FIELD_MAX.title, 'ชื่อรายการประจำ')
    if (_recErr) { App._showFieldError('rec-name', _recErr); return }
    if (!(amount > 0)) { App._showFieldError('rec-amount', 'กรุณาระบุจำนวนเงิน'); return }
    if (!walletId) { App._showFieldError('rec-wallet', 'กรุณาเลือกกระเป๋า'); return }
    if (!categoryId) { App._showFieldError('rec-cat', 'กรุณาเลือกหมวดหมู่'); return }

    let nextDueDate = nextDueDateRaw
    if (recType === 'monthly') {
      const [y, m] = nextDueDateRaw.split('-').map(Number)
      const clamped = clampDay(y, m - 1, dayOfMonth)
      nextDueDate = `${y}-${String(m).padStart(2,'0')}-${String(clamped).padStart(2,'0')}`
    }

    const data = {
      name, type, amount, everyDays, categoryId,
      categoryName: cat?.label, icon: cat?.icon, color: cat?.color,
      walletId, nextDueDate, paused: false,
      recurrenceType: recType === 'monthly' ? 'monthly' : undefined,
      recurringDayOfMonth: recType === 'monthly' ? dayOfMonth : undefined,
      durationMonths: recType === 'monthly' && durationMonths ? durationMonths : undefined,
      // The engine reads totalOccurrences before durationMonths, and either one
      // marks the series monthly; a stale copy undid duration and frequency edits.
      totalOccurrences: recType === 'monthly' && durationMonths ? durationMonths : undefined,
    }
    const previousRecurring = (S.recurring || []).map(row => ({ ...row }))
    commitMutation({
      mutate: () => {
        if (!S.recurring) S.recurring = []
        if (id) {
          const idx = S.recurring.findIndex(r => r.id === id)
          if (idx >= 0) {
            S.recurring[idx] = { ...S.recurring[idx], ...data, paused: !!S.recurring[idx].paused }
            App._anchorRecurringNext?.(S.recurring[idx], nextDueDate, nextDueDateRaw)
          }
        } else {
          S.recurring.push({ id: Calc.genId(), ...data })
        }
      },
      rollback: () => { S.recurring = previousRecurring },
      onSuccess: () => { App.openRecurringScreen(); toast('บันทึกรายการประจำแล้ว', 'success') },
    })
  }

  App.snoozeRecurring = function(id, days = 7) {
    const r = S.recurring.find(x => x.id === id)
    if (!r) return
    const previousRecurring = (S.recurring || []).map(row => ({ ...row }))
    commitMutation({
      mutate: () => {
        const occurrenceNo = Number(r.nextOccurrenceNo || 1) || 1
        r.nextOccurrenceNoOverride = occurrenceNo
        r.nextDueDateOverride = addDays(r.nextDueDate || today(), days)
        r.nextDueDate = r.nextDueDateOverride
      },
      rollback: () => { S.recurring = previousRecurring },
      onSuccess: () => { App.openRecurringScreen(); toast(`เลื่อน ${days} วันแล้ว`, 'info') },
    })
  }

  // Make transaction rows readable for new types.

  // Delete/archive protection for referenced masters.
  App.deleteWallet = function(id, confirmed = false) {
    const transactionRefs = (S.transactions || []).filter(t => {
      const ids = window.MTLedger?.getTransactionWalletReferenceIds?.(t) || [t.walletId, t.toWalletId, t.cashWalletId, t.sourceWalletId]
      return ids.includes(id)
    }).length
    const recurringRefs = (S.recurring || []).filter(r => [r.walletId, r.cashWalletId, r.sourceWalletId, r.toWalletId].includes(id)).length
    const loanRefs = (S.loans || []).filter(loan => loan.walletId === id || (loan.repayments || []).some(rep => rep.walletId === id)).length
    const bnplRefs = (S.bnplPlans || []).filter(plan => plan.walletId === id || (plan.schedule || []).some(row => row.walletId === id)).length
    const rewardRefs = (S.rewardLedger || []).filter(row => row.cardId === id || row.walletId === id).length
    const cryptoCashRefs = (S.cryptoTransactions || []).filter(row => row.cashLedger === true && row.sourceWalletId === id).length
    const upcomingRefs = (S.upcomingBills || []).filter(bill => bill.walletId === id).length
    const refs = transactionRefs + recurringRefs + loanRefs + bnplRefs + rewardRefs + cryptoCashRefs + upcomingRefs
    const targetWallet = walletById(id)
    if (!targetWallet) return
    if (!confirmed && typeof App.showConfirm === 'function') {
      const name = targetWallet.name || 'กระเป๋านี้'
      App.showConfirm({
        title: refs > 0 ? `ซ่อนกระเป๋า “${name}”?` : `ลบกระเป๋า “${name}”?`,
        body: refs > 0
          ? `กระเป๋านี้มีรายการอยู่ ${refs} รายการ จึงซ่อนแทนการลบ ยอดและประวัติยังอยู่ครบ และเลิกซ่อนได้ในหน้ากระเป๋า`
          : 'การลบกระเป๋านี้จะไม่สามารถกู้คืนได้',
        confirmLabel: refs > 0 ? 'ซ่อนกระเป๋า' : 'ลบกระเป๋า',
        danger: true,
        onConfirm: () => App.deleteWallet(id, true),
      })
      return
    }
    const closeIfViewingWallet = () => {
      if (typeof document === 'undefined') return
      const subOpen = document.getElementById('sub-screen')?.classList.contains('open')
      if (!subOpen) return
      const ccId = document.querySelector('#sub-screen.open .cc-detail-screen')?.dataset?.cardId
      if (ccId === id || S.walletDetailId === id) App.closeSubScreen?.()
    }
    if (refs > 0) {
      const w = targetWallet
      if (w) {
        const previousArchived = w.archived
        w.archived = true
        if (!persist()) { w.archived = previousArchived; return }
        App.closeOverlay('overlay-wallet-form')
        closeIfViewingWallet()
        App.render()
        toast(`ซ่อน “${w.name || 'กระเป๋า'}” แล้ว`, 'success')
      }
      return
    }
    const removedWallet = walletById(id)
    const previousWallets = S.wallets
    const previousBenefits = S.ccBenefits
    const previousRules = S.ccBenefitRules
    const previousPromotions = S.creditCardPromotions
    const previousSearches = S.creditCardPromoSearches
    S.wallets = (S.wallets || []).filter(w => w.id !== id)
    if (removedWallet?.type === 'credit') {
      S.ccBenefits = { ...(S.ccBenefits || {}) }
      if (Object.prototype.hasOwnProperty.call(S.ccBenefits, id)) delete S.ccBenefits[id]
      S.ccBenefitRules = (S.ccBenefitRules || []).filter(rule => String(rule.cardId || '') !== String(id))
      S.creditCardPromotions = (S.creditCardPromotions || []).filter(row => String(row.cardId || '') !== String(id))
      S.creditCardPromoSearches = (S.creditCardPromoSearches || []).filter(row => String(row.cardId || '') !== String(id))
    }
    if (!persist()) {
      S.wallets = previousWallets
      S.ccBenefits = previousBenefits
      S.ccBenefitRules = previousRules
      S.creditCardPromotions = previousPromotions
      S.creditCardPromoSearches = previousSearches
      return
    }
    App.closeOverlay('overlay-wallet-form')
    closeIfViewingWallet()
    App.render()
    toast('ลบกระเป๋าแล้ว', 'success')
  }

  App.unhideWallet = function(id) {
    const w = walletById(id)
    if (!w?.archived) return
    w.archived = false
    if (!persist()) { w.archived = true; return }
    App.closeOverlay('overlay-wallet-form')
    App.render()
    toast(`เลิกซ่อน “${w.name || 'กระเป๋า'}” แล้ว`, 'success')
  }
  App.deleteCategory = function(id) {
    const type = S.catManageType || 'expense'
    const refs = (S.transactions || []).filter(t => t.categoryId === id).length + (S.recurring || []).filter(r => r.categoryId === id).length
    const extraRefs = (S.budgets || []).filter(b => b.categoryId === id).length
      + (S.incomeBudgets || []).filter(b => b.categoryId === id).length
      + (S.upcomingBills || []).filter(b => b.categoryId === id).length
    const cat = (S.categories[type] || []).find(c => c.id === id)
    if ((refs + extraRefs) > 0 && cat) {
      const previousArchived = cat.archived
      commitMutation({
        mutate: () => { cat.archived = true },
        rollback: () => { cat.archived = previousArchived },
        onSuccess: () => {
          App.openCategoryScreen(type)
          toast('มีรายการอ้างอิง จึง Archive หมวดหมู่แทนการลบ', 'warn')
        },
      })
      return
    }
    const idx = (S.categories[type] || []).findIndex(c => c.id === id)
    if (idx < 0) return
    const removed = S.categories[type].splice(idx, 1)[0]
    App.openCategoryScreen(type)
    const restoreCategory = () => {
      S.categories[type].splice(idx, 0, removed)
      App.openCategoryScreen(type)
    }
    App._withUndo(`ลบ "${removed.label}" แล้ว`, restoreCategory, () => commitMutation({
      mutate: () => {},
      rollback: restoreCategory,
      onSuccess: () => {},
    }))
  }

  App.unarchiveCategory = function(id) {
    const type = S.catManageType || 'expense'
    const cat = (S.categories[type] || []).find(c => c.id === id)
    if (!cat) return
    const previousArchived = cat.archived
    commitMutation({
      mutate: () => { delete cat.archived },
      rollback: () => { cat.archived = previousArchived },
      onSuccess: () => {
        App.openCategoryScreen(type)
        toast(`คืนค่า "${cat.label}" แล้ว`, 'success')
      },
    })
  }

  // Backup reminder for local-only users.
  // P1-22: only for data that lives on this device alone. A signed-in,
  // unlocked cloud vault is already the backup. At most once a week, with the
  // export one tap away.
  const BACKUP_REMIND_KEY = 'mt_backup_reminded_at'
  App._isCloudSyncActive = function() {
    const auth = window.MTAuthSync?.state
    return !!(auth?.session?.access_token && auth?.user?.id && auth?.vaultMeta && auth?.dataKey && !auth?.locked)
  }
  App.maybeShowBackupReminder = function() {
    if (App._isCloudSyncActive()) return false
    // Still restoring the session: we cannot tell yet, so say nothing.
    if (window.MTAuthSync?.state?.restoring) return false
    const last = S.settings?.storageMeta?.lastExportedAt
    const days = last ? (Date.now() - new Date(last).getTime()) / 86400000 : Infinity
    if (!(days >= 14)) return false
    let remindedAt = 0
    try { remindedAt = Number(localStorage.getItem(BACKUP_REMIND_KEY) || 0) } catch (_) {}
    if (remindedAt && Date.now() - remindedAt < 7 * 86400000) return false
    try { localStorage.setItem(BACKUP_REMIND_KEY, String(Date.now())) } catch (_) {}
    toast(Number.isFinite(days) ? `ยังไม่ได้สำรองข้อมูล ${Math.floor(days)} วัน` : 'ข้อมูลอยู่ในเครื่องนี้เท่านั้น', 'warn', {
      action: { label: 'Export เลย', run: () => App.exportData?.() },
    })
    return true
  }

  try { persist() } catch (_) {}
  // After boot, once the account (if any) has had time to restore.
  try { setTimeout(() => { try { App.maybeShowBackupReminder() } catch (_) {} }, 8000) } catch (_) {}
})();

