/* ============================================================
   Mobile shell sync
   Keep FAB visibility and body page classes aligned
   ============================================================ */
;(function(){
  const syncChrome = () => {
    const isDashboard = S.page === 'dashboard'
    App._syncPageChrome?.(S.page)
    document.body.classList.toggle('is-dashboard', isDashboard)
    document.body.classList.toggle('is-transactions', S.page === 'transactions')
    document.body.classList.toggle('is-wallets', S.page === 'wallets')
    document.body.classList.toggle('is-reports', S.page === 'reports')
    document.body.classList.toggle('is-more', S.page === 'more')
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncChrome, { once: true })
  } else {
    syncChrome()
  }
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 0)
  raf(syncChrome)
})();

