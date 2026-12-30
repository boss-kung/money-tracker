const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Audit phase 2, data correctness: backup files (C-08, C-09), coin prices
// (C-10) and the wallet form (C-11). The app's own functions run against a
// small page made of the form fields they read.
const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const slice = (from, to) => { const a = app.indexOf(from); assert.ok(a >= 0, from); return app.slice(a, app.indexOf(to, a)) }
const plain = value => JSON.parse(JSON.stringify(value))

function page(fields = {}, S = {}, extra = {}) {
  const toasts = [], fieldErrors = []
  const context = vm.createContext({
    console, URL, setTimeout, S: { settings: { storageMeta: {} }, transactions: [], ...S }, toasts, fieldErrors,
    document: { getElementById: id => id in fields ? { value: String(fields[id]), checked: fields[id] === true } : null, querySelector: () => null },
    toast: (msg, type, opts = {}) => toasts.push({ msg, type, action: opts.action }),
    today: () => '2026-12-30', nowISO: () => '2026-12-30T00:00:00Z',
    App: { _showFieldError: (id, msg) => fieldErrors.push([id, msg]) },
    ...extra,
  })
  context.window = context
  vm.runInContext(`
    var notify = (msg, type) => toast(msg, type), _id = 0, genId = () => 'new-' + (++_id), Calc = { genId }
    var round2 = n => Math.round((Number(n) || 0) * 100) / 100, round8 = n => Math.round((Number(n) || 0) * 1e8) / 1e8
    var walletById = id => (S.wallets || []).find(w => w.id === id)`, context)
  return context
}

// ── C-08 / C-09 ───────────────────────────────────────────────────────────
function exporter({ outcome = 'saved', full = false } = {}) {
  const stored = {}
  const persist = () => { if (full) return false; stored.settings = plain(ctx.S.settings); return true }
  const ctx = page({}, {}, {
    persist, normalizeCreditCardWallets() {},
    Storage: { exportJSON: () => Promise.resolve(outcome), verifyState: S => ({ ok: JSON.stringify(plain(S.settings)) === JSON.stringify(stored.settings), failures: [] }) },
  })
  vm.runInContext(slice('  App.exportData = async function() {', '  App.resetAppCache = function'), ctx)
  return { ctx, stored }
}

test('a normal export shows no warning and its date is on disk', async () => {
  const { ctx, stored } = exporter()
  assert.equal(await ctx.App.exportData(), true)
  assert.deepEqual(ctx.toasts.map(t => [t.msg, t.type]), [['ส่งออกข้อมูลสำเร็จ', 'success']])
  assert.match(stored.settings.storageMeta.lastExportedAt, /^\d{4}-/)
})

test('closing the share sheet is not a backup: no date, and a retry button', async () => {
  const { ctx, stored } = exporter({ outcome: 'cancelled' })
  assert.equal(await ctx.App.exportData(), false)
  assert.equal(stored.settings.storageMeta.lastExportedAt, undefined)
  assert.equal(ctx.S.settings.storageMeta.lastExportedAt, undefined)
  assert.equal(ctx.toasts[0].action.label, 'ลองใหม่')
})

test('a full storage still exports, and still warns', async () => {
  const { ctx } = exporter({ full: true })
  await ctx.App.exportData()
  assert.equal(ctx.toasts[0].type, 'warn')
})

test('triggerDownload tells saved, cancelled and failed apart', async () => {
  const source = fs.readFileSync(path.join(root, 'storage_v2.js'), 'utf8')
  const run = async (share, { click = () => {} } = {}) => {
    let clicks = 0
    const ctx = vm.createContext({
      console, Promise, Blob, File: class {}, setTimeout: () => 0, localStorage: { getItem: () => null, setItem() {}, removeItem() {}, length: 0 },
      navigator: share ? { share } : {}, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, HTMLAnchorElement: function () {},
      document: { createElement: () => ({ style: {}, click() { clicks++; click() }, remove() {} }), body: { appendChild() {} } },
    })
    ctx.HTMLAnchorElement.prototype.download = ''
    vm.runInContext(`${source}\nglobalThis.out = Storage.triggerDownload({}, 'a.json')`, ctx)
    return [await ctx.out, clicks]
  }
  const reject = name => () => Promise.reject(Object.assign(new Error(name), { name }))
  assert.deepEqual(await run(() => Promise.resolve()), ['saved', 0])
  assert.deepEqual(await run(reject('AbortError')), ['cancelled', 0])
  assert.deepEqual(await run(reject('NotAllowedError')), ['saved', 1], 'sharing not possible: download instead')
  assert.deepEqual(await run(null), ['saved', 1])
  assert.deepEqual(await run(null, { click() { throw new Error('blocked') } }), ['failed', 1])
})

