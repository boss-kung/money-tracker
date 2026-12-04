const test = require('node:test')
const assert = require('node:assert/strict')
const Ask = require('../ask_my_money_core.js')

test('parses shared finance and follow-up comparison intents', () => {
  assert.equal(Ask.parseIntent('การเงินร่วม'), 'shared_finance')
  assert.equal(Ask.parseIntent('แล้วเทียบเดือนก่อนล่ะ', { lastIntent:'expense' }), 'comparison')
})

test('parses month and forecast ranges', () => {
  const opts = {
    now: () => '2026-05',
    prevMonth: () => '2026-04',
    monthLabel: m => m,
    getMonths: n => Array.from({ length:n }, (_, i) => `m${i}`),
  }
  assert.deepEqual(Ask.parseRange('เดือนก่อนใช้เท่าไร', opts), { kind:'month', month:'2026-04', label:'เดือน2026-04' })
  assert.equal(Ask.parseRange('เงินพอถึงสิ้นเดือนไหม', opts).kind, 'forecast')
})

test('built-in Ask presets map to an answering intent', () => {
  assert.equal(Ask.parseIntent('เงินพอสิ้นเดือนไหม?'), 'cashflow_forecast')
  assert.equal(Ask.parseIntent('เงินพอถึงสิ้นเดือนไหม'), 'cashflow_forecast')
  assert.equal(Ask.parseIntent('ช่วยฉันได้อะไรบ้าง?'), 'help')
  assert.equal(Ask.parseIntent('ช่วยทำอะไรได้บ้าง'), 'actions')
  for (const q of ['หมวดไหนที่ใช้เกิน?', 'ต้องระวังอะไรบ้าง?', 'เป้าหมายไหนตามไม่ทัน?', 'พฤติกรรมใช้เงินของฉัน']) {
    assert.notEqual(Ask.parseIntent(q), 'fallback', q)
  }
})

test('every Calm Ask preset chip is understood', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app_v2.js'), 'utf8')
  const list = src.match(/const ASK_PRESETS_CALM = (\[[^\]]+\])/)
  assert.ok(list, 'ASK_PRESETS_CALM found')
  for (const q of JSON.parse(list[1].replace(/'/g, '"'))) {
    assert.notEqual(Ask.parseIntent(q.trim().toLowerCase()), 'fallback', q)
  }
})
