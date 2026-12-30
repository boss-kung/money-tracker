const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { withCalmIcons } = require('./helpers/calm_env')

// Cloud sync against a pretend server that really holds one vault row and
// checks its revision, with a controllable clock and connection. Covers the
// ways unsaved or other-device data used to be lost (audit C-01, C-02, C-03,
// C-13, C-22). Only time, network, crypto and browser boundaries are replaced.
const source = fs.readFileSync(path.join(__dirname, '..', 'auth_sync.js'), 'utf8')
const MIN = 60_000
const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body })
const row = (rows, version, by) => ({
  user_id: 'owner', ciphertext: JSON.stringify(rows), iv: `iv-${by}-${version}`, checksum: `sum-${by}-${version}`,
  salt: 's', wrapped_key: 'w', wrapped_key_iv: 'wi', kdf_params: {}, data_version: version, updated_at: '2026-12-03T09:00:00Z',
})

function cloudServer(vault = null) {
  const server = {
    vault, log: [], mode: 'ok', refresh: 'ok',
    count: method => server.log.filter(entry => entry === method).length,
    async handle(url, options = {}) {
      const method = options.method || 'GET'
      const kind = url.includes('/token?') ? 'TOKEN' : url.endsWith('/user') ? 'USER' : method
      server.log.push(kind)
      if (server.mode === 'down') throw new TypeError('Failed to fetch')
      if (kind === 'TOKEN') {
        if (server.refresh === 'revoked') return reply({ error_code: 'refresh_token_not_found' }, 400)
        return reply({ access_token: 'fresh', refresh_token: 'next', expires_in: 3600 })
      }
      if (kind === 'USER') return reply({ id: 'owner', email: 'o@example.test', app_metadata: { provider: 'google' } })
      if (server.mode === '401') return reply({ message: 'JWT expired' }, 401)
      if (kind === 'GET') return reply(server.vault ? [server.vault] : [])
      const body = JSON.parse(options.body)
      const expected = Number((url.match(/data_version=eq\.(\d+)/) || [])[1])
      if (server.mode === 'drop-write') return new Promise(() => {})
      const matches = kind === 'POST' ? !server.vault : server.vault?.data_version === expected
      if (matches) server.vault = { ...body, updated_at: '2026-12-03T10:00:00Z' }
      if (server.mode === 'lose-reply') return new Promise(() => {})
      return reply(matches ? [server.vault] : [])
    },
  }
  return server
}

const SIGNED_IN = { accessToken: 'a', refreshToken: 'r', userId: 'owner', email: 'o@example.test', localAccessUserId: 'owner', lastAppliedVaultVersion: 1 }

