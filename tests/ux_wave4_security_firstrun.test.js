const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { calmClassList, calmDocumentElement, withCalmIcons } = require('./helpers/calm_env')

// UX/UI audit r257, Wave 4: security, sync and first run (P0-21, P1-29..31).
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const lockSrc = read('app_lock.js')
const authSrc = read('auth_sync.js')
const appSrc = read('app_v2.js')
const onboardingSrc = read('onboarding.js')
const storageSrc = read('storage_v2.js')
const rescueSrc = read('rescue.html')
const notifSrc = read('notifications_v2.js')

function fakeEl (id = '') {
  const el = {
    id, tagName: 'DIV', inert: false, innerHTML: '', textContent: '', disabled: false, style: {}, dataset: {},
    classList: calmClassList([]),
    children: [],
    setAttribute () {}, removeAttribute () {}, focus () {}, remove () {},
    querySelector: () => fakeEl(),
    querySelectorAll: () => [],
    appendChild (child) { el.children.push(child); return child },
  }
  return el
}

// Runs app_lock.js with a small DOM. Timers run at once so the flows finish.
function lockHarness (config) {
  const storage = new Map([['mt_app_lock', JSON.stringify(config)]])
  const appEl = fakeEl('app')
  const sheetEl = fakeEl('sheet-on-body')
  const toastEl = fakeEl('toast-container')
  const body = fakeEl('body')
  body.children.push(toastEl, appEl, sheetEl)
  let overlay = null
  const toasts = []
  const document = {
    visibilityState: 'visible',
    documentElement: calmDocumentElement(),
    body,
    getElementById: id => (id === 'mt-app-lock' ? overlay : null),
    createElement: () => { overlay = fakeEl('mt-app-lock'); return overlay },
    querySelector: () => null,
    addEventListener () {},
  }
  const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) }
  const context = vm.createContext({
    document, localStorage, sessionStorage: localStorage, TextEncoder, Date, Math, JSON, Promise, Number, String, Array, Uint8Array,
    crypto: require('node:crypto').webcrypto, btoa, atob,
    setTimeout: fn => { fn(); return 0 }, clearTimeout () {}, setInterval: () => 0, clearInterval () {},
    navigator: {}, console,
    addEventListener () {},
    toast: (msg, type) => toasts.push({ msg, type }),
    App: { renderMore () {}, openSubScreen () {} },
  })
  context.window = context
  withCalmIcons(context)
  body.appendChild = child => { body.children.push(child); return child }
  vm.runInContext(lockSrc, context)
  return { lock: context.MTAppLock, storage, config: () => JSON.parse(storage.get('mt_app_lock')), appEl, sheetEl, toastEl, toasts, overlay: () => overlay }
}

async function hashFor (pin, salt, iterations) {
  const { webcrypto } = require('node:crypto')
  const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await webcrypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Buffer.from(salt, 'base64'), iterations }, key, 256)
  return Buffer.from(bits).toString('base64')
}

test('P0-21: changing the PIN keeps Face ID and the lock-on-background choice', async () => {
  assert.match(lockSrc, /function deriveHash\(pin, salt, iterations = ITERATIONS\)/)
  const salt = Buffer.from('0123456789abcdef').toString('base64')
  const iterations = 1000
  const hash = await hashFor('123456', salt, iterations)
  const h = lockHarness({
    version: 1, enabled: true, salt, hash, iterations, pinLength: 6,
    lockOnBackground: false, lockTimeoutMs: 30000, createdAt: '2026-01-01T00:00:00.000Z',
    biometric: { enabled: true, credentialId: 'cred-1' },
  })
  h.lock.start(() => {})
  // Unlock first, then change the PIN: current PIN, new PIN twice.
  for (const d of '123456') h.lock.press(d)
  await new Promise(r => setImmediate(r)); await new Promise(r => setTimeout(r, 50))
  h.lock.changePin()
  for (const d of '123456') h.lock.press(d)
  await new Promise(r => setTimeout(r, 50))
  for (const d of '654321') h.lock.press(d)
  h.lock.setupNext()
  for (const d of '654321') h.lock.press(d)
  await h.lock.setupNext()
  const after = h.config()
  assert.notEqual(after.hash, hash, 'the PIN changed')
  assert.deepEqual(after.biometric, { enabled: true, credentialId: 'cred-1' }, 'Face ID / Touch ID stays on')
  assert.equal(after.lockOnBackground, false, 'lock on background is not forced back on')
  assert.equal(after.lockTimeoutMs, 30000)
  assert.equal(after.createdAt, '2026-01-01T00:00:00.000Z', 'a change keeps the creation date')
  assert.ok(after.pinChangedAt)
  assert.ok(h.toasts.some(t => t.msg === 'เปลี่ยนรหัสแล้ว'))
})

