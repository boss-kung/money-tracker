/* Pure client-side mapping for reviewed iOS Shortcut captures. */
;(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory()
  else root.MTShortcutCaptureCore = factory()
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  function transactionId(captureId) { return `shortcut:${String(captureId || '')}` }

  function aliasKey(capture) {
    const source = String(capture?.source || '')
    if (capture?.account_last4) return { source, kind: 'account', last4: String(capture.account_last4) }
    if (capture?.card_last4) return { source, kind: 'card', last4: String(capture.card_last4) }
    if (source === 'custom_profile' && capture?.profile_id) return { source, kind: 'profile', profileId: String(capture.profile_id) }
    return null
  }

  function sameAlias(left, right) {
    if (!left || !right || left.source !== right.source || left.kind !== right.kind) return false
    if (left.kind === 'profile') return Boolean(left.profileId) && left.profileId === right.profileId
    return Boolean(left.last4) && left.last4 === right.last4
  }

  function findWalletByAlias(wallets, key) {
    if (!key) return null
    return (wallets || []).find(wallet => (wallet.shortcutCaptureAliases || []).some(alias => sameAlias(alias, key))) || null
  }

  function datePart(value) {
    const text = String(value || '')
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(text)
    return match ? match[1] : ''
  }

  function bangkokDatePart(value) {
    if (!value) return ''
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(new Date(String(value)))
      const get = type => parts.find(part => part.type === type)?.value || ''
      const result = `${get('year')}-${get('month')}-${get('day')}`
      return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : ''
    } catch (_) { return '' }
  }

  function mapCaptureToDraft(capture, context = {}) {
    const direction = capture?.direction === 'credit' ? 'income' : 'expense'
    const transactionDate = datePart(capture?.transaction_date)
    const transactionDateTime = bangkokDatePart(capture?.transaction_datetime)
    const capturedAtDate = bangkokDatePart(capture?.captured_at)
    const dateSource = transactionDate ? 'transaction_date' : transactionDateTime ? 'transaction_datetime' : 'captured_at'
    const usedCapturedAtFallback = dateSource === 'captured_at'
    const alias = aliasKey(capture)
    const exact = findWalletByAlias(context.wallets, alias)
    const suggestedWallet = exact || (typeof context.suggestWallet === 'function' ? context.suggestWallet(capture) : null)
    const suggestedCategory = typeof context.suggestCategory === 'function' ? context.suggestCategory(capture, direction) : ''
    const amount = Number(capture?.amount)
    const draft = {
      type: direction,
      amount: Number.isFinite(amount) && amount > 0 ? Number(amount).toFixed(2) : '0.00',
      walletId: exact?.id || (typeof suggestedWallet === 'object' ? suggestedWallet?.id : suggestedWallet) || context.defaultWalletId || '',
      toWalletId: '',
      categoryId: suggestedCategory || context.defaultCategoryId || '',
      merchant: String(capture?.merchant || ''),
      note: String(capture?.description || ''),
      date: transactionDate || transactionDateTime || capturedAtDate,
      external: {
        captureId: String(capture?.capture_id || capture?.id || ''),
        source: 'shortcut',
        dedupeVersion: Number(capture?.dedupe_version || 1),
        dedupeKey: String(capture?.dedupe_key || ''),
      },
    }
    return { draft, aliasKey: alias, dateSource, usedCapturedAtFallback }
  }

  function findExistingCaptureTransaction(transactions, captureId) {
    const id = String(captureId || '')
    const deterministic = transactionId(id)
    return (transactions || []).find(tx =>
      tx?.id === deterministic || tx?.external?.captureId === id || tx?.external?.capture_id === id ||
      tx?.shortcutCaptureId === id || tx?.externalCaptureId === id,
    ) || null
  }

  function rememberWalletAlias(wallets, walletId, key) {
    if (!key) return (wallets || []).map(wallet => ({ ...wallet }))
    const storedAlias = key.kind === 'profile'
      ? { source: key.source, kind: key.kind, profileId: key.profileId }
      : { source: key.source, kind: key.kind, last4: key.last4 }
    return (wallets || []).map(wallet => {
      if (wallet.id !== walletId) return { ...wallet }
      const aliases = Array.isArray(wallet.shortcutCaptureAliases) ? wallet.shortcutCaptureAliases : []
      return { ...wallet, shortcutCaptureAliases: aliases.some(alias => sameAlias(alias, key)) ? aliases.map(alias => ({ ...alias })) : [...aliases.map(alias => ({ ...alias })), storedAlias] }
    })
  }

  function makeAckJob(captureId, transactionIdValue, dedupeVersion, dedupeKey, now = new Date().toISOString()) {
    return { captureId: String(captureId), transactionId: String(transactionIdValue), dedupeVersion: Number(dedupeVersion || 1), dedupeKey: String(dedupeKey || ''), nextAttemptAt: String(now), attempts: 0 }
  }

  function mergeAckJob(queue, job) {
    const clean = makeAckJob(job.captureId, job.transactionId, job.dedupeVersion, job.dedupeKey, job.nextAttemptAt)
    clean.attempts = Number.isFinite(Number(job.attempts)) ? Number(job.attempts) : 0
    const found = (queue || []).findIndex(item => item.captureId === clean.captureId)
    if (found < 0) return [...(queue || []).map(item => ({ ...item })), clean]
    const merged = [...(queue || []).map(item => ({ ...item }))]
    merged[found] = { ...merged[found], ...clean, attempts: Math.max(Number(merged[found].attempts || 0), clean.attempts) }
    return merged
  }

  const DUPLICATE_WINDOW_MS = 10 * 60 * 1000

  function itemInstant(item) {
    const value = Date.parse(String(item?.transaction_datetime || item?.captured_at || ''))
    return Number.isFinite(value) ? value : null
  }

  function itemDate(item) {
    return datePart(item?.transaction_date) || bangkokDatePart(item?.transaction_datetime) || bangkokDatePart(item?.captured_at)
  }

  function itemAmount(item) {
    const value = Number(item?.amount)
    return Number.isFinite(value) && value > 0 ? value.toFixed(2) : ''
  }

  // Flags Inbox items that may be the same money movement seen through another
  // channel (a notification and its slip), or one already saved from the Shortcut.
  // It only marks; the user decides what to keep, because two real transfers of
  // the same amount minutes apart do happen.
  function findPossibleDuplicates(items, transactions = []) {
    const result = new Map()
    const readable = (items || []).filter(item => item && item.parse_status !== 'needs_review' && itemAmount(item) && (item.direction === 'debit' || item.direction === 'credit'))
    for (let left = 0; left < readable.length; left += 1) {
      for (let right = left + 1; right < readable.length; right += 1) {
        const a = readable[left]
        const b = readable[right]
        if (itemAmount(a) !== itemAmount(b) || a.direction !== b.direction) continue
        if (!a.capture_method || !b.capture_method || a.capture_method === b.capture_method) continue
        const at = itemInstant(a)
        const bt = itemInstant(b)
        if (at === null || bt === null || Math.abs(at - bt) > DUPLICATE_WINDOW_MS) continue
        if (!result.has(String(a.capture_id))) result.set(String(a.capture_id), { kind: 'inbox', otherId: String(b.capture_id), otherMethod: b.capture_method })
        if (!result.has(String(b.capture_id))) result.set(String(b.capture_id), { kind: 'inbox', otherId: String(a.capture_id), otherMethod: a.capture_method })
      }
    }
    const saved = (transactions || []).filter(tx => tx && tx.externalCapture?.provider === 'ios_shortcut')
    for (const item of readable) {
      if (result.has(String(item.capture_id))) continue
      const type = item.direction === 'credit' ? 'income' : 'expense'
      const date = itemDate(item)
      // A transfer saved from one side of a pair covers the other side too.
      const match = saved.find(tx => (tx.type === type || tx.type === 'transfer') && String(tx.date || '') === date && Number(tx.amount).toFixed(2) === itemAmount(item) && String(tx.externalCapture.captureId) !== String(item.capture_id))
      if (match) result.set(String(item.capture_id), { kind: 'saved', otherId: String(match.id), otherMethod: '' })
    }
    return result
  }

  // Money moved between two of the user's own accounts arrives as two
  // captures: a debit from one and a credit to the other, same amount, close
  // in time. Saved separately they become an expense and an income and inflate
  // both. When both sides map to two different cash wallets, the pair is
  // offered as one transfer. Like duplicates, it only suggests.
  const TRANSFER_WINDOW_MS = 30 * 60 * 1000
  const TRANSFER_WALLET_TYPES = new Set(['bank', 'cash', 'ewallet', 'saving', 'savings'])

  function findTransferPairs(items, wallets = []) {
    const result = new Map()
    const readable = (items || []).filter(item => item && item.parse_status !== 'needs_review' && itemAmount(item) && (item.direction === 'debit' || item.direction === 'credit'))
    const walletFor = item => {
      const wallet = findWalletByAlias(wallets, aliasKey(item))
      return wallet && !wallet.archived && TRANSFER_WALLET_TYPES.has(wallet.type) ? wallet : null
    }
    const debits = readable.filter(item => item.direction === 'debit')
    const credits = readable.filter(item => item.direction === 'credit')
    for (const debit of debits) {
      if (result.has(String(debit.capture_id))) continue
      const from = walletFor(debit)
      if (!from) continue
      for (const credit of credits) {
        if (result.has(String(credit.capture_id)) || itemAmount(credit) !== itemAmount(debit)) continue
        const to = walletFor(credit)
        if (!to || to.id === from.id) continue
        const at = itemInstant(debit)
        const bt = itemInstant(credit)
        const close = at !== null && bt !== null ? Math.abs(at - bt) <= TRANSFER_WINDOW_MS : itemDate(debit) && itemDate(debit) === itemDate(credit)
        if (!close) continue
        result.set(String(debit.capture_id), { kind: 'transfer', otherId: String(credit.capture_id), fromWalletId: from.id, toWalletId: to.id })
        result.set(String(credit.capture_id), { kind: 'transfer', otherId: String(debit.capture_id), fromWalletId: from.id, toWalletId: to.id })
        break
      }
    }
    return result
  }

  // One flag per Inbox item: a possible duplicate wins over a transfer pair,
  // because saving a duplicate twice is the costlier mistake.
  function inboxFlags(items, transactions = [], wallets = []) {
    const flags = findPossibleDuplicates(items, transactions)
    for (const [id, pair] of findTransferPairs(items, wallets)) {
      if (!flags.has(id) && !flags.has(pair.otherId)) flags.set(id, pair)
    }
    return flags
  }

  return { transactionId, aliasKey, findWalletByAlias, mapCaptureToDraft, findExistingCaptureTransaction, rememberWalletAlias, makeAckJob, mergeAckJob, findPossibleDuplicates, findTransferPairs, inboxFlags }
})

