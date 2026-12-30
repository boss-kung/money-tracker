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

test('C-32: a bought row cannot shrink below what was already sold', () => {
  const App = {}
  vm.runInNewContext(`${between(app, '  App._investTradeMinBuy = function', '  // Deleting a buy whose units')}`, {
    App, Math, Number, round8: n => Math.round((Number(n) || 0) * 1e8) / 1e8,
  })
  // 2 at the start, bought 5, sold 6: 1 left, so the buy must stay at 4 or more.
  const minBuy = App._investTradeMinBuy({ units: 1 }, { type: 'investment_buy', units: 5 })
  assert.equal(minBuy, 4)
  const check = units => App._validateInvestTrade({ side: 'buy', units, amount: 1, cashWalletId: 'c', maxSell: 0, minBuy }).units
  assert.match(check(1), /ไม่ต่ำกว่า 4/)
  assert.equal(check(4), undefined)
  assert.match(app, /registerDeleteTxMiddleware\?\.\('sub', 'invest\.units'/)
})

test('C-41: a full device frees its copies and saves, or names the real reason', () => {
  const src = read('storage_v2.js')
  const make = limit => {
    const map = new Map()
    const used = () => [...map].reduce((n, [k, v]) => n + k.length + v.length, 0)
    const localStorage = {
      get length() { return map.size },
      key: i => [...map.keys()][i] ?? null,
      getItem: k => map.has(k) ? map.get(k) : null,
      removeItem: k => { map.delete(k) },
      setItem: (k, v) => {
        const before = map.get(k)
        map.set(k, String(v))
        if (used() > limit.bytes) {
          before === undefined ? map.delete(k) : map.set(k, before)
          throw Object.assign(new Error('exceeded the quota'), { name: 'QuotaExceededError' })
        }
      },
    }
    const ctx = vm.createContext({ localStorage, console, setTimeout: () => 0, Date, JSON, Math })
    vm.runInContext(src + ';globalThis.St = Storage', ctx)
    return { St: ctx.St, localStorage, used }
  }
  const limit = { bytes: 1e9 }
  const a = make(limit)
  a.St.init?.()
  const state = { transactions: [], wallets: [], settings: {}, upcomingBills: [] }
  assert.equal(a.St.saveAll(state), true)
  a.localStorage.setItem('mt_boot_last_log', 'x'.repeat(5000))
  limit.bytes = a.used()
  state.transactions = [{ id: 't1', type: 'expense', amount: 1 }]
  assert.equal(a.St.saveAll(state), true, 'the old log made room')
  limit.bytes = a.used()
  state.transactions = [...state.transactions, { id: 't2', type: 'expense', amount: 1 }]
  assert.equal(a.St.saveAll(state), false)
  assert.equal(a.St.lastSaveError.quota, true)
  assert.match(app, /Storage\.lastSaveError\?\.quota/)
})

test('C-30: a saved life plan is marked for the cloud, rebuilt rows are not', () => {
  const src = read('finance_intelligence.js')
  assert.match(src, /USER_KEYS = new Set\(\[MEMORY_KEY, LIFE_PLAN_KEY, PROFILE_KEY, FEEDBACK_KEY, ACTION_LOG_KEY\]\)/)
  assert.match(src, /MTAuthSync\?\.markDirty\?\.\(\)/)
})

test('P-01: a rescue restore counts as a local change for sync', () => {
  const html = read('rescue.html')
  const store = new Map([['mt_auth_sync_state', JSON.stringify({ userId: 'u1', localRevision: 4, syncedRevision: 4 })], ['mt_deleted_rows', '{"transactions":{"t1":"2026-12-01"}}']])
  const ctx = vm.createContext({ JSON, Math, Number, readJSON: k => JSON.parse(store.get(k) || 'null'), localStorage: { setItem: (k, v) => store.set(k, v) } })
  vm.runInContext(between(html, 'function noteRestoreForSync(payload) {', 'function showRestoreError') + ';noteRestoreForSync({})', ctx)
  const sync = JSON.parse(store.get('mt_auth_sync_state'))
  assert.equal(sync.localRevision, 5)
  assert.equal(sync.syncedRevision, 4)
  assert.equal(store.get('mt_deleted_rows'), '{}')
})

test('C-42: the privacy page names every service the app calls', () => {
  const page = read('privacy.html')
  for (const host of ['api.chnwt.dev', 'r.jina.ai', 'api.allorigins.win', 'corsproxy.io', 'CoinGecko', 'CoinCap', 'Frankfurter', 'cardx', 'Supabase']) assert.ok(page.includes(host), host)
  assert.doesNotMatch(page, /Claude API/)
})

test('C-35: the app reads the dates the server reads', () => {
  const core = require('../shortcut_profile_core.js')
  const rule = { format_version: 1, variants: [{ id: 'v', direction: 'debit', mustContain: ['kbank'], mustNotContain: [],
  amount: { before: 'จำนวน ', after: ' บาท', occurrence: 1, valueType: 'thb_amount', maxLength: 32 },
  date: { before: 'วันที่ ', after: ' จำนวน', occurrence: 1, valueType: 'date', maxLength: 16 } }] }
  for (const item of require('./fixtures/shortcut_date_cases.json')) {
    const out = core.matchProfileRule(rule, `KBank วันที่ ${item.text} จำนวน 50.00 บาท`, '2026-12-30T12:00:00+07:00')
    assert.equal(out.value?.transactionDate, item.date, item.text)
  }
})
