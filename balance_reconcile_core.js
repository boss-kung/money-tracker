/* Bulk balance reconcile: pure rules behind App.openBalanceReconcileScreen.
 *
 * The user types the real balance of several wallets at once (from their bank
 * apps). Each difference becomes a dated adjustment row, the same row a single
 * wallet edit writes in App.saveWallet:
 *   - cash wallets (bank, cash, e-wallet, savings): wallet.balanceAdjustments
 *   - credit cards: wallet.ccBilling.balanceAdjustments (lands in the latest cycle)
 * MTLedger.compute reads both, so history before the date stays as it was and
 * the difference is never counted as income or spending.
 */
;(function (root, factory) {
  const api = factory()
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (root) root.MTBalanceReconcile = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  const CASH_TYPES = new Set(['bank', 'cash', 'ewallet', 'saving'])
  const SOURCE = 'reconcile'

  const round2 = n => Math.round((Number(n) || 0) * 100) / 100
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))

  function kindOf(wallet) {
    const type = String(wallet?.type || '').toLowerCase()
    if (CASH_TYPES.has(type)) return 'cash'
    if (type === 'credit') return 'credit'
    return ''
  }

  // Wallets this screen can reconcile, in list order. Gold/FCD (units),
  // BNPL (debt built from plans) and crypto keep their own flows.
  function eligibleWallets(wallets) {
    return (Array.isArray(wallets) ? wallets : [])
      .filter(w => w && w.id && kindOf(w) && !w.archived && !w.hiddenFromWalletList)
      .slice()
      .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999))
  }

  // Balance the Ledger arrives at today: baseline + posted flows. A wallet
  // saved before baselines existed falls back to its stored balance.
  function ledgerBalance(wallet, flows) {
    const flow = Number(flows?.cash?.[wallet.id] || 0)
    const opening = wallet.openingBalance !== undefined && wallet.openingBalance !== null
      ? Number(wallet.openingBalance || 0)
      : round2(Number(wallet.balance || 0) - flow)
    return { opening: round2(opening), flow: round2(flow), balance: round2(opening + flow) }
  }

  // Parse what the user typed. Blank means "leave this wallet alone".
  function parseAmount(raw) {
    const text = String(raw ?? '').replace(/[,\s฿]/g, '').trim()
    if (!text) return { empty: true, value: null, valid: true }
    if (!/^-?\d+(\.\d{0,2})?$/.test(text)) return { empty: false, value: null, valid: false }
    const value = Number(text)
    if (!Number.isFinite(value) || Math.abs(value) >= 1e12) return { empty: false, value: null, valid: false }
    return { empty: false, value: round2(value), valid: true }
  }

  // Cards are typed as the amount owed (positive = debt), like a bank app shows
  // it; the stored balance is signed (negative = debt).
  function targetBalance(wallet, typed) {
    return kindOf(wallet) === 'credit' ? round2(-typed) : round2(typed)
  }

  /**
   * Build the changes for the typed balances.
   * @param {object} p
   * @param {Array} p.wallets
   * @param {{cash: Object<string, number>}} p.flows  App._ledgerFlows() result
   * @param {Object<string, string|number>} p.inputs  walletId -> typed amount
   * @param {string} p.date  YYYY-MM-DD the adjustment is dated
   * @param {string} p.createdAt  ISO time
   * @param {() => string} p.genId
   * @param {number} [p.nextSequence]  after every existing transaction's createdSequence
   */
  function plan({ wallets, flows, inputs = {}, date, createdAt, genId, nextSequence = 0.5 } = {}) {
    if (!isDate(date)) throw new Error('date must be YYYY-MM-DD')
    const makeId = typeof genId === 'function' ? genId : () => Math.random().toString(36).slice(2)
    const changes = []
    const invalid = []
    for (const wallet of eligibleWallets(wallets)) {
      const parsed = parseAmount(inputs[wallet.id])
      if (parsed.empty) continue
      if (!parsed.valid) { invalid.push(wallet.id); continue }
      const kind = kindOf(wallet)
      const ledger = ledgerBalance(wallet, flows)
      const after = targetBalance(wallet, parsed.value)
      const amount = round2(after - ledger.balance)
      if (amount === 0) continue
      const row = { id: makeId(), date, amount, createdAt, source: SOURCE }
      let patch
      if (kind === 'credit') {
        const billing = wallet.ccBilling && typeof wallet.ccBilling === 'object' ? wallet.ccBilling : {}
        const rows = Array.isArray(billing.balanceAdjustments) ? billing.balanceAdjustments : []
        patch = {
          openingBalance: ledger.opening,
          ccBilling: { ...billing, balanceAdjustments: [...rows, { ...row, createdSequence: nextSequence }] },
        }
      } else {
        const rows = Array.isArray(wallet.balanceAdjustments) ? wallet.balanceAdjustments : []
        patch = { openingBalance: ledger.opening, balanceAdjustments: [...rows, row] }
      }
      changes.push({
        walletId: wallet.id,
        kind,
        before: ledger.balance,
        after,
        amount,
        rowId: row.id,
        hadOpening: wallet.openingBalance !== undefined && wallet.openingBalance !== null,
        patch,
      })
    }
    // Net worth effect: skip excluded wallets, and for credit cards only debt
    // changes (negative balances) affect net worth (overpayments are not cash assets).
    const walletById = new Map((Array.isArray(wallets) ? wallets : []).map(w => [w?.id, w]))
    const net = round2(changes.reduce((t, c) => {
      const w = walletById.get(c.walletId)
      if (w?.excludeFromNetWorth) return t
      if (c.kind === 'credit') return t + (Math.min(0, c.after) - Math.min(0, c.before))
      return t + c.amount
    }, 0))
    return { changes, invalid, net }
  }

  // Remove the rows one plan added (undo), leaving anything saved since.
  function revert(wallets, changes) {
    const byId = new Map((Array.isArray(wallets) ? wallets : []).map(w => [w.id, w]))
    for (const change of changes || []) {
      const wallet = byId.get(change.walletId)
      if (!wallet) continue
      if (change.kind === 'credit') {
        const rows = wallet.ccBilling?.balanceAdjustments
        if (Array.isArray(rows)) wallet.ccBilling = { ...wallet.ccBilling, balanceAdjustments: rows.filter(r => r?.id !== change.rowId) }
      } else if (Array.isArray(wallet.balanceAdjustments)) {
        wallet.balanceAdjustments = wallet.balanceAdjustments.filter(r => r?.id !== change.rowId)
      }
      if (!change.hadOpening) delete wallet.openingBalance
    }
  }

  return { kindOf, eligibleWallets, ledgerBalance, parseAmount, targetBalance, plan, revert, SOURCE }
})
