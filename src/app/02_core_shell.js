/* ============================================================
   Money Tracker — app_v2.js
   Vanilla JS, no build tools, works on file:// and GitHub Pages
   ============================================================ */

const APP_VERSION = window.MT_RELEASE?.version || 'development'
const RELEASE_ID = window.MT_RELEASE?.id || APP_VERSION
window.MT_APP_VERSION = APP_VERSION
window.MTBoot?.mark?.('app_v2.version', { version: APP_VERSION })

let bootScreenHideRequested = false
let bootScreenForceHide = false
let bootScreenHideRetry = 0
let bootScreenAuthHold = false

function isMainCssReady() {
  if (window.MTBootCssReady === true) return true
  const link = document.getElementById('mt-main-css')
  if (!link) return true
  if (link.media === 'all') return true
  try {
    if (link.sheet && link.sheet.cssRules !== null) return true
  } catch (_) {
    if (link.sheet) return true
  }
  return false
}

function hideBootScreenNow(reason = 'ready') {
  const el = document.getElementById('mt-boot-screen')
  if (!el) return
  if (el.dataset.hiding === '1') return
  el.dataset.hiding = '1'
  window.MTBoot?.mark?.('bootScreen.hide', { reason })
  el.classList.add('mt-boot-hide')
  setTimeout(() => el.remove(), 240)
}

function tryHideBootScreen(reason = 'ready') {
  if (!bootScreenHideRequested) return
  if (bootScreenAuthHold && !bootScreenForceHide) return
  if (bootScreenForceHide || isMainCssReady()) {
    hideBootScreenNow(reason)
    return
  }
  if (bootScreenHideRetry >= 24) {
    window.MTBoot?.mark?.('css.main.waitTimeout', { reason })
    hideBootScreenNow(`${reason}:css-timeout`)
    return
  }
  const delay = bootScreenHideRetry < 10 ? 50 : 120
  bootScreenHideRetry += 1
  setTimeout(() => tryHideBootScreen(reason), delay)
}

function requestHideBootScreen(reason = 'ready') {
  if (!bootScreenHideRequested) {
    window.MTBoot?.mark?.('bootScreen.hideRequested', { reason })
  }
  bootScreenHideRequested = true
  tryHideBootScreen(reason)
}

window.MTBootScreen = {
  hold() { bootScreenAuthHold = true },
  release(r = 'auth-done') { bootScreenAuthHold = false; tryHideBootScreen(r) },
}

/* ============================================================
   Core App Shell
   State / persistence / theme / toast / navigation / base screens
   ============================================================ */

// ── Field length limits (used by save functions to guard localStorage) ──
const FIELD_MAX = {
  name:     50,
  title:    100,
  merchant: 100,
  note:     1000,
  label:    50,
  icon:     10,
}

function _fieldTooLong(value, max, fieldLabel) {
  if (typeof value === 'string' && value.length > max) {
    return `${fieldLabel} ยาวเกินไป (สูงสุด ${max} ตัวอักษร)`
  }
  return null
}

// expose for split_bill.js which loads after app_v2.js
window._fieldTooLong = _fieldTooLong
window.FIELD_MAX = FIELD_MAX

// ── State ────────────────────────────────────────────────────
let S = {
  page: 'dashboard',
  transactions: [],
  wallets: [],
  categories: { expense: [], income: [] },
  budgets: [],
  settings: { darkMode: false, accentColor: '#2563EB' },
  recurring: [], upcomingBills: [], merchants: [], ccBenefits: {}, ccBenefitRules: [], ccDetailCycleOffsets: {}, incomeBudgets: [], marketPrices: {}, txMode: 'add', editingTxId: null,
  cryptoAssets: [], cryptoHoldings: [], cryptoTransactions: [], cryptoSyncMeta: {}, migrations: { cryptoCentralizedV1: false },
  creditLimitGroups: [], rewardAccounts: [], rewardLedger: [], netWorthSnapshots: [], investmentSnapshots: [],
  goals: [],
  privileges: [],
  splitBills: [],
  splitPeople: [],
  splitBillDraft: null,

  // Add-transaction flow
  tx: {
    step: 'amount',   // 'amount' | 'detail'
    type: 'expense',
    amount: '0',
    walletId: '',
    toWalletId: '',
    categoryId: '',
    merchant: '',
    note: '',
    date: getTODAY(),
  },

  // Filters
  txMonth: getTHISMONTH(),
  txType: 'all',
  txSearch: '',

  // Reports
  rptMonth: getTHISMONTH(),
  rptView: 'expense',

  // Misc
  selectedTxId: null,
  editingWalletId: null,
  payingCardId: null,
  deleteConfirm: false,
}

let MT_STORAGE_HYDRATED = false
let MT_STATE_COMMIT = null
let MT_BOOT_FAST_LEDGER = true
const MT_DERIVED_MEMO = window.MTDerivedRuntime?.createMemoStore?.({ readEpoch:() => getTODAY() }) || {
  memoize(_namespace, _key, compute) { return compute() },
  invalidate() { return 0 },
  revision() { return 0 },
}

// Ids present at the last successful commit. A row missing from the next
// commit was deleted by the user and gets a tombstone (tombstones.js), so a
// cloud or import merge does not bring it back. Wholesale replacements
// (restore, cloud copy, reset) call resetDeletionBaseline() first.
let MT_DELETION_BASELINE = null
function resetDeletionBaseline() {
  MT_DELETION_BASELINE = window.MTTombstones?.idSets?.(S) || null
}
// Deep copy of every saved collection in S, taken before a restore or import
// rewrites them. The returned function puts memory back exactly as it was, so
// a failed write never leaves the new data in S for the next save to store.
function captureDataState() {
  const keys = [...new Set([...BACKUP_SCHEMA_KEYS.filter(key => Storage.isStateCollection?.(key) !== false), 'deletedRows', 'cryptoSyncMeta', 'migrations'])]
  const before = new Map(keys.map(key => [key, S[key] === undefined ? undefined : JSON.stringify(S[key])]))
  const baseline = MT_DELETION_BASELINE
  return function restoreDataState() {
    before.forEach((json, key) => {
      if (json === undefined) delete S[key]
      else S[key] = JSON.parse(json)
    })
    MT_DELETION_BASELINE = baseline
  }
}
function recordDeletions() {
  if (!window.MTTombstones || !MT_DELETION_BASELINE) return
  S.deletedRows = window.MTTombstones.record(S.deletedRows, MT_DELETION_BASELINE, S)
}

function getStateCommit() {
  if (MT_STATE_COMMIT) return MT_STATE_COMMIT
  if (!window.MTStateCommit?.create) return null
  MT_STATE_COMMIT = window.MTStateCommit.create({
    readState: () => S,
    isReady: () => MT_STORAGE_HYDRATED,
    storage: Storage,
    beforeCommit: [() => {
      try { App._beforePersistV50?.() } catch (_) {}
      try { App._beforePersistV40?.() } catch (_) {}
      try { App.ensurePrivilegesState?.() } catch (_) {}
      try { recordDeletions() } catch (_) {}
    }],
    afterCommit: [() => {
      try { resetDeletionBaseline() } catch (_) {}
      try { window.MTAuthSync?.markDirty?.() } catch (_) {}
    }],
  })
  return MT_STATE_COMMIT
}

