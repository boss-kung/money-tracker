/* ============================================================
   App Bootstrap
   Initial storage load / theme / nav binding / first render
   ============================================================ */

function setupServiceWorkerUpdates() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return
  if (window.MT_DEMO_MODE) return   // the demo folder has no worker of its own
  if (window.MT_DEBUG_FLAGS?.noServiceWorker) {
    window.MTBoot?.mark?.('serviceWorker.disabledByFlag')
    navigator.serviceWorker.getRegistrations()
      .then(regs => Promise.all(regs.map(reg => reg.unregister())))
      .catch(() => {})
    return
  }

  let controllerReloading = false
  const showUpdateBanner = (registration) => {
    if (!registration?.waiting || document.getElementById('mt-update-banner')) return
    const el = document.createElement('div')
    el.id = 'mt-update-banner'
    el.innerHTML = `
      <div class="mt-update-copy">
        <strong>มีเวอร์ชันใหม่ พร้อมอัปเดต</strong>
        <span>รีโหลดเมื่อสะดวก เพื่อใช้ไฟล์ล่าสุด</span>
      </div>
      <button type="button">รีโหลด</button>`
    el.querySelector('button').onclick = () => {
      try { sessionStorage.setItem('mt_sw_update_reload', '1') } catch (_) {}
      registration.waiting?.postMessage({ type: 'SKIP_WAITING' })
      setTimeout(() => {
        if (!controllerReloading) location.reload()
      }, 1600)
    }
    document.body.appendChild(el)
  }

  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type !== 'NOTIFICATION_NAVIGATE') return
    const route = event.data.route || 'dashboard'
    const pageMap = {
      dashboard: 'dashboard',
      addTx: 'dashboard',
      transactions: 'transactions',
      wallets: 'wallets',
      creditCards: 'wallets',
      reports: 'reports',
      plan: 'plan',
      more: 'more',
      upcomingBills: 'plan',
      goals: 'plan',
      recurring: 'plan',
      budgets: 'plan',
      privileges: 'wallets',
      open: 'dashboard',
    }
    const page = pageMap[route] || 'dashboard'
    App.showPage(page)
    // open sub-screens after the page renders
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (route === 'upcomingBills') App.openUpcomingBillsScreen?.()
      else if (route === 'goals') App.openGoalsScreen?.()
      else if (route === 'recurring') App.openRecurringScreen?.()
      else if (route === 'budgets') App.openBudgetScreen?.()
      else if (route === 'privileges') App.openPrivilegesScreen?.()
      else if (route === 'addTx') App.openAddTx?.()
      else if (route === 'creditCards') App._scrollToWalletSection?.('wallet-anchor-credits')
    }))
  })

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (controllerReloading) return
    const shouldReload = (() => {
      try { return sessionStorage.getItem('mt_sw_update_reload') === '1' } catch (_) { return false }
    })()
    if (!shouldReload) return
    controllerReloading = true
    try { sessionStorage.removeItem('mt_sw_update_reload') } catch (_) {}
    location.reload()
  })

  const watchedRegistrations = new WeakSet()
  const watchRegistration = registration => {
    if (registration.waiting && navigator.serviceWorker.controller) showUpdateBanner(registration)
    if (watchedRegistrations.has(registration)) return registration
    watchedRegistrations.add(registration)
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing
      if (!worker) return
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          showUpdateBanner(registration)
        }
      })
    })
    return registration
  }

  // The worker serves this release from its own cache only, so the app would
  // never see a new one by itself: ask the server which release is current and
  // register the worker under that release's URL. A new URL always installs,
  // whatever the browser or HTTP cache thinks of the old script.
  const workerUrl = id => new URL(`./service-worker_v2.js?v=${encodeURIComponent(id)}`, location.href).href
  const registerRelease = async id => {
    const current = await navigator.serviceWorker.getRegistration('./')
    const newest = current && (current.installing || current.waiting || current.active)
    if (current) watchRegistration(current)
    if (newest?.scriptURL === workerUrl(id)) return current
    return watchRegistration(await navigator.serviceWorker.register(workerUrl(id), { updateViaCache: 'none' }))
  }
  let lastReleaseCheck = 0
  const checkForRelease = async () => {
    lastReleaseCheck = Date.now()
    const latest = await App._fetchLatestReleaseId()
    // A page that already is the current release came from a worker that holds it,
    // maybe under the previous release's URL (the browser's own update check can
    // install it there). Registering again would offer the same update twice.
    if (latest && latest !== RELEASE_ID) await registerRelease(latest)
    return latest
  }

  window.MTBoot?.mark?.('serviceWorker.register.start')
  navigator.serviceWorker.getRegistration('./')
    // No worker yet: install the one of this page. Otherwise keep what is there
    // until the server has answered.
    .then(registration => registration ? watchRegistration(registration) : registerRelease(RELEASE_ID))
    .then(() => window.MTBoot?.mark?.('serviceWorker.register.done'))
    .catch(err => window.MTBoot?.mark?.('serviceWorker.register.error', { message: err?.message || String(err || '') }))
  setTimeout(() => checkForRelease().catch(() => {}), 1500)
  // An installed app can stay open for days.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastReleaseCheck > 30 * 60 * 1000) checkForRelease().catch(() => {})
  })
}

