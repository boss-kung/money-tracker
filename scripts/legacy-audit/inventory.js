// Inventory of the flag-off (legacy) code behind Calm checks: branch points, ranges to delete, and the
// functions that lose their last caller. Writes JSON next to the other tool output (see lib/paths.js).
// usage: NODE_PATH=<dir with acorn, acorn-walk> node scripts/legacy-audit/inventory.js
const { execFileSync } = require('child_process')
const path = require('path')
const run = s => execFileSync(process.execPath, [path.join(__dirname, 'lib', s)], { stdio: 'inherit', env: process.env })
run('legacy_ast.js')
run('fixpoint.js')
run('hoist.js')
