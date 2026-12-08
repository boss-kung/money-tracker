'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const toastSrc = fs.readFileSync(path.join(root, 'toast_v2.js'), 'utf8')
const soundSrc = fs.readFileSync(path.join(root, 'sounds_v2.js'), 'utf8')

// A call whose result nobody reads: not assigned, returned, compared or negated.
function bareCalls(src) {
  return src.split('\n').filter(line => {
    if (/^\s*\/\//.test(line)) return false
    if (!/(^|[^.\w!])persist\(\)/.test(line)) return false
    return !/(=|return|&&|\|\||!)\s*persist\(\)|persist\(\)\s*(===|!==)/.test(line)
  }).length
}

test('no new unchecked persist() calls (ratchet: only lower this budget)', () => {
  const budget = 50
  const count = bareCalls(app)
  assert.ok(count <= budget, `app_v2.js has ${count} persist() calls that ignore the result (budget ${budget}). Check the result or use commitMutation().`)
})

test('a failed persist() marks the current task so success feedback is held back', () => {
  const start = app.indexOf('function markPersistFailedTick() {')
  const end = app.indexOf('\nfunction persist(', start)
  assert.ok(start > 0 && end > start)
  const ctx = { setTimeout: fn => { ctx.pending = fn } }
  vm.createContext(ctx)
  vm.runInContext(app.slice(start, end) + '\nmarkPersistFailedTick()', ctx)
  assert.equal(ctx.__MT_PERSIST_FAILED_TICK, true)
  ctx.pending()
  assert.equal(ctx.__MT_PERSIST_FAILED_TICK, false)
  const persistBody = app.slice(end, app.indexOf('\nfunction commitMutation('))
  assert.match(persistBody, /if \(!ok\) \{[\s\S]*markPersistFailedTick\(\)/)
})

test('toast, MTToast and MTSound drop success feedback in a failed-save task', () => {
  assert.match(app, /window\.MTToast\.show\(msg, \{ \.\.\.opts, type \}\)\n\s*if \(\(type === 'success' \|\| type === 'ok'\) && [^\n]*__MT_PERSIST_FAILED_TICK === true\) return null/)
  assert.match(toastSrc, /toneOf\(type\) === 'ok' && globalThis\.__MT_PERSIST_FAILED_TICK === true\) return null/)
  assert.match(soundSrc, /!opts\.preview && globalThis\.__MT_PERSIST_FAILED_TICK === true\) return false/)
})

test('postRecurringNow rolls the posted row back when the save fails', () => {
  const start = app.indexOf('App.postRecurringNow = function')
  const body = app.slice(start, app.indexOf('App.skipRecurringNow = function', start))
  assert.match(body, /saved = persist\(\) === true/)
  assert.match(body, /if \(!saved\) \{[\s\S]*filter\(row => row\.id !== tx\.id\)[\s\S]*return\n\s*\}/)
})
