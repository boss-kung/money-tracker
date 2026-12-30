/* app_v2.js is generated: it is the files of src/app joined in name order.
   Edit the parts, then run:  node scripts/build-app.js
   `--check` changes nothing and fails when app_v2.js does not match the parts.

   One file is served on purpose. The app starts in the middle of it
   (04_bootstrap.js) and draws after the last line has run; as separate
   <script> tags the browser could draw between two parts, with half of the
   App.* overrides missing. */
'use strict'
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const partsDir = path.join(root, 'src', 'app')
const target = path.join(root, 'app_v2.js')
const HEADER = '/* GENERATED from src/app/*.js by scripts/build-app.js. Edit the parts, not this file. */\n'

function partNames() {
  return fs.readdirSync(partsDir).filter(name => name.endsWith('.js')).sort()
}

function buildApp() {
  return HEADER + partNames().map(name => fs.readFileSync(path.join(partsDir, name), 'utf8')).join('')
}

/** The part and line behind a line of app_v2.js, for stack traces. */
function locate(line) {
  let left = line - HEADER.split('\n').length + 1
  for (const name of partNames()) {
    const count = fs.readFileSync(path.join(partsDir, name), 'utf8').split('\n').length - 1
    if (left >= 1 && left <= count) return `src/app/${name}:${left}`
    left -= count
  }
  return ''
}

module.exports = { buildApp, partNames, locate, partsDir, target }

if (require.main === module) {
  const [option, value] = process.argv.slice(2)
  if (option === '--locate') {
    console.log(locate(Number(value)) || 'not in a part')
  } else if (option === '--check') {
    if (fs.readFileSync(target, 'utf8') !== buildApp()) {
      console.error('app_v2.js does not match src/app. Edit the parts and run: node scripts/build-app.js')
      process.exit(1)
    }
  } else {
    fs.writeFileSync(target, buildApp())
    console.log(`Built app_v2.js from ${partNames().length} parts`)
  }
}