test('P1-29: everything behind the open lock is inert, and only what the lock set is restored', () => {
  const h = lockHarness({ version: 1, enabled: true, salt: 'x', hash: 'y', iterations: 1, pinLength: 6 })
  h.sheetEl.inert = false
  const already = fakeEl('already-inert'); already.inert = true
  h.lock.start(() => {})
  assert.equal(h.appEl.inert, true, '#app')
  assert.equal(h.sheetEl.inert, true, 'a sheet on <body> too')
  assert.equal(h.toastEl.inert, false, 'toasts stay readable')
  assert.equal(h.overlay().inert, false, 'the lock itself is usable')
  assert.match(lockSrc, /overlay\.classList\.add\('unlocking'\)\n\s*setBackgroundInert\(false\)/)
})

test('P1-29: a wrong second PIN stays red and shaking; Face ID cancel is a hint; lock now waits', () => {
  assert.match(lockSrc, /setOverlay\(true, false\)\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*if \(!error\) refreshKeypad\(\)/, 'renderSetupCalm keeps the error look')
  assert.match(lockSrc, /const isError = !!message && !waiting && opts\.tone !== 'hint'/)
  assert.match(lockSrc, /renderUnlock\(message, \{ auto: false, tone: cancelled \? 'hint' : 'error' \}\)/)
  assert.match(lockSrc, /lockNow\(\) \{[\s\S]*?renderUnlock\('', \{ auto: false \}\)/)
})

test('P1-29: the forgot-PIN sheet masks the owner email', () => {
  const sheet = lockSrc.slice(lockSrc.indexOf('function resetSheetHtml('), lockSrc.indexOf('function armResetFailsafe('))
  assert.match(sheet, /const email = ownerEmail \? maskEmail\(ownerEmail\) : ''/)
  assert.doesNotMatch(sheet, /resetOwner\(\)\?\.email \|\| readResetPending\(\)\?\.email \|\| ''\n\s*const hero/)
})

test('P0-21: reset cloud vault writes an empty start, marks the cloud empty and reloads', () => {
  const fn = authSrc.slice(authSrc.indexOf('function resetVaultAndStartFresh('), authSrc.indexOf('function bindUi('))
  assert.match(fn, /writeEmptyLocalData\(\)\n\s*state\.vaultConfirmedEmpty = true/)
  assert.match(fn, /sessionStorage\.setItem\(FLASH_KEY/)
  assert.match(fn, /location\.reload\(\)/)
  assert.match(authSrc, /function writeEmptyLocalData\(\) \{[\s\S]*?localStorage\.setItem\(k, '\[\]'\)/)
  assert.match(authSrc, /async function initializeAuthSync\(\) \{\n\s*bindUi\(\)\n\s*showPendingFlash\(\)/)
})

test('P1-30: account status never says "saved" offline, locked or with no vault; paste stays', () => {
  const body = authSrc.slice(authSrc.indexOf('function accountScreenBody('), authSrc.indexOf('function showAccountScreen('))
  const offline = body.indexOf('if (offline)')
  const locked = body.indexOf('state.vaultMeta && (state.locked || !state.dataKey)')
  const empty = body.indexOf('!state.vaultMeta && !saving')
  const saved = body.indexOf("'บันทึกขึ้น cloud แล้ว'")
  assert.ok(offline > 0 && offline < locked && locked < empty && empty < saved, 'checks come before the saved state')
  assert.match(body, /data-mt-auth-action="unlock">ใส่รหัส</)
  const entry = authSrc.slice(authSrc.indexOf('function showRecoveryEntryCalm('), authSrc.indexOf('function showRecoveryProgressCalm('))
  assert.match(entry, /\$\{error \? '<p class="cm-rk-error"[^\n]*: ''\}\n\s*<button class="cm-btn ghost cm-rk-paste"/, 'paste is shown even after a wrong key')
})

test('P0-21: onboarding is not dismissed on the sign-in gate, in the demo or on sample data', () => {
  assert.match(onboardingSrc, /function _obDataIsReal\(\) \{[\s\S]*?mt-auth-gated[\s\S]*?MT_DEMO_MODE[\s\S]*?_looksLikeDemoData/)
  assert.match(onboardingSrc, /if \(_obBootstrapped \|\| _obDismissed\(\) \|\| !_obDataIsReal\(\)\) return/)
  assert.match(onboardingSrc, /if \(!hasWallet && !hasTx\) return\n\s*_obBootstrapped = true/, 'empty data waits for a restore')
  const hook = onboardingSrc.slice(onboardingSrc.indexOf("'onboarding.checklist'"))
  assert.ok(hook.indexOf('if (_obDismissed()) return') < hook.indexOf(".p2-setup-banner')?.remove()"), 'the add-wallet card stays once the checklist is gone')
  assert.match(storageSrc, /localStorage\.removeItem\('mt_onboarding'\)/, 'a reset is a new user again')
})

test('onboarding bootstrap runs once real data appears (sign-in gate lifted)', () => {
  const storage = new Map()
  const classes = calmClassList(['ui-v2', 'mt-auth-gated'])
  const hooks = []
  const context = vm.createContext({
    document: { documentElement: { classList: classes }, querySelector: () => null },
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    S: { wallets: [{ id: 'w4', name: 'KTC Cashback' }], transactions: [{ id: 't1' }] },
    App: { _looksLikeDemoData: () => false },
    MTScreenHooks: { register: (screen, name, fn) => hooks.push({ name, fn }) },
    MTSafeRender: { escapeHtml: s => String(s) },
    JSON, Object,
  })
  context.window = context
  context.globalThis = context
  vm.runInContext(onboardingSrc, context)
  assert.equal(storage.get('mt_onboarding'), undefined, 'not dismissed behind the gate')
  classes.remove('mt-auth-gated')
  context.S.wallets = []; context.S.transactions = []
  hooks.find(h => h.name === 'onboarding.checklist').fn()
  assert.equal(storage.get('mt_onboarding'), undefined, 'empty (restore not landed) decides nothing')
  context.S.wallets = [{ id: 'w_real', name: 'Bank' }]; context.S.transactions = [{ id: 'tx' }]
  hooks.find(h => h.name === 'onboarding.checklist').fn()
  assert.equal(JSON.parse(storage.get('mt_onboarding')).dismissed, true, 'an existing user is dismissed once their data is in')
})

test('P1-30: export toast is success when saved; CSV uses the shared download; reset warns about cloud', () => {
  assert.match(appSrc, /exportMetaSaved \? 'success' : 'warn'\)/)
  const csv = appSrc.slice(appSrc.indexOf('App.exportCSV = function'), appSrc.indexOf('App.restorePreImportBackup'))
  assert.match(csv, /Storage\.triggerDownload\(blob, `money-tracker-transactions-/)
  assert.doesNotMatch(csv, /URL\.revokeObjectURL/)
  const reset = appSrc.slice(appSrc.indexOf('App.resetData = function'), appSrc.indexOf('App.deleteRecurring'))
  assert.match(reset, /MTAuthSync\?\.state\?\.vaultMeta[\s\S]*?cloud/)
})

test('demo detection: a real card named "KTC Cashback" is not demo data', () => {
  const fnSrc = appSrc.slice(appSrc.indexOf('App._looksLikeDemoData = function'), appSrc.indexOf('App._tapDemoEntry'))
  const ctx = vm.createContext({ App: {}, S: { wallets: [{ id: 'w_123', name: 'KTC Cashback' }], transactions: [] }, String })
  vm.runInContext(fnSrc, ctx)
  assert.equal(ctx.App._looksLikeDemoData(), false)
  ctx.S.wallets = [{ id: 'w4', name: 'KTC Cashback' }]
  assert.equal(ctx.App._looksLikeDemoData(), true, 'the sample card still counts')
  ctx.S.wallets = [{ id: 'demo_scb', name: 'SCB Main' }]
  assert.equal(ctx.App._looksLikeDemoData(), true)
  assert.match(rescueSrc, /w\?\.id === 'w4' && w\?\.name === 'KTC Cashback'/)
  assert.doesNotMatch(rescueSrc, /\/demo_\|SCB Main\|KTC Cashback\//)
})

test('P1-31: rescue survives a full device, never half-writes, and shows each backup time', () => {
  const restore = rescueSrc.slice(rescueSrc.indexOf('function restore('), rescueSrc.indexOf('function askRestore('))
  assert.match(restore, /try \{\n\s*pruneOverwrittenCopies\(\)\n\s*localStorage\.setItem\(`mt_rescue_overwritten_/)
  assert.match(restore, /catch \(_\) \{\n\s*\/\/ A half-written restore[\s\S]*?value === null \? localStorage\.removeItem\(key\) : localStorage\.setItem\(key, value\)/)
  assert.match(rescueSrc, /function whenText\(value\)/)
  assert.match(rescueSrc, /createdAt:row\.createdAt \|\| ''/)
})

test('P1-31: test notifications always answer, demo badge and privacy link, sample data', () => {
  assert.match(notifSrc, /async function showTestNotification\(title, options\) \{[\s\S]*?try \{[\s\S]*?notify\('ส่งแจ้งเตือนทดสอบแล้ว', 'success'\)[\s\S]*?catch \(err\)/)
  assert.match(notifSrc, /App\.testLocalNotification = async function\(\) \{\n\s*return showTestNotification\(/)
  const demo = read('demo/index.html')
  const ribbon = demo.slice(demo.indexOf('.demo-mode-ribbon {'), demo.indexOf('}', demo.indexOf('.demo-mode-ribbon {')))
  assert.doesNotMatch(ribbon, /right:|top:/, 'not in the top-right corner')
  assert.doesNotMatch(ribbon, /#[0-9a-f]{3,6}\b|rgba\(/i, 'tokens only')
  assert.match(appSrc, /href="\$\{window\.MT_DEMO_MODE \? '\.\.\/privacy\.html' : '\.\/privacy\.html'\}"/)
  for (const file of ['sample-data_v2.js', 'demo/sample-data_demo.js']) {
    const src = read(file)
    assert.doesNotMatch(src, /ชำระโลกมติ/, file)
    assert.doesNotMatch(src, /\$\{THIS_MONTH\}-3[01]/, `${file}: no day 30/31 in February`)
  }
})
