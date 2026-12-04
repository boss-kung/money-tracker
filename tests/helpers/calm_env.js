'use strict'
// Calm environment for VM tests.
//
// The app now ships Calm Minimal as its only look, but a test that runs source in a node:vm context
// with a hand-written fake `document` has no `ui-v2` class on <html> and no `MTIcons`, so every Calm
// check in the source takes the retired branch. Build the fake from these helpers instead so the test
// exercises the code users actually run. See docs/LEGACY_CLEANUP_PLAN.md (Phase 0).
const icons = require('../../icons_v2.js')

// A classList that really stores classes. <html> starts with `ui-v2`, as in index.html.
function calmClassList (initial = ['ui-v2']) {
  const set = new Set(initial)
  return {
    add: (...names) => names.forEach(n => set.add(n)),
    remove: (...names) => names.forEach(n => set.delete(n)),
    contains: name => set.has(name),
    toggle: (name, force) => {
      const on = force === undefined ? !set.has(name) : !!force
      if (on) set.add(name); else set.delete(name)
      return on
    },
    get length () { return set.size },
    [Symbol.iterator]: () => set.values()
  }
}

// `document.documentElement` for a fake document. `extra` is merged on top.
function calmDocumentElement (extra = {}) {
  return { classList: calmClassList(), style: {}, dataset: {}, setAttribute () {}, getAttribute: () => null, ...extra }
}

// Give a VM context the real icon module, which Calm checks require (`!!window.MTIcons`).
// A context without `window` gets one that points at itself, as in a browser.
function withCalmIcons (context) {
  if (!context.window) context.window = context
  context.MTIcons = icons
  if (context.window !== context) context.window.MTIcons = icons
  return context
}

module.exports = { calmClassList, calmDocumentElement, withCalmIcons, icons }
