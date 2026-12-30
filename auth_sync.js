;(function (root) {
  'use strict'

  const VAULT_TABLE = 'mt_user_vaults'
  const STATE_KEY = 'mt_auth_sync_state'
  const DEVICE_KEY = 'mt_auth_sync_device'
  const PKCE_VERIFIER_KEY = 'mt_auth_sync_pkce_verifier'
  const DEVICE_RECOVERY_KEY = 'mt_auth_sync_recovery_key'
  const PENDING_VAULTS_KEY = 'mt_auth_sync_pending_vaults'
  let _deviceRecoveryKeyMemory = '' // in-memory primary store; never touches localStorage
  let _deviceRecoveryKeyOwnerId = ''
  const FRESH_START_KEY = 'mt_auth_fresh_start'
  // App Lock "forgot PIN" (spec §4.9): the owner signs in with Google again.
  // Shared with app_lock.js, which shows "verifying" while this record exists.
  const LOCK_RESET_KEY = 'mt_app_lock_reset'
  const LOCK_RESET_TTL_MS = 15 * 60 * 1000
  const DIRTY_DEBOUNCE_MS = 2500
  const STORAGE_BRIDGE_TIMEOUT_MS = 8000
  // Include fetch AND response-body consumption; a refresh retry shares a 12s budget.
  const AUTH_REQUEST_TIMEOUT_MS = 8000
  const REFRESH_RETRY_TIMEOUT_MS = 12000
  // A vault write uploads the whole encrypted snapshot, so it gets longer than a read.
  const VAULT_WRITE_TIMEOUT_MS = 30000
  // Failed background work waits 5 s, 10 s, 20 s … up to 5 min (plus jitter).
  const RETRY_BASE_MS = 5000
  const RETRY_MAX_MS = 5 * 60 * 1000
  // The server refused the session even after a token refresh: a quick retry
  // only burns the auth rate limit.
  const RETRY_AUTH_MIN_MS = 60 * 1000
  // A postponed conflict is asked again when the app comes back to the
  // foreground after this long, on the next launch, or when the user taps save.
  const CONFLICT_SNOOZE_MS = 60 * 60 * 1000
  let initPromise = null
  let authGeneration = 0
  const GOOGLE_AUTH_OPTIONS = Object.freeze({ provider: 'google' })
  const encoder = new TextEncoder()

  const state = {
    client: null,
    session: null,
    user: null,
    locked: true,
    vaultMeta: null,
    dataKey: null,
    dirty: false,
    dirtyRevision: 0,
    syncing: false,
    debounceTimer: null,
    accountMenuOpen: false,
    uiBound: false,
    restoring: false,      // true while restoreSession() is in flight
    restoreError: null,    // last network/transient error during restore (non-null = show retry)
    vaultConfirmedEmpty: false, // true only when pullRemoteVault succeeded AND Supabase returned no row
    creatingVault: false,  // guard against concurrent ensureFirstRunBackup calls from markDirty
    localAccess: false,    // signed-in user's local data is open while the session reconnects
    conflict: null,        // { version, pausedAt } from detection until the user picks a copy
    retryTimer: null,
    retryCount: 0,         // failed background attempts in a row
    retryAt: 0,            // when the next background attempt runs (0 = none planned)
  }

  try { document.documentElement.classList.add('mt-auth-gated') } catch (_) {}

  const FLASH_KEY = 'mt_auth_flash'
  function showPendingFlash() {
    let flash = null
    try { flash = JSON.parse(sessionStorage.getItem(FLASH_KEY) || 'null'); sessionStorage.removeItem(FLASH_KEY) } catch (_) {}
    if (flash?.message) setTimeout(() => toastSafe(flash.message, flash.type || 'info'), 900)
  }

  function toastSafe(message, type = 'info') {
    try {
      if (typeof root.toast === 'function') root.toast(message, type)
      else if (root.App?.showToast) root.App.showToast(message, type)
      else console[type === 'error' ? 'error' : 'log'](message)
    } catch (_) {}
  }

  function getConfig() {
    const supabaseUrl = String(root.MT_SUPABASE_URL || '').replace(/\/+$/, '')
    return {
      supabaseUrl,
      anonKey: String(root.MT_SUPABASE_ANON_KEY || ''),
      redirectTo: String(root.MT_AUTH_REDIRECT_URL || cleanRedirectUrl()),
    }
  }

  function cleanRedirectUrl() {
    try {
      const url = new URL(location.href)
      ;['code', 'error', 'error_code', 'error_description'].forEach(key => url.searchParams.delete(key))
      url.hash = ''
      return url.toString()
    } catch (_) {
      return location.href.split('#')[0].split('?code=')[0]
    }
  }

  function configured() {
    const cfg = getConfig()
    return Boolean(cfg.supabaseUrl && cfg.anonKey)
  }

  function storageLoad() {
    try { return JSON.parse(localStorage.getItem(STATE_KEY) || 'null') || {} } catch (_) { return {} }
  }

  function storageSave(next) {
    try { localStorage.setItem(STATE_KEY, JSON.stringify({ ...storageLoad(), ...next })) } catch (_) {}
  }

  function restoreDurableDirtyState(saved = storageLoad()) {
    const ownerId = String(saved?.dirtyUserId || saved?.userId || '')
    if (!state.user?.id || ownerId !== String(state.user.id)) {
      state.dirtyRevision = 0
      state.dirty = false
      return
    }
    const localRevision = Math.max(0, Number(saved?.localRevision || 0))
    const syncedRevision = Math.max(0, Number(saved?.syncedRevision || 0))
    state.dirtyRevision = Math.max(localRevision, syncedRevision)
    state.dirty = localRevision > syncedRevision
  }

  function acknowledgeDurableRevision(revision, { dirty = false } = {}) {
    const acknowledged = Math.max(0, Number(revision || 0))
    const saved = storageLoad()
    const localRevision = Math.max(acknowledged, Number(saved?.localRevision || 0), Number(state.dirtyRevision || 0))
    const syncedRevision = dirty
      ? Math.max(0, Number(saved?.syncedRevision || 0), acknowledged)
      : localRevision
    storageSave({
      dirtyUserId: state.user?.id || '',
      localRevision,
      syncedRevision,
    })
  }

  // ── Background retry ───────────────────────────────────────────────────
  function deviceOffline() {
    return root.navigator?.onLine === false
  }

  function clearRetry() {
    clearTimeout(state.retryTimer)
    state.retryTimer = null
    state.retryCount = 0
    state.retryAt = 0
  }

  // While the device is offline nothing is scheduled: 'online' wakes it.
  function scheduleRetry(error) {
    clearTimeout(state.retryTimer)
    state.retryTimer = null
    state.retryCount++
    state.retryAt = 0
    if (deviceOffline()) return refreshSyncStatus()
    let delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (state.retryCount - 1))
    if (error?.status === 401 || error?.status === 403) delay = Math.max(delay, RETRY_AUTH_MIN_MS)
    delay += Math.floor(Math.random() * delay * 0.2)
    state.retryAt = Date.now() + delay
    state.retryTimer = setTimeout(() => {
      state.retryTimer = null
      resumeBackgroundWork()
    }, delay)
    refreshSyncStatus()
  }

  // Back online, back in the foreground, or a retry is due.
  function resumeBackgroundWork({ wake = false } = {}) {
    if (deviceOffline()) return
    if (wake) {
      clearTimeout(state.retryTimer)
      state.retryTimer = null
      if (state.conflict?.pausedAt && Date.now() - state.conflict.pausedAt >= CONFLICT_SNOOZE_MS) state.conflict.pausedAt = 0
    }
    if (needsReconnect()) reconnect()
    else autoSyncIfReady()
  }

  // ── Which cloud revision this device's data is based on ────────────────
  // state.vaultMeta follows whatever was last read from the cloud, so it can
  // not answer "has another device saved since?". The durable applied version
  // can, and it survives a relaunch.
  function remoteIsNewer(remote, knownMeta) {
    if (!remote) return false
    if (state.conflict || !knownMeta) return true
    const applied = vaultVersion(Number(storageLoad().lastAppliedVaultVersion || 0))
    return vaultVersion(remote) > (applied || vaultVersion(knownMeta))
  }

  // A write can commit even though its response never arrives (timeout, app
  // closed, lost connection). iv + checksum identify the row that was sent, so
  // finding it on the cloud later is this device's own save, not a conflict.
  function rememberPendingPush(row, revision) {
    const saved = storageLoad()
    const others = (Array.isArray(saved.pendingPushes) ? saved.pendingPushes : []).slice(-2)
    storageSave({ pendingPushes: [...others, { userId: row.user_id, iv: row.iv, checksum: row.checksum, revision }] })
  }

  function confirmPendingPush(remote) {
    const pending = (storageLoad().pendingPushes || []).find?.(item => remote && item.iv && item.iv === remote.iv
      && item.checksum === remote.checksum && item.userId === remote.user_id)
    if (!pending) return false
    state.dirty = Number(state.dirtyRevision || 0) !== Number(pending.revision || 0)
    acknowledgeDurableRevision(pending.revision, { dirty: state.dirty })
    rememberAppliedVaultVersion(remote)
    storageSave({ pendingPushes: [] })
    return true
  }

  function appStorage() {
    return root.MTStorage || null
  }

  function storageBridgeReady() {
    const storage = appStorage()
    return typeof root.App?._cloudBuildPayload === 'function'
      && typeof root.App?._cloudApplyPayload === 'function'
      && typeof storage?.buildExportPayload === 'function'
      && typeof storage?.normalizeBackupPayload === 'function'
  }

  async function waitForStorageBridge({ timeoutMs = STORAGE_BRIDGE_TIMEOUT_MS } = {}) {
    if (storageBridgeReady()) return true
    const startedAt = Date.now()
    while (Date.now() - startedAt < timeoutMs) {
      await new Promise(resolve => setTimeout(resolve, 50))
      if (storageBridgeReady()) return true
    }
    throw new Error('ยังเชื่อมต่อระบบบันทึกข้อมูลไม่พร้อม')
  }

  function bytesToBase64Url(bytes) {
    let base64 = ''
    if (typeof root.MTCryptoVault?.bytesToBase64 === 'function') {
      base64 = root.MTCryptoVault.bytesToBase64(bytes)
    } else {
      const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
      let binary = ''
      array.forEach(byte => { binary += String.fromCharCode(byte) })
      base64 = btoa(binary)
    }
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
  }

  function randomPkceVerifier() {
    const bytes = new Uint8Array(32)
    crypto.getRandomValues(bytes)
    return bytesToBase64Url(bytes)
  }

  async function pkceChallenge(verifier) {
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(verifier))
    return bytesToBase64Url(digest)
  }

  function deviceId() {
    try {
      let id = localStorage.getItem(DEVICE_KEY)
      if (!id) {
        id = `mt_device_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
        localStorage.setItem(DEVICE_KEY, id)
      }
      return id
    } catch (_) {
      return `mt_session_${Date.now().toString(36)}`
    }
  }

  // "iPhone" / "iPad" for the sync conflict dialog. It travels inside the
  // encrypted payload only, never as a plain column.
  function deviceLabel() {
    const nav = root.navigator || {}
    const ua = String(nav.userAgent || '')
    if (/iPhone/.test(ua)) return 'iPhone'
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && Number(nav.maxTouchPoints) > 1)) return 'iPad'
    if (/Android/.test(ua)) return 'Android'
    if (/Macintosh/.test(ua)) return 'Mac'
    if (/Windows/.test(ua)) return 'Windows'
    return ''
  }

  function authHeaders(session = state.session) {
    const cfg = getConfig()
    return {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${session?.access_token || cfg.anonKey}`,
      'Content-Type': 'application/json',
    }
  }

  function isGoogleSession(session = state.session, user = state.user) {
    const identities = user?.identities || session?.user?.identities || []
    const providers = identities.map(identity => identity?.provider).filter(Boolean)
    const appProvider = user?.app_metadata?.provider || session?.user?.app_metadata?.provider
    return appProvider === 'google' || providers.includes('google')
  }

  function needsVaultUnlock() {
    return state.locked || !state.dataKey
  }

  function debugSnapshot() {
    const saved = storageLoad()
    return {
      version: '2026.06.07-multidevice-sync-fix',
      configured: configured(),
      hasSession: Boolean(state.session?.access_token),
      hasRefreshToken: Boolean(saved.refreshToken),
      userId: state.user?.id || saved.userId || '',
      email: state.user?.email || saved.email || '',
      locked: Boolean(state.locked),
      hasDataKey: Boolean(state.dataKey),
      hasVaultMeta: Boolean(state.vaultMeta),
      hasDeviceRecoveryKey: Boolean(readDeviceRecoveryKey()),
      freshStartFlag: isFreshStart(),
      looksLikeDemo: currentDataLooksLikeDemo(),
      vaultVersion: state.vaultMeta?.data_version || null,
      vaultConfirmedEmpty: Boolean(state.vaultConfirmedEmpty),
      dirty: Boolean(state.dirty),
      dirtyRevision: Number(state.dirtyRevision || 0),
      syncing: Boolean(state.syncing),
      accountMenuOpen: Boolean(state.accountMenuOpen),
      buttonText: document.getElementById('mt-auth-gate')?.innerText || '',
      needsVaultUnlock: needsVaultUnlock(),
    }
  }

  function generateRecoveryKey() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    const bytes = new Uint8Array(24)
    crypto.getRandomValues(bytes)
    const chars = [...bytes].map(byte => alphabet[byte % alphabet.length])
    return [0, 4, 8, 12, 16, 20].map(start => chars.slice(start, start + 4).join('')).join('-')
  }

  function readDeviceRecoveryKey() {
    if (_deviceRecoveryKeyMemory) {
      return !_deviceRecoveryKeyOwnerId || !_userOwnsRecoveryKey(_deviceRecoveryKeyOwnerId)
        ? ''
        : _deviceRecoveryKeyMemory
    }
    try {
      const raw = localStorage.getItem(DEVICE_RECOVERY_KEY) || ''
      if (!raw) return ''
      const stored = JSON.parse(raw)
      if (!stored?.key || !_userOwnsRecoveryKey(stored.userId)) return ''
      _deviceRecoveryKeyMemory = String(stored.key)
      _deviceRecoveryKeyOwnerId = String(stored.userId)
      return _deviceRecoveryKeyMemory
    } catch (_) { return '' }
  }

  function _userOwnsRecoveryKey(ownerId) {
    return !!state.user?.id && String(ownerId || '') === String(state.user.id)
  }

  function saveDeviceRecoveryKey(recoveryKey) {
    const key = String(recoveryKey || '')
    _deviceRecoveryKeyMemory = key
    _deviceRecoveryKeyOwnerId = String(state.user?.id || '')
    try {
      localStorage.setItem(DEVICE_RECOVERY_KEY, JSON.stringify({ userId: _deviceRecoveryKeyOwnerId, key }))
    } catch (_) {}
  }

  function clearDeviceRecoveryKey() {
    _deviceRecoveryKeyMemory = ''
    _deviceRecoveryKeyOwnerId = ''
    try { localStorage.removeItem(DEVICE_RECOVERY_KEY) } catch (_) {}
    try { sessionStorage.removeItem(DEVICE_RECOVERY_KEY) } catch (_) {}
  }

  function pendingVaults() {
    try { return JSON.parse(localStorage.getItem(PENDING_VAULTS_KEY) || '{}') || {} } catch (_) { return {} }
  }

  function pendingVaultFor(ownerId) {
    const pending = pendingVaults()[String(ownerId || '')]
    return pending?.key && pending?.row?.user_id === ownerId ? pending : null
  }

  function savePendingVault(ownerId, pending) {
    // A durable key is mandatory BEFORE sending an insert: the response may be lost.
    // Let storage failures stop creation rather than leave an unrecoverable cloud row.
    localStorage.setItem(PENDING_VAULTS_KEY, JSON.stringify({ ...pendingVaults(), [ownerId]: pending }))
  }

  function removePendingVault(ownerId) {
    const all = pendingVaults()
    delete all[ownerId]
    localStorage.setItem(PENDING_VAULTS_KEY, JSON.stringify(all))
  }

  function pendingRowMatches(row, pendingRow) {
    return Boolean(row && pendingRow) && [
      'user_id', 'ciphertext', 'iv', 'salt', 'wrapped_key', 'wrapped_key_iv', 'checksum',
    ].every(field => row[field] === pendingRow[field])
  }

  function pendingRestoreSkipApply(pending, freshStart = isFreshStart()) {
    const newerLocalEdits = state.dirty
      && Number(state.dirtyRevision || 0) > Number(pending.uploadRevision || 0)
    return !currentDataLooksLikeDemo() && localPayloadHasUserContent()
      && (newerLocalEdits || !freshStart)
  }

  function promotePendingVault(pending, generation) {
    assertAuthGeneration(generation)
    const ownerId = state.user?.id
    if (!pending || !ownerId || pending.row.user_id !== ownerId || !pendingRowMatches(state.vaultMeta, pending.row)) return false
    // Persist the confirmed key before removing its pending copy. Never replace
    // another account's device key from a stale completion after logout/login.
    localStorage.setItem(DEVICE_RECOVERY_KEY, JSON.stringify({ userId: ownerId, key: pending.key }))
    saveDeviceRecoveryKey(pending.key)
    rememberAppliedVaultVersion(state.vaultMeta)
    removePendingVault(ownerId)
    showRecoveryKeySheet(pending.key)
    return true
  }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]))
  }

  function requestTimeoutError() {
    const error = new Error('การเชื่อมต่อหมดเวลา กรุณาลองใหม่')
    error.code = 'AUTH_REQUEST_TIMEOUT'
    return error
  }

  async function requestJson(url, options, fallback, timeoutMs = AUTH_REQUEST_TIMEOUT_MS) {
    const controller = new AbortController()
    let timer
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        // Reject independently of abort: some network implementations ignore the signal.
        reject(requestTimeoutError())
        controller.abort()
      }, timeoutMs)
    })
    try {
      return await Promise.race([
        (async () => {
          const response = await fetch(url, { ...options, signal: controller.signal })
          const data = await response.json().catch(() => fallback)
          return { response, data }
        })(),
        deadline,
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  async function requestAuth(path, options = {}, timeoutMs = AUTH_REQUEST_TIMEOUT_MS) {
    const cfg = getConfig()
    const { response, data } = await requestJson(`${cfg.supabaseUrl}/auth/v1${path}`, {
      ...options,
      headers: { apikey: cfg.anonKey, ...(options.headers || {}) },
    }, {}, timeoutMs)
    if (!response.ok) {
      const error = new Error(data.error_description || data.error || data.msg || `Auth request failed: ${path}`)
      const code = String(data.error_code || data.code || data.error || '').toLowerCase()
      const explicitRefreshRejection = ['refresh_token_not_found', 'refresh_token_already_used', 'refresh_token_expired', 'invalid_grant'].includes(code)
        || /invalid refresh token|refresh token (?:has )?(?:expired|revoked|not found|already used)/i.test(error.message)
      error.tokenRejected = path === '/token?grant_type=refresh_token'
        && [400, 401, 403].includes(response.status) && explicitRefreshRejection
      throw error
    }
    return data
  }

  async function refreshSession(refreshToken, timeoutMs) {
    return requestAuth('/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    }, timeoutMs)
  }

  async function exchangeCodeForSession(code) {
    const codeVerifier = localStorage.getItem(PKCE_VERIFIER_KEY) || ''
    if (!code || !codeVerifier) throw new Error('Missing OAuth code verifier. Please sign in again.')
    const session = await requestAuth('/token?grant_type=pkce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auth_code: code, code_verifier: codeVerifier }),
    })
    try { localStorage.removeItem(PKCE_VERIFIER_KEY) } catch (_) {}
    session.expires_at = Math.floor(Date.now() / 1000) + Number(session.expires_in || 3600)
    return session
  }

  async function fetchUser(session = state.session) {
    const cfg = getConfig()
    const { response, data } = await requestJson(`${cfg.supabaseUrl}/auth/v1/user`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${session?.access_token || ''}` },
    }, {})
    if (!response.ok) throw new Error(data.error_description || data.error || 'Unable to load user')
    return data
  }

  async function parseSessionFromUrl() {
    const hash = new URLSearchParams(String(location.hash || '').replace(/^#/, ''))
    const query = new URLSearchParams(String(location.search || '').replace(/^\?/, ''))
    if (query.get('error') || hash.get('error')) {
      throw new Error(query.get('error_description') || hash.get('error_description') || query.get('error') || hash.get('error') || 'OAuth sign in failed')
    }
    if (query.get('code')) {
      const session = await exchangeCodeForSession(query.get('code'))
      history.replaceState(null, document.title, cleanRedirectUrl())
      return session
    }
    if (hash.get('access_token')) {
      const session = {
        access_token: hash.get('access_token'),
        refresh_token: hash.get('refresh_token'),
        expires_at: Math.floor(Date.now() / 1000) + Number(hash.get('expires_in') || 3600),
        token_type: hash.get('token_type') || 'bearer',
      }
      history.replaceState(null, document.title, cleanRedirectUrl())
      return session
    }
    return null
  }

  function publishAuthStateChanged() {
    try { root.dispatchEvent(new Event('mt:auth-state-changed')) } catch (_) {}
  }

  function assertAuthGeneration(generation) {
    if (generation !== authGeneration) throw new Error('Session restore superseded')
  }

  async function setSession(session, { _silent = false, generation = authGeneration, newSignIn = false } = {}) {
    const savedBeforeSession = storageLoad()
    assertAuthGeneration(generation)
    // Token rotation may consume the previous refresh token. Keep the replacement even
    // if user verification fails; do not enable cached local access before verification.
    if (session.refresh_token) storageSave({ refreshToken: session.refresh_token, expiresAt: 0 })
    // A new sign-in may be another account: local data stays closed until its user is known.
    if (newSignIn) storageSave({ localAccessUserId: '' })
    const user = await fetchUser(session)
    assertAuthGeneration(generation)
    if (!isGoogleSession(session, user)) {
      await signOut({ clearLocalData: false })
      throw new Error('บัญชีนี้ไม่ได้เข้าสู่ระบบผ่าน Google')
    }
    state.session = session
    state.user = user
    state.localAccess = false
    storageSave({
      accessToken: session.access_token || '',
      refreshToken: session.refresh_token || storageLoad().refreshToken || '',
      expiresAt: session.expires_at || 0,
      userId: state.user.id,
      email: state.user.email || '',
    })
    restoreDurableDirtyState(savedBeforeSession)
    await waitForStorageBridge()
    assertAuthGeneration(generation)
    await pullRemoteVault({ silent: true, throwOnError: true, generation })
    assertAuthGeneration(generation)
    await ensureFirstRunBackup({ deferCreation: true, generation })
    assertAuthGeneration(generation)
    // Only a device that finished a whole sign-in, cloud read included, may
    // open this account's local data without a connection next time.
    storageSave({ localAccessUserId: user.id })
    // Case A: vault applied but data is still demo → vault was originally created from sample data.
    if (state.vaultMeta && !needsVaultUnlock() && currentDataLooksLikeDemo()) {
      console.warn('[MTAuthSync] vault contains demo data — showing reset dialog')
      showDemoVaultWarning()
    }
    // Case B: vault exists on cloud but is still locked (new device, key mismatch, unlock failed).
    // Prompt the user to enter their recovery key so data can be decrypted.
    else if (state.vaultMeta && needsVaultUnlock()) {
      console.warn('[MTAuthSync] vault still locked after login — showing recovery sheet')
      showVaultLockedSheet()
    }
    if (!_silent) toastSafe(`เข้าสู่ระบบสำเร็จ: ${state.user.email || ''}`, 'success')
    render()
    publishAuthStateChanged()
    return state
  }

  // Returns true when Supabase has explicitly rejected the token (not a transient network error).
  function isTokenRejectedError(error) {
    return error?.tokenRejected === true
  }

  // Retry refresh up to maxAttempts times with a short delay between attempts.
  // Throws immediately (no retry) when Supabase explicitly rejects the token.
  async function refreshSessionWithRetry(refreshToken, maxAttempts = 3) {
    let lastError
    const deadline = Date.now() + REFRESH_RETRY_TIMEOUT_MS
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw lastError || requestTimeoutError()
      try {
        return await refreshSession(refreshToken, Math.min(AUTH_REQUEST_TIMEOUT_MS, remaining))
      } catch (err) {
        lastError = err
        if (isTokenRejectedError(err)) throw err   // Don't retry a rejected token
        const retryDelay = 700 * (attempt + 1)
        if (attempt < maxAttempts - 1) {
          if (Date.now() + retryDelay >= deadline) throw err
          await new Promise(r => setTimeout(r, retryDelay))
        }
      }
    }
    throw lastError
  }

  let connecting = false
  function scheduleBackgroundTokenRefresh(saved, generation) {
    if (deviceOffline()) return   // 'online' reconnects
    connecting = true
    ;(async () => {
      try {
        const refreshed = await refreshSessionWithRetry(saved.refreshToken)
        assertAuthGeneration(generation)
        refreshed.expires_at = Math.floor(Date.now() / 1000) + Number(refreshed.expires_in || 3600)
        await setSession(refreshed, { _silent: true, generation })
        clearRetry()
        if (state.dirty) setTimeout(autoSyncIfReady, 0)
      } catch (err) {
        console.warn('[MTAuthSync] background token refresh failed', err.message)
        if (generation !== authGeneration) return
        if (!isTokenRejectedError(err)) scheduleRetry(err)
        else if (state.localAccess) closeLocalAccess(saved.refreshToken)
      } finally {
        if (generation === authGeneration) {
          connecting = false
          render()
        }
      }
    })()
  }

  // This account finished signing in here before and has not signed out, so its
  // local data opens without waiting for (or having) a connection.
  function canOpenLocally(saved) {
    return Boolean(saved.refreshToken && saved.userId && saved.localAccessUserId === saved.userId) && !isFreshStart()
  }

  // The server revoked the session: back to the sign-in screen. Unsaved edits
  // stay in local storage and are still marked dirty for the same account.
  function closeLocalAccess(rejectedToken) {
    // Another tab may have rotated the token already; keep its newer one.
    if (storageLoad().refreshToken !== rejectedToken) return scheduleRetry()
    storageSave({ refreshToken: '', expiresAt: 0 })
    state.localAccess = false
    state.user = null
    clearRetry()
    render()
    publishAuthStateChanged()
  }

  // Signed in on this device, but this run has not reached the cloud vault yet.
  function needsReconnect() {
    if (state.restoring || connecting) return false
    if (state.localAccess && !state.session) return true
    return Boolean(state.session && state.locked && !state.vaultMeta && !state.vaultConfirmedEmpty)
  }

  function reconnect() {
    return restoreSession().catch(err => {
      console.warn('[MTAuthSync] reconnect failed', err?.message || err)
      if (!isTokenRejectedError(err) && needsReconnect()) scheduleRetry(err)
    })
  }

  function lockResetOwner() {
    if (!configured()) return null
    const saved = storageLoad()
    const userId = String(state.user?.id || saved.userId || '')
    if (!userId || !saved.refreshToken) return null
    return { userId, email: String(state.user?.email || saved.email || '') }
  }

  function readLockReset() {
    try {
      const record = JSON.parse(localStorage.getItem(LOCK_RESET_KEY) || 'null')
      const age = Date.now() - Number(record?.startedAt || 0)
      return record?.ownerId && age >= 0 && age < LOCK_RESET_TTL_MS ? record : null
    } catch (_) {
      return null
    }
  }

  function reportLockReset(result) {
    try { localStorage.removeItem(LOCK_RESET_KEY) } catch (_) {}
    try { root.MTAppLock?.completeReset?.(result) } catch (_) {}
  }

  async function startLockReset() {
    const owner = lockResetOwner()
    if (!owner) throw new Error('เครื่องนี้ยังไม่ได้เข้าสู่ระบบด้วยบัญชี Google')
    localStorage.setItem(LOCK_RESET_KEY, JSON.stringify({ ownerId: owner.userId, email: owner.email, startedAt: Date.now() }))
    try {
      await signInWithGoogle()
    } catch (error) {
      try { localStorage.removeItem(LOCK_RESET_KEY) } catch (_) {}
      throw error
    }
  }

  // A sign-in started from "forgot PIN" is adopted only when it is the owner's
  // account. Any other account is dropped and the saved owner session stays.
  async function verifyLockResetSession(session, reset) {
    let user = null
    try {
      user = await fetchUser(session)
    } catch (_) {
      return { ok: false, reason: 'error' }
    }
    if (isGoogleSession(session, user) && String(user?.id || '') === String(reset.ownerId)) return { ok: true, email: user.email || '' }
    try {
      await requestAuth('/logout?scope=local', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token || ''}` } })
    } catch (_) {}
    return { ok: false, reason: 'mismatch', email: String(user?.email || '') }
  }

  async function restoreSession() {
    const generation = ++authGeneration
    connecting = false
    const previousSession = state.session
    const previousUser = state.user
    try {
      const lockReset = readLockReset()
      let fromUrl = null
      try {
        fromUrl = await parseSessionFromUrl()
      } catch (error) {
        if (!lockReset) throw error
        // Cancelled or failed at Google: keep the saved session and go back to the lock screen.
        try { history.replaceState(null, document.title, cleanRedirectUrl()) } catch (_) {}
      }
      assertAuthGeneration(generation)
      if (lockReset) {
        const verdict = fromUrl ? await verifyLockResetSession(fromUrl, lockReset) : { ok: false, reason: 'cancelled' }
        assertAuthGeneration(generation)
        if (verdict.ok) {
          // Identity is confirmed even if the vault pull below fails.
          reportLockReset(verdict)
          return await setSession(fromUrl, { generation, _silent: true, newSignIn: true })
        }
        reportLockReset(verdict)
        fromUrl = null
      }
      if (fromUrl) return await setSession(fromUrl, { generation, newSignIn: true })
      const saved = storageLoad()
      if (!saved.refreshToken) return null

      // Fast path: cached token still valid — restore without a network round trip.
      // Background refresh runs in parallel to update the token for the next boot.
      const TOKEN_BUFFER_MS = 5 * 60 * 1000
      if (saved.accessToken && saved.expiresAt &&
          (saved.expiresAt * 1000) > (Date.now() + TOKEN_BUFFER_MS)) {
        state.session = {
          access_token: saved.accessToken,
          refresh_token: saved.refreshToken,
          expires_at: saved.expiresAt,
          token_type: 'bearer',
        }
        state.user = { id: saved.userId, email: saved.email }
        restoreDurableDirtyState(saved)
        publishAuthStateChanged()
        scheduleBackgroundTokenRefresh(saved, generation)
        return state
      }

      if (canOpenLocally(saved)) {
        state.user = { id: saved.userId, email: saved.email }
        state.localAccess = true
        restoreDurableDirtyState(saved)
        scheduleBackgroundTokenRefresh(saved, generation)
        return state
      }

      const refreshed = await refreshSessionWithRetry(saved.refreshToken)
      assertAuthGeneration(generation)
      refreshed.expires_at = Math.floor(Date.now() / 1000) + Number(refreshed.expires_in || 3600)
      state.restoreError = null
      return await setSession(refreshed, { generation })
    } catch (error) {
      if (generation !== authGeneration) throw error
      state.session = previousSession
      state.user = previousUser
      // CRITICAL: only wipe the saved token when Supabase explicitly says it's invalid.
      // Network errors / timeouts must NOT erase a valid refresh token —
      // otherwise every app restart on a slow mobile connection causes permanent logout.
      if (isTokenRejectedError(error)) {
        storageSave({ refreshToken: '', expiresAt: 0 })
        state.restoreError = null
      } else {
        // A partially restored session must retry the full restore, rather than
        // taking the cached-token shortcut while its vault is still unconfirmed.
        if (!previousSession) storageSave({ expiresAt: 0 })
        state.restoreError = error.message || 'เชื่อมต่อไม่ได้'
      }
      throw error
    }
  }

  async function signInWithGoogle() {
    const cfg = getConfig()
    if (!configured()) return toastSafe('ยังไม่ได้ตั้งค่า Supabase URL/Anon key', 'warn')
    const verifier = randomPkceVerifier()
    localStorage.setItem(PKCE_VERIFIER_KEY, verifier)
    const challenge = await pkceChallenge(verifier)
    const url = new URL(`${cfg.supabaseUrl}/auth/v1/authorize`)
    url.searchParams.set('provider', GOOGLE_AUTH_OPTIONS.provider)
    url.searchParams.set('redirect_to', cfg.redirectTo)
    url.searchParams.set('code_challenge', challenge)
    url.searchParams.set('code_challenge_method', 'S256')
    // Force Google to show the account picker every time.
    // Without this, Google silently reuses the last signed-in account.
    url.searchParams.set('prompt', 'select_account')
    location.href = url.toString()
  }

  // Ends this device's session on the server too, so its refresh token stops
  // working. Best effort: signing out here must not wait for the network.
  function revokeSession() {
    const cfg = getConfig()
    const token = state.session?.access_token
    if (!cfg.supabaseUrl || !token) return
    try {
      Promise.resolve(fetch(`${cfg.supabaseUrl}/auth/v1/logout?scope=local`, {
        method: 'POST', keepalive: true, headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}` },
      })).catch(() => {})
    } catch (_) {}
  }

  async function signOut({ clearLocalData = true } = {}) {
    authGeneration++
    revokeSession()
    clearTimeout(state.debounceTimer)
    clearRetry()
    connecting = false
    state.conflict = null
    state.localAccess = false
    state.session = null
    state.user = null
    publishAuthStateChanged()
    state.locked = true
    state.dataKey = null
    state.vaultMeta = null
    state.dirty = false
    state.dirtyRevision = 0
    state.syncing = false
    state.vaultConfirmedEmpty = false
    state.creatingVault = false
    storageSave({
      accessToken: '', refreshToken: '', expiresAt: 0, userId: '', email: '',
      dirtyUserId: '', localRevision: 0, syncedRevision: 0,
      localAccessUserId: '', pendingPushes: [],
    })
    // Recovery key is device-specific and user-scoped. Keep it so the same account
    // can auto-unlock on the next sign-in; readDeviceRecoveryKey rejects it for
    // every other user. It is cleared when the vault/account is deleted.
    try { localStorage.removeItem(PKCE_VERIFIER_KEY) } catch (_) {}
    if (clearLocalData) {
      try { appStorage()?.reset?.() } catch (_) {}
      try { localStorage.setItem(FRESH_START_KEY, '1') } catch (_) {}
    }
    document.documentElement.classList.add('mt-auth-gated')
    renderAuthGate()
    try { location.reload() } catch (_) { render() }
  }

  // In-app dialogs (spec §3.9) instead of window.confirm / window.prompt.
  function askConfirm(opts, fallback) {
    const ask = root.App?.askConfirm
    return typeof ask === 'function' ? ask(opts) : Promise.resolve(fallback)
  }
  function askText(opts) {
    const ask = root.App?.askText
    return typeof ask === 'function' ? ask(opts) : Promise.resolve(null)
  }

  async function confirmSignOut() {
    if ((typeof root.App?.askAction === 'function')) return confirmSignOutCalm()
    const ok = await askConfirm({
      title: state.dirty ? 'มีข้อมูลที่ยังไม่ขึ้น cloud' : 'ออกจากระบบ?',
      body: state.dirty
        ? 'ถ้าออกตอนนี้ รายการที่ยังไม่บันทึกขึ้น cloud จะหายไปพร้อมข้อมูลในเครื่องนี้'
        : 'ข้อมูลบน cloud ยังอยู่กับบัญชีนี้ ส่วนข้อมูลในเครื่องนี้จะถูกล้างเพื่อไม่ให้ปนกับบัญชีอื่น',
      icon: state.dirty ? 'warn' : '',
      confirmLabel: state.dirty ? 'ออกโดยไม่บันทึก' : 'ออกจากระบบ',
      danger: true
    }, true)
    if (!ok) return
    signOut({ clearLocalData: true }).catch(error => toastSafe(`ออกจากระบบไม่สำเร็จ: ${error.message}`, 'error'))
  }

  // Calm: unsaved changes can be saved first ("บันทึกแล้วออก"); sign-out only
  // goes ahead once that save succeeded.
  async function confirmSignOutCalm() {
    const choice = state.dirty
      ? await root.App.askAction({
        title: 'มีข้อมูลที่ยังไม่ขึ้น cloud',
        body: 'ถ้าออกตอนนี้ รายการเหล่านี้จะหายพร้อมข้อมูลในเครื่อง',
        icon: 'warn',
        confirmLabel: 'บันทึกแล้วออก',
        extraLabel: 'ออกโดยไม่บันทึก',
        extraDanger: true,
      })
      : await root.App.askAction({
        title: 'ออกจากระบบ?',
        body: 'ข้อมูลบน cloud ยังอยู่กับบัญชีนี้ ส่วนข้อมูลในเครื่องนี้จะถูกล้างเพื่อไม่ให้ปนกับบัญชีอื่น',
        confirmLabel: 'ออกจากระบบ',
        danger: true,
      })
    if (!choice) return
    if (state.dirty && choice === 'confirm') {
      try {
        await syncNow({ direction: 'push' })
      } catch (error) {
        toastSafe(`บันทึกไม่สำเร็จ จึงยังไม่ออกจากระบบ: ${error.message}`, 'error')
        return
      }
      if (state.dirty) {
        toastSafe('ยังบันทึกไม่ครบ จึงยังไม่ออกจากระบบ', 'warn')
        return
      }
    }
    try { root.App.closeSubScreen?.() } catch (_) {}
    signOut({ clearLocalData: true }).catch(error => toastSafe(`ออกจากระบบไม่สำเร็จ: ${error.message}`, 'error'))
  }

  function isFreshStart() {
    try { return localStorage.getItem(FRESH_START_KEY) === '1' } catch (_) { return false }
  }

  function clearFreshStart() {
    try { localStorage.removeItem(FRESH_START_KEY) } catch (_) {}
  }

  // Storage.init() falls back to DEFAULT_* values for missing keys, and several
  // defaults hold sample data, so a clean start writes empty values explicitly.
  function writeEmptyLocalData() {
    try { appStorage()?.reset?.() } catch (_) {}
    const emptyArrayKeys = [
      'mt_wallets', 'mt_transactions', 'mt_upcoming_bills',
      'mt_budgets', 'mt_income_budgets', 'mt_merchants',
      'mt_reward_accounts', 'mt_privileges',
    ]
    const emptyObjectKeys = ['mt_cc_benefits']
    try {
      emptyArrayKeys.forEach(k => localStorage.setItem(k, '[]'))
      emptyObjectKeys.forEach(k => localStorage.setItem(k, '{}'))
    } catch (_) {}
  }

  function currentDataLooksLikeDemo() {
    return typeof root.App?._looksLikeDemoData === 'function'
      ? root.App._looksLikeDemoData()
      : false
  }

  function vaultVersion(value) {
    const raw = typeof value === 'number' ? value : value?.data_version
    const version = Number(raw || 0)
    return Number.isFinite(version) && version > 0 ? version : 0
  }

  // The last time this device and the cloud were known to hold the same data.
  function rememberSyncedNow() {
    storageSave({ lastSync: { userId: state.user?.id || '', at: Date.now() } })
  }

  function lastSyncedAt() {
    const last = storageLoad().lastSync
    const at = last?.at && String(last.userId) === String(state.user?.id || '') ? Number(last.at) : 0
    return Math.max(at, new Date(state.vaultMeta?.updated_at || 0).getTime() || 0) || ''
  }

  function rememberAppliedVaultVersion(value) {
    const version = vaultVersion(value)
    if (version > 0) storageSave({ lastAppliedVaultVersion: version })
    return version
  }

  function localPayloadHasUserContent() {
    let payload = null
    try { payload = currentPayload() } catch (_) { return false }
    const arrayKeys = [
      'wallets', 'transactions', 'upcomingBills', 'budgets',
      'incomeBudgets', 'merchants', 'rewardAccounts', 'privileges',
      'goals', 'loans', 'sharedExpenses',
    ]
    if (arrayKeys.some(key => Array.isArray(payload?.[key]) && payload[key].length > 0)) return true
    return Boolean(payload?.ccBenefits && Object.keys(payload.ccBenefits).length > 0)
  }

  function effectiveLastAppliedVaultVersion(remoteVersion, { freshStart = false, localIsDemo = false, localHasUserContent = false } = {}) {
    const stored = Number(storageLoad().lastAppliedVaultVersion || 0)
    if (Number.isFinite(stored) && stored > 0) return stored
    if (!freshStart && !localIsDemo && localHasUserContent && vaultVersion(remoteVersion) > 0) {
      return rememberAppliedVaultVersion(remoteVersion)
    }
    return 0
  }

  async function ensureFirstRunBackup({ deferCreation = false, generation = authGeneration } = {}) {
    assertAuthGeneration(generation)
    if (!state.session?.access_token || !state.user?.id) return null

    console.debug('[MTAuthSync] ensureFirstRunBackup', {
      hasVaultMeta: !!state.vaultMeta,
      hasDataKey: !!state.dataKey,
      hasSavedKey: !!readDeviceRecoveryKey(),
      freshStart: isFreshStart(),
      looksLikeDemo: currentDataLooksLikeDemo(),
    })

    const pending = pendingVaultFor(state.user.id)
    if (state.vaultMeta || (state.dataKey && !pending)) {
      const matchingPending = pendingRowMatches(state.vaultMeta, pending?.row) ? pending : null
      const savedKey = matchingPending?.key || readDeviceRecoveryKey()
      if (state.vaultMeta && savedKey && (!state.dataKey || matchingPending)) {
        const freshStart = isFreshStart()
        clearFreshStart()
        // Apply vault data when: (a) fresh start after logout, OR (b) local data is still demo,
        // OR (c) remote has a newer version than what this device last applied (another device pushed changes).
        const localIsDemo = currentDataLooksLikeDemo()
        const localHasUserContent = localPayloadHasUserContent()
        const remoteVersion = Number(state.vaultMeta?.data_version || 0)
        const lastApplied = effectiveLastAppliedVaultVersion(remoteVersion, { freshStart, localIsDemo, localHasUserContent })
        const skipApply = matchingPending
          ? pendingRestoreSkipApply(matchingPending, freshStart)
          : !freshStart && !localIsDemo && remoteVersion <= lastApplied
        console.debug('[MTAuthSync] unlocking vault', { skipApply, freshStart, localIsDemo, localHasUserContent, remoteVersion, lastApplied })
        try {
          // Edits this device has not uploaded are never replaced here: the vault is
          // unlocked without applying it and the push below asks which copy to keep.
          await unlockVault(savedKey, { skipApply, keepUnsaved: !freshStart && !localIsDemo, silent: true, generation })
          if (matchingPending) promotePendingVault(matchingPending, generation)
          console.debug('[MTAuthSync] vault unlocked', { stillDemo: currentDataLooksLikeDemo() })
        } catch (err) {
          if (generation !== authGeneration) throw err
          console.warn('[MTAuthSync] unlockVault failed', err.message)
          // Always surface the failure — silent errors leave the user confused with demo data.
          toastSafe('กู้ข้อมูลอัตโนมัติไม่สำเร็จ — ไปที่เมนูบัญชีเพื่อกรอกรหัสกู้ข้อมูล', 'warn')
        }
      } else {
        console.debug('[MTAuthSync] skipping unlock', { hasSavedKey: !!savedKey, hasDataKey: !!state.dataKey })
        clearFreshStart()
      }
      return state.vaultMeta
    }

    // No vault in memory — but only proceed to create one when we have a confirmed
    // network response that no vault exists on Supabase (vaultConfirmedEmpty = true).
    //
    // If pullRemoteVault failed earlier (network error), vaultConfirmedEmpty stays false.
    // In that case we must NOT create a new vault — doing so would overwrite any existing
    // vault with a fresh key, permanently invalidating the recovery key the user already has.
    if (!state.vaultConfirmedEmpty) {
      console.warn('[MTAuthSync] vault pull unconfirmed — skipping auto-create to prevent overwrite')
      return null
    }

    // A prior creation owns an encrypted snapshot even if logout cleared all
    // local data. Reconcile it before the demo/empty-data shortcuts below.
    if (pending) return createFirstRunVault(generation, deferCreation)

    // Never back up demo/default data; wait until the user has entered real data.
    const looksLikeDemo = currentDataLooksLikeDemo()
    console.debug('[MTAuthSync] no vault, vaultConfirmedEmpty:true, looksLikeDemo:', looksLikeDemo)
    clearFreshStart()
    if (looksLikeDemo) {
      // New user: wipe demo data so they start with a clean slate.
      // After reset(), Storage.init() falls back to DEFAULT_* values for missing keys.
      // Several defaults contain sample data (wallets, bills, budgets, etc.) so we must
      // explicitly write empty values for each to prevent them from reappearing on reload.
      writeEmptyLocalData()
      try { location.reload() } catch (_) {}
      return null
    }

    // Don't create a vault for empty data — wait until user has added something real
    const payload = (() => { try { return currentPayload() } catch (_) { return null } })()
    const txCount = Array.isArray(payload?.transactions) ? payload.transactions.length : 0
    const walletCount = Array.isArray(payload?.wallets) ? payload.wallets.length : 0
    if (!txCount && !walletCount) return null

    return createFirstRunVault(generation, deferCreation)
  }

  function createFirstRunVault(generation, deferCreation) {
    if (state.creatingVault) return null
    // Reserve before scheduling so edits and manual backup actions share one write.
    state.creatingVault = true
    const create = async () => {
      try {
        assertAuthGeneration(generation)
        const ownerId = state.user.id
        const pending = pendingVaultFor(ownerId)
        if (pending) {
          // A previous request may have committed without returning a response.
          const remote = await pullRemoteVault({ silent: true, throwOnError: true, generation })
          if (remote) {
            if (!pendingRowMatches(remote, pending.row)) throw new Error('พบ vault อื่นบน cloud กรุณาใช้รหัสกู้ข้อมูลเดิม')
            await unlockVault(pending.key, { silent: true, generation, skipApply: pendingRestoreSkipApply(pending) })
            promotePendingVault(pending, generation)
            clearFreshStart()
            return remote
          }
        }
        const recoveryKey = pending?.key || generateRecoveryKey()
        const saved = await createVaultFromLocalData(recoveryKey, {
          silent: true, generation, pendingCreation: true, pendingRow: pending?.row, pendingUploadRevision: pending?.uploadRevision,
        })
        assertAuthGeneration(generation)
        if (pending) {
          await unlockVault(recoveryKey, {
            silent: true, generation,
            skipApply: pendingRestoreSkipApply(pending),
          })
        }
        promotePendingVault(pendingVaultFor(ownerId), generation)
        clearFreshStart()
        return saved
      } finally {
        if (generation === authGeneration) {
          state.creatingVault = false
          if (state.dirty) setTimeout(autoSyncIfReady, 0)
          render()
        }
      }
    }
    if (!deferCreation) return create()
    // Authentication and confirmed vault reads finish boot first. A first backup
    // stays in flight without holding the login gate or starting another write.
    setTimeout(() => {
      create().catch(error => {
        if (generation === authGeneration) toastSafe(`บันทึกข้อมูลอัตโนมัติล้มเหลว: ${error.message}`, 'warn')
      })
    }, 0)
    return null
  }

  let runtimeRefreshPromise = null
  async function ensureFreshSession({ force = false } = {}) {
    if (!state.session?.access_token) return state.session
    const refreshToken = state.session.refresh_token || storageLoad().refreshToken
    if (!refreshToken) return state.session
    const expiresAtMs = Number(state.session.expires_at || 0) * 1000
    const needsRefresh = force || (expiresAtMs > 0 && expiresAtMs <= Date.now() + 60_000)
    if (!needsRefresh) return state.session
    if (runtimeRefreshPromise) return runtimeRefreshPromise
    const generation = authGeneration
    runtimeRefreshPromise = (async () => {
      const refreshed = await refreshSessionWithRetry(refreshToken)
      assertAuthGeneration(generation)
      refreshed.expires_at = Math.floor(Date.now() / 1000) + Number(refreshed.expires_in || 3600)
      state.session = {
        ...(state.session || {}),
        ...refreshed,
        refresh_token: refreshed.refresh_token || refreshToken,
      }
      storageSave({
        refreshToken: state.session.refresh_token,
        accessToken: state.session.access_token || '',
        expiresAt: state.session.expires_at || 0,
        userId: state.user?.id || '',
        email: state.user?.email || '',
      })
      return state.session
    })()
    try {
      return await runtimeRefreshPromise
    } finally {
      runtimeRefreshPromise = null
    }
  }

  async function vaultRequest(method, body, expectedVersion = null, _retriedAuth = false, select = '') {
    const cfg = getConfig()
    if (!state.session?.access_token) throw new Error('ต้องเข้าสู่ระบบก่อน sync')
    try { await ensureFreshSession() } catch (_) {}
    let query = method === 'POST'
      ? ''
      : `user_id=eq.${encodeURIComponent(state.user.id)}`
    if (method === 'PATCH') {
      if (!Number.isFinite(Number(expectedVersion)) || Number(expectedVersion) < 1) throw new Error('Missing vault revision for update')
      query += `&data_version=eq.${encodeURIComponent(Number(expectedVersion))}`
    }
    if (select) query += `&select=${select}`
    const url = `${cfg.supabaseUrl}/rest/v1/${VAULT_TABLE}?${query}`
    const options = {
      method,
      headers: {
        ...authHeaders(),
        Prefer: 'return=representation',
      },
      body: body ? JSON.stringify(body) : undefined,
    }
    // After a write timeout the row may or may not be saved: the next push reads
    // the cloud revision first (see confirmPendingPush).
    const { response, data } = await requestJson(url, options, null, method === 'GET' ? AUTH_REQUEST_TIMEOUT_MS : VAULT_WRITE_TIMEOUT_MS)
    if (response.status === 401 && !_retriedAuth && (state.session?.refresh_token || storageLoad().refreshToken)) {
      await ensureFreshSession({ force: true })
      return vaultRequest(method, body, expectedVersion, true, select)
    }
    if (!response.ok) {
      const error = new Error(data?.message || data?.error || `Vault request failed: ${method}`)
      error.status = response.status
      throw error
    }
    return data
  }

  // The row holds the whole encrypted backup, so ask for its revision first and
  // download the rest only when it is not the row this device already holds.
  const VAULT_HEAD_COLUMNS = 'user_id,data_version,iv,checksum,updated_at'
  async function readVaultRow(light) {
    const known = light ? state.vaultMeta : null
    if (known?.iv && known.user_id === state.user?.id) {
      const heads = await vaultRequest('GET', null, null, false, VAULT_HEAD_COLUMNS)
      const head = Array.isArray(heads) ? heads[0] : null
      if (!head) return null
      if (head.iv === known.iv && head.checksum === known.checksum && vaultVersion(head) === vaultVersion(known)) return known
    }
    const rows = await vaultRequest('GET')
    return Array.isArray(rows) ? rows[0] : null
  }

  async function pullRemoteVault({ silent = false, throwOnError = false, quiet = false, light = false, generation = authGeneration } = {}) {
    if (!state.session?.access_token || !state.user?.id) return null
    try {
      const row = await readVaultRow(light)
      assertAuthGeneration(generation)
      state.vaultMeta = row || null
      confirmPendingPush(row)
      // Don't re-lock a device that's already unlocked (has a dataKey) — re-locking on
      // every pull made the "already unlocked, apply if newer" branch in syncNow unreachable
      // and forced auto-pull to throw "ต้องใส่รหัสกู้ข้อมูล".
      state.locked = !state.dataKey
      // Mark that we have a confirmed network answer — safe to create a new vault if row is null.
      state.vaultConfirmedEmpty = !row
      if (row && !state.dirty && vaultVersion(row) === vaultVersion(Number(storageLoad().lastAppliedVaultVersion || 0))) rememberSyncedNow()
      console.debug('[MTAuthSync] pullRemoteVault', { hasVault: !!row, vaultConfirmedEmpty: state.vaultConfirmedEmpty, version: row?.data_version })
      if (!silent) render()
      return row
    } catch (err) {
      // On failure we cannot confirm whether a vault exists — leave vaultConfirmedEmpty unchanged
      // so ensureFirstRunBackup won't risk overwriting an existing vault with a new key.
      console.warn('[MTAuthSync] pullRemoteVault failed', err.message)
      if (!quiet) toastSafe(`ดึงข้อมูลจาก cloud ไม่สำเร็จ: ${err.message}`, 'warn')
      if (throwOnError) throw err
      return null
    }
  }

  function currentPayload() {
    if (typeof root.App?._cloudBuildPayload === 'function') return root.App._cloudBuildPayload()
    throw new Error('ยังเชื่อมต่อระบบบันทึกข้อมูลไม่พร้อม')
  }

  function applyPayload(payload) {
    if (typeof root.App?._cloudApplyPayload === 'function') {
      const applied = root.App._cloudApplyPayload(payload)
      // null: storage refused the write and this device kept its own data, so
      // the cloud revision must not be recorded as applied.
      if (applied === null) throw new Error('บันทึกข้อมูลจาก cloud ลงเครื่องนี้ไม่สำเร็จ ข้อมูลเดิมยังอยู่')
      return applied
    }
    throw new Error('ยังเชื่อมต่อระบบกู้ข้อมูลไม่พร้อม')
  }

  async function buildEncryptedRow(recoveryKey, payload, previousMeta = null, generation = authGeneration) {
    const ownerId = state.user?.id
    const cryptoVault = root.MTCryptoVault
    if (!cryptoVault) throw new Error('Crypto vault module is not loaded')
    const salt = previousMeta?.salt || cryptoVault.bytesToBase64(cryptoVault.randomBytes(16))
    const kdfParams = previousMeta?.kdf_params || cryptoVault.DEFAULT_KDF_PARAMS
    // PBKDF2 is slow on purpose; an unlocked vault with its wrapped key does not need it.
    const recoveryKeyMaterial = () => cryptoVault.deriveKey(recoveryKey, salt, kdfParams)
    let dataKey = state.dataKey
    let wrapped = { wrappedKey: previousMeta?.wrapped_key, iv: previousMeta?.wrapped_key_iv }
    if (!dataKey) {
      if (previousMeta?.wrapped_key && previousMeta?.wrapped_key_iv) {
        dataKey = await cryptoVault.unwrapDataKey(previousMeta.wrapped_key, await recoveryKeyMaterial(), previousMeta.wrapped_key_iv)
      } else {
        dataKey = await cryptoVault.generateDataKey()
        wrapped = await cryptoVault.wrapDataKey(dataKey, await recoveryKeyMaterial())
      }
    }
    if (!wrapped.wrappedKey || !wrapped.iv) wrapped = await cryptoVault.wrapDataKey(dataKey, await recoveryKeyMaterial())
    const encrypted = await cryptoVault.encryptVault({ ...payload, savedOn: deviceLabel() }, dataKey)
    assertAuthGeneration(generation)
    state.dataKey = dataKey
    return {
      user_id: ownerId,
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      salt,
      wrapped_key: wrapped.wrappedKey,
      wrapped_key_iv: wrapped.iv,
      kdf_params: kdfParams,
      schema_version: encrypted.schemaVersion,
      data_version: Number(previousMeta?.data_version || 0) + 1,
      checksum: encrypted.checksum,
      device_id: deviceId(),
    }
  }

  async function createVaultFromLocalData(recoveryKey, options = {}) {
    const generation = options.generation ?? authGeneration
    assertAuthGeneration(generation)
    if (!String(recoveryKey || '').trim()) throw new Error('ต้องมีรหัสกู้ข้อมูลสำหรับปกป้องข้อมูล')
    await waitForStorageBridge()
    assertAuthGeneration(generation)
    const uploadRevision = options.pendingRow
      ? Number(options.pendingUploadRevision || 0)
      : Number(state.dirtyRevision || 0)
    const row = options.pendingRow || await buildEncryptedRow(recoveryKey, currentPayload(), state.vaultMeta, generation)
    assertAuthGeneration(generation)
    if (options.pendingCreation) savePendingVault(state.user.id, { key: recoveryKey, row, uploadRevision })
    const saved = await vaultRequest('POST', row)
    assertAuthGeneration(generation)
    if (options.pendingCreation && (!Array.isArray(saved) || !pendingRowMatches(saved[0], row))) {
      throw new Error('ยังยืนยันการสร้าง vault ไม่ได้ กรุณาลองเชื่อมต่อใหม่')
    }
    if (options.pendingRow && !state.dataKey) {
      const material = await root.MTCryptoVault.deriveKey(recoveryKey, row.salt, row.kdf_params)
      const dataKey = await root.MTCryptoVault.unwrapDataKey(row.wrapped_key, material, row.wrapped_key_iv)
      assertAuthGeneration(generation)
      state.dataKey = dataKey
    }
    state.vaultMeta = Array.isArray(saved) ? saved[0] : row
    state.locked = false
    state.dirty = Number(state.dirtyRevision || 0) !== uploadRevision
    acknowledgeDurableRevision(uploadRevision, { dirty: state.dirty })
    rememberAppliedVaultVersion(state.vaultMeta)
    if (state.dirty) setTimeout(autoSyncIfReady, 0)
    render()
    if (!options.silent) toastSafe('บันทึกข้อมูลไว้แล้ว', 'success')
    return state.vaultMeta
  }

  async function deleteVault() {
    if (!state.session?.access_token || !state.user?.id) throw new Error('ต้องเข้าสู่ระบบก่อน')
    const cfg = getConfig()
    const ownerId = state.user.id
    const response = await fetch(
      `${cfg.supabaseUrl}/rest/v1/${VAULT_TABLE}?user_id=eq.${encodeURIComponent(state.user.id)}`,
      { method: 'DELETE', headers: authHeaders() }
    )
    if (!response.ok) {
      const data = await response.json().catch(() => ({}))
      throw new Error(data?.message || data?.error || 'ลบ vault ไม่สำเร็จ')
    }
    state.vaultMeta = null
    removePendingVault(ownerId)
    state.dataKey = null
    state.locked = true
    console.debug('[MTAuthSync] vault deleted')
  }

  async function deleteAccount(otp) {
    const cfg = getConfig()
    // requestJson gives up after the auth timeout instead of hanging (P2-20).
    const { response: resp, data } = await requestJson(`${cfg.supabaseUrl}/functions/v1/delete-account`, {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ otp: String(otp || '').replace(/\D/g, '') }),
    }, {})
    if (!resp.ok) throw new Error(data?.error || data?.message || 'ลบบัญชีไม่สำเร็จ')
    clearDeviceRecoveryKey()
    try { appStorage()?.reset?.() } catch (_) {}
    try { localStorage.clear() } catch (_) {}
    try { sessionStorage.clear() } catch (_) {}
    try { sessionStorage.setItem(ACCOUNT_DELETED_KEY, '1') } catch (_) {}
    try { location.reload() } catch (_) { renderAuthGate() }
  }

  async function sendDeleteOtp() {
    if (!state.session?.access_token) throw new Error('ต้องเข้าสู่ระบบก่อน')
    const cfg = getConfig()
    const { response, data } = await requestJson(`${cfg.supabaseUrl}/functions/v1/send-delete-otp`, {
      method: 'POST',
      headers: authHeaders(),
    }, {})
    if (!response.ok) throw new Error(data?.error || 'ส่ง OTP ไม่สำเร็จ')
  }

  async function verifyOtpAndDelete(token) {
    await deleteAccount(token)
  }

  // ── Calm Minimal delete account (spec §4.11) ───────────────────────────
  // Step 1 lists what goes, offers an export, then sends the code. Step 2 is
  // one real input (one-time-code autofill, paste) drawn as 3 + 3 boxes, with
  // a resend countdown. Same ids and data-mt-auth-action hooks as legacy.
  const OTP_RESEND_SECONDS = 60
  let deleteResendAt = 0
  let deleteResendTimer = null
  let deleteResent = false

  function deleteLayer(inner, label) {
    document.getElementById('mt-delete-account-sheet')?.remove()
    const el = document.createElement('div')
    el.id = 'mt-delete-account-sheet'
    el.className = 'cm-rk-layer is-sheet cm-del'
    el.innerHTML = `<div class="cm-rk-backdrop" aria-hidden="true"></div><div class="cm-rk-sheet" role="alertdialog" aria-modal="true" aria-labelledby="${label}" tabindex="-1"><div class="cm-rk-grab" aria-hidden="true"></div>${inner}</div>`
    document.body.appendChild(el)
    // Tapping outside or Escape cancels, like the ✕ button (P2-20).
    const cancel = () => { stopDeleteCountdown(); el.remove() }
    el.querySelector?.('.cm-rk-backdrop')?.addEventListener?.('click', cancel)
    el.addEventListener?.('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); cancel() } })
    if (!el.contains?.(document.activeElement)) el.querySelector?.('.cm-rk-sheet')?.focus?.({ preventScroll: true })
    return el
  }

  function stopDeleteCountdown() {
    clearInterval(deleteResendTimer)
    deleteResendTimer = null
  }

  function resendLineHtml() {
    const left = Math.max(0, Math.ceil((deleteResendAt - Date.now()) / 1000))
    if (!left) return '<button class="cm-btn text cm-del-resend" type="button" data-mt-auth-action="delete-account-resend-otp">ส่งรหัสใหม่</button>'
    const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
    return `<span>${deleteResent ? 'ส่งรหัสใหม่แล้ว · ส่งอีกได้ใน' : 'ส่งรหัสใหม่ได้ใน'} ${clock}</span>`
  }

  function startDeleteCountdown() {
    stopDeleteCountdown()
    deleteResendTimer = setInterval(() => {
      const line = document.querySelector?.('#mt-delete-account-sheet .cm-del-resend-line')
      if (!line) return stopDeleteCountdown()
      line.innerHTML = resendLineHtml()
      if (Date.now() >= deleteResendAt) stopDeleteCountdown()
    }, 1000)
  }

  function showDeleteAccountSheet() {
    const I = root.MTIcons
    stopDeleteCountdown()
    const email = maskGateEmail(state.user?.email || storageLoad().email) || 'อีเมลของบัญชีนี้'
    const row = (title, sub) => `<div class="cm-row"><span class="cm-del-x" aria-hidden="true">${I.glyph('x', 16)}</span><div class="cm-row-main"><div class="cm-row-title">${title}</div><div class="cm-row-sub">${sub}</div></div></div>`
    deleteLayer(`
      <div class="cm-rk-head is-back"><button class="btn-icon" type="button" data-mt-auth-action="delete-account-cancel" aria-label="ปิด">${I.glyph('x', 20)}</button><h2 class="cm-rk-title" id="mt-delete-account-title">ลบบัญชีถาวร</h2><span aria-hidden="true"></span></div>
      <p class="cm-rk-sub">ย้อนกลับไม่ได้ สิ่งที่จะเกิดขึ้น</p>
      <div class="cm-card">${row('ข้อมูลบน cloud', 'ลบทั้งหมดถาวร')}${row('บัญชีนี้', 'เข้าสู่ระบบด้วย Google นี้ไม่ได้อีก')}${row('ข้อมูลในเครื่องนี้', 'ล้างทั้งหมด')}</div>
      <button class="cm-btn ghost" type="button" onclick="App.exportData()">${I.glyph('download', 20)}ส่งออกข้อมูลเก็บไว้ก่อน</button>
      <p class="cm-rk-note">${I.glyph('mail', 16)}<span>จะส่งรหัสยืนยัน 6 หลักไปที่ ${esc(email)}</span></p>
      <button class="cm-btn cm-del-danger" type="button" data-mt-auth-action="delete-account-step2">ส่งรหัสยืนยัน</button>`, 'mt-delete-account-title')
  }

  function showDeleteOtpCalm({ error = false, digits = '' } = {}) {
    const I = root.MTIcons
    const email = maskGateEmail(state.user?.email || storageLoad().email) || 'อีเมลของบัญชีนี้'
    const boxes = Array.from({ length: 6 }, (_, i) => `${i === 3 ? '<i class="cm-otp-gap"></i>' : ''}<span></span>`).join('')
    const el = deleteLayer(`
      <div class="cm-rk-head is-back"><button class="btn-icon" type="button" data-mt-auth-action="delete-account-back" aria-label="กลับ">${I.glyph('chevL', 22)}</button><h2 class="cm-rk-title" id="mt-delete-otp-title">ยืนยันการลบบัญชี</h2><span aria-hidden="true"></span></div>
      <p class="cm-rk-sub is-center">ใส่รหัส 6 หลักที่ส่งไปที่ ${esc(email)}</p>
      <label class="cm-otp${error ? ' is-error' : ''}"><input id="mt-delete-otp-input" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" spellcheck="false" aria-label="รหัสยืนยัน 6 หลัก" value="${esc(digits)}"><span class="cm-otp-boxes" aria-hidden="true">${boxes}</span></label>
      ${error ? '<p class="cm-rk-error" role="alert">รหัสไม่ถูกต้องหรือหมดอายุ</p>' : ''}
      <p class="cm-del-resend-line">${resendLineHtml()}</p>
      <button id="mt-delete-otp-confirm" class="cm-btn cm-del-danger" type="button" data-mt-auth-action="delete-account-confirm-otp" disabled>ลบบัญชีถาวร</button>`, 'mt-delete-otp-title')
    const input = el.querySelector('#mt-delete-otp-input')
    const confirmBtn = el.querySelector('#mt-delete-otp-confirm')
    const paint = () => {
      const value = String(input?.value || '').replace(/\D/g, '').slice(0, 6)
      if (input && input.value !== value) input.value = value
      const cells = [...(el.querySelectorAll('.cm-otp-boxes > span') || [])]
      cells.forEach((cell, i) => { cell.textContent = value[i] || ''; cell.classList.toggle('is-at', i === value.length) })
      if (confirmBtn) confirmBtn.disabled = value.length < 6
    }
    input?.addEventListener?.('input', () => {
      el.querySelector('.cm-otp')?.classList.remove('is-error')
      el.querySelector('.cm-rk-error')?.remove()
      paint()
    })
    input?.addEventListener?.('keydown', event => { if (event.key === 'Enter' && confirmBtn && !confirmBtn.disabled) { event.preventDefault(); confirmBtn.click() } })
    paint()
    if (error && confirmBtn) confirmBtn.disabled = true
    startDeleteCountdown()
    setTimeout(() => input?.focus?.(), 50)
  }

  function busy(button, label) {
    if (!button) return () => {}
    const html = button.innerHTML
    button.disabled = true
    button.textContent = label
    return () => { button.disabled = false; button.innerHTML = html }
  }

  async function deleteStep2Calm() {
    // Back to step 1 and on again keeps the 60-second wait: the code already
    // sent stays valid (P2-20).
    if (Date.now() < deleteResendAt) return showDeleteOtpCalm()
    const done = busy(document.querySelector?.('#mt-delete-account-sheet [data-mt-auth-action="delete-account-step2"]'), 'กำลังส่งรหัส…')
    try {
      await sendDeleteOtp()
      deleteResendAt = Date.now() + OTP_RESEND_SECONDS * 1000
      deleteResent = false
      showDeleteOtpCalm()
    } catch (err) {
      done()
      toastSafe(`ส่งรหัสไม่สำเร็จ: ${err.message}`, 'error')
    }
  }

  async function deleteResendCalm() {
    if (Date.now() < deleteResendAt) return
    const done = busy(document.querySelector?.('#mt-delete-account-sheet .cm-del-resend'), 'กำลังส่ง…')
    try {
      await sendDeleteOtp()
      deleteResendAt = Date.now() + OTP_RESEND_SECONDS * 1000
      deleteResent = true
      showDeleteOtpCalm()
    } catch (err) {
      done()
      toastSafe(`ส่งรหัสไม่สำเร็จ: ${err.message}`, 'error')
    }
  }

  function isWrongOtp(err) {
    const msg = String(err?.message || '').toLowerCase()
    return msg.includes('token') || msg.includes('otp') || msg.includes('invalid') || msg.includes('expired')
  }

  async function deleteConfirmCalm() {
    const input = document.getElementById('mt-delete-otp-input')
    const token = String(input?.value || '').replace(/\D/g, '')
    if (token.length < 6) return
    busy(document.getElementById('mt-delete-otp-confirm'), 'กำลังลบบัญชี…')
    try {
      await verifyOtpAndDelete(token)
    } catch (err) {
      if (isWrongOtp(err)) return showDeleteOtpCalm({ error: true, digits: token })
      showDeleteOtpCalm({ digits: token })
      toastSafe(`ลบบัญชีไม่สำเร็จ: ${err.message}`, 'error')
    }
  }

  // Shown when a vault exists on cloud but couldn't be unlocked automatically —
  // either a new device (no key saved here) or a key mismatch (stale/wrong key).
  function showVaultLockedSheet() {
    return showRecoveryEntryCalm({ mode: 'locked' })
  }

  function showDemoVaultWarning() {
    if ((typeof root.App?.askConfirm === 'function')) {
      root.App.askConfirm({
        icon: 'cloud',
        title: 'ข้อมูลบน cloud เป็นข้อมูลตัวอย่าง',
        body: 'ล้างแล้วเริ่มบันทึกข้อมูลจริง ระบบจะบันทึกขึ้น cloud ให้อัตโนมัติ',
        confirmLabel: 'ล้างและเริ่มใหม่',
        cancelLabel: 'ใช้ต่อ',
      }).then(ok => { if (ok) resetVaultAndStartFresh() })
      return
    }
    document.getElementById('mt-demo-vault-warning')?.remove()
    const el = document.createElement('div')
    el.id = 'mt-demo-vault-warning'
    el.className = 'mt-recovery-key-overlay'
    el.innerHTML = `
      <div class="mt-recovery-key-sheet" role="dialog" aria-modal="true" aria-labelledby="mt-demo-vault-title">
        <div class="mt-recovery-key-header">
          <h2 id="mt-demo-vault-title">พบข้อมูลตัวอย่างใน Cloud</h2>
        </div>
        <p>ข้อมูลที่บันทึกไว้ใน cloud เป็นข้อมูลตัวอย่าง ไม่ใช่ข้อมูลจริงของคุณ</p>
        <p>กด <strong>"ล้างและเริ่มใหม่"</strong> เพื่อลบข้อมูลตัวอย่างออกจาก cloud จากนั้นเพิ่มข้อมูลจริงและระบบจะ sync ให้อัตโนมัติ</p>
        <div class="mt-recovery-key-actions" style="flex-direction:column;gap:8px">
          <button class="cm-btn" type="button" data-mt-auth-action="reset-demo-vault" style="background:var(--expense)">ล้างและเริ่มใหม่</button>
          <button class="cm-btn ghost" type="button" data-mt-auth-action="close-demo-vault-warning">ใช้ข้อมูลตัวอย่างต่อ</button>
        </div>
      </div>`
    document.body.appendChild(el)
  }

  async function unlockVault(recoveryKey, options = {}) {
    const generation = options.generation ?? authGeneration
    const step = name => { try { options.onStep?.(name) } catch (_) {} }
    step('download')
    const row = state.vaultMeta || await pullRemoteVault({ silent: true })
    if (!row) return createVaultFromLocalData(recoveryKey)
    const cryptoVault = root.MTCryptoVault
    step('decrypt')
    const recoveryKeyMaterial = await cryptoVault.deriveKey(recoveryKey, row.salt, row.kdf_params)
    const dataKey = await cryptoVault.unwrapDataKey(row.wrapped_key, recoveryKeyMaterial, row.wrapped_key_iv)
    const payload = await cryptoVault.decryptVault(row.ciphertext, dataKey, row.iv, row.checksum)
    assertAuthGeneration(generation)
    if (!options.skipApply) {
      await waitForStorageBridge()
      assertAuthGeneration(generation)
    }
    if (!options.skipApply && !(options.keepUnsaved && state.dirty)) {
      step('backup')
      try { appStorage()?.createLocalBackup?.(root.App?._cloudState?.(), 'before-cloud-restore') } catch (_) {}
      step('apply')
      try {
        applyPayload(payload)
        storageSave({ lastAppliedVaultVersion: Number(row.data_version || 0) })
        console.debug('[MTAuthSync] applyPayload done', { stillDemo: currentDataLooksLikeDemo(), appliedVersion: row.data_version })
      } catch (err) {
        console.warn('[MTAuthSync] applyPayload failed', err.message)
        throw err
      }
    }
    state.dataKey = dataKey
    state.locked = false
    state.vaultMeta = row
    if (state.dirty) setTimeout(autoSyncIfReady, 0)
    render()
    if (!options.silent) toastSafe('กู้ข้อมูลสำเร็จ', 'success')
    return payload
  }

  async function pushEncryptedVault(recoveryKey = '', { retried = false } = {}) {
    // pullRemoteVault moves state.vaultMeta to the cloud row, so remember what
    // this device knew before it.
    const knownMeta = state.vaultMeta
    const wasDirty = state.dirty
    // Without a fresh read there is nothing safe to write over: stop here.
    const remote = await pullRemoteVault({ silent: true, throwOnError: true, quiet: true, light: true })
    // The read showed that the previous write did go through.
    if (wasDirty && !state.dirty) return remote
    if (remoteIsNewer(remote, knownMeta)) {
      // Remote is newer — if we have no local pending changes, silently apply remote.
      // Only show conflict dialog when both sides have unmerged changes.
      if (!state.dirty) {
        console.debug('[MTAuthSync] remote is newer, local is clean — applying remote silently', { remoteVersion: remote.data_version })
        return restoreRemoteWithCurrentKey(remote, { onlyIfClean: true })
      }
      return handleRemoteConflict(remote, knownMeta)
    }
    if (!state.dataKey && !recoveryKey) throw new Error('ต้องกรอกรหัสกู้ข้อมูลก่อนบันทึก')
    await waitForStorageBridge()
    const uploadRevision = Number(state.dirtyRevision || 0)
    const previous = remote || state.vaultMeta
    const row = await buildEncryptedRow(recoveryKey, currentPayload(), previous)
    let saved
    if (previous) {
      rememberPendingPush(row, uploadRevision)
      saved = await vaultRequest('PATCH', row, previous.data_version)
      if (!Array.isArray(saved) || !saved[0]) {
        const latest = await pullRemoteVault({ silent: true })
        // The revision moved because an earlier write of this device landed late.
        if (latest && !retried && !remoteIsNewer(latest, previous)) return pushEncryptedVault(recoveryKey, { retried: true })
        if (latest) return handleRemoteConflict(latest, previous)
        throw new Error('ไม่สามารถยืนยัน revision ของ vault ได้ จึงหยุดการบันทึกเพื่อป้องกันข้อมูลทับกัน')
      }
    } else {
      try {
        saved = await vaultRequest('POST', row)
      } catch (error) {
        // Another device may have created the first row while this request was in flight.
        const latest = await pullRemoteVault({ silent: true })
        if (latest) return handleRemoteConflict(latest, knownMeta)
        throw error
      }
      if (!Array.isArray(saved) || !saved[0]) {
        const latest = await pullRemoteVault({ silent: true })
        if (latest) return handleRemoteConflict(latest)
        throw new Error('สร้าง vault ไม่สำเร็จ')
      }
    }
    state.vaultMeta = saved[0]
    storageSave({ pendingPushes: [] })
    // A mutation may have happened while encryption/network I/O was in flight.
    // Keep it dirty so the next debounce pushes the newer local snapshot.
    const uploadCompleted = Number(state.dirtyRevision || 0) === uploadRevision
    state.dirty = !uploadCompleted
    acknowledgeDurableRevision(uploadRevision, { dirty: !uploadCompleted })
    rememberAppliedVaultVersion(state.vaultMeta)
    if (uploadCompleted) rememberSyncedNow()
    render()
    return state.vaultMeta
  }

  async function restoreRemoteWithCurrentKey(remote, { onlyIfClean = false } = {}) {
    if (!state.dataKey) throw new Error('ต้องกรอกรหัสกู้ข้อมูลก่อนดึงข้อมูล')
    // The silent paths checked state.dirty before calling here. A save made
    // while the vault decrypts must not be overwritten: read the revision
    // now, before any await, and ask the user if it moved.
    const startRevision = Number(state.dirtyRevision || 0)
    const cryptoVault = root.MTCryptoVault
    const payload = await cryptoVault.decryptVault(remote.ciphertext, state.dataKey, remote.iv, remote.checksum)
    await waitForStorageBridge()
    if (onlyIfClean && (state.dirty || Number(state.dirtyRevision || 0) !== startRevision)) {
      return handleRemoteConflict(remote)
    }
    applyPayload(payload)
    storageSave({ lastAppliedVaultVersion: Number(remote.data_version || 0) })
    state.vaultMeta = remote
    state.conflict = null
    state.dirty = false
    acknowledgeDurableRevision(state.dirtyRevision)
    rememberSyncedNow()
    state.locked = false
    render()
    return remote
  }

  function downloadBackup(payload, name) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    return appStorage()?.triggerDownload?.(blob, `${name}-${new Date().toISOString().slice(0, 10)}.json`)
  }

  // Calm: pick which copy to keep, or merge both. Whichever copy is replaced
  // is downloaded as a file first. Keeping this device's copy (or a merge)
  // needs the cloud copy to decrypt with the current key, then writes over
  // exactly that revision. A merge keeps every row from both copies; a row
  // edited on both keeps this device's version.
  function conflictPaused() {
    const error = new Error('ยังไม่ได้เลือกชุดข้อมูล รายการในเครื่องนี้ยังไม่ขึ้น cloud')
    error.code = 'SYNC_CONFLICT_PAUSED'
    return error
  }

  // "iPhone · 47 รายการ · วันนี้ 09:38": enough to tell the two copies apart.
  function copySummary(device, payload, when) {
    const count = Array.isArray(payload?.transactions) ? `${payload.transactions.length.toLocaleString('th-TH')} รายการ` : ''
    return [device, count, when].filter(Boolean).join(' · ')
  }

  async function handleRemoteConflictCalm(remote) {
    const localWhen = formatWhen(typeof S !== 'undefined' ? S?.settings?.storageMeta?.lastSavedAt : '')
    const remoteWhen = formatWhen(remote?.updated_at)
    // Read the cloud copy first, only to describe it. If it does not open, the
    // dialog still shows the time, and picking a copy reports the error.
    let remoteCopy = null
    try { if (state.dataKey) remoteCopy = await root.MTCryptoVault.decryptVault(remote.ciphertext, state.dataKey, remote.iv, remote.checksum) } catch (_) {}
    const remoteDevice = remote?.device_id && remote.device_id === deviceId() ? 'เครื่องนี้' : (remoteCopy?.savedOn || 'อีกเครื่อง')
    const pick = await root.App.askChoice({
      title: 'ข้อมูลสองเครื่องไม่ตรงกัน',
      body: 'ทั้งสองชุดยังอยู่ครบ จะยังไม่ส่งอะไรขึ้น cloud จนกว่าคุณจะเลือก',
      icon: 'cloud',
      choices: [
        { value: 'merge', label: 'รวมทั้งสองชุด', sub: 'แนะนำ · เก็บทุกรายการจากทั้งคู่ รายการที่แก้ทั้งสองเครื่องใช้ของเครื่องนี้' },
        { value: 'cloud', label: 'ใช้ชุดบน cloud', sub: copySummary(remoteDevice, remoteCopy, remoteWhen) },
        { value: 'local', label: 'ใช้ชุดในเครื่องนี้', sub: copySummary(deviceLabel(), typeof S !== 'undefined' ? S : null, localWhen) },
      ],
      choice: 'merge',
      note: 'แอปเก็บไฟล์สำรองของชุดที่ถูกแทนที่หรือรวมไว้ให้ก่อน',
      confirmLabel: 'ใช้ตัวเลือกนี้',
      cancelLabel: 'ตัดสินใจทีหลัง',
    })
    // Nothing is written anywhere until a copy is picked.
    if (!pick) throw conflictPaused()
    await waitForStorageBridge()
    if (pick === 'cloud') {
      try { downloadBackup(currentPayload(), 'local-before-cloud') } catch (_) {}
      return restoreRemoteWithCurrentKey(remote)
    }
    if (!state.dataKey) throw new Error('ต้องกรอกรหัสกู้ข้อมูลก่อนบันทึก')
    const cryptoVault = root.MTCryptoVault
    const cloudPayload = await cryptoVault.decryptVault(remote.ciphertext, state.dataKey, remote.iv, remote.checksum)
    const backup = downloadBackup(cloudPayload, pick === 'merge' ? 'cloud-before-merge' : 'cloud-before-local')
    // Keeping this device's data removes the cloud copy, and the file is the
    // only one left of it. (A merge keeps the rows, "cloud" keeps a local backup.)
    if (pick === 'local' && ['cancelled', 'failed'].includes(await backup)) {
      const goOn = await askConfirm({
        title: 'ยังไม่ได้เก็บไฟล์สำรองของ cloud',
        body: 'ถ้าใช้ข้อมูลในเครื่องนี้ต่อ ข้อมูลชุดบน cloud จะหายและกู้คืนไม่ได้',
        icon: 'warn',
        confirmLabel: 'ใช้ข้อมูลในเครื่องนี้',
        cancelLabel: 'ยังไม่ทำ',
        danger: true,
      }, false)
      if (!goOn) throw conflictPaused()
    }
    if (pick === 'merge') {
      // iOS opens one share sheet per tap, so a second download here would be
      // lost. A merge keeps every local row anyway; keep the local copy as an
      // on-device backup (restorable from Settings) instead of a second file.
      try { if (typeof S !== 'undefined') appStorage()?.createLocalBackup?.(S, 'local-before-merge') } catch (_) {}
      if (typeof root.App?._cloudMergePayload !== 'function' || !root.App._cloudMergePayload(cloudPayload)) {
        throw new Error('รวมข้อมูลไม่สำเร็จ ข้อมูลในเครื่องนี้ยังอยู่ครบ')
      }
    }
    // The user chose to write over exactly this revision, so it is the new base.
    // If the upload fails it is retried without asking again.
    state.vaultMeta = remote
    state.conflict = null
    rememberAppliedVaultVersion(remote)
    return pushEncryptedVault()
  }

  async function handleRemoteConflict(remote, knownMeta = null) {
    state.conflict = { version: vaultVersion(remote), pausedAt: 0 }
    // Closing the app now must bring this question back on the next launch, so
    // the revision this device is based on has to be on disk.
    if (!vaultVersion(Number(storageLoad().lastAppliedVaultVersion || 0)) && knownMeta && vaultVersion(knownMeta) < vaultVersion(remote)) {
      rememberAppliedVaultVersion(knownMeta)
    }
    try {
      return await resolveRemoteConflict(remote)
    } catch (error) {
      // Cancelled, or the picked copy could not be used: wait for the user
      // instead of putting the dialog up again on every retry.
      if (state.conflict) state.conflict.pausedAt = Date.now()
      throw error
    }
  }

  async function resolveRemoteConflict(remote) {
    if ((typeof root.App?.askChoice === 'function')) return handleRemoteConflictCalm(remote)
    const useRemote = await askConfirm({
      title: 'พบข้อมูลที่ใหม่กว่าบน cloud',
      body: 'ใช้ข้อมูลบน cloud แทนข้อมูลในเครื่องนี้ หรือสำรองข้อมูลในเครื่องเป็นไฟล์ไว้ก่อน',
      icon: 'cloud',
      confirmLabel: 'ใช้ข้อมูลบน cloud',
      cancelLabel: 'สำรองในเครื่องก่อน'
    }, false)
    if (useRemote) return restoreRemoteWithCurrentKey(remote)
    try {
      await waitForStorageBridge()
      const payload = currentPayload()
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      appStorage()?.triggerDownload?.(blob, `local-conflict-backup-${new Date().toISOString().slice(0, 10)}.json`)
    } catch (_) {}
    throw new Error('พบข้อมูลที่บันทึกไว้ใหม่กว่า ระบบเสนอให้สำรองข้อมูลในเครื่องก่อน')
  }

  async function syncNow({ direction = 'push', recoveryKey = '', silent = false } = {}) {
    if (state.syncing || state.creatingVault) return false
    if (direction === 'push' && !state.session?.access_token) throw new Error('ยังเชื่อมต่อ cloud ไม่ได้ ข้อมูลยังอยู่ในเครื่องนี้')
    state.syncing = true
    let failure = null
    render()
    try {
      if (direction === 'pull') {
        // Failures are thrown: the caller decides whether the user needs to hear
        // about it (background checks stay quiet, the status dot shows them).
        const remote = await pullRemoteVault({ silent: true, throwOnError: true, quiet: true, light: true })
        if (state.locked) {
          // In silent auto-pull we have no recovery key to offer — skip quietly instead of throwing.
          if (!recoveryKey) { if (silent) return false; throw new Error('ต้องใส่รหัสกู้ข้อมูล') }
          await unlockVault(recoveryKey)
        } else if (remote && state.dataKey) {
          // Already unlocked — apply remote data if it's newer than what we last applied
          const remoteVersion = Number(remote.data_version || 0)
          const lastApplied = effectiveLastAppliedVaultVersion(remoteVersion, { localIsDemo: currentDataLooksLikeDemo(), localHasUserContent: localPayloadHasUserContent() })
          if (remoteVersion > lastApplied) {
            // Re-check dirty in case the user edited local data while pullRemoteVault() was in flight.
            if (state.dirty) {
              await handleRemoteConflict(remote)
            } else {
              console.debug('[MTAuthSync] pull: applying newer remote version', { remoteVersion, lastApplied })
              await restoreRemoteWithCurrentKey(remote, { onlyIfClean: true })
            }
          } else {
            console.debug('[MTAuthSync] pull: already up to date', { remoteVersion, lastApplied })
          }
        }
      } else {
        await pushEncryptedVault(recoveryKey)
      }
      // The open status sheet already says it.
      const shouldToastSuccess = !silent && direction !== 'pull' && !document.querySelector?.('#mt-action-sheet .sync-sheet')
      if (shouldToastSuccess) toastSafe('บันทึกข้อมูลแล้ว', 'success')
      return true
    } catch (error) {
      failure = error
      throw error
    } finally {
      state.syncing = false
      render()
      if (!failure) {
        if (direction === 'push') { clearRetry(); refreshSyncStatus() }
        // Edits made while this run was in flight go up in the next one.
        if (state.dirty && !state.locked && state.dataKey && !state.creatingVault) setTimeout(autoSyncIfReady, 0)
      } else if (state.dirty && !state.conflict?.pausedAt && !isTokenRejectedError(failure)) {
        scheduleRetry(failure)
      }
    }
  }

  // Background pushes wait while the device is offline, a failed push is
  // backing off, or the user postponed a conflict.
  function autoPushOnHold() {
    return deviceOffline() || Boolean(state.retryTimer) || Boolean(state.conflict?.pausedAt)
  }

  function autoSyncIfReady() {
    if (!state.session?.access_token || state.locked || !state.dataKey || state.syncing || deviceOffline()) return
    if (state.dirty) {
      if (autoPushOnHold()) return
      // One warning per run of failures, not one per retry.
      const firstTry = state.retryCount === 0
      // Have local changes — push them (internally checks for remote conflicts first)
      syncNow({ direction: 'push', silent: true })
        .catch(err => { if (firstTry) toastSafe(syncFailureMessage(err, 'บันทึกข้อมูลอัตโนมัติล้มเหลว'), 'warn') })
    } else {
      // No local changes — pull to pick up any changes made on other devices
      syncNow({ direction: 'pull', silent: true })
        .catch(err => console.warn('[MTAuthSync] auto-pull failed:', err.message))
    }
  }

  function syncFailureMessage(err, prefix) {
    return err?.code === 'SYNC_CONFLICT_PAUSED' ? err.message : `${prefix}: ${err.message}`
  }

  function markDirty() {
    if (!state.session?.access_token && !state.localAccess) return
    const isDemo = currentDataLooksLikeDemo()
    if (!isDemo) {
      const saved = storageLoad()
      const sameUser = String(saved?.dirtyUserId || saved?.userId || '') === String(state.user?.id || '')
      const durableRevision = sameUser ? Number(saved?.localRevision || 0) : 0
      state.dirtyRevision = Math.max(Number(state.dirtyRevision || 0), durableRevision) + 1
      state.dirty = true
      storageSave({
        dirtyUserId: state.user?.id || '',
        localRevision: state.dirtyRevision,
        syncedRevision: sameUser ? Number(saved?.syncedRevision || 0) : 0,
      })
    }
    if (state.locked && !state.creatingVault) {
      // New user flow: no vault yet but user just added real data — create vault now
      if (!state.vaultMeta && state.vaultConfirmedEmpty && !isDemo && !state.creatingVault) {
        ensureFirstRunBackup()
          .catch(err => console.warn('[MTAuthSync] ensureFirstRunBackup in markDirty:', err.message))
      }
      return
    }
    clearTimeout(state.debounceTimer)
    state.debounceTimer = setTimeout(() => {
      if (autoPushOnHold() || (!state.dirty && !isDemo)) return
      const firstTry = state.retryCount === 0
      // Quiet when it works: the save already spoke, and the avatar dot shows the sync.
      syncNow({ direction: 'push', silent: true }).catch(error => { if (firstTry) toastSafe(syncFailureMessage(error, 'บันทึกข้อมูลล้มเหลว'), 'warn') })
    }, DIRTY_DEBOUNCE_MS)
    render()
  }

  function render() {
    renderAuthGate()
    refreshSyncStatus()
    try { if (root.App?.renderMore && root.App?._cloudState?.()?.page === 'more') root.App.renderMore() } catch (_) {}
  }

  function accountInitial(email) {
    const source = String(email || '').trim()
    return esc((source[0] || 'A').toUpperCase())
  }

  function closeAccountMenu() {
    if (!state.accountMenuOpen) return
    state.accountMenuOpen = false
    render()
  }

  function toggleAccountMenu() {
    state.accountMenuOpen = !state.accountMenuOpen
    render()
  }

  // ── Calm Minimal auth gate (spec §4.11) ──────────────────────────────
  // Same states and data-mt-auth-action hooks as the legacy gate, plus
  // "session expired": the token was rejected (refresh token cleared) but the
  // account is still remembered, so the gate says so instead of a passing toast.
  // After an account deletion the page reloads; the gate says it happened once.
  const ACCOUNT_DELETED_KEY = 'mt_account_deleted_notice'
  let accountDeletedNotice = false
  try {
    accountDeletedNotice = sessionStorage.getItem(ACCOUNT_DELETED_KEY) === '1'
    if (accountDeletedNotice) sessionStorage.removeItem(ACCOUNT_DELETED_KEY)
  } catch (_) {}


  function maskGateEmail(email) {
    const [name, domain] = String(email || '').split('@')
    return name && domain ? `${name[0]}\u2022\u2022\u2022@${domain}` : ''
  }

  function authGateCalmHtml({ saved, isRestoring, hasNetworkError }) {
    const I = root.MTIcons
    const email = maskGateEmail(saved.email)
    const emailHtml = email ? `<span class="cm-auth-email">${esc(email)}</span>` : ''
    const mark = `<div class="cm-auth-mark" aria-hidden="true">${I.glyph('wallet', 36)}</div>`
    const google = '<button class="cm-btn outline cm-auth-google" type="button" data-mt-auth-action="login"><span class="cm-auth-g" aria-hidden="true">G</span>ดำเนินการต่อด้วย Google</button>'
    const title = text => `<h1 class="cm-auth-title" id="mt-auth-gate-title">${text}</h1>`
    const screen = (main, foot) => `
        <div class="cm-auth-screen" role="dialog" aria-modal="true" aria-labelledby="mt-auth-gate-title">
          <div class="cm-auth-main">${main}</div>
          <div class="cm-auth-foot">${foot}</div>
        </div>`
    if (isRestoring) {
      return `
        <div class="cm-auth-screen" role="status" aria-labelledby="mt-auth-gate-title">
          <div class="cm-auth-main">${mark}${title('กำลังเชื่อมต่อบัญชี')}${emailHtml}<div class="cm-auth-spin" aria-hidden="true"></div></div>
        </div>`
    }
    if (hasNetworkError) {
      return screen(
        `<div class="cm-auth-mark soft" aria-hidden="true">${I.glyph('wifiOff', 36)}</div>${title('เชื่อมต่อไม่ได้')}${emailHtml}<p class="cm-auth-sub">ตรวจอินเทอร์เน็ตแล้วลองใหม่</p>`,
        '<button class="cm-btn" type="button" data-mt-auth-action="retry-restore">ลองใหม่</button><button class="cm-btn text" type="button" data-mt-auth-action="login">เข้าสู่ระบบใหม่</button>')
    }
    if (saved.userId && !saved.refreshToken) {
      return screen(
        `${mark}${title('เข้าสู่ระบบอีกครั้ง')}${emailHtml}<p class="cm-auth-sub">เซสชันหมดอายุเพื่อความปลอดภัย</p>`,
        google)
    }
    const deleted = accountDeletedNotice ? `<p class="cm-auth-done" role="status">${I.glyph('check', 18)}<span>ลบบัญชีและข้อมูลทั้งหมดแล้ว</span></p>` : ''
    return screen(
      `${deleted}${mark}${title('เข้าสู่ระบบเพื่อดูข้อมูล')}<p class="cm-auth-sub">ข้อมูลการเงินถูกซ่อนไว้จนกว่าจะเข้าสู่ระบบด้วยบัญชี Google</p>`,
      `${google}<button class="cm-btn text" type="button" data-mt-auth-action="try-demo">ลองดูด้วยข้อมูลตัวอย่าง</button><p class="cm-auth-note">ข้อมูลเข้ารหัสในเครื่องก่อนส่งขึ้น cloud</p>`)
  }

  function renderAuthGate() {
    // The boot screen has no auth UI of its own (its old subtitle/actions
    // panel is gone), so the gate is always this overlay (UX audit r257 P3-9).
    let gate = document.getElementById('mt-auth-gate')
    if ((state.session?.access_token || state.localAccess) && !state.restoring) {
      document.documentElement.classList.remove('mt-auth-gated')
      gate?.remove()
      return
    }
    document.documentElement.classList.add('mt-auth-gated')

    const saved = storageLoad()
    const hasSavedSession = Boolean(saved.refreshToken || saved.userId)
    const isRestoring = state.restoring
    const hasNetworkError = Boolean(state.restoreError) && hasSavedSession

    let innerHtml
    innerHtml = authGateCalmHtml({ saved, isRestoring, hasNetworkError })

    if (!gate) {
      gate = document.createElement('div')
      gate.id = 'mt-auth-gate'
      document.body.appendChild(gate)
    }
    gate.className = 'cm-auth'
    gate.innerHTML = innerHtml

    const loginBtn = gate.querySelector('[data-mt-auth-action="login"]')
    if (loginBtn) {
      loginBtn.disabled = !configured()
      if (!configured()) loginBtn.textContent = 'ยังไม่พร้อมเข้าสู่ระบบ'
    }
  }

  // ── Calm Minimal account screen (spec §4.11) ───────────────────────────
  // The avatar opens a sub-screen instead of the floating menu. Same actions
  // (data-mt-auth-action) as the legacy popover.

  function formatWhen(value) {
    const date = new Date(value)
    if (!value || Number.isNaN(date.getTime())) return ''
    const time = date.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
    const day = new Date(date); day.setHours(0, 0, 0, 0)
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const diff = Math.round((today - day) / 86400000)
    if (diff === 0) return `วันนี้ ${time}`
    if (diff === 1) return `เมื่อวาน ${time}`
    return `${date.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })} ${time}`
  }

  // ── One sync status for the whole app ──────────────────────────────────
  // The avatar badge, the home strip, the account screen and the status sheet
  // all read this, so they can never disagree. tone: ok | busy | warn.
  // `strip` marks the states worth a line on the home screen; null = signed out.
  function syncStatus() {
    if (!state.session?.access_token && !state.localAccess) return null
    const saving = state.syncing || state.creatingVault
    if (deviceOffline()) {
      // Never claim "synced" while the device cannot reach the cloud.
      return { key: 'offline', tone: 'warn', glyph: 'wifiOff', tile: 'cloud', strip: true, title: 'ออฟไลน์อยู่',
        detail: state.dirty ? 'ข้อมูลใหม่อยู่ในเครื่องนี้แล้ว จะขึ้น cloud เองเมื่อกลับมาออนไลน์' : 'ดูและจดรายการได้ตามปกติ' }
    }
    if (state.vaultMeta && (state.locked || !state.dataKey)) {
      return { key: 'locked', tone: 'warn', glyph: 'key', tile: 'key', strip: true, title: 'ยังไม่ได้ปลดล็อกข้อมูลบน cloud',
        detail: 'ใส่รหัสกู้ข้อมูลเพื่อซิงก์กับเครื่องนี้', action: 'unlock', actionLabel: 'ใส่รหัส' }
    }
    if (state.conflict?.pausedAt) {
      return { key: 'conflict', tone: 'warn', glyph: 'warn', tile: 'warn', strip: true, title: 'ข้อมูลสองเครื่องไม่ตรงกัน',
        detail: 'หยุดซิงก์ไว้ก่อน ทั้งสองชุดยังอยู่ครบ', action: 'sync', actionLabel: 'เลือกชุด' }
    }
    if (!state.vaultMeta && !state.vaultConfirmedEmpty && !saving) {
      // Not reached the cloud in this run, so say nothing about what it holds.
      return connecting
        ? { key: 'connecting', tone: 'busy', tile: 'cloud', title: 'กำลังเชื่อมต่อ cloud', detail: 'ข้อมูลในเครื่องนี้ใช้งานได้ตามปกติ' }
        : { key: 'unreachable', tone: 'warn', glyph: 'warn', tile: 'cloud', strip: true, title: 'ยังเชื่อมต่อ cloud ไม่ได้',
          detail: 'ข้อมูลใหม่เก็บในเครื่องนี้ก่อน', action: 'reconnect', actionLabel: 'ลองใหม่' }
    }
    if (saving) return { key: 'saving', tone: 'busy', tile: 'cloud', title: 'กำลังซิงก์', detail: 'เข้ารหัสในเครื่องก่อนส่ง' }
    if (!state.vaultMeta) return { key: 'empty', tone: 'busy', tile: 'cloud', title: 'ยังไม่มีข้อมูลบน cloud', detail: 'บันทึกให้เองเมื่อเพิ่มรายการแรก' }
    if (state.dirty && state.retryCount > 0) {
      const soon = !state.retryAt || state.retryAt - Date.now() < 60000
      // One failed try is often a passing glitch: badge now, home strip from the second.
      return { key: 'error', tone: 'warn', glyph: 'warn', tile: 'warn', strip: state.retryCount > 1, title: 'ซิงก์ไม่สำเร็จ',
        detail: `ข้อมูลอยู่ครบในเครื่องนี้ จะลองใหม่เอง${soon ? '' : formatWhen(state.retryAt)}`, action: 'sync', actionLabel: 'ลองใหม่' }
    }
    if (state.dirty) return { key: 'pending', tone: 'busy', tile: 'cloud', title: 'มีข้อมูลที่ยังไม่ขึ้น cloud', detail: 'แอปจะส่งขึ้นให้เอง', action: 'sync', actionLabel: 'ส่งตอนนี้' }
    const when = formatWhen(lastSyncedAt())
    return { key: 'ok', tone: 'ok', tile: 'cloudok', title: 'ซิงก์แล้ว', detail: `${when ? `${when} · ` : ''}เข้ารหัสในเครื่องก่อนส่ง`, action: 'sync', actionLabel: 'ซิงก์ตอนนี้' }
  }

  const statusTitleHtml = st => st.tone === 'busy' && ['saving', 'connecting'].includes(st.key) ? `<span class="cm-shiny">${esc(st.title)}</span>` : esc(st.title)

  function accountScreenBody() {
    const I = root.MTIcons
    const email = state.user?.email || storageLoad().email || 'Google'
    const recoverySaved = Boolean(readDeviceRecoveryKey())
    const row = (lead, title, sub, extra = '') => `${lead}<div class="cm-row-main"><div class="cm-row-title">${esc(title)}</div>${sub ? `<div class="cm-row-sub">${esc(sub)}</div>` : ''}</div>${extra}`
    const chev = `<span class="cm-chev">${I.glyph('chevR', 18)}</span>`
    const st = syncStatus()
    return `
      <div class="cm-card"><div class="cm-row">${row(`<span class="acct-calm-avatar" aria-hidden="true">${esc(accountInitial(email))}</span>`, email, 'เข้าสู่ระบบด้วย Google')}</div></div>
      ${st ? `<div class="cm-card"><button type="button" class="cm-row sync-row is-${st.tone}" data-mt-auth-action="open-sync">${I.tile(st.tile)}<div class="cm-row-main" role="status"><div class="cm-row-title">${statusTitleHtml(st)}</div><div class="cm-row-sub">${esc(st.detail)}</div></div>${chev}</button></div>` : ''}
      <div class="cm-card"><button type="button" class="cm-row" data-mt-auth-action="show-recovery-key">${row(I.tile('key'), 'รหัสกู้ข้อมูล', recoverySaved ? 'ดูและคัดลอกรหัสของเครื่องนี้' : 'ยังไม่มีรหัสบนเครื่องนี้', chev)}</button></div>
      <div class="acct-calm-foot">
        <button type="button" class="cm-btn ghost" data-mt-auth-action="confirm-sign-out">ออกจากระบบ</button>
        <button type="button" class="cm-btn text danger" data-mt-auth-action="delete-account">ลบบัญชีถาวร</button>
      </div>`
  }

  function showAccountScreen() {
    const I = root.MTIcons
    root.App.openSubScreen(`<div class="sub-header cm-subhead"><button class="btn-icon" type="button" onclick="App.closeSubScreen()" aria-label="กลับ">${I.glyph('chevL', 22)}</button><h2>บัญชีและการกู้ข้อมูล</h2></div><div class="sub-scroll acct-calm">${accountScreenBody()}</div>`)
  }

  function syncSheetBody() {
    const I = root.MTIcons
    const st = syncStatus()
    if (!st) return ''
    const exported = typeof S !== 'undefined' ? S?.settings?.storageMeta?.lastExportedAt : ''
    const facts = [
      ['ซิงก์ล่าสุด', formatWhen(lastSyncedAt()) || 'ยังไม่เคย'],
      ['รอส่งขึ้น cloud', state.dirty ? 'มีข้อมูลใหม่' : 'ไม่มี'],
      ['ไฟล์สำรองล่าสุด', formatWhen(exported) || 'ยังไม่เคย'],
    ]
    const main = st.action
      ? `<button type="button" class="cm-btn" data-mt-auth-action="${st.action}">${esc(st.actionLabel)}</button>`
      : `<button type="button" class="cm-btn" disabled>${st.key === 'offline' ? 'รออินเทอร์เน็ต' : esc(st.title)}</button>`
    return `<div class="sync-sheet-hero" role="status">${I.tile(st.tile, { size: 'lg' })}<b>${statusTitleHtml(st)}</b><p>${esc(st.detail)}</p></div>
      <dl class="cm-card sync-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <div class="sync-sheet-actions">${main}<button type="button" class="cm-btn text" data-mt-auth-action="export-backup">บันทึกไฟล์สำรอง</button></div>`
  }

  function openSyncSheet() {
    if (syncStatus()) root.App?.openActionSheet?.({ title: 'สถานะข้อมูล', bodyHtml: `<div class="sync-sheet">${syncSheetBody()}</div>` })
  }

  function closeSyncSheet() {
    document.querySelector?.('#mt-action-sheet .sync-sheet')?.closest('#mt-action-sheet')?.remove()
  }

  // The avatar carries the status as a badge: a plain dot when all is well, a
  // glyph when not, and always in words for VoiceOver.
  function accountMenuHtml() {
    const email = state.user?.email || storageLoad().email || 'Google'
    const st = syncStatus()
    const badge = st ? `<i class="sync-badge is-${st.tone}" aria-hidden="true">${st.glyph ? root.MTIcons?.glyph(st.glyph, 12) || '' : ''}</i>` : ''
    return `<button class="mt-account-button acct-calm-button" type="button" aria-label="บัญชีและตั้งค่า${st ? ` · ${esc(st.title)}` : ''}" data-mt-auth-action="open-settings"><span>${esc(accountInitial(email))}</span>${badge}</button>`
  }

  // First row of the settings page: who is signed in and how the data is.
  function accountCardHtml() {
    const email = state.user?.email || storageLoad().email || 'Google'
    const st = syncStatus()
    return `<button type="button" class="cm-row more-row acct-card" data-mt-auth-action="open-account" data-keywords="account recovery key sync บัญชี กู้ข้อมูล ซิงก์ ออกจากระบบ ลบบัญชี รหัสกู้ข้อมูล"><span class="acct-calm-avatar" aria-hidden="true">${esc(accountInitial(email))}</span><span class="cm-row-main"><span class="cm-row-title">${esc(email)}</span><span class="cm-row-sub">บัญชีและการกู้ข้อมูล${st ? ` · <b class="acct-card-sync is-${st.tone}">${esc(st.title)}</b>` : ''}</span></span><span class="cm-chev">${root.MTIcons?.glyph('chevR', 18) || ''}</span></button>`
  }

  // One line under the home header, only while something needs knowing.
  function syncStripHtml() {
    const st = syncStatus()
    if (!st?.strip) return ''
    const I = root.MTIcons
    return `<button type="button" class="cm-banner sync-strip" data-mt-auth-action="open-sync">${I.glyph(st.glyph, 20)}<span>${esc(st.title)} · ${esc(st.detail)}</span>${I.glyph('chevR', 18)}</button>`
  }

  // Redraws only what changed, so a save in the background never disturbs a tap.
  function setHtml(el, html) {
    if (!el || el._mtSyncHtml === html) return
    // Keep keyboard and VoiceOver focus on the same control across the swap.
    const action = el.contains?.(document.activeElement) ? document.activeElement?.dataset?.mtAuthAction : ''
    el.innerHTML = html
    el._mtSyncHtml = html
    if (action) (el.querySelector(`[data-mt-auth-action="${action}"]`) || el.querySelector('button:not([disabled])'))?.focus?.({ preventScroll: true })
  }

  function refreshSyncStatus() {
    try {
      setHtml(document.querySelector?.('#sub-screen .acct-calm'), accountScreenBody())
      setHtml(document.querySelector?.('#mt-action-sheet .sync-sheet'), syncSheetBody())
      setHtml(document.getElementById('mt-sync-strip'), syncStripHtml())
      document.querySelectorAll?.('.mt-account-slot').forEach(slot => setHtml(slot, accountMenuHtml()))
      setHtml(document.querySelector?.('.mt-account-card'), accountCardHtml())
    } catch (error) { console.warn('[MTAuthSync] status refresh failed', error?.message || error) }
  }

  async function promptUnlock() {
    const savedKey = readDeviceRecoveryKey()
    const recoveryKey = savedKey || await askText({ title: 'กรอกรหัสกู้ข้อมูล', body: 'รหัสที่ได้ตอนเปิดการสำรองข้อมูลบน cloud', label: 'รหัสกู้ข้อมูล', confirmLabel: 'กู้ข้อมูล', icon: 'key' })
    if (!recoveryKey) return
    try {
      if (state.vaultMeta) await unlockVault(recoveryKey)
      else await ensureFirstRunBackup()
    } catch (error) {
      toastSafe(`กู้ข้อมูลไม่สำเร็จ: ${error.message}`, 'error')
    }
  }

  // ── Calm Minimal recovery key (spec §4.11) ─────────────────────────────
  // Same ids (#mt-recovery-key-sheet) and data-mt-auth-action hooks as the
  // legacy sheets. The shown key lives in this closure, never in a data attribute.
  let calmRecoveryKey = ''
  const RECOVERY_STEPS = [
    ['download', 'ดาวน์โหลดข้อมูลที่เข้ารหัส'],
    ['decrypt', 'ถอดรหัสและตรวจความครบถ้วน'],
    ['backup', 'สำรองข้อมูลในเครื่องไว้ก่อน'],
    ['apply', 'นำข้อมูลเข้าเครื่องนี้'],
  ]

  function calmRecoveryLayer(inner, { full = false, dismiss = false, label = 'mt-recovery-key-title' } = {}) {
    document.getElementById('mt-recovery-key-sheet')?.remove()
    const el = document.createElement('div')
    el.id = 'mt-recovery-key-sheet'
    el.className = `cm-rk-layer ${full ? 'is-full' : 'is-sheet'}`
    el.innerHTML = full
      ? `<div class="cm-rk-screen" role="dialog" aria-modal="true" aria-labelledby="${label}">${inner}</div>`
      : `<div class="cm-rk-backdrop"${dismiss ? ' data-mt-auth-action="close-recovery-key"' : ''} aria-hidden="true"></div><div class="cm-rk-sheet" role="dialog" aria-modal="true" aria-labelledby="${label}"><div class="cm-rk-grab" aria-hidden="true"></div>${inner}</div>`
    document.body.appendChild(el)
    return el
  }

  function recoveryGridHtml(key, masked) {
    const groups = String(key || '').split('-')
    return `<div class="cm-rk-grid${masked ? ' is-masked' : ''}" role="group" aria-label="${masked ? 'รหัสกู้ข้อมูล (ซ่อนอยู่)' : 'รหัสกู้ข้อมูล'}">${groups.map(g => `<span>${masked ? '••••' : esc(g)}</span>`).join('')}</div>`
  }

  function showRecoveryKeyCalm(recoveryKey, { mode = 'first', revealed = false } = {}) {
    const I = root.MTIcons
    calmRecoveryKey = recoveryKey
    if (mode === 'first') {
      calmRecoveryLayer(`
        <h2 class="cm-rk-title is-center" id="mt-recovery-key-title">เก็บรหัสนี้ไว้ในที่ปลอดภัย</h2>
        <p class="cm-rk-sub is-center">ใช้ดึงข้อมูลกลับเมื่อเปลี่ยนเครื่องหรือล้างเบราว์เซอร์ แอปไม่เก็บรหัสนี้บน server</p>
        ${recoveryGridHtml(recoveryKey, false)}
        <button class="cm-btn ghost cm-rk-copy" type="button" data-mt-auth-action="copy-recovery-key">${I.glyph('copy', 20)}คัดลอกรหัส</button>
        <label class="cm-rk-check"><input type="checkbox" id="mt-rk-ack" onchange="document.getElementById('mt-rk-done').disabled=!this.checked"><span>ฉันจดหรือบันทึกรหัสนี้แล้ว</span></label>
        <button class="cm-btn" type="button" id="mt-rk-done" data-mt-auth-action="close-recovery-key" disabled>เสร็จสิ้น</button>`)
      return
    }
    calmRecoveryLayer(`
      <div class="cm-rk-head"><h2 class="cm-rk-title" id="mt-recovery-key-title">รหัสกู้ข้อมูล</h2><button class="btn-icon" type="button" data-mt-auth-action="close-recovery-key" aria-label="ปิด">${I.glyph('x', 20)}</button></div>
      <p class="cm-rk-sub">ใช้รหัสนี้ดึงข้อมูลกลับบนเครื่องใหม่</p>
      ${recoveryGridHtml(recoveryKey, !revealed)}
      ${revealed
        ? `<div class="cm-rk-pair"><button class="cm-btn ghost" type="button" data-mt-auth-action="hide-recovery-key">${I.glyph('eyeOff', 20)}ซ่อน</button><button class="cm-btn cm-rk-copy" type="button" data-mt-auth-action="copy-recovery-key">${I.glyph('copy', 20)}คัดลอก</button></div>`
        : `<button class="cm-btn ghost" type="button" data-mt-auth-action="reveal-recovery-key">${I.glyph('eye', 20)}แตะเพื่อแสดงรหัส</button><p class="cm-rk-note">${I.glyph('lock', 16)}<span>ซ่อนไว้ก่อน กันคนข้าง ๆ เห็น</span></p>`}`, { dismiss: true })
  }

  function cleanKeyChars(value) {
    return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  }

  // Six cells of four; typing moves on, a whole key pasted into any cell fills
  // the rest, and Backspace in an empty cell steps back.
  function bindRecoveryCells(el) {
    const cells = [...el.querySelectorAll('.cm-rk-cell')]
    const submit = el.querySelector('[data-mt-auth-action="enter-recovery-key-submit"]')
    // Any edit clears the wrong-key state; until then the submit stays off.
    const sync = () => {
      el.querySelector('.cm-rk-grid')?.classList.remove('is-error')
      el.querySelector('.cm-rk-error')?.remove()
      if (submit) submit.disabled = !cells.every(c => c.value.length === 4)
    }
    const fill = (start, text) => {
      const chars = cleanKeyChars(text)
      let i = start
      for (let pos = 0; pos < chars.length && i < cells.length; pos += 4, i++) cells[i].value = chars.slice(pos, pos + 4)
      const next = cells[Math.min(i, cells.length - 1)]
      next.focus(); next.select?.()
      sync()
    }
    cells.forEach((cell, index) => {
      cell.addEventListener('input', () => {
        const chars = cleanKeyChars(cell.value)
        if (chars.length > 4) return fill(index, chars)
        cell.value = chars
        if (chars.length === 4 && cells[index + 1]) { cells[index + 1].focus(); cells[index + 1].select?.() }
        sync()
      })
      cell.addEventListener('paste', event => {
        const text = event.clipboardData?.getData?.('text') || ''
        if (cleanKeyChars(text).length <= 4) return
        event.preventDefault()
        fill(index, text)
      })
      cell.addEventListener('keydown', event => {
        if (event.key === 'Backspace' && !cell.value && cells[index - 1]) { event.preventDefault(); cells[index - 1].focus() }
        if (event.key === 'Enter' && submit && !submit.disabled) { event.preventDefault(); submit.click() }
      })
    })
    el._mtFillRecovery = fill
  }

  function showRecoveryEntryCalm({ mode = 'locked', error = false, groups = [] } = {}) {
    const I = root.MTIcons
    const filled = groups.length === 6 && groups.every(g => g.length === 4)
    const cells = Array.from({ length: 6 }, (_, i) => `<input class="cm-rk-cell" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="XXXX" aria-label="ช่องที่ ${i + 1} จาก 6" value="${esc(groups[i] || '')}">`).join('')
    const el = calmRecoveryLayer(`
      ${mode === 'manual' ? `<div class="cm-rk-top"><button class="btn-icon" type="button" data-mt-auth-action="close-recovery-key" aria-label="ปิด">${I.glyph('x', 22)}</button></div>` : ''}
      <div class="cm-rk-hero">${I.tile('cloud', { size: 'xl' })}<h2 class="cm-rk-title" id="mt-recovery-key-title">${mode === 'manual' ? 'กรอกรหัสกู้ข้อมูล' : 'พบข้อมูลของคุณบน Cloud'}</h2><p class="cm-rk-sub">ใส่รหัสกู้ข้อมูลที่จดไว้ตอนเข้าสู่ระบบครั้งแรก</p></div>
      <div class="cm-rk-grid is-input${error ? ' is-error' : ''}" role="group" aria-label="รหัสกู้ข้อมูล 6 ช่อง">${cells}</div>
      ${error ? '<p class="cm-rk-error" role="alert">รหัสไม่ตรงกับข้อมูลบน cloud ลองดูตัวที่คล้ายกัน เช่น 8 กับ B</p>' : ''}
      <button class="cm-btn ghost cm-rk-paste" type="button" data-mt-auth-action="paste-recovery-key">${I.glyph('copy', 18)}วางรหัส</button>
      <div class="cm-rk-foot">
        <button class="cm-btn" type="button" data-mt-auth-action="enter-recovery-key-submit"${filled && !error ? '' : ' disabled'}>ดึงข้อมูลกลับมา</button>
        ${mode === 'locked' ? '<button class="cm-btn text" type="button" data-mt-auth-action="recovery-no-key">ไม่มีรหัส</button>' : ''}
      </div>`, { full: true })
    el.dataset.mode = mode
    bindRecoveryCells(el)
    setTimeout(() => { const first = [...el.querySelectorAll('.cm-rk-cell')].find(c => c.value.length < 4); first?.focus?.() }, 50)
  }

  function showRecoveryProgressCalm(active) {
    const I = root.MTIcons
    const at = RECOVERY_STEPS.findIndex(([name]) => name === active)
    const list = RECOVERY_STEPS.map(([name, label], i) => {
      const cls = i < at ? 'is-done' : i === at ? 'is-active' : ''
      const mark = i < at ? I.glyph('check', 18) : i === at ? '<span class="cm-rk-spin" aria-hidden="true"></span>' : '<i aria-hidden="true"></i>'
      return `<li class="${cls}">${mark}<span>${label}</span></li>`
    }).join('')
    const existing = document.querySelector?.('#mt-recovery-key-sheet .cm-rk-steps')
    if (existing) { existing.innerHTML = list; return }
    calmRecoveryLayer(`<div class="cm-rk-hero is-middle" role="status">${I.tile('cloud', { size: 'xl' })}<h2 class="cm-rk-title" id="mt-recovery-key-title">กำลังดึงข้อมูลกลับมา</h2><ol class="cm-rk-steps">${list}</ol></div>`, { full: true })
  }

  function showRecoveryDoneCalm(payload) {
    const I = root.MTIcons
    const count = value => Array.isArray(value) ? value.length.toLocaleString('th-TH') : '0'
    const when = formatWhen(state.vaultMeta?.updated_at)
    const rows = [['กระเป๋าเงิน', count(payload?.wallets)], ['รายการ', count(payload?.transactions)]]
    if (when) rows.push(['บันทึกล่าสุด', when])
    calmRecoveryLayer(`
      <div class="cm-rk-hero is-middle">${I.tile('success', { size: 'xl' })}<h2 class="cm-rk-title" id="mt-recovery-key-title">ดึงข้อมูลกลับมาแล้ว</h2><p class="cm-rk-sub">ข้อมูลล่าสุดจาก cloud อยู่ในเครื่องนี้แล้ว</p>
        <div class="cm-card cm-rk-summary">${rows.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div></div>
      <div class="cm-rk-foot"><button class="cm-btn" type="button" data-mt-auth-action="close-recovery-key">เข้าแอป</button></div>`, { full: true })
  }

  function isWrongRecoveryKey(err) {
    return err?.name === 'OperationError' || String(err?.message || '').toLowerCase().includes('operation')
  }

  async function submitRecoveryEntryCalm() {
    const el = document.getElementById('mt-recovery-key-sheet')
    const cells = [...(el?.querySelectorAll?.('.cm-rk-cell') || [])]
    const groups = cells.map(c => cleanKeyChars(c.value))
    if (groups.length !== 6 || groups.some(g => g.length !== 4)) return
    const mode = el?.dataset?.mode || 'locked'
    const key = groups.join('-')
    showRecoveryProgressCalm('download')
    try {
      const payload = await unlockVault(key, { silent: true, onStep: showRecoveryProgressCalm })
      saveDeviceRecoveryKey(key)
      showRecoveryDoneCalm(payload)
    } catch (err) {
      if (isWrongRecoveryKey(err)) return showRecoveryEntryCalm({ mode, error: true, groups })
      showRecoveryEntryCalm({ mode, groups })
      toastSafe(`กู้ข้อมูลไม่สำเร็จ: ${err.message}`, 'error')
    }
  }

  async function pasteRecoveryKeyCalm() {
    const el = document.getElementById('mt-recovery-key-sheet')
    try {
      const text = await navigator.clipboard?.readText?.()
      if (!cleanKeyChars(text)) throw new Error('empty')
      el?._mtFillRecovery?.(0, text)
    } catch (_) {
      toastSafe('วางอัตโนมัติไม่ได้ ให้กดค้างที่ช่องแรกแล้วเลือกวาง', 'warn')
      el?.querySelector?.('.cm-rk-cell')?.focus?.()
    }
  }

  function showRecoveryKeySheet(recoveryKey, { mode = 'first' } = {}) {
    return showRecoveryKeyCalm(recoveryKey, { mode })
  }

  function showSavedRecoveryKeySheet() {
    const key = readDeviceRecoveryKey()
    if (key) {
      showRecoveryKeySheet(key, { mode: 'view' })
      return
    }
    return showRecoveryEntryCalm({ mode: 'manual' })
  }

  async function copyRecoveryKeyFromSheet() {
    const calmCopy = document.querySelector?.('#mt-recovery-key-sheet .cm-rk-copy')
    const key = (calmCopy ? calmRecoveryKey : '') || document.getElementById('mt-recovery-key-code')?.textContent?.trim() || ''
    if (!key) return
    try {
      await navigator.clipboard?.writeText?.(key)
      if (calmCopy) calmCopy.innerHTML = `${root.MTIcons.glyph('check', 20)}คัดลอกแล้ว`
      else toastSafe('คัดลอกรหัสแล้ว', 'success')
    } catch (_) {
      toastSafe('คัดลอกอัตโนมัติไม่ได้ ให้กดค้างเพื่อคัดลอกรหัส', 'warn')
    }
  }

  function resetVaultAndStartFresh() {
    document.getElementById('mt-demo-vault-warning')?.remove()
    document.getElementById('mt-recovery-key-sheet')?.remove()
    calmRecoveryKey = ''
    // Also clear any stale device recovery key so it doesn't interfere next time
    clearDeviceRecoveryKey()
    deleteVault()
      .then(() => {
        // Write empty collections (not just remove them) so the sample data in
        // DEFAULT_* does not come back on the next boot, and record that the
        // cloud is known to be empty so the first real entry creates a new vault.
        writeEmptyLocalData()
        state.vaultConfirmedEmpty = true
        try { sessionStorage.setItem(FLASH_KEY, JSON.stringify({ message: 'ล้าง cloud แล้ว เริ่มเพิ่มข้อมูลจริงได้เลย ระบบจะบันทึกขึ้น cloud ให้เอง', type: 'success' })) } catch (_) {}
        try { location.reload() } catch (_) { render() }
      })
      .catch(err => toastSafe(`ล้าง vault ไม่สำเร็จ: ${err.message}`, 'error'))
  }

  function bindUi() {
    if (state.uiBound) return
    state.uiBound = true
    document.addEventListener('click', event => {
      const action = event.target?.closest?.('[data-mt-auth-action]')?.dataset?.mtAuthAction
      if (!action) {
        if (state.accountMenuOpen && !event.target?.closest?.('.mt-account-menu-wrap')) {
          state.accountMenuOpen = false
          render()
        }
        return
      }
      if (action === 'login') signInWithGoogle().catch(error => toastSafe(`เริ่ม Google login ไม่สำเร็จ: ${error.message}`, 'error'))
      if (action === 'try-demo') {
        // Mirrors App's demo-navigation helper, inlined: auth_sync.js loads and
        // can show this gate before app_v2.js has finished executing.
        try {
          const target = new URL(root.MT_DEMO_MODE ? 'index.html' : 'demo/index.html', location.href)
          location.href = target.href
        } catch (_) {}
      }
      if (action === 'retry-restore') {
        if (state.restoring) return
        state.restoring = true
        state.restoreError = null
        render()
        restoreSession()
          .catch(error => {
            if (!state.restoreError) {  }
            else console.warn('[MTAuthSync] retry restore failed', error.message)
          })
          .finally(() => { state.restoring = false; render() })
      }
      if (action === 'logout') {
        closeAccountMenu()
        confirmSignOut()
      }
      if (action === 'confirm-sign-out') {
        closeAccountMenu()
        confirmSignOut()
      }
      if (action === 'toggle-account-menu') toggleAccountMenu()
      if (action === 'open-settings') root.App?.showPage?.('more')
      if (action === 'open-account') showAccountScreen()
      if (action === 'open-sync') openSyncSheet()
      if (action === 'export-backup') {
        // Straight from the tap: iOS opens the share sheet only then.
        root.App?.exportData?.()
        closeSyncSheet()
      }
      if (action === 'unlock') { closeSyncSheet(); promptUnlock() }
      if (action === 'sync') {
        closeAccountMenu()
        // The conflict dialog opens next; two stacked sheets would hide it.
        if (state.conflict) closeSyncSheet()
        syncNow({ direction: 'push' }).catch(error => {
          toastSafe(syncFailureMessage(error, 'บันทึกข้อมูลล้มเหลว'), error?.code === 'SYNC_CONFLICT_PAUSED' ? 'warn' : 'error')
        })
      }
      if (action === 'reconnect') resumeBackgroundWork({ wake: true })
      if (action === 'show-recovery-key') {
        closeAccountMenu()
        showSavedRecoveryKeySheet()
      }
      if (action === 'copy-recovery-key') copyRecoveryKeyFromSheet()
      if (action === 'close-recovery-key') { calmRecoveryKey = ''; document.getElementById('mt-recovery-key-sheet')?.remove() }
      if (action === 'reveal-recovery-key' || action === 'hide-recovery-key') {
        if (calmRecoveryKey) showRecoveryKeyCalm(calmRecoveryKey, { mode: 'view', revealed: action === 'reveal-recovery-key' })
        // Hyper Text (spec §6.1): revealed groups scramble into place.
        if (action === 'reveal-recovery-key' && root.MTMotion) root.document?.querySelectorAll?.('.cm-rk-grid:not(.is-masked) > span').forEach(el => root.MTMotion.scramble(el, el.textContent))
      }
      if (action === 'paste-recovery-key') pasteRecoveryKeyCalm()
      if (action === 'recovery-no-key') {
        root.App?.askConfirm?.({
          icon: 'warn',
          title: 'ลบข้อมูลบน cloud แล้วเริ่มใหม่?',
          body: 'ข้อมูลเดิมจะถูกลบถาวร ถ้าหารหัสเจอภายหลังก็กู้คืนไม่ได้',
          confirmLabel: 'ลบ',
          danger: true,
        }).then(ok => { if (ok) resetVaultAndStartFresh() })
      }
      if (action === 'close-demo-vault-warning') document.getElementById('mt-demo-vault-warning')?.remove()
      // Covers both: demo vault warning AND vault-locked sheet "start fresh" button
      if (action === 'reset-demo-vault') resetVaultAndStartFresh()
      if (action === 'enter-recovery-key-submit' && document.querySelector?.('#mt-recovery-key-sheet .cm-rk-cell')) {
        submitRecoveryEntryCalm()
        return
      }
      if (action === 'enter-recovery-key-submit') {
        const input = document.getElementById('mt-recovery-key-input')
        const key = (input?.value || '').trim().toUpperCase()
        if (!key) { toastSafe('กรุณากรอกรหัสกู้ข้อมูล', 'warn'); return }
        document.getElementById('mt-recovery-key-sheet')?.remove()
        unlockVault(key)
          .then(() => { saveDeviceRecoveryKey(key); toastSafe('กู้ข้อมูลสำเร็จ', 'success') })
          .catch(err => {
            // OperationError = wrong recovery key (WebCrypto AES-GCM tag mismatch)
            const isWrongKey = err.name === 'OperationError' || (err.message || '').toLowerCase().includes('operation')
            if (isWrongKey) {
              toastSafe('รหัสกู้ข้อมูลไม่ถูกต้อง — กรุณากรอกรหัสที่จดไว้', 'error')
              showVaultLockedSheet()
            } else {
              toastSafe(`กู้ข้อมูลไม่สำเร็จ: ${err.message}`, 'error')
            }
          })
      }
      if (action === 'delete-account') {
        closeAccountMenu()
        showDeleteAccountSheet()
      }
      if (action === 'delete-account-step2') return deleteStep2Calm()
      if (action === 'delete-account-resend-otp') return deleteResendCalm()
      if (action === 'delete-account-confirm-otp') return deleteConfirmCalm()
      if (action === 'delete-account-back') return showDeleteAccountSheet()
      if (action === 'delete-account-cancel') {
        stopDeleteCountdown()
        document.getElementById('mt-delete-account-sheet')?.remove()
      }
    })
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && state.accountMenuOpen) {
        state.accountMenuOpen = false
        render()
      }
    })
  }

  function initAuthSync() {
    if (!initPromise) initPromise = initializeAuthSync()
    return initPromise
  }

  async function initializeAuthSync() {
    bindUi()
    showPendingFlash()
    window.addEventListener('online', () => {
      refreshSyncStatus()
      resumeBackgroundWork({ wake: true })
    }, { passive: true })
    window.addEventListener('offline', refreshSyncStatus, { passive: true })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') resumeBackgroundWork({ wake: true })
    }, { passive: true })
    window.addEventListener('pageshow', () => {
      setTimeout(() => resumeBackgroundWork({ wake: true }), 1500)
    }, { passive: true })
    if (!configured()) { renderAuthGate(); return state }
    // Show "กำลังเชื่อมต่อ..." while restoring so the full login gate
    // doesn't flash in the user's face on every app open.
    state.restoring = true
    state.restoreError = null
    renderAuthGate()
    try { await restoreSession() } catch (error) {
      if (state.restoreError) {
        // Network / transient — show retry UI (not a hard "sign in" prompt)
        console.warn('[MTAuthSync] session restore failed (network?)', error.message)
      } else {
        // Token was explicitly rejected — treat as signed-out. The Calm gate
        // shows "session expired" itself, so only the legacy gate needs a toast.
      }
    } finally {
      state.restoring = false
      render()
    }
    return state
  }

  const api = {
    createVaultFromLocalData,
    accountMenuHtml,
    accountCardHtml,
    syncStatus,
    syncStripHtml,
    openSyncSheet,
    ensureFirstRunBackup,
    ensureFreshSession,
    initAuthSync,
    isGoogleSession,
    confirmSignOut,
    lockResetOwner,
    startLockReset,
    debugSnapshot,
    markDirty,
    pullRemoteVault,
    pushEncryptedVault,
    renderGate: renderAuthGate,
    signInWithGoogle,
    signOut,
    showAccountScreen,
    showDemoVaultWarning,
    showRecoveryKeySheet,
    showSavedRecoveryKeySheet,
    showVaultLockedSheet,
    state,
    syncNow,
    toggleAccountMenu,
    unlockVault,
  }

  root.MTAuthSync = api
  try { setTimeout(renderAuthGate, 0) } catch (_) {}
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof globalThis !== 'undefined' ? globalThis : window)
