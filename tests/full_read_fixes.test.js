// Fixes from the full read of r274 (docs/project-audit/13_FULL_READ_R274.md).
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const app = read('app_v2.js')
const between = (src, a, b) => {
  const i = src.indexOf(a)
  assert.notEqual(i, -1, `missing: ${a}`)
  const j = src.indexOf(b, i + a.length)
  assert.notEqual(j, -1, `missing: ${b}`)
  return src.slice(i, j)
}

test('C-23: the boot screen timer stops once the screen is hidden', () => {
  const src = between(app, 'let bootScreenHideRequested = false', 'window.MTBootScreen = {')
  const run = ready => {
    const queue = []
    const marks = []
    const el = { dataset: {}, classList: { add() {} }, remove() {} }
    const ctx = vm.createContext({
      window: { MTBootCssReady: ready, MTBoot: { mark: (n, e) => marks.push([n, e]) } },
      document: { getElementById: id => id === 'mt-boot-screen' ? el : { media: 'print', sheet: null } },
      setTimeout: fn => { queue.push(fn) },
    })
    vm.runInContext(src + ';this.request = requestHideBootScreen', ctx)
    ctx.request('boot')
    let ticks = 0
    while (queue.length && ticks < 200) { ticks++; queue.shift()() }
    return { ticks, marks }
  }
  assert.ok(run(true).ticks <= 1, 'CSS ready: no retry loop')
  const slow = run(false)
  assert.ok(slow.ticks < 40, `CSS never ready: gives up, ran ${slow.ticks} times`)
  assert.ok(slow.marks.every(([, e]) => String(e.reason).length < 40), 'the reason does not grow')
})

test('C-26: hidden wallets leave the list and pickers but can be shown again', () => {
  assert.match(between(app, 'function visibleWallets() {', '\n  }\n'), /!w\.hiddenFromWalletList && !w\.archived/)
  const del = between(app, 'App.deleteWallet = function', 'App.deleteCategory = function')
  assert.match(del, /confirmLabel: refs > 0 \? 'ซ่อนกระเป๋า' : 'ลบกระเป๋า'/)
  assert.match(del, /App\.unhideWallet = function/)
  assert.match(app, /กระเป๋าที่ซ่อน · \$\{hiddenRows\.length\}/)
})
