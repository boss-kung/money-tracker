const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Audit C-04: a restore or import that cannot be stored must leave memory and
// storage exactly as they were. It used to keep the new data in S while saying
// "ข้อมูลต้นฉบับยังถูกเก็บไว้", and the next successful save wrote it.
const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const slice = (from, to) => { const a = app.indexOf(from); assert.ok(a >= 0, from); return app.slice(a, app.indexOf(to, a)) }

function setup() {
  const data = new Map()
  const disk = { full: false }
  const localStorage = {
    get length() { return data.size }, key: i => [...data.keys()][i] ?? null,
    getItem: k => data.has(String(k)) ? data.get(String(k)) : null,
    setItem(k, v) {
      if (disk.full && String(v).includes('from-file')) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e }
      data.set(String(k), String(v))
    },
    removeItem: k => data.delete(String(k)), clear: () => data.clear(),
  }
  const toasts = []
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {}, debug() {} }, localStorage, setTimeout, clearTimeout, structuredClone, TextEncoder, Blob,
    toast: m => toasts.push(m), document: { getElementById: () => null, documentElement: { classList: { contains: () => false } } },
    addEventListener() {}, App: {}, S: {}, applyTheme() {}, normalizeCreditCardWallets() {},
  })
  context.window = context
  for (const file of ['storage_v2.js', 'tombstones.js', 'state_commit.js']) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context)
  vm.runInContext(`
    ${slice('let MT_DELETION_BASELINE = null', 'function getStateCommit()')}
    const commit = MTStateCommit.create({ readState: () => S, storage: Storage, beforeCommit: [() => recordDeletions()], afterCommit: [() => resetDeletionBaseline()] })
    const persist = () => commit.commit({ reason: 'test' }).ok
    App.recalculateWalletBalances = () => S.wallets.forEach(w => { w.balance = S.transactions.reduce((sum, t) => sum + (t.walletId === w.id ? t.amount : 0), 0) })
    ${slice('  App._applyBackupPayload = function(data) {', '  App._cloudState = function() {')}
    ${slice('  function mergeByKey(', '  // ── Calm Minimal import preview')}
    globalThis.api = { Storage, persist, baseline: () => MT_DELETION_BASELINE }
  `, context)
  const { Storage, persist } = context.api
  Object.assign(context.S, vm.runInContext('Storage.init()', context), {
    wallets: [{ id: 'cash', name: 'เงินสด', openingBalance: 0, balance: 0 }],
    transactions: Array.from({ length: 70 }, (_, i) => ({ id: `mine-${i}`, type: 'expense', amount: 10, walletId: 'cash', date: '2026-12-01' })),
    deletedRows: {},
  })
  Storage.saveCollection('financialMemory', [{ id: 'my-memory' }])
  assert.equal(persist(), true)
  const file = {
    ...JSON.parse(JSON.stringify(Storage.buildExportPayload(context.S))),
    wallets: [{ id: 'cash', name: 'from-file', openingBalance: 5, balance: 5 }, { id: 'w2', name: 'from-file', openingBalance: 0, balance: 0 }],
    transactions: [{ id: 'from-file', type: 'expense', amount: 999, walletId: 'cash', date: '2026-12-02' }],
    goals: [{ id: 'from-file', name: 'from-file' }], financialMemory: [{ id: 'from-file' }],
    deletedRows: { transactions: { 'mine-0': '2026-12-20T00:00:00.000Z' } },
  }
  // Everything saved in S, and every key on disk (lastSavedAt style bookkeeping excluded by comparing before/after of a failed call only).
  const memory = () => JSON.stringify(Storage.collectionNames.filter(n => Storage.isStateCollection(n)).map(n => [n, context.S[n]]))
  const stored = () => JSON.stringify([...data].sort())
  return { context, disk, file, toasts, memory, stored, persist, Storage }
}

for (const [name, call] of [
  ['replace', h => h.context.App._applyBackupPayload(h.file)],
  ['merge', h => h.context.App._applyImportMergePayload(h.Storage.normalizeBackupPayload(h.file))],
]) {
  test(`${name}: a full storage leaves memory and storage unchanged, and the next save keeps the old data`, () => {
    const h = setup()
    const memory = h.memory(), stored = h.stored(), baseline = JSON.stringify(h.context.api.baseline())
    h.disk.full = true
    assert.equal(call(h), null)
    assert.equal(h.memory(), memory)
    assert.equal(h.stored(), stored)
    assert.equal(JSON.stringify(h.context.api.baseline()), baseline)
    assert.equal(h.toasts.length, 1)
    h.disk.full = false
    assert.equal(h.persist(), true)
    assert.equal(JSON.parse(h.context.localStorage.getItem('mt_transactions')).length, 70)
    assert.deepEqual(JSON.parse(JSON.stringify(h.Storage.loadCollection('financialMemory', []))), [{ id: 'my-memory' }])
  })

  test(`${name}: an error half way through is rolled back too`, () => {
    const h = setup()
    const memory = h.memory(), stored = h.stored()
    h.context.App.ensureCryptoState = () => { throw new Error('bad row in the file') }
    assert.equal(call(h), null)
    assert.equal(h.memory(), memory)
    assert.equal(h.stored(), stored)
  })

  test(`${name}: with room to write, the data and the collections outside S are stored`, () => {
    const h = setup()
    assert.ok(call(h))
    const ids = JSON.parse(h.context.localStorage.getItem('mt_transactions')).map(t => t.id)
    assert.ok(ids.includes('from-file'))
    assert.equal(ids.length, name === 'replace' ? 1 : 70, 'merge: 70 - 1 deleted elsewhere + 1 new')
    assert.ok(h.Storage.loadCollection('financialMemory', []).some(row => row.id === 'from-file'))
  })
}

// C-17: categories had no tombstone, so a deleted one came back after every merge.
test('merge: a deleted category stays deleted, unless the other copy still uses it', () => {
  const h = setup()
  const { S, App } = h.context
  const cat = id => ({ id, label: id })
  S.categories = { expense: [cat('food'), cat('gym'), cat('pets')], income: [cat('salary')] }
  assert.equal(h.persist(), true)
  const other = JSON.parse(JSON.stringify(h.Storage.buildExportPayload(S)))
  other.transactions.push({ id: 'theirs', type: 'expense', amount: 5, walletId: 'cash', categoryId: 'pets', date: '2026-12-03' })

  S.categories.expense = [cat('food')]
  assert.equal(h.persist(), true)
  assert.deepEqual(Object.keys(S.deletedRows.categories).sort(), ['gym', 'pets'])

  assert.ok(App._applyImportMergePayload(h.Storage.normalizeBackupPayload(other)))
  assert.deepEqual(S.categories.expense.map(c => c.id).sort(), ['food', 'pets'])
  assert.deepEqual(S.categories.income.map(c => c.id), ['salary'])
  assert.deepEqual(Object.keys(S.deletedRows.categories), ['gym'])
})
