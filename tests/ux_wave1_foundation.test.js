const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')

const indexHtml = read('index.html')
const demoHtml = read('demo/index.html')
const styleCss = read('style_v2.css')
const uiCss = read('ui_v2.css')
const toastJs = read('toast_v2.js')
const appJs = read('app_v2.js')
const bnplJs = read('bnpl.js')
const splitJs = read('split_bill.js')

test('Wave 1: Toast top-placement syncs on show & clears on overlay close, and sits above App Lock / Auth Gate', () => {
  assert.match(toastJs, /c\.classList\?\.toggle\('cm-toast-top',\s*locked \|\| !!document\.querySelector\?\.\('\.overlay\.open:not\(\.mt-closing\), \.v23-confirm-overlay, #mt-action-sheet, \.cm-rk-layer\.is-sheet'\)\)/)
  assert.match(appJs, /closeOverlay\(id\)[\s\S]*syncToastTop\(\)[\s\S]*overlayCloseTimers\[id\]/)
  assert.match(uiCss, /\.ui-v2 #toast-container\.cm-toast-top \{ top: calc\(var\(--safe-t, 0px\) \+ 28px \+ var\(--front-h, 56px\)\) !important; bottom: auto !important; \}/)
  assert.match(uiCss, /\.ui-v2 body:has\(\.overlay\.open:not\(\.mt-closing\)\) #toast-container/)
  assert.match(uiCss, /\.ui-v2 body:has\(\.v23-confirm-overlay\) #toast-container/)
  assert.match(uiCss, /\.ui-v2 body:has\(#mt-action-sheet\) #toast-container/)
  assert.match(uiCss, /\.ui-v2 body:has\(\.cm-rk-layer\.is-sheet\) #toast-container/)

  const zOf = (src, selector) => {
    const idx = src.indexOf(selector)
    assert.ok(idx >= 0, `${selector} found`)
    const block = src.slice(idx, src.indexOf('}', idx))
    const m = block.match(/z-index:\s*(\d+)/)
    assert.ok(m, `z-index found in ${selector}`)
    return Number(m[1])
  }
  const zToast = 9500
  const zUpdate = zOf(styleCss, '#mt-update-banner {')
  const zLock = zOf(styleCss, '#mt-app-lock {')
  const zAuth = zOf(styleCss, '#mt-auth-gate {')
  assert.ok(zUpdate < 600, `update banner (${zUpdate}) sits below sub-screens/sheets/dialogs/toasts`)
  assert.ok(zLock < zToast, `app lock (${zLock}) sits below toast (${zToast})`)
  assert.ok(zAuth < zToast, `auth gate (${zAuth}) sits below toast (${zToast})`)
})

test('Wave 1: Inputs stay >= 16px (prevent iOS Safari auto-zoom) and global 15px override excludes form/button elements', () => {
  assert.doesNotMatch(styleCss, /\.sub-scroll,\s*\nbutton,\s*\ninput,\s*\nselect,\s*\ntextarea\s*\{\s*\n\s*font-size:\s*var\(--body-fs\)\s*!important;/)
  assert.match(uiCss, /\.ui-v2 input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\),\s*\n\.ui-v2 select,\s*\n\.ui-v2 textarea \{\s*\n\s*font-size: max\(16px, 1em\);/)
  assert.match(uiCss, /\.ui-v2 \.sb-wiz-calm \.sb-message-text \{[^}]*font-size: 16px;/)
  assert.match(uiCss, /\.ui-v2 #cc-pay-content \.cc-pay-cover \{[^}]*font-size: 16px;/)
  assert.match(uiCss, /\.ui-v2 \.bnpl-pay-calm \.bnpl-select \{[^}]*font-size: 16px;/)
  assert.doesNotMatch(indexHtml, /id="tx-search"[^>]*font-size:14px/)
  assert.doesNotMatch(demoHtml, /id="tx-search"[^>]*font-size:14px/)
})

test('Wave 1: Consolidated @media (prefers-reduced-motion: reduce) sits at the end of ui_v2.css and --dur-base typo is fixed', () => {
  const rmIdx = uiCss.lastIndexOf('@media (prefers-reduced-motion: reduce)')
  assert.ok(rmIdx > uiCss.indexOf('.ui-v2 .bnpl-edit-calm'), 'consolidated reduced-motion block comes after all component rules')
  const rmBlock = uiCss.slice(rmIdx)
  assert.match(rmBlock, /\.ui-v2 \.fab-menu-scrim \{ transition: none; \}/)
  assert.match(rmBlock, /\.ui-v2 \.ask-calm \.ask-a-wrap \{ transition: none; \}/)
  assert.doesNotMatch(uiCss, /var\(--dur-base\)/, 'no undefined --dur-base token remains')
})

test('Wave 1: Retired r103 Dashboard !important overrides removed from ui_v2.css', () => {
  assert.doesNotMatch(uiCss, /\.ui-v2 #dashboard-content \.mt-net-value \{/)
  assert.doesNotMatch(uiCss, /\.ui-v2 #dashboard-content \.dashboard-privilege-alerts\{ background: var\(--purple-soft\) !important/)
})

test('Wave 1: Inline @font-face declares weight 700 (LINESeedSansTH_Bd.ttf), dead nav CSS removed, initial aria-current set', () => {
  assert.match(indexHtml, /LINESeedSansTH_Bd\.ttf"\) format\("truetype"\)[\s\S]{0,120}font-weight:\s*700/)
  assert.doesNotMatch(indexHtml, /\.nav-btn\.active::after/)
  assert.doesNotMatch(demoHtml, /\.nav-btn\.active::after/)
  assert.match(indexHtml, /<button class="nav-btn active" data-tab="dashboard" aria-current="page">/)
  assert.match(demoHtml, /<button class="nav-btn active" data-tab="dashboard" aria-current="page">/)
})

test('Wave 1: hideMoney privacy leaks closed across Dashboard, Reports Trend, AI Insights, Ask My Money, More, BNPL, Split Bill, CC Pay, Wallets, Cap Breakdown, Crypto & Invest', () => {
  assert.match(appJs, /daily-budget-chip\$\{remaining < 0 \? ' over' : ''\}">\$\{FMT\(daily\)\}\/วัน<\/span>/)
  assert.match(appJs, /const maskMoneyText = text =>/)
  assert.match(appJs, /ins-title">\$\{esc\(maskMoneyText\(ins\.title\)\)\}/)
  assert.match(appJs, /value = owed > 0 && !hide \? `-\$\{money\(owed\)\}` : money\(owed\)/)
  assert.match(appJs, /value = used > 0 && !hide \? `-\$\{money\(used\)\}` : money\(used\)/)
  assert.match(appJs, /const fmtLoan = typeof moneyFmt === 'function' \? moneyFmt\(total\) : Calc\.fmt\(total\)/)
  assert.match(appJs, /state\.side === 'sell' && !S\.settings\?\.hideMoney \? `มีอยู่/)
  assert.match(bnplJs, /function money\(n\) \{\s*\n\s*if \(typeof moneyFmt === 'function'\) return moneyFmt\(Number\(n\) \|\| 0\)/)
  assert.match(splitJs, /S\.settings\?\.hideMoney && typeof moneyFmt === 'function'/)
  assert.match(splitJs, /fmtRaw\(result\.finalTotal\)/, 'shareable chat summary still uses real amounts')
})
