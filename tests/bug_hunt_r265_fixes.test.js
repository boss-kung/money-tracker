'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')

test('silent cloud apply re-checks local saves made while the vault decrypts', () => {
  const src = read('auth_sync.js')
  const fn = src.slice(src.indexOf('async function restoreRemoteWithCurrentKey('), src.indexOf('function downloadBackup('))
  const capture = fn.indexOf('const startRevision = Number(state.dirtyRevision || 0)')
  const firstAwait = fn.indexOf('await ')
  assert.ok(capture > 0 && capture < firstAwait, 'revision is read before the first await')
  assert.match(fn, /if \(onlyIfClean && \(state\.dirty \|\| Number\(state\.dirtyRevision \|\| 0\) !== startRevision\)\) \{\n\s*return handleRemoteConflict\(remote\)/)
  assert.ok(fn.indexOf('handleRemoteConflict(remote)') < fn.indexOf('applyPayload(payload)'))
  assert.equal((src.match(/restoreRemoteWithCurrentKey\(remote, \{ onlyIfClean: true \}\)/g) || []).length, 2, 'both silent paths opt in')
})

test('service worker install fails when a core asset cannot be cached', async () => {
  const src = read('service-worker_v2.js')
  const code = src.slice(src.indexOf('async function putIfUsable('), src.indexOf('async function matchCached('))
  const deleted = []
  const ctx = {
    STATIC_ASSETS: ['./a.js', './b.js'], CACHE_NAME: 'c1', APP_VERSION: 'v1', URL,
    self: { location: { href: 'https://mt.example/service-worker_v2.js' }, MT_RELEASE: { id: 'v1' } },
    Request: class { constructor(url) { this.url = url } },
    fetch: async req => req.url.includes('/b.js') ? { ok: false, status: 503 } : { ok: true, type: 'basic', clone() { return this } },
    caches: { open: async () => ({ put: async () => {}, match: async () => null }), delete: async name => { deleted.push(name); return true } },
  }
  vm.createContext(ctx)
  vm.runInContext(code + '\nthis.precache = precache', ctx)
  await assert.rejects(ctx.precache(), /precache incomplete: \.\/b\.js: 503/)
  assert.deepEqual(deleted, ['c1'])
  ctx.fetch = async () => ({ ok: true, type: 'basic', clone() { return this } })
  await ctx.precache()
})

test('every core asset exists, so a strict precache can complete', () => {
  for (const asset of require('../release_manifest.js').coreAssets) {
    const file = asset.replace(/^\.\//, '').split('?')[0] || 'index.html'
    assert.ok(fs.existsSync(path.join(root, file)), asset)
  }
})

test('backup normalize turns numeric strings into numbers', () => {
  const src = read('storage_v2.js')
  const fields = src.slice(src.indexOf('const NUMERIC_BACKUP_FIELDS'), src.indexOf('\n})\n', src.indexOf('const NUMERIC_BACKUP_FIELDS')) + 4)
  const fnStart = src.indexOf('  _coerceNumericFields(payload) {')
  const fnEnd = src.indexOf('\n  },\n', fnStart) + 4
  const ctx = {}
  vm.createContext(ctx)
  vm.runInContext(fields + '\nconst Storage = {' + src.slice(fnStart, fnEnd) + '}\nthis.Storage = Storage', ctx)
  const payload = {
    transactions: [{ amount: '100' }, { amount: '1,250.50' }, { amount: 'abc' }, { amount: 7 }],
    wallets: [{ balance: '-20', openingBalance: '' }],
    budgets: [{ monthlyLimit: '3000' }],
  }
  ctx.Storage._coerceNumericFields(payload)
  assert.deepEqual(payload.transactions.map(t => t.amount), [100, 1250.5, 'abc', 7])
  assert.equal(payload.wallets[0].balance, -20)
  assert.equal(payload.wallets[0].openingBalance, '')
  assert.equal(payload.budgets[0].monthlyLimit, 3000)
  assert.match(src, /Storage\._coerceNumericFields\(normalized\)\n\s*return normalized/)
})

test('sums over imported amounts use Number()', () => {
  assert.match(read('split_bill.js'), /sum \+ Number\(t\.amount \|\| 0\), 0\)/)
  const si = read('statement_import.js')
  assert.match(si, /out \+= Number\(it\.amount \|\| 0\)/)
  assert.match(si, /inn \+= Number\(it\.amount \|\| 0\)/)
  assert.doesNotMatch(read('finance_intelligence.js'), /s\+c\.amount,0\)/)
})

test('finance intelligence and insights read the live month', () => {
  const fi = read('finance_intelligence.js')
  assert.match(fi, /function currentMonth\(\) \{\n\s*if \(typeof getTHISMONTH === 'function'\) return getTHISMONTH\(\)/)
  assert.doesNotMatch(read('ai_insights.js'), /\? THIS_MONTH\b/)
})