// ── Persist ──────────────────────────────────────────────────
// Many older handlers call persist() and then show a success toast or play a
// sound without reading its result. For the rest of the current task after a
// failed save, success feedback is held back (toast_v2.js and MTSound read
// this flag), so the user sees only the error, never "saved".
function markPersistFailedTick() {
  const host = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : {})
  host.__MT_PERSIST_FAILED_TICK = true
  const clear = () => { host.__MT_PERSIST_FAILED_TICK = false }
  if (typeof setTimeout === 'function') setTimeout(clear, 0)
  else clear()
}

function persist(reason = 'app', options = {}) {
  if (!MT_STORAGE_HYDRATED) {
    console.warn('[Money Tracker] persist skipped before storage hydration')
    return false
  }
  if (typeof MT_DERIVED_MEMO !== 'undefined') MT_DERIVED_MEMO.invalidate(reason)
  const persistHost = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : {})
  if (persistHost.__MT_PERSIST_OVERRIDE && persistHost.__MT_PERSIST_OVERRIDE_ACTIVE !== true) {
    persistHost.__MT_PERSIST_OVERRIDE_ACTIVE = true
    try { return persistHost.__MT_PERSIST_OVERRIDE() } finally { persistHost.__MT_PERSIST_OVERRIDE_ACTIVE = false }
  }
  // Keep the first paint on the persisted ledger snapshot. Any user-initiated
  // save after first paint opts into the full reward-aware calculation, while
  // startup migrations/hydration cannot accidentally move work onto the boot
  // critical path.
  const firstRenderComplete = typeof MT_FIRST_RENDER_DONE !== 'undefined' && MT_FIRST_RENDER_DONE === true
  if (firstRenderComplete && reason !== 'billing-hydration' && reason !== 'feature-hydration') MT_BOOT_FAST_LEDGER = false
  const previousBillingWallets = S.wallets
  if (typeof CreditCardCycles !== 'undefined') S.wallets = CreditCardCycles.prepareBillingMigration({ wallets:S.wallets, transactions:S.transactions, refDate:getTODAY() }).wallets
  const stateCommit = getStateCommit()
  const result = stateCommit
    ? stateCommit.commit({ reason, ...options })
    : { ok: Storage.saveAll(S, options) === true }
  const ok = result.ok === true
  if (!ok) {
    S.wallets = previousBillingWallets
    // Commit preparation may populate caches before storage rejects the write.
    if (typeof MT_DERIVED_MEMO !== 'undefined') MT_DERIVED_MEMO.invalidate('commit-rollback')
    if (result.error) console.error('[Money Tracker] state commit failed:', result.error)
    const conflict = Storage.lastConflict
    try {
      toast(conflict
        ? 'ข้อมูลถูกแก้ไขจากแท็บอื่น กรุณารีโหลดก่อนบันทึกซ้ำ'
        : Storage.lastSaveError?.quota
        ? 'พื้นที่เก็บข้อมูลในเครื่องเต็ม ยังไม่ได้บันทึก ส่งออกข้อมูลสำรองไว้ก่อน แล้วเพิ่มพื้นที่'
        : 'บันทึกไม่สำเร็จ — แนะนำสำรองข้อมูลก่อนลองใหม่', 'error')
    } catch (_) {}
    markPersistFailedTick()
  }
  if (ok) {
    App._renderRevision++
    App._forceRenderOnNext = true
  }
  return ok
}

// Every user-facing mutation must cross one durable commit boundary. Callers
// mutate synchronously, provide a rollback for the in-memory snapshot, and
// only render success UI after persist() confirms the write.
function commitMutation({ mutate, rollback, onSuccess }) {
  const config = arguments[0] || {}
  mutate?.()
  const persistHost = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : {})
  const previousPersistOverride = persistHost.__MT_PERSIST_OVERRIDE
  persistHost.__MT_PERSIST_OVERRIDE = typeof config.persist === 'function' ? config.persist : null
  const committed = persist()
  persistHost.__MT_PERSIST_OVERRIDE = previousPersistOverride
  if (!committed) {
    rollback?.()
    return false
  }
  onSuccess?.()
  return true
}

function cloneCommitValue(value) {
  try { return JSON.parse(JSON.stringify(value)) } catch (_) { return value }
}

function moneyFmt(n) { return S.settings?.hideMoney ? '฿*****' : Calc.fmt(n || 0) }
// moneyFmt() drops the sign. A balance or a net figure can be below zero, so it
// always goes through here: "−฿1,837", never "฿1,837". Hidden money shows no sign.
function signedMoneyFmt(n, { plus = false } = {}) {
  const value = Number(n) || 0
  const sign = S.settings?.hideMoney ? '' : value < 0 ? '−' : plus && value > 0 ? '+' : ''
  return sign + moneyFmt(value)
}

function stripNumberCommas(value) {
  return String(value ?? '').replace(/,/g, '')
}

function formatNumberInputValue(value) {
  const raw = stripNumberCommas(value).trim()
  if (!raw || raw === '-' || raw === '.') return raw
  const n = Number(raw)
  if (!Number.isFinite(n) || Math.abs(n) < 1000) return raw
  const decimals = raw.includes('.') ? raw.split('.')[1]?.length || 0 : 0
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: Math.max(decimals, 8),
  })
}

// The thousands comma is for display only: reading a formatted field returns
// the plain number text. Without this every save handler that does
// parseFloat(el.value) / Number(el.value) breaks on values of 1,000 or more
// (parseFloat('4,500') is 4, Number('4,500') is NaN). The pointerdown strip
// below is not enough: the edited field's blur runs after pointerdown and puts
// the comma back before the button's click handler reads it.
const NATIVE_INPUT_VALUE = typeof HTMLInputElement !== 'undefined'
  ? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  : null
function plainNumberValueOnRead(input) {
  if (!NATIVE_INPUT_VALUE?.get || !NATIVE_INPUT_VALUE?.set || Object.prototype.hasOwnProperty.call(input, 'value')) return
  Object.defineProperty(input, 'value', {
    configurable: true,
    enumerable: true,
    get() { return stripNumberCommas(NATIVE_INPUT_VALUE.get.call(this)) },
    set(v) { NATIVE_INPUT_VALUE.set.call(this, v) },
  })
}

function formatNumberInputsIn(scope = document) {
  const root = scope || document
  root.querySelectorAll?.('input[type="number"], input[data-number-format="auto"]').forEach(input => {
    if (input.type === 'date') return
    if (input.dataset.numberFormatReady === '1') {
      if (document.activeElement !== input) input.value = formatNumberInputValue(input.value)
      return
    }
    input.dataset.numberFormatReady = '1'
    input.dataset.numberFormat = input.dataset.numberFormat || 'auto'
    input.dataset.originalType = input.getAttribute('type') || 'text'
    input.type = 'text'
    plainNumberValueOnRead(input)
    input.inputMode = input.getAttribute('inputmode') || input.inputMode || 'decimal'
    input.value = formatNumberInputValue(input.value)
    input.addEventListener('focus', () => {
      input.value = stripNumberCommas(input.value)
    })
    input.addEventListener('input', () => {
      if (input.value.includes(',')) input.value = stripNumberCommas(input.value)
    })
    input.addEventListener('blur', () => {
      input.value = formatNumberInputValue(input.value)
    })
  })
}

