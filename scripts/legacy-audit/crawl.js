// Opens every screen in screens.js on the demo, then presses one button per App.* onclick function.
// Collects page errors, optionally CSS coverage and screenshots. This is the gate for Phase 3 and 5.
//
// usage: node scripts/legacy-audit/crawl.js [--theme light|dark] [--text 130]
//          [--width 440 --height 956] [--base http://localhost:8765] [--coverage] [--shots DIR] [--tag NAME]
//          [--state NAME] [--no-actions]
//   --text 130      emulates 130% text: a 338px-wide viewport at devicePixelRatio 1.3
//   --coverage      writes <OUT>/cov/<tag>.json (used by liveness.js; the default tag starts with the look)
//   --shots DIR     writes one PNG per screen (s_<key>.png) and per action (a_<fn>_<k>.png); compare with shot_diff.js
//   --state NAME    opens every screen in an app state from states.js (empty, fresh, rich, hidden, offline,
//                   scrolled, reduced, landscape); default is the plain demo data
//   --no-actions    screens only (the states run this way: actions are already covered by the default state)
//   --probe FILE    evaluates the page expression in FILE after every screen and action and writes the results
//                   to <OUT>/probe_<tag>.json (e.g. probe_important.js)
// Needs Playwright and a static server on --base (python3 -m http.server 8765).
const { chromium } = require('playwright')
const fs = require('fs')
const { OUT } = require('./lib/paths')
const { ID, SCREENS } = require('./screens')
const { STATES } = require('./states')

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true) }
const look = 'calm' // the retired look (?uiv2=0) was removed in Phase 2
const theme = arg('theme', 'light')
const stateName = arg('state', 'default')
const state = STATES[stateName]
if (!state) { console.error('unknown state ' + stateName + '; one of ' + Object.keys(STATES).join(', ')); process.exit(2) }
const noActions = !!arg('no-actions', false)
const text130 = arg('text', '') === '130'
const width = text130 ? 338 : +arg('width', 440)
const height = +arg('height', 956)
const dpr = text130 ? 1.3 : 1
const base = arg('base', 'http://localhost:8765')
const withCov = !!arg('coverage', false)
const shots = arg('shots', '')
const probeSrc = arg('probe', '') ? fs.readFileSync(arg('probe'), 'utf8') : ''
const probes = []
const tag = arg('tag', `${look}_${theme}${text130 ? '_130' : ''}${stateName === 'default' ? '' : '_' + stateName}`)
const URL = base + '/demo/index.html'
if (shots) fs.mkdirSync(shots, { recursive: true })

const used = {}
const addCov = cov => {
  for (const e of cov) {
    const u = e.url.replace(/\?.*$/, '')
    if (!/\.css$/.test(u) && !/\.html$/.test(u)) continue
    ;(used[u + '#' + e.text.length] ||= []).push(...e.ranges.map(r => [r.start, r.end]))
  }
}
const boot = async p => {
  await p.goto(URL); await p.waitForTimeout(2400)
  await p.evaluate(async () => { for (const g of ['notifications', 'advanced', 'capture', 'onboarding']) { try { await MTFeatureLoader.load(g) } catch (_) {} } })
  if (theme === 'dark') await p.evaluate(() => { try { App.setThemeMode('dark') } catch (_) { document.documentElement.classList.add('dark') } })
  if (state.offline) await p.context().setOffline(true)
  if (state.setup) { await p.evaluate(state.setup); await p.waitForTimeout(300) }
}
const afterOpen = async p => { if (state.after) { await p.evaluate(state.after); await p.waitForTimeout(500) } }
const openScreen = (p, expr) => p.evaluate(`(async()=>{try{const I=${ID};const r=${expr};return 'ok'}catch(e){return 'THROW '+e.message}})()`)
const ONCLICKS = () => {
  const vis = el => el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) && el.getClientRects().length
  const res = []
  document.querySelectorAll('[onclick]').forEach(el => {
    if (!vis(el)) return
    const oc = el.getAttribute('onclick')
    const m = oc.match(/App\.([A-Za-z_$][\w$]*)/g)
    if (m) res.push({ oc, fn: m[m.length - 1].slice(4) })
  })
  return res
}
// actions that leave the page, delete data or download files
const SKIP = /^(showPage|closeSubScreen|closeDynamicSheet|closeOverlay|closeSheet|openOverlay|_bindTxRows|_syncHeaderB|setDashMonth|setRptMonth|setRptView|_setNWRange|_setTxType|_setCCDetailCycleOffset|toggleHideMoney|exportCSV|exportJSON|downloadBackup|openDemoApp|exitDemo|signOut|logout|resetAllData|_moreTab|setMoreTab)$/
const POOL = 6

