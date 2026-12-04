const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')

test('_validateImportPayload reports the original (pre-filter) transaction count', () => {
  const fnStart = app.indexOf('App._validateImportPayload = function')
  assert.ok(fnStart >= 0, '_validateImportPayload not found')
  const fnBody = app.slice(fnStart, app.indexOf('\n  }', fnStart))
  assert.match(fnBody, /originalTransactionCount:\s*data\.transactions\.length/,
    'must report the count before filtering, so callers can show "N skipped out of M in file"')
})

function previewBody() {
  const fnStart = app.indexOf('function openImportPreviewCalm(')
  assert.ok(fnStart >= 0, 'openImportPreviewCalm not found')
  return app.slice(fnStart, app.indexOf('\n  App._cancelImportCalm', fnStart))
}

test('import preview flags the dropped-row count on the transactions row itself, not only in a footnote', () => {
  const fnBody = previewBody()
  assert.match(fnBody, /key === 'transactions' && warnings\.length/, 'the transactions row must carry an inline skipped-count badge — otherwise the shown count silently looks like the file\'s full total')
  assert.match(fnBody, /ข้าม \$\{warnings\.length/)
  assert.match(fnBody, /originalTransactionCount/, 'must show how many rows the file held')
})

test('import preview lists every distinct skip reason (grouped with counts), not just the first 3 raw warnings', () => {
  const fnBody = previewBody()
  assert.equal(/warnings\.slice\(0,\s*3\)/.test(fnBody), false, 'must not truncate to the first 3 warnings — a file with more than 3 distinct skip reasons would hide the rest')
  assert.match(fnBody, /const groups = new Map\(\)/, 'must group warnings so repeated reasons collapse into a count instead of being silently cut off')
})
