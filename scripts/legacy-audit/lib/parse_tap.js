// Summarise the TAP output of a dry run: which failing tests hit a legacy tripwire (TRIP) and which
// fail for another reason (TEXT: source-text assertions changed by the edit).
// usage: node parse_tap.js <trip|removed|removed2>
const fs = require('fs')
const { OUT } = require('./paths')
const name = process.argv[2] || 'trip'
const tap = fs.readFileSync(OUT + `${name}_tap.txt`, 'utf8').split('\n')
const fails = []
let cur = null
for (const l of tap) {
  const m = l.match(/^(\s*)not ok \d+ - (.*)$/)
  if (m) { cur = { name: m[2], body: [] }; fails.push(cur); continue }
  if (/^\s*ok \d+ - /.test(l)) { cur = null; continue }
  if (cur) cur.body.push(l)
}
const rows = fails.map(f => {
  const body = f.body.join('\n')
  const file = (body.match(/location: '([^']+?):\d+:\d+'/) || [])[1] || ''
  const legacy = [...new Set((body.match(/LEGACY [^'\n\\]+/g) || []).map(s => s.trim()))]
  return { test: f.name, file: file.replace(/^.*\/tests\//, 'tests/'), legacy }
})
const byFile = {}
for (const r of rows) (byFile[r.file] ||= []).push(r)
for (const [f, rs] of Object.entries(byFile).sort()) {
  console.log(`\n${f}`)
  for (const r of rs) console.log(`  ${r.legacy.length ? 'TRIP' : 'TEXT'}  ${r.test.slice(0, 110)}${r.legacy.length ? '  <- ' + r.legacy.slice(0, 3).join(' | ') : ''}`)
}
console.log('\nfail', rows.length, 'trip', rows.filter(r => r.legacy.length).length, 'text', rows.filter(r => !r.legacy.length).length)
fs.writeFileSync(OUT + `${name}_fails.json`, JSON.stringify(rows, null, 1))
