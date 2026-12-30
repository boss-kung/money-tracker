/* Single release contract shared by the app shell, service worker, and tests. */
;(function (root, factory) {
  const manifest = factory()
  if (typeof module !== 'undefined' && module.exports) module.exports = manifest
  if (root) root.MT_RELEASE = manifest
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'
  const version = '2026.12.30-calm-r269'
  // Filled with a hash of the published files by scripts/build-site.js, so a
  // deploy that forgot to change the version still reaches installed apps.
  const build = ''
  const coreAssets = Object.freeze([
    './',
    './index.html',
    './rescue.html',
    './release_manifest.js',
    './feature_loader.js',
    './style_v2.css',
    './ui_v2.css',
    './app_v2.js',
    './safe_render.js',
    './state_commit.js',
    './tombstones.js',
    './ledger.js',
    './balance_reconcile_core.js',
    './screen_hooks.js',
    './derived_runtime.js',
    './gold_market.js',
    './storage_v2.js',
    './app_lock.js',
    './calculations.js',
    './icons_v2.js',
    './motion_v2.js',
    './toast_v2.js',
    './sounds_v2.js',
    './sample-data_v2.js',
    './ai_insights.js',
    './finance_intelligence.js',
    './ask_my_money_core.js',
    './notification_config.js',
    './notifications_v2.js',
    './notification_snapshot.js',
    './notification_sync.js',
    './notification_device_lifecycle.js',
    './onboarding.js',
    './statement_import_core.js',
    './statement_import.js',
    './loans_v2.js',
    './auth_sync.js',
    './credit_card_cycles.js',
    './upcoming_obligations.js',
    './crypto_vault.js',
    './bnpl.js',
    './split_bill.js',
    './quick_capture.js',
    './shortcut_capture_core.js',
    './shortcut_capture.js',
    './shortcut_profile_core.js',
    './shortcut_profiles.js',
    './thai_bank_holidays.js',
    './manifest.json',
    './assets/icon.svg',
    './assets/icon-180.png',
    './assets/fonts/LINESeedSansTH_Rg.ttf',
    './assets/fonts/LINESeedSansTH_Bd.ttf',
    './assets/fonts/LINESeedSansTH_XBd.ttf',
    './assets/fonts/tabler-icons-subset.woff2',
  ])
  const deferredAssets = Object.freeze([
    './notification_snapshot.js',
    './notification_sync.js',
    './notification_device_lifecycle.js',
    './notifications_v2.js',
    './split_bill.js',
    './loans_v2.js',
    './quick_capture.js',
    './shortcut_capture_core.js',
    './shortcut_capture.js',
    './shortcut_profile_core.js',
    './shortcut_profiles.js',
    './onboarding.js',
    './statement_import_core.js',
    './statement_import.js',
  ])
  // One id per published set of files. The Service Worker keeps one cache per id.
  const id = build ? `${version}-${build}` : version
  return Object.freeze({ version, build, id, coreAssets, deferredAssets })
})
