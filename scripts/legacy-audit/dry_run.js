// Dry runs on a copy of the working tree (see lib/paths.js snapshot), never on the working tree itself.
//   --mode trip        put a throw at the start of every legacy range; failing tests = tests that still run legacy code
//   --mode remove      delete the legacy branches only
//   --mode remove-all  delete the branches plus the functions that lose their last caller
// usage: NODE_PATH=... node scripts/legacy-audit/dry_run.js --mode trip|remove|remove-all
const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const { OUT } = require('./lib/paths')
const mode = process.argv[process.argv.indexOf('--mode') + 1]
const plan = { trip: ['remove.js', [], 'instr', 'trip'], remove: ['remove.js', ['remove'], 'removed', 'removed'], 'remove-all': ['remove2.js', [], 'removed2', 'removed2'] }[mode]
if (!plan) { console.error('usage: dry_run.js --mode trip|remove|remove-all'); process.exit(2) }
const [script, args, dir, tag] = plan
execFileSync(process.execPath, [path.join(__dirname, 'lib', script), ...args], { stdio: 'inherit', env: process.env })
const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...fs.readdirSync(OUT + dir + '/tests').filter(f => f.endsWith('.test.js')).map(f => 'tests/' + f)], { cwd: OUT + dir, encoding: 'utf8', maxBuffer: 1 << 28 })
fs.writeFileSync(OUT + `${tag}_tap.txt`, r.stdout)
execFileSync(process.execPath, [path.join(__dirname, 'lib', 'parse_tap.js'), tag], { stdio: 'inherit', env: process.env })
