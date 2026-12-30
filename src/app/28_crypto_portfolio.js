/* ============================================================
   Crypto Portfolio
   Centralized crypto assets, holdings, pricing, sync, portfolio UI
   ============================================================ */

/* ============================================================
   Centralized crypto portfolio
   Holdings/assets/transactions, legacy migration, wallet/report integration
   ============================================================ */
;(function() {
  const esc = MTSafeRender.escapeHtml
  const jsArg = typeof MTSafeRender !== 'undefined' && MTSafeRender.jsArg
    ? MTSafeRender.jsArg
    : value => JSON.stringify(String(value ?? ''))
  const today = () => getTODAY()
  const nowISO = () => new Date().toISOString()
  const notify = (msg, type = 'info') => { try { App.showToast?.(msg, type) || toast(msg, type) } catch (_) {} }
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const plainMoney = n => Calc.fmt(Number(n) || 0)
  const round2 = n => Math.round((Number(n) || 0) * 100) / 100
  const round8 = n => Math.round((Number(n) || 0) * 1e8) / 1e8
  const unitFmt = (n, decimals = 8) => Calc.fmtAssetUnits ? Calc.fmtAssetUnits(n, decimals) : Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: Math.min(8, Math.max(0, Number(decimals || 8))) })
  const CRYPTO_LOCATIONS = ['Binance', 'Bitkub', 'Wallet', 'Ledger', 'Other']
  // sample-data declares a top-level const, which is not a property of globalThis.
  const CRYPTO_PRESETS = typeof DEFAULT_CRYPTO_PRESETS !== 'undefined' && Array.isArray(DEFAULT_CRYPTO_PRESETS) ? DEFAULT_CRYPTO_PRESETS : (Array.isArray(globalThis.DEFAULT_CRYPTO_PRESETS) ? globalThis.DEFAULT_CRYPTO_PRESETS : [])
  const PRESET_BY_ID = Object.fromEntries(CRYPTO_PRESETS.map(p => [p.coinGeckoId, p]))
  const PRESET_BY_SYMBOL = Object.fromEntries(CRYPTO_PRESETS.map(p => [String(p.symbol || '').toUpperCase(), p]))
  const PRESET_BY_NAME = Object.fromEntries(CRYPTO_PRESETS.map(p => [String(p.name || '').trim().toLowerCase(), p]))
  S.cryptoSyncMeta ||= {}

  function walletById(id) {
    return (S.wallets || []).find(w => w.id === id) || null
  }

  function ensureCryptoState() {
    S.marketPrices ||= {}
    S.marketPrices.crypto ||= {}
    S.cryptoAssets ||= []
    S.cryptoHoldings ||= []
    S.cryptoTransactions ||= []
    S.settings ||= {}
    if (!Array.isArray(S.settings.cryptoLocations)) S.settings.cryptoLocations = [...CRYPTO_LOCATIONS]
    S.migrations ||= {}
    S.cryptoForm ||= {}
    if (typeof S.migrations.cryptoCentralizedV1 !== 'boolean') S.migrations.cryptoCentralizedV1 = false
  }

  // `archived` is the user's "hide this wallet"; hiddenFromWalletList only marks
  // old crypto wallets that moved into the portfolio.
  function visibleWallets() {
    return (S.wallets || [])
      .filter(w => !w.hiddenFromWalletList && !w.archived)
      .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999))
  }

  // Assign `order` to wallets that don't have it yet (migration)
  function _migrateWalletOrder() {
    let changed = false
    ;(S.wallets || []).forEach((w, idx) => {
      if (w.order == null) { w.order = idx * 10; changed = true }
    })
    if (changed) try { persist() } catch (_) {}
  }

  function inferCryptoPreset(source = {}) {
    const coinGeckoId = String(source.coinGeckoId || '').trim()
    if (coinGeckoId && PRESET_BY_ID[coinGeckoId]) return PRESET_BY_ID[coinGeckoId]
    const symbol = String(source.symbol || '').trim().toUpperCase()
    if (symbol && PRESET_BY_SYMBOL[symbol]) return PRESET_BY_SYMBOL[symbol]
    const name = String(source.name || '').trim().toLowerCase()
    if (name && PRESET_BY_NAME[name]) return PRESET_BY_NAME[name]
    return null
  }

  function normalizeCoinGeckoId(value = '') {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[_\s]+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
      .replace(/-+/g, '-')
  }

  const CRYPTO_SYNC_STALE_MS = 15 * 60 * 1000
  const CRYPTO_SEARCH_DEBOUNCE_MS = 380
  let cryptoSearchDebounceTimer = 0
  let cryptoSearchToken = 0
  let cryptoSyncInFlight = null
  let cryptoAutoSyncThrottleUntil = 0
  let marketSyncIdleHandle = 0
  let marketSyncIdlePromise = null
  let coinCapCache = { fetchedAt: 0, rows: [] }

  function comparableMarketData(value) {
    return JSON.stringify(value || {}, (key, item) => {
      if (key === 'updatedAt' || key === 'fetchedAt' || key === 'lastUpdatedAt') return undefined
      return item
    })
  }

  function normalizeCryptoName(value = '') {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  function buildCryptoSearchResult(source = {}, fallback = {}) {
    const coinGeckoId = normalizeCoinGeckoId(source.coinGeckoId || source.id || fallback.coinGeckoId || '')
    const symbol = String(source.symbol || fallback.symbol || '').trim().toUpperCase()
    const name = String(source.name || fallback.name || '').trim()
    const marketCapRankRaw = Number(source.marketCapRank ?? source.market_cap_rank ?? fallback.marketCapRank ?? 0)
    return {
      coinGeckoId,
      symbol,
      name,
      image: String(source.image || source.large || source.thumb || fallback.image || '').trim(),
      marketCapRank: marketCapRankRaw > 0 ? Math.round(marketCapRankRaw) : null,
      priceSource: String(source.priceSource || fallback.priceSource || (coinGeckoId ? 'CoinGecko' : '')).trim(),
      priceMode: String(source.priceMode || fallback.priceMode || (coinGeckoId ? 'auto' : 'manual')).trim(),
      sourceLabel: String(source.sourceLabel || fallback.sourceLabel || (coinGeckoId ? 'CoinGecko' : 'Custom')).trim(),
      icon: String(source.icon || fallback.icon || symbol.slice(0, 4) || '?').trim(),
      color: String(source.color || fallback.color || '#F59E0B').trim(),
      network: String(source.network || fallback.network || '').trim(),
      decimals: Number.isFinite(Number(source.decimals ?? fallback.decimals)) ? Number(source.decimals ?? fallback.decimals) : 8,
      type: String(source.type || fallback.type || (coinGeckoId ? 'coin' : 'custom')).trim(),
    }
  }

  function getSelectedCryptoFormAsset() {
    ensureCryptoState()
    const selected = S.cryptoForm?.selectedAsset
    if (selected?.coinGeckoId || selected?.symbol || selected?.name) return buildCryptoSearchResult(selected)
    const selectedId = String(S.cryptoForm?.selectedPresetId || '')
    const preset = PRESET_BY_ID[selectedId]
    return preset ? buildCryptoSearchResult(preset, { sourceLabel: 'Preset' }) : null
  }

  function collectActiveCryptoAssets() {
    ensureCryptoState()
    const assets = []
    const seenIds = new Set()
    ;(S.cryptoHoldings || []).forEach(holding => {
      const asset = App.getCryptoAsset(holding.assetId)
      const marketId = normalizeCoinGeckoId(asset?.coinGeckoId)
      if (!asset || !marketId || seenIds.has(marketId)) return
      seenIds.add(marketId)
      assets.push(asset)
    })
    ;(S.cryptoAssets || []).forEach(asset => {
      const marketId = normalizeCoinGeckoId(asset?.coinGeckoId)
      if (!marketId || asset?.active === false || seenIds.has(marketId)) return
      seenIds.add(marketId)
      assets.push(asset)
    })
    return assets
  }

  function getCryptoFxRateTHB() {
    const rate = Number(S.marketPrices?.fx?.rates?.THB || 0)
    return rate > 0 ? rate : 0
  }

  function latestCryptoSyncTime() {
    const metaTs = S.cryptoSyncMeta?.lastSuccessAt ? new Date(S.cryptoSyncMeta.lastSuccessAt).getTime() : 0
    return Math.max(metaTs || 0, latestCryptoUpdatedAt() || 0)
  }

  function cryptoPricesAreStale() {
    const latest = latestCryptoSyncTime()
    if (!latest) return true
    return (Date.now() - latest) >= CRYPTO_SYNC_STALE_MS
  }

  // Same rule as gold_market.js: a source that never answers counts as failed.
  function marketFetch(url, options = {}, timeoutMs = 8000) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    // The timer keeps running after the headers arrive, so a body that stalls is cut too.
    const deadline = new Promise((_, reject) => {
      setTimeout(() => { reject(new Error('ดึงราคาไม่ทันเวลา')); controller?.abort() }, timeoutMs)
    })
    return Promise.race([fetch(url, controller ? { ...options, signal: controller.signal } : options), deadline])
  }

  async function fetchCoinGeckoSearch(query = '') {
    const q = String(query || '').trim()
    if (!q) return []
    const url = `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`
    const res = await marketFetch(url, { cache: 'no-store' })
    if (!res.ok) throw new Error(`CoinGecko search HTTP ${res.status}`)
    const json = await res.json()
    return (json?.coins || []).slice(0, 10).map(row => buildCryptoSearchResult({
      coinGeckoId: row?.id,
      symbol: row?.symbol,
      name: row?.name,
      image: row?.large || row?.thumb || '',
      marketCapRank: row?.market_cap_rank,
      priceSource: 'CoinGecko',
      priceMode: 'auto',
      sourceLabel: 'CoinGecko',
    }))
  }

  async function fetchCoinGeckoSimplePrices(ids = []) {
    const normalizedIds = [...new Set((ids || []).map(normalizeCoinGeckoId).filter(Boolean))]
    if (!normalizedIds.length) return {}
    const params = new URLSearchParams({
      ids: normalizedIds.join(','),
      vs_currencies: 'thb,usd',
      include_24hr_change: 'true',
      include_last_updated_at: 'true',
    })
    const res = await marketFetch(`https://api.coingecko.com/api/v3/simple/price?${params.toString()}`, { cache: 'no-store' })
    if (!res.ok) throw new Error(`CoinGecko price HTTP ${res.status}`)
    const json = await res.json()
    const fetchedAt = nowISO()
    const prices = {}
    normalizedIds.forEach(id => {
      const row = json?.[id]
      if (!row || (Number(row?.thb || 0) <= 0 && Number(row?.usd || 0) <= 0)) return
      const lastUpdatedAt = Number(row?.last_updated_at || 0)
      prices[id] = {
        thb: Number(row?.thb || 0),
        usd: Number(row?.usd || 0),
        change24h: Number(row?.thb_24h_change ?? row?.usd_24h_change ?? 0),
        source: 'CoinGecko',
        fetchedAt,
        lastUpdatedAt: lastUpdatedAt > 0 ? new Date(lastUpdatedAt * 1000).toISOString() : fetchedAt,
      }
    })
    return prices
  }

  async function fetchUsdThbRate() {
    const existing = getCryptoFxRateTHB()
    if (existing > 0) return existing
    const res = await marketFetch('https://api.frankfurter.dev/v1/latest?base=USD&symbols=THB', { cache: 'no-store' })
    if (!res.ok) throw new Error(`FX HTTP ${res.status}`)
    const json = await res.json()
    const rate = Number(json?.rates?.THB || 0)
    if (rate > 0) {
      S.marketPrices ||= {}
      S.marketPrices.fx = json
      return rate
    }
    throw new Error('ไม่พบอัตรา USD/THB')
  }

  async function fetchCoinCapRows() {
    const now = Date.now()
    if (coinCapCache.rows.length && (now - Number(coinCapCache.fetchedAt || 0)) < 10 * 60 * 1000) {
      return coinCapCache.rows
    }
    const res = await marketFetch('https://api.coincap.io/v2/assets?limit=2000', { cache: 'no-store' })
    if (!res.ok) throw new Error(`CoinCap HTTP ${res.status}`)
    const json = await res.json()
    const rows = Array.isArray(json?.data) ? json.data : []
    coinCapCache = { fetchedAt: now, rows }
    return rows
  }

  function matchCoinCapAsset(asset, rows = []) {
    const targetSymbol = String(asset?.symbol || '').trim().toUpperCase()
    const targetName = normalizeCryptoName(asset?.name || '')
    if (!targetSymbol && !targetName) return null
    const exactSymbol = rows.filter(row => String(row?.symbol || '').trim().toUpperCase() === targetSymbol)
    if (exactSymbol.length === 1) return exactSymbol[0]
    const exactName = exactSymbol.find(row => normalizeCryptoName(row?.name || '') === targetName)
    if (exactName) return exactName
    const symbolAndName = rows.find(row => String(row?.symbol || '').trim().toUpperCase() === targetSymbol && normalizeCryptoName(row?.name || '') === targetName)
    if (symbolAndName) return symbolAndName
    return null
  }

  async function fetchCoinCapFallbackPrices(assets = []) {
    const pendingAssets = (assets || []).filter(asset => normalizeCoinGeckoId(asset?.coinGeckoId))
    if (!pendingAssets.length) return { prices: {}, syncedIds: [], failedIds: [] }
    const usdThb = await fetchUsdThbRate()
    if (!(usdThb > 0)) throw new Error('ไม่พบอัตราแลกเปลี่ยน USD/THB')
    const rows = await fetchCoinCapRows()
    const fetchedAt = nowISO()
    const prices = {}
    const syncedIds = []
    const failedIds = []
    pendingAssets.forEach(asset => {
      const marketId = normalizeCoinGeckoId(asset?.coinGeckoId)
      const match = matchCoinCapAsset(asset, rows)
      const usd = Number(match?.priceUsd || 0)
      if (!marketId || !match || !(usd > 0)) {
        if (marketId) failedIds.push(marketId)
        return
      }
      prices[marketId] = {
        thb: Number((usd * usdThb).toFixed(8)),
        usd,
        source: 'CoinCap',
        fetchedAt,
        lastUpdatedAt: fetchedAt,
      }
      syncedIds.push(marketId)
    })
    return { prices, syncedIds, failedIds }
  }

  function applyCryptoPriceRows(priceRows = {}) {
    ensureCryptoState()
    S.marketPrices ||= {}
    S.marketPrices.crypto ||= {}
    Object.entries(priceRows || {}).forEach(([id, row]) => {
      if (!id || typeof row !== 'object') return
      S.marketPrices.crypto[id] = {
        ...(S.marketPrices.crypto[id] || {}),
        ...row,
      }
    })
    S.marketPrices.updatedAt = nowISO()
  }

  function updateCryptoSyncMeta({
    attemptAt,
    successAt = '',
    errorAt = '',
    errorMessage = '',
    source = '',
    syncedIds = [],
    failedIds = [],
  } = {}) {
    ensureCryptoState()
    S.cryptoSyncMeta = {
      ...(S.cryptoSyncMeta || {}),
      lastAttemptAt: attemptAt || nowISO(),
      lastSuccessAt: successAt || S.cryptoSyncMeta?.lastSuccessAt || '',
      lastErrorAt: errorAt || '',
      lastErrorMessage: errorMessage || '',
      source: source || '',
      syncedIds: [...new Set((syncedIds || []).filter(Boolean))],
      failedIds: [...new Set((failedIds || []).filter(Boolean))],
    }
  }

  function searchCryptoPresets(query = '') {
    const q = String(query || '').trim().toLowerCase()
    const qNorm = normalizeCoinGeckoId(query)
    return CRYPTO_PRESETS
      .map(p => {
        const hay = [
          String(p.symbol || '').toLowerCase(),
          String(p.name || '').toLowerCase(),
          String(p.coinGeckoId || '').toLowerCase(),
          String(p.network || '').toLowerCase(),
        ]
        const score = !q ? 1
          : hay.some(v => v === q || normalizeCoinGeckoId(v) === qNorm) ? 100
          : hay.some(v => v.startsWith(q) || normalizeCoinGeckoId(v).startsWith(qNorm)) ? 60
          : hay.some(v => v.includes(q) || normalizeCoinGeckoId(v).includes(qNorm)) ? 30
          : 0
        return { preset: p, score }
      })
      .filter(row => row.score > 0)
      .sort((a, b) => b.score - a.score || String(a.preset.symbol).localeCompare(String(b.preset.symbol)))
      .slice(0, 12)
  }

  function latestCryptoUpdatedAt() {
    return Object.values(S.marketPrices?.crypto || {})
      .map(row => row?.fetchedAt ? new Date(row.fetchedAt).getTime() : 0)
      .filter(Boolean)
      .sort((a, b) => b - a)[0] || 0
  }

  function getCryptoLocationOptions(current = '') {
    ensureCryptoState()
    const holdingLocations = (S.cryptoHoldings || []).map(h => String(h.location || '').trim()).filter(Boolean)
    return [...new Set([...(S.settings?.cryptoLocations || []), ...holdingLocations, String(current || '').trim()].filter(Boolean))]
  }

  // A crypto trade moves cash through the Ledger (MTLedger.compute reads
  // cryptoTransactions with cashLedger:true), never by editing a wallet's
  // openingBalance: that broke wallets whose opening balance was 0 and hid
  // the cash movement from the wallet's history.
  function isCryptoCashWallet(wallet) {
    return !!wallet && !['credit','gold','crypto','fcd'].includes(wallet.type)
  }

  function syncCryptoAssetActiveFlags() {
    const referencedIds = new Set((S.cryptoHoldings || []).map(h => h.assetId))
    ;(S.cryptoAssets || []).forEach(asset => { asset.active = referencedIds.has(asset.id) })
  }

  function migrateLegacyCryptoWallets() {
    ensureCryptoState()
    if (S.migrations.cryptoCentralizedV1 === true) {
      ;(S.wallets || []).filter(w => w.type === 'crypto' && w.legacyMigratedToCryptoPortfolio).forEach(w => {
        w.hiddenFromWalletList = true
        w.excludeFromNetWorth = true
      })
      return false
    }
    const legacyWallets = (S.wallets || []).filter(w => w.type === 'crypto')
    let changed = false
    legacyWallets.forEach(wallet => {
      const preset = inferCryptoPreset(wallet) || {}
      const assetKey = preset.coinGeckoId || wallet.coinGeckoId || `legacy-${String(wallet.symbol || wallet.name || wallet.id).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
      let asset = (S.cryptoAssets || []).find(a => (a.coinGeckoId && a.coinGeckoId === assetKey) || a.id === assetKey)
      if (!asset) {
        asset = {
          id: Calc.genId(),
          symbol: String(wallet.symbol || preset.symbol || wallet.name || 'CUSTOM').trim().toUpperCase(),
          name: wallet.name || preset.name || String(wallet.symbol || 'Custom Coin').trim(),
          coinGeckoId: preset.coinGeckoId || wallet.coinGeckoId || (String(assetKey).startsWith('legacy-') ? '' : assetKey),
          type: preset.type || 'custom',
          network: preset.network || '',
          contractAddress: wallet.contractAddress || '',
          decimals: Number.isFinite(Number(wallet.decimals)) ? Number(wallet.decimals) : Number(preset.decimals || 8),
          icon: wallet.icon || preset.icon || String(wallet.symbol || 'C').slice(0, 4).toUpperCase(),
          color: wallet.color || preset.color || '#F59E0B',
          active: true,
        }
        S.cryptoAssets.push(asset)
        changed = true
      }
      if (!(S.cryptoHoldings || []).some(h => h.legacyWalletId === wallet.id)) {
        const walletUnits = Number(wallet.units || 0)
        const inferredUnits = walletUnits > 0 ? walletUnits : ((Number(wallet.manualPrice || 0) > 0 && Number(wallet.balance || 0) > 0) ? Number(wallet.balance || 0) / Number(wallet.manualPrice || 1) : 0)
        const units = round8(inferredUnits)
        const manualPrice = round8(Number(wallet.manualPrice || ((units > 0 && Number(wallet.balance || 0) > 0) ? Number(wallet.balance || 0) / units : 0) || 0))
        S.cryptoHoldings.push({
          id: Calc.genId(),
          assetId: asset.id,
          units,
          averageCostTHB: manualPrice,
          manualPriceTHB: manualPrice,
          location: wallet.name || 'Wallet',
          note: `Migrated from legacy wallet ${wallet.name || wallet.id}`,
          legacyWalletId: wallet.id,
          createdAt: wallet.createdAt || nowISO(),
          updatedAt: nowISO(),
        })
        changed = true
      }
      wallet.hiddenFromWalletList = true
      wallet.excludeFromNetWorth = true
      wallet.legacyMigratedToCryptoPortfolio = true
      wallet.units = 0
      wallet.openingUnits = 0
      wallet.balance = 0
      changed = true
    })
    syncCryptoAssetActiveFlags()
    S.migrations.cryptoCentralizedV1 = true
    return changed
  }
  App.ensureCryptoState = ensureCryptoState
  App.migrateLegacyCryptoWallets = migrateLegacyCryptoWallets

  App.getCryptoAsset = function(assetId) {
    ensureCryptoState()
    return (S.cryptoAssets || []).find(a => a.id === assetId) || null
  }

  App.getCryptoAssetByCoinGeckoId = function(coinGeckoId) {
    ensureCryptoState()
    const normalized = normalizeCoinGeckoId(coinGeckoId)
    return (S.cryptoAssets || []).find(a => normalizeCoinGeckoId(a.coinGeckoId) === normalized) || null
  }

  const cryptoPriceTHBFmt = n => {
  const value = Number(n || 0)
  if (!Number.isFinite(value)) return '0.00'
  if (value >= 1000) return value.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (value >= 1) return value.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
  return value.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
}

  App.getCryptoPriceTHB = function(assetOrHolding) {
    ensureCryptoState()
    const holding = assetOrHolding?.assetId ? assetOrHolding : null
    const asset = holding ? App.getCryptoAsset(holding.assetId) : assetOrHolding
    const marketId = normalizeCoinGeckoId(asset?.coinGeckoId)
    const live = marketId ? Number(S.marketPrices?.crypto?.[marketId]?.thb || 0) : 0
    if (live > 0) return Number(live.toFixed(8))
    const manual = Number(holding?.manualPriceTHB || assetOrHolding?.manualPriceTHB || 0)
    if (manual > 0) return manual
    return 0
  }

  App.getCryptoHoldingValueTHB = function(holding) {
    return round2(Number(holding?.units || 0) * Number(App.getCryptoPriceTHB(holding) || 0))
  }

  App.getCryptoHoldingCostTHB = function(holding) {
    return round2(Number(holding?.units || 0) * Number(holding?.averageCostTHB || 0))
  }

  App.getCryptoHoldingUnrealizedPLTHB = function(holding) {
    return round2(App.getCryptoHoldingValueTHB(holding) - App.getCryptoHoldingCostTHB(holding))
  }

  App.getCryptoPortfolioSummary = function() {
    ensureCryptoState()
    const holdings = (S.cryptoHoldings || []).filter(h => Number(h.units || 0) >= 0)
    const totalValueTHB = round2(holdings.reduce((sum, h) => sum + App.getCryptoHoldingValueTHB(h), 0))
    const totalCostTHB = round2(holdings.reduce((sum, h) => sum + App.getCryptoHoldingCostTHB(h), 0))
    const totalUnrealizedPLTHB = round2(totalValueTHB - totalCostTHB)
    const updatedAt = latestCryptoUpdatedAt()
    return {
      holdings,
      totalValueTHB,
      totalCostTHB,
      totalUnrealizedPLTHB,
      lastUpdatedAt: updatedAt ? new Date(updatedAt).toISOString() : '',
    }
  }

  // The first Wallet reconciliation runs before this feature block is loaded.
  // Refresh today's snapshot now that Crypto valuation is available.
  App.recordNetWorthSnapshot?.()

  function getCryptoPortfolioSortKey() {
    return String(S.settings?.cryptoPortfolioSort || 'value_desc')
  }

  function compareHoldingsBySort(a, b, sortKey = getCryptoPortfolioSortKey()) {
    const assetA = App.getCryptoAsset(a.assetId) || {}
    const assetB = App.getCryptoAsset(b.assetId) || {}
    if (sortKey === 'pl_desc') return App.getCryptoHoldingUnrealizedPLTHB(b) - App.getCryptoHoldingUnrealizedPLTHB(a)
    if (sortKey === 'units_desc') return Number(b.units || 0) - Number(a.units || 0)
    if (sortKey === 'symbol_asc') return String(assetA.symbol || '').localeCompare(String(assetB.symbol || ''))
    if (sortKey === 'location_asc') return String(a.location || '').localeCompare(String(b.location || '')) || String(assetA.symbol || '').localeCompare(String(assetB.symbol || ''))
    return App.getCryptoHoldingValueTHB(b) - App.getCryptoHoldingValueTHB(a)
  }

  function buildCryptoHoldingGroups(holdings = [], sortKey = getCryptoPortfolioSortKey()) {
    const groups = {}
    holdings.forEach(holding => {
      const key = String(holding.location || 'ไม่ระบุ Wallet').trim() || 'ไม่ระบุ Wallet'
      ;(groups[key] ||= []).push(holding)
    })
    return Object.entries(groups)
      .map(([location, rows]) => ({ location, rows: rows.slice().sort((a, b) => compareHoldingsBySort(a, b, sortKey)) }))
      .sort((a, b) => {
        if (sortKey === 'location_asc') return a.location.localeCompare(b.location)
        const aValue = a.rows.reduce((sum, row) => sum + App.getCryptoHoldingValueTHB(row), 0)
        const bValue = b.rows.reduce((sum, row) => sum + App.getCryptoHoldingValueTHB(row), 0)
        return bValue - aValue
      })
  }

  App.setCryptoPortfolioSort = function(sortKey) {
    S.settings ||= {}
    S.settings.cryptoPortfolioSort = String(sortKey || 'value_desc')
    persist()
    App.openCryptoPortfolioDetail()
  }

  async function syncCryptoPrices({ silent = false } = {}) {
    ensureCryptoState()
    if (cryptoSyncInFlight) return cryptoSyncInFlight
    cryptoSyncInFlight = (async () => {
      const attemptAt = nowISO()
      const marketBefore = comparableMarketData(S.marketPrices)
      const activeAssets = collectActiveCryptoAssets()
      const activeIds = [...new Set(activeAssets.map(asset => normalizeCoinGeckoId(asset?.coinGeckoId)).filter(Boolean))]
      if (!activeIds.length) {
        updateCryptoSyncMeta({
          attemptAt,
          source: 'Manual',
          syncedIds: [],
          failedIds: [],
          errorAt: '',
          errorMessage: '',
        })
        if (!silent) notify('ยังไม่มีเหรียญที่ sync ราคาอัตโนมัติได้ ใช้ราคาสำรองแทน', 'warn')
        return { syncedIds: [], failedIds: [], usedFallback: false, changed: false }
      }
      if (navigator.onLine === false) {
        updateCryptoSyncMeta({
          attemptAt,
          source: 'Offline',
          syncedIds: [],
          failedIds: activeIds,
          errorAt: nowISO(),
          errorMessage: 'offline',
        })
        if (!silent) notify('ออฟไลน์อยู่ ใช้ราคาเดิมหรือราคาสำรองแทน', 'warn')
        return { syncedIds: [], failedIds: activeIds, usedFallback: false, offline: true, changed: false }
      }

      const geckoSources = {}
      let syncedIds = []
      let geckoError = null
      try {
        Object.assign(geckoSources, await fetchCoinGeckoSimplePrices(activeIds))
        syncedIds = Object.keys(geckoSources)
      } catch (err) {
        geckoError = err
      }

      const missingIds = activeIds.filter(id => !syncedIds.includes(id))
      const fallbackAssets = activeAssets.filter(asset => missingIds.includes(normalizeCoinGeckoId(asset?.coinGeckoId)))
      let fallbackPrices = {}
      let fallbackSyncedIds = []
      let fallbackError = null
      if (missingIds.length) {
        try {
          const fallback = await fetchCoinCapFallbackPrices(fallbackAssets)
          fallbackPrices = fallback.prices || {}
          fallbackSyncedIds = [...new Set(fallback.syncedIds || [])]
        } catch (err) {
          fallbackError = err
        }
      }

      const mergedPrices = { ...geckoSources, ...fallbackPrices }
      const finalSyncedIds = [...new Set(Object.keys(mergedPrices))]
      const finalFailedIds = activeIds.filter(id => !finalSyncedIds.includes(id))
      if (finalSyncedIds.length) applyCryptoPriceRows(mergedPrices)
      const sourceLabel = fallbackSyncedIds.length ? (syncedIds.length ? 'CoinGecko+CoinCap' : 'CoinCap') : 'CoinGecko'
      const errorMessage = geckoError
        ? String(geckoError?.message || geckoError || 'sync failed')
        : fallbackError
          ? String(fallbackError?.message || fallbackError || 'fallback failed')
          : finalFailedIds.length
            ? `Sync ไม่ครบ ${finalFailedIds.length} เหรียญ`
            : ''
      updateCryptoSyncMeta({
        attemptAt,
        successAt: finalSyncedIds.length ? nowISO() : '',
        errorAt: errorMessage ? nowISO() : '',
        errorMessage,
        source: sourceLabel,
        syncedIds: finalSyncedIds,
        failedIds: finalFailedIds,
      })
      const cryptoSubScreenOpen = document.getElementById('sub-screen')?.classList.contains('open')
        && (!!document.querySelector('#sub-screen .crypto-calm') || (document.querySelector('#sub-screen .sub-header h2')?.textContent || '').includes('Crypto Portfolio'))
      const marketDataChanged = finalSyncedIds.length > 0 && comparableMarketData(S.marketPrices) !== marketBefore
      if (cryptoSubScreenOpen && marketDataChanged) App.openCryptoPortfolioDetail()

      if (!silent) {
        if (finalSyncedIds.length && !finalFailedIds.length) {
          notify('อัปเดตราคา Crypto แล้ว', 'success')
        } else if (finalSyncedIds.length) {
          notify('Sync ราคา Crypto ได้บางส่วน บางเหรียญใช้ราคาสำรองเดิม', 'warn')
        } else {
          notify('Sync ราคา Crypto ไม่สำเร็จ ใช้ราคาสำรองแทน', 'error')
        }
      }
      return { syncedIds: finalSyncedIds, failedIds: finalFailedIds, usedFallback: fallbackSyncedIds.length > 0, changed: marketDataChanged }
    })()
    try {
      return await cryptoSyncInFlight
    } finally {
      cryptoSyncInFlight = null
    }
  }

  App.maybeAutoSyncCryptoPrices = function(reason = 'auto') {
    ensureCryptoState()
    if (cryptoSyncInFlight) return cryptoSyncInFlight
    const now = Date.now()
    if (now < cryptoAutoSyncThrottleUntil) return Promise.resolve(null)
    cryptoAutoSyncThrottleUntil = now + 60 * 1000
    if (!cryptoPricesAreStale()) return Promise.resolve(null)
    return syncMarketSuite({ cryptoOnly: true, silent: true, reason })
  }

  async function syncMarketSuite({ cryptoOnly = false, silent = false } = {}) {
    ensureCryptoState()
    if (navigator.onLine === false) {
      if (!silent) notify('ออฟไลน์อยู่ ใช้ราคาเดิมหรือราคาสำรองแทน', 'warn')
      return { syncedIds: [], failedIds: [], offline: true }
    }
    const marketBefore = comparableMarketData(S.marketPrices)
    const next = { ...(S.marketPrices || {}), crypto: { ...(S.marketPrices?.crypto || {}) } }
    let fxOk = false
    let goldOk = false
    const cryptoResult = await syncCryptoPrices({ silent: true })
    let cryptoOk = !!cryptoResult?.syncedIds?.length

    if (!cryptoOnly) {
      try {
        const res = await marketFetch('https://api.frankfurter.dev/v1/latest?base=USD&symbols=THB,EUR,JPY,GBP,CNY,SGD,HKD,AUD,NZD,CAD,CHF', { cache: 'no-store' })
        if (res.ok) { next.fx = await res.json(); fxOk = true }
      } catch (_) {}
      try {
        const gold = await App._fetchThaiGoldViaSource?.()
        if (gold?.jewelryBuy) { next.thaiGold = gold; next.auroraGold = gold; goldOk = true }
      } catch (_) {}
    }

    next.crypto = { ...(S.marketPrices?.crypto || {}), ...(next.crypto || {}) }
    const marketDataChanged = comparableMarketData(next) !== marketBefore
    if (!marketDataChanged) return { syncedIds: cryptoResult?.syncedIds || [], failedIds: cryptoResult?.failedIds || [], changed: false, ok: cryptoOk || fxOk || goldOk }
    next.updatedAt = nowISO()
    S.marketPrices = next
    persist('market-sync', { dirtyKeys: ['marketPrices', 'cryptoSyncMeta'] })
    App.requestRender?.('market-sync')

    if (cryptoOnly) {
      if (!silent) {
        if (cryptoOk && !(cryptoResult?.failedIds || []).length) notify('Sync ราคา Crypto สำเร็จ', 'success')
        else if (cryptoOk) notify('Sync ราคา Crypto ได้บางส่วน บางเหรียญใช้ราคาสำรองเดิม', 'warn')
        else notify('Sync ราคา Crypto ไม่สำเร็จ ใช้ราคาสำรองแทน', 'warn')
      }
      return { syncedIds: cryptoResult?.syncedIds || [], failedIds: cryptoResult?.failedIds || [], changed: true }
    }

    if (!silent) {
      if (cryptoOk || fxOk || goldOk) notify(goldOk ? 'Sync ราคาทอง, Crypto และ FX สำเร็จ' : 'อัปเดตราคาแล้ว', 'success')
      else notify('Sync ราคาไม่ได้ ใช้ราคาสำรองแทน', 'error')
    }
    return { syncedIds: cryptoResult?.syncedIds || [], failedIds: cryptoResult?.failedIds || [], changed: true, ok: cryptoOk || fxOk || goldOk }
  }

  App.refreshCryptoPrices = function() {
    const shouldReopen = document.getElementById('sub-screen')?.classList.contains('open')
      && (!!document.querySelector('#sub-screen .crypto-calm') || (document.querySelector('#sub-screen .sub-header h2')?.textContent || '').includes('Crypto Portfolio'))
    return syncMarketSuite({ cryptoOnly: true }).then(result => {
      if (shouldReopen) App.openCryptoPortfolioDetail()
      return result
    })
  }

  App.refreshMarketPrices = function({ silent = false } = {}) {
    return syncMarketSuite({ cryptoOnly: false, silent })
  }

  const MARKET_AUTO_SYNC_STALE_MS = 15 * 60 * 1000

  App.scheduleIdleMarketSync = function(reason = 'auto') {
    if (marketSyncIdlePromise) return marketSyncIdlePromise
    marketSyncIdlePromise = new Promise(resolve => {
      const run = () => {
        marketSyncIdleHandle = 0
        syncMarketSuite({ cryptoOnly: false, silent: true, reason })
          .catch(() => null)
          .then(resolve)
          .finally(() => { marketSyncIdlePromise = null })
      }
      if (typeof window.requestIdleCallback === 'function') {
        marketSyncIdleHandle = window.requestIdleCallback(run, { timeout: 1800 })
      } else {
        marketSyncIdleHandle = window.setTimeout(run, 0)
      }
    })
    return marketSyncIdlePromise
  }

  App._autoSyncMarketIfStale = function() {
    if (navigator.onLine === false) return
    const updatedAt = S.marketPrices?.updatedAt
    const age = updatedAt ? Date.now() - new Date(updatedAt).getTime() : Infinity
    if (age < MARKET_AUTO_SYNC_STALE_MS) return
    return App.scheduleIdleMarketSync('stale-market')
  }

  App.openCryptoHoldingForm = function(holdingId = '') {
    ensureCryptoState()
    const holding = (S.cryptoHoldings || []).find(h => h.id === holdingId) || null
    const asset = holding ? App.getCryptoAsset(holding.assetId) : null
    const preset = inferCryptoPreset(asset || {}) || null
    const selectedCoinGeckoId = preset?.coinGeckoId || ''
    const locationValue = holding?.location || 'Wallet'
    const locationOptions = getCryptoLocationOptions(locationValue)
    const customCoinGeckoId = asset?.coinGeckoId && !preset ? asset.coinGeckoId : ''
    const customMode = !preset && !!asset
    const selectedAsset = buildCryptoSearchResult(asset || preset || {}, preset ? { sourceLabel: 'Preset' } : {})
    S.cryptoForm = {
      mode: customMode ? 'custom' : 'preset',
      query: preset ? `${preset.symbol} ${preset.name}` : '',
      selectedPresetId: selectedCoinGeckoId,
      selectedAsset: selectedCoinGeckoId ? selectedAsset : null,
      holdingId,
      searchResults: [],
      searchLoading: false,
      searchError: '',
    }
    return openCryptoHoldingFormCalm(holdingId, holding, asset, preset, customMode, locationValue, locationOptions, customCoinGeckoId, selectedCoinGeckoId)
  }

  App._bindCryptoSearchInput = function() {
    const queryInput = document.getElementById('crypto-search-query')
    if (!queryInput || queryInput.dataset.bound === '1') return
    queryInput.dataset.bound = '1'
    queryInput.addEventListener('focus', () => App._queueCryptoSearch(true))
  }

  App._refreshCryptoLocationControls = function() {
    ensureCryptoState()
    const input = document.getElementById('crypto-location')
    const datalist = document.getElementById('crypto-location-list')
    const chipRow = document.getElementById('crypto-location-chip-row')
    const deleteBtn = document.getElementById('crypto-location-delete-btn')
    const current = String(input?.value || '').trim()
    const locations = getCryptoLocationOptions(current)
    if (datalist) datalist.innerHTML = locations.map(loc => `<option value="${esc(loc)}">`).join('')
    if (chipRow) chipRow.innerHTML = locations.map(loc => `<button type="button" class="cm-chip" aria-pressed="${loc === current}" onclick="App._setCryptoLocation(${jsArg(loc)})">${esc(loc)}</button>`).join('')

    if (deleteBtn) deleteBtn.style.display = current && (S.settings?.cryptoLocations || []).includes(current) ? '' : 'none'
  }

  App._setCryptoLocation = function(location) {
    const input = document.getElementById('crypto-location')
    if (!input) return
    input.value = String(location || '').trim()
    App._refreshCryptoLocationControls()
  }

  App.saveCryptoLocationOption = function() {
    ensureCryptoState()
    const input = document.getElementById('crypto-location')
    const location = String(input?.value || '').trim()
    if (!location) { notify('กรุณาระบุ location ก่อน', 'warn'); return }
    S.settings.cryptoLocations = [...new Set([...(S.settings?.cryptoLocations || []), location])]
    persist()
    App._refreshCryptoLocationControls()
    notify('บันทึก location แล้ว', 'success')
  }

  App.deleteCryptoLocationOption = function() {
    ensureCryptoState()
    const input = document.getElementById('crypto-location')
    const location = String(input?.value || '').trim()
    if (!location) { notify('กรุณาเลือก location ที่ต้องการลบ', 'warn'); return }
    S.settings.cryptoLocations = (S.settings?.cryptoLocations || []).filter(loc => String(loc || '').trim() !== location)
    persist()
    App._refreshCryptoLocationControls()
    notify('ลบ location แล้ว', 'success')
  }

  App._setCryptoFormMode = function(mode) {
    ensureCryptoState()
    const nextMode = mode === 'custom' ? 'custom' : 'preset'
    S.cryptoForm = { ...(S.cryptoForm || {}), mode: nextMode }
    const hidden = document.getElementById('crypto-form-mode')
    const presetSection = document.getElementById('crypto-preset-section')
    const customSection = document.getElementById('crypto-custom-section')
    const presetBtn = document.getElementById('crypto-mode-preset-btn')
    const customBtn = document.getElementById('crypto-mode-custom-btn')
    if (hidden) hidden.value = nextMode
    if (presetSection) presetSection.style.display = nextMode === 'preset' ? '' : 'none'
    if (customSection) customSection.style.display = nextMode === 'custom' ? '' : 'none'
    presetBtn?.classList.toggle('active', nextMode === 'preset')
    customBtn?.classList.toggle('active', nextMode === 'custom')
    presetBtn?.setAttribute('aria-pressed', String(nextMode === 'preset'))
    customBtn?.setAttribute('aria-pressed', String(nextMode === 'custom'))
    if (nextMode === 'preset') App._queueCryptoSearch(true)
  }

  App._queueCryptoSearch = function(immediate = false) {
    ensureCryptoState()
    const query = String(document.getElementById('crypto-search-query')?.value || '').trim()
    S.cryptoForm = { ...(S.cryptoForm || {}), query }
    clearTimeout(cryptoSearchDebounceTimer)
    if (immediate) {
      App._runCryptoSearch(query)
      return
    }
    cryptoSearchDebounceTimer = setTimeout(() => App._runCryptoSearch(query), CRYPTO_SEARCH_DEBOUNCE_MS)
  }

  App._runCryptoSearch = async function(query = '') {
    ensureCryptoState()
    const nextQuery = String(query || document.getElementById('crypto-search-query')?.value || '').trim()
    const token = ++cryptoSearchToken
    S.cryptoForm = {
      ...(S.cryptoForm || {}),
      query: nextQuery,
      searchLoading: !!nextQuery,
      searchError: '',
    }
    App._renderCryptoPresetResults()
    if (!nextQuery) {
      const fallback = searchCryptoPresets('')
        .slice(0, 8)
        .map(({ preset }) => buildCryptoSearchResult(preset, { sourceLabel: 'Preset' }))
      if (token !== cryptoSearchToken) return
      S.cryptoForm = { ...(S.cryptoForm || {}), searchResults: fallback, searchLoading: false, searchError: '' }
      App._renderCryptoPresetResults()
      return
    }
    try {
      const results = await fetchCoinGeckoSearch(nextQuery)
      if (token !== cryptoSearchToken) return
      S.cryptoForm = {
        ...(S.cryptoForm || {}),
        searchResults: results,
        searchLoading: false,
        searchError: '',
      }
    } catch (err) {
      if (token !== cryptoSearchToken) return
      const fallback = searchCryptoPresets(nextQuery)
        .slice(0, 8)
        .map(({ preset }) => buildCryptoSearchResult(preset, { sourceLabel: 'Preset' }))
      S.cryptoForm = {
        ...(S.cryptoForm || {}),
        searchResults: fallback,
        searchLoading: false,
        searchError: String(err?.message || err || 'search failed'),
      }
    }
    App._renderCryptoPresetResults()
  }

  App._selectCryptoPreset = async function(coinGeckoId) {
    ensureCryptoState()
    const id = normalizeCoinGeckoId(coinGeckoId)
    const result = (S.cryptoForm?.searchResults || []).find(row => normalizeCoinGeckoId(row?.coinGeckoId) === id)
      || buildCryptoSearchResult(PRESET_BY_ID[id] || {}, { sourceLabel: PRESET_BY_ID[id] ? 'Preset' : 'CoinGecko' })
    if (!result?.coinGeckoId) return
    S.cryptoForm = {
      ...(S.cryptoForm || {}),
      mode: 'preset',
      selectedPresetId: result.coinGeckoId,
      selectedAsset: buildCryptoSearchResult(result, { priceSource: 'CoinGecko', priceMode: 'auto' }),
      query: `${result.symbol} ${result.name}`.trim(),
    }
    const hidden = document.getElementById('crypto-selected-preset-id')
    const queryInput = document.getElementById('crypto-search-query')
    const modeInput = document.getElementById('crypto-form-mode')
    if (hidden) hidden.value = result.coinGeckoId
    if (queryInput) queryInput.value = S.cryptoForm.query
    if (modeInput) modeInput.value = 'preset'
    App._setCryptoFormMode('preset')
    App._renderCryptoPresetResults()
    try {
      const prices = await fetchCoinGeckoSimplePrices([result.coinGeckoId])
      if (prices[result.coinGeckoId]) {
        applyCryptoPriceRows(prices)
        updateCryptoSyncMeta({
          attemptAt: nowISO(),
          successAt: nowISO(),
          source: 'CoinGecko',
          syncedIds: [result.coinGeckoId],
          failedIds: [],
        })
        persist()
        App._renderCryptoPresetResults()
      }
    } catch (_) {}
  }

  App._renderCryptoPresetResults = function() {
    ensureCryptoState()
    const queryInput = document.getElementById('crypto-search-query')
    const selectedInput = document.getElementById('crypto-selected-preset-id')
    const selectedBox = document.getElementById('crypto-selected-asset')
    const resultsBox = document.getElementById('crypto-search-results')
    if (!resultsBox || !selectedBox) return
    const query = String(queryInput?.value || S.cryptoForm?.query || '').trim()
    const selectedId = String(selectedInput?.value || S.cryptoForm?.selectedPresetId || '')
    const selectedAsset = getSelectedCryptoFormAsset()
    S.cryptoForm = { ...(S.cryptoForm || {}), query, selectedPresetId: selectedId }
    return renderCryptoPresetResultsCalm(selectedBox, resultsBox, query, selectedId, selectedAsset)
  }

  App.deleteCryptoHolding = function(holdingId) {
    ensureCryptoState()
    const holding = (S.cryptoHoldings || []).find(h => h.id === holdingId)
    if (!holding) return
    const asset = App.getCryptoAsset(holding.assetId)
    App.showConfirm?.({
      title: 'ลบเหรียญ Crypto',
      danger: true,
      body: `ต้องการลบ ${asset?.symbol || 'เหรียญนี้'} ออกจากพอร์ตหรือไม่? รายการปรับจำนวนของเหรียญนี้จะถูกลบ ส่วนรายการซื้อขายที่ตัดหรือเติมเงินในกระเป๋าจะเก็บไว้ ยอดเงินในกระเป๋าจึงไม่เปลี่ยน`,
      confirmLabel: 'ลบ',
      onConfirm() {
        S.cryptoHoldings = (S.cryptoHoldings || []).filter(h => h.id !== holdingId)
        // Trades that moved wallet cash stay: they are that wallet's history,
        // and dropping them would silently change its balance.
        S.cryptoTransactions = (S.cryptoTransactions || []).filter(tx => tx.holdingId !== holdingId || tx.cashLedger === true)
        syncCryptoAssetActiveFlags()
        persist()
        App.closeDynamicSheet?.('crypto-holding-sheet')
        App.openCryptoPortfolioDetail()
        notify('ลบเหรียญแล้ว', 'success')
      },
    })
  }

  App.saveCryptoHolding = async function(holdingId = '', forceDuplicate = false) {
    ensureCryptoState()
    const mode = String(document.getElementById('crypto-form-mode')?.value || 'preset')
    const selectedPresetId = String(document.getElementById('crypto-selected-preset-id')?.value || '')
    const preset = PRESET_BY_ID[selectedPresetId] || null
    const selectedAsset = getSelectedCryptoFormAsset()
    const customSymbol = String(document.getElementById('crypto-custom-symbol')?.value || '').trim().toUpperCase()
    const customName = String(document.getElementById('crypto-custom-name')?.value || '').trim()
    const manualCoinGeckoId = normalizeCoinGeckoId(document.getElementById(mode === 'custom' ? 'crypto-custom-coingecko-id' : 'crypto-selected-preset-id')?.value || '')
    const source = mode === 'preset'
      ? { symbol: selectedAsset?.symbol || preset?.symbol || '', name: selectedAsset?.name || preset?.name || '', coinGeckoId: selectedAsset?.coinGeckoId || preset?.coinGeckoId || '' }
      : { symbol: customSymbol, name: customName, coinGeckoId: manualCoinGeckoId }
    const inferredPreset = preset || inferCryptoPreset(source)
    const symbol = String(selectedAsset?.symbol || inferredPreset?.symbol || customSymbol || '').trim().toUpperCase()
    const name = String(selectedAsset?.name || inferredPreset?.name || customName || '').trim()
    const coinGeckoId = normalizeCoinGeckoId(selectedAsset?.coinGeckoId || inferredPreset?.coinGeckoId || manualCoinGeckoId)
    const units = Number(document.getElementById('crypto-units')?.value || 0)
    const averageCostTHB = round8(Number(document.getElementById('crypto-avg-cost')?.value || 0))
    const manualPriceTHB = round8(Number(document.getElementById('crypto-manual-price')?.value || 0))
    const location = String(document.getElementById('crypto-location')?.value || 'Wallet').trim() || 'Wallet'
    const note = String(document.getElementById('crypto-note')?.value || '').trim()

    if (mode === 'preset' && !coinGeckoId) { App._showFieldError('crypto-search-query', 'กรุณาเลือกเหรียญจากรายการก่อนบันทึก'); return }
    if (!symbol || !name) { notify('กรุณาระบุ Symbol และชื่อเหรียญ', 'error'); return }
    if (units < 0 || averageCostTHB < 0 || manualPriceTHB < 0) { notify('จำนวนเหรียญและราคาต้องไม่ติดลบ', 'error'); return }
    if (!inferredPreset && !selectedAsset?.coinGeckoId && !manualPriceTHB && !coinGeckoId) { notify('Custom coin ควรใส่ราคาสำรอง หรือเลือกเหรียญจากรายการยอดนิยม', 'warn'); return }

    let asset = null
    if (coinGeckoId) asset = App.getCryptoAssetByCoinGeckoId(coinGeckoId)
    if (!asset && !coinGeckoId) asset = (S.cryptoAssets || []).find(a => !a.coinGeckoId && String(a.symbol || '').toUpperCase() === symbol && String(a.name || '').toLowerCase() === name.toLowerCase()) || null
    if (!asset) {
      asset = {
        id: Calc.genId(),
        symbol,
        name,
        coinGeckoId,
        type: inferredPreset?.type || (coinGeckoId ? 'coin' : 'custom'),
        network: inferredPreset?.network || '',
        contractAddress: '',
        decimals: Number(selectedAsset?.decimals || inferredPreset?.decimals || 8),
        icon: selectedAsset?.icon || inferredPreset?.icon || symbol.slice(0, 4),
        color: selectedAsset?.color || inferredPreset?.color || '#F59E0B',
        image: selectedAsset?.image || '',
        marketCapRank: selectedAsset?.marketCapRank || null,
        priceSource: coinGeckoId ? 'CoinGecko' : '',
        priceMode: coinGeckoId ? 'auto' : 'manual',
        active: true,
      }
      S.cryptoAssets.push(asset)
    } else {
      Object.assign(asset, {
        symbol,
        name,
        coinGeckoId,
        type: selectedAsset?.type || inferredPreset?.type || asset.type || (coinGeckoId ? 'coin' : 'custom'),
        network: selectedAsset?.network || inferredPreset?.network || asset.network || '',
        decimals: Number(selectedAsset?.decimals || inferredPreset?.decimals || asset.decimals || 8),
        icon: selectedAsset?.icon || inferredPreset?.icon || asset.icon || symbol.slice(0, 4),
        color: selectedAsset?.color || inferredPreset?.color || asset.color || '#F59E0B',
        image: selectedAsset?.image || asset.image || '',
        marketCapRank: selectedAsset?.marketCapRank || asset.marketCapRank || null,
        priceSource: coinGeckoId ? 'CoinGecko' : (asset.priceSource || ''),
        priceMode: coinGeckoId ? 'auto' : (asset.priceMode || 'manual'),
        active: true,
      })
    }

    const duplicate = (S.cryptoHoldings || []).find(h => h.id !== holdingId && h.assetId === asset.id && String(h.location || '') === location)
    if (duplicate && !forceDuplicate) {
      App.showConfirm?.({
        title: 'พบเหรียญซ้ำใน Location เดียวกัน',
        body: 'จะบันทึกเป็น 2 รายการแยกกัน ดำเนินการต่อ?',
        confirmLabel: 'บันทึกต่อ',
        onConfirm() { App.saveCryptoHolding(holdingId, true) },
      })
      return
    }

    if (holdingId) {
      const row = (S.cryptoHoldings || []).find(h => h.id === holdingId)
      if (!row) return
      Object.assign(row, { assetId: asset.id, units: round8(units), averageCostTHB, manualPriceTHB, location, note, updatedAt: nowISO() })
    } else {
      S.cryptoHoldings.push({
        id: Calc.genId(),
        assetId: asset.id,
        units: round8(units),
        averageCostTHB,
        manualPriceTHB,
        location,
        note,
        legacyWalletId: '',
        createdAt: nowISO(),
        updatedAt: nowISO(),
      })
    }
    syncCryptoAssetActiveFlags()
    persist()
    App.closeDynamicSheet?.('crypto-holding-sheet')
    App.openCryptoPortfolioDetail()
    notify(holdingId ? 'อัปเดตเหรียญแล้ว' : 'เพิ่มเหรียญแล้ว', 'success')
    if (coinGeckoId) {
      await syncMarketSuite({ cryptoOnly: true, silent: true })
      App.openCryptoPortfolioDetail()
    }
  }

  App.openCryptoTxForm = function(type, holdingId = '') {
    ensureCryptoState()
    const holding = (S.cryptoHoldings || []).find(h => h.id === holdingId) || null
    const asset = holding ? App.getCryptoAsset(holding.assetId) : null
    const location = holding?.location || 'Wallet'
    const sourceWallets = visibleWallets().filter(w => !['credit','gold','crypto','fcd'].includes(w.type))
    return openCryptoTxFormCalm(type, holdingId, holding, asset, location, sourceWallets)
  }

  App.saveCryptoTx = function(type, holdingId) {
    ensureCryptoState()
    const holding = (S.cryptoHoldings || []).find(h => h.id === holdingId)
    if (!holding) { notify('ไม่พบ holding', 'error'); return }
    const asset = App.getCryptoAsset(holding.assetId)
    const inputUnits = Number(document.getElementById('crypto-tx-units')?.value || 0)
    // Unit prices keep 8 decimals (a coin can cost 0.0004 baht); only money is rounded to satang.
    const priceTHB = round8(Number(document.getElementById('crypto-tx-price')?.value || 0))
    const feeTHB = round2(Number(document.getElementById('crypto-tx-fee')?.value || 0))
    const sourceWalletId = String(document.getElementById('crypto-tx-wallet')?.value || '')
    const date = String(document.getElementById('crypto-tx-date')?.value || today())
    const note = String(document.getElementById('crypto-tx-note')?.value || '').trim()

    if (inputUnits < 0) { notify('จำนวนเหรียญต้องไม่ติดลบ', 'error'); return }
    if (type === 'adjust' && !note) { notify('การปรับจำนวนต้องระบุหมายเหตุ', 'error'); return }
    if (type !== 'adjust' && (inputUnits <= 0 || priceTHB < 0 || feeTHB < 0)) { notify('กรุณาระบุจำนวน ราคา และค่าธรรมเนียมให้ถูกต้อง', 'error'); return }

    const oldUnits = Number(holding.units || 0)
    const oldAvg = Number(holding.averageCostTHB || 0)
    let realizedGainTHB = 0
    let txUnits = inputUnits
    let cashDeltaTHB = null

    if (type === 'buy') {
      const totalCost = round2((inputUnits * priceTHB) + feeTHB)
      const cashWallet = walletById(sourceWalletId)
      if (cashWallet && Number(cashWallet.balance || 0) < totalCost) { notify('ยอดเงินต้นทางไม่พอสำหรับซื้อ', 'error'); return }
      const newUnits = round8(oldUnits + inputUnits)
      const newAverageCostTHB = newUnits > 0 ? round8((((oldUnits * oldAvg) + (inputUnits * priceTHB) + feeTHB) / newUnits)) : 0
      holding.units = newUnits
      holding.averageCostTHB = newAverageCostTHB
      holding.updatedAt = nowISO()
      if (isCryptoCashWallet(cashWallet)) cashDeltaTHB = -totalCost
    } else if (type === 'sell') {
      if (inputUnits <= 0) { notify('กรุณาระบุจำนวนที่ต้องการขาย', 'error'); return }
      if (inputUnits > oldUnits) { notify('ขายเกินจำนวนที่ถืออยู่ไม่ได้', 'error'); return }
      const proceeds = round2(inputUnits * priceTHB)
      realizedGainTHB = round2(proceeds - (inputUnits * oldAvg) - feeTHB)
      holding.units = round8(oldUnits - inputUnits)
      if (holding.units <= 0) holding.averageCostTHB = 0
      holding.updatedAt = nowISO()
      if (isCryptoCashWallet(walletById(sourceWalletId))) cashDeltaTHB = round2(proceeds - feeTHB)
    } else {
      const newUnits = round8(inputUnits)
      txUnits = round8(newUnits - oldUnits)
      holding.units = newUnits
      holding.updatedAt = nowISO()
    }

    S.cryptoTransactions.unshift({
      id: Calc.genId(),
      type,
      holdingId: holding.id,
      assetId: asset?.id || holding.assetId,
      units: round8(txUnits),
      priceTHB: type === 'adjust' ? 0 : priceTHB,
      feeTHB: type === 'adjust' ? 0 : feeTHB,
      sourceWalletId: sourceWalletId || '',
      date,
      realizedGainTHB: round2(realizedGainTHB),
      note,
      createdAt: nowISO(),
      ...(cashDeltaTHB !== null ? { cashLedger: true, cashDeltaTHB } : {}),
    })
    syncCryptoAssetActiveFlags()
    persist()
    App.closeDynamicSheet?.('crypto-tx-sheet')
    App.openCryptoPortfolioDetail(holding.id)
    notify('บันทึกรายการคริปโตแล้ว', 'success')
  }

  // ── Calm Minimal crypto (atlas "พอร์ตคริปโต" / "เพิ่มเหรียญ" /
  // "บันทึกซื้อขาย" / "คริปโต · ว่าง") ─────────────────────────────────────
  // Same holdings, prices and handlers as the legacy screens; the holding
  // and trade forms open as sheets with the legacy field ids. Behind ui-v2.
  const CRYPTO_SORTS_CALM = [['value_desc', 'มูลค่า'], ['pl_desc', 'กำไร/ขาดทุน'], ['units_desc', 'จำนวนเหรียญ'], ['symbol_asc', 'ชื่อเหรียญ'], ['location_asc', 'ที่เก็บ']]
  const CRYPTO_TX_CALM = { buy: 'ซื้อ', sell: 'ขาย', adjust: 'ปรับจำนวน' }
  const cryptoColorCalm = a => /^#[0-9a-fA-F]{3,8}$/.test(String(a?.color || '')) ? a.color : '#F59E0B'
  const cryptoMoneyCalm = (v, signed = false) => S.settings?.hideMoney ? '฿*****' : `${signed ? (v > 0.005 ? '+' : v < -0.005 ? '−' : '') : ''}${plainMoney(signed ? Math.abs(v) : v)}`

  function cryptoSyncFailedCalm() {
    const hasLive = (S.cryptoHoldings || []).some(h => App.getCryptoAsset(h.assetId)?.coinGeckoId)
    if (!hasLive) return false
    if (navigator.onLine === false) return true
    const m = S.cryptoSyncMeta || {}
    return !!m.lastErrorAt || (m.failedIds || []).length > 0
  }

  function cryptoHoldingRowCalm(h) {
    const I = window.MTIcons
    const asset = App.getCryptoAsset(h.assetId) || {}
    const value = App.getCryptoHoldingValueTHB(h)
    const cost = App.getCryptoHoldingCostTHB(h)
    const pl = App.getCryptoHoldingUnrealizedPLTHB(h)
    const price = App.getCryptoPriceTHB(h)
    const hide = !!S.settings?.hideMoney
    const sub = hide ? `${asset.symbol || ''} · ${h.location || 'ไม่ระบุที่เก็บ'}` : `${unitFmt(h.units, asset.decimals || 8)} ${asset.symbol || ''} · ${h.location || 'ไม่ระบุที่เก็บ'}`
    const small = !price ? '<small>ยังไม่มีราคา</small>' : cost > 0 ? `<small class="${pl >= 0 ? 'cm-in' : 'cm-out'}">${cryptoMoneyCalm(pl, true)}</small>` : ''
    return `<button type="button" class="cm-row crypto-row" data-holding-id="${esc(h.id)}" onclick="App._cryptoHoldingActionsCalm(${jsArg(h.id)})">
      ${I.tile('crypto', { size: 'sm', dot: cryptoColorCalm(asset) })}
      <span class="cm-row-main"><span class="cm-row-title">${esc(asset.symbol || '?')} · ${esc(asset.name || 'ไม่ทราบชื่อ')}</span><span class="cm-row-sub">${esc(sub)}</span></span>
      <span class="cm-row-value">${cryptoMoneyCalm(value)}${small}</span>
      <span class="cm-chev">${I.glyph('chevR', 18)}</span>
    </button>`
  }

  function cryptoTxRowCalm(tx) {
    const holding = (S.cryptoHoldings || []).find(h => h.id === tx.holdingId)
    const asset = App.getCryptoAsset(tx.assetId || holding?.assetId) || {}
    const units = Number(tx.units || 0)
    const hide = !!S.settings?.hideMoney
    const sym = asset.symbol || ''
    const unitsText = hide ? '*****' : `${unitFmt(Math.abs(units), asset.decimals || 8)} ${sym}`
    const badge = tx.type === 'buy' ? '<span class="cm-badge primary">ซื้อ</span>' : tx.type === 'sell' ? '<span class="cm-badge income">ขาย</span>' : '<span class="cm-badge">ปรับจำนวน</span>'
    const sub = [tx.type === 'adjust' ? `${units >= 0 ? 'เพิ่ม' : 'ลด'} ${unitsText}` : `${unitsText} · ${hide ? '฿*****' : plainMoney(tx.priceTHB)}/เหรียญ`, Calc.shortDate ? Calc.shortDate(tx.date) : tx.date, tx.note || ''].filter(Boolean).join(' · ')
    let value = ''
    if (tx.type === 'buy') value = `${cryptoMoneyCalm(units * Number(tx.priceTHB || 0) + Number(tx.feeTHB || 0))}<small>จ่าย</small>`
    else if (tx.type === 'sell') { const r = Number(tx.realizedGainTHB || 0); value = `<span class="${r >= 0 ? 'cm-in' : 'cm-out'}">${cryptoMoneyCalm(r, true)}</span><small>${r >= 0 ? 'กำไรที่ขายได้' : 'ขาดทุนที่ขาย'}</small>` }
    return `<div class="cm-row crypto-tx-row">
      <span class="cm-row-main"><span class="cm-row-title">${esc(sym || 'เหรียญที่ลบแล้ว')}</span><span class="cm-row-sub">${esc(sub)}</span><span class="cm-row-badges">${badge}</span></span>
      ${value ? `<span class="cm-row-value">${value}</span>` : ''}
    </div>`
  }

  function openCryptoPortfolioCalm() {
    const I = window.MTIcons
    const summary = App.getCryptoPortfolioSummary()
    const sortKey = getCryptoPortfolioSortKey()
    const holdings = summary.holdings.slice().sort((a, b) => compareHoldingsBySort(a, b, sortKey))
    const groups = buildCryptoHoldingGroups(holdings, sortKey)
    const txRows = (S.cryptoTransactions || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 30)
    const updated = summary.lastUpdatedAt ? new Date(summary.lastUpdatedAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : ''
    const pl = summary.totalUnrealizedPLTHB
    const sortLabel = (CRYPTO_SORTS_CALM.find(([k]) => k === sortKey) || CRYPTO_SORTS_CALM[0])[1]
    const head = `<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>พอร์ตคริปโต</h2>
        <div class="crypto-head-actions">
          ${holdings.length ? `<button type="button" class="cm-btn ghost sm crypto-sync-btn" onclick="App.refreshCryptoPrices()">${I.glyph('refresh', 16)}ซิงก์ราคา</button>` : ''}
          <button type="button" class="btn-icon" aria-label="เพิ่มเหรียญ" onclick="App.openCryptoHoldingForm()">${I.glyph('plus', 22)}</button>
        </div>
      </div>`
    if (!holdings.length) {
      App.openSubScreen(`${head}<div class="sub-scroll crypto-calm">
        <div class="cm-empty">${I.tile('crypto', { size: 'xl' })}<b>ยังไม่มีเหรียญ</b><p>เพิ่มเหรียญที่ถืออยู่ แอปจะคิดมูลค่าตามราคาตลาดให้</p><button type="button" class="cm-btn sm" onclick="App.openCryptoHoldingForm()">${I.glyph('plus', 18)}เพิ่มเหรียญ</button></div>
      </div>`)
      return
    }
    const warn = cryptoSyncFailedCalm()
      ? `<div class="crypto-warn" role="note">${I.glyph('warn', 18)}<span>${navigator.onLine === false ? 'ออฟไลน์อยู่ ใช้ราคาล่าสุดที่บันทึกไว้' : 'ซิงก์ราคาไม่สำเร็จ ใช้ราคาล่าสุดที่บันทึกไว้'}</span><button type="button" class="cm-btn text sm" onclick="App.refreshCryptoPrices()">ลองใหม่</button></div>` : ''
    const groupsHtml = groups.map(g => {
      const total = g.rows.reduce((sum, row) => sum + App.getCryptoHoldingValueTHB(row), 0)
      return `<div class="cm-label"><span>${esc(g.location)}</span><span class="cm-num">${cryptoMoneyCalm(total)}</span></div><div class="cm-card crypto-list">${g.rows.map(cryptoHoldingRowCalm).join('')}</div>`
    }).join('')
    const history = txRows.length
      ? `<div class="cm-label"><span>ประวัติซื้อขาย</span><span>${txRows.length} รายการล่าสุด</span></div><div class="cm-card crypto-list">${txRows.map(cryptoTxRowCalm).join('')}</div>`
      : `<div class="cm-empty crypto-history-empty">${I.tile('clipboard', { size: 'lg' })}<b>ยังไม่มีประวัติซื้อขาย</b><p>บันทึกการซื้อครั้งแรกเพื่อคำนวณต้นทุนเฉลี่ย</p><button type="button" class="cm-btn sm" onclick="App.openCryptoTxForm('buy',${jsArg(holdings[0].id)})">บันทึกการซื้อ</button></div>`
    App.openSubScreen(`${head}<div class="sub-scroll crypto-calm">
      <section class="crypto-hero" aria-label="มูลค่ารวม">
        <span class="cm-caption">มูลค่ารวม</span>
        <div class="cm-hero">${cryptoMoneyCalm(summary.totalValueTHB)}</div>
        <span class="cm-caption">${updated ? `ราคาอัปเดต ${esc(updated)}` : 'ยังไม่ได้ซิงก์ราคา'} · ${holdings.length} เหรียญ</span>
      </section>
      ${warn}
      <div class="cm-stats crypto-stats">
        <div class="cm-stat"><span class="cm-stat-label">ต้นทุน</span><b class="cm-num">${cryptoMoneyCalm(summary.totalCostTHB)}</b></div>
        <div class="cm-stat"><span class="cm-stat-label">กำไร/ขาดทุน</span><b class="cm-num ${pl >= 0 ? 'cm-in' : 'cm-out'}">${cryptoMoneyCalm(pl, true)}</b></div>
      </div>
      <div class="crypto-section-head"><span class="crypto-section-title">เหรียญ</span><button type="button" class="cm-btn text sm" onclick="App._cryptoSortCalm()">${I.glyph('sort', 16)}เรียงตาม${esc(sortLabel)}</button></div>
      ${groupsHtml}
      ${history}
    </div>`)
  }

  App._cryptoSortCalm = function () {
    const current = getCryptoPortfolioSortKey()
    App.openActionSheet({
      title: 'เรียงเหรียญตาม',
      actions: CRYPTO_SORTS_CALM.map(([key, label]) => ({ label: key === current ? `${label} (ใช้อยู่)` : label, icon: key === current ? 'check' : '', run: () => App.setCryptoPortfolioSort(key) })).filter(Boolean),
    })
  }

  App._cryptoHoldingActionsCalm = function (holdingId) {
    const h = (S.cryptoHoldings || []).find(x => x.id === holdingId)
    if (!h) return
    const asset = App.getCryptoAsset(h.assetId) || {}
    App.openActionSheet({
      title: `${asset.symbol || '?'} · ${asset.name || ''}`,
      sub: `${S.settings?.hideMoney ? '*****' : unitFmt(h.units, asset.decimals || 8)} ${asset.symbol || ''} · ${h.location || 'ไม่ระบุที่เก็บ'}`,
      actions: [
        { label: 'ซื้อเพิ่ม', icon: 'plus', run: () => App.openCryptoTxForm('buy', h.id) },
        Number(h.units || 0) > 0 ? { label: 'ขาย', icon: 'upload', run: () => App.openCryptoTxForm('sell', h.id) } : null,
        { label: 'ปรับจำนวน', icon: 'refresh', run: () => App.openCryptoTxForm('adjust', h.id) },
        { label: 'แก้ไขเหรียญ', icon: 'edit', run: () => App.openCryptoHoldingForm(h.id) },
        { label: 'ลบเหรียญ', icon: 'trash', tone: 'text danger', run: () => App.deleteCryptoHolding(h.id) },
      ].filter(Boolean),
    })
  }

  function openCryptoHoldingFormCalm(holdingId, holding, asset, preset, customMode, locationValue, locationOptions, customCoinGeckoId, selectedCoinGeckoId) {
    const I = window.MTIcons
    const field = (id, label, value, opts = {}) => `<div class="form-group"><label class="form-label" for="${id}">${label}</label><input class="form-input" id="${id}"${opts.number ? ' type="number" step="0.00000001" min="0" inputmode="decimal"' : ''} value="${esc(value ?? '')}" placeholder="${esc(opts.placeholder || '')}"${opts.attrs || ''}>${opts.hint ? `<span class="cm-hint">${opts.hint}</span>` : ''}</div>`
    const body = `<div class="crypto-form-calm">
      <input type="hidden" id="crypto-form-mode" value="${customMode ? 'custom' : 'preset'}">
      <input type="hidden" id="crypto-selected-preset-id" value="${esc(selectedCoinGeckoId)}">
      <div class="cm-seg" role="group" aria-label="วิธีเลือกเหรียญ">
        <button type="button" id="crypto-mode-preset-btn" aria-pressed="${!customMode}" onclick="App._setCryptoFormMode('preset')">ค้นหาเหรียญ</button>
        <button type="button" id="crypto-mode-custom-btn" aria-pressed="${customMode}" onclick="App._setCryptoFormMode('custom')">กำหนดเอง</button>
      </div>
      <div id="crypto-preset-section"${customMode ? ' style="display:none"' : ''}>
        <div class="form-group crypto-search">
          <label class="form-label" for="crypto-search-query">เหรียญ</label>
          <div class="search-field-wrap">
            <input class="form-input search-input" id="crypto-search-query" placeholder="พิมพ์ชื่อหรือสัญลักษณ์ เช่น BTC, ETH" value="${esc(S.cryptoForm.query || '')}" oninput="App._syncSearchClear(this); App._queueCryptoSearch()">
            <button type="button" class="search-clear-btn" aria-label="ล้างการค้นหา"${S.cryptoForm.query ? '' : ' hidden'} onclick="const input=this.parentElement.querySelector('input'); input.value=''; App._syncSearchClear(input); App._queueCryptoSearch(true); input.focus()">${I.glyph('x', 16)}</button>
          </div>
        </div>
        <div id="crypto-selected-asset"></div>
        <div id="crypto-search-results" class="crypto-search-results"></div>
      </div>
      <div id="crypto-custom-section"${customMode ? '' : ' style="display:none"'}>
        <div class="crypto-pair">
          ${field('crypto-custom-symbol', 'สัญลักษณ์', !preset ? asset?.symbol || '' : '', { placeholder: 'เช่น MYCOIN' })}
          ${field('crypto-custom-name', 'ชื่อเหรียญ', !preset ? asset?.name || '' : '', { placeholder: 'เช่น My Coin' })}
        </div>
        ${field('crypto-custom-coingecko-id', 'CoinGecko ID (ถ้ามี)', customCoinGeckoId, { placeholder: 'เช่น my-coin', hint: 'ไม่มี ID ก็ได้ แอปจะใช้ราคาสำรองที่ใส่ไว้แทน' })}
      </div>
      ${field('crypto-units', 'จำนวนที่ถืออยู่', holding ? holding.units : '', { number: true, placeholder: '0' })}
      <div class="crypto-pair">
        ${field('crypto-avg-cost', 'ต้นทุนเฉลี่ยต่อเหรียญ', holding ? holding.averageCostTHB : '', { number: true, placeholder: 'ไม่บังคับ' })}
        ${field('crypto-manual-price', 'ราคาสำรองต่อเหรียญ', holding ? holding.manualPriceTHB : '', { number: true, placeholder: 'ไม่บังคับ' })}
      </div>
      <p class="cm-hint crypto-hint">ราคาเป็นบาท ราคาสำรองใช้เมื่อดึงราคาตลาดไม่ได้</p>
      <div class="form-group">
        <label class="form-label" for="crypto-location">เก็บไว้ที่</label>
        <input class="form-input" id="crypto-location" list="crypto-location-list" value="${esc(locationValue)}" placeholder="เช่น Binance, Bitkub, Ledger" oninput="App._refreshCryptoLocationControls()">
        <datalist id="crypto-location-list">${locationOptions.map(loc => `<option value="${esc(loc)}">`).join('')}</datalist>
        <div class="cm-chips crypto-location-chips" id="crypto-location-chip-row"></div>
        <div class="crypto-location-actions">
          <button type="button" class="cm-btn text sm" onclick="App.saveCryptoLocationOption()">จำชื่อนี้ไว้</button>
          <button type="button" class="cm-btn text sm danger" id="crypto-location-delete-btn" onclick="App.deleteCryptoLocationOption()">ลบออกจากรายการ</button>
        </div>
      </div>
      ${field('crypto-note', 'บันทึก', holding?.note || '', { placeholder: 'เช่น DCA, ถือยาว, cold wallet' })}
      ${holding ? `<button type="button" class="cm-btn danger-soft crypto-delete" onclick="App.deleteCryptoHolding(${jsArg(holding.id)})">${I.glyph('trash', 18)}ลบเหรียญนี้</button>` : ''}
    </div>`
    App.openDynamicSheet('crypto-holding-sheet', holding ? 'แก้ไขเหรียญ' : 'เพิ่มเหรียญ', body, `<button type="button" class="cm-btn sm" onclick="App.saveCryptoHolding(${jsArg(holdingId)})">บันทึก</button>`)
    App._bindCryptoSearchInput()
    App._refreshCryptoLocationControls()
    requestAnimationFrame(() => App._queueCryptoSearch(true))
  }

  function cryptoResultRowCalm(p, selectedId, { selectedBox = false } = {}) {
    const I = window.MTIcons
    const row = p.coinGeckoId ? S.marketPrices?.crypto?.[p.coinGeckoId] : null
    const thb = Number(row?.thb || 0)
    const on = selectedId && selectedId === p.coinGeckoId
    const sub = [p.marketCapRank ? `อันดับ ${p.marketCapRank}` : '', thb > 0 ? `฿${cryptoPriceTHBFmt(thb)}` : (selectedBox ? 'ยังไม่มีราคา จะดึงให้ตอนบันทึก' : '')].filter(Boolean).join(' · ')
    const inner = `${I.tile('crypto', { size: 'sm', dot: cryptoColorCalm(p) })}
      <span class="cm-row-main"><span class="cm-row-title">${esc(p.symbol || '?')} · ${esc(p.name || '')}</span>${sub ? `<span class="cm-row-sub">${esc(sub)}</span>` : ''}</span>
      ${on ? `<span class="crypto-check" aria-label="เลือกแล้ว">${I.glyph('check', 18)}</span>` : ''}`
    if (selectedBox) return `<div class="cm-card crypto-selected"><div class="cm-row">${inner}</div></div>`
    return `<button type="button" class="cm-row crypto-result${on ? ' is-on' : ''}" aria-pressed="${!!on}" onclick="App._selectCryptoPreset(${jsArg(p.coinGeckoId)})">${inner}</button>`
  }

  function renderCryptoPresetResultsCalm(selectedBox, resultsBox, query, selectedId, selectedAsset) {
    selectedBox.innerHTML = selectedAsset ? cryptoResultRowCalm(selectedAsset, selectedAsset.coinGeckoId, { selectedBox: true }) : ''
    if (S.cryptoForm?.searchLoading) { resultsBox.innerHTML = '<p class="cm-hint">กำลังค้นหาเหรียญ…</p>'; return }
    const matches = (Array.isArray(S.cryptoForm?.searchResults) ? S.cryptoForm.searchResults : []).filter(p => !selectedAsset || p.coinGeckoId !== selectedAsset.coinGeckoId)
    const note = S.cryptoForm?.searchError ? '<p class="cm-hint">ค้นหาออนไลน์ไม่ได้ แสดงเหรียญยอดนิยมที่ใกล้เคียงแทน</p>' : ''
    resultsBox.innerHTML = note + (matches.length
      ? `<div class="cm-card crypto-list">${matches.map(p => cryptoResultRowCalm(p, selectedId)).join('')}</div>`
      : selectedAsset ? '' : `<p class="cm-hint">${query ? 'ไม่พบเหรียญนี้ ลองชื่ออื่น หรือเลือก "กำหนดเอง"' : 'พิมพ์ชื่อเหรียญเพื่อค้นหา'}</p>`)
  }

  function openCryptoTxFormCalm(type, holdingId, holding, asset, location, sourceWallets) {
    const I = window.MTIcons
    const draft = S._cryptoTxDraftCalm && S._cryptoTxDraftCalm.holdingId === holdingId ? S._cryptoTxDraftCalm : null
    S._cryptoTxDraftCalm = null
    const sym = asset?.symbol || ''
    const units = draft && draft.units !== undefined ? draft.units : (type === 'adjust' ? (holding ? holding.units : '') : '')
    const price = draft?.price ?? (App.getCryptoPriceTHB(holding) || holding?.averageCostTHB || '')
    const check = `App._cryptoTxCheckCalm(${jsArg(type)},${jsArg(holdingId)})`
    const seg = ['buy', 'sell', 'adjust'].map(t => `<button type="button" aria-pressed="${t === type}" onclick="App._cryptoTxSwitchCalm(${jsArg(t)},${jsArg(holdingId)})">${CRYPTO_TX_CALM[t]}</button>`).join('')
    const suffix = (id, value, unit, attrs = '') => `<div class="crypto-suffix"><input class="form-input" type="number" step="0.00000001" min="0" inputmode="decimal" id="${id}" value="${esc(value ?? '')}" oninput="${check}"${attrs}><span>${esc(unit)}</span></div>`
    const body = `<div class="crypto-form-calm crypto-tx-calm">
      <p class="cm-caption crypto-tx-context">ถืออยู่ ${S.settings?.hideMoney ? '*****' : unitFmt(holding?.units || 0, asset?.decimals || 8)} ${esc(sym)}${location ? ` · ${esc(location)}` : ''}</p>
      <div class="cm-seg" role="group" aria-label="ประเภทรายการ">${seg}</div>
      <div class="form-group"><label class="form-label" for="crypto-tx-units">${type === 'adjust' ? 'จำนวนใหม่ทั้งหมด' : 'จำนวน'}</label>${suffix('crypto-tx-units', units, sym)}</div>
      ${type !== 'adjust' ? `<div class="form-group"><label class="form-label" for="crypto-tx-price">ราคาต่อเหรียญ</label>${suffix('crypto-tx-price', price, 'บาท', ` placeholder="฿ ต่อ 1 ${esc(sym)}"`)}</div>
      <div class="crypto-pair">
        <div class="form-group"><label class="form-label" for="crypto-tx-fee">ค่าธรรมเนียม</label>${suffix('crypto-tx-fee', draft?.fee ?? '', 'บาท', ' placeholder="0"')}</div>
        <div class="form-group"><label class="form-label" for="crypto-tx-wallet">${type === 'buy' ? 'จ่ายจาก' : 'รับเงินเข้า'}</label><select class="form-input" id="crypto-tx-wallet" onchange="${check}"><option value="">ไม่ระบุ</option>${sourceWallets.map(w => `<option value="${esc(w.id)}"${draft?.wallet === w.id ? ' selected' : ''}>${esc(w.name)} · ${signedMoneyFmt(w.balance)}</option>`).join('')}</select></div>
      </div>
      <div class="sb-fact crypto-total"><span>${type === 'buy' ? 'รวมจ่าย' : 'รับสุทธิ'}</span><b class="cm-num" id="crypto-tx-total">—</b></div>` : ''}
      <div class="form-group"><label class="form-label" for="crypto-tx-date">วันที่</label><input class="form-input" type="date" id="crypto-tx-date" value="${esc(draft?.date || today())}"></div>
      <div class="form-group"><label class="form-label" for="crypto-tx-note">${type === 'adjust' ? 'เหตุผลที่ปรับ (จำเป็น)' : 'บันทึก'}</label><input class="form-input" id="crypto-tx-note" value="${esc(draft?.note || '')}" placeholder="${type === 'adjust' ? 'เช่น โอนออกไปกระเป๋าอื่น, ค่าธรรมเนียมเครือข่าย' : 'เช่น DCA, ขายทำกำไร'}" oninput="${check}"></div>
      <p class="cm-hint crypto-tx-msg" id="crypto-tx-msg" aria-live="polite"></p>
      <button type="button" class="cm-btn crypto-tx-save" id="crypto-tx-save" disabled onclick="App.saveCryptoTx(${jsArg(type)},${jsArg(holdingId)})">${type === 'buy' ? 'บันทึกการซื้อ' : type === 'sell' ? 'บันทึกการขาย' : 'บันทึกจำนวนใหม่'}</button>
    </div>`
    App.openDynamicSheet('crypto-tx-sheet', `บันทึกซื้อขาย ${sym}`, body)
    App._cryptoTxCheckCalm(type, holdingId)
  }

  // Keeps what was typed when switching buy / sell / adjust.
  App._cryptoTxSwitchCalm = function (type, holdingId) {
    const v = id => document.getElementById(id)?.value
    S._cryptoTxDraftCalm = { holdingId, units: type === 'adjust' ? undefined : v('crypto-tx-units'), price: v('crypto-tx-price'), fee: v('crypto-tx-fee'), wallet: v('crypto-tx-wallet'), date: v('crypto-tx-date'), note: v('crypto-tx-note') }
    if (type === 'adjust') delete S._cryptoTxDraftCalm.units
    App.openCryptoTxForm(type, holdingId)
  }

  // The save button stays off until the trade makes sense; the total and
  // the reason it is off are shown above it.
  App._cryptoTxCheckCalm = function (type, holdingId) {
    const holding = (S.cryptoHoldings || []).find(h => h.id === holdingId)
    const btn = document.getElementById('crypto-tx-save')
    if (!btn || !holding) return
    const raw = id => String(document.getElementById(id)?.value ?? '').trim()
    const units = Number(raw('crypto-tx-units') || 0)
    const price = Number(raw('crypto-tx-price') || 0)
    const fee = Number(raw('crypto-tx-fee') || 0)
    let msg = ''
    if (type === 'adjust') {
      if (raw('crypto-tx-units') === '' || units < 0) msg = 'ใส่จำนวนใหม่ทั้งหมด'
      else if (!raw('crypto-tx-note')) msg = 'ใส่เหตุผลที่ปรับจำนวน'
    } else {
      if (!(units > 0)) msg = 'ใส่จำนวนเหรียญ'
      else if (raw('crypto-tx-price') === '' || price < 0) msg = 'ใส่ราคาต่อเหรียญ'
      else if (fee < 0) msg = 'ค่าธรรมเนียมต้องไม่ติดลบ'
      else if (type === 'sell' && units > Number(holding.units || 0) + 1e-9) msg = 'ขายเกินจำนวนที่ถืออยู่ไม่ได้'
      const total = type === 'buy' ? units * price + fee : units * price - fee
      const out = document.getElementById('crypto-tx-total')
      if (out) out.textContent = units > 0 && raw('crypto-tx-price') !== '' ? (S.settings?.hideMoney ? money(Math.round(total * 100) / 100) : plainMoney(Math.round(total * 100) / 100)) : '—'
      const wallet = type === 'buy' ? walletById(raw('crypto-tx-wallet')) : null
      if (!msg && wallet && Number(wallet.balance || 0) < Math.round(total * 100) / 100) msg = 'ยอดเงินในกระเป๋าที่เลือกไม่พอ'
    }
    btn.disabled = !!msg
    const m = document.getElementById('crypto-tx-msg')
    if (m) m.textContent = msg
  }

  App.openCryptoPortfolioDetail = function(selectedHoldingId = '') {
    ensureCryptoState()
    App.maybeAutoSyncCryptoPrices?.('portfolio-open')
    return openCryptoPortfolioCalm()
  }

  // ── Calm Minimal wallets list (spec §4.4) ──────────────────────────────
  // Large title → net worth → asset/liability bar coloured by wallet dots →
  // segmented filter → grouped wallet rows. Only behind the ui-v2 flag.
  const WALLET_SEGMENTS = [['all', 'ทั้งหมด'], ['account', 'บัญชี'], ['card', 'บัตร'], ['invest', 'ลงทุน']]
  const WALLET_DEFAULT_COLOR = { credit: '#DC2626', bnpl: '#DC2626', gold: '#D97706', fcd: '#D97706', crypto: '#D97706' }
  const safeColor = c => /^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : ''
  App._walletDotColor = w => safeColor(w?.color) || WALLET_DEFAULT_COLOR[w?.type] || '#2563EB'

  App._calmWalletRow = function (w) {
    const I = window.MTIcons
    const reorder = Boolean(S._walletReorderMode)
    const hide = Boolean(S.settings?.hideMoney)
    const color = App._walletDotColor(w)
    const id = jsArg ? jsArg(w.id) : JSON.stringify(String(w.id))
    let sub = App._walletTypeLabel ? App._walletTypeLabel(w.type) : w.type
    // money() drops the sign, so an overdrawn account showed as a positive
    // amount told apart only by colour; write the minus out.
    let value = `${Number(w.balance || 0) < 0 && !S.settings?.hideMoney ? '-' : ''}${money(Number(w.balance || 0))}`
    let valueCls = Number(w.balance || 0) < 0 ? ' cm-out' : ''
    let small = ''
    let smallCls = ''
    let open = `App.openWalletDetail(${id})`
    if (w.type === 'credit') {
      const owed = creditDebtBalance(w) + Number(App._getUnpostedInstallmentDebt?.(w.id) || 0)
      const limit = App.getCreditLimitForCard ? App.getCreditLimitForCard(w) : Number(w.limit || 0)
      const due = App.getCreditCardDueInfo?.(w)
      const avail = App.getAvailableCreditForCard ? App.getAvailableCreditForCard(w) : Math.max(0, limit - owed)
      const days = Number(due?.daysLeft)
      sub = due ? `ครบกำหนด ${due.dueStr} · ${days === 0 ? 'วันนี้' : days < 0 ? `เลยมา ${-days} วัน` : `อีก ${days} วัน`}` : (limit ? 'บัตรเครดิต' : 'ยังไม่ได้ตั้งวงเงิน')
      value = owed > 0 && !hide ? `-${money(owed)}` : money(owed)
      valueCls = owed > 0 ? ' cm-out' : ''
      // Past the limit "เหลือ ฿0" hid by how much (P1-17).
      const limitUsed = creditDebtBalance(w) + Number(App.getInstallmentLimitHold?.(w) || 0)
      const over = limit > 0 ? Math.round((limitUsed - limit) * 100) / 100 : 0
      if (limit) small = over > 0 && !hide ? `เกินวงเงิน ${money(over)}` : `เหลือ ${money(avail)}`
      if (limit && over > 0 && !hide) smallCls = ' class="cm-out"'
      open = `App.openCCDetail(${id})`
    } else if (w.type === 'bnpl') {
      const used = typeof BNPL !== 'undefined' ? Number(BNPL.calc?.getUsedCredit?.(w) || 0) : 0
      value = used > 0 && !hide ? `-${money(used)}` : money(used)
      valueCls = used > 0 ? ' cm-out' : ''
    } else if (['gold', 'fcd', 'crypto'].includes(w.type)) {
      const units = Number(w.units || 0)
      const price = App._investmentUnitPriceTHB ? App._investmentUnitPriceTHB(w) : 0
      const unit = w.type === 'gold' ? 'บาททอง' : (w.symbol || 'หน่วย')
      value = money(App._investmentValueTHB ? App._investmentValueTHB(w) : price * units)
      valueCls = ''
      sub = hide ? sub : `${Number(units).toLocaleString('en-US', { maximumFractionDigits: 4 })} ${unit}`
      small = price ? `${money(price)}/หน่วย` : 'ยังไม่ Sync'
    } else if (!hide && typeof Calc.getUpcomingReservedByWallet === 'function') {
      const reserved = Number(Calc.getUpcomingReservedByWallet(S, w.id) || 0)
      if (reserved > 0) {
        const usable = Calc.getWalletAvailableBalance ? Calc.getWalletAvailableBalance(S, w) : Number(w.balance || 0) - reserved
        small = `ใช้ได้ ${usable < 0 && !hide ? '-' : ''}${money(usable)}`
      }
    }
    const attrs = `data-wallet-id="${esc(w.id)}" data-wallet-type="${esc(w.type)}" style="--wallet-color:${esc(color)}"`
    const main = `${I.tile(I.iconFor(w, 'wallet'), { size: 'sm', dot: color })}
      <span class="cm-row-main"><span class="cm-row-title">${esc(w.name || '')}</span><span class="cm-row-sub">${esc(sub)}</span></span>
      <span class="cm-row-value${valueCls}">${value}${small ? `<small${smallCls}>${esc(small)}</small>` : ''}</span>`
    if (reorder) {
      return `<div class="cm-row wallet-row wallet-drag-item" ${attrs}>${main}<span class="wallet-drag-handle cm-drag" role="button" aria-label="ลากเพื่อจัดเรียง ${esc(w.name || '')}" ontouchstart="App._walletDragStart(event,${id})" onmousedown="App._walletDragStart(event,${id})">${I.glyph('drag', 20)}</span></div>`
    }
    if (w.archived) {
      return `<div class="cm-row wallet-row-hidden" ${attrs}><button type="button" class="wallet-row wallet-row-open" onclick="${open}">${main}</button><button type="button" class="cm-btn ghost mini" aria-label="เลิกซ่อน ${esc(w.name || '')}" onclick="App.unhideWallet(${id})">เลิกซ่อน</button></div>`
    }
    return `<button type="button" class="cm-row wallet-row" ${attrs} onclick="${open}">${main}<span class="cm-chev">${I.glyph('chevR', 18)}</span></button>`
  }

  App._setWalletSegment = function (seg) {
    S.walletSegment = WALLET_SEGMENTS.some(([k]) => k === seg) ? seg : 'all'
    App.renderWallets()
  }

  App._renderWalletsCalm = function (content, { assets, credits, bnpls, invests, position, crypto, hidden = [] }) {
    const I = window.MTIcons
    const hide = Boolean(S.settings?.hideMoney)
    const reorder = Boolean(S._walletReorderMode)
    const seg = WALLET_SEGMENTS.some(([k]) => k === S.walletSegment) ? S.walletSegment : 'all'
    const showBnpl = BNPL_FEATURE_ENABLED || bnpls.length
    const sum = list => list.reduce((t, w) => t + Number(w.balance || 0), 0)
    // `anchor` is the id App._scrollToWalletSection() and the home/notification links aim at.
    const label = (text, total, anchor) => `<div class="cm-label"${anchor ? ` id="${anchor}" data-wallet-group="${anchor.replace('wallet-anchor-', '')}"` : ''}><span>${esc(text)}</span>${total == null ? '' : `<span class="cm-num">${total}</span>`}</div>`
    const card = list => `<div class="cm-card wallet-list-card">${list.map(App._calmWalletRow).join('')}</div>`
    const empty = (text, action, onclick) => `<div class="cm-card pad wallet-empty-row"><span class="cm-row-sub">${esc(text)}</span>${action ? `<button type="button" class="cm-btn ghost sm" onclick="${onclick}">${esc(action)}</button>` : ''}</div>`
    const gold = (S.marketPrices || {}).thaiGold || (S.marketPrices || {}).auroraGold
    const goldUpdated = gold?.fetchedAt ? new Date(gold.fetchedAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : ''
    const goldNote = invests.some(w => w.type === 'gold') || gold
      ? `<p class="cm-caption wallet-market-note">ราคาทองรูปพรรณรับซื้อ ${gold?.jewelryBuy ? `${esc(plainMoney(gold.jewelryBuy))}/บาททอง` : 'ยังไม่ Sync'}${goldUpdated ? ` · อัปเดต ${esc(goldUpdated)}` : ''}</p>` : ''
    const cryptoRow = `<button type="button" class="cm-row wallet-row" onclick="App.openCryptoPortfolioDetail()">${I.tile('crypto', { size: 'sm', dot: '#D97706' })}
      <span class="cm-row-main"><span class="cm-row-title">Crypto Portfolio</span><span class="cm-row-sub">${crypto.holdings.length ? `${crypto.holdings.length} เหรียญ` : 'ยังไม่มีเหรียญ'}</span></span>
      <span class="cm-row-value">${money(crypto.totalValueTHB)}</span><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>`

    // Money accounts cannot really be below zero: something was not recorded.
    const below = assets.filter(w => Number(w.balance || 0) < -0.005).length
    const negativeNote = below ? `<button type="button" class="cm-banner warn wallet-negative" onclick="App.openBalanceReconcileScreen()">${I.glyph('warn', 20)}<span>${below} กระเป๋าติดลบ ยอดจริงอาจไม่ตรง</span><b>ปรับยอด</b></button>` : ''

    const groups = []
    if (seg === 'all' || seg === 'account') {
      groups.push(label('บัญชีและเงินสด', assets.length ? money(sum(assets)) : null, 'wallet-anchor-assets')
        + (assets.length ? card(assets) : empty('ยังไม่มีบัญชี', 'เพิ่มกระเป๋า', 'App.openWalletForm(null)')) + (reorder ? '' : negativeNote))
    }
    if (seg === 'all' || seg === 'card') {
      groups.push(label('บัตรเครดิต', null, 'wallet-anchor-credits') + (credits.length ? card(credits) : empty('ยังไม่มีบัตรเครดิต', 'เพิ่มบัตรเครดิต', "App.openWalletForm(null);App._selectWalletType?.('credit')")))
      if (showBnpl) groups.push(label('BNPL', null, 'wallet-anchor-bnpl') + (bnpls.length ? card(bnpls) : empty(BNPL_FEATURE_ENABLED ? 'ยังไม่มีกระเป๋า BNPL' : 'พบข้อมูล BNPL เดิม')))
    }
    if (seg === 'all' || seg === 'invest') {
      groups.push(label('การลงทุน', null, 'wallet-anchor-invest') + `<div class="cm-card wallet-list-card">${invests.map(App._calmWalletRow).join('')}${reorder ? '' : cryptoRow}</div>`
        + (invests.length ? '' : '<p class="cm-caption wallet-invest-hint">เพิ่มทองหรือเงินฝากต่างประเทศเพื่อดูราคาอ้างอิง</p>') + goldNote)
    }

    // Hidden wallets still count in the totals above, so they stay reachable here.
    const segOf = w => w.type === 'credit' || w.type === 'bnpl' ? 'card' : ['gold', 'fcd'].includes(w.type) ? 'invest' : 'account'
    const hiddenRows = reorder ? [] : hidden.filter(w => seg === 'all' || segOf(w) === seg)

    // What belongs to the cards but is not a wallet: points, benefits, shared limits, installments.
    if (!reorder && (seg === 'all' || seg === 'card')) groups.push(App._moreCardSections().map(App._moreSectionHtml).join(''))
    if (hiddenRows.length) groups.push(label(`กระเป๋าที่ซ่อน · ${hiddenRows.length}`, null) + card(hiddenRows))

    // Asset/liability bar: one segment per positive wallet in its dot colour,
    // then liabilities. Values are hidden with the rest of the money.
    const valued = [...assets, ...invests, ...hidden.filter(w => segOf(w) !== 'card')].map(w => ({ w, v: Math.max(0, Number(App._walletValueTHB ? App._walletValueTHB(w) : w.balance) || 0) })).filter(x => x.v > 0)
    if (crypto.totalValueTHB > 0) valued.push({ w: { color: '#D97706' }, v: Number(crypto.totalValueTHB) })
    const liab = Math.max(0, Number(position.liabilities || 0))
    const net = Number(position.netWorth ?? position.net ?? 0)
    const total = valued.reduce((t, x) => t + x.v, 0) + liab
    const bar = total > 0 ? `<div class="wallet-split-bar" aria-hidden="true">${valued.map(x => `<i style="flex-grow:${x.v};--wallet-color:${esc(App._walletDotColor(x.w))}"></i>`).join('')}${liab ? `<i class="liab" style="flex-grow:${liab}"></i>` : ''}</div>` : ''

    const actions = reorder
      ? `<button type="button" class="cm-btn sm" onclick="App._toggleWalletReorder()">เสร็จ</button>`
      : `<button type="button" class="wallet-head-btn" aria-label="เพิ่มกระเป๋า" onclick="App.openWalletForm(null)">${I.glyph('plus', 20)}</button>
         <button type="button" class="wallet-head-btn" aria-label="ตัวเลือกกระเป๋าเงิน" aria-haspopup="dialog" onclick="App.openWalletsMenu()">${I.glyph('dots', 20)}</button>
         ${App._avatarSlot()}`

    content.innerHTML = `<div class="wallets-calm${reorder ? ' is-reordering' : ''}">
      <div class="wallets-calm-head">
        <div class="wallets-title-row"><h1 class="cm-title">กระเป๋าเงิน</h1><div class="wallets-head-actions">${actions}</div></div>
        <div class="wallets-net">
          <span class="cm-caption">สินทรัพย์สุทธิ</span>
          <div class="cm-hero md">${hide ? '฿*****' : `${net < 0 ? '-' : ''}<span class="cm-baht">฿</span>${esc(plainMoney(Math.abs(net)).replace(/^-?฿/, ''))}`}</div>
          ${bar}
          <div class="wallets-net-legend"><span><i class="cm-dot assets"></i>สินทรัพย์ ${money(position.assets)}</span><span><i class="cm-dot liab"></i>หนี้สิน ${money(position.liabilities)}</span></div>
        </div>
      </div>
      ${reorder ? '<p class="cm-caption wallets-reorder-hint">ลากที่จับด้านขวาเพื่อจัดเรียงในกลุ่มเดียวกัน</p>' : `<div class="cm-seg wallets-seg" role="group" aria-label="กรองกระเป๋า">${WALLET_SEGMENTS.map(([k, l]) => `<button type="button" aria-pressed="${seg === k}" onclick="App._setWalletSegment('${k}')">${l}</button>`).join('')}</div>`}
      ${groups.join('')}
    </div>`
  }

  App.renderWallets = function() {
    ensureCryptoState()
    const wallets = visibleWallets()
    const assets = wallets.filter(w => ['bank','cash','ewallet','saving'].includes(w.type))
    const credits = wallets.filter(w => w.type === 'credit')
    const bnpls = wallets.filter(w => w.type === 'bnpl')
    const invests = wallets.filter(w => ['gold','fcd'].includes(w.type))
    const cryptoSummary = App.getCryptoPortfolioSummary()
    const walletPosition = App.getFinancialPosition()
    const summaryEl = document.getElementById('wallets-summary')
    const content = document.getElementById('wallets-content')
    if (!content) return
    if (summaryEl) summaryEl.innerHTML = ''
    App._renderWalletsCalm(content, { assets, credits, bnpls, invests, position: walletPosition, crypto: cryptoSummary, hidden: (S.wallets || []).filter(w => w.archived && !w.hiddenFromWalletList && w.type !== 'crypto') })
    App._headerB('page-wallets', { title: 'กระเป๋าเงิน', figure: () => money(App.getFinancialPosition().netWorth) })
  }

  App._scrollToWalletSection = function(anchorId) {
    // Calm has no crypto section: the portfolio row sits at the end of the investment group.
    if (anchorId === 'wallet-anchor-crypto' && !document.getElementById(anchorId)) anchorId = 'wallet-anchor-invest'
    // Calm shows one segment at a time; a group outside it is only on the "all" segment.
    if (!document.getElementById(anchorId) && document.querySelector('#wallets-content .wallets-calm') && S.walletSegment && S.walletSegment !== 'all') {
      S.walletSegment = 'all'
      App.renderWallets()
    }
    const target = document.getElementById(anchorId)
    const scrollEl = document.getElementById('wallets-content')
    if (!target || !scrollEl) return
    const scrollRect = scrollEl.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    const targetTopInScroll = scrollEl.scrollTop + targetRect.top - scrollRect.top
    const scrollPaddingTop = parseFloat(getComputedStyle(scrollEl).paddingTop || '0') || 0
    const breathingRoom = 8
    const offsetInScroll = Math.max(0, targetTopInScroll - scrollPaddingTop - breathingRoom)
    scrollEl.scrollTo({ top: offsetInScroll, behavior: 'smooth' })
    document.querySelectorAll('.wallet-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.target === anchorId)
      if (btn.dataset.target === anchorId) {
        btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
      }
    })
  }

  // ── Wallet Drag-to-Reorder ─────────────────────────────────────
  App._toggleWalletReorder = function() {
    _migrateWalletOrder()
    S._walletReorderMode = !S._walletReorderMode
    App.renderWallets()
  }

  // Map wallet type → section group (must match renderWallets grouping)
  function _walletGroup(type) {
    if (['bank','cash','ewallet','saving'].includes(type)) return 'asset'
    if (type === 'credit') return 'credit'
    if (type === 'bnpl') return 'bnpl'
    if (['gold','fcd'].includes(type)) return 'invest'
    return 'other'
  }

  App._walletDrag = { id: null, type: null, ghost: null, startY: 0, startX: 0, currentTarget: null }

  App._walletDragStart = function(e, walletId) {
    e.preventDefault()
    e.stopPropagation()
    const w = (S.wallets || []).find(x => x.id === walletId)
    if (!w) return
    const d = App._walletDrag
    d.id = walletId
    d.type = w.type
    const touch = e.touches?.[0] || e
    d.startX = touch.clientX
    d.startY = touch.clientY

    const card = document.querySelector(`[data-wallet-id="${walletId}"]`)
    if (!card) return
    const rect = card.getBoundingClientRect()
    d.ghost = card.cloneNode(true)
    // Remove handle from ghost to avoid recursive drag
    d.ghost.querySelector?.('.wallet-drag-handle')?.remove()
    d.ghost.className += ' wallet-drag-ghost'
    d.ghost.style.cssText = `width:${rect.width}px;height:${rect.height}px;position:fixed;top:${rect.top}px;left:${rect.left}px;z-index:9999;opacity:.88;pointer-events:none;box-shadow:0 8px 28px rgba(0,0,0,.3);transform:scale(1.02);border-radius:12px;overflow:hidden;`
    document.body.appendChild(d.ghost)
    card.style.opacity = '0.3'

    document.addEventListener('touchmove', App._walletDragMove, { passive: false })
    document.addEventListener('touchend', App._walletDragEnd, { once: true })
    document.addEventListener('touchcancel', App._walletDragEnd, { once: true })
    document.addEventListener('mousemove', App._walletDragMove)
    document.addEventListener('mouseup', App._walletDragEnd, { once: true })
  }

  App._walletDragMove = function(e) {
    e.preventDefault()
    const d = App._walletDrag
    if (!d.id || !d.ghost) return
    const touch = e.touches?.[0] || e
    const dy = touch.clientY - d.startY
    const card = document.querySelector(`[data-wallet-id="${d.id}"]`)
    if (card) {
      const rect = card.getBoundingClientRect()
      d.ghost.style.top = `${rect.top + dy}px`
    }

    // Find card under cursor
    d.ghost.style.pointerEvents = 'none'
    const el = document.elementFromPoint(touch.clientX, touch.clientY)
    const targetCard = el?.closest('[data-wallet-id]')
    const targetId = targetCard?.dataset?.walletId
    const targetType = targetCard?.dataset?.walletType

    document.querySelectorAll('.wallet-drag-over').forEach(el => el.classList.remove('wallet-drag-over'))
    if (targetId && targetId !== d.id && targetType && _walletGroup(targetType) === _walletGroup(d.type)) {
      targetCard.classList.add('wallet-drag-over')
      d.currentTarget = targetId
    } else {
      d.currentTarget = null
    }
  }

  App._walletDragEnd = function() {
    const d = App._walletDrag
    document.removeEventListener('touchmove', App._walletDragMove)
    document.removeEventListener('mousemove', App._walletDragMove)
    // The other end events were added { once: true }: drop the ones that did not fire (P2-8).
    document.removeEventListener('touchend', App._walletDragEnd)
    document.removeEventListener('touchcancel', App._walletDragEnd)
    document.removeEventListener('mouseup', App._walletDragEnd)

    d.ghost?.remove()
    d.ghost = null

    const srcCard = document.querySelector(`[data-wallet-id="${d.id}"]`)
    if (srcCard) srcCard.style.opacity = ''
    document.querySelectorAll('.wallet-drag-over').forEach(el => el.classList.remove('wallet-drag-over'))

    if (d.currentTarget && d.currentTarget !== d.id) {
      App._walletReorderApply(d.id, d.currentTarget)
    }

    d.id = null; d.type = null; d.currentTarget = null
  }

  // Wallets header ⋯ (P2-8): the three less-used actions, each with a label.
  App.openWalletsMenu = function() {
    App.openActionSheet({
      title: 'กระเป๋าเงิน',
      actions: [
        { label: 'อัปเดตราคา', icon: 'refresh', run: () => App.refreshMarketPrices?.() },
        { label: 'ปรับยอดตามยอดจริง', icon: 'edit', run: () => App.openBalanceReconcileScreen?.() },
        { label: 'จัดเรียงกระเป๋า', icon: 'sort', run: () => App._toggleWalletReorder?.() },
      ],
    })
  }

  App._walletReorderApply = function(fromId, toId) {
    _migrateWalletOrder()
    const fromW = (S.wallets || []).find(w => w.id === fromId)
    if (!fromW) return
    // Get wallets in the same visual group, sorted by current order
    const group = visibleWallets().filter(w => _walletGroup(w.type) === _walletGroup(fromW.type))
    const fromIdx = group.findIndex(w => w.id === fromId)
    const toIdx   = group.findIndex(w => w.id === toId)
    if (fromIdx < 0 || toIdx < 0) return

    const reordered = [...group]
    const [moved] = reordered.splice(fromIdx, 1)
    reordered.splice(toIdx, 0, moved)
    reordered.forEach((w, i) => { w.order = i * 10 })

    try { persist() } catch (_) {}
    App.renderWallets()
  }

  // Run migration on startup
  _migrateWalletOrder()

  ensureCryptoState()
  const migrated = migrateLegacyCryptoWallets()
  syncCryptoAssetActiveFlags()
  if (migrated) {
    try { App.recalculateWalletBalances?.({ save: false, recordSnapshot: true }) } catch (_) {}
    persist()
  }
})()