// One launch of the app. Pass `disk` from an earlier launch to relaunch it.
function launch(server, { disk = new Map(), saved = null, rows = ['base'], answer = null, online = true, expired = false, applyFails = false, download = 'saved', confirm = false } = {}) {
  let now = 1_800_000_000_000 + Number(disk.get('clock') || 0)
  let nextId = 0
  let encryptions = 0
  const timers = new Map(), docListeners = new Map(), winListeners = new Map(), elements = new Map(), classes = new Set()
  const confirms = [], asked = [], toasts = [], downloads = []
  if (saved || !disk.has('mt_auth_sync_state')) disk.set('mt_auth_sync_state', JSON.stringify({ ...SIGNED_IN, ...saved, expiresAt: expired ? 1 : now / 1000 + 3000 }))
  disk.set('mt_auth_sync_recovery_key', JSON.stringify({ userId: 'owner', key: 'KEY' }))
  if (!disk.has('rows')) disk.set('rows', JSON.stringify(rows))
  const read = () => JSON.parse(disk.get('rows'))
  const listen = map => (name, fn) => map.set(name, [...(map.get(name) || []), fn])
  const localStorage = { getItem: k => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, String(v)), removeItem: k => disk.delete(k) }
  const navigator = { onLine: online }
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [now])) } static now() { return now } }
  const context = vm.createContext({
    localStorage, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator, Date: FakeDate,
    TextEncoder, AbortController, URL, URLSearchParams, Blob, crypto: require('node:crypto').webcrypto,
    setTimeout: (fn, ms = 0) => { timers.set(++nextId, { at: now + ms, fn }); return nextId }, clearTimeout: id => timers.delete(id),
    fetch: (url, options) => server.handle(url, options),
    console: { warn() {}, debug() {}, log() {}, error() {} },
    location: { href: 'https://money.example/index.html', search: '', hash: '', reload() {} }, history: { replaceState() {} },
    document: {
      title: 'x', visibilityState: 'visible', documentElement: { classList: { add: c => classes.add(c), remove: c => classes.delete(c) } },
      getElementById: id => elements.get(id) || null, querySelector: () => null,
      createElement: () => { const el = { style: {}, innerHTML: '', querySelector: () => null, remove: () => elements.delete(el.id) }; return el },
      body: { appendChild: el => elements.set(el.id, el) }, addEventListener: listen(docListeners),
    },
    addEventListener: listen(winListeners), dispatchEvent() {}, Event: class {},
    MT_SUPABASE_URL: 'https://auth.example', MT_SUPABASE_ANON_KEY: 'anon',
    toast: message => toasts.push(message),
    S: {},
    App: {
      _cloudBuildPayload: () => ({ wallets: [{ id: 'w' }], transactions: read() }),
      _cloudApplyPayload: payload => applyFails ? null : disk.set('rows', JSON.stringify(payload.transactions)),
      _cloudMergePayload: payload => { disk.set('rows', JSON.stringify([...new Set([...read(), ...payload.transactions])])); context.MTAuthSync.markDirty(); return {} },
      _looksLikeDemoData: () => false,
      askConfirm: options => { confirms.push(options.title); return Promise.resolve(confirm) },
      askChoice: options => { asked.push(options); return typeof answer === 'function' ? answer(options) : Promise.resolve(answer) },
    },
    MTStorage: { buildExportPayload() {}, normalizeBackupPayload() {}, reset() {}, createLocalBackup() {}, triggerDownload: (_blob, name) => { downloads.push(name); return Promise.resolve(download) } },
    MTCryptoVault: {
      DEFAULT_KDF_PARAMS: {}, randomBytes: () => new Uint8Array(16), bytesToBase64: () => 's',
      deriveKey: async () => ({}), generateDataKey: async () => ({}), wrapDataKey: async () => ({ wrappedKey: 'w', iv: 'wi' }), unwrapDataKey: async () => ({}),
      encryptVault: async payload => { encryptions++; const id = `${now}-${encryptions}`; return { ciphertext: JSON.stringify(payload.transactions), iv: `iv-${id}`, checksum: `sum-${id}`, schemaVersion: 1 } },
      decryptVault: async ciphertext => ({ transactions: JSON.parse(ciphertext) }),
    },
  })
  context.window = context
  withCalmIcons(context)
  vm.runInContext(source, context)
  const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }
  const app = {
    api: context.MTAuthSync, state: context.MTAuthSync.state, disk, asked, confirms, toasts, downloads, flush,
    rows: read, encryptions: () => encryptions,
    gated: () => classes.has('mt-auth-gated'), gate: () => elements.get('mt-auth-gate')?.innerHTML || '',
    account: () => { let html = ''; context.App.openSubScreen = h => { html = h }; context.MTAuthSync.showAccountScreen(); return html },
    async wait(ms) {
      await flush()
      const end = now + ms
      for (let steps = 0; ; steps++) {
        assert.ok(steps < 2000, 'a retry loop without a delay')
        const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!next) break
        now = Math.max(now, next[1].at); timers.delete(next[0]); next[1].fn(); await flush()
      }
      now = end
      await flush()
    },
    async add(id) { disk.set('rows', JSON.stringify([...read(), id])); context.MTAuthSync.markDirty(); await flush() },
    async setOnline(value) { navigator.onLine = value; for (const fn of winListeners.get(value ? 'online' : 'offline') || []) fn(); await flush() },
    async foreground() { for (const fn of docListeners.get('visibilitychange') || []) fn(); await flush() },
    async tap(action) { for (const fn of docListeners.get('click') || []) fn({ target: { closest: () => ({ dataset: { mtAuthAction: action } }) } }); await flush() },
    // The process dies: nothing pending runs any more, only the disk is left.
    kill() { timers.clear(); disk.set('clock', now - 1_800_000_000_000); return disk },
  }
  context.MTAuthSync.initAuthSync()
  return app.wait(0).then(() => app)
}
const cloudRows = server => JSON.parse(server.vault.ciphertext)

