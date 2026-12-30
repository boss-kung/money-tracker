const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Roadmap phase 3, item 1 (audit U-07, U-12): one sync status behind the avatar
// badge, the home strip, the account screen and the status sheet, and a
// conflict dialog that says what each copy holds.
const root = path.join(__dirname, '..')
const source = fs.readFileSync(path.join(root, 'auth_sync.js'), 'utf8')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const ROW = { salt: 's', kdf_params: {}, wrapped_key: 'w', wrapped_key_iv: 'wi', ciphertext: 'c', iv: 'i', checksum: 'k', user_id: 'u', data_version: 3, device_id: 'B', updated_at: '2026-12-29T02:35:00Z' }

function boot({ online = true, ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', cloud = { savedOn: 'iPad', transactions: new Array(48).fill({}) }, decryptFails = false } = {}) {
  const disk = new Map([['mt_auth_sync_state', JSON.stringify({ userId: 'u', email: 'o@example.test', refreshToken: 'r', lastAppliedVaultVersion: 2 })]])
  const asked = [], sheets = [], sealed = []
  const localStorage = { getItem: k => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, String(v)), removeItem: k => disk.delete(k) }
  const context = vm.createContext({
    localStorage, sessionStorage: localStorage, Date, URL, URLSearchParams, Blob, TextEncoder, AbortController,
    setTimeout: () => 1, clearTimeout() {}, console: { warn() {}, debug() {}, log() {}, error() {} },
    navigator: { onLine: online, userAgent: ua, maxTouchPoints: 5 }, crypto: require('node:crypto').webcrypto,
    location: { href: 'https://m.example/index.html', search: '', hash: '', reload() {} }, history: { replaceState() {} },
    fetch: async (url, o = {}) => ({ ok: true, status: 200, json: async () => [o.method === 'PATCH' ? JSON.parse(o.body) : ROW] }),
    MT_SUPABASE_URL: 'https://a.example', MT_SUPABASE_ANON_KEY: 'k', MTIcons: require('../icons_v2.js'),
    document: { documentElement: { classList: { add() {}, remove() {} } }, body: { appendChild() {} }, getElementById: () => null, querySelector: () => null, createElement: () => ({ style: {}, querySelector: () => null, remove() {} }), addEventListener() {} },
    App: { askChoice: async o => { asked.push(o); return null }, openActionSheet: o => sheets.push(o), _cloudBuildPayload: () => ({ transactions: [] }), _cloudApplyPayload: () => ({}), _looksLikeDemoData: () => false },
    MTStorage: { buildExportPayload() {}, normalizeBackupPayload() {}, reset() {}, triggerDownload() {} },
    S: { transactions: new Array(47).fill({}), settings: { storageMeta: {} } },
    MTCryptoVault: { encryptVault: async p => { sealed.push(p); return { ciphertext: 'c', iv: 'i', checksum: 'k' } }, decryptVault: async () => { if (decryptFails) throw new Error('bad key'); return cloud } },
    addEventListener() {},
  })
  context.window = context
  vm.runInContext(source, context)
  const api = context.MTAuthSync
  Object.assign(api.state, { session: { access_token: 'a' }, user: { id: 'u', email: 'o@example.test' }, dataKey: {}, locked: false, vaultMeta: { ...ROW, data_version: 2 } })
  return { api, state: api.state, asked, sheets, sealed, context }
}

test('every state has one key, words of its own and the right tone', () => {
  const cases = [
    ['ok', 'ok', {}],
    ['pending', 'busy', { dirty: true }],
    ['error', 'warn', { dirty: true, retryCount: 1 }],
    ['saving', 'busy', { dirty: true, syncing: true }],
    ['conflict', 'warn', { dirty: true, conflict: { version: 3, pausedAt: 1 } }],
    ['locked', 'warn', { locked: true, dataKey: null }],
    ['unreachable', 'warn', { vaultMeta: null, vaultConfirmedEmpty: false }],
    ['empty', 'busy', { vaultMeta: null, vaultConfirmedEmpty: true }],
  ]
  const titles = new Set()
  for (const [key, tone, patch] of cases) {
    const h = boot(); Object.assign(h.state, patch)
    const st = h.api.syncStatus()
    assert.equal(st.key, key); assert.equal(st.tone, tone, key)
    assert.ok(h.context.MTIcons.has(st.tile), key)
    if (tone === 'warn') assert.ok(h.context.MTIcons.names.glyphs.includes(st.glyph), `${key}: a warning is not colour alone`)
    assert.ok(h.api.accountMenuHtml().includes(st.title), `${key} is in the avatar label`)
    titles.add(st.title)
  }
  assert.equal(titles.size, cases.length)
  const offline = boot({ online: false }); offline.state.dirty = true
  assert.equal(offline.api.syncStatus().key, 'offline')
  const out = boot(); out.state.session = null
  assert.equal(out.api.syncStatus(), null)
  assert.doesNotMatch(out.api.accountMenuHtml(), /sync-badge/)
})

