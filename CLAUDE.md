# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## UI / Design (READ BEFORE TOUCHING ANY UI)

The app uses a single, consistent visual language, "Calm Minimal" (it replaced "Calm Banking + AI Bento" in Dec 2026). Since r209 it is the default look and since r219 the only one: `applyTheme()` always sets `html.ui-v2` (the `uiV2` setting, `?uiv2=` and `App.setUIV2` were removed). The retired look's code is gone (plan and numbers: [`docs/LEGACY_CLEANUP_PLAN.md`](docs/LEGACY_CLEANUP_PLAN.md), [`docs/LEGACY_CLEANUP_RESULTS.md`](docs/LEGACY_CLEANUP_RESULTS.md)); write for Calm only and never add a branch on `ui-v2` or `isCalm*()` (`tests/legacy_ratchet.test.js` fails on it, every budget is 0). If `window.MTIcons` is missing at boot the app clears its cache and reloads once, then opens the rescue page. **[`docs/UI_DESIGN_SPEC.md`](docs/UI_DESIGN_SPEC.md) is the controlling source of truth** — read it before editing any screen, card, or style. It defines the design tokens (bound to `:root` in `style_v2.css`), the shared component library (list card + row, 2.5D icon tile, segmented control, toast, sheet, dialog, …), per-screen anatomy with code touchpoints, motion tokens, and a per-PR implementation checklist. Rules: use only tokens/components from the spec (no new colors or hardcoded hex), every change must pass light **and** dark mode and 130% text, no new emoji or native `alert`/`confirm`/`prompt`, and redesign one screen per PR (scope discipline). New UI uses the `cm-*` component classes at the end of `ui_v2.css` (the old `v2-*` classes are gone) and icons from `icons_v2.js` (`MTIcons.tile`, `MTIcons.glyph`, `MTIcons.iconFor`); see the gallery in `ui_v2_preview.html`. Emoji removal is planned in [`docs/EMOJI_ICON_MIGRATION.md`](docs/EMOJI_ICON_MIGRATION.md). The full screen-by-screen rollout plan and checklist (every page/sub-screen/sheet/form/dialog, in sequence, with bug-prevention rules) lives in [`docs/UI_REDESIGN_PLAN.md`](docs/UI_REDESIGN_PLAN.md).

## Running the App

```bash
# Serve locally (port 8765)
python3 -m http.server 8765
# Then open http://localhost:8765/index.html
```

The app is a static GitHub Pages site: no bundler, no npm. The one generated file is `app_v2.js`: **edit `src/app/*.js`, never `app_v2.js`**, then run `node scripts/build-app.js` and commit both (`tests/app_parts.test.js` fails when they differ).

## Running Tests

```bash
# Run all tests
node --test tests/*.test.js

# Run a single test file
node --test tests/credit_card_cycles.test.js
```

The Supabase Edge Function tests run with `deno test --allow-all supabase/functions`, and the database tests with `supabase db start && supabase test db`. CI runs all three (`.github/workflows/test.yml`).

Tests use Node.js built-in `node:test` + `node:assert/strict`. No Jest, no Vitest. Tests are static analysis checks (regex over source strings) or unit tests against pure JS modules — they do NOT require a browser or server.

## Bumping Script Versions

`release_manifest.js` is the single release contract for the app and Service Worker. Change its `version`, then run `node scripts/update-release-version.js` to update local JS/CSS cache keys in both production and demo HTML. Add new production dependencies to `coreAssets` so offline startup remains complete. The Service Worker keeps one cache per release and serves core files only from it, so an edited file reaches installed apps only as part of a new release. `build` stays `''` in the repository; `scripts/build-site.js` stamps it with a hash of the published files.

## Deploying

A push to `main` deploys. `.github/workflows/deploy.yml` runs the full test suite first (a failing test stops the deploy) and then publishes only `_site/`, built by `node scripts/build-site.js` from the release manifest plus `assets/`, `demo/`, `vendor/` and a short list of extra files. A new runtime file that is not in `coreAssets` or `deferredAssets` must be added to `EXTRA_FILES` there, or it will be missing on the live site.