function stripFormattedNumberInputs(scope = document) {
  const root = scope || document
  root.querySelectorAll?.('input[data-number-format="auto"]').forEach(input => {
    if (input.value.includes(',')) input.value = stripNumberCommas(input.value)
  })
}

function readNumberInput(id, fallback = 0) {
  const raw = stripNumberCommas(document.getElementById(id)?.value || '')
  const n = Number(raw)
  return Number.isFinite(n) ? n : fallback
}

document.addEventListener('pointerdown', () => stripFormattedNumberInputs(document), true)
document.addEventListener('submit', () => stripFormattedNumberInputs(document), true)
document.addEventListener('keydown', event => {
  if (event.key === 'Enter') stripFormattedNumberInputs(document)
}, true)

try {
  new MutationObserver(mutations => {
    mutations.forEach(m => m.addedNodes.forEach(node => {
      if (node?.nodeType === 1) formatNumberInputsIn(node)
    }))
  }).observe(document.documentElement, { childList:true, subtree:true })
} catch (_) {}

const APP_ROUTE_PAGES = new Set(['dashboard', 'transactions', 'wallets', 'plan', 'reports', 'more'])
function parseAppHashRoute() {
  const raw = String(location.hash || '').replace(/^#/, '')
  if (!raw) return { page: '', params: new URLSearchParams() }
  const [pageRaw, query = ''] = raw.split('?')
  const page = APP_ROUTE_PAGES.has(pageRaw) ? pageRaw : ''
  return { page, params: new URLSearchParams(query) }
}

function writeAppHashRoute(page) {
  if (!APP_ROUTE_PAGES.has(page)) return
  const reportMonth = page === 'reports' && /^\d{4}-\d{2}$/.test(String(S.rptMonth || '')) ? `?month=${encodeURIComponent(S.rptMonth)}` : ''
  const nextHash = `#${page}${reportMonth}`
  if (location.hash === nextHash) return
  try { history.replaceState(null, '', `${location.pathname}${location.search}${nextHash}`) } catch (_) {}
}

// ── Apply theme ───────────────────────────────────────────────
// Theme mode (docs/UI_DESIGN_SPEC.md §4.10): 'light' | 'dark' | 'system'.
// Older data only has S.settings.darkMode, which still decides the mode until
// the person picks one. 'system' follows prefers-color-scheme live.
const THEME_MODES = ['light', 'dark', 'system']
function themeMode() {
  const mode = S.settings?.themeMode
  return THEME_MODES.includes(mode) ? mode : (S.settings?.darkMode ? 'dark' : 'light')
}
function systemPrefersDark() {
  try { return Boolean(window.matchMedia?.('(prefers-color-scheme: dark)')?.matches) } catch (_) { return false }
}
function effectiveDarkMode() {
  const mode = themeMode()
  return mode === 'system' ? systemPrefersDark() : mode === 'dark'
}
let _systemThemeBound = false
function bindSystemThemeListener() {
  if (_systemThemeBound) return
  let mq = null
  try { mq = window.matchMedia?.('(prefers-color-scheme: dark)') } catch (_) {}
  if (!mq) return
  _systemThemeBound = true
  const onChange = () => {
    if (themeMode() !== 'system') return
    applyTheme()
    App._refreshAppearanceScreen?.()
  }
  if (mq.addEventListener) mq.addEventListener('change', onChange)
  else mq.addListener?.(onChange)
}
function applyTheme() {
  bindSystemThemeListener()
  document.documentElement.classList.toggle('dark', effectiveDarkMode())
  // Calm Minimal is the only look. index.html already paints it from the first frame; this keeps it on
  // if something removed the class.
  document.documentElement.classList.add('ui-v2')
  // Calm Minimal paints the browser bar with the page background token.
  const calmBg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  document.getElementById('meta-theme')?.setAttribute('content', calmBg || (effectiveDarkMode() ? '#0F172A' : '#1E293B'))
}

// ── Toast ─────────────────────────────────────────────────────
let lastToastMeta = { msg: '', type: '', at: 0 }
// opts.action = { label, run }: one button in the toast (e.g. "แก้ไข" after a
// save). A toast with an action stays a little longer and closes on use.
function toast(msg, type = 'info', opts = {}) {
  // The shared toast stack (toast_v2.js) owns every message once it is loaded.
  if (typeof window !== 'undefined' && window.MTToast?.show) return window.MTToast.show(msg, { ...opts, type })
  if ((type === 'success' || type === 'ok') && typeof globalThis !== 'undefined' && globalThis.__MT_PERSIST_FAILED_TICK === true) return null
  const c = document.getElementById('toast-container')
  if (!c) { console[type === 'error' ? 'error' : 'log'](msg); return }
  // The container must sit on <body>, above every sheet and dialog: inside
  // #app (position:fixed, its own stacking context) a toast was hidden behind
  // any sheet appended to <body>. An older cached index.html still has it in
  // #app, so move it once here.
  if (document.body && c.parentElement && c.parentElement !== document.body) document.body.appendChild(c)
  // While a sheet or dialog is open its footer owns the bottom of the screen,
  // so the toast shows at the top instead of covering the sheet's buttons.
  // A sheet that is closing (a save just shut it) no longer counts.
  c.classList?.toggle('cm-toast-top', !!document.querySelector?.('.overlay.open:not(.mt-closing), .v23-confirm-overlay, #mt-action-sheet'))
  const text = String(msg || '')
  const now = Date.now()
  const duplicateVisible = [...c.querySelectorAll('.toast')].some(el => (el.dataset.msg ?? el.textContent) === text && el.classList.contains(type))
  if (duplicateVisible || (lastToastMeta.msg === text && lastToastMeta.type === type && (now - Number(lastToastMeta.at || 0)) < 1200)) return
  lastToastMeta = { msg: text, type, at: now }
  const el = document.createElement('div')
  // Calm Minimal toast (spec §3): ink pill with a tone circle, above the nav.
  const tone = type === 'success' ? ' ok' : type === 'error' ? ' error' : ''
  const glyph = type === 'success' ? 'check' : type === 'error' ? 'x' : (type === 'warn' || type === 'warning') ? 'warn' : 'info'
  el.className = `toast ${type} cm-toast${tone}`
  el.setAttribute('role', type === 'error' ? 'alert' : 'status')
  el.innerHTML = `<span class="cm-toast-ic">${MTIcons.glyph(glyph, 16)}</span><div class="cm-toast-body"></div>`
  // The tone circle carries the meaning, so emoji in the message (literal or
  // a category icon from data) is dropped (docs/EMOJI_ICON_MIGRATION.md).
  el.querySelector('.cm-toast-body').textContent = text.replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu, '').replace(/\s{2,}/g, ' ').trim() || text
  el.dataset.msg = text
  const action = opts && typeof opts.action?.run === 'function' && opts.action.label ? opts.action : null
  if (action) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'cm-toast-action'
    btn.textContent = String(action.label)
    btn.onclick = event => { event?.stopPropagation?.(); el.remove(); try { action.run() } catch (err) { console.error('toast action failed', err) } }
    el.appendChild(btn)
  }
  el.onclick = () => el.remove()
  c.appendChild(el)
  setTimeout(() => el.remove(), action ? 5000 : 3000)
}

