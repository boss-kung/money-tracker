/* ============================================================
   Deletion tombstones
   A merge of two copies of the data (cloud "รวมทั้งสองชุด", import merge)
   cannot tell a row deleted on one device from a row the other device never
   had. The app records here which ids the user deleted, and when, so a merge
   drops them on both sides instead of bringing them back.

   Shape (stored as the `deletedRows` collection):
     { transactions: { "<id>": "<ISO time>" }, wallets: { ... }, ... }
   ============================================================ */
'use strict'

;(function (root, factory) {
  const api = factory()
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (root) root.MTTombstones = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // Collections whose rows carry a unique `id`. Two are left out on purpose:
  // - budgets: keyed by category, not by a row id, so "cleared here" cannot be
  //   told from "set again on the other device". A limit that comes back is
  //   visible and easy to clear; one dropped by mistake is not noticed.
  // - snapshots: one row per date, rebuilt from the data.
  const TRACKED = Object.freeze([
    'transactions', 'wallets', 'recurring', 'upcomingBills', 'goals', 'loans', 'bnplPlans',
    'cryptoHoldings', 'cryptoTransactions', 'splitBills', 'splitPeople', 'creditLimitGroups',
    'rewardAccounts', 'rewardLedger', 'merchants', 'privileges', 'ccBenefitRules', 'categories',
  ])
  const KEEP_DAYS = 400
  // A commit that drops most of a sizeable collection is a replacement (a
  // restore, a reset, a cloud copy), not rows the user deleted one by one.
  const BULK_MIN_ROWS = 10
  const BULK_SHARE = 0.5

  const rowId = row => (row && typeof row === 'object' && row.id != null && row.id !== '') ? String(row.id) : ''

  // Categories are stored as { expense: [...], income: [...] }.
  const rowsOf = (state, key) => key === 'categories'
    ? [...(state?.categories?.expense || []), ...(state?.categories?.income || [])]
    : Array.isArray(state?.[key]) ? state[key] : []

  function idSets(state) {
    const sets = {}
    TRACKED.forEach(key => {
      const rows = rowsOf(state, key)
      const set = new Set()
      rows.forEach(row => { const id = rowId(row); if (id) set.add(id) })
      sets[key] = set
    })
    return sets
  }

  function clean(map) {
    const out = {}
    if (!map || typeof map !== 'object' || Array.isArray(map)) return out
    TRACKED.forEach(key => {
      const rows = map[key]
      if (!rows || typeof rows !== 'object' || Array.isArray(rows)) return
      const kept = {}
      Object.keys(rows).forEach(id => {
        const at = String(rows[id] || '')
        if (id && !Number.isNaN(Date.parse(at))) kept[id] = at
      })
      if (Object.keys(kept).length) out[key] = kept
    })
    return out
  }

  function prune(map, now = new Date()) {
    const cutoff = now.getTime() - KEEP_DAYS * 86400000
    Object.keys(map).forEach(key => {
      Object.keys(map[key]).forEach(id => { if (Date.parse(map[key][id]) < cutoff) delete map[key][id] })
      if (!Object.keys(map[key]).length) delete map[key]
    })
    return map
  }

  /**
   * Compare the ids of the last committed state with the state about to be
   * committed. Ids that vanished get a tombstone; ids that are present again
   * (undo, re-import) lose theirs. Returns the new tombstone map.
   */
  function record(current, baseline, state, now = new Date()) {
    const map = clean(current)
    const at = now.toISOString()
    const present = idSets(state)
    TRACKED.forEach(key => {
      const before = baseline?.[key]
      const ids = present[key]
      if (before && before.size) {
        const gone = []
        before.forEach(id => { if (!ids.has(id)) gone.push(id) })
        const bulk = before.size >= BULK_MIN_ROWS && gone.length > before.size * BULK_SHARE
        if (gone.length && !bulk) {
          map[key] ||= {}
          gone.forEach(id => { map[key][id] = at })
        }
      }
      if (map[key]) {
        Object.keys(map[key]).forEach(id => { if (ids.has(id)) delete map[key][id] })
        if (!Object.keys(map[key]).length) delete map[key]
      }
    })
    return prune(map, now)
  }

  /** Union of two tombstone maps; the later time wins. */
  function merge(a, b, now = new Date()) {
    const out = clean(a)
    const other = clean(b)
    Object.keys(other).forEach(key => {
      out[key] ||= {}
      Object.keys(other[key]).forEach(id => {
        const at = other[key][id]
        if (!out[key][id] || Date.parse(at) > Date.parse(out[key][id])) out[key][id] = at
      })
    })
    return prune(out, now)
  }

  /** Rows of `key` without the deleted ones, and how many were dropped. */
  function filterRows(key, rows, map) {
    const dead = map?.[key]
    const list = Array.isArray(rows) ? rows : []
    if (!dead || !Object.keys(dead).length) return { rows: list, dropped: 0 }
    const kept = list.filter(row => !dead[rowId(row)])
    return { rows: kept, dropped: list.length - kept.length }
  }

  return Object.freeze({ TRACKED, KEEP_DAYS, idSets, clean, record, merge, filterRows })
})
