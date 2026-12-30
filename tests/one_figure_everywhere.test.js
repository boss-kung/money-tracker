const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// C-14, C-15, C-20: one definition of "เงินพร้อมใช้", one health score, and a
// minus sign wherever a figure can go below zero.
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
const app = read('app_v2.js')
const slice = (start, end) => {
  const from = app.indexOf(start)
  const to = app.indexOf(end, from)
  assert.ok(from >= 0 && to > from, start)
  return app.slice(from, to)
}

function load(state) {
  const Calc = Object.assign({}, require('../calculations.js'))
  const App = { getUpcomingItems: () => [], getUpcomingCashRequirement: () => 0 }
  const store = new Map()
  const ctx = vm.createContext({
    S: state, App, Calc, console, Date,
    getTODAY: () => '2026-12-15', getTHISMONTH: () => '2026-12',
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
    window: { MTDerivedRuntime: require('../derived_runtime.js') },
  })
  ctx.globalThis = ctx
  vm.runInContext(slice('const MT_DERIVED_MEMO = ', '// Ids present at the last'), ctx)
  vm.runInContext("App.invalidateDerivedState = reason => MT_DERIVED_MEMO.invalidate(reason)", ctx)
  vm.runInContext(slice('function moneyFmt(n)', 'function stripNumberCommas'), ctx)
  vm.runInContext(slice('Calc.getUsableMoney = function', '  // ── Calm Minimal home'), ctx)
  vm.runInContext(slice('  App._healthNow = function', '  // Calm Minimal (spec §3.9 dialog): score + one row'), ctx)
  vm.runInContext(slice('  function budgetSums(rows)', '  function budgetRowSub'), ctx)
  vm.runInContext(read('finance_intelligence.js').replace('const FinanceIntelligence =', 'var FinanceIntelligence ='), ctx)
  return { ctx, run: code => vm.runInContext(code, ctx) }
}

const state = (over = {}) => ({
  settings: {}, loans: [], budgets: [], goals: [], recurring: [], netWorthSnapshots: [],
  categories: { expense: [{ id: 'food', label: 'อาหาร' }], income: [] },
  wallets: [
    { id: 'b', type: 'bank', balance: 20000 },
    { id: 'c', type: 'credit', balance: -12000 },
  ],
  upcomingBills: [{ id: 'u', status: 'pending', amount: 3000, dueDate: '2026-12-20' }],
  transactions: [
    { id: 'i', type: 'income', amount: 30000, date: '2026-12-01', walletId: 'b' },
    { id: 'e', type: 'expense', amount: 9000, date: '2026-12-02', walletId: 'b', categoryId: 'food' },
  ],
  ...over,
})

test('เงินพร้อมใช้ is cash minus card debt minus pending bills', () => {
  const { run } = load(state())
  const u = run('Calc.getUsableMoney(S.wallets, S)')
  assert.deepEqual([u.liquid, u.creditDebt, u.upcomingReserved, u.net], [20000, 12000, 3000, 5000])
})

test('no screen puts the gross cash figure under the name เงินพร้อมใช้', () => {
  for (const file of ['app_v2.js', 'ai_insights.js', 'finance_intelligence.js']) {
    read(file).split('\n').forEach((line, i) => {
      if (line.includes('เงินพร้อมใช้')) assert.doesNotMatch(line, /[^.]\bliquid\b|ctx\.liquid|availableCash/, `${file}:${i + 1}`)
    })
  }
  assert.match(app, /data-val-key="dashboard-usable-cash">\$\{signed\(d\.usable\.net\)\}/)
  assert.match(app, /title: 'เงินพร้อมใช้', figure: \(\) => signedMoneyFmt\(Calc\.getUsableMoney\(S\.wallets, S\)\.net\)/)
  assert.match(app, /เงินพร้อมใช้หลังกันบิล \$\{signedMoneyFmt\(summary\.usableNet\)\}/)
  assert.match(app, /เงินพร้อมใช้ <strong>\$\{signedMoneyFmt\(Math\.round\(u\.net\)\)\}/)
})

test('every screen reads the health score from one function, shown out of 100', () => {
  assert.doesNotMatch(app, /FinanceIntelligence\.healthScore\(/, 'screens call App._healthNow()')
  assert.equal((app.match(/FinanceIntelligence\.currentHealth\(/g) || []).length, 1)
  assert.doesNotMatch(app, /สุขภาพการเงิน[^\n]*เกรด|healthyPct/)
  const { run } = load(state())
  const h = run('App._healthNow()')
  assert.equal(h.total, run('FinanceIntelligence.healthScore(FinanceIntelligence.buildContext(S)).total'))
  assert.ok(h.total > 0 && h.total <= 100)
  assert.ok(['ดี', 'ควรปรับ', 'ต้องระวัง'].includes(h.level.label))
})

test('health: nothing recorded has no score, BNPL debt counts, a new event refreshes it', () => {
  assert.equal(load(state({ transactions: [] })).run('App._healthNow()'), null)
  const withBnpl = state()
  withBnpl.wallets.push({ id: 'p', type: 'bnpl', balance: -15000 })
  const plain = load(state()).run('App._healthNow().components.debt')
  assert.ok(load(withBnpl).run('App._healthNow().components.debt') < plain)

  const past = state()
  past.transactions.push({ id: 'o', type: 'expense', amount: 40000, date: '2026-11-05', walletId: 'b', categoryId: 'food' })
  const { run } = load(past)
  const before = run('App._healthNow().components.liquidity')
  run("FinanceIntelligence.remember({ month: '2026-11', amount: 30000, title: 'ทริป', excludeFromBaseline: true })")
  assert.ok(run('App._healthNow().components.liquidity') > before)
})

test('signedMoneyFmt keeps the minus sign and hides it with the amount', () => {
  const s = state()
  const { run } = load(s)
  assert.equal(run('signedMoneyFmt(-1837)'), '−฿1,837')
  assert.equal(run('signedMoneyFmt(1837)'), '฿1,837')
  assert.equal(run('signedMoneyFmt(1837, { plus: true })'), '+฿1,837')
  assert.equal(run('signedMoneyFmt(0, { plus: true })'), '฿0')
  s.settings.hideMoney = true
  assert.equal(run('signedMoneyFmt(-1837)'), '฿*****')
  assert.match(app, /esc\(w\.name\)\}: \$\{signedMoneyFmt\(Math\.round\(w\.balance\|\|0\)\)\}/, 'Ask answer')
  assert.match(app, /id="crypto-tx-wallet"[^\n]*signedMoneyFmt\(w\.balance\)/, 'crypto trade wallet list')
  assert.match(read('bnpl.js'), /\$\{esc\(w\.name\)\} · \$\{signedMoneyFmt\(w\.balance \|\| 0\)\}<\/option>/, 'BNPL pay wallet list')
})

test('the budget header counts only categories that have a budget', () => {
  const { run } = load(state())
  const sums = run('budgetSums([{ spent: 800.1, limit: 1000 }, { spent: 0.2, limit: 500 }, { spent: 12000, limit: 0 }])')
  assert.deepEqual({ ...sums }, { total: 1500, used: 800.3, outside: 12000 })
})

test('asking about สุขภาพการเงิน answers with the score, not the สุขภาพ category', () => {
  const Ask = require('../ask_my_money_core.js')
  const category = { id: 'health', label: 'สุขภาพ' }
  assert.equal(Ask.parseIntent('สุขภาพการเงิน', { category }), 'health_score')
  assert.equal(Ask.parseIntent('สุขภาพ ใช้ไปเท่าไร', { category }), 'category')
})
