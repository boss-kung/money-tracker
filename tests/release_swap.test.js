const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Audit C-05 / C-06: a page gets every file from one release, straight from the
// cache, and a new release replaces the old one as a whole.
const source = fs.readFileSync(path.join(__dirname, '..', 'service-worker_v2.js'), 'utf8')
const ASSETS = ['./', './index.html', './release_manifest.js', './app_v2.js', './ledger.js']
const BASE = 'https://money.example/app/'
const pathOf = value => new URL(typeof value === 'string' ? value : value.url, BASE).pathname

function makeServer(id) {
  const [version, build = ''] = id.split('+')
  const server = { id: build ? `${version}-${build}` : version, version, build, down: false, requests: [], stale: new Set() }
  server.body = name => name.endsWith('release_manifest.js') ? `const version = '${server.version}'\nconst build = '${server.build}'`
    : name.endsWith('/') || name.endsWith('index.html') ? `<script src="app_v2.js?v=${server.version}">` : `${name} of ${server.id}`
  server.fetch = async request => {
    const url = typeof request === 'string' ? request : request.url
    server.requests.push(url)
    if (server.down) throw new TypeError('offline')
    return new Response(server.override?.(pathOf(url)) ?? server.body(pathOf(url)))
  }
  return server
}

function browser(server) {
  const stores = new Map()
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map())
    const store = stores.get(name)
    return { put: async (k, r) => { store.set(pathOf(k), await r.text()) }, match: async k => store.has(pathOf(k)) ? new Response(store.get(pathOf(k))) : undefined }
  }
  const caches = { open, keys: async () => [...stores.keys()], delete: async name => stores.delete(name) }
  const worker = (query, manifest) => {
    const handlers = {}
    const self = { location: { href: `${BASE}service-worker_v2.js${query}`, origin: 'https://money.example', search: query }, addEventListener: (t, fn) => { handlers[t] = fn }, clients: { claim: async () => {} }, registration: {} }
    vm.runInNewContext(source, { self, caches, URL, Response, setTimeout, clients: {}, Request: class { constructor(url) { this.url = url } }, fetch: r => server.fetch(r), importScripts: () => { self.MT_RELEASE = manifest } })
    return {
      install: () => { let p; handlers.install({ waitUntil: x => { p = x } }); return p },
      activate: () => { let p; handlers.activate({ waitUntil: x => { p = x } }); return p },
      async get(file, { navigate = false } = {}) {
        let p; const waits = []
        handlers.fetch({ request: { method: 'GET', url: new URL(file, BASE).href, mode: navigate ? 'navigate' : 'no-cors', headers: { get: () => '' } }, respondWith: x => { p = x }, waitUntil: x => waits.push(x) })
        if (!p) return 'not handled'
        const response = await p; await Promise.all(waits)
        return response.type === 'error' ? 'error' : response.text()
      },
    }
  }
  return { stores, worker }
}
const manifestOf = (version, build = '') => ({ version, build, id: build ? `${version}-${build}` : version, coreAssets: ASSETS })

