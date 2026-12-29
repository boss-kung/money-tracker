const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// C-16: three places used to decide whether the + button shows, and disagreed.
// It is now part of the tab bar on every tab; nothing hides it per page.
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')

test('no script or style shows or hides the + button by page', () => {
  const app = read('app_v2.js')
  assert.doesNotMatch(app, /_syncFab|fab\.classList\.toggle\('hidden'|fab\.setAttribute\('aria-hidden'|fab\.tabIndex/)
  for (const file of ['style_v2.css', 'ui_v2.css']) {
    assert.doesNotMatch(read(file), /#fab\.hidden|body\.is-(dashboard|transactions|wallets|reports|more) #fab[ :,{]/, file)
  }
})