// ── C-01: a conflict the user has not answered writes nothing ─────────────
test('cancelling the conflict writes nothing to the cloud, however long the app stays open', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const a = await launch(server)
  assert.equal(a.state.locked, false)
  server.vault = row(['base', 'from-B'], 2, 'B')
  await a.add('from-A')
  await a.wait(10 * MIN)
  await a.add('from-A-2')
  await a.wait(10 * MIN)
  await a.foreground()
  assert.equal(server.count('PATCH'), 0)
  assert.equal(server.vault.data_version, 2)
  assert.deepEqual(cloudRows(server), ['base', 'from-B'])
  assert.deepEqual(a.rows(), ['base', 'from-A', 'from-A-2'], 'nothing is lost on this device either')
  assert.equal(a.asked.length, 1, 'the dialog does not come back by itself')
  assert.equal(a.toasts.filter(m => /ยังไม่ได้เลือกชุดข้อมูล/.test(m)).length, 1)
  assert.match(a.account(), /ข้อมูลสองเครื่องไม่ตรงกัน[\s\S]*หยุดซิงก์ไว้ก่อน ทั้งสองชุดยังอยู่ครบ/)
  assert.equal(a.api.syncStatus().action, 'sync')
  await a.tap('sync')
  assert.equal(a.asked.length, 2, 'the button asks again')
  assert.equal(server.count('PATCH'), 0)
  await a.wait(61 * MIN)
  await a.foreground()
  assert.equal(a.asked.length, 3, 'and so does coming back to the app after an hour')
})

test('the conflict comes back after a relaunch, whether it was cancelled or the app was closed on it', async () => {
  for (const answer of [null, () => new Promise(() => {})]) {
    const server = cloudServer(row(['base'], 1, 'B'))
    const first = await launch(server, { answer })
    server.vault = row(['base', 'from-B'], 2, 'B')
    await first.add('from-A')
    await first.wait(MIN)
    assert.equal(first.asked.length, 1)
    const again = await launch(server, { disk: first.kill(), answer: 'merge' })
    await again.wait(MIN)
    assert.equal(again.asked.length, 1)
    assert.deepEqual([...again.rows()].sort(), ['base', 'from-A', 'from-B'])
    assert.deepEqual([...cloudRows(server)].sort(), ['base', 'from-A', 'from-B'])
    assert.equal(server.vault.data_version, 3)
    assert.equal(again.state.dirty, false)
    assert.equal(again.state.conflict, null)
  }
})

test('each choice does what it says', async () => {
  for (const [answer, device, cloud, version] of [
    ['cloud', ['base', 'from-B'], ['base', 'from-B'], 2],
    ['local', ['base', 'from-A'], ['base', 'from-A'], 3],
    ['merge', ['base', 'from-A', 'from-B'], ['base', 'from-A', 'from-B'], 3],
  ]) {
    const server = cloudServer(row(['base'], 1, 'B'))
    const a = await launch(server, { answer })
    server.vault = row(['base', 'from-B'], 2, 'B')
    await a.add('from-A')
    await a.wait(MIN)
    assert.deepEqual([...a.rows()].sort(), device, answer)
    assert.deepEqual([...cloudRows(server)].sort(), cloud, answer)
    assert.equal(server.vault.data_version, version, answer)
    assert.equal(a.asked.length, 1, answer)
    assert.equal(a.state.dirty, false, answer)
  }
})

test('a revision that moves between the read and the write asks too, and cancelling keeps it', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const a = await launch(server)
  const handle = server.handle
  server.handle = async (url, options = {}) => {
    if (options.method === 'PATCH' && server.vault.data_version === 1) server.vault = row(['base', 'from-B'], 2, 'B')
    return handle(url, options)
  }
  await a.add('from-A')
  await a.wait(10 * MIN)
  assert.equal(a.asked.length, 1)
  assert.equal(server.count('PATCH'), 1, 'only the refused one')
  assert.deepEqual(cloudRows(server), ['base', 'from-B'])
})

test('after choosing this device, a failed upload is retried without asking again', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const a = await launch(server, { answer: () => { server.mode = 'down'; return Promise.resolve('local') } })
  server.vault = row(['base', 'from-B'], 2, 'B')
  await a.add('from-A')
  await a.wait(4000)
  assert.equal(a.state.dirty, true)
  server.mode = 'ok'
  await a.wait(MIN)
  assert.equal(a.asked.length, 1)
  assert.deepEqual(cloudRows(server), ['base', 'from-A'])
})

// ── C-22: relaunching with unsaved edits and a newer cloud copy ───────────
test('a relaunch never replaces unsaved edits with a newer cloud copy without asking', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const first = await launch(server)
  await first.add('from-A')
  const disk = first.kill()
  server.vault = row(['base', 'from-B'], 2, 'B')
  const again = await launch(server, { disk })
  await again.wait(MIN)
  assert.deepEqual(again.rows(), ['base', 'from-A'])
  assert.equal(again.asked.length, 1)
  assert.equal(server.count('PATCH'), 0)
})

