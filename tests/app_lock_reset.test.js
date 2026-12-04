const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { calmDocumentElement, withCalmIcons } = require('./helpers/calm_env')

// Forgot PIN (spec §4.9): a Google sign-in started from the lock screen is adopted
// only for the data owner. Any other account is dropped and the owner session stays.
const source = fs.readFileSync(path.join(__dirname, '..', 'auth_sync.js'), 'utf8')
const lockSource = fs.readFileSync(path.join(__dirname, '..', 'app_lock.js'), 'utf8')
const saved = { accessToken: 'old-access', refreshToken: 'saved-refresh', expiresAt: 1, userId: 'owner', email: 'owner@example.test' }
const userFor = id => ({ id, email: `${id}@example.test`, app_metadata: { provider: 'google' }, identities: [{ provider: 'google' }] })
const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
const CALLBACK = '#access_token=callback-access&refresh_token=callback-refresh&expires_in=3600'

function harness({ hash = '', callbackUser = 'owner', pendingReset = true, startedAt = 1_000_000 } = {}) {
  const now = 1_000_000
  const storage = new Map([['mt_auth_sync_state', JSON.stringify(saved)]])
  if (pendingReset) storage.set('mt_app_lock_reset', JSON.stringify({ ownerId: 'owner', email: 'owner@example.test', startedAt }))
  const calls = []
  const results = []
  const fetch = async (url, options = {}) => {
    calls.push({ url, auth: options.headers?.Authorization || '' })
    if (url.includes('/logout')) return response({})
    if (url.includes('/token?')) return response({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600, token_type: 'bearer' })
    if (url.endsWith('/user')) return response(userFor(options.headers?.Authorization === 'Bearer callback-access' ? callbackUser : 'owner'))
    return response([])
  }
  const document = {
    title: 'Money Tracker', visibilityState: 'visible',
    documentElement: calmDocumentElement(),
    getElementById: () => null,
    createElement: () => ({ style: {}, innerHTML: '', querySelector: () => null, remove() {} }),
    body: { appendChild() {} },
    addEventListener() {},
  }
  const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) }
  class FakeDate extends Date { static now() { return now } }
  const context = vm.createContext({
    document, localStorage, sessionStorage: localStorage, Date: FakeDate, TextEncoder, AbortController, URL, URLSearchParams,
    setTimeout: () => 0, clearTimeout() {}, fetch,
    console: { warn() {}, debug() {}, log() {}, error() {} },
    location: { href: `https://money.example/index.html${hash}`, search: '', hash, reload() {} },
    history: { replaceState() {} },
    MT_SUPABASE_URL: 'https://auth.example', MT_SUPABASE_ANON_KEY: 'anon',
    App: { _cloudBuildPayload: () => ({ wallets: [], transactions: [] }), _cloudApplyPayload() {}, _looksLikeDemoData: () => false },
    MTStorage: { buildExportPayload() {}, normalizeBackupPayload() {}, reset() {} },
    crypto: require('node:crypto').webcrypto,
    MTBootScreen: { hold() {}, release() {} },
    MTAppLock: { completeReset: result => results.push(result) },
    addEventListener() {},
  })
  context.window = context
  withCalmIcons(context)
  vm.runInContext(source, context)
  return {
    api: context.MTAuthSync, calls, results,
    saved: () => JSON.parse(storage.get('mt_auth_sync_state')),
    pending: () => storage.get('mt_app_lock_reset') ?? null,
  }
}

test('the owner signing in again is adopted and the lock is told to set a new PIN', async () => {
  const h = harness({ hash: CALLBACK })
  await h.api.initAuthSync()
  assert.deepEqual(h.results.map(r => ({ ok: r.ok })), [{ ok: true }])
  assert.equal(h.saved().refreshToken, 'callback-refresh')
  assert.equal(h.saved().userId, 'owner')
  assert.equal(h.pending(), null)
})

test('another Google account is dropped; the owner session and data stay', async () => {
  const h = harness({ hash: CALLBACK, callbackUser: 'stranger' })
  await h.api.initAuthSync()
  assert.equal(h.results.length, 1)
  assert.equal(h.results[0].ok, false)
  assert.equal(h.results[0].reason, 'mismatch')
  assert.equal(h.results[0].email, 'stranger@example.test')
  assert.ok(h.calls.some(c => c.url.endsWith('/logout?scope=local') && c.auth === 'Bearer callback-access'), 'only that new session is revoked')
  assert.equal(h.saved().userId, 'owner')
  assert.equal(h.saved().refreshToken, 'new-refresh', 'the saved owner session was restored instead')
  assert.equal(h.api.state.user.id, 'owner')
  assert.equal(h.pending(), null)
})

test('cancelling at Google or coming back without a callback ends the reset', async () => {
  for (const hash of ['#error=access_denied&error_description=cancelled', '']) {
    const h = harness({ hash })
    await h.api.initAuthSync()
    assert.deepEqual(h.results.map(r => r.reason), ['cancelled'], hash || 'no callback')
    assert.equal(h.saved().userId, 'owner')
    assert.equal(h.pending(), null)
  }
})

test('without a pending reset, or after it expires, nothing reports to the lock', async () => {
  for (const opts of [{ pendingReset: false }, { startedAt: 1_000_000 - 16 * 60 * 1000 }]) {
    const h = harness({ ...opts })
    await h.api.initAuthSync()
    assert.equal(h.results.length, 0)
  }
})

test('forgot PIN needs a signed-in owner and the lock trusts only auth_sync results', () => {
  const h = harness({ pendingReset: false })
  assert.deepEqual(JSON.parse(JSON.stringify(h.api.lockResetOwner())), { userId: 'owner', email: 'owner@example.test' })
  assert.match(source, /if \(!userId \|\| !saved\.refreshToken\) return null/)
  assert.match(lockSource, /\$\{resetOwner\(\) \? '<button type="button" class="cm-btn text cm-lock-forgot" onclick="MTAppLock\.forgotPin\(\)">ลืมรหัส\?<\/button>' : ''\}/)
  const complete = lockSource.slice(lockSource.indexOf('    completeReset(result = {}) {'), lockSource.indexOf('    verifyCurrent() {'))
  assert.match(complete, /if \(!isCalm\(\) \|\| !readConfig\(\)\?\.enabled \|\| unlocked\) \{/, 'ignored unless the app is locked')
  assert.match(complete, /if \(result\.ok\) \{\s*resetState = null\s*resetVerifiedAt = now\(\)\s*startSetupCalm\('reset'\)/)
  assert.match(lockSource, /if \(kind === 'reset'\) \{\s*resetVerifiedAt = 0\s*notify\('ตั้งรหัสใหม่แล้ว', 'success'\)\s*return unlockSuccess\(readConfig\(\), 'reset'\)/)
  assert.match(lockSource, /if \(setupKind === 'reset'\) resetVerifiedAt = 0/, 'backing out of the new PIN returns to the lock screen')
  assert.match(lockSource, /resetFailsafe = setTimeout\(/, 'no endless spinner')
})
