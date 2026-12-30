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

test('C-27: a gold source that never answers is given up on', async () => {
  const gold = require('../gold_market.js')
  const store = new Map()
  const started = Date.now()
  const out = await gold.fetchThaiGoldViaSource({
    fetchImpl: () => new Promise(() => {}),
    storage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    tryMs: 20, totalMs: 120,
  })
  assert.equal(out, null)
  assert.ok(Date.now() - started < 1500)
})

test('C-27, C-38: a pull asks for the revision first and reports failures to its caller', () => {
  const sync = read('auth_sync.js')
  assert.match(sync, /VAULT_HEAD_COLUMNS = 'user_id,data_version,iv,checksum,updated_at'/)
  assert.match(sync, /pullRemoteVault\(\{ silent: true, throwOnError: true, quiet: true, light: true \}\)/)
})

test('C-39: editing a row without changing it leaves the budget line as it is', () => {
  const tx = { id: 't1', type: 'expense', categoryId: 'food', amount: 165, date: '2026-12-10' }
  const S = { settings: {}, transactions: [tx], budgets: [], categories: {}, txMode: 'edit', editingTxId: 't1' }
  const App = {}
  vm.runInNewContext(between(app, '  App._budgetImpact = function (catId, amount) {', '  function _injectBudgetChip() {'), {
    App, S, Math, getTHISMONTH: () => '2026-12',
    Calc: { isPostedTx: () => true, getExpenseLedgerAmount: t => t.amount, getBudgetProgress: () => [{ categoryId: 'food', label: 'อาหาร', monthlyLimit: 8000, spent: 1310 }] },
  })
  assert.equal(App._budgetImpact('food', 165).text, 'งบ อาหาร คงเหลือ ฿6,690')
  S.txMode = 'add'
  assert.equal(App._budgetImpact('food', 165).text, 'งบ อาหาร คงเหลือ ฿6,525')
})

test('C-39: the over-budget toast uses the real percentage', () => {
  const src = between(app, 'function checkBudgetAlerts (month) {', '\n  }\n')
  assert.match(src, /const used = Number\(b\.rawPct \?\? b\.pct\)/)
  assert.doesNotMatch(src, /Math\.round\(b\.pct\)/)
})

test('C-28: a deleted legacy benefit rule is not rebuilt', () => {
  assert.match(app, /\[`benefitRuleRemoved:\$\{ruleId\}`\]: true/)
  assert.match(between(app, 'function ensureCCBenefitRulesState() {', '\n  }\n'), /S\.migrations\[`benefitRuleRemoved:\$\{rule\.id\}`\]\) return/)
})

test('C-37: behind the app lock only the lock itself may show a message', () => {
  assert.match(read('toast_v2.js'), /if \(locked && !opts\.lock\) \{ opts\.onDone\?\.\('lock', null\); return null \}/)
  assert.match(read('app_lock.js'), /MTToast\?\.clear\?\.\(\)/)
})
