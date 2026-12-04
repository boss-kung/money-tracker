const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const css = fs.readFileSync(path.join(__dirname, '..', 'ui_v2.css'), 'utf8')
const rule = sel => {
  const m = css.match(new RegExp('^' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}', 'm'))
  assert.ok(m, `missing rule ${sel}`)
  return m[1]
}

test('route-page wrappers add no side padding on top of .page-scroll (one 16px gutter)', () => {
  for (const sel of ['.ui-v2 .wallets-calm', '.ui-v2 .more-calm']) {
    const pad = rule(sel).match(/padding:\s*([^;]+);/)
    assert.ok(pad, `${sel} padding`)
    const parts = pad[1].trim().split(/\s+/)
    const side = parts.length === 1 ? parts[0] : parts[1]
    assert.equal(side, '0', `${sel} must not add a horizontal gutter`)
    if (parts.length === 4) assert.equal(parts[3], '0', `${sel} left padding`)
  }
})

test('add-tx category names wrap in full instead of an ellipsis', () => {
  const label = rule('.ui-v2 #add-tx-content .cat-strip-calm .cat-label')
  assert.doesNotMatch(label, /white-space:\s*nowrap/)
  assert.doesNotMatch(label, /text-overflow:\s*ellipsis/)
  assert.match(label, /min-height:\s*calc\(2 \* 1\.3em\)/)
  assert.doesNotMatch(rule('.ui-v2 #add-tx-content .cat-strip-calm > .cat-btn.active'), /font-weight:\s*700/)
})

test('nav capsule keeps one width on every page', () => {
  assert.doesNotMatch(css, /#bottom-nav:has\(~ #fab/)
  assert.match(rule('.ui-v2 #bottom-nav'), /right: calc\(max\(16px, var\(--safe-r\)\) \+ var\(--cm-fab\) \+ 10px\) !important/)
})