// ── C-10 ──────────────────────────────────────────────────────────────────
test('a coin worth 0.0004 baht keeps its price, cost and cash movement', () => {
  const trade = (type, units, price, holding) => {
    const ctx = page({ 'crypto-tx-units': units, 'crypto-tx-price': price, 'crypto-tx-fee': 0, 'crypto-tx-wallet': 'cash', 'crypto-tx-date': '2026-12-30', 'crypto-tx-note': '' },
      { cryptoHoldings: [holding], cryptoTransactions: [], wallets: [{ id: 'cash', type: 'cash', balance: 10000 }] },
      { persist: () => true, ensureCryptoState() {}, isCryptoCashWallet: w => !!w, syncCryptoAssetActiveFlags() {} })
    Object.assign(ctx.App, { getCryptoAsset: () => ({ id: 'a' }), openCryptoPortfolioDetail() {} })
    vm.runInContext(slice('  App.saveCryptoTx = function(', '  // ── Calm Minimal crypto (atlas'), ctx)
    ctx.App.saveCryptoTx(type, 'h')
    return { holding: plain(holding), tx: plain(ctx.S.cryptoTransactions[0]) }
  }
  const buy = trade('buy', 10_000_000, 0.0004, { id: 'h', assetId: 'a', units: 0, averageCostTHB: 0 })
  assert.equal(buy.tx.priceTHB, 0.0004)
  assert.equal(buy.tx.cashDeltaTHB, -4000)
  assert.equal(buy.holding.averageCostTHB, 0.0004)
  const sell = trade('sell', 5_000_000, 0.0006, { id: 'h', assetId: 'a', units: 10_000_000, averageCostTHB: 0.0004 })
  assert.equal(sell.tx.cashDeltaTHB, 3000)
  assert.equal(sell.tx.realizedGainTHB, 1000)
  const large = trade('buy', 0.001, 3_000_000, { id: 'h', assetId: 'a', units: 0, averageCostTHB: 0 })
  assert.equal(large.tx.cashDeltaTHB, -3000, 'ordinary prices as before')
})

// ── C-11 ──────────────────────────────────────────────────────────────────
function saveCard(fields, S = {}) {
  const ctx = page({ 'wf-name': 'บัตร', 'wf-type': 'credit', 'wf-cc-balance': '0', 'wf-credit-limit-mode': 'individual', ...fields },
    { wallets: [], creditLimitGroups: [], rewardAccounts: [], bnplPlans: [], ...S },
    { cloneCommitValue: plain, readNumberInput: (id, d) => { const v = fields[id] ?? '0'; return v === '' ? d : Number(v) }, _fieldTooLong: () => '', FIELD_MAX: {},
      commitMutation: ({ onSuccess }) => { ctx.saved = true; onSuccess() } })
  Object.assign(ctx.App, { closeOverlay() {}, render() {}, getCreditLimitGroup: id => ctx.S.creditLimitGroups.find(g => g.id === id) })
  vm.runInContext(slice('  App.saveWallet = function() {', '  // ── Updated saveCCBenefit'), ctx)
  return ctx
}

test('a card without a limit is not saved, and never gets 50,000 by itself', () => {
  for (const limit of ['', '0', '-5']) {
    const ctx = saveCard({ 'wf-limit': limit })
    ctx.App.saveWallet()
    assert.equal(ctx.S.wallets.length, 0)
    assert.equal(ctx.fieldErrors[0][0], 'wf-limit')
  }
  const ok = saveCard({ 'wf-limit': '30000' })
  ok.App.saveWallet()
  assert.equal(ok.S.wallets[0].limit, 30000)
})

test('failed saves leave no limit group or point account behind; a good one creates them once', () => {
  const shared = { 'wf-credit-limit-mode': 'shared', 'wf-shared-group-select': 'new', 'wf-new-group-name': 'KBank รวม', 'wf-new-group-limit': '80000', 'wf-reward-account-select': 'new' }
  const bad = saveCard({ ...shared, 'wf-new-account-name': '' })
  for (let i = 0; i < 3; i++) bad.App.saveWallet()
  assert.equal(bad.S.creditLimitGroups.length, 0)
  assert.equal(bad.S.wallets.length, 0)
  const noLimit = saveCard({ ...shared, 'wf-new-group-limit': '', 'wf-new-account-name': 'KBank Points' })
  noLimit.App.saveWallet()
  assert.equal(noLimit.fieldErrors[0][0], 'wf-new-group-limit')
  const good = saveCard({ ...shared, 'wf-new-account-name': 'KBank Points' })
  good.App.saveWallet()
  assert.equal(good.S.creditLimitGroups.length, 1)
  assert.equal(good.S.rewardAccounts.length, 1)
  assert.equal(good.S.wallets[0].creditLimitGroupId, good.S.creditLimitGroups[0].id)
  assert.equal(good.S.wallets[0].rewardAccountId, good.S.rewardAccounts[0].id)
  assert.equal(good.S.wallets[0].limit, 80000)
})
