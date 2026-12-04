// Classify every CSS rule by crawl usage (Calm light+dark, legacy) and static class liveness.
const fs = require('fs')
const postcss = require('postcss')
const sp = require('postcss-selector-parser')
const { repo, OUT } = require('./paths')
const COV = OUT + 'cov/'
const lc = require(OUT + 'live_classes.json')
const live = new Set(lc.live)
const dyn = lc.dynPrefixes
const covFiles = fs.readdirSync(COV).filter(f => f.endsWith('.json'))
const cov = Object.fromEntries(covFiles.map(f => [f.replace('.json', ''), JSON.parse(fs.readFileSync(COV + f, 'utf8'))]))
const usedFor = (look, file, len) => {
  const out = []
  for (const [k, c] of Object.entries(cov)) {
    if (!k.startsWith(look)) continue
    for (const [key, ranges] of Object.entries(c.used)) if (key.endsWith('/' + file + '#' + len)) out.push(...ranges)
  }
  return out.sort((a, b) => a[0] - b[0])
}
const overlaps = (ranges, a, b) => ranges.some(([s, e]) => s < b && e > a)
const classLive = c => live.has(c) || dyn.some(p => c.startsWith(p))
const report = {}
for (const file of ['style_v2.css', 'ui_v2.css']) {
  const css = fs.readFileSync(repo + file, 'utf8')
  const calm = usedFor('calm', file, css.length)
  const legacy = usedFor('legacy', file, css.length)
  if (!calm.length) { console.log('no calm coverage for', file); continue }
  const root = postcss.parse(css)
  const rows = []
  root.walkRules(rule => {
    if (rule.parent?.type === 'atrule' && /keyframes/i.test(rule.parent.name)) return
    const a = rule.source.start.offset, b = rule.source.end.offset + 1
    let staticDead = true, anyUnknown = false
    try {
      sp(sels => {
        sels.each(sel => {
          let dead = false
          sel.walkClasses(c => { if (!classLive(c.value)) dead = true })
          if (!dead) staticDead = false
        })
      }).processSync(rule.selector)
    } catch (_) { staticDead = false }
    const line = rule.source.start.line
    rows.push({ line, sel: rule.selector.replace(/\s+/g, ' ').slice(0, 90), bytes: b - a, calm: overlaps(calm, a, b), legacy: overlaps(legacy, a, b), staticDead })
  })
  const sum = pred => { const r = rows.filter(pred); return { rules: r.length, kb: +(r.reduce((s, x) => s + x.bytes, 0) / 1024).toFixed(1) } }
  report[file] = {
    total: sum(() => true),
    usedCalm: sum(r => r.calm),
    usedCalmButStaticDead: sum(r => r.calm && r.staticDead),
    legacyOnly: sum(r => !r.calm && r.legacy),
    legacyOnlyStaticDead: sum(r => !r.calm && r.legacy && r.staticDead),
    neverUsedStaticDead: sum(r => !r.calm && !r.legacy && r.staticDead),
    neverUsedStaticLive: sum(r => !r.calm && !r.legacy && !r.staticDead),
  }
  fs.writeFileSync(OUT + `css_${file}.json`, JSON.stringify(rows))
  // section view for ui_v2.css: retired Calm Banking (before the Calm Minimal foundation) vs Calm Minimal
  if (file === 'ui_v2.css') {
    const cut = css.slice(0, css.indexOf('Calm Minimal — Phase 0 foundation')).split('\n').length
    const sec = (lo, hi) => { const r = rows.filter(x => x.line >= lo && x.line < hi); return { rules: r.length, calm: r.filter(x => x.calm).length, notCalm: r.filter(x => !x.calm).length } }
    report[file].retiredCalmBanking = { lines: `1-${cut}`, ...sec(0, cut) }
    report[file].calmMinimal = { lines: `${cut}-end`, ...sec(cut, 1e9) }
  }
}
console.log(JSON.stringify(report, null, 1))
console.log('crawl runs:', Object.entries(cov).map(([k, c]) => `${k}: ${c.screens} screens, ${c.actions} actions, ${c.errors} errors`).join(' | '))
