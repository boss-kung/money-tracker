/* ============================================================
   Focused motion + UX refinements requested in May 2026
   Non-invasive wrappers around the final render paths.
   ============================================================ */
;(function () {
  if (typeof App === 'undefined' || typeof S === 'undefined') return

  const nextFrame = fn => requestAnimationFrame(() => requestAnimationFrame(fn))
  const monthDirection = (from, to) => {
    if (!from || !to || from === 'all' || to === 'all' || from === to) return 'next'
    return String(to).localeCompare(String(from)) > 0 ? 'next' : 'prev'
  }
  const cssEscape = value => window.CSS?.escape ? CSS.escape(String(value)) : String(value).replace(/["\\]/g, '\\$&')

  // The transaction month switch blurs the list in (motion block, spec §6.1);
  // the old slide-out/slide-in wrapper here was removed with it.

  let paidBillId = ''
  const prevConfirmUpcomingBillPayment = App.confirmUpcomingBillPayment?.bind(App)
  App.confirmUpcomingBillPayment = function (billId, ...rest) {
    paidBillId = billId
    return prevConfirmUpcomingBillPayment?.(billId, ...rest)
  }
  const prevOpenUpcomingBillsScreen = App.openUpcomingBillsScreen?.bind(App)
  App.openUpcomingBillsScreen = function (...args) {
    prevOpenUpcomingBillsScreen?.(...args)
    if (!paidBillId) return
    nextFrame(() => {
      document.querySelector(`.upcoming-bill-card[data-bill-id="${cssEscape(paidBillId)}"], .bill-row[data-bill-id="${cssEscape(paidBillId)}"]`)?.classList.add('mt-paid-complete')
      paidBillId = ''
    })
  }

  let toggledRecurringId = ''
  const prevToggleRecurring = App.toggleRecurring?.bind(App)
  App.toggleRecurring = function (id, ...rest) {
    toggledRecurringId = id
    return prevToggleRecurring?.(id, ...rest)
  }
  const prevOpenRecurringScreen = App.openRecurringScreen?.bind(App)
  App.openRecurringScreen = function (...args) {
    prevOpenRecurringScreen?.(...args)
    if (!toggledRecurringId) return
    nextFrame(() => {
      document.querySelector(`.recurring-item[data-recurring-id="${cssEscape(toggledRecurringId)}"], .rec-row[data-recurring-id="${cssEscape(toggledRecurringId)}"]`)?.classList.add('mt-recurring-state')
      toggledRecurringId = ''
    })
  }

  const rewardSnapshots = new Map()
  const prevOpenCCDetail = App.openCCDetail?.bind(App)
  App.openCCDetail = function (cardId, ...rest) {
    const before = rewardSnapshots.get(cardId) || []
    prevOpenCCDetail?.(cardId, ...rest)
    nextFrame(() => {
      const values = [...document.querySelectorAll('.cc-detail-screen .reward-grid .reward-tile strong, .cc-detail-screen .cc-benefit-value')]
      const current = values.map(el => el.textContent.trim())
      values.forEach((el, i) => {
        if (!before.length || before[i] === current[i]) return
        el.classList.remove('mt-reward-replace')
        void el.offsetWidth
        el.classList.add('mt-reward-replace')
      })
      rewardSnapshots.set(cardId, current)
    })
  }

  let ccbrDirection = 'next'
  const prevCcbrNext = App._ccbrNext?.bind(App)
  App._ccbrNext = function (...args) {
    ccbrDirection = 'next'
    return prevCcbrNext?.(...args)
  }
  const prevCcbrBack = App._ccbrBack?.bind(App)
  App._ccbrBack = function (...args) {
    ccbrDirection = 'prev'
    return prevCcbrBack?.(...args)
  }
  const prevCcbrRenderStep = App._ccbrRenderStep?.bind(App)
  App._ccbrRenderStep = function (...args) {
    prevCcbrRenderStep?.(...args)
    nextFrame(() => {
      const scroll = document.querySelector('#sub-screen .sub-scroll')
      if (!scroll) return
      const cls = ccbrDirection === 'prev' ? 'ccbr-panel-prev' : 'ccbr-panel-next'
      scroll.classList.add(cls)
      setTimeout(() => scroll.classList.remove('ccbr-panel-prev', 'ccbr-panel-next'), 500)
    })
  }

  const prevMonthlyReview = App.openMonthlyReview?.bind(App)
  App.openMonthlyReview = function (month, animate = true) {
    const currentMonth = S._mtMonthlyReviewMonth || ''
    const targetMonth = month || currentMonth
    const dir = monthDirection(currentMonth, targetMonth)
    const screen = document.querySelector('#sub-screen .sub-scroll')
    if (!animate && screen && currentMonth && targetMonth && currentMonth !== targetMonth) {
      screen.classList.add(`monthly-review-out-${dir}`)
      setTimeout(() => {
        prevMonthlyReview?.(month, false)
        S._mtMonthlyReviewMonth = targetMonth
        const fresh = document.querySelector('#sub-screen .sub-scroll')
        fresh?.classList.add(`monthly-review-in-${dir}`)
        setTimeout(() => fresh?.classList.remove(`monthly-review-in-${dir}`), 240)
      }, 140)
      return
    }
    prevMonthlyReview?.(month, animate)
    S._mtMonthlyReviewMonth = targetMonth || currentMonth
  }
})()

