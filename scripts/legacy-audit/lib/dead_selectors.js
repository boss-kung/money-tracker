// JS selectors (querySelector/All, closest, matches) in live code whose alternatives only name
// classes that nothing emits once the legacy code is gone: hooks that silently do nothing in Calm.
const fs = require('fs')
const { repo, OUT } = require('./paths')
const fx = require(OUT + 'fixpoint.json')
const lc = require(OUT + 'live_classes.json')
const live = new Set(lc.live)
const dyn = lc.dynPrefixes
const classLive = c => live.has(c) || dyn.some(p => c.startsWith(p))
const files = ['app_v2.js', 'split_bill.js', 'bnpl.js', 'loans_v2.js', 'notifications_v2.js', 'auth_sync.js', 'app_lock.js', 'shortcut_capture.js', 'shortcut_profiles.js', 'onboarding.js', 'crypto_vault.js', 'credit_card_cycles.js', 'quick_capture.js', 'demo/demo_overrides.js']
const rows = []
for (const f of files) {
  const s = fs.readFileSync(repo + f, 'utf8')
  const dead = fx.dead[f] || []
  for (const m of s.matchAll(/\.(querySelector(?:All)?|closest|matches)\(\s*(['"`])((?:(?!\2).)+)\2/g)) {
    if (dead.some(([a, b]) => m.index >= a && m.index < b)) continue
    const sel = m[3]
    if (sel.includes('${')) continue
    const alts = sel.split(',')
    const deadAlts = alts.filter(a => [...a.matchAll(/\.([a-zA-Z][\w-]*)/g)].some(c => !classLive(c[1])))
    if (!deadAlts.length) continue
    rows.push({ f, line: s.slice(0, m.index).split('\n').length, all: deadAlts.length === alts.length, sel: sel.slice(0, 110) })
  }
}
const whole = rows.filter(r => r.all), part = rows.filter(r => !r.all)
console.log('selectors that can never match after removal:', whole.length)
whole.forEach(r => console.log(`  ${r.f}:${r.line}  ${r.sel}`))
console.log('\nselectors with a dead alternative (trim the dead half):', part.length)
part.slice(0, 30).forEach(r => console.log(`  ${r.f}:${r.line}  ${r.sel}`))
