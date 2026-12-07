const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Calm account screen (spec §4.11): avatar → sub-screen, sign-out that can save
// first, and a sync conflict where the user picks which copy to keep.
const root = path.join(__dirname, '..')
const source = fs.readFileSync(path.join(root, 'auth_sync.js'), 'utf8')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const icons = require('../icons_v2.js')
const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
const LOCAL = { wallets: [{ id: 'local-wallet' }], transactions: [] }
const CLOUD = { wallets: [{ id: 'cloud-wallet' }], transactions: [] }
const VAULT = { salt: 's', kdf_params: { iterations: 1 }, wrapped_key: 'w', wrapped_key_iv: 'wi', ciphertext: 'c2', iv: 'i2', checksum: 'k2' }

function harness({ answer = null, remoteVersion = 2, decryptFails = false, pushFails = false, calm = true } = {}) {
  const storage = new Map([['mt_auth_sync_state', JSON.stringify({ userId: 'owner', email: 'owner@example.test', refreshToken: 'r' })]])
  const downloads = []
  const localBackups = []
  const patches = []
  const asked = []
  const screens = []
  let applied = 0
  let closed = 0
  const fetch = async (url, options = {}) => {
    if (options.method === 'PATCH') {
      if (pushFails) throw new Error('offline')
      const body = JSON.parse(options.body)
      patches.push({ url, body })
      return response([{ ...body, updated_at: '2026-12-03T10:00:00Z' }])
    }
    if (url.includes('/logout')) return response({})
    return response([{ ...VAULT, user_id: 'owner', data_version: remoteVersion, updated_at: '2026-12-03T09:00:00Z' }])
  }
  const classes = new Set(calm ? ['ui-v2'] : [])
  const document = {
    title: 'Money Tracker', visibilityState: 'visible',
    documentElement: { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) } },
    getElementById: () => null, querySelector: () => null,
    createElement: () => ({ style: {}, innerHTML: '', querySelector: () => null, remove() {} }),
    body: { appendChild() {} },
    addEventListener() {},
  }
  const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) }
  const respond = opts => { asked.push(opts); return Promise.resolve(typeof answer === 'function' ? answer(opts) : answer) }
  const context = vm.createContext({
    document, localStorage, sessionStorage: localStorage, Date, TextEncoder, AbortController, URL, URLSearchParams, Blob,
    setTimeout: () => 0, clearTimeout() {}, fetch,
    console: { warn() {}, debug() {}, log() {}, error() {} },
    location: { href: 'https://money.example/index.html', search: '', hash: '', reload() {} },
    history: { replaceState() {} },
    MT_SUPABASE_URL: 'https://auth.example', MT_SUPABASE_ANON_KEY: 'anon',
    MTIcons: { glyph: n => `<svg data-g="${n}"></svg>`, tile: n => `<i data-t="${n}"></i>` },
    App: {
      _cloudBuildPayload: () => LOCAL, _cloudApplyPayload: () => { applied++ }, _looksLikeDemoData: () => false,
      openSubScreen: html => screens.push(html), closeSubScreen: () => { closed++ },
      askChoice: respond, askAction: respond,
    },
    MTStorage: { buildExportPayload() {}, normalizeBackupPayload() {}, reset() {}, triggerDownload: (blob, name) => downloads.push(name), createLocalBackup: (state, reason) => localBackups.push({ state, reason }) },
    S: { wallets: [], transactions: [] },
    MTCryptoVault: {
      DEFAULT_KDF_PARAMS: {}, randomBytes: () => new Uint8Array(16), bytesToBase64: () => 's',
      deriveKey: async () => ({}), wrapDataKey: async () => ({ wrappedKey: 'w', iv: 'wi' }), unwrapDataKey: async () => ({}),
      encryptVault: async () => ({ ciphertext: 'c3', iv: 'i3', checksum: 'k3', schemaVersion: 1 }),
      decryptVault: async () => { if (decryptFails) throw new Error('wrong key'); return CLOUD },
    },
    crypto: require('node:crypto').webcrypto,
    addEventListener() {},
  })
  context.window = context
  vm.runInContext(source, context)
  const api = context.MTAuthSync
  Object.assign(api.state, {
    session: { access_token: 'a' }, user: { id: 'owner', email: 'owner@example.test' },
    dataKey: {}, locked: false, dirty: true, dirtyRevision: 1,
    vaultMeta: { ...VAULT, data_version: 1 },
  })
  return { api, context, downloads, localBackups, patches, asked, screens, applied: () => applied, closed: () => closed, saved: () => JSON.parse(storage.get('mt_auth_sync_state')) }
}

