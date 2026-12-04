// For each App method defined more than once in app_v2.js: are earlier definitions captured
// (wrapper chain, still runs) or silently replaced (dead unless called before the override)?
const fs = require('fs')
const src = fs.readFileSync('/home/user/money-tracker/app_v2.js', 'utf8')
const lines = src.split('\n')
const defRe = /^\s*App\.([\w$]+)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[\w$]+\s*=>)/
const defs = {}
lines.forEach((l, i) => { const m = l.match(defRe); if (m) (defs[m[1]] ||= []).push(i + 1) })
const out = []
for (const [name, at] of Object.entries(defs)) {
  if (at.length < 2) continue
  const caps = []
  const capRe = new RegExp(`(?:const|let|var)\\s+([\\w$]+)\\s*=\\s*(?:App\\.${name.replace(/\$/g, '\\$')}\\b|App\\[['"]${name}['"]\\])`)
  lines.forEach((l, i) => { const m = l.match(capRe); if (m) caps.push(i + 1) })
  // a later definition that is a one-line Object.assign/bind wrapper also counts as capture
  const rows = at.map((ln, k) => {
    const next = at[k + 1]
    const captured = next ? caps.some(c => c > ln && c <= next) || caps.some(c => c > ln) && false : null
    return { ln, captured }
  })
  const earlierDead = rows.slice(0, -1).filter(r => !caps.some(c => c > r.ln && c < (at[at.indexOf(r.ln) + 1] || Infinity) + 400)).map(r => r.ln)
  out.push({ name, at, caps, earlierMaybeDead: earlierDead })
}
for (const o of out.sort((a, b) => a.at[0] - b.at[0])) console.log(`App.${o.name}`.padEnd(34), 'defs', o.at.join(','), '| captures', o.caps.join(',') || '-', '| earlier maybe dead', o.earlierMaybeDead.join(',') || '-')