;(async () => {
  const b = await chromium.launch()
  const errors = []
  const newPage = async () => {
    const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: shots ? Math.max(dpr, 1) : dpr, ...(state.context || {}) })
    const p = await ctx.newPage()
    p.on('pageerror', e => errors.push(e.message.slice(0, 200)))
    return [ctx, p]
  }
  // 1. screens
  const queue = SCREENS.slice()
  const found = {}
  await Promise.all(Array.from({ length: POOL }, async () => {
    const [ctx, p] = await newPage()
    if (withCov) await p.coverage.startCSSCoverage({ resetOnNavigation: false })
    while (queue.length) {
      const [key, expr] = queue.shift()
      try {
        await boot(p)
        await openScreen(p, expr); await p.waitForTimeout(900)
        await afterOpen(p)
        found[key] = { expr, oc: await p.evaluate(ONCLICKS) }
        if (shots) await p.screenshot({ path: `${shots}/s_${key}.png` })
        if (probeSrc) probes.push({ at: 's_' + key, r: await p.evaluate(probeSrc) })
      } catch (_) { found[key] = { expr, oc: [], failed: true } }
    }
    if (withCov) addCov(await p.coverage.stopCSSCoverage())
    await ctx.close()
  }))
  // 2. actions: at most two per function, chosen in a fixed order so runs are comparable
  const seen = new Map()
  for (const key of Object.keys(found).sort()) for (const o of found[key].oc) {
    if (SKIP.test(o.fn) || seen.has(o.oc)) continue
    if ([...seen.values()].filter(v => v.fn === o.fn).length >= 2) continue
    seen.set(o.oc, { expr: found[key].expr, oc: o.oc, fn: o.fn })
  }
  // Shot names use the function and its occurrence (a_<fn>_<k>.png), not a running number, so one action
  // appearing or disappearing between runs does not rename every file after it.
  const occurrence = {}
  const acts = noActions ? [] : [...seen.values()].map(a => ({ ...a, n: String(occurrence[a.fn] = (occurrence[a.fn] || 0) + 1) }))
  const total = acts.length
  const q2 = acts.slice()
  await Promise.all(Array.from({ length: POOL }, async () => {
    while (q2.length) {
      const a = q2.shift()
      const [ctx, p] = await newPage()
      try {
        if (withCov) await p.coverage.startCSSCoverage({ resetOnNavigation: false })
        await boot(p)
        await openScreen(p, a.expr); await p.waitForTimeout(700)
        await p.evaluate(oc => { const el = [...document.querySelectorAll('[onclick]')].find(e => e.getAttribute('onclick') === oc && e.getClientRects().length); if (el) { el.scrollIntoView({ block: 'center' }); el.click() } }, a.oc)
        await p.waitForTimeout(900)
        if (shots) await p.screenshot({ path: `${shots}/a_${a.fn.replace(/\W/g, '')}_${a.n}.png` })
        if (probeSrc) probes.push({ at: `a_${a.fn}_${a.n}`, r: await p.evaluate(probeSrc) })
        if (withCov) addCov(await p.coverage.stopCSSCoverage())
      } catch (_) {}
      await ctx.close()
    }
  }))
  const failed = Object.entries(found).filter(([, v]) => v.failed).map(([k]) => k)
  const summary = { look, theme, state: stateName, text130, width, screens: Object.keys(found).length, failedScreens: failed, actions: total, pageErrors: errors.length, errorMessages: [...new Set(errors)].slice(0, 20) }
  if (withCov) { fs.mkdirSync(OUT + 'cov', { recursive: true }); fs.writeFileSync(OUT + `cov/${tag}.json`, JSON.stringify({ ...summary, used })) }
  if (probeSrc) fs.writeFileSync(OUT + `probe_${tag}.json`, JSON.stringify(probes))
  fs.writeFileSync(OUT + `crawl_${tag}.json`, JSON.stringify(summary, null, 1))
  console.log(JSON.stringify(summary, null, 1))
  await b.close()
  process.exit(errors.length || failed.length ? 1 : 0)
})()