// ── Overlay helpers ───────────────────────────────────────────
// Pending close-animation timers keyed by overlay id
const overlayCloseTimers = {}

const App = {
  // Deferred feature modules access state through this narrow bridge. Keep the
  // mutable state lexical instead of exposing the full object as window.S.
  _getState() { return S },
  saveAll(reason = 'app', options = {}) { return persist(reason, options) },
  showStorageRecoveryNotice() {
    const existing = document.getElementById('mt-storage-recovery-notice')
    const status = Storage.hydrationStatus
    if (!status?.recoveryMode) {
      existing?.remove()
      return
    }
    if (existing || !document.body) return
    const notice = document.createElement('section')
    notice.id = 'mt-storage-recovery-notice'
    notice.className = 'cm-card pad'
    // Clear of the iOS status bar (P2-18).
    notice.style.cssText = 'margin:calc(var(--safe-t, 0px) + 12px) 16px 12px;border:1px solid var(--amber);'

    const title = document.createElement('strong')
    title.textContent = 'ข้อมูลบางส่วนอ่านไม่ได้'
    title.style.color = 'var(--amber)'
    const detail = document.createElement('p')
    detail.textContent = `ระบบเก็บข้อมูลต้นฉบับไว้แล้ว: ${(status.corruptCollections || []).join(', ') || 'ไม่ทราบชุดข้อมูล'}. กรุณาส่งออกหรือกู้คืน backup ก่อนทำรายการต่อ`
    detail.style.cssText = 'margin:8px 0;color:var(--muted);font-size:var(--label-fs,12px);'
    const actions = document.createElement('div')
    actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;'
    const makeButton = (label, className, handler) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = className
      button.textContent = label
      button.addEventListener('click', handler)
      return button
    }
    actions.append(
      makeButton('ส่งออกข้อมูล', 'cm-btn sm', () => App.exportData?.()),
      makeButton('ไปกู้คืน backup', 'cm-btn ghost sm', () => App.showPage?.('more')),
      makeButton('รีเซ็ตชุดข้อมูล', 'cm-btn danger-soft sm', () => App.resetData?.()),
    )
    notice.append(title, detail, actions)
    document.getElementById('app')?.prepend(notice)
  },
  openOverlay(id) {
    clearTimeout(overlayCloseTimers[id])
    delete overlayCloseTimers[id]
    const el = document.getElementById(id)
    if (!el) return
    el.classList.remove('mt-closing')
    el.classList.add('open')
    // A pending "เลิกทำ" bar would cover the sheet's fields: settle it (P1-14).
    App._commitPendingUndo?.()
    // A toast still showing moves to the top so the sheet's buttons stay clear.
    document.getElementById('toast-container')?.classList.add('cm-toast-top')
    if (id === 'overlay-add-tx') {
      document.getElementById('fab')?.classList.add('fab-open')
    }
  },
  closeOverlay(id) {
    if (id === 'overlay-add-tx') {
      document.getElementById('fab')?.classList.remove('fab-open')
    }
    if (id === 'overlay-tx-detail') S.deleteConfirm = false
    const el = document.getElementById(id)
    if (!el?.classList.contains('open')) return
    App._suppressNextSubScreenAnimationUntil = Date.now() + 700
    clearTimeout(overlayCloseTimers[id])
    el.classList.add('mt-closing')
    const syncToastTop = () => {
      const hasOpenLayer = !!document.querySelector?.('.overlay.open:not(.mt-closing), .v23-confirm-overlay, #mt-action-sheet, .cm-rk-layer.is-sheet')
      document.getElementById('toast-container')?.classList.toggle('cm-toast-top', hasOpenLayer)
    }
    syncToastTop()
    overlayCloseTimers[id] = setTimeout(() => {
      el.classList.remove('open', 'mt-closing')
      delete overlayCloseTimers[id]
      syncToastTop()
    }, 380)
  },
  openSubScreen(html, opts = {}) {
    const ss = document.getElementById('sub-screen')
    if (!ss) return
    ss.innerHTML = html
    formatNumberInputsIn(ss)
    App._bindSubBackLongPress(ss)
    // Left-edge swipe-right to go back — attach once per element lifetime
    if (!ss._edgeSwipeReady) {
      ss._edgeSwipeReady = true
      let _eX = 0, _eY = 0, _eActive = false
      ss.addEventListener('touchstart', e => {
        const t = e.touches[0]
        _eX = t.clientX; _eY = t.clientY
        _eActive = t.clientX < 28
      }, { passive: true })
      ss.addEventListener('touchend', e => {
        if (!_eActive) return
        _eActive = false
        const t = e.changedTouches[0]
        if (t.clientX - _eX > 80 && Math.abs(t.clientY - _eY) < 60)
          ss.querySelector('.sub-header .btn-icon')?.click()
      }, { passive: true })
    }
    const suppressFromRecentSheet = opts.animate === undefined && Date.now() < Number(App._suppressNextSubScreenAnimationUntil || 0)
    const suppressAnimation = opts.animate === false || suppressFromRecentSheet
    ss.classList.toggle('no-page-slide', suppressAnimation)
    if (suppressFromRecentSheet) App._suppressNextSubScreenAnimationUntil = 0
    ss.classList.remove('open')
    void ss.offsetHeight
    ss.classList.add('open')
  },
  _bindSubBackLongPress(ss) {
    const backBtn = ss?.querySelector('.sub-header .btn-icon')
    if (!backBtn || backBtn._mtLongBackReady) return
    backBtn._mtLongBackReady = true
    backBtn.title = backBtn.title || 'กดค้างเพื่อกลับหน้าหลัก'
    if (!backBtn.getAttribute('aria-label')) backBtn.setAttribute('aria-label', 'ย้อนกลับ กดค้างเพื่อกลับหน้าหลัก')

    let timer = null
    let longPressed = false
    let startX = 0
    let startY = 0

    const clear = () => {
      if (timer) clearTimeout(timer)
      timer = null
    }

    backBtn.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      clear()
      longPressed = false
      startX = e.clientX
      startY = e.clientY
      timer = setTimeout(() => {
        timer = null
        longPressed = true
        try { navigator.vibrate?.(12) } catch (_) {}
        App.closeSubScreen()
      }, 1000)
    }, { passive: true })

    backBtn.addEventListener('pointermove', e => {
      if (!timer) return
      if (Math.abs(e.clientX - startX) > 12 || Math.abs(e.clientY - startY) > 12) clear()
    }, { passive: true })

    ;['pointerup', 'pointercancel', 'pointerleave'].forEach(type => {
      backBtn.addEventListener(type, clear, { passive: true })
    })

    backBtn.addEventListener('click', e => {
      if (!longPressed) return
      longPressed = false
      e.preventDefault()
      e.stopImmediatePropagation()
    }, true)
  },
  closeSubScreen() {
    document.getElementById('sub-screen')?.classList.remove('open')
    App.render()
  },
  toggleHideMoney() { S.settings.hideMoney = !S.settings.hideMoney; persist(); App.render() },
  _syncPageChrome(page = S.page) {
    const current = APP_ROUTE_PAGES.has(page) ? page : 'dashboard'
    const isDashboard = current === 'dashboard'
    const isTransactions = current === 'transactions'
    // The + button is part of the tab bar: the same on every page, so
    // nothing here (or anywhere else) shows or hides it.
    document.body.classList.toggle('is-dashboard', isDashboard)
    document.body.classList.toggle('is-transactions', isTransactions)
  },
  refreshDashboard() {
    try { App.recalculateWalletBalances?.({ save:false, recordSnapshot:true }) } catch (_) {}
    if (S.page === 'dashboard') App.renderDashboard?.()
    else App.render?.()
    try { App.showToast?.('รีเฟรชข้อมูลล่าสุดแล้ว', 'success') || toast('รีเฟรชข้อมูลล่าสุดแล้ว', 'success') } catch (_) {}
    try {
      return Promise.resolve(App.refreshMarketPrices?.()).finally(() => {
        try { App.recalculateWalletBalances?.({ save:false, recordSnapshot:true }) } catch (_) {}
        if (S.page === 'dashboard') App.renderDashboard?.()
      })
    } catch (_) {
      return Promise.resolve()
    }
  },
  closeAddTx() {
    App.closeOverlay('overlay-add-tx')
    S.txMode = 'add'
    S.editingTxId = null
    S.tx = {
      ...(S.tx || {}),
      step: 'amount',
      type: 'expense',
      amount: '0',
      walletId: '',
      toWalletId: '',
      categoryId: '',
      merchant: '',
      note: '',
      date: getTODAY(),
      isRecurring: false,
      isInstallment: false,
      installmentMonths: '',
      rewardRuleIds: [],
      txSuggestedFields: {},
      rewardEstimate: null,
      rewardIncludePoints: true,
      rewardIncludeCashback: true,
    }
  },

  // ── Navigation ────────────────────────────────────────────
  _renderRevision: 0,
  _lastPageRenderKey: '',
  _forceRenderOnNext: false,
  _pageRenderKey(page = S.page) {
    const filters = page === 'transactions'
      ? [S.txMonth, S.txType, S.txSearch, S.txWalletFilter, S.txCategoryFilter, S.txAmtMin, S.txAmtMax, S.txListLimit]
      : page === 'reports'
        ? [S.rptMonth, S.rptView]
        : []
    return `${page}|${App._renderRevision}|${JSON.stringify(filters)}`
  },
  // Settings (route "more") sits behind the avatar, not in the tab bar. It
  // remembers the tab it was opened from: that tab stays lit, and Back (the
  // button or the browser gesture) returns to it.
  _settingsFrom: 'dashboard',
  _navTab(page = S.page) { return page === 'more' ? App._settingsFrom : page },
  _trackSettingsPage(from, to) {
    if (to === 'more' && from !== 'more') {
      App._settingsFrom = from
      App._settingsLayer = !!App._backLayers
      App._backLayers?.push()
      const box = document.getElementById('more-content')
      if (box) box.scrollTop = 0
    } else if (to !== 'more' && App._settingsLayer) {
      App._settingsLayer = false
      App._backLayers?.pop()
    }
  },
  closeSettings() { App.showPage(App._settingsFrom) },
  // The avatar in every tab header. The demo has no account, so it gets a plain button.
  _avatarSlot() {
    return window.MTAuthSync?.accountMenuHtml
      ? `<span class="mt-account-slot">${window.MTAuthSync.accountMenuHtml()}</span>`
      : `<button type="button" class="wallet-head-btn" aria-label="บัญชีและตั้งค่า" onclick="App.showPage('more')">${window.MTIcons?.glyph('menu', 22) || ''}</button>`
  },
  showPage(page) {
    page = APP_ROUTE_PAGES.has(page) ? page : 'dashboard'
    // Leaving the page settles a pending undo; its bar would follow otherwise (P1-14).
    if (page !== S.page) App._commitPendingUndo?.()
    App._trackSettingsPage(S.page, page)
    App._trackReportDetail?.(page)
    S.page = page
    // The app never reopens on the settings page.
    try { if (page !== 'more') localStorage.setItem('mt_last_page', page) } catch (_) {}
    if (!App._suppressHashRoute) writeAppHashRoute(page)
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'))
    document.getElementById('page-' + page)?.classList.add('active')
    document.querySelectorAll('.nav-btn[data-tab]').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === App._navTab(page))
      if (b.dataset.tab === page) b.setAttribute('aria-current', 'page')
      else b.removeAttribute('aria-current')
    })
    App._syncPageChrome(page)
    const renderKey = App._pageRenderKey(page)
    const shouldRender = App._forceRenderOnNext || App._lastPageRenderKey !== renderKey
    App._forceRenderOnNext = false
    if (!shouldRender) return
    App.render()
    App._lastPageRenderKey = App._pageRenderKey(page)
  },

  render() {
    const renders = {
      dashboard:    App.renderDashboard,
      transactions: App.renderTransactions,
      wallets:      App.renderWallets,
      plan:         App.renderPlan,
      reports:      App.renderReports,
      more:         App.renderMore,
    }
    renders[S.page]?.()
    formatNumberInputsIn(document)
  },

  // Page renderers are defined in the feature blocks below:
  // dashboard / transactions / wallets / plan / reports / more (settings)

  toggleDark() {
    App.setThemeMode(effectiveDarkMode() ? 'light' : 'dark')
  },

  isDarkMode() { return effectiveDarkMode() },
  themeMode() { return themeMode() },

  setThemeMode(mode) {
    if (!THEME_MODES.includes(mode)) return
    S.settings.themeMode = mode
    // Keep the legacy flag equal to what is on screen, for flag-off screens and older versions.
    S.settings.darkMode = effectiveDarkMode()
    persist(); applyTheme(); App.renderMore()
    App._refreshAppearanceScreen?.()
  },

  // Data backup/import helpers are defined in later storage-sync blocks.

  // Budget screen and add-transaction flow are defined in later UI blocks.
  
  _setTxType(type) {
    S.tx.type = type
    S.txSuggestedFields ||= {}
    S.tx.categoryId = ''
    if (type === 'transfer') {
      S.tx.merchant = ''
      S.tx.isRecurring = false
      S.tx.isInstallment = false
      App._applyLatestTransferDefault?.()
      App._normalizeTransferDraft?.()
    } else if (type !== 'expense') {
      S.tx.isRecurring = false
      S.tx.isInstallment = false
    }
    App._renderAddTxAmount()
  },

  _numpad(key) {
    let v = S.tx.amount
    if (key === '⌫') {
      if (v.length > 1) {
        v = v.slice(0, -1)
      } else if (v === '0' && S.tx.calcOp) {
        // backspace on empty right operand → cancel the operator
        S.tx.amount = S.tx.calcLeft || '0'
        S.tx.calcOp = ''
        S.tx.calcLeft = ''
        if (!App._syncAddTxAmountUI?.()) App._renderAddTxAmount()
        return
      } else {
        if (v === '0') App._padReject?.()
        v = '0'
      }
    } else if (key === '.') {
      if (!v.includes('.')) v += '.'
      else App._padReject?.()
    } else {
      if (v === '0') v = key
      else {
        const parts = (v + key).split('.')
        if (parts[0].length <= 10 && (parts[1] === undefined || parts[1].length <= 2)) v += key
        else App._padReject?.()
      }
    }
    S.tx.amount = v
    if (!App._syncAddTxAmountUI?.()) App._renderAddTxAmount()
  },

  _goToDetail() {
    App._evalCalc?.()
    if (!parseFloat(S.tx.amount)) { toast('กรุณาระบุจำนวนเงิน', 'error'); return }
    if (S.tx.type === 'transfer') App._normalizeTransferDraft?.()
    S.tx.step = 'detail'
    App._renderAddTxDetail()
  },

  _txField(field, val) { S.tx[field] = val },
  // From the full form only the amount is edited; the rest stays there.
  _backToAmount()      { S.tx.step = 'amount'; S.tx._amountOnly = true; App._renderAddTxAmount() },

  // ─────────────────────────────────────────────────────────
  // TRANSACTION DETAIL
  // ─────────────────────────────────────────────────────────
  openTxDetail(id) {
    S.selectedTxId = id
    S.deleteConfirm = false
    const h2 = document.querySelector('#overlay-tx-detail .sheet-header h2')
    if (h2) h2.textContent = 'รายละเอียด'
    App._renderTxDetail()
    App.openOverlay('overlay-tx-detail')
  },

  deleteTx() { S.deleteConfirm = true; App._renderTxDetail() },
  _cancelDelete() { S.deleteConfirm = false; App._renderTxDetail() },

  // Wallet form is defined in later wallet / credit-card blocks.
  

  // ─────────────────────────────────────────────────────────
  // CC PAYMENT
  // ─────────────────────────────────────────────────────────
  openCCPay(cardId, editingTxId = '', statementId = '') {
    S.payingCardId = cardId
    S.editingCCPaymentId = editingTxId || null
    const card    = S.wallets.find(w => w.id === cardId)
    const editingTx = editingTxId
      ? (S.transactions || []).find(t => t.id === editingTxId && t.type === 'cc_payment')
      : null
    if (editingTxId && !editingTx) {
      toast('ไม่พบรายการชำระบัตรที่ต้องการแก้ไข', 'error')
      return
    }
    if (!card || card.type !== 'credit') return
    const billing = App.getCreditCardBillingState?.(card)
    const selected = billing?.statements.find(st=>st.id === (statementId || editingTx?.statementId)) || billing?.payableStatements[0] || billing?.openStatement
    S.payingStatementId = selected?.id || ''
    const due     = App.getCreditCardDueInfo?.(card)
    const owed    = editingTx
      ? Math.max(0, Number(editingTx.amount || 0))
      : Math.max(0, Number(selected?.balanceDue ?? due?.amount ?? creditDebtBalance(card)))
    const sources = S.wallets.filter(w => w.id !== cardId && isCCPaymentSourceWallet(w))
    // P1-13: start on the wallet that last paid this card, else the first
    // money wallet (the app's primary), so "ชำระ" works without a pick.
    const sourceIds = new Set(sources.filter(w => !w.archived).map(w => w.id))
    const lastPay = (S.transactions || [])
      .filter(t => t.type === 'cc_payment' && t.toWalletId === cardId && sourceIds.has(t.walletId))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || Number(b.createdSequence || 0) - Number(a.createdSequence || 0))[0]
    const preselectId = editingTx?.walletId || lastPay?.walletId || sources.find(w => sourceIds.has(w.id))?.id || ''
    const esc = MTSafeRender.escapeHtml
    const hasDiscount = !!editingTx && Number(editingTx.discountAmount || 0) > 0
    const cashAmount = editingTx ? Number(editingTx.cashAmount ?? editingTx.amount ?? 0) : owed
    const discountAmount = editingTx ? Number(editingTx.discountAmount || 0) : 0
    const title = editingTx ? 'บันทึกการแก้ไข' : 'ชำระบัตรเครดิต'
    const I = window.MTIcons

    const payMoney = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
    const signedPayMoney = n => `${Number(n || 0) < 0 && !S.settings?.hideMoney ? '−' : ''}${payMoney(n)}`
    const calmStatementOptions = (billing?.statements || []).filter(st=>st.balanceDue>0 || st.id===selected?.id).map(st=>`<option value="${esc(st.id)}"${st.id===selected?.id?' selected':''}>${App._ccRangeLabel ? App._ccRangeLabel(st.start, st.end) : `${esc(st.start)} – ${esc(st.end)}`} · ${payMoney(st.balanceDue)}</option>`).join('')
    // One sheet, half the screen (r272): the amount is the field itself, then the
    // account and the date. Native pickers lie invisible over their rows.
    // Calm (r215) ids and handlers are unchanged.
    App._ccPayOwed = owed
    const pick = `onclick="try{this.showPicker?.()}catch(_){}"`
    const parts = editingTx ? '' : [[1, 'เต็มยอด'], [0.5, 'ครึ่งหนึ่ง']].map(([part, label]) => `<button type="button" class="cm-chip" data-part="${part}" aria-pressed="false" onclick="App.setCCPayPart(${part})">${label}</button>`).join('')
    const calmHtml = `
      <div class="cc-pay-hero">
        <label class="cc-pay-round"${calmStatementOptions ? '' : ' hidden'}><span id="cc-pay-round-text"></span>${I.glyph('chevD', 16)}<select id="cc-pay-statement" class="cc-pay-cover" aria-label="รอบที่ชำระ" onchange="App.selectCCPayStatement(this.value)">${calmStatementOptions}</select></label>
        <div class="cm-hero md cc-pay-owed"><span class="cm-baht" aria-hidden="true">฿</span><span class="cc-pay-grow" id="cc-pay-grow"><input type="text" inputmode="decimal" autocomplete="off" id="cc-pay-amount" class="${S.settings?.hideMoney ? 'is-masked' : ''}" aria-label="ยอดที่ชำระ" placeholder="0" value="${owed > 0 ? owed.toLocaleString('en-US', { maximumFractionDigits: 2 }) : ''}" oninput="App.updateCCPayPreview()" onfocus="this.select()" onblur="this.value=App._ccPayFormat(this.value);App.updateCCPayPreview()"></span><button type="button" class="cc-pay-clear-btn" aria-label="ล้างยอดที่ชำระ" onclick="App.clearCCPayAmount()">${I.glyph('x', 16)}</button></div>
        <span class="cm-badge" id="cc-pay-due" hidden></span>
      </div>
      <div class="cm-chips cc-pay-chips" role="group" aria-label="ยอดที่ชำระ">${parts}<button type="button" class="cm-chip${hasDiscount ? ' on' : ''}" id="cc-pay-has-discount" aria-pressed="${hasDiscount ? 'true' : 'false'}" onclick="App.toggleCCPayDiscount()">มีส่วนลด</button></div>
      <div id="cc-pay-discount-fields" class="cc-pay-discount-fields" style="display:${hasDiscount ? '' : 'none'}">
        <div class="form-group"><label class="form-label" for="cc-pay-discount">ส่วนลด (฿)</label><input class="form-input" type="text" inputmode="decimal" id="cc-pay-discount" placeholder="0" value="${discountAmount}" oninput="App.updateCCPayPreview()"></div>
        <div class="form-group"><label class="form-label" for="cc-pay-cash-amount">เงินที่จ่ายจริง (฿)</label><input class="form-input" type="text" inputmode="decimal" id="cc-pay-cash-amount" placeholder="0" value="${cashAmount}" oninput="App.updateCCPayPreview('cash')"></div>
      </div>
      <div class="cm-card cc-pay-card">
        <label class="cm-row cc-pay-pick">${I.tile('wallet', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title" id="cc-pay-wallet-name"></span><span class="cm-row-sub" id="cc-pay-wallet-after"></span></span><span class="cm-chev">${I.glyph('chevD', 18)}</span><select class="cc-pay-cover" id="cc-pay-wallet" aria-label="จ่ายจาก" onchange="App.updateCCPayPreview()"><option value="">เลือกกระเป๋า</option>${sources.map(w => `<option value="${esc(w.id)}"${preselectId === w.id ? ' selected' : ''}>${esc(w.name)} (${signedPayMoney(w.balance)})</option>`).join('')}</select></label>
        <label class="cm-row cc-pay-pick">${I.tile('calendar', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title" id="cc-pay-date-text"></span><span class="cm-row-sub">วันที่ชำระ</span></span><span class="cm-chev">${I.glyph('chevD', 18)}</span><input class="cc-pay-cover" type="date" id="cc-pay-date" value="${esc(editingTx?.date || getTODAY())}" aria-label="วันที่ชำระ" ${pick} onchange="App.updateCCPayPreview()"></label>
      </div>
      <div class="cc-pay-summary" id="cc-pay-preview" aria-live="polite"></div>
      ${editingTx ? '' : `<div class="cc-pay-slide" id="cc-pay-slide" data-state="idle">
        <span class="cc-pay-slide-fill" aria-hidden="true"></span>
        <span class="cc-pay-slide-mark" aria-hidden="true"></span>
        <span class="cc-pay-slide-label" aria-hidden="true">เลื่อนเพื่อชำระ</span>
        <button type="button" class="cc-pay-slide-knob" aria-label="ชำระ: เลื่อนไปทางขวา หรือกด Enter เพื่อยืนยัน">${I.glyph('chevR', 22)}<svg class="cc-pay-slide-spin" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M12 4a8 8 0 1 1-8 8"/></svg>${I.glyph('check', 24)}</button>
      </div>`}
      <button type="button" class="cm-btn cc-pay-submit${editingTx ? '' : ' is-fallback'}" id="cc-pay-submit" data-editing="${editingTx ? '1' : ''}" data-slide="${editingTx ? '' : '1'}" onclick="App.saveCCPay()">${editingTx ? title : 'ยืนยันด้วยปุ่มแทน'}</button>`

    document.getElementById('cc-pay-content').innerHTML = calmHtml
    const heading = document.querySelector('#overlay-cc-pay .sheet-header h2')
    if (heading) heading.textContent = `${editingTx ? 'แก้การชำระ' : 'ชำระ'} ${card.name}`

    App.updateCCPayPreview()
    App.openOverlay('overlay-cc-pay')
    App._bindCCPaySlide?.()
  },

  selectCCPayStatement(statementId) {
    S.payingStatementId = statementId
    const card = S.wallets.find(w=>w.id===S.payingCardId)
    const st = App.getCreditCardBillingState(card).statements.find(st=>st.id===statementId)
    if (st) document.getElementById('cc-pay-amount').value = App._ccPayFormat(st.balanceDue)
    App.updateCCPayPreview()
  },

  _ccPayFormat(value) {
    const n = Number(String(value ?? '').replace(/,/g, ''))
    return n > 0 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(value || '')
  },

  _ccPayStatement() {
    const card = S.wallets.find(w => w.id === S.payingCardId)
    return App.getCreditCardBillingState?.(card)?.statements.find(st => st.id === S.payingStatementId) || null
  },

  _ccPayRoundOwed() {
    return Math.max(0, Number(App._ccPayStatement()?.balanceDue ?? App._ccPayOwed ?? 0) || 0)
  },

  // The whole balance of the chosen round, or a part of it.
  setCCPayPart(part) {
    const field = document.getElementById('cc-pay-amount')
    if (!field) return
    field.value = App._ccPayFormat(Math.round(App._ccPayRoundOwed() * part * 100) / 100)
    // Clears an earlier error message the same way typing does.
    field.dispatchEvent(new Event('input', { bubbles: true }))
  },

  // The words on top of the pickers: which round, which account, which day.
  _syncCCPayLabels(amount, cashAmount) {
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; return el }
    const payMoney = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
    const st = App._ccPayStatement()
    set('cc-pay-round-text', st ? `รอบ ${App._ccRangeLabel ? App._ccRangeLabel(st.start, st.end) : `${st.start} – ${st.end}`}` : 'ยอดบัตร')
    const due = document.getElementById('cc-pay-due')
    if (due) {
      const days = Number(st?.daysLeft)
      due.hidden = !(st?.balanceDue > 0) || !Number.isFinite(days) || days > 7
      due.className = `cm-badge ${days < 0 ? 'expense' : 'amber'}`
      due.textContent = days < 0 ? `เลยกำหนด ${-days} วัน` : days === 0 ? 'ครบกำหนดวันนี้' : `อีก ${days} วัน`
    }
    const grow = document.getElementById('cc-pay-grow')
    if (grow) grow.dataset.value = document.getElementById('cc-pay-amount')?.value || '0'
    document.querySelectorAll('#cc-pay-content [data-part]').forEach(chip => {
      const want = Math.round(App._ccPayRoundOwed() * Number(chip.dataset.part) * 100) / 100
      chip.hidden = !(want > 0)
      chip.setAttribute('aria-pressed', String(want > 0 && Math.abs(want - amount) < 0.005))
    })
    const walletId = document.getElementById('cc-pay-wallet')?.value
    const wallet = S.wallets.find(w => w.id === walletId)
    set('cc-pay-wallet-name', wallet ? wallet.name : 'เลือกกระเป๋า')
    // Same balance rule as saveCCPay, so the warning and the refusal agree.
    const left = wallet ? Math.round((Number(App.getAvailableCashBalance?.(walletId, { excludeTxId: S.editingCCPaymentId || '' }) ?? wallet.balance) - cashAmount) * 100) / 100 : 0
    const after = set('cc-pay-wallet-after', !wallet ? 'จ่ายจาก' : left < 0 ? `ยอดไม่พอ ขาด ${payMoney(-left)}` : `หลังจ่ายเหลือ ${payMoney(left)}`)
    after?.classList.toggle('cm-out', !!wallet && left < 0)
    const date = document.getElementById('cc-pay-date')?.value || ''
    const [y, m, d] = date.split('-').map(Number)
    const shown = d ? new Date(y, m - 1, d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }) : 'เลือกวันที่'
    set('cc-pay-date-text', date === getTODAY() ? `วันนี้ · ${shown}` : shown)
  },

  clearCCPayAmount() {
    const amountEl = document.getElementById('cc-pay-amount')
    if (!amountEl) return
    amountEl.value = ''
    App.updateCCPayPreview()
    amountEl.focus()
  },

  updateCCPayPreview(source = '') {
    const parsePayNumber = value => Number(String(value || '0').replace(/,/g, '')) || 0
    const amountEl = document.getElementById('cc-pay-amount')
    const hasDiscountEl = document.getElementById('cc-pay-has-discount')
    const discountFields = document.getElementById('cc-pay-discount-fields')
    const discountEl = document.getElementById('cc-pay-discount')
    const cashEl = document.getElementById('cc-pay-cash-amount')
    const preview = document.getElementById('cc-pay-preview')
    const amount = Math.max(0, parsePayNumber(amountEl?.value))
    const hasDiscount = !!hasDiscountEl?.classList?.contains('on')
    if (discountFields) discountFields.style.display = hasDiscount ? '' : 'none'
    let discount = hasDiscount ? Math.max(0, parsePayNumber(discountEl?.value)) : 0
    if (discount > amount) discount = amount
    if (discountEl && hasDiscount && Number(discountEl.value || 0) !== discount) discountEl.value = discount
    if (cashEl) {
      if (!hasDiscount) cashEl.value = amount || ''
      else if (source !== 'cash') cashEl.value = Math.max(0, amount - discount)
      else {
        const cashAmount = Math.max(0, parsePayNumber(cashEl.value))
        const nextDiscount = Math.max(0, amount - cashAmount)
        if (discountEl) discountEl.value = Math.min(amount, nextDiscount)
      }
    }
    const cashAmount = hasDiscount ? Math.max(0, parsePayNumber(cashEl?.value)) : amount
    const card = S.wallets.find(w=>w.id===S.payingCardId)
    const old = S.editingCCPaymentId ? S.transactions.find(t=>t.id===S.editingCCPaymentId) : null
    const remainingDebt = Number(App.getCreditCardBillingState?.(card)?.postedDebt || 0) + (old && App._isPostedTx(old) ? Number(old.amount || 0) : 0)
    const carryCredit = Math.max(0, Math.round((amount-remainingDebt)*100)/100)
    const finalDiscount = hasDiscount ? Math.max(0, Math.min(amount, amount - cashAmount)) : 0
    const payMoney = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
    const submit = document.getElementById('cc-pay-submit')
    if (submit && !submit.dataset.editing && !submit.dataset.slide) submit.textContent = cashAmount > 0 ? `ชำระ ${payMoney(cashAmount)}` : 'ชำระบัตรเครดิต'
    App._syncCCPaySlide?.(cashAmount)
    App._syncCCPayLabels(amount, cashAmount)
    const roundLeft = old ? 0 : Math.max(0, Math.round((App._ccPayRoundOwed() - amount) * 100) / 100)
    if (preview) {
      const line = (label, value, cls = '') => `<div class="cc-pay-line${cls}"><span>${label}</span><b>${value}</b></div>`
      // Only what the amount above does not already say.
      preview.innerHTML = (finalDiscount > 0 ? line('เงินออกจากกระเป๋า', payMoney(cashAmount)) + line('ประหยัดจากโปร', payMoney(finalDiscount), ' is-income') : '')
        + (amount > 0 && roundLeft > 0 ? line('รอบนี้ยังค้าง', payMoney(roundLeft)) : '')
        + (carryCredit > 0 ? line('เครดิตล่วงหน้า', payMoney(carryCredit), ' is-note') : '')
    }
  },

  toggleCCPayDiscount() {
    const btn = document.getElementById('cc-pay-has-discount')
    if (!btn) return
    const on = !btn.classList.contains('on')
    btn.classList.toggle('on', on)
    btn.setAttribute('aria-pressed', on ? 'true' : 'false')
    App.updateCCPayPreview()
  },

  // Credit-card detail screen is defined in later credit-card blocks.

  _findCat(id) {
    if (!id) return null
    return [...S.categories.expense, ...S.categories.income].find(c => c.id === id)
  },

  _txTypeLabel(type) {
    const m = { expense:'รายจ่าย', income:'รายรับ', transfer:'โอน', cc_payment:'ชำระบัตร', bnpl_payment:'จ่าย BNPL', investment_buy:'ซื้อสินทรัพย์', investment_sell:'ขายสินทรัพย์', investment_adjust:'ปรับหน่วยลงทุน' }
    return m[type] || type
  },
}

