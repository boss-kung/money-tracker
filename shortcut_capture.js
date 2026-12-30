/* Auth-scoped transport and orchestration for the reviewed Shortcut inbox. */
;(function (root, factory) {
  const api = factory(root)
  if (root) root.MTShortcutCapture = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict'

  const DEVICE_KEY = 'mt_shortcut_client_device'
  const ACK_PREFIX = 'mt_shortcut_ack_queue:'
  const core = root.MTShortcutCaptureCore || (typeof require === 'function' ? require('./shortcut_capture_core.js') : null)
  const summaries = new Map()
  const claims = new Map()
  let activeCaptureId = ''
  let activeDateFallback = null
  let loaded = false
  let pendingCount = 0
  let unreadableCount = 0
  let inboxView = 'pending'
  let inboxError = ''
  let tokenResult = null
  // UX audit r257 P1-28: which view the loaded summaries belong to (a tab
  // switch shows "loading", not the other tab's rows), one inbox load at a
  // time, and the last token list kept when an action on it fails.
  let summariesView = ''
  let inboxLoading = false
  let tokenList = null
  let tokenBusy = false

  class TransportError extends Error {
    constructor(code, message = code, status = 0, retryable = false) {
      super(message); this.name = 'TransportError'; this.code = code; this.status = status; this.retryable = retryable
    }
  }

  function authSnapshot() {
    const state = root.MTAuthSync?.state || {}
    return { userId: String(state.user?.id || ''), accessToken: String(state.session?.access_token || '') }
  }

  // The account, not the token: a token renewed while a request is out is still the same person.
  function sameScope(left, right) { return left.userId === right.userId && !!left.accessToken === !!right.accessToken }
  function requireAuth(scope = authSnapshot()) {
    if (!scope.userId || !scope.accessToken) throw new TransportError('AUTH_REQUIRED')
    return scope
  }
  function ensureScope(scope) {
    if (!sameScope(scope, authSnapshot())) throw new TransportError('AUTH_SCOPE_CHANGED')
  }
  function online() { return root.navigator?.onLine !== false }
  function config() {
    const base = String(root.MT_SUPABASE_URL || '').replace(/\/+$/, '')
    if (!base) throw new TransportError('CONFIG_MISSING')
    return { base, anonKey: String(root.MT_SUPABASE_ANON_KEY || '') }
  }
  function endpoint(functionName, path = '') { return `${config().base}/functions/v1/${functionName}${path}` }

  async function request(functionName, path, options = {}, scope = requireAuth()) {
    if (!online()) throw new TransportError('OFFLINE', 'offline', 0, true)
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    const timeout = setTimeout(() => controller?.abort(), Math.max(1000, Number(options.timeoutMs || 12000)))
    try {
      const response = await root.fetch(endpoint(functionName, path), {
        method: options.method || 'GET',
        headers: { apikey: config().anonKey, Authorization: `Bearer ${scope.accessToken}`, 'Content-Type': 'application/json' },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller?.signal,
      })
      let payload = null
      try { payload = await response.json() } catch (_) {}
      ensureScope(scope)
      // Coming back to the app the token has often expired: renew it and ask once more.
      if (response.status === 401 && !options.renewed && root.MTAuthSync?.ensureFreshSession) {
        try { await root.MTAuthSync.ensureFreshSession({ force: authSnapshot().accessToken === scope.accessToken }) } catch (_) {}
        ensureScope(scope)
        const fresh = authSnapshot()
        if (fresh.accessToken !== scope.accessToken) return await request(functionName, path, { ...options, renewed: true }, fresh)
      }
      if (!response.ok) {
        const code = String(payload?.code || payload?.error || `HTTP_${response.status}`)
        throw new TransportError(code, code, response.status, response.status >= 500 || response.status === 408 || response.status === 429)
      }
      return payload || {}
    } catch (error) {
      if (error instanceof TransportError) throw error
      if (error?.name === 'AbortError') throw new TransportError('TIMEOUT', 'timeout', 408, true)
      throw new TransportError('NETWORK_ERROR', 'network_error', 0, true)
    } finally {
      clearTimeout(timeout)
    }
  }

  function readQueue(userId) {
    if (!userId) return []
    try {
      const value = JSON.parse(root.localStorage?.getItem(`${ACK_PREFIX}${userId}`) || '[]')
      return Array.isArray(value) ? value.filter(job => job && job.captureId && job.transactionId) : []
    } catch (_) { return [] }
  }
  function writeQueue(userId, queue) {
    if (!userId) return
    try { root.localStorage?.setItem(`${ACK_PREFIX}${userId}`, JSON.stringify(queue)) } catch (_) {}
  }
  function enqueue(job, userId = authSnapshot().userId) {
    if (!userId) return
    writeQueue(userId, core.mergeAckJob(readQueue(userId), job))
  }
  function clientDeviceId() {
    try {
      let value = root.localStorage?.getItem(DEVICE_KEY)
      if (!value) { value = root.crypto?.randomUUID?.() || `00000000-0000-4000-8000-${Math.random().toString(16).slice(2).padStart(12, '0').slice(-12)}`; root.localStorage?.setItem(DEVICE_KEY, value) }
      return value
    } catch (_) { return root.crypto?.randomUUID?.() || '00000000-0000-4000-8000-000000000000' }
  }

  function toast(message, type = 'info') { try { root.toast?.(message, type) } catch (_) {} }
  function removeSummary(id) { summaries.delete(String(id)) }
  function appState() { return root.App?._getState?.() || root.S || null }

  function escapeHtml(value) {
    if (root.MTSafeRender?.escapeHtml) return root.MTSafeRender.escapeHtml(value)
    return String(value ?? '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[character]))
  }

  function safeSummary(item) {
    const allowed = ['capture_id', 'status', 'accepted_at', 'updated_at', 'source', 'bank', 'amount', 'currency', 'direction', 'merchant', 'description', 'account_last4', 'card_last4', 'transaction_date', 'transaction_datetime', 'captured_at', 'capture_method', 'profile_id', 'profile_name', 'profile_version', 'parse_status', 'reason']
    return Object.fromEntries(allowed.filter(key => item && Object.prototype.hasOwnProperty.call(item, key)).map(key => [key, item[key]]))
  }

  async function refresh(view = 'pending') {
    const scope = requireAuth()
    const selectedView = view === 'dismissed' ? 'dismissed' : 'pending'
    const result = await request('shortcut-inbox', `?view=${selectedView}&limit=50`, {}, scope)
    ensureScope(scope)
    const reviewed = selectedView === 'pending'
      ? [...claims.entries()].map(([id, claim]) => [id, safeSummary({ ...(summaries.get(id) || {}), capture_id: id, ...(claim.capture || {}) })])
      : []
    summaries.clear()
    for (const item of Array.isArray(result.items) ? result.items : []) summaries.set(String(item.capture_id), safeSummary(item))
    for (const [id, item] of reviewed) if (!summaries.has(id)) summaries.set(id, item)
    if (selectedView === 'pending') {
      const serverCount = Number.isFinite(Number(result.count)) ? Number(result.count) : summaries.size
      pendingCount = Math.max(serverCount, summaries.size)
    }
    unreadableCount = Math.max(0, Number(result.unreadable) || 0)
    loaded = true
    summariesView = selectedView
    inboxError = ''
    updateInboxBadge()
    return snapshot()
  }

  async function claim(id) {
    const scope = requireAuth()
    const result = await request('shortcut-inbox', '/claim', { method: 'POST', body: { capture_id: String(id), device_id: clientDeviceId() } }, scope)
    ensureScope(scope)
    claims.set(String(id), { ...result, captureId: String(id) })
    const preview = safeSummary({ ...(summaries.get(String(id)) || {}), capture_id: String(id), ...(result.capture || {}) })
    delete preview.raw_text
    delete preview.relevant_text
    summaries.set(String(id), preview)
    return result
  }
  async function release(id) {
    const capture = claims.get(String(id)); if (!capture) return { ok: true }
    const scope = requireAuth()
    const result = await request('shortcut-inbox', '/release', { method: 'POST', body: { capture_id: String(id), claim_secret: capture.claim_secret } }, scope)
    claims.delete(String(id)); if (activeCaptureId === String(id)) { activeCaptureId = ''; activeDateFallback = null }
    return result
  }
  async function dismiss(id) {
    const capture = claims.get(String(id))
    const result = await request('shortcut-inbox', '/dismiss', { method: 'POST', body: { capture_id: String(id), ...(capture?.claim_secret ? { claim_secret: capture.claim_secret } : {}) } })
    claims.delete(String(id)); removeSummary(id); pendingCount = Math.max(0, pendingCount - 1); updateInboxBadge()
    return result
  }
  async function restore(id) {
    const result = await request('shortcut-inbox', '/restore', { method: 'POST', body: { capture_id: String(id) } })
    pendingCount += 1; updateInboxBadge()
    return result
  }
  async function listTokens() { return request('manage-shortcut-tokens', '') }
  async function createToken(label) { return request('manage-shortcut-tokens', '', { method: 'POST', body: { label } }) }
  async function revokeToken(id) { return request('manage-shortcut-tokens', `/${encodeURIComponent(id)}/revoke`, { method: 'POST', body: {} }) }
  async function listProfiles() { return request('shortcut-parser-profiles', '') }
  async function getProfile(id) { return request('shortcut-parser-profiles', `/${encodeURIComponent(id)}`) }
  async function createProfile(input) { return request('shortcut-parser-profiles', '', { method: 'POST', body: input }) }
  async function updateProfile(id, input) { return request('shortcut-parser-profiles', `/${encodeURIComponent(id)}`, { method: 'PUT', body: input }) }
  async function archiveProfile(id, expectedVersion) { return request('shortcut-parser-profiles', `/${encodeURIComponent(id)}/archive`, { method: 'POST', body: { expected_version: expectedVersion } }) }

  async function acknowledge(capture, scope = requireAuth()) {
    const transactionId = core.transactionId(capture.captureId)
    try {
      const result = await request('shortcut-inbox', '/consume', { method: 'POST', body: { capture_id: capture.captureId, claim_secret: capture.claim_secret, transaction_id: transactionId } }, scope)
      claims.delete(capture.captureId); removeSummary(capture.captureId); pendingCount = Math.max(0, pendingCount - 1); updateInboxBadge(); if (activeCaptureId === capture.captureId) { activeCaptureId = ''; activeDateFallback = null }
      return result
    } catch (error) {
      if (error.retryable || error.status === 401 || error.code === 'capture_claimed') {
        ensureScope(scope)
        enqueue(core.makeAckJob(capture.captureId, transactionId, capture.capture?.dedupe_version, capture.capture?.dedupe_key, new Date().toISOString()), scope.userId)
      }
      throw error
    }
  }

  async function retryAcknowledgements() {
    const scope = authSnapshot()
    if (!scope.userId || !scope.accessToken || !online()) return { attempted: 0, remaining: readQueue(scope.userId).length }
    let queue = readQueue(scope.userId); let attempted = 0
    for (const job of queue.slice()) {
      attempted++
      try {
        await request('shortcut-inbox', '/ack', { method: 'POST', body: { capture_id: job.captureId } }, scope)
        queue = queue.filter(item => item.captureId !== job.captureId)
      } catch (error) {
        if (!error.retryable && error.status !== 401 && error.code !== 'capture_claimed') queue = queue.filter(item => item.captureId !== job.captureId)
        else queue = core.mergeAckJob(queue, { ...job, attempts: Number(job.attempts || 0) + 1, nextAttemptAt: new Date().toISOString() })
      }
    }
    ensureScope(scope); writeQueue(scope.userId, queue)
    return { attempted, remaining: queue.length }
  }

  async function openDraft(id) {
    const existing = claims.get(String(id))
    if (existing?.capture?.parse_status === 'needs_review') return openNeedsReview(id)
    const capture = claims.get(String(id)) || await claim(id)
    try {
      const payload = capture.capture || capture
      if (payload.parse_status === 'needs_review') return openNeedsReview(id)
      const state = appState()
      if (!state) throw new TransportError('APP_STATE_UNAVAILABLE', 'app_state_unavailable')
      const merchant = root.MTQuickCapture?.matchMerchant?.(payload.merchant, state.merchants || [])
      const mapped = core.mapCaptureToDraft({ ...payload, merchant: merchant?.name || payload.merchant, capture_id: String(id) }, {
        wallets: state.wallets || [],
        suggestCategory: (value, type) => root.MTQuickCapture?.suggestCategoryId?.(value, type) || '',
        suggestWallet: value => root.App?._suggestWalletForMerchant?.(value.merchant, value.direction === 'credit' ? 'income' : 'expense') || '',
      })
      const pair = core.inboxFlags ? core.inboxFlags([...summaries.values()], state.transactions || [], state.wallets || []).get(String(id)) : null
      if (pair?.kind === 'transfer') {
        Object.assign(mapped.draft, { type: 'transfer', walletId: pair.fromWalletId, toWalletId: pair.toWalletId, categoryId: '', merchant: '' })
      }
      state.txMode = 'add'
      state.editingTxId = null
      state.tx = {
        type: 'expense', amount: '', walletId: '', toWalletId: '', categoryId: '', merchant: '', note: '', date: '',
        isRecurring: false, isInstallment: false, sharedExpense: { enabled: false }, reimbursesSharedExpenseTxId: '', splitBillId: '',
        ...mapped.draft,
        externalCapture: { provider: 'ios_shortcut', captureId: String(id), dedupeVersion: payload.dedupe_version, dedupeKey: payload.dedupe_key },
      }
      activeCaptureId = String(id)
      activeDateFallback = mapped.usedCapturedAtFallback ? { captureId: String(id), date: mapped.draft.date } : null
      root.App?.openOverlay?.('overlay-add-tx')
      root.App?._renderAddTxDetail?.()
      return mapped
    } catch (error) {
      // Claiming happens before mapping so only one reviewer can edit a draft.
      // If the app cannot open the review surface, release the lease instead of
      // leaving the capture invisible to the pending Inbox forever.
      try { await release(id) } catch (_) {}
      throw error
    }
  }

  function capturedDate(value) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(String(value || '')))
      const get = type => parts.find(part => part.type === type)?.value || ''
      const result = `${get('year')}-${get('month')}-${get('day')}`
      return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : ''
    } catch (_) { return '' }
  }

  const REVIEW_REASON_LABELS = Object.freeze({
    notification_content_unavailable: 'ไม่พบเนื้อหาแจ้งเตือน',
    no_variant_match: 'รูปแบบยังไม่ตรงกับโปรไฟล์',
    ambiguous_variant: 'ตรงกับหลายรูปแบบ',
    incomplete_fields: 'ข้อมูลธุรกรรมไม่ครบ',
    unsupported_currency: 'สกุลเงินยังไม่รองรับ',
    unrecognized_format: 'ยังไม่รู้จักรูปแบบแจ้งเตือนนี้',
  })

  function reviewReasonLabel(reason) { return REVIEW_REASON_LABELS[reason] || 'ต้องตรวจสอบด้วยตนเอง' }

  function isUnrecognized(item) { return item?.source === 'unrecognized' }

  function needsReviewTitle(item) {
    return String(item?.profile_name || '') || (isUnrecognized(item) ? 'แจ้งเตือนที่ยังอ่านไม่ได้' : 'ต้องตรวจเอง')
  }

  function manualReviewSeed(payload, currentType) {
    const hint = Number(payload?.amount_hint)
    const amount = Number.isFinite(hint) && hint > 0 ? hint.toFixed(2) : '0.00'
    const type = payload?.direction_hint === 'credit' ? 'income' : payload?.direction_hint === 'debit' ? 'expense' : (currentType === 'income' ? 'income' : 'expense')
    return { amount, type }
  }

  function bindNeedsReviewActions() {
    const screen = root.document?.querySelector?.('.shortcut-needs-review')
    if (!screen) return
    const id = screen.dataset.shortcutNeedsReviewId
    const payload = claims.get(String(id))?.capture || {}
    screen.querySelectorAll('[data-needs-review-action]').forEach(button => button.addEventListener('click', async event => {
      event.preventDefault()
      const action = button.dataset.needsReviewAction
      try {
        if (action === 'back') { await onTransactionClose(); mountInbox(renderInboxMarkup(snapshot(), inboxView)) }
        else if (action === 'manual') await openManualReview(id)
        else if (action === 'edit-profile') await openProfileEditorForReview(id, payload)
        else if (action === 'dismiss') root.App?.showConfirm?.({ title: 'ทิ้งรายการนี้?', body: 'รายการจะถูกย้ายไปอยู่รายการที่ซ่อน', danger: true, confirmLabel: 'ทิ้งรายการ', onConfirm: async () => { await dismiss(id); await openInbox(inboxView) } })
      } catch (error) { toast(error?.message || 'ดำเนินการไม่สำเร็จ', 'error') }
    }))
  }

  async function openNeedsReview(id) {
    const capture = claims.get(String(id)) || await claim(id)
    const payload = capture.capture || capture
    if (payload.parse_status !== 'needs_review') return openDraft(id)
    activeCaptureId = String(id)
    activeDateFallback = null
    root.App?.openSubScreen?.(renderNeedsReviewMarkup(payload, id), { animate: false })
    bindNeedsReviewActions()
    return { capture, payload }
  }

  async function openManualReview(id) {
    const capture = claims.get(String(id))
    if (!capture) throw new TransportError('CLAIM_REQUIRED')
    const payload = capture.capture || capture
    const state = appState()
    if (!state) throw new TransportError('APP_STATE_UNAVAILABLE', 'app_state_unavailable')
    const date = capturedDate(payload.captured_at)
    state.txMode = 'add'; state.editingTxId = null
    const seed = manualReviewSeed(payload, state.tx?.type)
    state.tx = {
      type: seed.type, amount: seed.amount, walletId: '', toWalletId: '', categoryId: '', merchant: '', note: '', date,
      isRecurring: false, isInstallment: false, sharedExpense: { enabled: false }, reimbursesSharedExpenseTxId: '', splitBillId: '',
      externalCapture: { provider: 'ios_shortcut', captureId: String(id), dedupeVersion: payload.dedupe_version, dedupeKey: payload.dedupe_key },
    }
    activeCaptureId = String(id)
    activeDateFallback = date ? { captureId: String(id), date } : null
    root.App?.openOverlay?.('overlay-add-tx'); root.App?._renderAddTxDetail?.(); injectReviewDisclosure()
    return state.tx
  }

  async function openProfileEditorForReview(id, payload) {
    await release(id)
    root.MTShortcutProfiles?.openEditor?.(String(payload.profile_id || ''), { sampleText: String(payload.raw_text || payload.relevant_text || ''), captureId: String(id) })
  }

  function onTransactionSave(context) {
    if (context?.result !== true || !activeCaptureId) return undefined
    const captureId = activeCaptureId
    const capture = claims.get(captureId)
    if (!capture) return undefined
    const state = appState()
    const savedType = state?.tx?.type
    activeCaptureId = ''
    activeDateFallback = null
    if (['expense', 'income', 'transfer'].includes(savedType) && capture.capture) {
      // A transfer's capture is one side of it: a debit belongs to the source
      // wallet, a credit to the destination.
      const creditSide = savedType === 'transfer' ? capture.capture.direction === 'credit' : savedType === 'income'
      const mappedWallet = savedType === 'transfer' && creditSide ? state?.tx?.toWalletId : state?.tx?.walletId
      const key = core.aliasKey({ ...capture.capture, direction: creditSide ? 'credit' : 'debit' })
      if (key && mappedWallet) {
        state.wallets = core.rememberWalletAlias(state.wallets || [], mappedWallet, key)
        try { root.persist?.('shortcut.capture.alias', { dirtyKeys: ['wallets'] }) } catch (_) {}
      }
    }
    const promise = acknowledge({ ...capture, captureId }).catch(error => {
      if (error.code !== 'AUTH_SCOPE_CHANGED') toast('บันทึกแล้ว แต่รอเชื่อมต่อ Inbox เพื่อยืนยัน', 'warn')
      return null
    })
    return promise
  }

  function onTransactionClose() {
    if (!activeCaptureId) return undefined
    const id = activeCaptureId
    activeCaptureId = ''
    activeDateFallback = null
    if (!online()) return undefined
    return release(id).catch(() => undefined)
  }

  function snapshot() {
    const scope = authSnapshot()
    return Object.freeze({ loaded, unreadable: unreadableCount, userId: scope.userId, summaries: Object.freeze([...summaries.values()].map(item => safeSummary(item))), activeCaptureId, ackQueue: Object.freeze(readQueue(scope.userId).map(job => ({ ...job }))) })
  }

  function dateLabel(value) {
    if (!value) return ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value)
    try { return new Date(value).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) } catch (_) { return String(value) }
  }

  function amountLabel(item) {
    const amount = Number(item?.amount)
    if (!Number.isFinite(amount)) return ''
    return `${amount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${String(item?.currency || 'THB')}`
  }

  const CHANNEL_LABELS = Object.freeze({ line_notification: 'แจ้งเตือน', slip_image: 'สลิป', whats_on_screen: 'หน้าจอ' })
  const SOURCE_LABELS = Object.freeze({ bank_slip: 'สลิปธนาคาร', unrecognized: 'แจ้งเตือน' })

  function duplicateHint(flag) {
    if (!flag) return ''
    if (flag.kind === 'transfer') return 'มีเงินเข้าอีกบัญชีของคุณยอดเท่ากัน อาจเป็นการโอนระหว่างบัญชี'
    if (flag.kind === 'saved') return 'อาจซ้ำกับรายการที่บันทึกแล้ว'
    return `อาจซ้ำกับรายการจาก${CHANNEL_LABELS[flag.otherMethod] || 'Shortcut'}`
  }

  function rerenderInbox(error = null) {
    inboxError = error || ''
    if (!root.document?.querySelector?.('.shortcut-inbox-screen')) return
    mountInbox(renderInboxMarkup(snapshot(), inboxView, inboxError))
  }

  // Animated List (spec §6.1): once the list has loaded, rows that arrive slide
  // in and rows that went (saved, hidden) play out where they stood. The first
  // load and a view switch render still.
  let lastMount = null
  function mountInbox(markup) {
    const doc = root.document
    const before = lastMount
    root.App?.openSubScreen?.(markup, { animate: false })
    bindInboxActions()
    const rows = Array.from(doc?.querySelectorAll?.('.shortcut-inbox-screen .sc-row[data-shortcut-inbox-id]') || [])
    lastMount = { view: inboxView, loaded: !!snapshot().loaded, rows: rows.map((el, index) => ({ id: el.dataset.shortcutInboxId, index, clone: el.cloneNode(true) })) }
    const M = root.MTMotion
    if (!M || M.reduced() || !before || !before.loaded || before.view !== inboxView) return
    const was = new Set(before.rows.map(r => r.id))
    const now = new Set(lastMount.rows.map(r => r.id))
    rows.filter(el => !was.has(el.dataset.shortcutInboxId)).forEach(el => M.enter(el))
    const list = doc.querySelector('.shortcut-inbox-screen .sc-list')
    if (!list) return
    before.rows.filter(r => !now.has(r.id)).forEach(r => {
      const ghost = r.clone
      ghost.setAttribute('aria-hidden', 'true')
      ghost.setAttribute('inert', '')
      list.insertBefore(ghost, list.children[Math.min(r.index, list.children.length)] || null)
      M.leave(ghost).then(() => ghost.remove())
    })
  }

  function bindInboxActions() {
    const doc = root.document
    const screen = doc?.querySelector?.('.shortcut-inbox-screen')
    if (!screen) return
    screen.querySelectorAll('[data-shortcut-inbox-action]').forEach(button => {
      if (button.dataset.shortcutInboxBound) return
      button.dataset.shortcutInboxBound = '1'
      button.addEventListener('click', async event => {
        event.preventDefault()
        const action = button.dataset.shortcutInboxAction
        const id = button.dataset.shortcutInboxId
        try {
          if (action === 'close') {
            root.App?.closeSubScreen?.()
          } else if (action === 'open') {
            await openDraft(id)
            injectReviewDisclosure()
          } else if (action === 'dismiss') {
            root.App?.showConfirm?.({ title: 'ซ่อนรายการนี้?', body: 'รายการจะย้ายไปอยู่ในรายการที่ซ่อน และกู้คืนได้ภายหลัง', confirmLabel: 'ซ่อนรายการ', onConfirm: async () => { try { await dismiss(id); await openInbox(inboxView) } catch (error) { toast(error?.message || 'ซ่อนรายการไม่สำเร็จ', 'error'); rerenderInbox(error) } } })
          } else if (action === 'restore') {
            await restore(id)
            await openInbox(inboxView)
          } else if (action === 'toggle-view') {
            if (inboxLoading) return
            await openInbox(inboxView === 'pending' ? 'dismissed' : 'pending')
          } else if (action === 'login') {
            const auth = root.MTAuthSync
            if (typeof auth?.signInWithGoogle === 'function') await auth.signInWithGoogle()
            else toast('เปิดหน้าเข้าสู่ระบบไม่ได้ ลองเปิดแอปใหม่', 'error')
          } else if (action === 'refresh') {
            if (inboxLoading) return
            await openInbox(inboxView)
          }
        } catch (error) {
          toast(error?.message || 'ดำเนินการไม่สำเร็จ', 'error')
          rerenderInbox(error)
        }
      })
    })
  }

  async function openInbox(view = 'pending') {
    inboxView = view === 'dismissed' ? 'dismissed' : 'pending'
    inboxError = ''
    inboxLoading = true
    mountInbox(renderInboxMarkup(snapshot(), inboxView))
    try { await refresh(inboxView); inboxLoading = false; rerenderInbox() } catch (error) { inboxLoading = false; rerenderInbox(error) }
  }

  const OUTCOME_LABELS = Object.freeze({
    queued: 'เข้า Inbox แล้ว',
    needs_review: 'เข้า Inbox (ต้องตรวจเอง)',
    duplicate: 'ซ้ำกับรายการเดิม',
    ignored_otp: 'ข้าม: รหัส OTP',
    ignored_promotion: 'ข้าม: โปรโมชัน',
    ignored_not_financial: 'ข้าม: ไม่ใช่รายการเงิน',
    ignored_empty: 'ข้าม: ไม่มีข้อความ',
    ignored_profile_rule: 'ข้ามตามโปรไฟล์',
    unreadable: 'อ่านไม่สำเร็จ',
    invalid_capture: 'ข้อมูลไม่ถูกต้อง (ตรวจเวลาเครื่อง)',
    rate_limited: 'ส่งถี่เกินไป ลองใหม่ภายหลัง',
    server_error: 'ระบบขัดข้องชั่วคราว',
  })

  function bindTokenActions() {
    const doc = root.document
    const screen = doc?.querySelector?.('.shortcut-token-screen')
    if (!screen) return
    screen.querySelector('[data-shortcut-token-action="close"]')?.addEventListener('click', () => { tokenResult = null; root.App?.closeSubScreen?.() })
    screen.querySelector('[data-shortcut-token-form]')?.addEventListener('submit', async event => {
      event.preventDefault()
      if (tokenBusy) return
      const label = screen.querySelector('#shortcut-token-label')?.value || ''
      tokenBusy = true
      const submit = screen.querySelector('[data-shortcut-token-form] button[type="submit"]')
      if (submit) { submit.disabled = true; submit.setAttribute('aria-busy', 'true') }
      try { tokenResult = await createToken(label); tokenBusy = false; await openTokenSettings({ preserveIssued: true }) } catch (error) { tokenBusy = false; rerenderToken(error, 'สร้าง Token ไม่สำเร็จ') }
    })
    screen.querySelectorAll('.shortcut-token-revoke').forEach(button => button.addEventListener('click', () => {
      root.App?.showConfirm?.({ title: 'ยกเลิก Token นี้?', body: 'Shortcut ที่ใช้ Token นี้จะส่งข้อมูลไม่ได้อีก', danger: true, confirmLabel: 'ยกเลิก Token', onConfirm: async () => { try { await revokeToken(button.dataset.shortcutTokenId); await openTokenSettings() } catch (error) { rerenderToken(error, 'ยกเลิก Token ไม่สำเร็จ') } } })
    }))
    screen.querySelector('.shortcut-token-copy')?.addEventListener('click', async event => {
      const button = event.currentTarget
      const secret = button.dataset.shortcutTokenCopy || ''
      if (typeof root.App?.copyText === 'function') {
        await root.App.copyText(secret, button, { okLabel: 'คัดลอกแล้ว', toastMsg: 'คัดลอก Token แล้ว' })
        return
      }
      try {
        if (!root.navigator?.clipboard?.writeText) throw new Error('clipboard_unavailable')
        await root.navigator.clipboard.writeText(secret)
        toast('คัดลอก Token แล้ว', 'success')
      } catch (_) {
        toast('คัดลอกไม่สำเร็จ ให้แตะค้างที่ Token', 'warn')
      }
    })
  }

  // A failed create or revoke keeps the list that was on screen; only a
  // failed load has no list to show.
  function rerenderToken(error = null, what = 'โหลด Token ไม่สำเร็จ') {
    if (!root.document?.querySelector?.('.shortcut-token-screen')) return
    root.App?.openSubScreen?.(renderTokenMarkup(tokenList || {}, error, what), { animate: false })
    bindTokenActions()
  }

  async function openTokenSettings({ preserveIssued = false } = {}) {
    if (!preserveIssued) tokenResult = null
    root.App?.openSubScreen?.(renderTokenMarkup(tokenList || { loading: true }), { animate: false })
    bindTokenActions()
    try { const result = await listTokens(); tokenList = result; root.App?.openSubScreen?.(renderTokenMarkup(result), { animate: false }); bindTokenActions() } catch (error) { rerenderToken(error) }
  }

  function openShortcutProfileSettings() {
    return root.MTShortcutProfiles?.openList?.()
  }

  if (root.App) {
    root.App.openShortcutTokenSettings = openTokenSettings
    root.App.openShortcutProfileSettings = openShortcutProfileSettings
    root.App.openShortcutInbox = view => openInbox(view)
    root.App.openShortcutGuide = (key, back) => openGuide(key, back)
  }

  function updateInboxBadge() {
    const badge = root.document?.querySelector?.('.shortcut-inbox-badge')
    if (badge) { const count = pendingCount; badge.textContent = count > 99 ? '99+' : String(count); badge.hidden = count < 1 }
    try { injectHomeInboxRow() } catch (_) {}
  }

  function injectShortcutLauncher() {
    const doc = root.document
    const fab = doc?.getElementById?.('fab')
    if (!fab) return
    // Calm: the entry is the row in ต้องจัดการ, not a floating button above +.
    doc.getElementById('fab-shortcut')?.remove()
    updateInboxBadge()
  }

  function injectDateFallbackWarning() {
    const doc = root.document
    const existing = doc?.querySelector?.('.shortcut-capture-date-warning')
    const state = appState()
    const fallback = activeDateFallback
    const shouldShow = Boolean(fallback && fallback.captureId === activeCaptureId && String(state?.tx?.date || '') === String(fallback.date || ''))
    if (!shouldShow) { existing?.remove?.(); return }
    if (existing) return
    const input = doc?.getElementById?.('tx-date')
    const host = input?.closest?.('.form-group') || input?.parentElement
    if (!host || !doc?.createElement) return
    const warning = doc.createElement('div')
    warning.className = 'shortcut-capture-date-warning form-hint'
    warning.setAttribute('role', 'status')
    warning.textContent = 'ไม่พบวันที่รายการ จึงใช้วันที่รับแจ้งเตือน โปรดตรวจสอบ'
    host.appendChild(warning)
  }

  // ── Calm Minimal (spec §4.13: Inbox, ต้องตรวจเอง, Token, คู่มือในแอป) ──
  // Same data-* hooks and root classes as the legacy markup so the existing
  // bind* functions keep working; only the look and grouping change.
  const CHANNEL_TILE_CALM = Object.freeze({ line_notification: 'bell', slip_image: 'qr', whats_on_screen: 'phone' })
  const OUTCOME_TONE_CALM = Object.freeze({ queued: 'income', needs_review: 'amber', unreadable: 'expense', invalid_capture: 'expense', rate_limited: 'expense', server_error: 'expense' })
  let reviewRawOpen = false

  function bangkokParts(value) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value))
      const get = type => parts.find(part => part.type === type)?.value || ''
      return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` }
    } catch (_) { return null }
  }

  // "12:58" today, "3 ธ.ค. 12:58" otherwise; a date-only value shows the date alone.
  function shortWhenCalm(item) {
    const value = item?.transaction_datetime || item?.captured_at || item?.accepted_at || item?.transaction_date
    if (!value) return ''
    const dayText = day => { try { return new Date(`${day}T00:00:00+07:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' }) } catch (_) { return day } }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return dayText(String(value))
    const at = bangkokParts(value)
    if (!at || !/^\d{4}-\d{2}-\d{2}$/.test(at.day)) return ''
    const today = bangkokParts(Date.now())
    return at.day === today?.day ? at.time : `${dayText(at.day)} ${at.time}`
  }

  function sourceLineCalm(item) {
    const head = [CHANNEL_LABELS[item?.capture_method] || SOURCE_LABELS[item?.source] || 'Shortcut', shortWhenCalm(item)].filter(Boolean).join(' ')
    const last4 = item?.account_last4 || item?.card_last4
    const bank = [item?.bank || '', last4 ? `••••${last4}` : ''].filter(Boolean).join(' ')
    return [head, bank].filter(Boolean).join(' · ')
  }

  function signedAmountCalm(item) {
    const amount = Number(item?.amount)
    if (!Number.isFinite(amount)) return ''
    const text = amount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const currency = String(item?.currency || 'THB')
    const sign = item?.direction === 'credit' ? '+' : item?.direction === 'debit' ? '−' : ''
    return `${sign}${text}${currency === 'THB' ? '' : ` ${currency}`}`
  }

  function inboxRowCalm(item, dismissed, duplicate) {
    const I = root.MTIcons
    const id = escapeHtml(item.capture_id)
    const needsReview = item.parse_status === 'needs_review'
    const title = escapeHtml(needsReview ? needsReviewTitle(item) : (item.merchant || item.description || item.bank || SOURCE_LABELS[item.source] || 'รายการจาก Shortcut'))
    const tile = I.tile(needsReview ? 'warn' : (CHANNEL_TILE_CALM[item.capture_method] || 'shortcut'), { size: 'sm' })
    const sub = needsReview ? [sourceLineCalm(item).split(' · ')[0], reviewReasonLabel(item.reason)].filter(Boolean).join(' · ') : sourceLineCalm(item)
    const isTransfer = duplicate?.kind === 'transfer'
    const hint = duplicate ? (isTransfer ? 'ระหว่างบัญชีของคุณ' : duplicateHint(duplicate).replace(/^อาจซ้ำ/, '')) : ''
    const badges = duplicate ? `<div class="cm-row-badges"><span class="cm-badge${isTransfer ? '' : ' amber'}">${isTransfer ? 'อาจเป็นโอน' : 'อาจซ้ำ'}</span><span class="cm-caption">${escapeHtml(hint)}</span></div>` : ''
    const amount = needsReview ? '' : signedAmountCalm(item)
    const tone = item.direction === 'credit' ? ' cm-in' : ''
    const main = `${tile}<span class="cm-row-main"><span class="cm-row-title">${title}</span><span class="cm-row-sub">${escapeHtml(sub || 'ไม่พบข้อมูลบัญชีหรือบัตร')}</span>${badges}</span>`
    if (dismissed) {
      return `<div class="cm-row sc-row" data-shortcut-inbox-id="${id}">${main}<span class="cm-row-value cm-num${tone}">${escapeHtml(amount)}</span><button type="button" class="cm-btn sm ghost" data-shortcut-inbox-action="restore" data-shortcut-inbox-id="${id}" aria-label="กู้คืน ${title}">กู้คืน</button></div>`
    }
    return `<button type="button" class="cm-row sc-row${needsReview ? ' sc-row-review' : ''}" data-shortcut-inbox-action="open" data-shortcut-inbox-id="${id}" aria-label="ตรวจสอบรายการ ${title}">${main}${amount ? `<span class="cm-row-value cm-num${tone}">${escapeHtml(amount)}</span>` : ''}${I.glyph('chevR', 18)}</button>`
  }

  const ERROR_TEXT_CALM = Object.freeze({ OFFLINE: 'ไม่มีอินเทอร์เน็ต', AUTH_REQUIRED: 'เข้าสู่ระบบก่อน', AUTH_SCOPE_CHANGED: 'บัญชีเปลี่ยนแล้ว ลองใหม่', CONFIG_MISSING: 'ยังไม่ได้ตั้งค่าการเชื่อมต่อ', TIMEOUT: 'เชื่อมต่อนานเกินไป' })
  function errorTextCalm(error) {
    const message = String(error?.message || '')
    return ERROR_TEXT_CALM[error?.code] || (/[\u0E00-\u0E7F]/.test(message) ? message : 'ลองใหม่อีกครั้ง')
  }

  function renderInboxMarkup(state = snapshot(), view = inboxView, error = inboxError) {
    const I = root.MTIcons
    const dismissed = view === 'dismissed'
    // Rows loaded for the other tab are not this tab's: show loading until
    // this tab's own list arrives.
    const ownRows = !summariesView || summariesView === (dismissed ? 'dismissed' : 'pending')
    const items = ownRows && Array.isArray(state.summaries) ? state.summaries : []
    const loadingNow = !error && (inboxLoading || !state.loaded) && !items.length
    const duplicates = !dismissed && core?.inboxFlags ? core.inboxFlags(items, appState()?.transactions || [], appState()?.wallets || []) : new Map()
    const row = item => inboxRowCalm(item, dismissed, duplicates.get(String(item.capture_id)))
    const group = (label, list) => list.length ? `<div class="cm-label"><span>${label}</span><span>${list.length}</span></div><div class="cm-card sc-list">${list.map(row).join('')}</div>` : ''
    const needs = items.filter(item => item.parse_status === 'needs_review')
    const ready = items.filter(item => item.parse_status !== 'needs_review')
    const empty = loadingNow
      ? `<div class="cm-empty sc-empty" role="status"><p class="cm-caption">กำลังโหลดรายการ…</p></div>`
      : dismissed
      ? `<div class="cm-empty sc-empty">${I.tile('shortcut', { size: 'xl' })}<b>ไม่มีรายการที่ซ่อน</b><p class="cm-caption">รายการที่ซ่อนไว้จะอยู่ที่นี่ และกู้คืนกลับมาตรวจได้</p></div>`
      : state.loaded
        ? `<div class="cm-empty sc-empty"><span class="sc-empty-wait cm-ripple" style="--rip:84px">${I.tile('shortcut', { size: 'xl' })}</span><b>ไม่มีรายการรอตรวจ</b><p class="cm-caption">รายการใหม่จาก Shortcut จะมาอยู่ที่นี่ก่อนบันทึกจริง</p><button type="button" class="cm-btn ghost sm" onclick="App.openShortcutTokenSettings()">ดูการเชื่อมต่อ</button></div>`
        : `<div class="cm-empty sc-empty" role="status"><p class="cm-caption">กำลังโหลดรายการ…</p></div>`
    // P1-21: signed out is not a failure to retry; the inbox lives in the
    // account, so the way forward is signing in.
    const signedOut = error?.code === 'AUTH_REQUIRED'
    const body = signedOut
      ? `<div class="cm-empty sc-empty sc-signin">${I.tile('lock', { size: 'xl' })}<b>Inbox ต้องใช้บัญชี</b><p class="cm-caption">รายการจาก Shortcut ส่งผ่านบัญชีของคุณ เข้าสู่ระบบเพื่อดูรายการที่รอตรวจ</p><button type="button" class="cm-btn sm" data-shortcut-inbox-action="login">เข้าสู่ระบบ</button></div>`
      : error
      ? `<div class="cm-banner error sc-banner" role="alert">${I.glyph('warn', 18)}<span>โหลด Inbox ไม่สำเร็จ · ${escapeHtml(errorTextCalm(error))}</span></div><button type="button" class="cm-btn ghost sc-retry" data-shortcut-inbox-action="refresh">ลองอีกครั้ง</button>`
      : items.length
        ? (dismissed ? group('ที่ซ่อนไว้', items) : `${group('ต้องตรวจเอง', needs)}${group('พร้อมบันทึก', ready)}`)
        : empty
    const count = pendingCount > 99 ? '99+' : String(pendingCount || '')
    return `<section class="shortcut-inbox-screen sc-calm" aria-label="รายการจาก Shortcut">
      <div class="sub-header cm-subhead"><button type="button" class="btn-icon" data-shortcut-inbox-action="close" aria-label="กลับ">${I.glyph('chevL', 22)}</button><h2>รายการจาก Shortcut</h2><button type="button" class="btn-icon" data-shortcut-inbox-action="refresh" aria-label="รีเฟรช"${inboxLoading ? ' aria-busy="true"' : ''}>${I.glyph('refresh', 20)}</button></div>
      <div class="sub-scroll sc-body">
        <div class="cm-seg sc-seg" role="group" aria-label="มุมมอง">
          <button type="button" aria-pressed="${!dismissed}"${dismissed ? ' data-shortcut-inbox-action="toggle-view"' : ''}>รอตรวจ${count ? ` ${count}` : ''}</button>
          <button type="button" aria-pressed="${dismissed}"${dismissed ? '' : ' data-shortcut-inbox-action="toggle-view"'}>ที่ซ่อน</button>
        </div>
        ${!error && ownRows && Number(state.unreadable) > 0 ? `<div class="cm-banner warn sc-banner" role="status">${I.glyph('warn', 18)}<span>มี ${Number(state.unreadable)} รายการที่ส่งมาแล้วแต่เปิดอ่านไม่ได้ เปิดแอปธนาคารเพื่อดูแล้วจดเอง</span></div>` : ''}
        <div class="shortcut-inbox-list sc-groups" aria-live="polite">${body}</div>
        <p class="cm-caption sc-note">${I.glyph('lock', 14)}<span>ข้อความต้นฉบับเปิดดูได้ในหน้าตรวจเท่านั้น และไม่มีรายการใดถูกบันทึกจนกว่าคุณจะกดบันทึก</span></p>
      </div>
    </section>`
  }

  function renderNeedsReviewMarkup(payload, id) {
    const I = root.MTIcons
    const unrecognized = isUnrecognized(payload)
    const raw = escapeHtml(payload.raw_text || payload.relevant_text || '')
    const title = escapeHtml(unrecognized ? needsReviewTitle(payload) : (payload.profile_name || 'โปรไฟล์แจ้งเตือน'))
    const explain = unrecognized
      ? 'ข้อความนี้ดูเป็นรายการเงิน แต่ยังไม่มีรูปแบบที่อ่านได้ ตรวจข้อความแล้วสร้างรายการเอง หรือสอนรูปแบบนี้เพื่อให้ครั้งต่อไปอ่านได้อัตโนมัติ'
      : 'ข้อความตรงกับโปรไฟล์นี้ แต่อ่านข้อมูลได้ไม่ครบ สร้างรายการเองจากข้อความ หรือปรับรูปแบบโปรไฟล์ให้อ่านได้'
    const seed = manualReviewSeed(payload)
    const guess = Number(seed.amount) > 0 ? `<p class="cm-caption sc-guess">เดาจากข้อความ: ${seed.type === 'income' ? 'รายรับ' : 'รายจ่าย'} ${escapeHtml(Number(seed.amount).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))} บาท</p>` : ''
    return `<section class="shortcut-needs-review sc-calm" data-shortcut-needs-review-id="${escapeHtml(id)}">
      <div class="sub-header cm-subhead"><button type="button" class="btn-icon" data-needs-review-action="back" aria-label="กลับ">${I.glyph('chevL', 22)}</button><h2>ต้องตรวจเอง</h2></div>
      <div class="sub-scroll sc-body">
        <div class="cm-card sc-nr-card">
          <div class="sc-nr-head">${I.tile('envelope', { size: 'sm' })}<div class="cm-row-main"><span class="cm-row-title">${title}</span><span class="cm-row-sub">${escapeHtml(sourceLineCalm(payload))}</span></div></div>
          <span class="cm-badge amber" role="status">${escapeHtml(reviewReasonLabel(payload.reason))}</span>
          <p class="sc-nr-text">${explain}</p>
          ${guess}
        </div>
        <details class="shortcut-inbox-raw sc-raw"${unrecognized ? ' open' : ''}><summary>ดูข้อความต้นฉบับ</summary><pre>${raw || 'ไม่มีข้อความ'}</pre></details>
        <div class="shortcut-needs-review-actions sc-nr-actions">
          <button type="button" class="cm-btn" data-needs-review-action="manual">สร้างรายการเอง</button>
          <button type="button" class="cm-btn ghost" data-needs-review-action="edit-profile">${unrecognized ? 'สอนรูปแบบนี้' : 'ปรับรูปแบบโปรไฟล์'}</button>
          <button type="button" class="cm-btn text danger" data-needs-review-action="dismiss">ทิ้งรายการ</button>
        </div>
      </div>
    </section>`
  }

  function tokenActivityCalm(item) {
    if (item.revoked_at) return ''
    if (!item.last_used_at && !item.last_outcome_at) return '<span class="cm-row-sub shortcut-token-activity">ยังไม่เคยได้รับข้อมูลจาก Shortcut นี้</span>'
    const lastSeen = item.last_outcome_at || item.last_used_at
    const outcome = item.last_outcome ? `<span class="cm-badge${OUTCOME_TONE_CALM[item.last_outcome] ? ` ${OUTCOME_TONE_CALM[item.last_outcome]}` : ''}">${escapeHtml(OUTCOME_LABELS[item.last_outcome] || String(item.last_outcome))}</span>` : ''
    const queued = item.last_queued_at ? `<span class="cm-row-sub shortcut-token-activity">เข้า Inbox ล่าสุด ${escapeHtml(dateLabel(item.last_queued_at))}</span>` : ''
    return `<span class="cm-row-sub shortcut-token-activity">ได้รับล่าสุด ${escapeHtml(dateLabel(lastSeen))}</span>${outcome ? `<span class="cm-row-badges">${outcome}</span>` : ''}${queued}`
  }

  function navRowCalm(tile, title, sub, onclick) {
    const I = root.MTIcons
    return `<button type="button" class="cm-row sc-nav-row" onclick="${onclick}">${I.tile(tile, { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">${title}</span>${sub ? `<span class="cm-row-sub">${sub}</span>` : ''}</span>${I.glyph('chevR', 18)}</button>`
  }

  function renderTokenMarkup(result = {}, issue = null, issueWhat = 'โหลด Token ไม่สำเร็จ') {
    const I = root.MTIcons
    const tokens = Array.isArray(result?.tokens) ? result.tokens : []
    const active = tokens.filter(item => !item.revoked_at)
    const neverReceived = active.length > 0 && active.every(item => !item.last_used_at && !item.last_outcome_at)
    const rows = tokens.map(item => `<div class="cm-row sc-token-row${item.revoked_at ? ' is-revoked' : ''}">${I.tile('key', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">${escapeHtml(item.label || 'iOS Shortcut')}</span><span class="cm-row-sub">${escapeHtml(item.secret_prefix || '')} · ${item.revoked_at ? 'ถูกยกเลิก' : 'ใช้งานอยู่'}</span>${tokenActivityCalm(item)}</span>${item.revoked_at ? '' : `<button type="button" class="cm-btn sm danger-soft shortcut-token-revoke" data-shortcut-token-id="${escapeHtml(item.id)}">ยกเลิก</button>`}</div>`).join('')
    const issued = tokenResult?.token ? `<div class="cm-card sc-issued" role="status"><div class="cm-banner">${I.glyph('warn', 18)}<span>คัดลอก Token นี้ตอนนี้ จะแสดงครั้งเดียวและดูซ้ำไม่ได้</span></div><code class="sc-code">${escapeHtml(tokenResult.token)}</code><button type="button" class="cm-btn shortcut-token-copy" data-shortcut-token-copy="${escapeHtml(tokenResult.token)}">${I.glyph('copy', 18)}คัดลอก Token</button><p class="cm-caption">วางใน Shortcut ที่ช่อง Token แล้วปิดหน้านี้ได้เลย</p></div>` : ''
    const help = active.length ? `<div class="cm-label"><span>อ่านผลล่าสุด</span></div><div class="cm-card sc-read">
        <div class="sc-read-row"><b>เวลาไม่ขยับ</b><span class="cm-caption">Automation ไม่ถูกเรียก หรือ Token ใน Shortcut ไม่ถูกต้อง</span></div>
        <div class="sc-read-row"><b>ข้าม: …</b><span class="cm-caption">ส่งถึงแล้ว แต่ข้อความไม่ใช่รายการเงิน เช่น OTP หรือโปรโมชัน · ไม่เก็บข้อความ</span></div>
        <div class="sc-read-row"><b>เข้า Inbox แล้ว</b><span class="cm-caption">พร้อมให้ตรวจในรายการจาก Shortcut</span></div>
      </div>` : ''
    return `<section class="shortcut-token-screen sc-calm">
      <div class="sub-header cm-subhead"><button type="button" class="btn-icon" data-shortcut-token-action="close" aria-label="กลับ">${I.glyph('chevL', 22)}</button><h2>เชื่อมต่อ iOS Shortcut</h2></div>
      <div class="sub-scroll sc-body">
        <p class="cm-caption sc-intro">สร้าง Token ให้ Shortcut ส่งแจ้งเตือนและสลิปเข้า Inbox เพื่อให้คุณตรวจก่อนบันทึก</p>
        ${issue ? `<div class="cm-banner error sc-banner" role="alert">${I.glyph('warn', 18)}<span>${escapeHtml(issueWhat)} · ${escapeHtml(errorTextCalm(issue))}</span></div>` : ''}
        ${neverReceived ? `<div class="cm-banner info sc-banner" role="status">${I.glyph('info', 18)}<span>ยังไม่เคยได้รับข้อมูล ตั้ง Automation แจ้งเตือนแล้วลองทำรายการเล็ก ๆ ดู</span></div>` : ''}
        ${issued}
        <form class="cm-card sc-token-form shortcut-token-form" data-shortcut-token-form><label class="form-label" for="shortcut-token-label">ชื่ออุปกรณ์หรือ Shortcut</label><div class="sc-token-input"><input id="shortcut-token-label" class="form-input" maxlength="64" required placeholder="เช่น iPhone ส่วนตัว" autocomplete="off"><button type="submit" class="cm-btn">สร้าง Token</button></div></form>
        <div class="cm-label"><span>Token</span>${tokens.length ? `<span>${tokens.length}</span>` : ''}</div>
        <div class="cm-card sc-list shortcut-token-list">${rows || `<div class="cm-empty sc-empty-sm"${result?.loading ? ' role="status"' : ''}><p class="cm-caption">${result?.loading ? 'กำลังโหลด Token…' : 'ยังไม่มี Token'}</p></div>`}</div>
        ${help}
        <div class="cm-label"><span>ขั้นต่อไป</span></div>
        <div class="cm-card sc-list">
          ${navRowCalm('bell', 'ตั้ง Automation แจ้งเตือน', 'ตั้งครั้งเดียว ใช้กับทุกแอปการเงิน', "App.openShortcutGuide('notify','token')")}
          ${navRowCalm('qr', 'Shortcut สลิปล่าสุด', 'ใช้เมื่อแจ้งเตือนไม่เด้ง', "App.openShortcutGuide('slip','token')")}
          ${navRowCalm('envelope', 'รูปแบบแจ้งเตือนธนาคาร', 'สอนแอปที่ยังอ่านไม่ได้จากตัวอย่าง 2 รายการ', 'App.openShortcutProfileSettings()')}
          ${navRowCalm('lifebuoy', 'แจ้งเตือนไม่เด้ง', 'ตรวจ 6 ข้อ และทางเลือก', "App.openShortcutGuide('trouble','token')")}
          ${navRowCalm('shortcut', 'รายการจาก Shortcut', pendingCount ? `รอตรวจ ${pendingCount} รายการ` : 'ดูรายการรอตรวจและที่ซ่อน', 'App.openShortcutInbox()')}
        </div>
      </div>
    </section>`
  }

  // In-app guides replace the markdown setup file (spec §4.13 คู่มือในแอป).
  const GUIDES_CALM = Object.freeze({
    notify: {
      title: 'ตั้ง Automation แจ้งเตือน', tile: 'bell',
      intro: 'ตั้งครั้งเดียวสำหรับทุกแอปการเงิน ไม่ต้องตั้งทีละแอปหรือทีละโปรไฟล์',
      steps: [
        ['เลือก Notification', 'แอป Shortcuts → Automation → + → Notification'],
        ['เลือกแอปการเงินทั้งหมดในครั้งเดียว', 'เช่น K PLUS, SCB EASY, MAKE, Krungthai NEXT, เป๋าตัง, TrueMoney, Messages และ LINE · ถ้า iOS ให้เลือกได้ทีละแอป ให้สร้างแยกต่อแอปโดยเรียก Shortcut เดียวกัน'],
        ['Run Immediately', 'เลือก Run Immediately และปิด Notify When Run'],
        ['Run Shortcut', 'เพิ่ม Run Shortcut → Money Tracker - Notification Inbox แล้วตั้ง Input เป็น Notification'],
      ],
      note: 'ไม่ต้องใส่ตัวกรองข้อความ ระบบคัด OTP โปรโมชัน และแชตทิ้งให้เอง โดยไม่เก็บข้อความ',
      after: 'ทดสอบโดยทำรายการเล็ก ๆ แล้วดูบรรทัด "ได้รับล่าสุด" ในหน้าเชื่อมต่อ iOS Shortcut · ถ้าไม่อยากส่งแชต LINE/Messages ออกจากเครื่อง ให้แยกเป็น Automation ของตัวเองและกรองด้วยชื่อผู้ส่งหรือคำว่า บาท',
      links: [['lifebuoy', 'แจ้งเตือนไม่เด้ง', 'trouble']],
    },
    slip: {
      title: 'Shortcut สลิปล่าสุด', tile: 'qr',
      intro: 'ใช้เมื่อแจ้งเตือนไม่เด้ง หรือแอปไม่ส่งแจ้งเตือน · อ่านสลิปใหม่สุดใน 15 นาทีด้วย Live Text บนเครื่อง',
      steps: [
        ['เปิดบันทึกสลิปในแอปธนาคาร', 'ใน SCB EASY หรือ TrueMoney เปิดบันทึกสลิปอัตโนมัติ ให้สลิปเข้าแอปรูปภาพ'],
        ['รันเองครั้งแรก', 'เปิด Money Tracker - Slip ล่าสุด ในแอป Shortcuts แล้วกดอนุญาตการเข้าถึงรูปภาพ'],
        ['Automation แบบ App · Is Closed', 'Automation → App → เลือกแอปธนาคาร → Is Closed → Run Immediately → Run Shortcut เดียวกัน'],
        ['หรือกดเอง', 'ตั้ง Back Tap (Settings → Accessibility → Touch) หรือ Action Button ให้รัน Shortcut เดียวกัน'],
      ],
      note: 'ตัวรูปไม่ถูกส่งออกจากเครื่อง ส่งเฉพาะข้อความที่อ่านได้ · ต้องใช้ iOS 17 ขึ้นไปเพื่ออ่านภาษาไทย',
      after: 'สลิปเข้า Inbox เป็นรายจ่ายเสมอ ถ้าเป็นเงินที่คนอื่นโอนให้ ให้เปลี่ยนเป็นรายรับตอนตรวจ · ส่งสลิปเดิมซ้ำจะไม่สร้างรายการใหม่',
      links: [['bell', 'ตั้ง Automation แจ้งเตือน', 'notify']],
    },
    trouble: {
      title: 'แจ้งเตือนไม่เด้ง', tile: 'lifebuoy',
      intro: 'Automation ทำงานเฉพาะเมื่อ iOS แสดงแจ้งเตือนจริงบนเครื่อง ตรวจตามลำดับนี้',
      steps: [
        ['LINE เปิดบนคอมพิวเตอร์อยู่หรือไม่', 'ใน LINE บนคอม: Settings → Notifications → เปิด Show notifications on mobile while using PC/Mac หรือออกจากระบบบนคอม'],
        ['แชตธนาคารถูกปิดเสียง', 'เปิดแชต เช่น SCB Connect → เมนู → เปิดการแจ้งเตือน'],
        ['การแจ้งเตือนในแอป LINE', 'เปิดการแจ้งเตือนและแสดงรายละเอียดข้อความ และตรวจว่าไม่ได้พักการแจ้งเตือนไว้'],
        ['การแจ้งเตือนของ iOS', 'Settings → Notifications → LINE → เปิด Lock Screen, Notification Center, Banners และ Show Previews = Always'],
        ['Focus และ Scheduled Summary', 'Focus ที่เปิดอยู่ต้องอนุญาต LINE และ LINE ต้องไม่อยู่ใน Scheduled Summary'],
        ['ไม่ได้เปิด LINE ค้างไว้', 'ถ้าอยู่ในแอป LINE ตอนข้อความเข้า iOS จะไม่แสดง banner · ทดสอบตอนล็อกเครื่อง'],
      ],
      note: '',
      after: '',
      links: [['bell', 'เปิดแจ้งเตือนของแอปธนาคารเอง', 'notify', 'แล้วเพิ่มแอปนั้นใน Automation แจ้งเตือนเดิม'], ['qr', 'ใช้สลิปล่าสุดแทน', 'slip', 'ไม่ต้องพึ่งแจ้งเตือนเลย']],
    },
  })

  // iPhone mockup (spec §6.1): a bank notification drops in on the phone and
  // goes through the shortcut into the review list. Decorative only.
  function guidePhoneCalm() {
    const I = root.MTIcons
    return `<div class="sc-guide-demo" aria-hidden="true">
      <div class="cm-phone"><span class="cm-phone-island"></span>
        <div class="cm-phone-notif">${I.tile('bank', { size: 'sm' })}<span><b>แอปธนาคาร</b><span>โอนเงินสำเร็จ ฿250.00</span></span></div>
        <span class="sc-guide-apps"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>
      </div>
      <div class="sc-guide-path">
        <span class="sc-guide-node">${I.tile('shortcut', { size: 'lg' })}<span class="cm-caption">คำสั่งลัด</span></span>
        <span class="sc-guide-line"></span>
        <span class="sc-guide-node">${I.tile('review', { size: 'lg' })}<span class="cm-caption">รอตรวจในแอป</span></span>
      </div>
    </div>`
  }

  function renderGuideCalm(key, back) {
    const I = root.MTIcons
    const guide = GUIDES_CALM[key] || GUIDES_CALM.notify
    const backJs = back === 'token' ? 'App.openShortcutTokenSettings()' : back === 'inbox' ? 'App.openShortcutInbox()' : back === 'profiles' ? 'App.openShortcutProfileSettings()' : 'App.closeSubScreen()'
    const backArg = JSON.stringify(String(back || '')).replace(/"/g, '&quot;')
    const steps = guide.steps.map(([title, sub], index) => `<li class="sc-step"><span class="sc-step-n" aria-hidden="true">${index + 1}</span><span class="cm-row-main"><span class="cm-row-title">${escapeHtml(title)}</span><span class="cm-row-sub">${escapeHtml(sub)}</span></span></li>`).join('')
    const links = guide.links.map(([tile, title, target, sub]) => navRowCalm(tile, escapeHtml(title), sub ? escapeHtml(sub) : '', `App.openShortcutGuide('${target}',${backArg})`)).join('')
    return `<section class="sc-guide sc-calm" data-shortcut-guide="${escapeHtml(key)}">
      <div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="${backJs}">${I.glyph('chevL', 22)}</button><h2>${escapeHtml(guide.title)}</h2></div>
      <div class="sub-scroll sc-body">
        <div class="sc-guide-hero">${key === 'notify' ? guidePhoneCalm() : I.tile(guide.tile, { size: 'xl' })}<p class="cm-caption">${escapeHtml(guide.intro)}</p></div>
        <ol class="cm-card sc-steps">${steps}</ol>
        ${guide.note ? `<div class="cm-banner info sc-banner">${I.glyph('info', 18)}<span>${escapeHtml(guide.note)}</span></div>` : ''}
        ${guide.after ? `<p class="cm-caption sc-after">${escapeHtml(guide.after)}</p>` : ''}
        ${links ? `<div class="cm-label"><span>${key === 'trouble' ? 'ถ้ายังไม่เด้ง' : 'ดูต่อ'}</span></div><div class="cm-card sc-list">${links}</div>` : ''}
        ${back === 'token' ? '' : `<button type="button" class="cm-btn ghost sc-guide-token" onclick="App.openShortcutTokenSettings()">เปิดหน้าเชื่อมต่อ iOS Shortcut</button>`}
      </div>
    </section>`
  }

  function openGuide(key = 'notify', back = '') {
    root.App?.openSubScreen?.(renderGuideCalm(key, back), { animate: false })
  }

  // ต้องจัดการ on the Calm home replaces the floating Inbox button (spec §4.13 ทางเข้า).
  function injectHomeInboxRow() {
    const needs = root.document?.querySelector?.('#home-needs')
    const list = needs?.querySelector?.('.home-needs-list')
    if (!list) return
    list.querySelector('.shortcut-home-row')?.remove()
    if (pendingCount > 0) {
      const I = root.MTIcons
      const review = [...summaries.values()].filter(item => item.parse_status === 'needs_review').length
      const row = root.document.createElement('div')
      row.className = 'cm-row home-need-row shortcut-home-row'
      row.dataset.due = '0.5'
      row.setAttribute('role', 'button')
      row.tabIndex = 0
      row.innerHTML = `${I.tile('shortcut', { size: 'sm' })}<div class="cm-row-main"><div class="cm-row-title">รายการจาก Shortcut</div><div class="cm-row-sub">${review ? `<span class="cm-badge amber">ต้องตรวจเอง ${review}</span> ` : ''}รอตรวจ ${pendingCount > 99 ? '99+' : pendingCount}</div></div><button type="button" class="cm-btn sm home-need-pay">ตรวจ</button>`
      const open = event => { event.preventDefault(); event.stopPropagation(); openInbox() }
      row.addEventListener('click', open)
      row.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') open(event) })
      list.prepend(row)
    }
    needs.hidden = !list.querySelector('.home-need-row')
    root.App?._arrangeHomeNeeds?.()
  }

  // Review sheet (C3 add-tx form): where it came from on top, the source text with
  // the parts we read highlighted, and ซ่อน next to บันทึก at the bottom.
  function highlightRawCalm(raw, payload) {
    let html = escapeHtml(raw)
    const mark = candidates => {
      for (const needle of candidates) {
        const safe = escapeHtml(needle)
        if (safe.length < 2) continue
        const at = html.indexOf(safe)
        if (at < 0) continue
        const before = html.slice(0, at)
        if (before.lastIndexOf('<mark>') > before.lastIndexOf('</mark>')) continue
        html = `${before}<mark>${safe}</mark>${html.slice(at + safe.length)}`
        return
      }
    }
    const amount = Number(payload?.amount ?? payload?.amount_hint)
    if (Number.isFinite(amount) && amount > 0) mark([amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), amount.toFixed(2), amount.toLocaleString('en-US'), String(amount)])
    if (payload?.merchant) mark([String(payload.merchant)])
    return html
  }

  function injectReviewDisclosure() {
    const doc = root.document
    const capture = claims.get(activeCaptureId)
    const payload = capture?.capture || null
    const scroll = doc?.querySelector?.('#overlay-add-tx .add-detail-scroll')
    if (!payload || !scroll) return
    const I = root.MTIcons
    scroll.querySelector('.sc-review-head')?.remove()
    scroll.querySelector('.sc-review-foot')?.remove()
    const id = activeCaptureId
    const summary = summaries.get(id) || {}
    const duplicate = core?.inboxFlags ? core.inboxFlags([...summaries.values()], appState()?.transactions || [], appState()?.wallets || []).get(id) : null
    const head = doc.createElement('div')
    head.className = 'sc-review-head'
    const manual = payload.parse_status === 'needs_review'
    head.innerHTML = `<div class="cm-row sc-review-src">${I.tile(CHANNEL_TILE_CALM[payload.capture_method] || 'shortcut', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">จาก${escapeHtml(CHANNEL_LABELS[payload.capture_method] || 'Shortcut')}</span><span class="cm-row-sub">${escapeHtml(sourceLineCalm({ ...summary, ...payload }).split(' · ').slice(1).join(' · ') || shortWhenCalm(payload) || 'ตรวจก่อนบันทึก')}</span></span></div>${manual ? `<div class="cm-banner sc-banner">${I.glyph('info', 18)}<span>ยอดและประเภทเดาจากข้อความ ตรวจก่อนบันทึก</span></div>` : ''}${duplicate ? `<div class="cm-banner sc-banner">${I.glyph('warn', 18)}<span>${escapeHtml(duplicateHint(duplicate))} ตรวจก่อนบันทึก</span></div>` : ''}`
    scroll.prepend(head)
    const raw = payload.raw_text || payload.relevant_text || ''
    const foot = doc.createElement('div')
    foot.className = 'sc-review-foot'
    foot.innerHTML = `${raw ? `<details class="shortcut-inbox-raw sc-raw"${reviewRawOpen ? ' open' : ''}><summary>ดูข้อความต้นฉบับ</summary><pre>${highlightRawCalm(raw, payload)}</pre></details>` : ''}<button type="button" class="cm-btn text sc-review-hide">ซ่อนรายการนี้</button>`
    scroll.appendChild(foot)
    foot.querySelector('details')?.addEventListener('toggle', event => { reviewRawOpen = event.currentTarget.open })
    foot.querySelector('.sc-review-hide')?.addEventListener('click', () => {
      root.App?.showConfirm?.({
        title: 'ซ่อนรายการนี้?', body: 'รายการจะย้ายไปอยู่ในรายการที่ซ่อน และกู้คืนได้ภายหลัง', confirmLabel: 'ซ่อนรายการ',
        onConfirm: async () => {
          try { await dismiss(id); root.App?.closeAddTx?.(); toast('ซ่อนรายการแล้ว', 'success'); await openInbox(inboxView) } catch (error) { toast(error?.message || 'ซ่อนรายการไม่สำเร็จ', 'error') }
        },
      })
    })
  }

  const publicApi = { refresh, claim, release, dismiss, restore, openDraft, openNeedsReview, openInbox, openTokenSettings, openShortcutProfileSettings, listTokens, createToken, revokeToken, listProfiles, getProfile, createProfile, updateProfile, archiveProfile, retryAcknowledgements, snapshot }
  if (typeof module !== 'undefined' && module.exports) publicApi.__test = Object.freeze({ renderTokenMarkup, renderInboxMarkup, renderNeedsReviewMarkup, manualReviewSeed, duplicateHint, renderInboxMarkup, renderNeedsReviewMarkup, renderTokenMarkup, renderGuideCalm, highlightRawCalm, shortWhenCalm, sourceLineCalm, GUIDES_CALM })
  const api = Object.freeze(publicApi)
  root.MTScreenHooks?.register?.('transactionSave', 'shortcut-capture.save-before-ack', onTransactionSave, { priority: 200 })
  root.MTScreenHooks?.register?.('transactionClose', 'shortcut-capture.release-claim', onTransactionClose, { priority: 200 })
  root.MTScreenHooks?.register?.('transactions', 'shortcut-capture.inbox-button', injectShortcutLauncher, { priority: 200 })
  root.MTScreenHooks?.register?.('dashboard', 'shortcut-capture.home-needs', injectHomeInboxRow, { priority: 300 })
  root.MTScreenHooks?.register?.('addTransactionDetail', 'shortcut-capture.date-warning', injectDateFallbackWarning, { priority: 200 })
  root.MTScreenHooks?.register?.('addTransactionDetail', 'shortcut-capture.review-disclosure', injectReviewDisclosure, { priority: 200 })
  root.addEventListener?.('mt:auth-state-changed', () => { summaries.clear(); claims.clear(); activeCaptureId = ''; activeDateFallback = null; pendingCount = 0; unreadableCount = 0; tokenResult = null; tokenList = null; loaded = false; summariesView = '' })
  root.addEventListener?.('online', () => { retryAcknowledgements().catch(() => {}) })
  root.addEventListener?.('pageshow', () => { refresh().catch(() => {}); retryAcknowledgements().catch(() => {}) })
  root.document?.addEventListener?.('visibilitychange', () => { if (root.document.visibilityState === 'visible') { refresh().catch(() => {}); retryAcknowledgements().catch(() => {}) } })
  if (root.document?.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', injectShortcutLauncher)
  else injectShortcutLauncher()
  if (root.window === root && root.document) setTimeout(() => { refresh().catch(() => {}); retryAcknowledgements().catch(() => {}) }, 0)
  return api
})