test('the avatar opens the account screen with the same actions as the old menu', () => {
  const h = harness()
  const button = h.api.accountMenuHtml()
  assert.match(button, /data-mt-auth-action="open-account"/)
  assert.doesNotMatch(button, /mt-account-menu-popover/, 'no floating menu under the flag')
  assert.match(source, /if \(action === 'open-account'\) showAccountScreen\(\)/)
  assert.match(source, /<h2>บัญชีและการกู้ข้อมูล<\/h2><\/div><div class="sub-scroll acct-calm">/)
  const body = source.slice(source.indexOf('  function accountScreenBody() {'), source.indexOf('  function showAccountScreen() {'))
  for (const action of ['sync', 'show-recovery-key', 'confirm-sign-out', 'delete-account']) assert.ok(body.includes(`data-mt-auth-action="${action}"`), action)
  assert.match(body, /<div class="cm-banner acct-calm-banner">\$\{I\.glyph\('upload', 20\)\}<span>มีข้อมูลที่ยังไม่ขึ้น cloud<\/span><button type="button" data-mt-auth-action="sync">บันทึกตอนนี้<\/button>/)
  assert.match(body, /'บันทึกขึ้น cloud แล้ว'/)
  assert.match(source, /function render\(\) \{\s*renderAuthGate\(\)\s*try \{ refreshAccountScreen\(\) \} catch \(_\) \{\}/, 'status updates while the screen is open')
  assert.doesNotMatch(body, /\p{Extended_Pictographic}/u)
})

test('conflict: keeping this device backs up the cloud copy, then writes over that exact revision', async () => {
  const h = harness({ answer: 'local' })
  await h.api.syncNow({ direction: 'push' })
  assert.equal(h.asked[0].title, 'มีข้อมูลใหม่กว่าบน cloud')
  assert.deepEqual([...h.asked[0].choices.map(c => c.value)], ['cloud', 'local', 'merge'])
  assert.equal(h.asked[0].choice, 'cloud', 'the newer cloud copy is the default')
  assert.match(h.downloads[0], /^cloud-before-local-/)
  assert.equal(h.patches.length, 1)
  assert.match(h.patches[0].url, /data_version=eq\.2$/)
  assert.equal(h.patches[0].body.data_version, 3)
  assert.equal(h.applied(), 0)
  assert.equal(h.api.state.dirty, false)
})

test('conflict: merging backs up both copies (one file, so iOS shows one share sheet), merges the cloud copy in, then writes over that revision', async () => {
  const h = harness({ answer: 'merge' })
  let merged = null
  h.api.state.dirty = true
  const app = require('node:vm').runInContext('App', h.context)
  app._cloudMergePayload = payload => { merged = payload; return { transactions: { added: 1 } } }
  await h.api.syncNow({ direction: 'push' })
  assert.ok(merged, 'the decrypted cloud copy is merged into this device')
  assert.match(h.downloads[0], /^cloud-before-merge-/)
  assert.equal(h.downloads.length, 1, 'only the cloud copy is downloaded')
  assert.deepEqual(h.localBackups.map(b => b.reason), ['local-before-merge'], 'the local copy is kept as an on-device backup')
  assert.equal(h.applied(), 0, 'merging never replaces this device wholesale')
  assert.equal(h.patches.length, 1)
  assert.match(h.patches[0].url, /data_version=eq\.2$/)
})

test('conflict: a failed merge writes nothing to the cloud', async () => {
  const h = harness({ answer: 'merge' })
  const app = require('node:vm').runInContext('App', h.context)
  app._cloudMergePayload = () => null
  await assert.rejects(h.api.syncNow({ direction: 'push' }), /รวมข้อมูลไม่สำเร็จ/)
  assert.equal(h.patches.length, 0)
})

test('conflict: using the cloud copy backs up this device first and writes nothing', async () => {
  const h = harness({ answer: 'cloud' })
  await h.api.syncNow({ direction: 'push' })
  assert.match(h.downloads[0], /^local-before-cloud-/)
  assert.equal(h.applied(), 1)
  assert.equal(h.patches.length, 0)
})

test('conflict: cancelling, or a cloud copy this key cannot open, changes nothing', async () => {
  for (const opts of [{ answer: null }, { answer: 'local', decryptFails: true }]) {
    const h = harness(opts)
    await assert.rejects(h.api.syncNow({ direction: 'push' }))
    assert.equal(h.patches.length, 0, JSON.stringify(opts))
    assert.equal(h.applied(), 0)
    assert.equal(h.api.state.dirty, true)
  }
})

test('sign-out with unsaved data: save first, and stay signed in if the save fails', async () => {
  const failed = harness({ answer: 'confirm', pushFails: true })
  await failed.api.confirmSignOut()
  assert.equal(failed.asked[0].confirmLabel, 'บันทึกแล้วออก')
  assert.equal(failed.asked[0].extraLabel, 'ออกโดยไม่บันทึก')
  assert.equal(failed.saved().userId, 'owner', 'still signed in')
  const saved = harness({ answer: 'confirm', remoteVersion: 1 })
  await saved.api.confirmSignOut()
  assert.equal(saved.patches.length, 1)
  assert.equal(saved.saved().userId, '')
  assert.equal(saved.closed(), 1, 'the account screen closes')
  const discard = harness({ answer: 'extra' })
  await discard.api.confirmSignOut()
  assert.equal(discard.patches.length, 0)
  assert.equal(discard.saved().userId, '')
  const cancel = harness({ answer: null })
  await cancel.api.confirmSignOut()
  assert.equal(cancel.saved().userId, 'owner')
})

test('sign-out with everything saved is a plain two-button dialog', async () => {
  const h = harness({ answer: 'confirm' })
  h.api.state.dirty = false
  await h.api.confirmSignOut()
  assert.equal(h.asked[0].title, 'ออกจากระบบ?')
  assert.equal(h.asked[0].extraLabel, undefined)
  assert.equal(h.saved().userId, '')
})

test('the shared dialog gains a stacked third action and a radio group', () => {
  assert.match(app, /choices = null, choice = '', note = '', extraLabel = '', extraDanger = false, hideCancel = false, onExtra, onConfirm, onCancel \} = \{\}\) \{/)
  assert.match(app, /class="v23-confirm-choices" role="radiogroup"/)
  assert.match(app, /<div class="v23-confirm-actions\$\{extraLabel \? ' is-stacked' : ''\}">/)
  assert.match(app, /App\.askAction = function \(opts = \{\}\) \{\s*return new Promise\(resolve => App\.showConfirm\(\{ \.\.\.opts, onConfirm: \(\) => resolve\('confirm'\), onExtra: \(\) => resolve\('extra'\), onCancel: \(\) => resolve\(null\) \}\)\)/)
  assert.match(app, /el\?\.querySelector\('\.v23-extra-btn'\)\?\.addEventListener\('click', \(\) => popLayer\(\)\)/, 'back-button layer closes for the third action too')
  for (const g of ['upload', 'chevR', 'chevL']) assert.ok(icons.names.glyphs.includes(g), g)
  for (const t of ['key', 'success', 'cloud', 'warn']) assert.ok(icons.has(t), t)
})

test('account CSS uses tokens only', () => {
  const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
  const start = css.indexOf('Calm Minimal — Account screen + sign-out / conflict dialogs (spec §4.11)')
  assert.ok(start > 0)
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}(?![\w-])/)
  for (const line of block.split('\n').filter(l => /^[^\s@}].*\{/.test(l))) assert.match(line, /^\.ui-v2 /, line)
})
