const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const Calc = require('../calculations.js')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')

// The old free-text parser was removed (UX audit r257 P3-9); merchant matching
// lives on as MTQuickCapture.matchMerchant, which Shortcut review and
// statement import call with the merchant text alone.
function quickParser(overrides = {}) {
  const source = read('quick_capture.js')
  const context = {
    S: {
      wallets: [{ id:'cash', name:'เงินสด', type:'cash' }],
      categories: { expense:[{ id:'food', label:'อาหาร' }], income:[{ id:'salary', label:'เงินเดือน' }] },
      merchants: [],
      ...overrides,
    },
    console,
  }
  context.globalThis = context
  vm.runInNewContext(source, context)
  return text => ({ merchant: context.MTQuickCapture.matchMerchant(text)?.name ?? text })
}

test('merchant matching prefers the most specific canonical name independent of array order', () => {
  for (const merchants of [
    [{ id:'shopee', name:'SHOPEE' }, { id:'food', name:'SHOPEEFOOD' }],
    [{ id:'food', name:'SHOPEEFOOD' }, { id:'shopee', name:'SHOPEE' }],
  ]) {
    const parse = quickParser({ merchants })
    assert.equal(parse('SHOPEE*SHOPEEFOOD').merchant, 'SHOPEEFOOD')
    assert.equal(parse('SHOPEE').merchant, 'SHOPEE')
  }
})

test('merchant matching removes corporate noise and accepts a clear near spelling', () => {
  const parse = quickParser({ merchants: [
    { id:'gowabi', name:'Gowabi' },
    { id:'starbucks', name:'Starbucks' },
  ] })
  assert.equal(parse('GoWabi (Thailand) Co., Ltd.').merchant, 'Gowabi')
  assert.equal(parse('Starbuks').merchant, 'Starbucks')
})

test('merchant matching keeps the imported text when a fuzzy result is ambiguous', () => {
  const parse = quickParser({ merchants: [
    { id:'cafe-amazon', name:'Cafe Amazon' },
    { id:'amazon-prime', name:'Amazon Prime' },
  ] })
  assert.equal(parse('Amazon').merchant, 'Amazon')

  const nearTie = quickParser({ merchants: [
    { id:'starbucks', name:'Starbucks' },
    { id:'starbacks', name:'Starbacks' },
  ] })
  assert.equal(nearTie('Starbcks').merchant, 'Starbcks')
})

test('merchant matching does not use a Latin phonetic skeleton for unrelated brands', () => {
  const parse = quickParser({ merchants: [{ id:'grab', name:'Grab' }] })
  assert.equal(parse('GoWabi (Thailand) Co., Ltd.').merchant, 'GoWabi (Thailand) Co., Ltd.')
})

test('asset-unit formatting preserves integer zeroes while trimming only fractional zeroes', () => {
  assert.equal(Calc.fmtAssetUnits(1000), '1,000')
  assert.equal(Calc.fmtAssetUnits(1.25), '1.25')
  assert.equal(Calc.fmtAssetUnits(1.2), '1.2')
})

test('P2 fixes keep durable ordering, explicit long-PIN verification, and recurring overrides', () => {
  const app = read('app_v2.js')
  const lock = read('app_lock.js')
  const notifications = read('notifications_v2.js')
  const notificationFunction = read('supabase/functions/send-custom-notification-rules/index.ts')
  const quick = read('quick_capture.js')

  assert.match(app, /createdSequence/)
  assert.match(app, /nextDueDateOverride/)
  assert.match(app, /Math\.max\(240, usedQuota\(r\) \+ 240\)/)
  assert.match(app, /upcoming_bill/)
  assert.match(app, /subset\.length === 1 \|\| subset\.every\(r => r\.allowStacking !== false\)/)
  assert.match(lock, /MTAppLock\.verify\(\)/)
  assert.doesNotMatch(lock, /if \(enteredPin\.length >= MIN_PIN_LENGTH\) verifyEnteredPin\(\)/)
  assert.match(notificationFunction, /snapshot\?\.snapshot_date !== now\.date/)
  assert.deepEqual(require('../notification_snapshot.js').buildBillSignals({bills:[{status:'pending',dueDate:'2026-05-24'}],snapshotDate:'2026-06-03'}), [{daysLeft:-10}])
  assert.doesNotMatch(quick, /function parseQuickCapture|text\s*=\s*replaceThaiNumbers\(text\)/, 'the unused free-text parser stays removed')
})
