const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// docs/LEGACY_CLEANUP_PLAN.md §6 Phase 0.2: Calm Minimal is the only look users see, but the retired
// flag-off look is still in the source behind Calm checks. These counts may only go down. Each Phase 3
// PR deletes the branches of one area and lowers the numbers here by exactly what it removed; a new
// file starts at 0, so nobody can add a new Calm/legacy fork.
//   contains: classList.contains('ui-v2') checks
//   helper:   isCalm*() / _ccbrIsCalm() / homeDialogCalm() mentions (definitions and calls)
//   uiV2:     reads of the uiV2 setting / ?uiv2= switch
// The dead-function count needs a parser, so it lives in scripts/legacy-audit (run inventory.js per PR).
const BUDGET = {
  'app_lock.js': { contains: 1, helper: 13, uiV2: 0 },
  'app_v2.js': { contains: 77, helper: 63, uiV2: 8 },
  'auth_sync.js': { contains: 0, helper: 17, uiV2: 0 },
  'bnpl.js': { contains: 1, helper: 8, uiV2: 0 },
  'loans_v2.js': { contains: 1, helper: 4, uiV2: 0 },
  'notifications_v2.js': { contains: 2, helper: 2, uiV2: 0 },
  'onboarding.js': { contains: 5, helper: 0, uiV2: 0 },
  'shortcut_capture.js': { contains: 1, helper: 7, uiV2: 0 },
  'shortcut_profiles.js': { contains: 1, helper: 8, uiV2: 0 },
  'split_bill.js': { contains: 1, helper: 14, uiV2: 0 },
}

const PATTERNS = {
  contains: /classList\??\.contains\(\s*['"]ui-v2['"]\s*\)/g,
  helper: /(?<![\w$.])(?:isCalm[A-Za-z]*|_ccbrIsCalm|homeDialogCalm)\s*\(/g,
  uiV2: /\buiV2\b|uiv2=/g,
}

const root = path.join(__dirname, '..')

test('Calm/legacy forks in runtime files only go down', () => {
  const files = [...fs.readdirSync(root), ...fs.readdirSync(path.join(root, 'demo')).map(f => `demo/${f}`)]
    .filter(f => /\.(js|html)$/.test(f))
  assert.ok(files.includes('app_v2.js') && files.includes('demo/index.html'))
  for (const file of files) {
    const src = fs.readFileSync(path.join(root, file), 'utf8')
    const budget = BUDGET[file] || { contains: 0, helper: 0, uiV2: 0 }
    for (const [kind, re] of Object.entries(PATTERNS)) {
      const count = (src.match(re) || []).length
      assert.ok(count <= budget[kind], `${file}: ${count} ${kind} checks, budget ${budget[kind]}. Do not add a Calm/legacy fork; write for Calm only`)
      assert.ok(count >= budget[kind], `${file}: ${count} ${kind} checks, budget ${budget[kind]}. Lower the budget in tests/legacy_ratchet.test.js to ${count}`)
    }
  }
})

test('the ratchet table lists only files that exist', () => {
  for (const file of Object.keys(BUDGET)) assert.ok(fs.existsSync(path.join(root, file)), `${file} no longer exists; remove it from BUDGET`)
})
