// Static class liveness: which class names can still be emitted once the dead code (fixpoint.json) is gone.
// Then: JS selectors and CSS rules that only name classes nobody emits any more.
const fs = require('fs')
const { repo, OUT } = require('./paths')
const fx = require(OUT + 'fixpoint.json')
const jsFiles = fs.readdirSync(repo).filter(f => f.endsWith('.js') && !/^(service-worker|gold-proxy)/.test(f)).concat(['demo/demo_overrides.js', 'demo/demo_bootstrap.js'])
const htmlFiles = ['index.html', 'demo/index.html']
const strip = (f, s) => {
  const d = (fx.dead[f] || []).slice().sort((a, b) => b[0] - a[0])
  for (const [a, b] of d) s = s.slice(0, a) + ' '.repeat(b - a) + s.slice(b)
  return s
}
const live = {}, all = {}
const harvest = (text, into) => {
  // class="a b ${x}" and class='...' attributes, classList ops, className assignments, data in arrays
  for (const m of text.matchAll(/class(?:Name)?\s*=\s*\\?["'`]([^"'`]*)/g)) for (const c of m[1].replace(/\$\{[^}]*\}/g, ' ').split(/[\s$]+/)) if (/^[a-z][\w-]*$/i.test(c)) into[c] = 1
  for (const m of text.matchAll(/classList\.(?:add|remove|toggle|contains|replace)\(([^)]*)\)/g)) for (const s of m[1].matchAll(/['"`]([\w-]+)['"`]/g)) into[s[1]] = 1
  // classes inside ternaries in class attributes: ? ' active' : ''
  for (const m of text.matchAll(/['"`]\s?([a-z][\w-]*(?:\s[a-z][\w-]*)*)\s?['"`]/gi)) for (const c of m[1].split(/\s+/)) if (/-/.test(c)) into[c] = into[c] || 0.5
}
for (const f of jsFiles) {
  if (!fs.existsSync(repo + f)) continue
  const s = fs.readFileSync(repo + f, 'utf8')
  harvest(s, all)
  harvest(strip(f, s), live)
}
for (const f of htmlFiles) { const s = fs.readFileSync(repo + f, 'utf8'); harvest(s, all); harvest(s, live) }
// class prefixes built dynamically, e.g. `mt-month-in-${dir}`
const dynPrefixes = new Set()
for (const f of jsFiles) {
  if (!fs.existsSync(repo + f)) continue
  for (const m of fs.readFileSync(repo + f, 'utf8').matchAll(/['"`\s]([a-z][\w-]*-)\$\{/gi)) dynPrefixes.add(m[1])
}
const isLive = c => live[c] || [...dynPrefixes].some(p => c.startsWith(p))
const goneClasses = Object.keys(all).filter(c => all[c] === 1 && !isLive(c))
fs.writeFileSync(OUT + 'live_classes.json', JSON.stringify({ live: Object.keys(live), gone: goneClasses, dynPrefixes: [...dynPrefixes] }, null, 0))
console.log('classes emitted now', Object.keys(all).filter(c => all[c] === 1).length, '| still emitted after removal', Object.keys(live).filter(c => live[c] === 1).length, '| only emitted by dead code', goneClasses.length)
console.log('sample gone:', goneClasses.slice(0, 60).join(' '))
