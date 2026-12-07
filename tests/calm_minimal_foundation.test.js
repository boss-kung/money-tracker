const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')

test('iconFor prefers iconKey, then the legacy emoji, then the wallet type', () => {
  assert.equal(icons.iconFor({ iconKey: 'gold', icon: '🍔' }), 'gold')
  assert.equal(icons.iconFor({ icon: '🍔' }), 'food')
  assert.equal(icons.iconFor({ icon: '🛍️' }), 'shopping', 'variation selector is ignored')
  assert.equal(icons.iconFor({ icon: '', type: 'credit' }), 'card')
  assert.equal(icons.iconFor({ icon: '🦄' }), 'other')
  assert.equal(icons.iconFor({ iconKey: 'not-a-real-icon', icon: '🏦' }), 'bank')
  assert.equal(icons.iconFor(null), 'other')
  assert.equal(icons.iconFor({}, 'wallet'), 'wallet')
})

test('every default category and wallet emoji maps to a real icon', () => {
  const src = read('sample-data_v2.js')
  const ctx = {}
  new Function('ctx', src.replace(/^const (DEFAULT_CATEGORIES|DEFAULT_WALLETS) =/gm, 'ctx.$1 =') + '\n;return ctx')(ctx)
  const cats = [...ctx.DEFAULT_CATEGORIES.expense, ...ctx.DEFAULT_CATEGORIES.income]
  for (const item of [...cats, ...ctx.DEFAULT_WALLETS]) {
    const key = icons.iconFor(item)
    assert.ok(icons.has(key), `${item.id} → ${key}`)
    if (!/^other/.test(item.id)) assert.notEqual(key, 'other', `${item.id} (${item.icon}) should not fall back to other`)
  }
})

test('icon markup is inert svg with no script or event handlers', () => {
  for (const name of icons.names.icons) {
    const html = icons.tile(name)
    assert.match(html, /^<span class="cm-tile"><svg class="cm-ico"/)
    assert.doesNotMatch(html, /<script|on[a-z]+=|javascript:/i, name)
  }
  for (const name of icons.names.glyphs) assert.doesNotMatch(icons.glyph(name), /<script|on[a-z]+=|javascript:/i, name)
  assert.equal(icons.tile('nope'), icons.tile('other'))
  assert.doesNotMatch(icons.tile('wallet', { dot: '#EE4D2D"><img src=x onerror=alert(1)>' }), /onerror|<img/)
})

test('icons_v2.js ships with the release and loads in production and demo', () => {
  const manifest = require('../release_manifest.js')
  assert.ok(manifest.coreAssets.includes('./icons_v2.js'))
  assert.match(read('index.html'), new RegExp(`<script defer src="icons_v2\\.js\\?v=${manifest.version}"></script>`))
  assert.match(read('demo/index.html'), new RegExp(`<script src="\\.\\./icons_v2\\.js\\?v=${manifest.version}"></script>`))
})

function tokenBlock (css, selector) {
  const start = css.indexOf(`${selector} {`)
  assert.ok(start >= 0, `${selector} block exists`)
  const body = css.slice(start, css.indexOf('}', start))
  return new Map([...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]))
}

test('Calm Minimal tokens are behind the flag and defined for light and dark', () => {
  const css = read('ui_v2.css')
  const light = tokenBlock(css, 'html.ui-v2')
  const dark = tokenBlock(css, 'html.ui-v2.dark')
  const motion = new Set(['--ease', '--ease-spring', '--dur-fast', '--dur-med', '--dur-slow'])
  for (const name of light.keys()) {
    if (motion.has(name)) continue
    assert.ok(dark.has(name), `${name} also set for dark mode`)
  }
  assert.equal(light.get('--expense'), '#A94F46')
  assert.equal(dark.get('--expense'), '#DB958E')
  for (const name of ['--muted-2', '--border-strong', '--ink', '--on-ink', '--card-ink', '--on-primary', '--on-danger']) {
    assert.ok(light.has(name), `${name} defined`)
  }
  const productionRoot = tokenBlock(read('style_v2.css'), ':root')
  for (const name of ['--muted-2', '--border-strong', '--ink', '--on-ink', '--card-ink']) {
    assert.ok(!productionRoot.has(name), `${name} stays out of the production :root until the flag is on`)
  }
  assert.equal(productionRoot.get('--expense'), '#DC2626', 'production colours are unchanged')
})

