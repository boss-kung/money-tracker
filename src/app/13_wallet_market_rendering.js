/* ============================================================
   Wallet market rendering + Gold Traders hardening
   ============================================================ */
;(function(){
  const INVEST_TYPES = new Set(['gold','crypto','fcd']);
  const GOLD_API_URL = 'https://api.chnwt.dev/thai-gold-api/latest';
  const isInvest = w => INVEST_TYPES.has(w?.type);
  const walletTypeLabel = type => ({ bank:'ธนาคาร', cash:'เงินสด', ewallet:'E-Wallet', saving:'ออมทรัพย์', credit:'บัตรเครดิต', gold:'ทองคำ', crypto:'Crypto', fcd:'เงินฝากต่างประเทศ', bnpl:'BNPL' })[type] || type || 'กระเป๋า';
  App._walletTypeLabel = App._walletTypeLabel || walletTypeLabel;

  function netWorthGroups(){
    const wallets = S.wallets || [];
    const assets = wallets.filter(w => ['bank','cash','ewallet','saving'].includes(w.type));
    const liabilities = wallets.filter(w => w.type === 'credit');
    const investments = wallets.filter(w => isInvest(w));
    const sumAssets = assets.reduce((s,w)=>s+Math.max(0, Number(w.balance||0)),0);
    const sumInvest = investments.reduce((s,w)=>s+Math.max(0, App._investmentValueTHB(w) || Number(w.balance||0)),0);
    const debt = liabilities.reduce((s,w)=>s+creditDebtBalance(w),0);
    return { assets, liabilities, investments, assetTotal: sumAssets + sumInvest, liabilityTotal: debt, netTotal: sumAssets + sumInvest - debt };
  }
  Calc.getWalletGroups = () => netWorthGroups();

  function normaliseGoldPayload(raw){
    if (window.MTGoldMarket?.normaliseGoldPayload) return window.MTGoldMarket.normaliseGoldPayload(raw)
    let json = raw; if (typeof raw === 'string') { const trimmed = raw.trim(); try { json = JSON.parse(trimmed); } catch { const m = trimmed.match(/^[^(]+\((.*)\);?$/s); if (m) json = JSON.parse(m[1]); else return null; } }
    const root = json?.response || json?.data || json || {}; const price = root.price || root.prices || {}; const gold = price.gold || root.gold || {}; const goldBar = price.gold_bar || price.goldBar || root.gold_bar || root.goldBar || {}; const n = v => Number(String(v ?? '').replace(/,/g,'').replace(/[^\d.\-]/g,'')) || 0;
    const jewelryBuy = n(root.jewelryBuy || root.jewelry_buy || gold.buy || gold.bid || root.gold_buy); const jewelrySell = n(root.jewelrySell || root.jewelry_sell || gold.sell || gold.ask || root.gold_sell); const barBuy = n(root.barBuy || root.bar_buy || goldBar.buy || goldBar.bid); const barSell = n(root.barSell || root.bar_sell || goldBar.sell || goldBar.ask); if (!jewelryBuy && !barBuy) return null;
    return { ok:true, source: root.source || json.source || 'Thai Gold API / Gold Traders Association', url: root.url || json.url || GOLD_API_URL, fetchedAt: root.fetchedAt || json.fetchedAt || new Date().toISOString(), latestDate: root.update_date || root.latestDate || json.latestDate || '', latestTime: root.update_time || root.latestTime || json.latestTime || '', jewelryBuy: jewelryBuy || barBuy, jewelrySell, barBuy, barSell };
  }
  // Cache the last good gold payload so a temporarily-empty upstream (the API crawls
  // goldtraders.or.th and sometimes returns blank prices) doesn't force a fall-through to
  // flaky public CORS proxies. Fresh cache also lets us skip the proxies entirely → clean console.
  const GOLD_CACHE_KEY = 'MT_GOLD_LAST';
  const GOLD_CACHE_FRESH_MS = 12 * 60 * 60 * 1000; // 12h
  function _readGoldCache(){ try { const o = JSON.parse(localStorage.getItem(GOLD_CACHE_KEY) || 'null'); return (o && o.data?.jewelryBuy) ? o : null; } catch { return null; } }
  function _writeGoldCache(data){ try { localStorage.setItem(GOLD_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data })); } catch (_) {} }
  App._fetchThaiGoldViaSource = async function(){
    if (window.MTGoldMarket?.fetchThaiGoldViaSource) {
      return window.MTGoldMarket.fetchThaiGoldViaSource({
        fetchImpl: window.fetch?.bind(window),
        fetchJsonp: App._fetchJsonp,
        storage: window.localStorage,
      })
    }
    const customProxy = String(window.MT_GOLD_PROXY_URL || localStorage.getItem('MT_GOLD_PROXY_URL') || '').trim();
    if (customProxy) { try { const payload = await App._fetchJsonp(customProxy); const data = normaliseGoldPayload(payload); if (data?.jewelryBuy) { _writeGoldCache(data); return { ...data, fetchedVia:'apps-script-proxy' }; } } catch (_) {} }
    // Primary: direct fetch. api.chnwt.dev now sends `access-control-allow-origin: *`, so no proxy needed.
    try { const r = await fetch(GOLD_API_URL, { cache:'no-store' }); if (r.ok) { const data = normaliseGoldPayload(await r.json()); if (data?.jewelryBuy) { _writeGoldCache(data); return { ...data, fetchedVia:'direct-api' }; } } } catch (_) {}
    // Direct fetch reachable but returned blank prices (upstream crawl empty). If we have a recent
    // cached price, serve it and skip the public proxies — avoids needless console errors.
    const cached = _readGoldCache();
    if (cached && (Date.now() - cached.savedAt) < GOLD_CACHE_FRESH_MS) return { ...cached.data, fetchedVia:'cache' };
    // Last resort: public CORS proxies (only public gold data passes through — no personal/financial data).
    // To avoid these entirely, set window.MT_GOLD_PROXY_URL to your own Apps Script proxy.
    for (const url of ['https://api.allorigins.win/raw?url=' + encodeURIComponent(GOLD_API_URL), 'https://corsproxy.io/?' + encodeURIComponent(GOLD_API_URL)]) { try { const r = await fetch(url, { cache:'no-store' }); if (r.ok) { const data = normaliseGoldPayload(await r.text()); if (data?.jewelryBuy) { _writeGoldCache(data); return { ...data, fetchedVia:'public-proxy' }; } } } catch (_) {} }
    // Everything failed — fall back to any cached value regardless of age rather than returning nothing.
    if (cached) return { ...cached.data, fetchedVia:'cache-stale' };
    return null;
  };

})();