If cache issues occur during dev, run this in the browser console:
```js
const regs = await navigator.serviceWorker.getRegistrations()
for (const r of regs) await r.unregister()
const keys = await caches.keys()
await Promise.all(keys.map(k => caches.delete(k)))
window.location.reload(true)
```

---

## Architecture

### Global State: `S`

`S` is a single mutable state object defined near the top of `app_v2.js` (`let S = {`). Everything lives here: `S.wallets`, `S.transactions`, `S.bnplPlans`, `S.categories`, `S.settings`, etc.

`persist()` (`function persist(`) calls `Storage.saveAll(S)` — it guards against saves before storage is hydrated (`MT_STORAGE_HYDRATED` flag set after `Storage.init()`).

### Storage Layer (`storage_v2.js`)

`Storage.init()` hydrates state collections from the `COLLECTIONS` schema. `Storage.saveAll(state)` serialises state collections, skips unchanged localStorage payloads, verifies the saved state, and restores the previous snapshot on failure. Serialization still runs for every state collection; no persistent dirty-cache is used.

To add a collection, add its descriptor (`key`, `state`, `defaultValue`, and optional backup policy) to `COLLECTIONS`. Keys, backup inclusion/defaults, hydration, save, and reset derive from that schema. Collections with `state:false` own their in-memory model and use the Storage collection interface. Preserve backward-compatible defaults and add backup round-trip coverage for new financial data.

### `app_v2.js` Structure

`app_v2.js` is the 46 files of `src/app/` joined in name order by `scripts/build-app.js` (the number is the load order). `node scripts/build-app.js --locate <line>` turns a line of `app_v2.js`, for example from a stack trace, into the part and its line. It is served as one file because the app starts in the middle of it (`04_bootstrap.js`) and must not draw before the last part has run; do not turn the parts into separate `<script>` tags.

The file is ~27,800 lines of vanilla JS organised as sequential IIFE blocks separated by `/* === ... === */` banners. Each block monkey-patches or extends `window.App`. **There is no module system** — everything is global.

Line numbers move with every release, so find a section by name (`grep -rn ... src/app`):

| Section | Search for |
|---|---|
| State, `persist()`, theme, toast, nav | `let S = {`, `function persist(` |
| Add/edit transaction | `App.openAddTx = `, `App.saveTx = ` (the last definition wins) |
| Ledger engine | `App._ledgerFlows = `, `App.recalculateWalletBalances` |
| Wallet form | `App.openWalletForm = `, `App.saveWallet` |
| Wallet list | `App.renderWallets = ` (the last definition wins) |
| Home | `function renderDashboardCalm` |

### Balance / Ledger System

`App._ledgerFlows()` is the **source of truth** for wallet balances. It scans all transactions and accumulates `{ cash: { walletId: amount }, units: { walletId: units } }`. `recalculateWalletBalances` calls this and sets `wallet.balance = wallet.openingBalance + cashFlow`.

**Critical**: `App._computeWalletFlows` immediately delegates to `App._ledgerFlows` — they are NOT the same function. Always add new tx type handling to `App._ledgerFlows`.

`MTLedger.compute()` receives `S.transactions`, `S.wallets`, and `S.loans` directly, including BNPL payments and Loan repayments. Satellite modules must not wrap `_ledgerFlows` to add those flows again. One reconciliation shares the same ephemeral flows with baseline initialization; future reconciliations recompute them for date changes and edits.

`persist(reason)` owns reconciliation/snapshots through State Commit. Loan changes call it once. Transaction list extensions and Transaction save feedback use named `MTScreenHooks` adapters. Save hooks must require `context.result === true` before success effects. `App.saveTx()` returns a boolean and retains the duplicate-confirmation guard. Transaction BNPL plan creation defers persistence to the enclosing commit; standalone plan creation still saves by default.

### Satellite Modules

