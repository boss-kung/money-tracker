const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// C-18: a button whose module did not load must say so and offer a retry.
const app = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')
const src = app.slice(app.indexOf('App.ensureFeatureAndCall = function'), app.indexOf('App.invalidateDerivedState = '))

function setup(load) {
  const toasts = []
  const ctx = vm.createContext({ App: {}, window: { MTFeatureLoader: { load, ready: () => false } }, console: { warn() {} }, setTimeout, clearTimeout,
    toast: (msg, type, opts = {}) => { const t = { msg, type, ...opts, open: true, dismiss() { t.open = false } }; toasts.push(t); return t } })
  vm.runInContext(src, ctx)
  return { App: ctx.App, toasts }
}

test('a failed load shows an error whose retry opens the screen', async () => {
  let online = false
  const { App, toasts } = setup(() => online ? Promise.resolve(true) : Promise.reject(new Error('blocked')))
  let opened = 0
  App.openLoansScreen = () => { opened++; return 'ok' }
  assert.equal(await App.ensureFeatureAndCall('advanced', 'openLoansScreen'), undefined)
  assert.equal(opened, 0)
  assert.equal(toasts.at(-1).type, 'error')
  online = true
  assert.equal(await toasts.at(-1).action.run(), 'ok')
  assert.equal(opened, 1)
})

test('a module that loads without its screen is an error too, not silence', async () => {
  const { App, toasts } = setup(() => Promise.resolve(true))
  await App.ensureFeatureAndCall('statement', '_openStatementImport')
  assert.equal(toasts.length, 1)
  assert.equal(toasts[0].type, 'error')
})

test('a slow load says it is opening and clears that message; a fast one stays quiet', async () => {
  const slow = setup(() => new Promise(r => setTimeout(r, 450)))
  slow.App.x = () => {}
  await slow.App.ensureFeatureAndCall('g', 'x')
  assert.deepEqual(slow.toasts.map(t => [t.type, t.open]), [['loading', false]])
  const fast = setup(() => Promise.resolve(true))
  fast.App.x = () => {}
  await fast.App.ensureFeatureAndCall('g', 'x')
  assert.equal(fast.toasts.length, 0)
})
