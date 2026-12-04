// Rewrites the BUDGET table in tests/legacy_ratchet.test.js to the counts in the source right now
// (files at 0/0/0 drop out of the table; an unlisted file starts at 0). Run it after each clean-up
// commit and read the diff: the numbers must only go down.
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..', '..', '..')
const testFile = path.join(root, 'tests', 'legacy_ratchet.test.js')
const test = fs.readFileSync(testFile, 'utf8')
const PATTERNS = {
  contains: /classList\??\.contains\(\s*['"]ui-v2['"]\s*\)/g,
  helper: /(?<![\w$.])(?:isCalm[A-Za-z]*|_ccbrIsCalm|homeDialogCalm)\s*\(/g,
  uiV2: /\buiV2\b|uiv2=/g,
}
const files = [...fs.readdirSync(root), ...fs.readdirSync(path.join(root, 'demo')).map(f => `demo/${f}`)].filter(f => /\.(js|html)$/.test(f)).sort()
const rows = []
for (const f of files) {
  const src = fs.readFileSync(path.join(root, f), 'utf8')
  const c = Object.fromEntries(Object.entries(PATTERNS).map(([k, re]) => [k, (src.match(re) || []).length]))
  if (c.contains || c.helper || c.uiV2) rows.push(`  '${f}': { contains: ${c.contains}, helper: ${c.helper}, uiV2: ${c.uiV2} },`)
}
const next = test.replace(/const BUDGET = \{[\s\S]*?\n\}/, `const BUDGET = {\n${rows.join('\n')}\n}`)
fs.writeFileSync(testFile, next)
console.log(rows.join('\n') || '(all zero)')
