const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// C-19 (44px touch targets) and C-21 (visual details).
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
const css = read('ui_v2.css')

test('compact controls carry an invisible hit area', () => {
  for (const sel of ['.cm-btn.sm', '.cm-btn.mini', '.cm-chip', '.chip', '.more-tab-btn', '.cm-seg > button', '.type-tab', '.calc-op-btn', '.flag-pill', '.tx-seek-btn', 'button.color-swatch', '.toggle', '.tx-merchant-clear', '.cc-pay-clear-btn', '.cm-toggle']) {
    const at = css.indexOf(`.ui-v2 ${sel}::before`)
    assert.ok(at > 0, sel)
    assert.match(css.slice(at, css.indexOf('}', at)), /content: ""; position: absolute; inset: -\d/, sel)
  }
  assert.match(css, /\.cm-seg > button \{ position: relative; flex: 1 0 auto; min-height: 38px;/, '38 + 3 + 3 inside the clipped track')
})

test('the clear-amount button keeps its place beside the amount', () => {
  const rule = css.slice(css.indexOf('/* ── Touch targets'), css.indexOf('{ position: relative; }', css.indexOf('/* ── Touch targets')))
  assert.doesNotMatch(rule, /tx-amount-clear/, 'position: relative dropped it under the figure')
})

test('a top toast moves below the header of a tall sheet', () => {
  const js = read('toast_v2.js')
  const src = js.slice(js.indexOf('  function headerDrop'), js.indexOf('  function layout ()'))
  const drop = (head, isTop = true) => {
    const ctx = vm.createContext({
      document: { querySelectorAll: () => head ? [{ getBoundingClientRect: () => ({ top: head[0], bottom: head[1], height: head[1] - head[0] }) }] : [] },
      getComputedStyle: () => ({ top: '84px' }), c: { classList: { contains: () => isTop } },
    })
    return vm.runInContext(`${src}; headerDrop(c, 56)`, ctx)
  }
  assert.equal(drop([76, 124]), 104, 'header under the toast: 8px below it')
  assert.equal(drop([300, 348]), 0, 'short sheet: nothing to avoid')
  assert.equal(drop(null), 0)
  assert.equal(drop([76, 124], false), 0, 'bottom stack is left alone')
})
