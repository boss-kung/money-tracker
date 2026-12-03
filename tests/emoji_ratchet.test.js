const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// docs/EMOJI_ICON_MIGRATION.md §4 step 5: emoji in runtime files may only go
// down. Calm Minimal (the default look since r209) shows none of these: what is
// left sits in legacy flag-off branches, the emoji → icon map (icons_v2.js),
// seed/sample data that iconFor() maps to tiles, and push text (§5). When a
// count drops, lower its ceiling here; a new file starts at 0.
const CEILING = {
  'app_v2.js': 535,
  'bnpl.js': 5,
  'calculations.js': 2,
  'demo/demo_overrides.js': 29,
  'demo/sample-data_demo.js': 23,
  'icons_v2.js': 77,
  'loans_v2.js': 17,
  'notifications_v2.js': 7,
  'onboarding.js': 9,
  'quick_capture.js': 2,
  'sample-data_v2.js': 23,
  'shortcut_capture.js': 2,
  'shortcut_profiles.js': 2,
  'split_bill.js': 26,
  'ui_v2_preview.html': 8,
  'upcoming_obligations.js': 2,
}

const root = path.join(__dirname, '..')
const RE = /\p{Extended_Pictographic}/gu

test('emoji in runtime files never grow (only legacy branches, the icon map and data keep any)', () => {
  const files = [...fs.readdirSync(root), ...fs.readdirSync(path.join(root, 'demo')).map(f => `demo/${f}`)]
    .filter(f => /\.(js|html|css)$/.test(f))
  assert.ok(files.includes('app_v2.js') && files.includes('demo/index.html'))
  for (const file of files) {
    const count = (fs.readFileSync(path.join(root, file), 'utf8').match(RE) || []).length
    assert.ok(count <= (CEILING[file] || 0), `${file}: ${count} emoji, ceiling ${CEILING[file] || 0}`)
  }
  for (const file of ['index.html', 'demo/index.html', 'privacy.html', 'rescue.html', 'ui_v2.css', 'style_v2.css']) {
    assert.equal(CEILING[file], undefined, `${file} must stay emoji-free`)
  }
})
