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
  const store = new Map([['mt_auth_sync_state', JSON.stringify({ userId: 'u1', localRevision: 4, syncedRevision: 4 })], ['mt_deleted_rows', '{"transactions":{"t1":"2026-12-01","t2":"2026-12-02"},"goals":{"g1":"2026-12-03"}}']])
  const ctx = vm.createContext({ JSON, Math, Number, readJSON: k => JSON.parse(store.get(k) || 'null'), Array, Object, localStorage: { setItem: (k, v) => store.set(k, v) } })
  vm.runInContext(between(html, 'function noteRestoreForSync(payload, partial = false) {', 'function showRestoreError') + ';noteRestoreForSync({ transactions: [{ id: "t1" }] })', ctx)
  const sync = JSON.parse(store.get('mt_auth_sync_state'))
  assert.equal(sync.localRevision, 5)
  assert.equal(sync.syncedRevision, 4)
  assert.deepEqual(JSON.parse(store.get('mt_deleted_rows')), { restored: { transactions: { t1: '2026-12-01' } } })
  // The copy taken before an upgrade holds only some collections: the rest keep their deletions.
  store.set('mt_deleted_rows', '{"transactions":{"t1":"2026-12-01"},"goals":{"g1":"2026-12-03"}}')
  vm.runInContext('noteRestoreForSync({ transactions: [{ id: "t1" }] }, true)', ctx)
  assert.deepEqual(JSON.parse(store.get('mt_deleted_rows')), { transactions: {}, goals: { g1: '2026-12-03' }, restored: { transactions: { t1: '2026-12-01' } } })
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

test('C-29: equal amounts are a transfer only when the text says so', () => {
  const C = require('../statement_import_core.js')
  const wallets = [{ id: 'a', type: 'bank', name: 'SCB' }, { id: 'b', type: 'bank', name: 'KBank' }]
  const build = (out, inn, more = {}) => C.buildPlan({
    wallets, mapping: { 'scb:1111': 'a', 'kbank:2222': 'b' }, ownerNames: ['ทดสอบ'],
    statements: [
      { accounts: [{ key: 'scb:1111', kind: 'deposit', last4: '1111', rows: [{ date: '2026-12-01', flow: -500, amount: 500, desc: out }] }] },
      { accounts: [{ key: 'kbank:2222', kind: 'deposit', last4: '2222', rows: [{ date: more.inDate || '2026-12-03', flow: 500, amount: 500, desc: inn }] }] },
    ], ...more,
  }).items
  assert.deepEqual(build('ชำระค่าสินค้า LOTUS', 'รับโอนจาก SCB x9999 นาย สมชาย').map(i => i.type), ['expense', 'income'])
  const unsure = build('ถอนเงิน', 'รับโอนจาก SCB x9999 นาย สมชาย')
  assert.deepEqual([unsure.length, unsure[0].type, unsure[0].flags], [1, 'transfer', ['maybe_transfer']])
  for (const proven of [
    build('โอนไป KBANK x2222', 'รับโอน'),
    build('โอนเงิน', 'รับโอนจาก นาย ทดสอบ'),
    build('โอนเงิน', 'รับโอน', { inDate: '2026-12-01' }),
  ]) assert.deepEqual([proven.length, proven[0].type, proven[0].flags, proven[0].selected], [1, 'transfer', [], true])
  const split = build('ถอนเงิน', 'รับโอน', { notTransfers: [unsure[0].rows[0].importKey] })
  assert.deepEqual(split.map(i => i.type), ['expense', 'income'])
})

function quickCapture(state) {
  const vm = require('node:vm')
  const ctx = { S: state, Intl }
  ctx.globalThis = ctx
  vm.createContext(ctx)
  vm.runInContext(require('node:fs').readFileSync(require('node:path').join(__dirname, '../quick_capture.js'), 'utf8'), ctx)
  return ctx.MTQuickCapture
}
const CATS = { income: [], expense: [['food', 'อาหาร'], ['transport', 'เดินทาง'], ['shopping', 'ช้อปปิ้ง'], ['health', 'สุขภาพ'], ['entertainment', 'บันเทิง'], ['utility', 'ค่าบริการ'], ['education', 'การศึกษา'], ['other_expense', 'อื่นๆ']].map(([id, label]) => ({ id, label })) }

