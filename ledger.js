/* ============================================================
   Ledger Module
   Source of truth for Posted Transactions, Ledger Amounts, flows,
   integrity checks, and Wallet reconciliation.
   ============================================================ */
'use strict'

;(function (root, factory) {
  const api = factory()
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (root) root.MTLedger = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const INVESTMENT_WALLET_TYPES = new Set(['gold', 'crypto', 'fcd'])

  // One wallet-reference contract is shared by ledger integrity, import
  // validation and master-delete protection. Investment transactions support
  // both the current cashWalletId field and the legacy sourceWalletId alias.
  const TRANSACTION_WALLET_REFERENCE_SCHEMA = Object.freeze({
    default: Object.freeze([{ fields:['walletId'] }]),
    transfer: Object.freeze([{ fields:['walletId'] }, { fields:['toWalletId'] }]),
    cc_payment: Object.freeze([{ fields:['walletId'] }, { fields:['toWalletId'] }]),
    bnpl_payment: Object.freeze([{ fields:['walletId'] }, { fields:['toWalletId'] }]),
    investment_buy: Object.freeze([{ fields:['walletId'] }, { fields:['cashWalletId', 'sourceWalletId'] }]),
    investment_sell: Object.freeze([{ fields:['walletId'] }, { fields:['cashWalletId', 'sourceWalletId'] }]),
    investment_adjust: Object.freeze([{ fields:['walletId'] }]),
  })

  const round2 = value => Math.round((Number(value) || 0) * 100) / 100
  const round8 = value => Math.round((Number(value) || 0) * 1e8) / 1e8

  function todayLocalISO() {
    const date = new Date()
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  }

  function isPostedTx(tx, today = todayLocalISO()) {
    if (!tx) return false
    const txDate = String(tx.date || '')
    if (!txDate) return true
    return txDate <= String(today || todayLocalISO())
  }

  function isDatedActivityPosted(activity, today = todayLocalISO()) {
    if (!activity) return false
    const date = String(activity.date || '')
    return !date || date <= String(today || todayLocalISO())
  }

  function isLoanRepaymentPosted(loan, repayment, today = todayLocalISO()) {
    if (!isDatedActivityPosted(repayment, today)) return false
    const loanDate = String(loan?.date || '')
    const repaymentDate = String(repayment?.date || '')
    return !loanDate || !repaymentDate || repaymentDate >= loanDate
  }

  function getLoanContractRemaining(loan, today = todayLocalISO()) {
    const principal = Math.max(0, round2(loan?.amount))
    let remaining = principal
    const repayments = [...(loan?.repayments || [])]
      .filter(repayment => isLoanRepaymentPosted(loan, repayment, today))
      .sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || '')))
    repayments.forEach(repayment => {
      const amount = Math.max(0, round2(repayment?.amount))
      remaining = round2(Math.max(0, remaining - Math.min(remaining, amount)))
    })
    return remaining
  }

  function getLoanReceivable(loan, today = todayLocalISO()) {
    if (!isDatedActivityPosted(loan, today)) return 0
    return getLoanContractRemaining(loan, today)
  }

  function validateLoanRepayment(loan, repayment, today = todayLocalISO()) {
    const amount = round2(repayment?.amount)
    if (!(amount > 0)) return { ok:false, code:'INVALID_AMOUNT', remaining:getLoanContractRemaining(loan, today) }
    if (String(repayment?.date || '') < String(loan?.date || '')) return { ok:false, code:'BEFORE_LOAN_DATE', remaining:getLoanContractRemaining(loan, today) }
    if (!isDatedActivityPosted(repayment, today)) return { ok:false, code:'FUTURE_DATE', remaining:getLoanContractRemaining(loan, today) }
    const remaining = getLoanContractRemaining(loan, today)
    if (amount > remaining + 0.005) return { ok:false, code:'OVERPAYMENT', remaining }
    return { ok:true, code:'', remaining }
  }

  function getCCPaymentCashAmount(tx) {
    if (!tx || tx.type !== 'cc_payment') return round2(tx?.amount)
    const cashAmount = Number(tx.cashAmount)
    return Number.isFinite(cashAmount) && cashAmount > 0 ? round2(cashAmount) : round2(tx.amount)
  }

  function getTransactionWalletReferenceSpec(tx) {
    return TRANSACTION_WALLET_REFERENCE_SCHEMA[String(tx?.type || '')] || TRANSACTION_WALLET_REFERENCE_SCHEMA.default
  }

  function getTransactionWalletReferenceIds(tx) {
    const ids = []
    getTransactionWalletReferenceSpec(tx).forEach(requirement => {
      requirement.fields.map(field => tx?.[field]).filter(Boolean).forEach(value => {
        if (!ids.includes(value)) ids.push(value)
      })
    })
    return ids
  }

  function validateTransactionWalletReferences(tx, walletIds) {
    const known = walletIds instanceof Set ? walletIds : new Set(walletIds || [])
    return getTransactionWalletReferenceSpec(tx).flatMap(requirement => {
      const values = requirement.fields.map(field => tx?.[field]).filter(Boolean)
      if (!values.some(value => known.has(value))) {
        return [{
          txId: tx?.id,
          date: tx?.date,
          field: requirement.fields.join('|'),
          value: values[0],
        }]
      }
      return []
    })
  }

  // A Ledger Amount only exists for expenses (personal share, card discount).
  // Every other type moves its stored amount; a ledgerAmount left on such a row
  // (for example after an expense was edited into income or a transfer) is
  // stale and must never decide the wallet flow.
  function getLedgerAmountForTx(tx, { wallets = [], rewardForTx = null, preferStored = true } = {}) {
    if (tx?.type !== 'expense') return round2(tx?.amount)
    if (preferStored && 'ledgerAmount' in (tx || {}) && Number.isFinite(Number(tx?.ledgerAmount))) {
      return round2(tx.ledgerAmount)
    }
    const baseAmount = round2(tx?.amount)
    if (!tx || tx.type !== 'expense') return baseAmount
    const wallet = (wallets || []).find(row => row?.id === tx.walletId)
    if (!wallet || wallet.type !== 'credit') return baseAmount
    if (Number(tx.instantDiscountAmount || 0) > 0) return baseAmount
    const reward = typeof rewardForTx === 'function' ? rewardForTx(tx) : tx.rewardEstimate
    const discount = Math.max(0, round2(reward?.discount))
    return discount > 0 ? round2(Math.max(0, baseAmount - discount)) : baseAmount
  }

  function getPostedCreditBalanceAdjustments(wallet, today) {
    const adjustments = wallet?.ccBilling?.balanceAdjustments
    if (!Array.isArray(adjustments)) return []
    return adjustments.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row?.date) && row.date <= today && Number.isFinite(row.amount) && row.amount !== 0)
  }

  // A balance edit on a cash wallet (bank, cash, e-wallet, savings) is kept as
  // a dated adjustment, so the history before that day stays as it was and the
  // difference is visible instead of being hidden in openingBalance.
  function getPostedWalletBalanceAdjustments(wallet, today) {
    const adjustments = wallet?.balanceAdjustments
    if (!Array.isArray(adjustments)) return []
    return adjustments.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row?.date) && row.date <= today && Number.isFinite(row.amount) && row.amount !== 0)
  }

  // Cash side of a crypto trade. Only trades saved with cashLedger:true carry
  // their cash in the Ledger; older trades already moved the wallet's opening
  // balance when they were saved, so counting them again would double them.
  function getCryptoTradeCashDelta(trade) {
    if (!trade || trade.cashLedger !== true || !trade.sourceWalletId) return 0
    const delta = Number(trade.cashDeltaTHB)
    return Number.isFinite(delta) ? round2(delta) : 0
  }

  function compute({ transactions = [], wallets = [], loans = [], cryptoTransactions = [], today = todayLocalISO(), rewardForTx = null } = {}) {
    const cash = {}
    const units = {}
    const addCash = (id, value) => { if (id) cash[id] = round2((cash[id] || 0) + Number(value || 0)) }
    const addUnits = (id, value) => { if (id) units[id] = round8((units[id] || 0) + Number(value || 0)) }

    for (const wallet of wallets || []) {
      for (const row of getPostedCreditBalanceAdjustments(wallet, today)) addCash(wallet.id, row.amount)
      for (const row of getPostedWalletBalanceAdjustments(wallet, today)) addCash(wallet.id, row.amount)
    }

    ;(transactions || []).forEach(tx => {
      if (!isPostedTx(tx, today)) return
      const amount = getLedgerAmountForTx(tx, { wallets, rewardForTx, preferStored:false })
      const unitAmount = Number(tx.unitsDelta || tx.units || 0)
      if (!amount && !unitAmount) return

      if (tx.type === 'income') addCash(tx.walletId, amount)
      else if (tx.type === 'expense') addCash(tx.walletId, -amount)
      else if (tx.type === 'transfer') { addCash(tx.walletId, -amount); addCash(tx.toWalletId, amount) }
      else if (tx.type === 'cc_payment') { addCash(tx.walletId, -getCCPaymentCashAmount(tx)); addCash(tx.toWalletId, amount) }
      else if (tx.type === 'investment_buy') { addCash(tx.cashWalletId || tx.sourceWalletId, -amount); addUnits(tx.walletId, tx.units) }
      else if (tx.type === 'investment_sell') { addCash(tx.cashWalletId || tx.sourceWalletId, amount); addUnits(tx.walletId, -Math.abs(Number(tx.units || 0))) }
      else if (tx.type === 'investment_adjust') addUnits(tx.walletId, tx.unitsDelta || tx.units)
      else if (tx.type === 'bnpl_payment') { addCash(tx.walletId, -amount); addCash(tx.toWalletId, amount) }
    })

    ;(loans || []).forEach(loan => {
      if (!isDatedActivityPosted(loan, today)) return
      let remaining = Math.max(0, round2(loan.amount))
      addCash(loan.walletId, -remaining)
      ;[...(loan.repayments || [])]
        .filter(repayment => isLoanRepaymentPosted(loan, repayment, today))
        .sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || '')))
        .forEach(repayment => {
          const credited = Math.min(remaining, Math.max(0, round2(repayment.amount)))
          if (!(credited > 0)) return
          addCash(repayment.walletId, credited)
          remaining = round2(remaining - credited)
        })
    })

    ;(cryptoTransactions || []).forEach(trade => {
      if (!isDatedActivityPosted(trade, today)) return
      const delta = getCryptoTradeCashDelta(trade)
      if (delta) addCash(trade.sourceWalletId, delta)
    })

    return { cash, units }
  }

  // Unposted installment rows (date after today). With throughDate, only rows
  // dated on or before it count: the "due this billing cycle" view of the
  // credit limit. Net worth always calls it without throughDate (full debt).
  function getCommittedInstallmentDebt({ transactions = [], today = todayLocalISO(), walletId = '', amountForTx = null, throughDate = '' } = {}) {
    const until = String(throughDate || '')
    return round2((transactions || []).reduce((sum, tx) => {
      if (!tx?.installmentGroupId || tx.type !== 'expense' || isPostedTx(tx, today)) return sum
      if (walletId && String(tx.walletId || '') !== String(walletId)) return sum
      if (until && String(tx.date || '') > until) return sum
      const amount = typeof amountForTx === 'function' ? amountForTx(tx) : getLedgerAmountForTx(tx)
      return sum + Math.max(0, Number(amount || 0))
    }, 0))
  }

  function getFinancialPosition({
    wallets = [],
    loans = [],
    transactions = [],
    today = todayLocalISO(),
    cryptoValue = 0,
    rewardForTx = null,
    committedLiabilities = null,
    walletValue = wallet => Number(wallet?.balance || 0),
    excludeWalletTypes = [],
  } = {}) {
    const excludedTypes = new Set((excludeWalletTypes || []).map(type => String(type || '').toLowerCase()))
    let walletAssets = 0
    let walletLiabilities = 0
    ;(wallets || []).forEach(wallet => {
      if (!wallet || wallet.excludeFromNetWorth || excludedTypes.has(String(wallet.type || '').toLowerCase())) return
      const value = Number(walletValue(wallet) || 0)
      if (!Number.isFinite(value)) return
      const walletType = String(wallet.type || '').toLowerCase()
      if (walletType === 'credit' || walletType === 'bnpl') {
        // These wallets are debt ledgers. A positive balance means an
        // overpayment/credit and must not become spendable cash or inflate
        // net worth as an asset.
        if (value < 0) walletLiabilities += Math.abs(value)
      } else if (value >= 0) walletAssets += value
      else walletLiabilities += Math.abs(value)
    })
    const receivables = (loans || []).reduce((sum, loan) => sum + getLoanReceivable(loan, today), 0)
    const crypto = Math.max(0, Number(cryptoValue || 0))
    const amountForCommittedTx = tx => getLedgerAmountForTx(tx, {
      wallets,
      rewardForTx,
      preferStored:false,
    })
    const derivedCommitted = excludedTypes.has('credit')
      ? 0
      : (wallets || [])
        .filter(wallet => String(wallet?.type || '').toLowerCase() === 'credit' && !wallet?.excludeFromNetWorth)
        .reduce((sum, wallet) => sum + getCommittedInstallmentDebt({
        transactions,
        today,
        walletId:wallet.id,
        amountForTx:amountForCommittedTx,
      }), 0)
    const committed = Math.max(0, Number(committedLiabilities == null ? derivedCommitted : committedLiabilities))
    // A Loan reduces the source Wallet immediately. Keep the outstanding
    // receivable visible for collection tracking, but do not add it back to
    // realizable assets until a repayment actually returns to a Wallet.
    const assets = walletAssets + crypto
    const liabilities = walletLiabilities + committed
    return {
      walletAssets:round2(walletAssets),
      receivables:round2(receivables),
      crypto:round2(crypto),
      assets:round2(assets),
      walletLiabilities:round2(walletLiabilities),
      committedLiabilities:round2(committed),
      liabilities:round2(liabilities),
      net:round2(assets - liabilities),
    }
  }

  function validateIntegrity({ transactions = [], wallets = [], today = todayLocalISO() } = {}) {
    const walletIds = new Set((wallets || []).map(wallet => wallet?.id).filter(Boolean))
    const issues = []
    ;(transactions || []).forEach(tx => {
      if (!isPostedTx(tx, today)) return
      issues.push(...validateTransactionWalletReferences(tx, walletIds))
    })
    return issues
  }

  function reconcileWallets({ wallets = [], flows = { cash:{}, units:{} }, investmentUnitPrice = () => 0 } = {}) {
    return (wallets || []).map(wallet => {
      if (INVESTMENT_WALLET_TYPES.has(String(wallet?.type || '').toLowerCase())) {
        const units = round8(Number(wallet.openingUnits || 0) + Number(flows.units?.[wallet.id] || 0))
        return { id:wallet.id, units, balance:round2(units * Number(investmentUnitPrice(wallet) || 0)) }
      }
      return { id:wallet.id, balance:round2(Number(wallet.openingBalance || 0) + Number(flows.cash?.[wallet.id] || 0)) }
    })
  }

  return Object.freeze({
    isPostedTx,
    isDatedActivityPosted,
    getLedgerAmountForTx,
    getPostedCreditBalanceAdjustments,
    getPostedWalletBalanceAdjustments,
    getCCPaymentCashAmount,
    getCryptoTradeCashDelta,
    TRANSACTION_WALLET_REFERENCE_SCHEMA,
    getTransactionWalletReferenceSpec,
    getTransactionWalletReferenceIds,
    validateTransactionWalletReferences,
    getLoanContractRemaining,
    getLoanReceivable,
    validateLoanRepayment,
    compute,
    getCommittedInstallmentDebt,
    getFinancialPosition,
    validateIntegrity,
    reconcileWallets,
  })
})
