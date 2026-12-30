/* Copies only the files the app needs at runtime into _site/, which is what
   GitHub Pages serves. Everything else in the repository (docs, tests, notes,
   Supabase sources, tooling) stays out of the public site.
   Usage: node scripts/build-site.js [outputDir] */
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const release = require('../release_manifest.js')

const root = path.join(__dirname, '..')
const EXTRA_FILES = [
  'service-worker_v2.js',
  'privacy.html',
  // Linked from the iPhone Shortcut screen (shortcut_profiles.js).
  'outputs/money-tracker-shortcut-simple-setup-th.md',
]
const DIRECTORIES = ['assets', 'demo', 'vendor']

function clean(asset) { return asset.replace(/^\.\//, '') }

function siteFiles() {
  const files = new Set(EXTRA_FILES)
  for (const asset of [...release.coreAssets, ...release.deferredAssets]) {
    const file = clean(asset)
    if (file) files.add(file)
  }
  const walk = dir => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const relative = `${dir}/${entry.name}`
      if (entry.isDirectory()) walk(relative)
      else files.add(relative)
    }
  }
  DIRECTORIES.forEach(walk)
  return [...files].sort()
}

// The published release manifest carries a hash of everything that is served
// (the generated config included): installed apps update when any file changed.
function stampBuild(output, files) {
  const hash = crypto.createHash('sha256')
  for (const file of files) hash.update(file).update('\0').update(fs.readFileSync(path.join(output, file))).update('\0')
  const build = hash.digest('hex').slice(0, 10)
  const manifest = path.join(output, 'release_manifest.js')
  const source = fs.readFileSync(manifest, 'utf8')
  const stamped = source.replace("const build = ''", `const build = '${build}'`)
  if (stamped === source) throw new Error('release_manifest.js has no build field to fill in')
  fs.writeFileSync(manifest, stamped)
  return build
}

function buildSite(outputDir = path.join(root, '_site')) {
  const output = path.resolve(outputDir)
  if (output === root || root.startsWith(output + path.sep)) throw new Error(`Refusing to build into ${output}`)
  const files = siteFiles()
  const missing = files.filter(file => !fs.existsSync(path.join(root, file)))
  if (missing.length) throw new Error(`Missing site files: ${missing.join(', ')}`)
  fs.rmSync(output, { recursive: true, force: true })
  for (const file of files) {
    const target = path.join(output, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(path.join(root, file), target)
  }
  return { output, files, build: stampBuild(output, files) }
}

module.exports = { buildSite, siteFiles }

if (require.main === module) {
  const { output, files, build } = buildSite(process.argv[2])
  console.log(`Copied ${files.length} files to ${output} (build ${build})`)
}
