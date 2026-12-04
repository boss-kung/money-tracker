const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Plan G3: fixes found by the flag-on readiness crawl (every App.open* screen
// in the demo, light, 440×956) before Calm Minimal becomes the default.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')
const css = read('ui_v2.css')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

function runToast (calm, msg, type = 'info') {
  const fn = slice(app, "function toast(msg, type = 'info') {", '\n// ── Overlay helpers')
  const made = []
  const el = () => {
    const node = { dataset: {}, classList: { contains: () => false }, setAttribute () {}, textContent: '', remove () {} }
    const body = { textContent: '' }
    node.querySelector = () => body
    Object.defineProperty(node, 'innerHTML', { set () { node._body = body } })
    made.push(node)
    return node
  }
  const container = { querySelectorAll: () => made, appendChild () {} }
  const ctx = {
    lastToastMeta: {},
    Date,
    setTimeout () {},
    console,
    window: { MTIcons: {} },
    MTIcons: { glyph: () => '<svg></svg>' },
    document: {
      getElementById: () => container,
      createElement: el,
      documentElement: { classList: { contains: c => calm && c === 'ui-v2' } },
    },
  }
  vm.runInNewContext(`${fn}\ntoast(${JSON.stringify(msg)}, ${JSON.stringify(type)})`, ctx)
  const node = made[0]
  return { node, shown: node && (node._body ? node._body.textContent : node.textContent) }
}

test('Calm toast drops emoji (literal or a category icon from data); legacy toast unchanged', () => {
  const calm = runToast(true, '⚠️ 🍔 อาหาร เกินงบแล้ว! (104%)', 'error')
  assert.equal(calm.shown, 'อาหาร เกินงบแล้ว! (104%)')
  assert.equal(calm.node.dataset.msg, '⚠️ 🍔 อาหาร เกินงบแล้ว! (104%)', 'duplicate check keeps the original message')
  assert.equal(runToast(true, 'บันทึกแล้ว').shown, 'บันทึกแล้ว')
  assert.equal(runToast(true, '🎉').shown, '🎉', 'an emoji-only message is kept rather than shown empty')
  assert.equal(runToast(false, '⚠️ เกินงบ').shown, '⚠️ เกินงบ')
  assert.match(app, /\.some\(el => \(el\.dataset\.msg \?\? el\.textContent\) === text && el\.classList\.contains\(type\)\)/)
})

test('rows whose action is a chevron keep it beside the amount (recurring, bill calendar)', () => {
  assert.match(app, /<div class="bill-row-end\$\{st\.due \? '' : ' is-chev'\}">/)
  assert.match(app, /<div class="bill-row-end\$\{!row\.action && open \? ' is-chev' : ''\}">\$\{value\}\$\{action\}<\/div>/)
  assert.match(css, /\.ui-v2 \.bill-row-end\.is-chev \{ grid-auto-flow: column; align-items: center; gap: 2px; \}/)
  assert.match(css, /\.ui-v2 \.bill-row-end\.is-chev \.cm-row-value \{ white-space: nowrap; \}/)
})

// Legacy cleanup Phase 2: Calm Minimal is the only look. The flag, ?uiv2= and the accent picker are gone.
test('Calm is always on: no uiV2 flag, ?uiv2= override, setUIV2 or accent colour any more', () => {
  const applyTheme = app.slice(app.indexOf('function applyTheme() {'), app.indexOf('// ── Toast'))
  assert.match(applyTheme, /document\.documentElement\.classList\.add\('ui-v2'\)/)
  assert.doesNotMatch(applyTheme, /uiV2|accentColor|--primary/)
  assert.doesNotMatch(app, /_uiV2Force|setUIV2|S\.settings\?*\.uiV2|uiv2/)
  assert.doesNotMatch(app, /setAccent\(color\)|S\.settings\.accentColor = [^=]/)
  for (const file of ['index.html', 'demo/index.html']) assert.match(read(file), /^<!DOCTYPE html>\n<html lang="th" class="ui-v2">/, `${file} paints Calm from the first frame`)
})

// Without the icon module no Calm screen can draw. Reload once with a clean cache, then the rescue page.
test('boot guard: missing icon module clears the cache once, then goes to the rescue page', async () => {
  const vm = require('node:vm')
  const start = app.indexOf('  if (window.MTBoot) {\n    let recovering')
  const block = app.slice(start, app.indexOf('\n  }\n', app.indexOf('else App.forceResetAppCache({ quiet: true })')) + 5)
  assert.ok(block.includes('icons.missing'), 'guard block found')
  const run = ({ icons, flag, shell = true }) => {
    const store = new Map(flag ? [['mt_icons_recover', '1']] : [])
    const calls = { marks: [], reset: [], replaced: [] }
    const timers = []
    const ctx = vm.createContext({
      window: { MTBoot: shell ? { mark: (n, x) => calls.marks.push([n, x]) } : undefined, MTIcons: icons ? {} : undefined },
      sessionStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) },
      location: { href: 'https://app.example/index.html', replace: u => calls.replaced.push(u) },
      App: { forceResetAppCache: o => calls.reset.push(o) },
      URL, setTimeout: fn => timers.push(fn),
    })
    vm.runInContext(block, ctx)
    timers.forEach(fn => fn())
    return { calls, store }
  }
  const ok = run({ icons: true, flag: true })
  assert.equal(ok.store.has('mt_icons_recover'), false, 'a healthy boot clears the recovery flag')
  assert.equal(ok.calls.reset.length + ok.calls.replaced.length, 0)
  const first = run({ icons: false, flag: false })
  assert.equal(JSON.stringify(first.calls.reset), '[{"quiet":true}]')
  assert.equal(first.calls.replaced.length, 0)
  assert.equal(first.store.get('mt_icons_recover'), '1')
  const second = run({ icons: false, flag: true })
  assert.equal(second.calls.reset.length, 0)
  assert.equal(JSON.stringify(second.calls.replaced), '["https://app.example/rescue.html"]')
  const tool = run({ icons: false, flag: false, shell: false })
  assert.equal(tool.calls.reset.length + tool.calls.replaced.length, 0, 'not the app shell: no guard')
})

