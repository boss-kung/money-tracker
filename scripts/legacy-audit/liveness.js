// Which classes and selectors are still alive after the legacy code goes, and how much CSS that frees.
// Needs the output of inventory.js and (for the CSS split) crawl.js --coverage runs.
// usage: NODE_PATH=... node scripts/legacy-audit/liveness.js
const { execFileSync } = require('child_process')
const path = require('path')
const run = s => execFileSync(process.execPath, [path.join(__dirname, 'lib', s)], { stdio: 'inherit', env: process.env })
run('live_classes.js')
run('dead_selectors.js')
if (require('fs').existsSync(require('./lib/paths').OUT + 'cov')) run('css_classify.js')
