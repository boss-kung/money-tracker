// App states the crawl can open every screen in (crawl.js --state NAME). The default demo data only
// shows one state of each screen; these reach the CSS for empty lists, first launch, missing data,
// offline, scrolled headers, hidden amounts, reduced motion and landscape.
// Each state may set:
//   context  extra Playwright context options (viewport, reducedMotion)
//   setup    a page expression run after boot, before the screen opens (changes S in memory only)
//   after    a page expression run after the screen opens
//   offline  true to take the context offline after boot
const KEEP_EMPTY = ['transactions', 'recurring', 'upcomingBills', 'budgets', 'incomeBudgets', 'goals', 'privileges', 'splitBills',
  'splitPeople', 'loans', 'bnplPlans', 'cryptoHoldings', 'cryptoTransactions', 'rewardLedger', 'ccBenefitRules', 'merchants',
  'creditLimitGroups', 'rewardAccounts', 'netWorthSnapshots', 'investmentSnapshots']
const clear = keys => `for (const k of ${JSON.stringify(keys)}) S[k] = [];`
const recalc = `try { App.recalculateWalletBalances({ save: false }) } catch (_) {}`
const render = `try { App.showPage(S.page || 'dashboard') } catch (_) {}`

const STATES = {
  default: {},
  // the user has wallets but nothing else yet: every list shows its empty state
  empty: { setup: `${clear(KEEP_EMPTY)} ${recalc} ${render}` },
  // first launch: no wallets either
  fresh: { setup: `${clear([...KEEP_EMPTY, 'wallets'])} S.categories = S.categories || {}; ${recalc} ${render}` },
  // data the demo lacks: loans (open, partly repaid, overdue, settled), a second credit card, a BNPL wallet with a plan,
  // an over-budget category, an overdue bill, a goal reached, crypto trades
  rich: {
    setup: `(() => {
      const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10) }
      const bank = (S.wallets.find(w => w.type === 'bank') || S.wallets[0]).id
      try {
        const a = LoanStore.create({ borrowerName: 'เพื่อน A', amount: 5000, walletId: bank, date: d(-40), dueDate: d(-5), note: 'ค่าตั๋ว' })
        LoanStore.addRepayment?.(a.id, { amount: 2000, walletId: bank, date: d(-20) })
        LoanStore.create({ borrowerName: 'เพื่อน B', amount: 1200, walletId: bank, date: d(-3), dueDate: d(30) })
        const c = LoanStore.create({ borrowerName: 'เพื่อน C', amount: 800, walletId: bank, date: d(-60) })
        LoanStore.addRepayment?.(c.id, { amount: 800, walletId: bank, date: d(-30) })
      } catch (_) {}
      const cc = S.wallets.find(w => w.type === 'credit')
      if (cc) S.wallets.push({ ...cc, id: 'crawl_cc2', name: 'Second Card', color: '#0E7490', balance: 0, openingBalance: 0, ccBilling: undefined, creditLimitGroupId: '', rewardAccountId: '' })
      const bw = { id: 'crawl_bnpl', name: 'Pay Later', type: 'bnpl', icon: '', color: '#0F766E', balance: 0, openingBalance: 0, limit: 20000, payDay: 5 }
      S.wallets.push(bw)
      const tx = { id: 'crawl_bnpl_tx', type: 'expense', amount: 9000, walletId: bw.id, categoryId: 'shopping', date: d(-35), note: 'มือถือ', merchant: 'Shop', createdAt: new Date().toISOString() }
      S.transactions.unshift(tx)
      try { BNPL.store.createPlan({ walletId: bw.id, txId: tx.id, merchant: 'Shop', purchaseDate: d(-35), totalAmount: 9000, installments: 3 }, { save: false }) } catch (_) {}
      if (S.budgets[0]) S.budgets[0].monthlyLimit = 1
      if (S.upcomingBills[0]) S.upcomingBills[0].dueDate = d(-3)
      if (S.goals[0]) S.goals[0].currentAmount = S.goals[0].targetAmount
      const h = S.cryptoHoldings[0]
      if (h) { h.units = 0.05; h.averageCostTHB = 2000000; S.cryptoTransactions.push({ id: 'crawl_ctx', assetId: h.assetId, holdingId: h.id, side: 'buy', units: 0.05, priceTHB: 2000000, feeTHB: 0, date: d(-10), createdAt: new Date().toISOString() }) }
      ${recalc} ${render}
    })()`,
  },
  // amounts hidden with the eye toggle
  hidden: { setup: `try { if (!S.settings.hideMoney) App.toggleHideMoney() } catch (_) {}` },
  // no network: sync, price refresh and the offline indicator
  offline: { offline: true, setup: `window.dispatchEvent(new Event('offline')); try { App._syncOfflineIndicator?.() } catch (_) {}` },
  // scrolled to the bottom: collapsed header B, sticky bars, the end of long lists
  scrolled: {
    after: `(() => { for (const el of document.querySelectorAll('*')) { const s = getComputedStyle(el); if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 8 && el.getClientRects().length) { el.scrollTop = el.scrollHeight; el.dispatchEvent(new Event('scroll')) } } window.scrollTo(0, document.body.scrollHeight) })()`,
  },
  reduced: { context: { reducedMotion: 'reduce' } },
  landscape: { context: { viewport: { width: 956, height: 440 } } },
}
module.exports = { STATES }