test('C-40: short Thai words do not match inside other words', () => {
  const QC = quickCapture({ categories: CATS, transactions: [] })
  const cases = {
    'ค่าไฟ': 'utility', 'ค่าน้ำประปา': 'utility', 'AIS': 'utility', 'การไฟฟ้านครหลวง': 'utility', 'True Money': '', 'TrueMoney โอน': '',
    'ที่ชาร์จ': '', 'สายชาร์จมือถือ': '', 'หมอนยางพารา': '', 'ปลายทาง': '', 'เก็บเงินปลายทาง': '', 'ห้านาที': '', 'วินาที': '',
    'ชาเย็น': 'food', 'ชานม': 'food', 'กาแฟดำ': 'food', 'ข้าวมันไก่': 'food', 'ปลาเผา': 'food', 'หมูกระทะ': 'food', 'ร้านอาหารบ้านสวน': 'food', 'แกงส้ม': 'food',
    'วินมอเตอร์ไซค์': 'transport', 'Grab': 'transport', 'BTS': 'transport', 'ค่าทางด่วน': 'transport',
    'หาหมอ': 'health', 'ร้านยา': 'health', 'ทำฟัน': 'health', 'โรงพยาบาลกรุงเทพ': 'health',
    'Netflix': 'entertainment', 'Shopee': 'shopping', 'เสื้อผ้า': 'shopping',
  }
  assert.ok(Object.keys(cases).length >= 30)
  const wrong = Object.entries(cases).filter(([text, want]) => QC.inferCategoryId(text, 'expense') !== want).map(([text]) => `${text}=${QC.inferCategoryId(text, 'expense')}`)
  assert.deepEqual(wrong, [])
})

test('C-40: the last category used for a shop wins over keywords', () => {
  const QC = quickCapture({ categories: CATS, transactions: [
    { type: 'expense', merchant: 'Grab', categoryId: 'transport', date: '2026-11-01' },
    { type: 'expense', merchant: 'grab ', categoryId: 'food', date: '2026-12-01' },
    { type: 'expense', merchant: 'Grab', categoryId: 'deleted', date: '2026-12-05' },
  ] })
  assert.equal(QC.suggestCategoryId({ merchant: 'Grab' }, 'expense'), 'food')
  assert.equal(QC.suggestCategoryId({ merchant: 'Shopee' }, 'expense'), 'shopping')
})

test('P-02: an expired token is renewed and asked again; a second 401 keeps the receipt queued', async () => {
  const path = require('node:path')
  const file = path.join(__dirname, '../shortcut_capture.js')
  const run = async renewTo => {
    const store = new Map()
    const seen = []
    const auth = { state: { user: { id: 'u' }, session: { access_token: 'old' } }, ensureFreshSession: async () => { if (renewTo) auth.state.session.access_token = renewTo } }
    Object.assign(global, {
      localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
      MT_SUPABASE_URL: 'https://supabase.example', MT_SUPABASE_ANON_KEY: 'anon', MTAuthSync: auth, MTShortcutCaptureCore: require('../shortcut_capture_core.js'),
      S: { wallets: [], transactions: [], tx: {} }, App: {}, toast: () => {}, addEventListener: () => {}, document: { addEventListener: () => {}, visibilityState: 'visible' },
      fetch: async (url, options) => {
        const token = options.headers.Authorization
        seen.push(token)
        const ok = token === 'Bearer new'
        return { ok, status: ok ? 200 : 401, json: async () => (ok ? { ok: true } : { code: 'unauthorized' }) }
      },
    })
    delete require.cache[require.resolve(file)]
    const api = require(file)
    const prefix = fs.readFileSync(file, 'utf8').match(/ACK_PREFIX = '([^']+)'/)[1]
    store.set(`${prefix}u`, JSON.stringify([{ captureId: 'c1', transactionId: 'shortcut:c1' }]))
    seen.length = 0
    const out = await api.retryAcknowledgements()
    return { out, seen }
  }
  const renewed = await run('new')
  assert.deepEqual(renewed.seen, ['Bearer old', 'Bearer new'])
  assert.equal(renewed.out.remaining, 0)
  const stuck = await run('')
  assert.equal(stuck.out.remaining, 1)
})

test('C-45: 2027 has all 18 bank holidays, later years stay marked incomplete', () => {
  require('../thai_bank_holidays.js')
  const api = globalThis.ThaiBankHolidays
  assert.equal(Object.keys(api.holidays).filter(d => d.startsWith('2027')).length, 18)
  for (const d of ['2027-02-22', '2027-05-20', '2027-07-19']) assert.ok(api.has(d), d)
  assert.equal(api.isLunarCovered(2027), true)
  assert.equal(api.isLunarCovered(2028), false)
})

test('C-31: the health score does not fall just because payday has not come', () => {
  const src = fs.readFileSync(require('node:path').join(__dirname, '../finance_intelligence.js'), 'utf8')
  const body = src.slice(src.indexOf('  function incomeBasis(ctx) {'), src.indexOf('  function healthScore(ctx) {'))
  const basis = new Function(`${body}; return incomeBasis`)()
  const ctx = (income, more = {}) => ({ monthly: { income, savingsRate: income ? 30 : null }, avgIncome: 50000, avgNet: 10000, previous: { income: 50000, savingsRate: 25 }, ...more })
  assert.deepEqual(basis(ctx(50000)), { basis: 'month', income: 50000, savingsRate: 30 })
  assert.deepEqual(basis(ctx(0)), { basis: 'previous', income: 50000, savingsRate: 25 })
  assert.equal(basis(ctx(12)).basis, 'previous', 'a little interest is not the salary')
  assert.deepEqual(basis(ctx(0, { previous: { income: 0 } })), { basis: 'average', income: 50000, savingsRate: 20 })
  assert.equal(basis(ctx(100, { avgIncome: 0 })).basis, 'month')
})