test('after a release every file still comes from the old release until the new worker takes over', async () => {
  const server = makeServer('1.0+aa')
  const b = browser(server)
  const v1 = b.worker('?v=1.0-aa', manifestOf('1.0', 'aa'))
  await v1.install(); await v1.activate()
  const before = server.requests.length
  Object.assign(server, { version: '2.0', build: 'bb', id: '2.0-bb' })
  assert.match(await v1.get('./', { navigate: true }), /v=1\.0"/)
  assert.match(await v1.get('index.html?code=x', { navigate: true }), /v=1\.0"/)
  assert.equal(await v1.get('app_v2.js?v=1.0'), '/app/app_v2.js of 1.0-aa')
  assert.equal(await v1.get('ledger.js?v=1.0'), '/app/ledger.js of 1.0-aa')
  assert.equal(server.requests.length, before, 'no network at all: opening is as fast on a slow line')

  const v2 = b.worker('?v=2.0-bb', manifestOf('2.0', 'bb'))
  await v2.install()
  assert.equal(await v1.get('ledger.js'), '/app/ledger.js of 1.0-aa', 'waiting: the open page is not touched')
  await v2.activate()
  for (const file of ['app_v2.js', 'ledger.js']) assert.equal(await v2.get(file), `/app/${file} of 2.0-bb`)
  assert.deepEqual([...b.stores.keys()], ['money-tracker-v2-2.0-bb'])
})

test('files of two releases are never stored together', async () => {
  const server = makeServer('1.0+aa')
  const b = browser(server)
  const v1 = b.worker('?v=1.0-aa', manifestOf('1.0', 'aa'))
  await v1.install()
  Object.assign(server, { version: '2.0', build: 'bb', id: '2.0-bb' })
  // The server still answers one file with the previous release.
  server.override = name => name.endsWith('index.html') ? '<script src="app_v2.js?v=1.0">' : null
  await assert.rejects(b.worker('?v=2.0-bb', manifestOf('2.0', 'bb')).install(), /files of another release/)
  assert.deepEqual([...b.stores.keys()], ['money-tracker-v2-1.0-aa'], 'the running release stays complete')
  // A stale manifest reaches the new worker.
  await assert.rejects(b.worker('?v=2.0-bb', manifestOf('1.0', 'aa')).install(), /not served yet/)
  assert.equal(await v1.get('ledger.js'), '/app/ledger.js of 1.0-aa')
  // Same version, new build (someone forgot to bump it).
  await assert.rejects(b.worker('?v=1.0-bb', manifestOf('1.0', 'aa')).install(), /not served yet/)
})

test('an evicted cache loads from the network and is stored again as a whole', async () => {
  const server = makeServer('1.0+aa')
  const b = browser(server)
  const v1 = b.worker('?v=1.0-aa', manifestOf('1.0', 'aa'))
  await v1.install()
  b.stores.clear()
  assert.equal(await v1.get('app_v2.js'), '/app/app_v2.js of 1.0-aa')
  assert.equal(b.stores.get('money-tracker-v2-1.0-aa').size, new Set(ASSETS.map(pathOf)).size)
  server.down = true
  assert.equal(await v1.get('ledger.js'), '/app/ledger.js of 1.0-aa')
  // Evicted while the server already has the next release: nothing is stored.
  b.stores.clear(); server.down = false
  Object.assign(server, { version: '2.0', build: 'bb', id: '2.0-bb' })
  await v1.get('app_v2.js')
  assert.equal(b.stores.has('money-tracker-v2-1.0-aa'), false)
})

test('the release check goes to the server, not to the cache', async () => {
  const b = browser(makeServer('1.0+aa'))
  const v1 = b.worker('?v=1.0-aa', manifestOf('1.0', 'aa'))
  await v1.install()
  assert.equal(await v1.get('release_manifest.js?mt_release_check=1'), 'not handled')
})

test('the published manifest gets a hash of the published files', () => {
  const os = require('node:os')
  const { buildSite } = require('../scripts/build-site.js')
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-build-'))
  try {
    const first = buildSite(out).build
    assert.match(first, /^[0-9a-f]{10}$/)
    assert.equal(buildSite(out).build, first, 'same files, same id')
    const published = fs.readFileSync(path.join(out, 'release_manifest.js'), 'utf8')
    assert.ok(published.includes(`const build = '${first}'`))
    const manifest = {}
    vm.runInNewContext(published, { globalThis: manifest })
    assert.equal(require('../release_manifest.js').build, '', 'the repository copy stays empty')
  } finally { fs.rmSync(out, { recursive: true, force: true }) }
})

test('a page that is already the current release does not register the worker again', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app_v2.js'), 'utf8')
  assert.match(app, /if \(latest && latest !== RELEASE_ID\) await registerRelease\(latest\)/)
})