// Release id on the server, or '' when it cannot be reached. The query makes
// the Service Worker pass the request through.
App._fetchLatestReleaseId = async function () {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch(new URL(`${window.MT_DEMO_MODE ? '../' : './'}release_manifest.js?mt_release_check=${Date.now()}`, location.href), { cache: 'no-store', signal: controller.signal })
    if (!response.ok) return ''
    const source = await response.text()
    const version = source.match(/const version = '([^']+)'/)?.[1] || ''
    const build = source.match(/const build = '([^']*)'/)?.[1] || ''
    return version && build ? `${version}-${build}` : version
  } catch (_) {
    return ''
  } finally {
    clearTimeout(timer)
  }
}

function setupConnectivityWatch() {
  if (!('onLine' in navigator)) return
  let lastOnline = navigator.onLine
  if (!lastOnline) {
    S._isOffline = true
    setTimeout(() => toast('ออฟไลน์อยู่ ข้อมูลราคาบางอย่างอาจไม่อัปเดต', 'warn'), 500)
  }
  window.addEventListener('offline', () => {
    if (lastOnline === false) return
    lastOnline = false
    S._isOffline = true
    toast('ออฟไลน์อยู่ ข้อมูลราคาบางอย่างอาจไม่อัปเดต', 'warn')
    window.App?._syncOfflineIndicator?.()
  }, { passive: true })
  window.addEventListener('online', () => {
    if (lastOnline === true) return
    lastOnline = true
    S._isOffline = false
    toast('กลับมาออนไลน์แล้ว', 'success')
    window.App?._syncOfflineIndicator?.()
  }, { passive: true })
}

function syncStandaloneBodyClass() {
  const standalone = !!(
    window.navigator?.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)')?.matches
  )
  document.body.classList.toggle('ios-standalone', standalone)
  document.body.classList.toggle('standalone', standalone)
  return standalone
}