test('tile dot accepts only plain colour values', () => {
  assert.match(icons.tile('wallet', { dot: '#EE4D2D' }), /--wallet-color:#EE4D2D/)
  assert.match(icons.tile('wallet', { dot: 'rgb(1, 2, 3)' }), /--wallet-color:rgb\(1, 2, 3\)/)
  assert.doesNotMatch(icons.tile('wallet', { dot: 'red;background:url(x)' }), /cm-tile-dot/)
})

test('cm- components are scoped to .ui-v2 and use tokens instead of hex colours', () => {
  const css = read('ui_v2.css')
  const block = css.slice(css.indexOf('Calm Minimal — Phase 0 foundation'))
  const rules = block.slice(block.indexOf('/* ── Text')).replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim()
    if (selector.startsWith('@') || /^(from|to|\d+%)/.test(selector)) continue
    for (const part of selector.split(',')) assert.match(part.trim(), /^\.ui-v2 /, `"${part.trim()}" must be scoped under .ui-v2`)
    assert.doesNotMatch(m[2], /#[0-9a-f]{3,8}\b/i, `no hex in ${selector}`)
  }
})

test('category tiles: emoji first, then the category name when the emoji says nothing', () => {
  // Categories seen in real backups (Dec 2026) that used to fall back to "other".
  const cases = [
    [{ icon: '🎲', label: 'เกม' }, 'game'], [{ icon: '🥲', label: 'ภาษี' }, 'tax'],
    [{ icon: '🧸', label: 'อาร์ตทอย' }, 'toy'], [{ icon: '👕', label: 'เสื้อผ้า' }, 'clothes'],
    [{ icon: '👜', label: 'ต้นทุนสินค้า' }, 'parcel'], [{ icon: '🧴', label: 'อุปโภคบริโภค' }, 'household'],
    [{ icon: '🎉', label: 'ปาร์ตี้' }, 'party'], [{ icon: '🧖‍♂', label: 'ผ่อนคลาย' }, 'spa'],
    [{ icon: '👯', label: 'เพื่อน' }, 'people'], [{ icon: '♥️', label: 'โบนัสจากกิจกรรม' }, 'heart'],
    [{ icon: '✨', label: 'Cashback' }, 'cashback'], [{ icon: '📦', label: 'ขายของ' }, 'store'],
    [{ icon: '🧾', label: 'สาธารณูปโภค' }, 'receipt'], [{ icon: '💰', label: 'อื่นๆ' }, 'moneybag']
  ]
  for (const [cat, key] of cases) assert.equal(icons.iconFor(cat), key, cat.label)
  assert.equal(icons.iconFor({ icon: '📦', label: 'อื่นๆ' }), 'other', 'the generic box stays other')
  assert.equal(icons.iconFor({ icon: '✈️', label: 'ค่าเดินทาง' }), 'travel', 'a known emoji beats the name')
  assert.equal(icons.iconFor({ icon: '', label: 'ค่ารถไฟฟ้า BTS' }), 'train', 'train before car')
  assert.equal(icons.iconFor({ icon: '', label: 'สาธารณูปโภค' }), 'receipt', 'utilities before household')
  assert.equal(icons.iconFor({ icon: '', label: 'ลูกค้าจ่าย' }), 'other', 'no baby tile for customers')
  assert.equal(icons.iconFor({ name: 'เกม', type: 'bank' }), 'bank', 'wallets ignore names')
  for (const [label, key] of [['อิเล็กทรอนิกส์', 'electronics'], ['เครื่องใช้ไฟฟ้า', 'appliance'], ['ค่าไฟฟ้า', 'bolt'], ['กล้อง', 'camera'], ['ทำอาหาร', 'cooking'], ['เครื่องประดับ', 'jewelry'], ['นาฬิกา', 'watch'], ['งานอดิเรก', 'art'], ['จักรยาน', 'bicycle'], ['ค่าโฆษณา', 'ads']]) {
    assert.equal(icons.iconFor({ icon: '📦', label }), key, label)
  }
})

test('emojiFor gives one emoji that draws each picker tile', () => {
  for (const key of ['food', 'game', 'tax', 'parcel', 'cashback', 'moneybag', 'receipt', 'other']) {
    assert.equal(icons.keyForEmoji(icons.emojiFor(key)), key, key)
  }
  assert.equal(icons.emojiFor('food'), '🍔', 'the first mapped emoji stays canonical')
  assert.equal(icons.emojiFor('nope'), null)
})
