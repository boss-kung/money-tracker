const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const EMOJI = /\p{Extended_Pictographic}/u

function slice(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.notEqual(start, -1, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const calmBlock = slice(app, '// ── Calm Minimal rule wizard', '  App._ccbrRenderStep = function(step, animate = true) {')
const wizardSection = slice(app, '  App._ccbrSetType = function', '  App._ccbrRenderStep = function(step, animate = true) {')
const render = slice(app, '  App._ccbrRenderStep = function(step, animate = true) {', '\n  }\n')
const cssBlock = slice(css, 'Calm Minimal — Benefit rule wizard, 3 steps', 'Global Wave-1 safeguards')

function fakeEl(id, value = '') {
  const classes = new Set()
  return {
    id, value, textContent: '', innerHTML: '', style: {},
    attrs: {},
    classList: { contains: c => classes.has(c), add: c => classes.add(c), remove: c => classes.delete(c), toggle: (c, on) => { const v = on === undefined ? !classes.has(c) : on; v ? classes.add(c) : classes.delete(c); return v } },
    setAttribute(k, v) { this.attrs[k] = v },
    querySelector() { return { innerHTML: '' } },
  }
}

function makeContext() {
  const els = new Map()
  const sheets = []
  const context = {
    window: { MTIcons: { tile: k => `<span class="cm-tile" data-k="${k}"></span>`, glyph: k => `<svg data-g="${k}"></svg>`, iconFor: (c, f) => c.iconKey || f } },
    document: {
      documentElement: { classList: { contains: c => c === 'ui-v2' } },
      getElementById: id => els.get(id) || null,
    },
    App: {
      getBenefitChannelOptions: () => [['', 'ทุกช่องทาง'], ['online', 'ออนไลน์'], ['qr', 'QR']],
      splitRuleListInput: raw => String(raw || '').split(/[,\n]/).map(s => s.trim()).filter(Boolean),
      openDynamicSheet: (id, title, body) => sheets.push({ id, title, body }),
      closeDynamicSheet: id => sheets.push({ closed: id }),
    },
    S: { categories: { expense: [{ id: 'food', label: 'อาหาร', iconKey: 'food' }, { id: 'shop', label: 'ช้อปปิ้ง' }] } },
    getTriggerTrackChannels: t => t.trackChannels || [],
    esc: value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  }
  vm.createContext(context)
  vm.runInContext(wizardSection, context)
  return { context, els, sheets }
}

const READ_IDS = {
  1: ['ccbr-name', 'ccbr-active', 'ccbr-val-rate', 'ccbr-val-every'],
  2: ['ccbr-validity-start', 'ccbr-validity-end', 'ccbr-cycle-stmt', 'ccbr-cycle-cal', 'ccbr-merchant-channel-all', 'ccbr-merchant-channel-any', 'ccbr-merchants', 'ccbr-excluded-merchants', 'ccbr-minSpend'],
  3: ['ccbr-trigger-toggle', 'ccbr-trigger-body', 'ccbr-trigger-threshold', 'ccbr-grant-once', 'ccbr-grant-every', 'ccbr-stacking', 'ccbr-base', 'ccbr-priority',
    'ccbr-limit-reward-tx', 'ccbr-limit-reward-cycle', 'ccbr-limit-eligible-tx', 'ccbr-limit-eligible-cycle', 'ccbr-limit-eligible-merchant', 'ccbr-limit-reward-merchant', 'ccbr-limit-eligible-channel', 'ccbr-limit-reward-channel'],
}

test('each step and the shell dispatch straight to the Calm renderers (no legacy fork)', () => {
  // the step renderers are the Calm markup itself; step 1 works out the display type
  assert.match(app, /App\._ccbrStep1Html = function\(d\) \{\n    const dt = d\.type === 'cashback' && d\._cashbackMode === 'fixed' \? 'cashback_fixed' : d\.type === 'cashback' \? 'cashback' : d\.type\n/)
  assert.match(app, /App\._ccbrStep2Html = function\(d\) \{\n    const I = window\.MTIcons/)
  assert.match(app, /App\._ccbrStep3Html = function\(d\) \{\n/)
  assert.doesNotMatch(app, /_ccbrStep[123]Calm/)
  // the points relabel still wraps step 3 after it is defined
  assert.ok(app.indexOf('const _ccbrStep3Html = App._ccbrStep3Html') > app.indexOf('  App._ccbrStep3Html = function(d) {'))
  assert.match(render, /return App\._ccbrRenderCalm\(step, body, animate\)/)
  assert.ok(!/_ccbrIsCalm/.test(app), 'no Calm/legacy fork left')
})

test('Calm steps keep every id and .on/.active state that _ccbrReadStep and saveCCBenefitRule read', () => {
  const { context } = makeContext()
  const d = { type: 'cashback', _cashbackMode: 'percent', name: 'r', active: true, cashback: { rate: 5 }, validity: {}, suggestedConditions: { merchants: ['Shopee'], merchantChannelMatchMode: 'any' }, limits: { maxRewardAmountPerCycle: 500 }, rewardTrigger: { mode: 'cycle_spend_threshold', grantMode: 'every_threshold' }, allowStacking: true, _channels: ['online'], _categories: [], _trackChannels: [] }
  const html = { 1: context.App._ccbrStep1Html(d), 2: context.App._ccbrStep2Html(d), 3: context.App._ccbrStep3Html(d) }
  for (const step of [1, 2, 3]) {
    for (const id of READ_IDS[step]) assert.ok(html[step].includes(`id="${id}"`), `step ${step}: ${id}`)
    assert.ok(!EMOJI.test(html[step]), `step ${step}: no emoji`)
    assert.ok(!html[step].includes('class="chip mini'), `step ${step}: no legacy chips`)
  }
  assert.match(html[1], /id="ccbr-active" class="cm-toggle on" role="switch" aria-checked="true"/)
  assert.equal((html[1].match(/role="radio"/g) || []).length, 5, 'five reward types as radio rows')
  assert.match(html[1], /class="cm-row ccbr-type-row active" role="radio" aria-checked="true"/)
  assert.match(html[2], /id="ccbr-merchant-channel-any" class="active" aria-pressed="true"/)
  assert.match(html[2], /<input type="hidden" id="ccbr-merchants" value="Shopee">/)
  assert.match(html[2], /id="ccbr-sum-channels">ออนไลน์</)
  assert.match(html[2], /id="ccbr-sum-categories">ทุกหมวด</)
  assert.match(html[3], /id="ccbr-trigger-toggle" class="cm-toggle on" role="switch" aria-checked="true"/)
  assert.match(html[3], /id="ccbr-grant-every" class="active" aria-pressed="true"/)
  assert.match(html[3], /<details class="ccbr-more">/)
  assert.match(html[3], /id="ccbr-limit-reward-cycle" value="500"/)
})

test('discount step keeps the percent/fixed switch the reader checks', () => {
  const { context } = makeContext()
  const html = context.App._ccbrStep1Html({ type: 'discount', discount: { mode: 'fixed', fixedAmount: 50 }, _channels: [] })
  assert.match(html, /id="ccbr-disc-fix" class="active" aria-pressed="true"/)
  assert.match(html, /id="ccbr-disc-pct-row" style="display:none"/)
  assert.match(html, /id="ccbr-val-disc-fixed" value="50"/)
})

test('point rules: the shared wrapper turns only reward-cap units into points in the Calm step', () => {
  const { context } = makeContext()
  const html = context.App._ccbrStep3Html({ type: 'points', limits: {}, rewardTrigger: {}, _trackChannels: [] })
  for (const id of ['tx', 'cycle', 'merchant', 'channel']) assert.match(html, new RegExp(`id="ccbr-limit-reward-${id}"[^>]*><span class="ccbr-input-unit">คะแนน</span>`), id)
  for (const id of ['tx', 'cycle', 'merchant', 'channel']) assert.match(html, new RegExp(`id="ccbr-limit-eligible-${id}"[^>]*><span class="ccbr-input-unit">฿</span>`), id)
})

test('picker sheet edits the draft list and the row summary without re-rendering the step', () => {
  const { context, els, sheets } = makeContext()
  const d = { _categories: [], _channels: [] }
  context.App._ccbrDraft = d
  els.set('ccbr-sum-categories', fakeEl('ccbr-sum-categories'))
  els.set('ccbr-pick-apply', fakeEl('ccbr-pick-apply'))
  context.App._ccbrPick('_categories')
  const sheet = sheets.at(-1)
  assert.equal(sheet.id, 'ccbr-pick-sheet')
  assert.equal(sheet.title, 'หมวดหมู่ที่ใช้ได้')
  assert.equal((sheet.body.match(/role="checkbox"/g) || []).length, 2)
  assert.match(sheet.body, />ใช้ทั้งหมด</)
  const row = fakeEl('row')
  context.App._ccbrPickToggle(row, 'shop')
  context.App._ccbrPickToggle(fakeEl('row2'), 'food')
  assert.equal(row.attrs['aria-checked'], 'true')
  assert.equal(els.get('ccbr-pick-apply').textContent, 'เลือก 2 รายการ')
  context.App._ccbrPickApply()
  assert.deepEqual([...d._categories], ['food', 'shop'], 'option order')
  assert.equal(els.get('ccbr-sum-categories').textContent, 'อาหาร, ช้อปปิ้ง')
  assert.deepEqual(sheets.at(-1), { closed: 'ccbr-pick-sheet' })
})

test('merchant sheet writes the hidden input the reader splits', () => {
  const { context, els, sheets } = makeContext()
  els.set('ccbr-merchants', fakeEl('ccbr-merchants', 'Shopee'))
  els.set('ccbr-sum-merchants', fakeEl('ccbr-sum-merchants'))
  context.App._ccbrEditList('merchants')
  assert.match(sheets.at(-1).body, /<textarea class="form-input ccbr-list-input" id="ccbr-list-input"[^>]*>Shopee<\/textarea>/)
  els.set('ccbr-list-input', fakeEl('ccbr-list-input', 'Shopee, Grab\nNetflix'))
  context.App._ccbrListApply('merchants')
  assert.equal(els.get('ccbr-merchants').value, 'Shopee, Grab, Netflix')
  assert.equal(els.get('ccbr-sum-merchants').textContent, 'Shopee, Grab, Netflix')
})

test('Calm shell: header with step caption, 3-part progress, outline back + one primary', () => {
  assert.match(calmBlock, /<h2>\$\{ruleId \? 'แก้ไขกฎ' : 'เพิ่มกฎ'\}<\/h2><span class="cm-caption">ขั้น \$\{step\} จาก 3 · \$\{names\[step - 1\]\}<\/span>/)
  assert.match(calmBlock, /class="ccbr-steps-calm" role="progressbar"/)
  assert.match(calmBlock, /class="sub-scroll ccbr-calm"/, 'the panel animation wrapper still finds .sub-scroll')
  assert.match(calmBlock, /class="cm-btn outline" onclick="\$\{backFn\}"/)
  assert.match(calmBlock, />บันทึกกฎ<\/button>/)
  assert.match(app, /btn\.setAttribute\('aria-checked', String\(btn\.classList\.contains\('on'\)\)\)\n    body\.style\.display/, 'trigger switch keeps aria in sync')
})

test('CSS block: tokens only, scoped to .ui-v2', () => {
  assert.ok(cssBlock.length > 0)
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(cssBlock), 'no hex colours')
  for (const line of cssBlock.split('\n').filter(l => l.includes('{'))) assert.match(line, /^\.ui-v2 /, line)
})