let MT_FIRST_RENDER_DONE = false
const MT_RENDER_COORDINATOR = window.MTDerivedRuntime?.createRenderCoordinator?.({
  schedule: callback => requestAnimationFrame(callback),
  render: reasons => {
    if (!MT_STORAGE_HYDRATED) return
    const renderStart = performance.now()
    const isFirstRender = !MT_FIRST_RENDER_DONE
    App._suppressScreenAnimations = !isFirstRender
    try { App.showPage(S.page) } finally { App._suppressScreenAnimations = false }
    if (MT_FIRST_RENDER_DONE) return
    MT_FIRST_RENDER_DONE = true
    window.MTBoot?.mark?.('app.firstRender.done', {
      page: S.page,
      reasons,
      duration: Math.round((performance.now() - renderStart) * 10) / 10,
    })
    requestAnimationFrame(() => requestAnimationFrame(() => requestHideBootScreen('first-render')))
    const scheduleBootReconciliation = typeof setTimeout === 'function' ? setTimeout : null
    scheduleBootReconciliation?.(() => {
      const reconcileBootLedger = () => {
        MT_BOOT_FAST_LEDGER = false
        try {
          App.recalculateWalletBalances?.({ save: false, recordSnapshot: true })
          App.requestRender?.('ledger-reconciled')
        } catch (_) {}
      }
      if (typeof requestIdleCallback === 'function') requestIdleCallback(reconcileBootLedger, { timeout: 2000 })
      else reconcileBootLedger()
    }, 3500)
  },
}) || { request() { if (MT_STORAGE_HYDRATED) App.showPage(S.page) } }
App.requestRender = reason => {
  App._forceRenderOnNext = true
  return MT_RENDER_COORDINATOR.request(reason)
}
// Opens a screen that lives in a module loaded after the first paint. A slow
// load says so, and a failed one says so with a retry: the button never looks dead.
App.ensureFeatureAndCall = function(group, method, args = []) {
  const invoke = () => {
    const fn = App[method]
    if (typeof fn !== 'function') throw new Error(`${method} is missing`)
    return fn(...args)
  }
  const loader = window.MTFeatureLoader
  let waiting = null
  const slow = loader?.load && !loader.ready?.(group)
    ? setTimeout(() => { waiting = toast('กำลังเปิด…', 'loading', { force: true }) }, 400)
    : 0
  const settle = () => { clearTimeout(slow); waiting?.dismiss?.() }
  return Promise.resolve(loader?.load ? loader.load(group) : true).then(invoke).then(result => { settle(); return result }, error => {
    settle()
    console.warn(`[Money Tracker] optional feature ${group} failed`, error)
    toast('เปิดหน้านี้ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่', 'error', { force: true, action: { label: 'ลองใหม่', run: () => App.ensureFeatureAndCall(group, method, args) } })
    return undefined
  })
}
App.invalidateDerivedState = reason => MT_DERIVED_MEMO.invalidate(reason)

