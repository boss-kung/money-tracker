const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')

function memoryStorage(seed = {}) {
  const values = new Map(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]))
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
    key: index => [...values.keys()][index] ?? null,
    get length() { return values.size },
  }
}

function loadStorage(localStorage) {
  const context = { localStorage, module: { exports: {} }, setTimeout() {}, console }
  context.window = context
  require('node:vm').runInNewContext(read('storage_v2.js'), context)
  return context.module.exports
}

const lifePlan = { id: 'life-1', title: 'ดาวน์บ้าน', targetAmount: 500000 }
const memoryRow = { id: 'mem-1', title: 'โบนัส', month: '2026-11', amount: 20000 }
const profile = { riskLevel: 'medium', dependents: 1 }

test('the JSON export button (preferState) keeps the finance-assistant collections', () => {
  const Storage = loadStorage(memoryStorage({
    mt_financial_life_plans: [lifePlan],
    mt_financial_memory: [memoryRow],
    mt_financial_profile: profile,
    mt_financial_action_log: [{ id: 'act-1' }],
    mt_financial_recommendation_feedback: [{ id: 'rec-1', rating: 'helpful' }],
  }))
  const payload = JSON.parse(JSON.stringify(Storage.buildExportPayload({ transactions: [], wallets: [] }, { preferState: true })))
  assert.deepEqual(payload.financialLifePlans, [lifePlan])
  assert.deepEqual(payload.financialMemory, [memoryRow])
  assert.deepEqual(payload.financialProfile, profile)
  assert.deepEqual(payload.financialActionLog, [{ id: 'act-1' }])
  assert.deepEqual(payload.financialRecommendationFeedback, [{ id: 'rec-1', rating: 'helpful' }])
})

test('every state:false collection is read from storage on the preferState export path', () => {
  const source = read('storage_v2.js')
  const stored = [...source.matchAll(/^\s*(\w+):\s*\{ key:'(mt_\w+)', state:false/gm)].map(m => [m[1], m[2]])
  assert.ok(stored.length >= 8, 'expected the finance-assistant collections in COLLECTIONS')
  const seed = Object.fromEntries(stored.map(([name, key]) => [key, { marker: name }]))
  const Storage = loadStorage(memoryStorage(seed))
  const payload = Storage.buildExportPayload({ transactions: [], wallets: [] }, { preferState: true })
  for (const [name] of stored) assert.equal(payload[name]?.marker, name, `${name} missing from the JSON export`)
})

test('exported life plans survive the import normalizer', () => {
  const Storage = loadStorage(memoryStorage({ mt_financial_life_plans: [lifePlan], mt_financial_profile: profile }))
  const file = JSON.parse(JSON.stringify(Storage.buildExportPayload({ transactions: [], wallets: [] }, { preferState: true })))
  const normalized = JSON.parse(JSON.stringify(Storage.normalizeBackupPayload(file)))
  assert.deepEqual(normalized.financialLifePlans, [lifePlan])
  assert.deepEqual(normalized.financialProfile, profile)
})

test('Merge import adds life plans, memory, profile, action log and feedback after a successful save', () => {
  const source = read('app_v2.js')
  const start = source.indexOf('App._applyImportMergePayload = function')
  const body = source.slice(start, source.indexOf('\n  }\n', start))
  const list = source.slice(source.indexOf('const MERGE_STORED_COLLECTIONS'), start)
  for (const key of ['financialLifePlans', 'financialMemory', 'financialActionLog', 'financialRecommendationFeedback']) {
    assert.match(list, new RegExp(`\\['${key}'`), `${key} not merged`)
  }
  assert.match(body, /MERGE_STORED_COLLECTIONS\.forEach/)
  assert.match(body, /'financialProfile'/)
  const saveAt = body.indexOf('const saved = persist()')
  const writeAt = body.indexOf('pendingCollectionWrites.forEach')
  assert.ok(saveAt > 0 && writeAt > saveAt, 'stored collections must be written only after persist() succeeds')
  assert.ok(writeAt < body.indexOf('Storage.endRecoveryWrite(true)'), 'writes must land inside the recovery write window')
})

test('import preview lists life plans', () => {
  assert.match(read('app_v2.js'), /\['financialLifePlans', 'แผนชีวิต', 'compass'\]/)
})