Loaded after `app_v2.js` via `<script defer>`, each follows the IIFE pattern and exposes a `window.*` global:

| File | Global | Pattern |
|------|--------|---------|
| `loans_v2.js` | `window.LoanStore` | IIFE, commits Loan state through `persist()` |
| `bnpl.js` | `window.BNPL` | IIFE, exposes `{ store, calc, ui }` |
| `split_bill.js` | — | IIFE, adds `App.*` methods |
| `credit_card_cycles.js` | — | IIFE, adds CC cycle logic |
| `crypto_vault.js` | — | IIFE, adds crypto portfolio |
| `calculations.js` | `window.Calc` | Plain object, `module.exports` for tests |

All satellite modules check `typeof App !== 'undefined'` and `typeof S !== 'undefined'` before accessing state. **Guard new wallet/tx type handling with `typeof BNPL !== 'undefined'`** etc.

### Adding a New Wallet Type

When adding a new wallet type (e.g. `bnpl`), grep for **every** one of these and update:

```bash
grep -rn "credit.*ewallet\|type.*credit\|'credit'\|\"credit\"\|credit.*type" src/app
```

Specifically check:
1. `walletTypeLabelMap` and `walletTypeLabel` function (multiple occurrences)
2. `_selectWalletType` — hard-coded allowlist Set
3. `walletFormTypes` Set in `saveWallet`
4. `primaryWallet()` filter (exclude debt wallets)
5. `renderWallets` — filter into section group + `content.innerHTML` sections
6. `_walletGroup()` — drag-reorder group mapping
7. `getAssetBreakdown()` in `calculations.js` — liabilities vs assets
8. `_validateImportPayload` — `validTypes` Set for transactions
9. `deleteWallet` — cascade-delete associated data
10. `openCCPay` sources filter — exclude debt wallets
11. `TRANSFERABLE_WALLET_TYPES` — only if wallet should be transferable

### Adding a New Transaction Type

When adding a new tx type (e.g. `bnpl_payment`), check all of these:

1. `App._ledgerFlows` — `addCash` logic
2. `App._txTypeLabel` (the type-label map) and display branches (search `bnpl_payment` to find them)
3. `txAmountStr` / `txVisual` — display formatting and icon
4. `_validateImportPayload` `validTypes` Set — **import will silently drop unknown types**
5. `hideMoney` display branch — bidirectional `↔` pattern
6. CSV export (`App.exportCSV`) — amount sign rule; the `type` column exports the raw type

### Wallet Colors

Wallets are Calm list rows (`cm-row wallet-row`), not colored cards; the old `.wallet-card-colored` gradient card is gone. A wallet's color only tints its dot (`MTIcons.tile(key, { dot: color })`, `.cm-dot`, `.wallet-split-bar`), set as a CSS variable in an inline style, never as an inline `background:`:
```html
style="--wallet-color:#EE4D2D"
```

### `openWalletDetail` vs `openCCDetail`

- `openCCDetail` — credit cards only, shows statement/cycle/benefits
- `openWalletDetail` — all other wallets, shows transaction list
- BNPL wallets currently fall into `openWalletDetail` — no BNPL-specific detail screen exists yet

### Tabs, plan and settings

The tab bar is หน้าหลัก · รายการ · กระเป๋า · วางแผน · รายงาน. Route `plan` is `App.renderPlan`; route `more` is the settings page (`App.renderMore`), opened from the avatar (`App._avatarSlot()`) and not in the tab bar. Rows live in `App._moreCardSections` (shown in กระเป๋า), `_morePlanSections` (plan tab), `_moreInsightSections` (รายงาน › สุขภาพ) and `_moreSettingsSections`; the settings search covers all four. Report views belong to the groups in `RPT_GROUPS`; a view that is not first in its group is a detail with its own Back layer.

### Demo vs Production

`App.openDemoApp()` navigates to `/demo/index.html` which loads different script versions. When testing changes to `index.html`, navigate directly to `http://localhost:8765/index.html`.
