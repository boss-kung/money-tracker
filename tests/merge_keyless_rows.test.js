const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// P0 (bug hunt 2026-12-07): a merge import or the cloud "รวมทั้งสองชุด" choice
// keyed every row by id. Budgets ({categoryId, monthlyLimit}) and net-worth
// snapshots ({date, ...}) have no id, so all local rows collapsed to one and
// incoming rows were never added.
const app = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')
const start = app.indexOf('  function mergeByKey(current = [], incoming = [], keyOf) {')
const end = app.indexOf('  function mergeObjectByKey(', start)
assert.ok(start >= 0 && end > start, 'merge helpers exist')
const ctx = {}
vm.runInNewContext(`${app.slice(start, end)}\nthis.mergeById = mergeById; this.mergeByKey = mergeByKey; this.KEYS = MERGE_ROW_KEYS`, ctx)
const merge = key => (cur, inc) => ctx.mergeByKey(cur, inc, ctx.KEYS[key])

test('merging an identical copy keeps every budget', () => {
  const budgets = [1, 2, 3, 4].map(n => ({ categoryId: `c${n}`, monthlyLimit: n * 100 }))
  const result = merge('budgets')(budgets, JSON.parse(JSON.stringify(budgets)))
  assert.equal(result.rows.length, 4)
  assert.equal(result.added, 0)
  assert.deepEqual(result.rows, budgets)
})

test('a budget for a new category is added, the same category keeps this device', () => {
  const result = merge('incomeBudgets')(
    [{ categoryId: 'salary', monthlyLimit: 30000 }],
    [{ categoryId: 'salary', monthlyLimit: 1 }, { categoryId: 'bonus', monthlyLimit: 5000 }],
  )
  assert.deepEqual(result.rows, [{ categoryId: 'salary', monthlyLimit: 30000 }, { categoryId: 'bonus', monthlyLimit: 5000 }])
})

test('net-worth history merges by date', () => {
  const local = ['2026-10-01', '2026-11-01', '2026-12-01'].map(date => ({ date, net: 1 }))
  const result = merge('netWorthSnapshots')(local, [{ date: '2026-09-01', net: 9 }, { date: '2026-11-01', net: 2 }])
  assert.equal(result.rows.length, 4)
  assert.equal(result.rows.find(r => r.date === '2026-11-01').net, 1)
})

test('rows without a key on this device are never dropped', () => {
  const result = ctx.mergeById([{ a: 1 }, { a: 2 }, { id: 'x' }], [{ id: 'y' }, { b: 1 }])
  assert.equal(result.rows.length, 4)
  assert.equal(result.added, 1)
  assert.equal(result.skipped, 1)
})

test('the merge uses the per-collection keys and sorts snapshots by date', () => {
  const merge = app.slice(app.indexOf('  App._applyImportMergePayload = function(payload) {'), app.indexOf('  const IMPORT_ROWS_CALM'))
  assert.match(merge, /MERGE_ROW_KEYS\[key\]\s*\?\s*mergeByKey\(S\[key\] \|\| \[\], payload\[key\] \|\| \[\], MERGE_ROW_KEYS\[key\]\)/)
  assert.match(merge, /S\.netWorthSnapshots = \(S\.netWorthSnapshots \|\| \[\]\)\.slice\(\)\.sort\(/)
})