test('a relaunch without unsaved edits still takes the newer cloud copy quietly', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const disk = (await launch(server)).kill()
  server.vault = row(['base', 'from-B'], 2, 'B')
  const again = await launch(server, { disk })
  await again.wait(MIN)
  assert.deepEqual(again.rows(), ['base', 'from-B'])
  assert.equal(again.asked.length, 0)
})

// ── C-02: failures back off ───────────────────────────────────────────────
test('offline: at most one request a minute, then saved within 5 seconds of coming back', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const a = await launch(server)
  server.log.length = 0
  server.mode = 'down'
  await a.setOnline(false)
  await a.add('from-A')
  await a.wait(MIN)
  assert.ok(server.log.length <= 1, server.log.join())
  assert.equal(a.encryptions(), 0)
  server.mode = 'ok'
  await a.setOnline(true)
  await a.wait(5000)
  assert.deepEqual(cloudRows(server), ['base', 'from-A'])
  assert.equal(a.state.dirty, false)
})

test('a server that keeps failing is retried less and less often, with one warning', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const a = await launch(server)
  server.log.length = 0
  server.mode = 'down'
  await a.add('from-A')
  await a.wait(MIN)
  assert.ok(server.log.length <= 5, server.log.join())
  await a.wait(29 * MIN)
  assert.ok(server.log.length <= 14, `${server.log.length} requests in 30 minutes`)
  assert.equal(a.toasts.length, 1)
  server.mode = 'ok'
  await a.wait(7 * MIN)
  assert.equal(a.state.dirty, false)
})

test('a session the server keeps refusing: at most 3 requests in the first minute', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const a = await launch(server)
  server.log.length = 0
  server.mode = '401'
  await a.add('from-A')
  await a.wait(MIN)
  assert.ok(server.log.length <= 3, server.log.join())
})

test('edits made while an upload is in flight go up right after it', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const a = await launch(server)
  const handle = server.handle
  let release
  server.handle = async (url, options = {}) => {
    if (options.method === 'PATCH' && !release) await new Promise(resolve => { release = resolve })
    return handle(url, options)
  }
  await a.add('one')
  await a.wait(3000)
  await a.add('two')
  release()
  await a.wait(3000)
  assert.deepEqual(cloudRows(server), ['base', 'one', 'two'])
  assert.equal(a.state.dirty, false)
})

// ── C-13: writes whose answer never arrives ───────────────────────────────
test('a write that hangs is given up and saved again within a minute, without a false conflict', async () => {
  for (const mode of ['drop-write', 'lose-reply']) {
    const server = cloudServer(row(['base'], 1, 'B'))
    const a = await launch(server)
    server.mode = mode
    await a.add('from-A')
    await a.wait(20_000)
    assert.equal(a.state.syncing, true)
    server.mode = 'ok'
    await a.wait(40_000)
    assert.equal(a.state.syncing, false, mode)
    assert.equal(a.state.dirty, false, mode)
    assert.equal(a.asked.length, 0, mode)
    assert.deepEqual(cloudRows(server), ['base', 'from-A'], mode)
    assert.equal(server.count('PATCH'), mode === 'lose-reply' ? 1 : 2, mode)
  }
})

test('closing the app before the answer arrives is not a conflict on the next launch', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const first = await launch(server)
  server.mode = 'lose-reply'
  await first.add('from-A')
  await first.wait(5000)
  assert.equal(server.vault.data_version, 2)
  await first.add('later')
  const disk = first.kill()
  server.mode = 'ok'
  const again = await launch(server, { disk })
  await again.wait(MIN)
  assert.equal(again.asked.length, 0)
  assert.deepEqual(again.rows(), ['base', 'from-A', 'later'])
  assert.deepEqual(cloudRows(server), ['base', 'from-A', 'later'])
})

test('a late write of this device that lands between the retry read and its write is not a conflict', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const a = await launch(server)
  const handle = server.handle
  let held = null
  server.handle = async (url, options = {}) => {
    if (options.method === 'PATCH' && !held) { held = [url, options]; return new Promise(() => {}) }
    if (options.method === 'PATCH' && held.length) { const [u, o] = held; held = []; await handle(u, o) }
    return handle(url, options)
  }
  await a.add('from-A')
  await a.wait(10_000)
  await a.add('later')
  await a.wait(2 * MIN)
  assert.equal(a.asked.length, 0)
  assert.deepEqual(cloudRows(server), ['base', 'from-A', 'later'])
  assert.equal(a.state.dirty, false)
})