// ── Init ──────────────────────────────────────────────────────
function init() {
  const initStart = performance.now()
  window.MTBoot?.mark?.('app.init.start')
  // Load data
  const storageStart = performance.now()
  const data = Storage.init()
  window.MTBoot?.mark?.('storage.init.done', { duration: Math.round((performance.now() - storageStart) * 10) / 10 })
  S.transactions = data.transactions
  ensureTransactionCreationSequence()
  S.wallets      = data.wallets
  S.categories   = data.categories
  S.budgets      = data.budgets
  S.settings     = data.settings
  S.recurring    = data.recurring || []
  S.upcomingBills = data.upcomingBills || []
  S.merchants    = data.merchants || []
  S.ccBenefits   = data.ccBenefits || {}
  S.ccBenefitRules = data.ccBenefitRules || []
  S.incomeBudgets = data.incomeBudgets || []
  S.marketPrices  = data.marketPrices  || {}
  S.cryptoAssets = data.cryptoAssets || []
  S.cryptoHoldings = data.cryptoHoldings || []
  S.cryptoTransactions = data.cryptoTransactions || []
  S.cryptoSyncMeta = data.cryptoSyncMeta || {}
  S.goals = data.goals || []
  S.privileges = data.privileges || []
  S.splitBills = data.splitBills || []
  S.splitPeople = data.splitPeople || []
  S.splitBillDraft = data.splitBillDraft || null
  S.loans = data.loans || []
  S.bnplPlans = data.bnplPlans || []
  S.migrations = { cryptoCentralizedV1: false, ...(data.migrations || {}) }
  S.creditLimitGroups  = data.creditLimitGroups  || []
  S.rewardAccounts     = data.rewardAccounts     || []
  S.rewardLedger       = data.rewardLedger       || []
  S.netWorthSnapshots  = data.netWorthSnapshots  || []
  S.investmentSnapshots = data.investmentSnapshots || []
  S.deletedRows = window.MTTombstones?.clean?.(data.deletedRows) || {}
  MT_STORAGE_HYDRATED = true
  resetDeletionBaseline()
  // The extended App APIs are registered later in this script; persist prepares metadata directly.
  App.showStorageRecoveryNotice?.()
  if (!Storage.hydrationStatus?.recoveryMode) {
    persist('billing-hydration')
  }

  S.settings ||= {}
  S.settings.storageMeta ||= {}
  S.settings.storageMeta.appVersion = APP_VERSION
  try {
    App.ensureUpcomingBillsState?.()
    window.__mtUpcomingBillsHydrated = true
    App.ensureUpcomingBillsStorageKey?.()
  } catch (_) {}

  const route = parseAppHashRoute()
  if (route.page) {
    S.page = route.page
    const month = route.params.get('month')
    if (route.page === 'reports' && /^\d{4}-\d{2}$/.test(month || '')) S.rptMonth = month
  } else if (location.hash) {
    S.page = 'dashboard'
  } else {
    try {
      const lastPage = localStorage.getItem('mt_last_page')
      if (lastPage !== 'more' && APP_ROUTE_PAGES.has(lastPage)) S.page = lastPage
    } catch (_) {}
  }

  syncStandaloneBodyClass()
  applyTheme()

  // Persisted reward estimates only need the fields that display + cycle-usage
  // accounting (getRuleCycleUsage) actually read back. applyBenefitRule returns
  // ~50 diagnostic fields per rule; storing all of them on every credit-card tx
  // was the dominant driver of localStorage growth (~1.8KB/tx). Slim to the
  // consumed subset before writing to a tx. Keep this in sync with the readers
  // at getRuleCycleUsage and the reward display paths.
  App._slimRewardEstimate = function(est) {
    if (!est || typeof est !== 'object') return est
    const rules = Array.isArray(est.rules) ? est.rules.map(r => ({
      ruleId: r.ruleId,
      ruleName: r.ruleName,
      type: r.type,
      eligibleAmount: r.eligibleAmount,
      cashback: r.cashback,
      finalCashback: r.finalCashback,
      discount: r.discount,
      finalDiscount: r.finalDiscount,
      points: r.points,
      finalPoints: r.finalPoints,
      triggerCount: r.triggerCount,
      capApplied: r.capApplied,
      rewardPending: r.rewardPending,
    })) : []
    const slim = {
      cashback: est.cashback,
      discount: est.discount,
      points: est.points,
      potentialCashback: est.potentialCashback,
      potentialDiscount: est.potentialDiscount,
      potentialPoints: est.potentialPoints,
      rewardPending: est.rewardPending,
      source: est.source,
      status: est.status,
      calculatedAt: est.calculatedAt,
      rules,
    }
    // Drop undefined top-level keys so JSON stays compact
    Object.keys(slim).forEach(k => { if (slim[k] === undefined) delete slim[k] })
    return slim
  }

  // ── Safe migration: normalize transaction status fields ──────
  // This is idempotent — running it multiple times produces the same result.
  // It ensures the `scheduled` flag is set consistently on installment rows.
  // Existing transactions without the field are left untouched (treated as posted).
  ;(function migrateTransactionStatus() {
    const migrationKey = 'statusNormV1'
    if (S.migrations && S.migrations[migrationKey]) return   // already ran

    // Back up to localStorage before touching anything
    try {
      const snapshot = JSON.stringify({ transactions: S.transactions, wallets: S.wallets, migratedAt: new Date().toISOString() })
      localStorage.setItem('mt_pre_migration_backup', snapshot)
    } catch (_) {}

    const todayStr = _localDateStr(new Date())
    let changed = 0

    ;(S.transactions || []).forEach(t => {
      // For installment transactions whose date is still in the future, ensure
      // scheduled=true is present. This catches data saved before this field existed.
      if (t.installmentGroupId && typeof t.scheduled === 'undefined' && String(t.date || '') > todayStr) {
        t.scheduled = true
        changed++
      }
    })

    if (S.migrations) S.migrations[migrationKey] = true
    // Always persist the migration flag so we don't re-run on next load.
    try { Storage.save('mt_migrations', S.migrations) } catch (_) {}
    if (changed > 0) {
      try { Storage.save('mt_transactions', S.transactions) } catch (_) {}
      console.log(`[Migration statusNormV1] Marked ${changed} future installment rows as scheduled.`)
    }
    // The pre-migration backup is a one-shot safety net; the migration succeeded,
    // so drop the full-dataset duplicate instead of leaving it in localStorage forever.
    try { localStorage.removeItem('mt_pre_migration_backup') } catch (_) {}
  })()

  // ── One-time: compact bloated reward estimates on already-stored txs ─────────
  // Older builds persisted the full ~50-field-per-rule applyBenefitRule output on
  // every credit-card tx. Slim existing rows to reclaim localStorage immediately.
  ;(function slimStoredRewardEstimatesV1() {
    const migrationKey = 'rewardEstimateSlimV1'
    if (S.migrations && S.migrations[migrationKey]) return
    let changed = 0
    ;(S.transactions || []).forEach(t => {
      const est = t.rewardEstimate
      if (est && Array.isArray(est.rules) && est.rules.some(r => r && ('cycleEligibleSpendUsedBefore' in r || 'warnings' in r || 'triggerMode' in r))) {
        t.rewardEstimate = App._slimRewardEstimate(est)
        changed++
      }
    })
    if (S.migrations) S.migrations[migrationKey] = true
    try { Storage.save('mt_migrations', S.migrations) } catch (_) {}
    if (changed > 0) {
      try { Storage.save('mt_transactions', S.transactions) } catch (_) {}
      console.log(`[Migration rewardEstimateSlimV1] Slimmed reward estimates on ${changed} transactions.`)
    }
  })()

  // Bottom nav
  document.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
    if (btn.dataset.bound === '1') return
    btn.dataset.bound = '1'
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab
      const now = Date.now()
      const prev = App._navTapMeta || { tab: '', count: 0, at: 0 }
      const count = prev.tab === tab && now - prev.at < 2500 ? prev.count + 1 : 1
      App._navTapMeta = { tab, count, at: now }
      // Five quick taps on one tab (not three) and a confirm before the cache goes (P2-6).
      if (count >= 5) {
        App._navTapMeta = null
        try { navigator.vibrate?.(20) } catch (_) {}
        App.resetAppCache?.()
        return
      }
      App.showPage(tab)
    })
  })

  window.addEventListener('hashchange', () => {
    const next = parseAppHashRoute()
    if (!next.page) return App.showPage('dashboard')
    const month = next.params.get('month')
    if (next.page === 'reports' && /^\d{4}-\d{2}$/.test(month || '')) S.rptMonth = month
    App._suppressHashRoute = true
    try { App.showPage(next.page) } finally { App._suppressHashRoute = false }
  }, { passive: true })

  // Initial render is deferred so feature modules loaded later in this file can
  // register their adapters without rebuilding the same screen repeatedly.
  App.requestRender('initial')

  // The old look is gone, so without the icon module no screen can draw. A stale or partial cache is the
  // usual cause: clear it and reload once; if the module is still missing, go to the rescue page.
  // Only the app shell (it defines MTBoot) is guarded, not tests or tools that load this file alone.
  if (window.MTBoot) {
    let recovering = false
    try { recovering = sessionStorage.getItem('mt_icons_recover') === '1' } catch (_) {}
    if (window.MTIcons) {
      try { sessionStorage.removeItem('mt_icons_recover') } catch (_) {}
    } else {
      window.MTBoot.mark('icons.missing', { recovering })
      try { sessionStorage.setItem('mt_icons_recover', '1') } catch (_) {}
      setTimeout(() => {
        if (recovering) location.replace(new URL('rescue.html', location.href).href)
        else App.forceResetAppCache({ quiet: true })
      }, 0)
    }
  }

  // If opened via notification with an open= param (e.g. #more?open=upcomingBills),
  // trigger the sub-screen after the initial render completes. Read it from the
  // route parsed before showPage(), which rewrites the hash to the bare page.
  const _initOpen = route.params.get('open')
  if (_initOpen) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (_initOpen === 'upcomingBills') App.openUpcomingBillsScreen?.()
      else if (_initOpen === 'goals') App.openGoalsScreen?.()
      else if (_initOpen === 'recurring') App.openRecurringScreen?.()
      else if (_initOpen === 'budgets') App.openBudgetScreen?.()
      else if (_initOpen === 'privileges') App.openPrivilegesScreen?.()
      else if (_initOpen === 'addTx') App.openAddTx?.()
      else if (_initOpen === 'creditCards') App._scrollToWalletSection?.('wallet-anchor-credits')
    }))
  }

  setupServiceWorkerUpdates()
  setupConnectivityWatch()
  window.App = App
  try { window.MTAuthSync?.initAuthSync?.() } catch (err) { console.warn('auth sync init failed', err) }

  // Auto-sync market prices on app open if stale (silent — no toast on success)
  requestAnimationFrame(() => {
    try { App._autoSyncMarketIfStale?.() } catch (_) {}
  })

  // Auto-sync when switching back to the app from background
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      // keyboard is always closed when app becomes visible — clear stuck class
      setTimeout(() => { try { document.body?.classList.remove('keyboard-open') } catch (_) {} }, 300)
      try { App._autoSyncMarketIfStale?.() } catch (_) {}
    }
  }, { passive: true })

  // iOS PWA: clear stuck keyboard-open after bfcache restore
  window.addEventListener('pageshow', () => {
    setTimeout(() => { try { document.body?.classList.remove('keyboard-open') } catch (_) {} }, 200)
  }, { passive: true })

  window.MTBoot?.mark?.('app.init.done', { duration: Math.round((performance.now() - initStart) * 10) / 10 })
}

if (window.MT_DEBUG_FLAGS?.noAppLock) {
  window.MTBoot?.mark?.('appLock.disabledByFlag')
  init()
} else if (window.MTAppLock && typeof window.MTAppLock.start === 'function') {
  window.MTBoot?.mark?.('appLock.start')
  window.MTAppLock.start(init)
} else {
  init()
}

setTimeout(() => {
  bootScreenForceHide = true
  requestHideBootScreen('fallback-timeout')
  // Ensure auth gate is rendered if boot screen was holding for auth
  setTimeout(() => {
    try { window.MTAuthSync?.renderGate?.() } catch (_) {}
  }, 300)
}, 9000)

