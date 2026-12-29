const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { buildSite } = require('../scripts/build-site.js')
const release = require('../release_manifest.js')

// What GitHub Pages serves: the app, and nothing else from the repository.
const root = path.join(__dirname, '..')
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-site-'))
const { files } = buildSite(output)
test.after(() => fs.rmSync(output, { recursive: true, force: true }))
const inSite = file => fs.existsSync(path.join(output, file))

test('the site holds every file the release manifest, Service Worker and web manifest need', () => {
  for (const asset of [...release.coreAssets, ...release.deferredAssets]) assert.ok(inSite(asset), asset)
  assert.ok(inSite('service-worker_v2.js'))
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'))
  for (const icon of manifest.icons) assert.ok(inSite(icon.src), icon.src)
})

test('every local file the pages, styles and scripts point to is in the site', () => {
  const missing = []
  const check = (from, reference) => {
    const clean = reference.split(/[?#]/)[0]
    if (!clean || /^(?:[a-z]+:|\/\/|\$|\{)/i.test(clean)) return
    const target = path.join(path.dirname(from), clean)
    if (!inSite(target)) missing.push(`${from} → ${reference}`)
  }
  for (const file of files) {
    const text = /\.(?:html|css|js)$/.test(file) && !file.startsWith('vendor/') ? fs.readFileSync(path.join(output, file), 'utf8') : ''
    if (file.endsWith('.html')) for (const m of text.matchAll(/(?:src|href)="([^"]+)"/g)) check(file, m[1])
    if (file.endsWith('.css')) for (const m of text.matchAll(/url\(["']?([^"')]+)/g)) check(file, m[1])
    // Root-relative paths written in scripts, e.g. the pdf.js folder.
    if (file.endsWith('.js') && !file.includes('/')) for (const m of text.matchAll(/['"`]((?:assets|vendor|demo|outputs)\/[\w./-]+)/g)) check(file, m[1])
  }
  assert.deepEqual(missing, [])
})

test('internal material stays out of the site', () => {
  const allowed = /^(?:assets|demo|vendor)\/|^outputs\/money-tracker-shortcut-simple-setup-th\.md$|^[\w.-]+\.(?:js|css|html|json)$/
  assert.deepEqual(files.filter(file => !allowed.test(file)), [])
  for (const file of ['docs', 'tests', 'work', 'supabase', 'scripts', '.github', 'CLAUDE.md', 'notification_config.example.js', 'gold-proxy-appscript.js', 'ui_v2_preview.html']) {
    assert.equal(inSite(file), false, file)
  }
})

test('deploy runs the tests first, then publishes only the built site', () => {
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf8')
  const order = ['node --test tests/*.test.js', 'gen_notification_config.py', 'node scripts/build-site.js _site', 'actions/upload-pages-artifact', 'actions/deploy-pages'].map(step => workflow.lastIndexOf(step))
  assert.ok(order.every(index => index > 0), JSON.stringify(order))
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'steps in this order')
  assert.match(workflow, /path: '_site'/)
  assert.doesNotMatch(workflow, /path: '\.'|continue-on-error|\|\| true/)
})

test('the manifest id equals the start_url of the live site, so installed apps stay the same app', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'))
  const live = 'https://example.test/money-tracker/manifest.json'
  const start = new URL(manifest.start_url, live)
  // The id is resolved against the origin; without one the browser uses start_url.
  assert.equal(new URL(manifest.id, start.origin).href, start.href)
  assert.ok(start.href.startsWith(new URL(manifest.scope, live).href))
})