test('launch colours match the Calm --bg: pre-paint, theme-color, manifest and splash images', () => {
  const bg = selector => {
    const start = css.indexOf(`${selector} {`)
    return css.slice(start, css.indexOf('\n}', start)).match(/\n {2}--bg: (#[0-9A-F]{6});/)[1]
  }
  const light = bg('html.ui-v2')
  const dark = bg('html.ui-v2.dark')
  assert.equal(light, '#F6F7FB')
  assert.equal(dark, '#0B0F17')
  const index = read('index.html')
  const head = index.slice(0, index.indexOf('</head>'))
  assert.equal((head.match(new RegExp(`background: ${light};`, 'g')) || []).length, 2)
  assert.equal((head.match(new RegExp(`html, body \\{ background: ${dark}; \\}`, 'g')) || []).length, 2)
  assert.doesNotMatch(head, /#EEF6FF|#09111F/i)
  for (const file of ['index.html', 'demo/index.html']) assert.ok(read(file).includes(`<meta name="theme-color" content="${light}" id="meta-theme">`), file)
  const manifest = JSON.parse(read('manifest.json'))
  assert.equal(manifest.background_color, light)
  assert.equal(manifest.theme_color, light)
  const hex = rgb => '#' + rgb.map(n => n.toString(16).padStart(2, '0')).join('').toUpperCase()
  const splash = read('scripts/gen-splash.js')
  const themes = splash.match(/light: \[(0x[0-9a-f]{2}), (0x[0-9a-f]{2}), (0x[0-9a-f]{2})\][\s\S]*?dark: \[(0x[0-9a-f]{2}), (0x[0-9a-f]{2}), (0x[0-9a-f]{2})\]/).slice(1).map(Number)
  assert.equal(hex(themes.slice(0, 3)), light)
  assert.equal(hex(themes.slice(3)), dark)
  // The committed PNGs were regenerated: a solid PNG stores one colour, so
  // inflate the IDAT and read the first pixel.
  const zlib = require('node:zlib')
  for (const [theme, want] of [['light', light], ['dark', dark]]) {
    const png = fs.readFileSync(path.join(root, `assets/splash/splash-1320x2868-${theme}.png`))
    const idat = png.indexOf('IDAT')
    const len = png.readUInt32BE(idat - 4)
    const raw = zlib.inflateSync(png.subarray(idat + 4, idat + 4 + len))
    assert.equal(hex([...raw.subarray(1, 4)]), want, `${theme} splash`)
  }
})

test('service worker answers only the app with the cached shell; rescue/privacy/demo get their own page', async () => {
  const src = read('service-worker_v2.js')
  const handlers = {}
  const store = new Map() // url (no search) -> body
  const key = url => { const u = new URL(url, 'https://mt.example/app/'); return u.origin + u.pathname }
  let online = true
  let hang = false
  const fetched = []
  class Resp { constructor (body, ok = true) { this.body = body; this.ok = ok; this.type = 'basic' } clone () { return this } }
  const cacheApi = {
    put: async (req, res) => { store.set(key(req.url || req), res.body) },
  }
  const caches = {
    open: async () => cacheApi,
    match: async req => { const body = store.get(key(typeof req === 'string' ? req : req.url)); return body ? new Resp(body) : undefined },
    keys: async () => [],
  }
  const self = {
    location: { href: 'https://mt.example/app/service-worker_v2.js', origin: 'https://mt.example' },
    addEventListener: (type, fn) => { handlers[type] = fn },
    registration: {},
    clients: {},
  }
  const ctx = {
    self,
    caches,
    URL,
    Request: class { constructor (url) { this.url = new URL(url, self.location.href).href } },
    Response: { error: () => new Resp('ERROR', false) },
    fetch: async req => {
      fetched.push(req.url)
      if (hang) return new Promise(() => {})
      if (!online) throw new Error('offline')
      return new Resp(`net:${new URL(req.url).pathname}`)
    },
    setTimeout,
    Promise,
    importScripts: () => { self.MT_RELEASE = { version: 't', coreAssets: [], networkFirstFiles: [], immutableFiles: [] } },
  }
  vm.runInNewContext(src, ctx)
  store.set(key('index.html'), 'shell')
  const nav = async url => {
    let out
    handlers.fetch({ request: { method: 'GET', url: new URL(url, 'https://mt.example/app/').href, mode: 'navigate', headers: { get: () => 'text/html' } }, respondWith: p => { out = p } })
    return (await out).body
  }
  // A network that never answers proves the shell comes straight from cache.
  hang = true
  assert.equal(await nav('index.html?x=1'), 'shell', 'app: cached shell first')
  assert.equal(await nav('./'), 'shell', 'scope root: cached shell first')
  hang = false
  assert.equal(await nav('rescue.html'), 'net:/app/rescue.html', 'rescue: its own page on first visit')
  assert.equal(await nav('privacy.html'), 'net:/app/privacy.html')
  assert.equal(await nav('demo/index.html'), 'net:/app/demo/index.html', 'demo is not the app shell')
  online = false
  assert.equal(await nav('rescue.html'), 'net:/app/rescue.html', 'visited page is served from cache offline')
  assert.equal(await nav('never-visited.html'), 'shell', 'offline and uncached falls back to the shell')
})

test('Header B stays expanded at rest, even when the bar is taller than the space above the title', () => {
  const fn = slice(app, '  App._syncHeaderB = function (pageId) {', '\n  App._sectionHeader')
  const run = ({ scrollTop, titleRestBottom, barBottom, titleHeight = 32 }) => {
    const title = { bottom: titleRestBottom - scrollTop }
    const inner = {
      getBoundingClientRect: () => ({ bottom: barBottom }),
      querySelector: () => ({ textContent: '', hidden: false }),
    }
    const bar = { _cmHeaderB: { title: 't', figure: '' }, firstElementChild: inner, classList: { toggle (c, on) { bar.collapsed = on } } }
    const big = { offsetParent: {}, offsetHeight: titleHeight, getBoundingClientRect: () => title }
    const scroller = { scrollTop, querySelector: () => big }
    const page = { querySelector: sel => (sel.includes('cm-collapsed-bar') ? bar : scroller) }
    const App = {}
    vm.runInNewContext(`${fn}\nApp._syncHeaderB('p')`, { App, document: { getElementById: () => page } })
    return bar.collapsed
  }
  // iPhone 16 Pro Max: safe area 59 → bar bottom 111, title rests at 103.
  assert.equal(run({ scrollTop: 0, titleRestBottom: 103, barBottom: 111 }), false, 'not collapsed before scrolling')
  assert.equal(run({ scrollTop: 10, titleRestBottom: 103, barBottom: 111 }), false, 'a nudge keeps it expanded')
  assert.equal(run({ scrollTop: 32, titleRestBottom: 103, barBottom: 111 }), true, 'collapsed once the title has scrolled its own height')
  // Plenty of space above the title: wait until it is fully under the bar.
  assert.equal(run({ scrollTop: 40, titleRestBottom: 160, barBottom: 52 }), false)
  assert.equal(run({ scrollTop: 108, titleRestBottom: 160, barBottom: 52 }), true)
})