// ── C-03: opening without a connection ────────────────────────────────────
test('an expired token without a connection opens the local data, keeps new edits, and saves them later', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  server.mode = 'down'
  const a = await launch(server, { expired: true, online: false })
  assert.equal(a.gated(), false)
  assert.equal(a.state.session, null)
  assert.equal(server.log.length, 0)
  await a.add('on-the-plane')
  assert.equal(a.state.dirty, true)
  assert.match(a.account(), /ข้อมูลใหม่อยู่ในเครื่องนี้แล้ว จะขึ้น cloud เองเมื่อกลับมาออนไลน์/)
  const disk = a.kill()
  const again = await launch(server, { disk, online: false })
  assert.equal(again.gated(), false)
  assert.equal(again.state.dirty, true, 'the unsaved mark survives a relaunch')
  server.mode = 'ok'
  await again.setOnline(true)
  await again.wait(5000)
  assert.equal(again.state.session.access_token, 'fresh')
  assert.deepEqual(cloudRows(server), ['base', 'on-the-plane'])
  assert.equal(again.state.dirty, false)
})

test('a connection that never answers does not hold the app closed, and reconnects by itself', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const handle = server.handle
  server.handle = () => { server.log.push('HANG'); return new Promise(() => {}) }
  const a = await launch(server, { expired: true })
  assert.equal(a.gated(), false)
  assert.match(a.account(), /กำลังเชื่อมต่อ cloud/)
  await a.wait(13_000)
  assert.equal(a.gated(), false)
  assert.match(a.account(), /ยังเชื่อมต่อ cloud ไม่ได้[\s\S]*ข้อมูลใหม่เก็บในเครื่องนี้ก่อน/)
  assert.equal(a.api.syncStatus().action, 'reconnect')
  server.handle = handle
  await a.wait(MIN)
  assert.equal(a.state.session.access_token, 'fresh')
  assert.equal(a.state.locked, false)
})

test('a revoked session closes the local data again and asks to sign in; unsaved edits stay marked', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  server.refresh = 'revoked'
  const a = await launch(server, { expired: true, saved: { dirtyUserId: 'owner', localRevision: 3, syncedRevision: 2 } })
  await a.wait(1000)
  assert.equal(a.gated(), true)
  assert.match(a.gate(), /เข้าสู่ระบบอีกครั้ง/)
  const saved = JSON.parse(a.disk.get('mt_auth_sync_state'))
  assert.equal(saved.refreshToken, '')
  assert.equal(saved.localRevision, 3)
  assert.deepEqual(a.rows(), ['base'])
})

test('no local data without a finished sign-in: signed out, or never verified here', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const a = await launch(server)
  await a.api.signOut({ clearLocalData: false })
  assert.equal(a.gated(), true)
  server.mode = 'down'
  const out = await launch(server, { disk: a.kill(), online: false })
  assert.equal(out.gated(), true)
  for (const localAccessUserId of ['', 'someone-else', undefined]) {
    const b = await launch(server, { expired: true, online: false, saved: { localAccessUserId } })
    await b.wait(13_000)
    assert.equal(b.gated(), true, String(localAccessUserId))
  }
})

// ── A picked copy that cannot be stored ───────────────────────────────────
test('cloud data that cannot be stored on this device is not recorded as applied', async () => {
  const server = cloudServer(row(['base'], 1, 'B'))
  const a = await launch(server, { answer: 'cloud', applyFails: true })
  server.vault = row(['base', 'from-B'], 2, 'B')
  await a.add('from-A')
  await a.wait(10 * MIN)
  assert.equal(a.asked.length, 1, 'no dialog loop')
  assert.equal(a.state.dirty, true)
  assert.equal(server.count('PATCH'), 0)
  assert.equal(JSON.parse(a.disk.get('mt_auth_sync_state')).lastAppliedVaultVersion, 1)
  assert.deepEqual(a.rows(), ['base', 'from-A'])
})

test('keeping this device without a file of the cloud copy needs a second yes', async () => {
  for (const [confirm, version] of [[false, 2], [true, 3]]) {
    const server = cloudServer(row(['base'], 1, 'B'))
    const a = await launch(server, { answer: 'local', download: 'cancelled', confirm })
    server.vault = row(['base', 'from-B'], 2, 'B')
    await a.add('from-A')
    await a.wait(MIN)
    assert.equal(a.confirms.length, 1)
    assert.equal(server.vault.data_version, version)
  }
})
