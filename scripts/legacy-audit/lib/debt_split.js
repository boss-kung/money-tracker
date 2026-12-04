// Split style debt (inline style attributes, hex colours, emoji, legacy class names) into
// "inside a legacy range" (goes away with the branch) vs "shared code" (needs its own clean-up).
const fs = require('fs')
const { repo, OUT } = require('./paths')
const o = require(OUT + 'legacy_ast.json')
const EMOJI = /\p{Extended_Pictographic}/gu
const pats = {
  inlineStyle: /style="/g,
  hex: /#[0-9a-fA-F]{3,8}\b/g,
  emoji: EMOJI,
  legacyCls: /class="[^"]*\b(?:btn btn-|card card-pad|list-item|form-group|sub-header"|v2-|chip\b)/g,
}
const tot = {}
for (const f of Object.keys(o.files)) {
  const src = fs.readFileSync(repo + f, 'utf8')
  const ranges = (require(OUT + 'fixpoint.json').dead[f] || []).map(([a, b]) => ({ a, b }))
  const inL = off => ranges.some(r => off >= r.a && off < r.b)
  const row = {}
  for (const [k, re] of Object.entries(pats)) {
    let m, a = 0, b = 0
    re.lastIndex = 0
    while ((m = re.exec(src))) { if (inL(m.index)) a++; else b++ }
    row[k] = `${a}/${b}`
    tot[k] ||= [0, 0]; tot[k][0] += a; tot[k][1] += b
  }
  console.log(f.padEnd(24), Object.entries(row).map(([k, v]) => `${k} legacy/shared ${v}`).join('  '))
}
console.log('TOTAL', JSON.stringify(tot))
