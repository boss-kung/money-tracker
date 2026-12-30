const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const appSource = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')

function functionBody(name) {
  const marker = `${name} = function`
  const start = appSource.indexOf(marker)
  assert.notEqual(start, -1, `${name} should exist`)
  const next = appSource.indexOf('\n  App.', start + marker.length)
  assert.notEqual(next, -1, `${name} body should be bounded by the next App function`)
  return appSource.slice(start, next)
}

test('add transaction category grid moves the active category to the front on rerender', () => {
  assert.match(functionBody('App._renderAddTxDetail'), /App\._catButtonsHtml\(type\)/)
  const vm = require('node:vm')
  const src = functionBody('App._catButtonsHtml')
  const S = { tx: { categoryId: 'c' }, categories: {} }
  const App = {}
  vm.runInNewContext(src, { App, S, window: { MTIcons: { tile: () => '', iconFor: () => '' } }, MTSafeRender: { jsArg: JSON.stringify }, esc: String, getFrequentCategories: () => [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }] })
  const order = () => [...App._catButtonsHtml('expense').matchAll(/data-catid="(\w)"/g)].map(m => m[1]).join('')
  assert.equal(order(), 'cab')
  S.tx.txSuggestedFields = { categoryId: 'b' }
  assert.equal(order(), 'bac', 'a suggestion leads')
  S.tx = {}
  assert.equal(order(), 'abc')
})

test('add transaction keeps other category last unless other is the active category', () => {
  assert.match(appSource, /const isOtherActive\s*=\s*Array\.from\(grid\.children\)\.some/)
  assert.match(appSource, /btn\.dataset\.catid\s*===\s*S\.tx\?\.categoryId/)
  assert.match(appSource, /lbl\s*===\s*'อื่น'\s*\|\|\s*lbl\s*===\s*'อื่นๆ'/)
  assert.match(appSource, /if\s*\(!hasSuggestion\s*&&\s*!isOtherActive\)/)
})