test('the home strip shows only what needs knowing, and one failed try is not enough', () => {
  const h = boot()
  assert.equal(h.api.syncStripHtml(), '')
  Object.assign(h.state, { dirty: true, retryCount: 1 })
  assert.equal(h.api.syncStripHtml(), '')
  h.state.retryCount = 2
  assert.match(h.api.syncStripHtml(), /data-mt-auth-action="open-sync"[\s\S]*ซิงก์ไม่สำเร็จ · ข้อมูลอยู่ครบในเครื่องนี้/)
  assert.match(app, /<div id="mt-sync-strip" role="status">/)
})

test('the status sheet gives the facts, one main action and a backup file', () => {
  const h = boot()
  h.api.openSyncSheet()
  const html = h.sheets[0].bodyHtml
  for (const t of ['ซิงก์ล่าสุด', 'รอส่งขึ้น cloud', 'ไฟล์สำรองล่าสุด', 'ซิงก์ตอนนี้', 'บันทึกไฟล์สำรอง']) assert.ok(html.includes(t), t)
  const off = boot({ online: false }); off.api.openSyncSheet()
  assert.match(off.sheets[0].bodyHtml, /disabled>รออินเทอร์เน็ต</)
})

test('conflict: merge is the default and each copy says device, count and time', async () => {
  const h = boot(); Object.assign(h.state, { dirty: true, dirtyRevision: 1 })
  await assert.rejects(h.api.syncNow({ direction: 'push' }), /ยังไม่ได้เลือกชุดข้อมูล/)
  const [ask] = h.asked
  assert.equal(ask.choice, 'merge'); assert.equal(ask.cancelLabel, 'ตัดสินใจทีหลัง')
  assert.match(ask.choices[1].sub, /^iPad · 48 รายการ · /)
  assert.match(ask.choices[2].sub, /^iPhone · 47 รายการ/)
  assert.equal(h.sealed.length, 0, 'nothing is written')
  const old = boot({ decryptFails: true }); Object.assign(old.state, { dirty: true, dirtyRevision: 1 })
  await assert.rejects(old.api.syncNow({ direction: 'push' }))
  assert.match(old.asked[0].choices[1].sub, /^อีกเครื่อง · [^·]+$/, 'a copy that does not open shows only its time')
})

test('the device name is sealed inside the payload and an import drops it', async () => {
  const h = boot(); Object.assign(h.state, { dirty: true, dirtyRevision: 1, vaultMeta: { ...ROW } })
  h.context.localStorage.setItem('mt_auth_sync_state', JSON.stringify({ userId: 'u', lastAppliedVaultVersion: 3 }))
  await h.api.syncNow({ direction: 'push', silent: true })
  assert.equal(h.sealed[0].savedOn, 'iPhone')
  assert.equal(h.state.dirty, false)
  assert.ok(JSON.parse(h.context.localStorage.getItem('mt_auth_sync_state')).lastSync.at > 0)
  const storage = fs.readFileSync(path.join(root, 'storage_v2.js'), 'utf8')
  assert.doesNotMatch(storage, /savedOn/)
})

test('an edit syncs without a success toast; asking for a sync still answers', async () => {
  const run = async start => {
    const h = boot(); const toasts = [], timers = []
    Object.assign(h.state, { dirty: true, dirtyRevision: 1, vaultMeta: { ...ROW } })
    h.context.localStorage.setItem('mt_auth_sync_state', JSON.stringify({ userId: 'u', lastAppliedVaultVersion: 3 }))
    h.context.App.showToast = h.context.toast = m => toasts.push(m)
    h.context.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length }
    await start(h, timers)
    for (let i = 0; i < 50 && h.state.dirty; i++) await new Promise(r => setImmediate(r))
    await new Promise(r => setImmediate(r))
    assert.equal(h.sealed.length, 1, 'the data went up')
    assert.equal(h.state.dirty, false)
    return toasts
  }
  assert.deepEqual(await run((h, timers) => { h.api.markDirty(); timers.find(t => t.ms === 2500).fn() }), [])
  assert.deepEqual(await run(h => h.api.syncNow({ direction: 'push' })), ['บันทึกข้อมูลแล้ว'])
})
