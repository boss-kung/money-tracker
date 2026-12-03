/* ============================================================
   Money Tracker Notifications
   Native Web Push (VAPID) + Supabase Edge Functions
   ============================================================ */
;(function(){
  'use strict'

  const INSTALL_KEY = 'mt_notification_install_id'
  const PUSH_SUB_KEY = 'mt_notification_push_sub'
  const LAST_SYNC_KEY = 'mt_notification_last_snapshot_sync'
  const LAST_RULES_SYNC_KEY = 'mt_notification_last_rules_sync'
  const LAST_RULES_HASH_KEY = 'mt_notification_last_rules_hash'
  const RULES_SYNC_TTL_MS = 6 * 60 * 60 * 1000
  const BOOT_SYNC_DELAY_MS = 6000
  const BACKGROUND_FETCH_TIMEOUT_MS = 3000
  const MANUAL_FETCH_TIMEOUT_MS = 10000
  let backgroundSyncTimer = null
  let backgroundSyncInFlight = false
  let notificationScopeGeneration = 0
  let activationInFlight = null
  const SafeRender = globalThis.MTSafeRender || (typeof require === 'function' ? require('./safe_render.js') : null)
  const esc = SafeRender.escapeHtml
  const jsArg = SafeRender.jsArg

  function notify(message, type = 'info') {
    try { toast(message, type) } catch (_) { console.log(message) }
  }

  function bootMark(name, extra = {}) {
    try { window.MTBoot?.mark?.(`notifications.${name}`, extra) } catch (_) {}
  }

  function isDisabledByDebugFlag() {
    return window.MT_DEBUG_FLAGS?.noNotifications === true
  }

  function runWhenIdle(callback, timeout = 3000) {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(callback, { timeout })
      return
    }
    setTimeout(callback, Math.min(timeout, 1200))
  }

  function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
    if (value && typeof value === 'object') {
      return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
    }
    return JSON.stringify(value)
  }

  function simpleHash(value) {
    const input = stableStringify(value)
    let hash = 5381
    for (let i = 0; i < input.length; i++) hash = ((hash << 5) + hash) ^ input.charCodeAt(i)
    return String(hash >>> 0)
  }

  function defaultPrefs() {
    return {
      enabled: false,
      daily_expense_enabled: false,
      daily_expense_time: '20:30',
      upcoming_bill_enabled: false,
      credit_card_due_enabled: false,
      budget_alert_enabled: false,
      recurring_enabled: false,
      backup_reminder_enabled: false,
      monthly_summary_enabled: false,
      hide_amounts_in_notification: Boolean(S.settings?.hideMoney),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Bangkok',
      customRules: [],
      seededDefaultRuleV1: false,
      routedByTriggerV1: false,
    }
  }

  function defaultRouteForTrigger(triggerType) {
    return {
      no_transaction_today: 'addTx',
      upcoming_bill_due: 'upcomingBills',
      credit_card_due: 'creditCards',
      budget_over: 'budgets',
      recurring_due_today: 'recurring',
      privilege_expiry: 'privileges',
      backup_stale: 'more',
      no_tx_streak: 'addTx',
    }[triggerType] || 'dashboard'
  }

  function validTriggerType(triggerType) {
    return [
      'daily_time',
      'weekly_time',
      'one_time',
      'no_transaction_today',
      'upcoming_bill_due',
      'credit_card_due',
      'backup_stale',
      'monthly_time',
      'weekday_only_time',
      'no_tx_streak',
      'budget_over',
      'recurring_due_today',
      'privilege_expiry',
    ].includes(triggerType) ? triggerType : ''
  }

  function isSpecificNotificationTrigger(triggerType) {
    return Boolean(defaultRouteForTrigger(triggerType) && defaultRouteForTrigger(triggerType) !== 'dashboard')
  }

  function triggerDisplayName(triggerType) {
    return {
      daily_time: 'ทุกวัน',
      weekly_time: 'ทุกสัปดาห์',
      one_time: 'ครั้งเดียว',
      no_transaction_today: 'วันนี้ยังไม่มีรายการ',
      upcoming_bill_due: 'บิลใกล้ครบกำหนด',
      credit_card_due: 'บัตรเครดิตใกล้ครบกำหนด',
      backup_stale: 'ไม่ได้ backup นานเกินกำหนด',
      monthly_time: 'ทุกเดือน',
      weekday_only_time: 'จันทร์-ศุกร์ เท่านั้น',
      no_tx_streak: 'ไม่มีรายการติดต่อกัน X วัน',
      budget_over: 'งบหมวดหมู่ถึง X%',
      recurring_due_today: 'รายการประจำถึงกำหนดวันนี้',
      privilege_expiry: 'สิทธิพิเศษใกล้หมดอายุ',
    }[triggerType] || triggerType || 'ไม่ระบุ'
  }

  function suggestedSpecificTriggerFromText(title = '', body = '') {
    const text = `${title} ${body}`.toLowerCase()
    if (/งบประมาณ|เกินงบ|budget/.test(text)) return 'budget_over'
    if (/สิทธิพิเศษ|voucher|privilege|คูปอง/.test(text)) return 'privilege_expiry'
    if (/รายการประจำ|recurring/.test(text)) return 'recurring_due_today'
    if (/บัตรเครดิต|credit card|creditcard/.test(text)) return 'credit_card_due'
    if (/บิล|รายการรอจ่าย|ครบกำหนด|upcoming bill/.test(text)) return 'upcoming_bill_due'
    return ''
  }

  function shouldUseTriggerDefaultRoute(route, triggerType = '') {
    if (!route) return true
    if (route === 'dashboard' || route === 'more') return defaultRouteForTrigger(triggerType) !== 'dashboard'
    return route === defaultRouteForTrigger(triggerType)
  }

  function applyTriggerDefaultRoute(rule = {}) {
    const normalized = normalizeCustomRule(rule)
    const route = defaultRouteForTrigger(normalized.triggerType)
    return route !== 'dashboard' && shouldUseTriggerDefaultRoute(normalized.route, normalized.triggerType)
      ? { ...normalized, route }
      : normalized
  }

  function defaultDailyExpenseRule() {
    return normalizeCustomRule({
      id: 'default_daily_expense_2030',
      enabled: true,
      title: 'อย่าลืมจดรายจ่ายวันนี้',
      body: 'ใช้เวลาแป๊บเดียว แล้วรายงานเดือนนี้จะแม่นขึ้น',
      route: 'addTx',
      actionLabel: 'เพิ่มรายการ',
      triggerType: 'daily_time',
      triggerConfig: { time: '20:30' },
    })
  }

  function ensureSettings() {
    S.settings ||= {}
    S.settings.notifications ||= {}
    S.settings.notifications = { ...defaultPrefs(), ...S.settings.notifications }
    if (!Array.isArray(S.settings.notifications.customRules)) S.settings.notifications.customRules = []
    if (!S.settings.notifications.seededDefaultRuleV1) {
      if (!S.settings.notifications.customRules.length) {
        S.settings.notifications.customRules = [defaultDailyExpenseRule()]
      }
      S.settings.notifications.seededDefaultRuleV1 = true
      try { persist() } catch (_) {}
    }
    if (!S.settings.notifications.routedByTriggerV1) {
      S.settings.notifications.customRules = S.settings.notifications.customRules.map(rule => {
        const normalized = applyTriggerDefaultRoute(rule)
        const routeChanged = String(rule?.route || '') !== normalized.route
        return routeChanged ? { ...normalized, updatedAt: new Date().toISOString() } : normalized
      })
      S.settings.notifications.routedByTriggerV1 = true
      try { persist() } catch (_) {}
    }
    return S.settings.notifications
  }

  function getInstallId() {
    try {
      let id = localStorage.getItem(INSTALL_KEY)
      if (!id) {
        id = `mt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
        localStorage.setItem(INSTALL_KEY, id)
      }
      return id
    } catch (_) {
      return `mt_session_${Date.now().toString(36)}`
    }
  }

  function getConfig() {
    const supabaseUrl = String(window.MT_SUPABASE_URL || '').replace(/\/+$/, '')
    return {
      supabaseUrl,
      supabaseAnonKey: String(window.MT_SUPABASE_ANON_KEY || ''),
      functionsUrl: supabaseUrl ? `${supabaseUrl}/functions/v1` : '',
      vapidKey: String(window.MT_FCM_VAPID_KEY || ''),
    }
  }

  function isConfigured() {
    const cfg = getConfig()
    return Boolean(cfg.functionsUrl && cfg.supabaseAnonKey && cfg.vapidKey)
  }

  function captureNotificationScope() {
    const auth = window.MTAuthSync?.state
    if (!auth?.user?.id || !auth?.session?.access_token) return null
    const userId = String(auth.user.id)
    const installId = getInstallId()
    return { userId, installId, accessToken: auth.session.access_token, key: `${userId}:${installId}`, generation: notificationScopeGeneration }
  }

  function isCurrentNotificationScope(scope) {
    const current = captureNotificationScope()
    return Boolean(scope && current && scope.key === current.key && (scope.generation === undefined || scope.generation === current.generation))
  }

  function notificationError(message, code, status = 0) {
    return Object.assign(new Error(message), { code, status })
  }

  async function callFunction(name, payload, options = {}) {
    const cfg = getConfig()
    if (!cfg.functionsUrl || !cfg.supabaseAnonKey) throw new Error('Supabase notification config is missing')
    const scope = options.scope || captureNotificationScope()
    if (!scope) throw notificationError('ต้องเข้าสู่ระบบก่อนซิงค์การแจ้งเตือน', 'UNAUTHORIZED', 401)
    if (!isCurrentNotificationScope(scope) || (payload?.installId && payload.installId !== scope.installId)) {
      throw notificationError('บัญชีหรืออุปกรณ์เปลี่ยนแล้ว กรุณาซิงค์ใหม่', 'SCOPE_CHANGED')
    }
    const timeoutMs = Number(options.timeoutMs || BACKGROUND_FETCH_TIMEOUT_MS)
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const started = performance.now()
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
    bootMark(`${name}.start`, { timeoutMs })
    try {
      const response = await fetch(`${cfg.functionsUrl}/${name}`, {
        method: 'POST',
        headers: {
          apikey: cfg.supabaseAnonKey,
          Authorization: `Bearer ${scope.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...payload,
          userId: scope.userId,
        }),
        signal: controller?.signal,
      })
      const data = await response.json().catch(() => ({}))
      if (!isCurrentNotificationScope(scope)) throw notificationError('บัญชีหรืออุปกรณ์เปลี่ยนแล้ว กรุณาซิงค์ใหม่', 'SCOPE_CHANGED')
      if (!response.ok || data.error) {
        const code = data.code || (response.status === 403 && data.error === 'Notification device is not registered' ? 'DEVICE_NOT_REGISTERED' : '')
        throw Object.assign(notificationError(data.error || data.message || `Function ${name} failed (${response.status})`, code, response.status), { functionName: name })
      }
      bootMark(`${name}.done`, { duration: Math.round((performance.now() - started) * 10) / 10 })
      return data
    } catch (err) {
      bootMark(`${name}.error`, { message: err?.name === 'AbortError' ? 'timeout' : (err?.message || String(err || '')), duration: Math.round((performance.now() - started) * 10) / 10 })
      throw err
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  function platform() {
    const ua = navigator.userAgent || ''
    if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
    if (/Android/i.test(ua)) return 'android'
    if (/Mac/i.test(navigator.platform || '')) return 'mac'
    if (/Win/i.test(navigator.platform || '')) return 'windows'
    return 'unknown'
  }

  function browserName() {
    const ua = navigator.userAgent || ''
    if (/Edg\//.test(ua)) return 'edge'
    if (/Firefox\//.test(ua)) return 'firefox'
    if (/Chrome\//.test(ua)) return 'chrome'
    if (/Safari\//.test(ua)) return 'safari'
    return 'unknown'
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
    const rawData = atob(base64)
    return Uint8Array.from([...rawData].map(ch => ch.charCodeAt(0)))
  }

  function notificationsMaySync() {
    if (isDisabledByDebugFlag()) return false
    if (!isConfigured()) return false
    const prefs = S.settings?.notifications
    const permission = typeof Notification !== 'undefined' ? Notification.permission : ''
    return Boolean(prefs?.enabled && permission === 'granted' && captureNotificationScope() && !activationInFlight && navigator.onLine !== false)
  }

  function preferencesPayload(scope) {
    return {
      installId: scope.installId,
      preferences: {
        ...ensureSettings(),
        daily_expense_enabled: false,
        upcoming_bill_enabled: false,
        credit_card_due_enabled: false,
        recurring_enabled: false,
        backup_reminder_enabled: false,
        monthly_summary_enabled: false,
      },
    }
  }

  async function readBrowserSubscription() {
    if (!navigator.serviceWorker || !('PushManager' in window)) return null
    let timer
    try {
      return await Promise.race([
        (async () => {
          const registration = await navigator.serviceWorker.ready
          const subscription = await registration.pushManager.getSubscription()
          return subscription?.toJSON() || null
        })(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(notificationError('ยังเชื่อมต่อระบบแจ้งเตือนในเบราว์เซอร์ไม่ได้ กรุณาลองใหม่', 'SUBSCRIPTION_UNAVAILABLE')), MANUAL_FETCH_TIMEOUT_MS)
        }),
      ])
    } finally { clearTimeout(timer) }
  }

  function devicePayload(scope, subscription, enabled = true) {
    const prefs = ensureSettings()
    return {
      installId: scope.installId,
      pushSubscription: subscription,
      platform: platform(), browser: browserName(),
      timezone: prefs.timezone,
      permission: typeof Notification !== 'undefined' ? Notification.permission : 'default',
      enabled, hideAmounts: Boolean(prefs.hide_amounts_in_notification),
      appVersion: window.MT_APP_VERSION || '', userAgent: navigator.userAgent || '',
    }
  }

  const deviceLifecycle = MTNotificationDeviceLifecycle.create({
    readScope: captureNotificationScope,
    isEnabled: () => S.settings?.notifications?.enabled === true && !activationInFlight,
    readBlockReason: () => isDisabledByDebugFlag() ? 'debug-disabled' : !isConfigured() ? 'not-configured' : navigator.onLine === false ? 'offline' :
      typeof Notification === 'undefined' || Notification.permission !== 'granted' ? 'permission-required' : '',
    readSubscription: readBrowserSubscription,
    registerDevice: async (scope, subscription) => {
      await callFunction('register-notification-device', devicePayload(scope, subscription), { scope, timeoutMs: MANUAL_FETCH_TIMEOUT_MS })
      // Registration seeds defaults. Restore this user's preferences before sending signals.
      await callFunction('update-notification-preferences', preferencesPayload(scope), { scope, timeoutMs: MANUAL_FETCH_TIMEOUT_MS })
      if (isCurrentNotificationScope(scope)) try { localStorage.setItem(PUSH_SUB_KEY, JSON.stringify(subscription)) } catch (_) {}
    },
    onStatus: state => { App.notificationDeviceStatus = state; refreshNotificationSettings() },
  })

  async function requireRegisteredDevice(scope, options = {}) {
    const result = await deviceLifecycle.ensureReady({ ...options, scope })
    if (result.status !== 'ready') {
      const message = result.reason === 'subscription-required' ? 'กรุณาเปิดการแจ้งเตือนอีกครั้งเพื่อลงทะเบียนอุปกรณ์' : 'ยังไม่พร้อมซิงค์การแจ้งเตือน'
      throw notificationError(message, result.reason === 'scope-changed' ? 'SCOPE_CHANGED' : 'NOTIFICATION_SYNC_SKIPPED')
    }
    if (!isCurrentNotificationScope(scope)) throw notificationError('บัญชีหรืออุปกรณ์เปลี่ยนแล้ว กรุณาซิงค์ใหม่', 'SCOPE_CHANGED')
    return result
  }

  async function runRegisteredMutation(name, payload, options = {}) {
    const scope = options.scope || captureNotificationScope()
    await requireRegisteredDevice(scope)
    const run = () => {
      if (!notificationsMaySync()) throw notificationError('ยังไม่พร้อมซิงค์การแจ้งเตือน', 'NOTIFICATION_SYNC_SKIPPED')
      return callFunction(name, payload, { ...options, scope })
    }
    try { return await run() } catch (error) {
      if (error.status !== 403 || error.code !== 'DEVICE_NOT_REGISTERED') {
        if (error.status === 403) deviceLifecycle.block(scope.key, error)
        throw error
      }
      deviceLifecycle.invalidate(scope.key)
      await requireRegisteredDevice(scope)
      try { return await run() } catch (retryError) {
        deviceLifecycle.block(scope.key, retryError)
        throw retryError
      }
    }
  }

  function todayStr() { return MTNotificationSnapshot.bangkokDate() }

  function daysBetween(dateStr, ref = todayStr()) {
    const [y, m, d] = String(dateStr || '').split('-').map(Number)
    const [ry, rm, rd] = String(ref || todayStr()).split('-').map(Number)
    if (!y || !m || !d || !ry || !rm || !rd) return 0
    return Math.round((new Date(y, m - 1, d) - new Date(ry, rm - 1, rd)) / 86400000)
  }

  function buildSnapshot() {
    const started = performance.now()
    const today = todayStr()
    const txs = Array.isArray(S.transactions) ? S.transactions : []
    const txCountTypes = new Set(['expense','income','transfer','cc_payment'])
    let todayTxCount = 0
    let lastTxDate = null
    for (const tx of txs) {
      const date = String(tx?.date || '')
      const posted = typeof App._isPostedTx === 'function' ? App._isPostedTx(tx) : (!tx?.scheduled || date <= today)
      if (!posted) continue
      if (date && date <= today && (!lastTxDate || date > lastTxDate)) lastTxDate = date
      if (date === today && txCountTypes.has(String(tx?.type || ''))) todayTxCount++
    }

    const upcomingBills = MTNotificationSnapshot.buildBillSignals({bills:S.upcomingBills || [],snapshotDate:today})
    const billingStates = (S.wallets || []).filter(w=>w?.type==='credit').map(card=>CreditCardCycles.buildCardBillingState({
      ...App._creditCycleOptions(card,today),isPostedTx:tx=>!tx.date || tx.date<=today
    }))
    const creditDue = MTNotificationSnapshot.buildCreditSignals({billingStates,snapshotDate:today})

    const month = today.slice(0, 7)
    let budgetAlerts = []
    try {
      if (typeof Calc !== 'undefined' && Array.isArray(S.budgets) && S.budgets.length) {
        const progress = Calc.getBudgetProgress(txs, S.budgets, S.categories || { expense: [], income: [] }, month)
        budgetAlerts = (progress || []).map(b => ({
          pct: Math.round(b.pct || 0),
          over: Boolean(b.over),
        })).slice(0, 25)
      }
    } catch (_) {}

    const recurringDue = (S.recurring || [])
      .filter(r => !r.paused && r.nextDueDate && r.nextDueDate <= today)
      .map(() => ({daysLeft:0}))
      .slice(0, 25)

    const privilegesExpiring = (S.privileges || [])
      .filter(p => p.status === 'active' && p.expiryDate)
      .map(p => ({
        daysLeft: daysBetween(p.expiryDate, today),
      }))
      .filter(p => p.daysLeft >= 0 && p.daysLeft <= 30)
      .slice(0, 25)

    const snapshot = {
      installId: getInstallId(),
      snapshotDate: today,
      todayTxCount,
      lastTxDate,
      upcomingBills,
      creditDue,
      budgetAlerts,
      recurringDue,
      privilegesExpiring,
      lastExportedAt: S.settings?.storageMeta?.lastExportedAt || null,
      appVersion: window.MT_APP_VERSION || '',
    }
    bootMark('buildSnapshot.done', { duration: Math.round((performance.now() - started) * 10) / 10, transactions: txs.length })
    return snapshot
  }

  const snapshotQueue = MTNotificationSync.create({
    readScope: () => captureNotificationScope()?.key || '',
    readContext: () => notificationScopeGeneration,
    readSnapshot: buildSnapshot,
    scopedStorage: localStorage,
    canSync: () => notificationsMaySync() && document.visibilityState === 'visible' && navigator.onLine !== false && !!window.MTAuthSync?.state?.user?.id,
    withLock: (key,fn) => navigator.locks?.request ? navigator.locks.request(key,fn) : fn(),
    onStatus: state => { App.notificationSnapshotStatus = state; refreshNotificationSettings() },
    transport: async snapshot => {
      const scope = captureNotificationScope()
      const result = await runRegisteredMutation('sync-notification-snapshot', {
        installId: snapshot.installId,
        snapshotDate: snapshot.snapshotDate,
        todayTxCount: snapshot.todayTxCount,
        lastTxDate: snapshot.lastTxDate,
        upcomingBills: snapshot.upcomingBills,
        creditDue: snapshot.creditDue,
        budgetAlerts: snapshot.budgetAlerts,
        recurringDue: snapshot.recurringDue,
        privilegesExpiring: snapshot.privilegesExpiring,
        lastExportedAt: snapshot.lastExportedAt,
        appVersion: snapshot.appVersion,
        snapshotSchemaVersion: snapshot.snapshotSchemaVersion,
        snapshotRevision: snapshot.snapshotRevision,
      }, {scope, timeoutMs: MANUAL_FETCH_TIMEOUT_MS})
      if(result.accepted && isCurrentNotificationScope(scope))try {localStorage.setItem(`${LAST_SYNC_KEY}:${scope.key}`,String(Date.now()))}catch(_){}
      return result
    },
  })
  async function syncSnapshot({force=false, scope=captureNotificationScope()}={}) {
    if(!notificationsMaySync() || !isCurrentNotificationScope(scope))return false
    const result = await snapshotQueue.flush({force})
    return isCurrentNotificationScope(scope) && result
  }
  getStateCommit()?.addAfterCommit(() => snapshotQueue.markDirty())

  function normalizeCustomRule(raw = {}) {
    const triggerType = [
      'daily_time',
      'weekly_time',
      'one_time',
      'no_transaction_today',
      'upcoming_bill_due',
      'credit_card_due',
      'backup_stale',
      'monthly_time',
      'weekday_only_time',
      'no_tx_streak',
      'budget_over',
      'recurring_due_today',
      'privilege_expiry',
    ].includes(raw.triggerType) ? raw.triggerType : 'daily_time'
    return {
      id: String(raw.id || `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`),
      enabled: raw.enabled !== false,
      title: String(raw.title || '').trim(),
      body: String(raw.body || '').trim(),
      route: String(raw.route || 'dashboard'),
      actionLabel: String(raw.actionLabel || 'เปิดดู').trim(),
      triggerType,
      triggerConfig: {
        time: String(raw.triggerConfig?.time || raw.time || '09:00'),
        date: String(raw.triggerConfig?.date || raw.date || todayStr()),
        weekdays: Array.isArray(raw.triggerConfig?.weekdays) ? raw.triggerConfig.weekdays : ['mon','tue','wed','thu','fri'],
        daysBefore: Number(raw.triggerConfig?.daysBefore ?? raw.daysBefore ?? 1),
        mode: raw.triggerConfig?.mode === 'overdue' ? 'overdue' : 'due',
        staleDays: Number(raw.triggerConfig?.staleDays ?? raw.staleDays ?? 30),
        dayOfMonth: Number(raw.triggerConfig?.dayOfMonth ?? 1),
        streakDays: Number(raw.triggerConfig?.streakDays ?? 3),
        threshold: Number(raw.triggerConfig?.threshold ?? 90),
      },
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || new Date().toISOString(),
    }
  }

  function getCustomRules() {
    const prefs = ensureSettings()
    prefs.customRules = (prefs.customRules || []).map(applyTriggerDefaultRoute)
    return prefs.customRules
  }

  function notificationRuleMinutes(rule) {
    const match = String(rule?.triggerConfig?.time || '09:00').match(/^(\d{2}):(\d{2})$/)
    if (!match) return 9 * 60
    const hour = Number(match[1])
    const minute = Number(match[2])
    if (hour > 23 || minute > 59) return 9 * 60
    return hour * 60 + minute
  }

  function notificationTriggerOrder(triggerType) {
    const order = [
      'daily_time',
      'weekday_only_time',
      'weekly_time',
      'monthly_time',
      'one_time',
      'no_transaction_today',
      'no_tx_streak',
      'budget_over',
      'recurring_due_today',
      'upcoming_bill_due',
      'credit_card_due',
      'privilege_expiry',
      'backup_stale',
    ]
    const idx = order.indexOf(triggerType)
    return idx >= 0 ? idx : order.length
  }

  function sortNotificationRulesForSummary(rules) {
    return [...rules].sort((a, b) => {
      const timeDiff = notificationRuleMinutes(a) - notificationRuleMinutes(b)
      if (timeDiff) return timeDiff
      const typeDiff = notificationTriggerOrder(a.triggerType) - notificationTriggerOrder(b.triggerType)
      if (typeDiff) return typeDiff
      return String(a.title || '').localeCompare(String(b.title || ''), 'th')
    })
  }

  function notificationRuleFormRoot() {
    return document.getElementById('sub-screen') || document
  }

  function formFieldValue(root, id, fallback = '') {
    const field = root?.querySelector?.(`#${id}`)
    return field ? field.value : fallback
  }

  function selectedRuleWeekdays(root) {
    return [...(root?.querySelectorAll?.('input[name="nr-weekday"]:checked') || [])].map(input => input.value)
  }

  function setNotificationRuleFormState(rule) {
    const screen = document.getElementById('sub-screen')
    if (!screen || !rule) return
    screen.dataset.notificationRuleId = rule.id || ''
    screen.dataset.notificationTriggerType = rule.triggerType || 'daily_time'
    screen.dataset.notificationRoute = rule.route || defaultRouteForTrigger(rule.triggerType)
  }

  function resolveFormTriggerType(root, ruleId, existing) {
    const domTrigger = validTriggerType(formFieldValue(root, 'nr-trigger', ''))
    const datasetTrigger = validTriggerType(root?.dataset?.notificationTriggerType || '')
    const draftTrigger = ruleId && S.notificationRuleDraft?.id === ruleId
      ? validTriggerType(S.notificationRuleDraft?.triggerType || '')
      : ''
    const existingTrigger = validTriggerType(existing?.triggerType || '')
    if (isSpecificNotificationTrigger(domTrigger)) return domTrigger
    if (isSpecificNotificationTrigger(datasetTrigger)) return datasetTrigger
    if (isSpecificNotificationTrigger(draftTrigger)) return draftTrigger
    return domTrigger || datasetTrigger || draftTrigger || existingTrigger || 'daily_time'
  }

  function resolveFormRoute(root, triggerType, existing) {
    const domRoute = formFieldValue(root, 'nr-route', '')
    const datasetRoute = root?.dataset?.notificationRoute || ''
    const draftRoute = S.notificationRuleDraft?.route || ''
    let route = domRoute || datasetRoute || draftRoute || existing?.route || defaultRouteForTrigger(triggerType)
    if (shouldUseTriggerDefaultRoute(route, triggerType)) route = defaultRouteForTrigger(triggerType)
    return route || 'dashboard'
  }

  async function syncCustomRules({ force = false, timeoutMs = BACKGROUND_FETCH_TIMEOUT_MS, scope = captureNotificationScope() } = {}) {
    if (!notificationsMaySync() || !isCurrentNotificationScope(scope)) return false
    const rules = getCustomRules()
    const payload = {
      installId: scope.installId,
      rules,
      appVersion: window.MT_APP_VERSION || '',
    }
    const hash = simpleHash(payload)
    const now = Date.now()
    const last = Number(localStorage.getItem(`${LAST_RULES_SYNC_KEY}:${scope.key}`) || 0)
    const lastHash = localStorage.getItem(`${LAST_RULES_HASH_KEY}:${scope.key}`) || ''
    if (!force && hash === lastHash && now - last < RULES_SYNC_TTL_MS) {
      bootMark('syncCustomRules.skipped', { reason: 'unchanged' })
      return true
    }
    const data = await runRegisteredMutation('sync-notification-rules', payload, { scope, timeoutMs })
    if (!isCurrentNotificationScope(scope)) throw notificationError('บัญชีหรืออุปกรณ์เปลี่ยนแล้ว กรุณาซิงค์ใหม่', 'SCOPE_CHANGED')
    try {
      localStorage.setItem(`${LAST_RULES_HASH_KEY}:${scope.key}`, hash)
      localStorage.setItem(`${LAST_RULES_SYNC_KEY}:${scope.key}`, String(now))
    } catch (_) {}
    return data
  }

  function routeLabel(route) {
    return {
      dashboard: 'หน้าหลัก',
      addTx: 'เพิ่มรายการ',
      transactions: 'รายการ',
      wallets: 'กระเป๋า',
      reports: 'รายงาน',
      more: 'เพิ่มเติม',
      upcomingBills: 'รายการรอจ่าย',
      creditCards: 'บัตรเครดิต',
      goals: 'เป้าหมาย',
      recurring: 'รายการประจำ',
      budgets: 'งบประมาณ',
      privileges: 'สิทธิพิเศษ',
    }[route] || 'หน้าหลัก'
  }

  function triggerLabel(rule) {
    const cfg = rule.triggerConfig || {}
    const days = { mon:'จ', tue:'อ', wed:'พ', thu:'พฤ', fri:'ศ', sat:'ส', sun:'อา' }
    if (rule.triggerType === 'daily_time') return `ทุกวัน ${cfg.time || '09:00'}`
    if (rule.triggerType === 'weekly_time') return `ทุกสัปดาห์ ${((cfg.weekdays || []).map(d => days[d] || d).join(', ') || 'ไม่ระบุ')} ${cfg.time || '09:00'}`
    if (rule.triggerType === 'one_time') return `${cfg.date || todayStr()} ${cfg.time || '09:00'}`
    if (rule.triggerType === 'no_transaction_today') return `ถ้าวันนี้ยังไม่มีรายการ เวลา ${cfg.time || '20:30'}`
    if (['credit_card_due','upcoming_bill_due'].includes(rule.triggerType) && cfg.mode === 'overdue') return `เตือนรายการเลยกำหนด เวลา ${cfg.time || '09:00'}`
    if (rule.triggerType === 'upcoming_bill_due') return `บิลครบใน ${Number(cfg.daysBefore ?? 1)} วัน เวลา ${cfg.time || '09:00'}`
    if (rule.triggerType === 'credit_card_due') return `บัตรครบใน ${Number(cfg.daysBefore ?? 1)} วัน เวลา ${cfg.time || '09:00'}`
    if (rule.triggerType === 'backup_stale') return `ไม่ได้ backup ${Number(cfg.staleDays ?? 30)} วัน เวลา ${cfg.time || '09:00'}`
    if (rule.triggerType === 'monthly_time') return `ทุกเดือน วันที่ ${Number(cfg.dayOfMonth ?? 1)} เวลา ${cfg.time || '09:00'}`
    if (rule.triggerType === 'weekday_only_time') return `จ-ศ เวลา ${cfg.time || '09:00'}`
    if (rule.triggerType === 'no_tx_streak') return `ไม่มีรายการ ${Number(cfg.streakDays ?? 3)} วันติด เวลา ${cfg.time || '09:00'}`
    if (rule.triggerType === 'budget_over') return `งบถึง ${Number(cfg.threshold ?? 90)}% เวลา ${cfg.time || '09:00'}`
    if (rule.triggerType === 'recurring_due_today') return `รายการประจำถึงกำหนด เวลา ${cfg.time || '09:00'}`
    if (rule.triggerType === 'privilege_expiry') return `สิทธิพิเศษหมดใน ${Number(cfg.daysBefore ?? 3)} วัน เวลา ${cfg.time || '09:00'}`
    return 'กฎแจ้งเตือน'
  }

  async function enableNotifications() {
    if (activationInFlight) return activationInFlight
    const scope = captureNotificationScope()
    if (!scope) {
      notify('ต้องเข้าสู่ระบบก่อนเปิดการแจ้งเตือน', 'warn')
      return false
    }
    activationInFlight = activateNotificationDevice(scope)
    let enabled
    try { enabled = await activationInFlight } finally { activationInFlight = null }
    if (!enabled || !isCurrentNotificationScope(scope)) return false
    const rulesResult = await syncCustomRules({ force: true, timeoutMs: MANUAL_FETCH_TIMEOUT_MS, scope })
    if (!isCurrentNotificationScope(scope)) return false
    const snapshotResult = await syncSnapshot({ force: true, timeoutMs: MANUAL_FETCH_TIMEOUT_MS, scope })
    if (!isCurrentNotificationScope(scope)) return false
    if (rulesResult === false || snapshotResult === false) notify('เปิดการแจ้งเตือนแล้ว มีข้อมูลรอซิงค์เมื่อพร้อม', 'warn')
    else notify('เปิดการแจ้งเตือนแล้ว', 'success')
    App.renderMore?.()
    return true
  }

  async function activateNotificationDevice(scope) {
    if (location.protocol === 'file:') {
      notify('การแจ้งเตือนต้องเปิดผ่าน http/https หรือ PWA ที่ติดตั้งแล้ว', 'warn')
      return false
    }
    if (!isConfigured()) {
      notify('ยังไม่ได้ตั้งค่า Supabase/VAPID สำหรับ Notification', 'warn')
      return false
    }
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      notify('เบราว์เซอร์นี้ยังไม่รองรับการแจ้งเตือนของ PWA', 'warn')
      return false
    }

    const permission = Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission()
    if (permission !== 'granted') {
      notify('ยังไม่ได้อนุญาตการแจ้งเตือน', 'warn')
      return false
    }
    if (!isCurrentNotificationScope(scope)) return false

    const registration = await navigator.serviceWorker.ready
    const applicationServerKey = urlBase64ToUint8Array(getConfig().vapidKey)
    const existing = await registration.pushManager.getSubscription()
    if (!isCurrentNotificationScope(scope)) return false
    const pushSubscription = existing || await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    })
    const subJson = pushSubscription.toJSON()
    await requireRegisteredDevice(scope, { activation: true })
    if (!isCurrentNotificationScope(scope)) return false
    const prefs = ensureSettings()
    try { localStorage.setItem(PUSH_SUB_KEY, JSON.stringify(subJson)) } catch (_) {}
    prefs.permission = 'granted'
    prefs.enabled = true
    prefs.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Bangkok'
    persist()
    return true
  }

  async function disableNotifications() {
    let scope = captureNotificationScope()
    if (!scope) {
      notify('ต้องเข้าสู่ระบบก่อนปิดการแจ้งเตือนบนเซิร์ฟเวอร์', 'warn')
      return false
    }
    const prefs = ensureSettings()
    const previousEnabled = prefs.enabled === true
    prefs.enabled = false
    notificationScopeGeneration++
    scope = captureNotificationScope()
    const pendingRegistration = deviceLifecycle.reset()
    persist()
    try {
      // A previously dispatched enable must settle before this device is disabled.
      await pendingRegistration?.catch(() => {})
      if (isConfigured()) {
        const sub = await readBrowserSubscription()
        await callFunction('register-notification-device', devicePayload(scope, sub, false), { scope, timeoutMs: MANUAL_FETCH_TIMEOUT_MS })
        await callFunction('update-notification-preferences', preferencesPayload(scope), { scope, timeoutMs: MANUAL_FETCH_TIMEOUT_MS })
      }
    } catch (err) {
      if (!isCurrentNotificationScope(scope)) return false
      // Keep the local switch aligned with the server. Claiming success here
      // would leave a live device row that can still receive push messages.
      ensureSettings().enabled = previousEnabled
      persist()
      notify('ปิดการแจ้งเตือนไม่สำเร็จ: ยังเชื่อมต่อเซิร์ฟเวอร์ไม่ได้', 'error')
      App.renderMore?.()
      return false
    }
    if (!isCurrentNotificationScope(scope)) return false
    notify('ปิดการแจ้งเตือนแล้ว', 'success')
    App.renderMore?.()
    return true
  }

  function statusLabel() {
    const prefs = ensureSettings()
    if (!('Notification' in window)) return 'ไม่รองรับ'
    if (!isConfigured()) return 'รอตั้งค่า'
    if (!prefs.enabled) return 'ปิดอยู่'
    const device = App.notificationDeviceStatus
    if (device?.status === 'error') return 'ยังซิงค์ไม่สำเร็จ'
    if (device?.reason === 'subscription-required') return 'ต้องเปิดแจ้งเตือนอีกครั้ง'
    if (device?.status === 'registering') return 'กำลังลงทะเบียน'
    if (Notification.permission === 'granted') return 'เปิดแล้ว'
    if (Notification.permission === 'denied') return 'ถูกบล็อก'
    return 'ยังไม่เปิด'
  }

  function renderNotificationSettings() {
    const prefs = ensureSettings()
    const customCount = getCustomRules().length
    const syncNote = `${App.notificationSnapshotStatus?.dirty?'มีข้อมูลรอซิงค์':App.notificationSnapshotStatus?.lastSuccess?`ซิงค์ล่าสุด ${esc(new Date(App.notificationSnapshotStatus.lastSuccess).toLocaleString('th-TH'))}`:'ยังไม่มีข้อมูลซิงค์'} · การชำระออฟไลน์จะอัปเดตการเตือนเมื่อซิงค์สำเร็จ`

    // Calm Minimal (docs/UI_DESIGN_SPEC.md §4.8): same actions, cm- rows and 2.5D icons.
    if (document.documentElement?.classList?.contains('ui-v2') && window.MTIcons) {
      const I = window.MTIcons
      return `
      <div class="cm-label more-sec-label"><span>การแจ้งเตือน</span></div>
      <div class="cm-card more-card">
        <div class="cm-row more-row" data-keywords="notification แจ้งเตือน">${I.tile('bell')}<span class="cm-row-main"><span class="cm-row-title">เปิดการแจ้งเตือน</span><span class="cm-row-sub">${esc(statusLabel())}</span></span><button type="button" class="cm-toggle" role="switch" aria-checked="${prefs.enabled ? 'true' : 'false'}" aria-label="เปิดการแจ้งเตือน" onclick="App.toggleNotificationsMaster()"></button></div>
        <button type="button" class="cm-row more-row" onclick="App.openCustomNotificationRulesScreen()">${I.tile('sliders')}<span class="cm-row-main"><span class="cm-row-title">กฎการแจ้งเตือน</span><span class="cm-row-sub">เพิ่มและแก้ไขกฎการแจ้งเตือนของคุณ</span></span><span class="cm-row-value meta">${customCount} กฎ</span><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>
      </div>
      <p class="cm-caption more-data-status">${syncNote}</p>`
    }

    return `
      <div class="sec-title">การแจ้งเตือน</div>
      <p class="form-hint">${syncNote}</p>
      <div class="card card-pad">
        <div class="settings-row" onclick="App.toggleNotificationsMaster()">
          <div class="s-icon">🔔</div>
          <div class="s-label">เปิดการแจ้งเตือน<br><div class="s-value" style="font-weight:400;text-align:left !important">${esc(statusLabel())}</div></div>
          <button class="toggle${prefs.enabled ? ' on' : ''}" onclick="event.stopPropagation();App.toggleNotificationsMaster()" aria-label="เปิดการแจ้งเตือน" aria-pressed="${prefs.enabled ? 'true' : 'false'}"></button>
        </div>
        <div class="settings-row" onclick="App.openCustomNotificationRulesScreen()">
          <div class="s-icon">⚙️</div>
          <div class="s-label">กฎการแจ้งเตือน<br><div class="s-value" style="font-weight:400;text-align:left !important">เพิ่มและแก้ไขกฎการแจ้งเตือนของคุณ</div></div>
          <div class="s-value">${customCount} กฎ</div>
        </div>
      </div>`
  }

  function refreshNotificationSettings() {
    if (S.page !== 'more') return
    const fragment = document.getElementById?.('mt-notification-settings')
    if (!fragment) return
    const html = renderNotificationSettings()
    if (fragment.innerHTML !== html) fragment.innerHTML = html
  }

  MTScreenHooks.register('more', 'notifications.settings', function() {
    const content = document.getElementById('more-content')
    if (!content || document.getElementById('mt-notification-settings')) return
    const systemTitle = [...content.querySelectorAll('.sec-title, .more-sec-label')]
      .find(el => String(el.textContent || '').trim() === 'ระบบ')
    const footer = content.querySelector('div[style*="text-align:center"]')
    const wrapper = document.createElement('div')
    wrapper.id = 'mt-notification-settings'
    wrapper.innerHTML = renderNotificationSettings()
    if (systemTitle) systemTitle.insertAdjacentElement('beforebegin', wrapper)
    else if (footer) footer.insertAdjacentElement('beforebegin', wrapper)
    else content.appendChild(wrapper)
  }, { priority: 100 })

  App.enableNotifications = function() {
    enableNotifications().catch(err => notify(err.message || 'เปิดการแจ้งเตือนไม่สำเร็จ', 'error'))
  }
  App.disableNotifications = function() {
    disableNotifications().catch(err => notify(err.message || 'ปิดการแจ้งเตือนไม่สำเร็จ', 'error'))
  }
  App.toggleNotificationsMaster = function() {
    const prefs = ensureSettings()
    ;(prefs.enabled ? disableNotifications() : enableNotifications())
      .catch(err => notify(err.message || 'บันทึกการตั้งค่าไม่สำเร็จ', 'error'))
  }

  // ── Calm Minimal (atlas "กฎแจ้งเตือน" / "เพิ่มกฎแจ้งเตือน"): same rules,
  // ids and save handlers as the legacy screens, behind the .ui-v2 flag.
  const isCalmNotif = () => !!(document.documentElement?.classList?.contains('ui-v2') && window.MTIcons)
  const RULE_TILE_CALM = {
    daily_time: 'bell', weekday_only_time: 'bell', weekly_time: 'calendar', monthly_time: 'calendar', one_time: 'clock',
    no_transaction_today: 'clipboard', no_tx_streak: 'clipboard', budget_over: 'budget', recurring_due_today: 'recurring',
    upcoming_bill_due: 'calendar', credit_card_due: 'card', privilege_expiry: 'privilege', backup_stale: 'cloud',
  }
  const RULE_TRIGGERS_CALM = [
    ['ตามเวลา', [['daily_time', 'ทุกวัน'], ['weekday_only_time', 'จันทร์–ศุกร์ เท่านั้น'], ['weekly_time', 'ทุกสัปดาห์ (เลือกวัน)'], ['monthly_time', 'ทุกเดือน (วันที่ X)'], ['one_time', 'ครั้งเดียว']]],
    ['ตามเงื่อนไข', [['no_transaction_today', 'วันนี้ยังไม่มีรายการ'], ['no_tx_streak', 'ไม่มีรายการติดต่อกัน X วัน'], ['budget_over', 'งบรวมถึง X%'], ['recurring_due_today', 'รายการประจำถึงกำหนดวันนี้'], ['upcoming_bill_due', 'บิลใกล้ครบกำหนด'], ['credit_card_due', 'บัตรเครดิตใกล้ครบกำหนด'], ['privilege_expiry', 'สิทธิพิเศษใกล้หมดอายุ'], ['backup_stale', 'ไม่ได้สำรองข้อมูลนานเกินกำหนด']]],
  ]
  const RULE_ROUTES_CALM = [
    ['บันทึก', [['addTx', 'เพิ่มรายการ'], ['transactions', 'รายการทั้งหมด']]],
    ['การเงิน', [['wallets', 'กระเป๋าเงิน'], ['creditCards', 'บัตรเครดิต'], ['budgets', 'งบประมาณ'], ['goals', 'เป้าหมาย']]],
    ['รายการ', [['upcomingBills', 'รายการรอจ่าย'], ['recurring', 'รายการประจำ'], ['privileges', 'สิทธิพิเศษ']]],
    ['อื่น ๆ', [['reports', 'รายงาน'], ['dashboard', 'หน้าหลัก'], ['more', 'เมนูเพิ่มเติม']]],
  ]
  const ruleOptionsCalm = (groups, current) => groups.map(([label, opts]) => `<optgroup label="${esc(label)}">${opts.map(([v, l]) => `<option value="${v}"${String(v) === String(current) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>`).join('')

  function openRulesScreenCalm(rules, animate) {
    const I = window.MTIcons
    const row = rule => `<div class="cm-row nr-row${rule.enabled ? '' : ' is-off'}" role="button" tabindex="0" data-rule-id="${esc(rule.id)}" aria-label="แก้ไข ${esc(rule.title || 'กฎแจ้งเตือน')}" onclick="App.openNotificationRuleForm(${jsArg(rule.id)})">
        ${I.tile(RULE_TILE_CALM[rule.triggerType] || 'bell')}
        <div class="cm-row-main"><div class="cm-row-title">${esc(rule.title || 'ยังไม่ตั้งชื่อ')}</div><div class="cm-row-sub">${esc(triggerLabel(rule))} · เปิด${esc(routeLabel(rule.route))}</div></div>
        <button type="button" class="cm-toggle" role="switch" aria-checked="${rule.enabled ? 'true' : 'false'}" aria-label="เปิดกฎ ${esc(rule.title || '')}" onclick="event.stopPropagation();App.toggleNotificationRule(${jsArg(rule.id)})"></button>
      </div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>กฎแจ้งเตือน</h2>
        <button type="button" class="btn-icon" aria-label="เพิ่มกฎ" onclick="App.openNotificationRuleForm()">${I.glyph('plus', 22)}</button>
      </div>
      <div class="sub-scroll nr-calm">
        <div class="nr-tools">
          <button type="button" class="cm-btn ghost sm" onclick="App.syncAllNotificationData()">${I.glyph('refresh', 18)}ซิงก์การแจ้งเตือน</button>
          <button type="button" class="cm-btn ghost sm" onclick="App.testLocalNotification()">${I.glyph('bell', 18)}ทดสอบในเครื่อง</button>
        </div>
        ${rules.length ? `<div class="cm-card nr-list">${rules.map(row).join('')}</div><p class="cm-caption nr-note">แตะกฎเพื่อแก้ไขหรือทดสอบ · ปิดสวิตช์เพื่อหยุดชั่วคราว</p>`
          : `<div class="cm-empty">${I.tile('bell', { size: 'xl' })}<b>ยังไม่มีกฎแจ้งเตือน</b><p>สร้างกฎเพื่อกำหนดข้อความ เวลา เงื่อนไข และหน้าที่จะเปิดเอง</p><button type="button" class="cm-btn sm" onclick="App.openNotificationRuleForm()">${I.glyph('plus', 18)}เพิ่มกฎ</button></div>`}
      </div>`, { animate })
  }

  function openRuleFormCalm({ rule, existing, cfg, hint, show }, animate) {
    const I = window.MTIcons
    const days = [['mon', 'จ'], ['tue', 'อ'], ['wed', 'พ'], ['thu', 'พฤ'], ['fri', 'ศ'], ['sat', 'ส'], ['sun', 'อา']]
    const field = (id, label, input, note = '') => `<div class="form-group"><label class="form-label" for="${id}">${label}</label>${input}${note ? `<p class="cm-hint">${note}</p>` : ''}</div>`
    const num = (id, min, max, value) => `<input class="form-input" type="number" inputmode="numeric" min="${min}" max="${max}" id="${id}" value="${esc(value)}">`
    const conditional = [
      show.date ? field('nr-date', 'วันที่', `<input class="form-input" type="date" id="nr-date" value="${esc(cfg.date || '')}">`) : '',
      show.dayOfMonth ? field('nr-day-of-month', 'วันที่ของเดือน (1–28)', num('nr-day-of-month', 1, 28, cfg.dayOfMonth ?? 1), 'บางเดือนไม่มีวันที่ 29–31 จึงให้เลือก 1–28') : '',
      show.weekdays ? `<div class="form-group"><span class="form-label" id="nr-weekdays-label">วันในสัปดาห์</span><div class="cm-chips nr-days" role="group" aria-labelledby="nr-weekdays-label">${days.map(([v, l]) => `<label class="cm-chip"><input type="checkbox" name="nr-weekday" value="${v}"${(cfg.weekdays || []).includes(v) ? ' checked' : ''}>${l}</label>`).join('')}</div></div>` : '',
      show.dueMode ? field('nr-due-mode', 'ช่วงที่ต้องการเตือน', `<select class="form-input" id="nr-due-mode"><option value="due"${cfg.mode !== 'overdue' ? ' selected' : ''}>ก่อนหรือในวันครบกำหนด</option><option value="overdue"${cfg.mode === 'overdue' ? ' selected' : ''}>เมื่อเลยกำหนด</option></select>`) : '',
      show.daysBefore ? field('nr-days-before', 'เตือนก่อนครบกำหนด (วัน)', num('nr-days-before', 0, 30, cfg.daysBefore ?? 1), '0 = วันครบกำหนด · 1 = วันก่อนหน้า') : '',
      show.staleDays ? field('nr-stale-days', 'ไม่ได้สำรองข้อมูลกี่วันแล้วให้เตือน', num('nr-stale-days', 1, 365, cfg.staleDays ?? 30)) : '',
      show.streakDays ? field('nr-streak-days', 'ไม่มีรายการติดกันกี่วัน', num('nr-streak-days', 1, 90, cfg.streakDays ?? 3), 'แนะนำ 3–7 วัน นับจากรายการล่าสุดในแอป') : '',
      show.threshold ? field('nr-threshold', 'เมื่อใช้งบรวมถึง', `<select class="form-input" id="nr-threshold">${[[50, '50% ขึ้นไป'], [75, '75% ขึ้นไป'], [90, '90% ขึ้นไป'], [100, '100% (เกินงบ)']].map(([v, l]) => `<option value="${v}"${Number(cfg.threshold || 90) === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`, 'ส่งได้เดือนละครั้งต่อระดับ เมื่อยอดรวมทุกหมวดถึงระดับนี้') : '',
    ].join('')
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.openCustomNotificationRulesScreen()">${I.glyph('chevL', 22)}</button>
        <h2>${existing ? 'แก้ไขกฎแจ้งเตือน' : 'เพิ่มกฎแจ้งเตือน'}</h2>
        <button type="button" class="btn btn-primary btn-sm" onclick="App.saveNotificationRule(${jsArg(rule.id)})">บันทึก</button>
      </div>
      <div class="sub-scroll nr-calm nr-form">
        ${field('nr-trigger', 'แจ้งเตือนเมื่อ', `<select class="form-input" id="nr-trigger" onchange="App.changeNotificationRuleTrigger(${jsArg(rule.id)}, this.value)">${ruleOptionsCalm(RULE_TRIGGERS_CALM, rule.triggerType)}</select>`, esc(hint || ''))}
        ${field('nr-time', 'เวลา', `<input class="form-input" type="time" id="nr-time" value="${esc(cfg.time || '09:00')}">`)}
        ${conditional}
        ${field('nr-title', 'หัวข้อ', `<input class="form-input" id="nr-title" maxlength="80" value="${esc(rule.title)}" placeholder="เช่น อย่าลืมจดค่าอาหาร" autocomplete="off">`)}
        ${field('nr-body', 'ข้อความ', `<textarea class="form-input" id="nr-body" rows="3" maxlength="200" placeholder="ข้อความรองในการแจ้งเตือน">${esc(rule.body)}</textarea>`)}
        <div class="nr-pair">
          ${field('nr-route', 'เปิดหน้า', `<select class="form-input" id="nr-route">${ruleOptionsCalm(RULE_ROUTES_CALM, rule.route)}</select>`)}
          ${field('nr-action-label', 'ป้ายปุ่ม', `<input class="form-input" id="nr-action-label" maxlength="24" value="${esc(rule.actionLabel || 'เปิดดู')}" placeholder="เปิดดู">`)}
        </div>
        <p class="cm-hint nr-route-note">ค่าเริ่มต้นของเงื่อนไขนี้คือเปิด "${esc(routeLabel(defaultRouteForTrigger(rule.triggerType)))}"</p>
        <button type="button" class="cm-btn ghost nr-test" onclick="App.testNotificationRuleFromForm(${jsArg(rule.id)})">${I.glyph('bell', 18)}ทดสอบกฎนี้ในเครื่อง</button>
        ${existing ? `<button type="button" class="cm-btn text danger nr-delete" onclick="App.deleteNotificationRule(${jsArg(rule.id)})">ลบกฎนี้</button>` : ''}
      </div>`, { animate })
  }

  App.openCustomNotificationRulesScreen = function(animate = true) {
    S.notificationRuleDraft = null
    const rules = sortNotificationRulesForSummary(getCustomRules())
    if (isCalmNotif()) return openRulesScreenCalm(rules, animate)
    const rows = rules.map(rule => `
      <div class="list-item" onclick="App.openNotificationRuleForm(${jsArg(rule.id)})">
        <div class="list-item-icon" style="background:${rule.enabled ? 'rgba(37,99,235,.12)' : 'rgba(148,163,184,.18)'}">${rule.enabled ? '🔔' : '🔕'}</div>
        <div class="list-item-info">
          <div class="list-item-name">${esc(rule.title || 'ยังไม่ตั้งชื่อ')}</div>
          <div class="list-item-sub">${esc(triggerLabel(rule))} · ไปที่ ${esc(routeLabel(rule.route))}</div>
        </div>
        <div class="recurring-actions">
          <button class="icon-btn" onclick="event.stopPropagation();App.toggleNotificationRule(${jsArg(rule.id)})">${rule.enabled ? 'ปิด' : 'เปิด'}</button>
          <button class="icon-btn" onclick="event.stopPropagation();App.testCustomNotificationRule(${jsArg(rule.id)})" style="width:auto">ทดสอบ</button>
        </div>
      </div>`).join('')
    App.openSubScreen(`
      <div class="sub-header">
        <button class="btn-icon" onclick="App.closeSubScreen()">←</button>
        <h2>กฎการแจ้งเตือน</h2>
        <button class="btn btn-primary btn-sm" onclick="App.openNotificationRuleForm()" style="width:auto">+ เพิ่ม</button>
      </div>
      <div class="sub-scroll">
        <div class="card card-pad" style="margin-bottom:12px;display:flex;gap:8px">
          <button class="btn btn-secondary btn-sm" onclick="App.syncAllNotificationData()" style="width:auto">ซิงค์การแจ้งเตือน</button>
          <button class="btn btn-secondary btn-sm" onclick="App.testLocalNotification()" style="width:auto">ทดสอบในเครื่อง</button>
        </div>
        <div class="card"><div style="padding:0 16px">${rows || App._emptyState?.('🔔','ยังไม่มีกฎแจ้งเตือน','สร้างกฎเพื่อกำหนดข้อความ เงื่อนไข และปลายทางเอง') || ''}</div></div>
      </div>`, { animate })
  }

  App.openNotificationRuleForm = function(ruleId = '', nextTriggerType = '', animate = true) {
    const rules = getCustomRules()
    const existing = rules.find(rule => rule.id === ruleId)
    const draft = ruleId && S.notificationRuleDraft?.id === ruleId ? S.notificationRuleDraft : null
    const rule = normalizeCustomRule(draft || existing || {
      triggerType: nextTriggerType || 'daily_time',
      title: '',
      body: '',
      route: defaultRouteForTrigger(nextTriggerType || 'daily_time'),
      actionLabel: 'เปิดดู',
      triggerConfig: { time: '09:00', date: todayStr(), weekdays: ['mon','tue','wed','thu','fri'], daysBefore: 1, staleDays: 30 },
    })
    if (nextTriggerType) {
      const previousTriggerType = rule.triggerType
      if (shouldUseTriggerDefaultRoute(rule.route, previousTriggerType)) rule.route = defaultRouteForTrigger(nextTriggerType)
      rule.triggerType = nextTriggerType
    }
    S.notificationRuleDraft = rule
    const cfg = rule.triggerConfig || {}
    const selected = (value, current) => String(value) === String(current) ? ' selected' : ''
    const checked = day => (cfg.weekdays || []).includes(day) ? ' checked' : ''

    const showTime      = true
    const showDate      = rule.triggerType === 'one_time'
    const showWeekdays  = rule.triggerType === 'weekly_time'
    const showDaysBefore   = ['upcoming_bill_due','credit_card_due','privilege_expiry'].includes(rule.triggerType)
    const showStaleDays    = rule.triggerType === 'backup_stale'
    const showDayOfMonth   = rule.triggerType === 'monthly_time'
    const showStreakDays    = rule.triggerType === 'no_tx_streak'
    const showBudgetThreshold = rule.triggerType === 'budget_over'

    const triggerHints = {
      daily_time:           'ส่งทุกวันตามเวลา ไม่มีเงื่อนไขเพิ่มเติม',
      weekly_time:          'ส่งตามวันที่เลือกในสัปดาห์',
      one_time:             'ส่งครั้งเดียวตามวัน/เวลาที่กำหนด',
      no_transaction_today: 'ส่งเมื่อถึงเวลาและวันนั้นยังไม่มีรายการเลย',
      monthly_time:         'ส่งทุกเดือน วันที่ X เหมาะกับเตือนรีวิวรายจ่ายสิ้นเดือน',
      weekday_only_time:    'ส่งเฉพาะ จ-ศ ไม่รบกวนวันหยุดสุดสัปดาห์',
      no_tx_streak:         'ส่งเมื่อไม่มีรายการในแอปติดต่อกันเกินจำนวนวันที่กำหนด',
      budget_over:          'ส่งเมื่อยอดใช้จ่ายรวมของเดือนนี้ถึง % ที่ตั้งไว้ (ส่งได้ 1 ครั้ง/เดือน/threshold)',
      recurring_due_today:  'ส่งเมื่อวันนั้นมีรายการประจำถึงกำหนดอย่างน้อย 1 รายการ',
      upcoming_bill_due:    'ส่งเมื่อมีบิล/รายการรอจ่ายเหลือเวลาตามจำนวนวันที่กำหนด',
      credit_card_due:      'ส่งเมื่อบัตรเครดิตเหลือเวลาชำระตามจำนวนวันที่กำหนด',
      backup_stale:         'ส่งเมื่อไม่ได้ export/backup ข้อมูลนานเกินกำหนด',
      privilege_expiry:     'ส่งเมื่อสิทธิพิเศษ/voucher ที่ active เหลืออายุตามจำนวนวันที่กำหนด',
    }

    if (isCalmNotif()) {
      openRuleFormCalm({
        rule, existing, cfg, hint: triggerHints[rule.triggerType],
        show: { date: showDate, dayOfMonth: showDayOfMonth, weekdays: showWeekdays, dueMode: ['credit_card_due','upcoming_bill_due'].includes(rule.triggerType), daysBefore: showDaysBefore, staleDays: showStaleDays, streakDays: showStreakDays, threshold: showBudgetThreshold },
      }, animate)
      setNotificationRuleFormState(rule)
      return
    }

    App.openSubScreen(`
      <div class="sub-header">
        <button class="btn-icon" onclick="App.openCustomNotificationRulesScreen()">←</button>
        <h2>${existing ? 'แก้ไขกฎ' : 'เพิ่มกฎแจ้งเตือน'}</h2>
        <button class="btn btn-primary btn-sm" onclick="App.saveNotificationRule(${jsArg(rule.id)})" style="width:auto">บันทึก</button>
      </div>
      <div class="sub-scroll">
        <div class="card card-pad">
          <div class="form-group">
            <label class="form-label">Trigger</label>
            <select class="form-input" id="nr-trigger" onchange="App.changeNotificationRuleTrigger(${MTSafeRender.jsArg(rule.id)}, this.value)">
              <optgroup label="⏰ ตามเวลา">
                <option value="daily_time"${selected('daily_time', rule.triggerType)}>ทุกวัน</option>
                <option value="weekday_only_time"${selected('weekday_only_time', rule.triggerType)}>จันทร์–ศุกร์ เท่านั้น</option>
                <option value="weekly_time"${selected('weekly_time', rule.triggerType)}>ทุกสัปดาห์ (เลือกวัน)</option>
                <option value="monthly_time"${selected('monthly_time', rule.triggerType)}>ทุกเดือน (วันที่ X)</option>
                <option value="one_time"${selected('one_time', rule.triggerType)}>ครั้งเดียว</option>
              </optgroup>
              <optgroup label="📊 ตามเงื่อนไข">
                <option value="no_transaction_today"${selected('no_transaction_today', rule.triggerType)}>วันนี้ยังไม่มีรายการ</option>
                <option value="no_tx_streak"${selected('no_tx_streak', rule.triggerType)}>ไม่มีรายการติดต่อกัน X วัน</option>
                <option value="budget_over"${selected('budget_over', rule.triggerType)}>งบหมวดหมู่ถึง X%</option>
                <option value="recurring_due_today"${selected('recurring_due_today', rule.triggerType)}>รายการประจำถึงกำหนดวันนี้</option>
                <option value="upcoming_bill_due"${selected('upcoming_bill_due', rule.triggerType)}>บิลใกล้ครบกำหนด</option>
                <option value="credit_card_due"${selected('credit_card_due', rule.triggerType)}>บัตรเครดิตใกล้ครบกำหนด</option>
                <option value="privilege_expiry"${selected('privilege_expiry', rule.triggerType)}>สิทธิพิเศษใกล้หมดอายุ</option>
                <option value="backup_stale"${selected('backup_stale', rule.triggerType)}>ไม่ได้ backup นานเกินกำหนด</option>
              </optgroup>
            </select>
            <p class="form-hint" style="margin-top:4px">${esc(triggerHints[rule.triggerType] || '')}</p>
          </div>
          ${showDate      ? `<div class="form-group"><label class="form-label">วันที่</label><input class="form-input" type="date" id="nr-date" value="${esc(cfg.date || todayStr())}"></div>` : ''}
          ${showDayOfMonth ? `<div class="form-group"><label class="form-label">วันที่ของเดือน (1–28)</label><input class="form-input" type="number" min="1" max="28" id="nr-day-of-month" value="${esc(cfg.dayOfMonth ?? 1)}"><p class="form-hint">วันที่ 29–31 อาจไม่มีในบางเดือน แนะนำใช้ 1–28</p></div>` : ''}
          ${showTime      ? `<div class="form-group"><label class="form-label">เวลา</label><input class="form-input" type="time" id="nr-time" value="${esc(cfg.time || '09:00')}" style="width:100%;max-width:100%;min-width:0;box-sizing:border-box;-webkit-appearance:none;appearance:none"></div>` : ''}
          ${showWeekdays  ? `<div class="form-group"><label class="form-label">วันในสัปดาห์</label><div class="chips">${[
            ['mon','จ'],['tue','อ'],['wed','พ'],['thu','พฤ'],['fri','ศ'],['sat','ส'],['sun','อา'],
          ].map(([value, label]) => `<label class="chip" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" name="nr-weekday" value="${value}"${checked(value)}> ${label}</label>`).join('')}</div></div>` : ''}
          ${['credit_card_due','upcoming_bill_due'].includes(rule.triggerType)?`<div class="form-group"><label class="form-label">ช่วงที่ต้องการเตือน</label><select class="form-input" id="nr-due-mode"><option value="due"${cfg.mode!=='overdue'?' selected':''}>ก่อนหรือในวันครบกำหนด</option><option value="overdue"${cfg.mode==='overdue'?' selected':''}>เมื่อเลยกำหนด</option></select></div>`:''}
          ${showDaysBefore ? `<div class="form-group"><label class="form-label">เตือนก่อนครบกำหนดกี่วัน</label><input class="form-input" type="number" min="0" max="30" id="nr-days-before" value="${esc(cfg.daysBefore ?? 1)}"><p class="form-hint">0 = วันเดียวกับครบกำหนด, 1 = วันก่อน</p></div>` : ''}
          ${showStaleDays  ? `<div class="form-group"><label class="form-label">ไม่ได้ backup กี่วันแล้วให้เตือน</label><input class="form-input" type="number" min="1" max="365" id="nr-stale-days" value="${esc(cfg.staleDays ?? 30)}"></div>` : ''}
          ${showStreakDays  ? `<div class="form-group"><label class="form-label">ไม่มีรายการติดกันกี่วัน</label><input class="form-input" type="number" min="1" max="90" id="nr-streak-days" value="${esc(cfg.streakDays ?? 3)}"><p class="form-hint">แนะนำ 3–7 วัน นับจากรายการล่าสุดในแอป</p></div>` : ''}
          ${showBudgetThreshold ? `<div class="form-group"><label class="form-label">เมื่องบถึง (%)</label><select class="form-input" id="nr-threshold">
            <option value="50"${cfg.threshold == 50 ? ' selected' : ''}>50% ขึ้นไป</option>
            <option value="75"${cfg.threshold == 75 ? ' selected' : ''}>75% ขึ้นไป</option>
            <option value="90"${!cfg.threshold || cfg.threshold == 90 ? ' selected' : ''}>90% ขึ้นไป</option>
            <option value="100"${cfg.threshold == 100 ? ' selected' : ''}>100% (เกินงบ)</option>
          </select><p class="form-hint">ส่งได้ 1 ครั้ง/เดือน/ระดับ เมื่อยอดรวมทุกหมวดถึง threshold</p></div>` : ''}
          <div class="form-group"><label class="form-label">Title</label><input class="form-input" id="nr-title" value="${esc(rule.title)}" placeholder="เช่น อย่าลืมจดค่าอาหาร"></div>
          <div class="form-group"><label class="form-label">Description</label><textarea class="form-input" id="nr-body" rows="2" placeholder="ข้อความรองใน notification">${esc(rule.body)}</textarea></div>
          <div class="form-group">
            <label class="form-label">เปิดหน้า</label>
            <select class="form-input" id="nr-route">
              <optgroup label="บันทึก">
                <option value="addTx"${selected('addTx', rule.route)}>เพิ่มรายการ</option>
                <option value="transactions"${selected('transactions', rule.route)}>รายการทั้งหมด</option>
              </optgroup>
              <optgroup label="การเงิน">
                <option value="wallets"${selected('wallets', rule.route)}>กระเป๋าเงิน</option>
                <option value="creditCards"${selected('creditCards', rule.route)}>บัตรเครดิต</option>
                <option value="budgets"${selected('budgets', rule.route)}>งบประมาณ</option>
                <option value="goals"${selected('goals', rule.route)}>เป้าหมาย</option>
              </optgroup>
              <optgroup label="รายการ">
                <option value="upcomingBills"${selected('upcomingBills', rule.route)}>รายการรอจ่าย</option>
                <option value="recurring"${selected('recurring', rule.route)}>รายการประจำ</option>
                <option value="privileges"${selected('privileges', rule.route)}>สิทธิพิเศษ</option>
              </optgroup>
              <optgroup label="อื่นๆ">
                <option value="reports"${selected('reports', rule.route)}>รายงาน</option>
                <option value="dashboard"${selected('dashboard', rule.route)}>หน้าหลัก</option>
                <option value="more"${selected('more', rule.route)}>เมนูเพิ่มเติม</option>
              </optgroup>
            </select>
            <p class="form-hint" style="margin-top:4px">ค่าเริ่มต้นของ Trigger นี้คือ “${esc(routeLabel(defaultRouteForTrigger(rule.triggerType)))}” และจะ sync ไป Supabase ตามค่านี้เมื่อไม่ได้เลือกหน้าเอง</p>
          </div>
          <div class="form-group"><label class="form-label">ป้ายปุ่ม Action</label><input class="form-input" id="nr-action-label" value="${esc(rule.actionLabel || 'เปิดดู')}" placeholder="เช่น เปิดดู, เพิ่มรายการ"></div>
          <button class="btn btn-secondary" onclick="App.testNotificationRuleFromForm(${jsArg(rule.id)})">ทดสอบกฎนี้ในเครื่อง</button>
          ${existing ? `<button class="btn btn-outline mt-8" onclick="App.deleteNotificationRule(${jsArg(rule.id)})">ลบกฎนี้</button>` : ''}
        </div>
      </div>`, { animate })
    setNotificationRuleFormState(rule)
  }

  App.changeNotificationRuleTrigger = function(ruleId, triggerType) {
    const root = notificationRuleFormRoot()
    const nextTriggerType = validTriggerType(triggerType) || 'daily_time'
    const previousTriggerType = S.notificationRuleDraft?.triggerType || root?.dataset?.notificationTriggerType || 'daily_time'
    const currentRoute = formFieldValue(root, 'nr-route', S.notificationRuleDraft?.route || 'dashboard')
    const current = normalizeCustomRule({
      ...(S.notificationRuleDraft || {}),
      id: ruleId,
      title: formFieldValue(root, 'nr-title', S.notificationRuleDraft?.title || ''),
      body: formFieldValue(root, 'nr-body', S.notificationRuleDraft?.body || ''),
      route: shouldUseTriggerDefaultRoute(currentRoute, previousTriggerType) ? defaultRouteForTrigger(nextTriggerType) : currentRoute,
      actionLabel: formFieldValue(root, 'nr-action-label', S.notificationRuleDraft?.actionLabel || 'เปิดดู'),
      triggerType: nextTriggerType,
      triggerConfig: {
        ...(S.notificationRuleDraft?.triggerConfig || {}),
        time: formFieldValue(root, 'nr-time', S.notificationRuleDraft?.triggerConfig?.time || '09:00'),
        date: formFieldValue(root, 'nr-date', S.notificationRuleDraft?.triggerConfig?.date || todayStr()),
        // The day checkboxes exist only for weekly rules: switching to weekly
        // from another trigger keeps the draft's days instead of clearing them.
        weekdays: root?.querySelector?.('input[name="nr-weekday"]')
          ? selectedRuleWeekdays(root)
          : (S.notificationRuleDraft?.triggerConfig?.weekdays || ['mon','tue','wed','thu','fri']),
        mode: formFieldValue(root,'nr-due-mode','due'),
        daysBefore: Number(formFieldValue(root, 'nr-days-before', S.notificationRuleDraft?.triggerConfig?.daysBefore ?? 1)),
        staleDays: Number(formFieldValue(root, 'nr-stale-days', S.notificationRuleDraft?.triggerConfig?.staleDays || 30)),
        dayOfMonth: Number(formFieldValue(root, 'nr-day-of-month', S.notificationRuleDraft?.triggerConfig?.dayOfMonth || 1)),
        streakDays: Number(formFieldValue(root, 'nr-streak-days', S.notificationRuleDraft?.triggerConfig?.streakDays || 3)),
        threshold: Number(formFieldValue(root, 'nr-threshold', S.notificationRuleDraft?.triggerConfig?.threshold || 90)),
      },
    })
    S.notificationRuleDraft = current
    setNotificationRuleFormState(current)
    App.openNotificationRuleForm(ruleId, nextTriggerType, false)
  }

  App.saveNotificationRule = function(ruleId) {
    const root = notificationRuleFormRoot()
    const prefs = ensureSettings()
    const rules = getCustomRules()
    const existing = rules.find(rule => rule.id === ruleId)
    const triggerType = resolveFormTriggerType(root, ruleId, existing)
    const weekdays = selectedRuleWeekdays(root)
    const title = formFieldValue(root, 'nr-title', '')
    const body = formFieldValue(root, 'nr-body', '')
    const route = resolveFormRoute(root, triggerType, existing)
    const suggestedTrigger = suggestedSpecificTriggerFromText(title, body)
    const timeOnlyTriggers = ['daily_time', 'weekly_time', 'monthly_time', 'weekday_only_time', 'one_time']
    if (suggestedTrigger && timeOnlyTriggers.includes(triggerType) && ['dashboard', 'more'].includes(route)) {
      return notify(`กฎนี้ดูเหมือน “${triggerDisplayName(suggestedTrigger)}” แต่ Trigger ยังเป็น “${triggerDisplayName(triggerType)}” กรุณาเปลี่ยน Trigger หรือเลือกหน้าเปิดเองก่อนบันทึก`, 'warn')
    }
    const rule = normalizeCustomRule({
      ...(existing || {}),
      id: ruleId,
      enabled: existing?.enabled !== false,
      title,
      body,
      route,
      actionLabel: formFieldValue(root, 'nr-action-label', 'เปิดดู'),
      triggerType,
      triggerConfig: {
        time: formFieldValue(root, 'nr-time', existing?.triggerConfig?.time || '09:00'),
        date: formFieldValue(root, 'nr-date', existing?.triggerConfig?.date || todayStr()),
        weekdays: weekdays.length ? weekdays : existing?.triggerConfig?.weekdays || ['mon','tue','wed','thu','fri'],
        mode: formFieldValue(root,'nr-due-mode','due'),
        daysBefore: Number(formFieldValue(root, 'nr-days-before', existing?.triggerConfig?.daysBefore ?? 1)),
        staleDays: Number(formFieldValue(root, 'nr-stale-days', existing?.triggerConfig?.staleDays || 30)),
        dayOfMonth: Number(formFieldValue(root, 'nr-day-of-month', existing?.triggerConfig?.dayOfMonth || 1)),
        streakDays: Number(formFieldValue(root, 'nr-streak-days', existing?.triggerConfig?.streakDays || 3)),
        threshold: Number(formFieldValue(root, 'nr-threshold', existing?.triggerConfig?.threshold || 90)),
      },
      createdAt: existing?.createdAt,
      updatedAt: new Date().toISOString(),
    })
    if (!rule.title) return notify('กรุณากรอกหัวข้อการแจ้งเตือน', 'error')
    const idx = rules.findIndex(item => item.id === rule.id)
    if (idx >= 0) rules[idx] = rule
    else rules.unshift(rule)
    prefs.customRules = rules
    persist()
    S.notificationRuleDraft = null
    syncCustomRules({ force: true }).catch(() => {})
    notify('บันทึกกฎแจ้งเตือนแล้ว', 'success')
    App.openCustomNotificationRulesScreen()
  }

  App.toggleNotificationRule = function(ruleId) {
    const rules = getCustomRules()
    const rule = rules.find(item => item.id === ruleId)
    if (!rule) return
    rule.enabled = !rule.enabled
    rule.updatedAt = new Date().toISOString()
    persist()
    syncCustomRules({ force: true }).catch(() => {})
    App.openCustomNotificationRulesScreen(false)
  }

  App.deleteNotificationRule = function(ruleId) {
    const rule = getCustomRules().find(item => item.id === ruleId)
    App.showConfirm?.({
      title: 'ลบกฎแจ้งเตือน',
      body: rule?.title ? `ลบ “${rule.title}”?` : 'ลบกฎนี้?',
      confirmLabel: 'ลบ',
      danger: true,
      onConfirm() {
        const prefs = ensureSettings()
        prefs.customRules = prefs.customRules.filter(item => item.id !== ruleId)
        persist()
        syncCustomRules({ force: true }).catch(() => {})
        notify('ลบกฎแจ้งเตือนแล้ว', 'success')
        App.openCustomNotificationRulesScreen()
      },
    })
  }

  App.syncAllNotificationData = async function() {
    const scope = captureNotificationScope()
    if (!notificationsMaySync()) {
      notify('ยังไม่พร้อมซิงค์ กรุณาเข้าสู่ระบบและเปิดการแจ้งเตือนขณะออนไลน์', 'warn')
      return false
    }
    try {
      const results = await Promise.all([
      syncSnapshot({ force: true, timeoutMs: MANUAL_FETCH_TIMEOUT_MS }),
      syncCustomRules({ force: true, timeoutMs: MANUAL_FETCH_TIMEOUT_MS }),
      ])
      if (!isCurrentNotificationScope(scope)) return false
      if (results.some(result => !result)) {
        notify('ยังมีข้อมูลการแจ้งเตือนรอซิงค์', 'warn')
        return false
      }
      notify('ซิงค์การแจ้งเตือนแล้ว', 'success')
      return true
    } catch (err) {
      if (isCurrentNotificationScope(scope)) notify(err.message || 'ซิงค์ไม่สำเร็จ', 'error')
      return false
    }
  }

  App.testCustomNotificationRule = async function(ruleId) {
    const rule = getCustomRules().find(item => item.id === ruleId)
    if (!rule) return notify('ไม่พบกฎแจ้งเตือน', 'error')
    await App._showCustomNotificationRule(rule)
  }

  App.testNotificationRuleFromForm = async function(ruleId) {
    const root = notificationRuleFormRoot()
    const temp = normalizeCustomRule({
      id: ruleId,
      title: formFieldValue(root, 'nr-title', 'ทดสอบแจ้งเตือน'),
      body: formFieldValue(root, 'nr-body', 'ข้อความทดสอบจากกฎแจ้งเตือน'),
      route: formFieldValue(root, 'nr-route', 'dashboard'),
      actionLabel: formFieldValue(root, 'nr-action-label', 'เปิดดู'),
    })
    await App._showCustomNotificationRule(temp)
  }

  App._showCustomNotificationRule = async function(rule) {
    if (!('Notification' in window)) return notify('เบราว์เซอร์นี้ไม่รองรับ Notification', 'warn')
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (permission !== 'granted') return notify('ยังไม่ได้อนุญาตการแจ้งเตือน', 'warn')
    const reg = await navigator.serviceWorker.ready
    await reg.showNotification(rule.title || 'Financial Tracker', {
      body: rule.body || '',
      tag: `mt-custom-test-${rule.id}`,
      data: { type: 'custom_rule', ruleId: rule.id, route: rule.route || 'dashboard' },
      actions: [{ action: rule.route || 'open', title: rule.actionLabel || 'เปิดแอป' }],
    })
  }

  function runBackgroundNotificationSync(reason = 'boot') {
    if (backgroundSyncInFlight) return
    if (document.visibilityState !== 'visible') {
      bootMark('backgroundSync.skipped', { reason: 'hidden' })
      return
    }
    if ('onLine' in navigator && !navigator.onLine) {
      bootMark('backgroundSync.skipped', { reason: 'offline' })
      return
    }
    if (!notificationsMaySync()) {
      bootMark('backgroundSync.skipped', { reason: isDisabledByDebugFlag() ? 'flag' : 'not-enabled' })
      return
    }
    backgroundSyncInFlight = true
    bootMark('backgroundSync.start', { reason })
    Promise.allSettled([
      syncSnapshot({ timeoutMs: BACKGROUND_FETCH_TIMEOUT_MS }),
      syncCustomRules({ timeoutMs: BACKGROUND_FETCH_TIMEOUT_MS }),
    ]).then(results => {
      bootMark('backgroundSync.done', {
        snapshot: results[0]?.status,
        rules: results[1]?.status,
      })
    }).finally(() => {
      backgroundSyncInFlight = false
    })
  }

  function scheduleBackgroundNotificationSync(reason = 'boot') {
    if (backgroundSyncTimer) clearTimeout(backgroundSyncTimer)
    if (isDisabledByDebugFlag()) {
      bootMark('backgroundSync.disabledByFlag')
      return
    }
    backgroundSyncTimer = setTimeout(() => {
      runWhenIdle(() => runBackgroundNotificationSync(reason), 5000)
    }, reason === 'boot' ? BOOT_SYNC_DELAY_MS : 1000)
    bootMark('backgroundSync.scheduled', { reason })
  }

  App.testLocalNotification = async function() {
    if (!('Notification' in window)) return notify('เบราว์เซอร์นี้ไม่รองรับ Notification', 'warn')
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (permission !== 'granted') return notify('ยังไม่ได้อนุญาตการแจ้งเตือน', 'warn')
    const reg = await navigator.serviceWorker.ready
    await reg.showNotification('อย่าลืมจดรายจ่ายวันนี้', {
      body: 'นี่คือ noti ทดสอบจาก Financial Tracker',
      tag: 'mt-test-notification',
      data: { route: 'addTx' },
      actions: [{ action: 'addTx', title: 'เพิ่มรายจ่าย' }],
    })
  }

  function handleNotificationRoute() {
    const [, query = ''] = String(location.hash || '').replace(/^#/, '').split('?')
    const params = new URLSearchParams(query)
    const open = params.get('open') || new URLSearchParams(location.search).get('open')
    if (open === 'addTx') setTimeout(() => App.openAddTx?.(), 350)
    if (open === 'upcomingBills') setTimeout(() => App.openUpcomingBillsScreen?.(), 350)
    if (open === 'goals') setTimeout(() => App.openGoalsScreen?.(), 350)
    if (open === 'recurring') setTimeout(() => App.openRecurringScreen?.(), 350)
    if (open === 'budgets') setTimeout(() => App.openBudgetScreen?.(), 350)
    if (open === 'privileges') setTimeout(() => App.openPrivilegesScreen?.(), 350)
    if (open === 'creditCards') {
      setTimeout(() => {
        const sections = document.querySelectorAll('#wallets-content .wallet-section-block')
        const creditSection = [...sections].find(s =>
          s.querySelector('.wallet-section-title span')?.textContent?.includes('บัตรเครดิต')
        )
        creditSection?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 500)
    }
  }

  window.addEventListener('hashchange', handleNotificationRoute, { passive: true })
  setTimeout(() => {
    ensureSettings()
    handleNotificationRoute()
    if (S.page === 'more') App.renderMore?.()
  }, 500)
  window.addEventListener('online', () => scheduleBackgroundNotificationSync('online'), { passive: true })
  let lastAuthScopeKey = captureNotificationScope()?.key || ''
  window.addEventListener('mt:auth-state-changed', () => {
    const scopeKey = captureNotificationScope()?.key || ''
    if (scopeKey !== lastAuthScopeKey) {
      notificationScopeGeneration++
      lastAuthScopeKey = scopeKey
      deviceLifecycle.reset()
      App.notificationSnapshotStatus = null
      App.notificationDeviceStatus = null
    }
    if (scopeKey) scheduleBackgroundNotificationSync('auth')
  })
  window.addEventListener('pageshow', event => {
    if (event.persisted) scheduleBackgroundNotificationSync('pageshow')
  }, { passive: true })
  window.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')scheduleBackgroundNotificationSync('visible')},{passive:true})
  window.addEventListener('storage',event=>{if(event.key?.startsWith('mt_notification_sync_v2:'))snapshotQueue.resume().catch(()=>{})},{passive:true})
  setInterval(()=>{if(document.visibilityState==='visible')scheduleBackgroundNotificationSync('periodic')},60000)
  scheduleBackgroundNotificationSync('boot')
})()
