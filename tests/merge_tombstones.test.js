'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const T = require('../tombstones.js')

const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
const now = new Date('2026-12-08T10:00:00Z')
const rows = (...ids) => ids.map(id => ({ id }))

test('a deleted row gets a tombstone and an undo removes it', () => {
  const base = T.idSets({ transactions: rows('a', 'b', 'c') })
  let map = T.record({}, base, { transactions: rows('a', 'c') }, now)
  assert.deepEqual(Object.keys(map.transactions), ['b'])
  map = T.record(map, T.idSets({ transactions: rows('a', 'c') }), { transactions: rows('a', 'b', 'c') }, now)
  assert.equal(map.transactions, undefined)
})

test('dropping most of a sizeable collection is a replacement, not deletions', () => {
  const ids = Array.from({ length: 20 }, (_, i) => 'r' + i)
  const map = T.record({}, T.idSets({ transactions: rows(...ids) }), { transactions: rows('r0') }, now)
  assert.equal(map.transactions, undefined)
})

test('merge drops rows deleted on either side and keeps the later time', () => {
  const mine = { transactions: { x: '2026-12-01T00:00:00Z' } }
  const theirs = { transactions: { y: '2026-12-02T00:00:00Z', x: '2026-12-05T00:00:00Z' } }
  const merged = T.merge(mine, theirs, now)
  assert.equal(merged.transactions.x, '2026-12-05T00:00:00Z')
  const local = T.filterRows('transactions', rows('x', 'y', 'z'), merged)
  assert.deepEqual(local.rows.map(r => r.id), ['z'])
  assert.equal(local.dropped, 2)
})

test('a restored row survives a merge with a copy that still has its old deletion', () => {
  const at = '2026-12-05T00:00:00Z'
  const cloud = { transactions: { x: at, y: at } }
  // An undo, a restored backup, and a backup made on an older version.
  const undone = T.record(cloud, T.idSets({ transactions: rows('a') }), { transactions: rows('a', 'x') }, now)
  const backup = T.restore(cloud, {}, { transactions: rows('a', 'x') }, now)
  assert.deepEqual(backup, { restored: { transactions: { x: at } } })
  for (const mine of [undone, backup]) {
    for (const merged of [T.merge(mine, cloud, now), T.merge(cloud, mine, now)]) {
      assert.deepEqual(T.filterRows('transactions', rows('x', 'y'), merged).rows.map(r => r.id), ['x'])
    }
  }
  // Deleted again later, on either device: that deletion wins.
  const later = T.merge(backup, { transactions: { x: '2026-12-06T00:00:00Z' } }, now)
  assert.equal(later.transactions.x, '2026-12-06T00:00:00Z')
  const again = T.record(backup, T.idSets({ transactions: rows('a', 'x') }), { transactions: rows('a') }, now)
  assert.equal(T.merge(again, cloud, now).transactions.x, now.toISOString())
  // The note survives storage and expires like a tombstone.
  assert.deepEqual(T.clean(JSON.parse(JSON.stringify(backup))), backup)
  assert.deepEqual(T.merge(backup, {}, new Date('2028-12-08T00:00:00Z')), {})
})

test('tombstones expire and junk is ignored', () => {
  const map = T.merge({ transactions: { old: '2020-01-01T00:00:00Z', bad: 'nope' }, __proto__x: 1 }, null, now)
  assert.deepEqual(map, {})
})

test('tombstones are stored, loaded, recorded on commit and used by merge', () => {
  const storage = read('storage_v2.js')
  const app = read('app_v2.js')
  assert.match(storage, /deletedRows:\s+\{ key:'mt_deleted_rows', state:true/)
  assert.match(app, /S\.deletedRows = window\.MTTombstones\?\.clean\?\.\(data\.deletedRows\) \|\| \{\}\n  MT_STORAGE_HYDRATED = true\n  resetDeletionBaseline\(\)/)
  assert.match(app, /try \{ recordDeletions\(\) \} catch \(_\) \{\}\n    \}\],\n    afterCommit: \[\(\) => \{\n      try \{ resetDeletionBaseline\(\) \} catch \(_\) \{\}/)
  const restore = app.slice(app.indexOf('App._applyBackupPayload = function'), app.indexOf('App._cloudApplyPayload = function'))
  // The old map is read before the backup's rows (deletedRows included) replace it.
  assert.match(restore, /const deletedBefore = S\.deletedRows\n\s+BACKUP_SCHEMA_KEYS[\s\S]*MTTombstones\?\.restore\?\.\(deletedBefore, normalized\.deletedRows, S\)/)
  assert.match(restore, /resetDeletionBaseline\(\)[\s\S]*saved = persist\(\)/)
  const merge = app.slice(app.indexOf('App._applyImportMergePayload = function'), app.indexOf('const IMPORT_ROWS_CALM'))
  assert.match(merge, /MTTombstones\.merge\(S\.deletedRows, payload\.deletedRows\)/)
  assert.match(merge, /filterRows\(key, current, tombstones\)[\s\S]*filterRows\(key, incoming, tombstones\)/)
  for (const html of ['index.html', 'demo/index.html']) {
    const src = read(html)
    assert.ok(src.indexOf('tombstones.js') > 0 && src.indexOf('tombstones.js') < src.indexOf('app_v2.js'), html)
  }
  assert.ok(require('../release_manifest.js').coreAssets.includes('./tombstones.js'))
})
