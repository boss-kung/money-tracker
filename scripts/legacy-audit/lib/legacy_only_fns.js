// Functions whose every reference (call or onclick string) falls inside a legacy range:
// they become dead once the legacy branches go.
const fs = require('fs')
const { repo, OUT } = require('./paths')
const o = require(OUT + 'legacy_ast.json')
const files = Object.keys(o.files)
const htmlFiles = ['index.html', 'demo/index.html']
const srcs = Object.fromEntries(files.map(f => [f, fs.readFileSync(repo + f, 'utf8')]))
const html = htmlFiles.map(f => fs.readFileSync(repo + f, 'utf8')).join('\n')
const inLegacy = (f, off) => o.ranges.some(r => r.f === f && off >= r.a && off < r.b)
// candidate definitions: App.X = function / App.X = (...) => ; function X( ; const X = (...) =>
const defs = []
for (const [f, s] of Object.entries(srcs)) {
  const re = /(?:^|\n)\s*(?:(App\.([\w$]+))\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[\w$]+\s*=>)|(?:async\s+)?function\s+([\w$]+)\s*\(|(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>))/g
  let m
  while ((m = re.exec(s))) {
    const name = m[2] || m[3] || m[4]
    if (!name || name.length < 4) continue
    const off = m.index + m[0].indexOf(name)
    defs.push({ f, name, isApp: !!m[1], off, line: s.slice(0, off).split('\n').length, defInLegacy: inLegacy(f, off) })
  }
}
const rows = []
const seen = new Set()
for (const d of defs) {
  const key = d.f + ':' + d.name
  if (seen.has(key)) continue
  seen.add(key)
  const word = new RegExp(`(?<![\\w$])${d.name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')
  let total = 0, legacy = 0, defsN = 0
  const scope = d.isApp ? Object.entries(srcs) : [[d.f, srcs[d.f]]]
  for (const [f, s] of scope) {
    let m
    while ((m = word.exec(s))) {
      const after = s.slice(m.index + d.name.length, m.index + d.name.length + 40)
      const before = s.slice(Math.max(0, m.index - 12), m.index)
      if (/^\s*=\s*(?:async\s*)?(?:function|\(|[\w$]+\s*=>)/.test(after) || /function\s+$/.test(before) || /(?:const|let)\s+$/.test(before)) { defsN++; continue }
      total++
      if (inLegacy(f, m.index)) legacy++
    }
  }
  if (d.isApp && new RegExp(`App\\.${d.name}\\b`).test(html)) total++
  if (total > 0 && legacy === total) rows.push({ ...d, total, defsN })
}
for (const r of rows.sort((a, b) => a.f.localeCompare(b.f) || a.line - b.line)) console.log(`${r.f}:${r.line}\t${r.isApp ? 'App.' : ''}${r.name}\trefs ${r.total} (all legacy)${r.defInLegacy ? '\tdef-in-legacy' : ''}`)
console.log(rows.length, 'legacy-only functions')
fs.writeFileSync(OUT + 'legacy_only_fns.json', JSON.stringify(rows, null, 1))
