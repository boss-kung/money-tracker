/* ============================================================
   Onboarding — New User Flow (B + D)
   Progressive checklist card + smart empty states
   Self-contained IIFE: inline styles for the legacy look; under the
   .ui-v2 flag the Calm card uses the ob-* rules in ui_v2.css
   Extends App screens through the named MTScreenHooks Seam.
   ============================================================ */
;(function () {
  'use strict'
  if (typeof App === 'undefined' || typeof S === 'undefined') return

  // ── State helpers ────────────────────────────────────────────
  // localStorage key: 'mt_onboarding'
  // { dismissed, reportVisited, firstTxNudgeSeen, moreHintSeen }

  function _obGet() {
    try { return JSON.parse(localStorage.getItem('mt_onboarding') || '{}') } catch (_) { return {} }
  }
  function _obPatch(patch) {
    try { localStorage.setItem('mt_onboarding', JSON.stringify(Object.assign(_obGet(), patch))) } catch (_) {}
  }
  function _obDismissed() { return !!_obGet().dismissed }

  // ── Bootstrap: auto-dismiss for existing users ───────────────
  // If user already has wallet + transaction data (not a new user),
  // silently dismiss the checklist so they never see it.
  // Only real data counts: while the Google sign-in gate is up, in the demo,
  // or with the sample data a fresh install boots with, the user has done
  // nothing yet, so the checklist must stay for when they really start.
  function _obDataIsReal() {
    if (document.documentElement.classList.contains('mt-auth-gated')) return false
    if (window.MT_DEMO_MODE) return false
    try { if (App._looksLikeDemoData?.()) return false } catch (_) {}
    return true
  }
  App._onboardingDataIsReal = _obDataIsReal

  // Runs once, on the first look at real data (at load, or after sign-in).
  let _obBootstrapped = false
  function _obBootstrapExistingUser() {
    if (_obBootstrapped || _obDismissed() || !_obDataIsReal()) return
    const hasWallet = (S.wallets || []).filter(w => !w.hiddenFromWalletList).length > 0
    const hasTx     = (S.transactions || []).length > 0
    // Empty data may just be a cloud restore that has not landed yet: decide
    // on the first data seen. A restore brings both at once; a new user adds
    // a wallet first and keeps the checklist.
    if (!hasWallet && !hasTx) return
    _obBootstrapped = true
    if (hasWallet && hasTx) _obPatch({ dismissed: true })
  }
  _obBootstrapExistingUser()

  // ── Shared helpers ───────────────────────────────────────────
  const SafeRender = globalThis.MTSafeRender || (typeof require === 'function' ? require('./safe_render.js') : null)
  const esc = SafeRender.escapeHtml

  // ════════════════════════════════════════════════════════════
  // PRIORITY 1: Checklist Card on Dashboard
  // Replaces the Phase 2 p2-setup-banner with a 3-step checklist.
  // Auto-ticks each step, disappears permanently when all done.
  // ════════════════════════════════════════════════════════════

  MTScreenHooks.register('dashboard', 'onboarding.checklist', function () {
    _obBootstrapExistingUser()
    // Once dismissed, the Phase 2 "add a wallet" card is the only first-use
    // guidance left, so keep it; the checklist replaces it only while shown.
    if (_obDismissed()) return

    document.querySelector('.p2-setup-banner')?.remove()
    document.querySelector('.p2-first-tx-hint')?.remove()

    const hasWallet = (S.wallets || []).filter(w => !w.hiddenFromWalletList).length > 0
    const hasTx     = (S.transactions || []).length > 0
    const reportVisited = !!_obGet().reportVisited

    // All done → dismiss permanently and stop rendering
    if (hasWallet && hasTx && reportVisited && _obDataIsReal()) {
      _obPatch({ dismissed: true })
      return
    }

    // Remove old checklist before re-injecting (prevent duplication on re-render)
    document.querySelector('.ob-checklist')?.remove()

    const netCard = document.querySelector('#dashboard-content .home-calm-top')
    if (!netCard) return

    const doneCount = [hasWallet, hasTx, reportVisited].filter(Boolean).length
    const pct       = Math.round(doneCount / 3 * 100)

    // Calm Minimal: one card, a meter, and one row per step with a single
    // right-aligned action (or a check once done).
    const I = window.MTIcons
    const step = (done, tile, label, sub, actionKey, disabled) => `<div class="cm-row ob-step${done ? ' is-done' : ''}">
        ${done ? `<span class="ob-check" aria-hidden="true">${I.glyph('check', 16)}</span>` : I.tile(tile, { size: 'sm' })}
        <div class="cm-row-main"><div class="cm-row-title">${esc(label)}</div><div class="cm-row-sub">${esc(done ? 'เสร็จแล้ว' : sub)}</div></div>
        ${done ? '' : `<button type="button" class="cm-btn sm"${disabled ? ' disabled' : ` data-ob-action="${esc(actionKey)}"`} aria-label="${esc(label)}">ทำเลย</button>`}
      </div>`
    const card = document.createElement('section')
    card.className = 'cm-card ob-checklist ob-calm'
    card.setAttribute('aria-label', 'เริ่มต้นใช้งาน')
    card.innerHTML = `<div class="ob-head"><b>เริ่มต้น 3 ขั้น</b><span class="cm-caption">${doneCount}/3 เสร็จแล้ว</span></div>
      <div class="cm-meter ink" role="progressbar" aria-label="ความคืบหน้า" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="--v:${pct}%"></i></div>
      ${step(hasWallet, 'wallet', 'เพิ่มกระเป๋าเงิน', 'บัญชีธนาคาร เงินสด หรือบัตรเครดิต', 'wallets', false)}
      ${step(hasTx, 'review', 'บันทึกรายการแรก', hasWallet ? 'รายจ่ายหรือรายรับก็ได้' : 'ทำได้หลังเพิ่มกระเป๋า', 'first-tx', !hasWallet)}
      ${step(reportVisited, 'summary', 'ดูรายงานเดือนนี้', hasTx ? 'ดูว่าเงินไปที่ไหน' : 'ทำได้หลังบันทึกรายการแรก', 'reports', !hasTx)}`
    netCard.insertAdjacentElement('afterend', card)
    card.querySelectorAll('[data-ob-action]').forEach(button => {
      button.addEventListener('click', () => {
        const action = button.dataset.obAction
        if (action === 'wallets') App.showPage?.('wallets')
        else if (action === 'first-tx') App.openAddTx?.()
        else if (action === 'reports') App.showPage?.('reports')
      })
    })
  }, { priority: 100 })

  // ════════════════════════════════════════════════════════════
  // PRIORITY 2a: Track when user visits Reports tab
  // Sets reportVisited flag → triggers checklist step 3 tick
  // ════════════════════════════════════════════════════════════

  const _prevShowPageOB = App.showPage?.bind(App)
  App.showPage = function (page) {
    if (page === 'reports' && _obDataIsReal() && (S.transactions || []).length > 0 && !_obDismissed() && !_obGet().reportVisited) {
      _obPatch({ reportVisited: true })
    }
    return _prevShowPageOB?.(page)
  }

  // ════════════════════════════════════════════════════════════
  // PRIORITY 2b: First-Tx Toast Nudge
  // Shows a one-time toast 600ms after saving the first transaction
  // ════════════════════════════════════════════════════════════

  MTScreenHooks.register('transactionSave', 'onboarding.capture-first-save', function (context) {
    context.metadata.onboardingFirstSave = (typeof _obDataIsReal !== 'function' || _obDataIsReal()) && (S.transactions || []).length === 0 && !(S.txMode === 'edit' && S.editingTxId)
  }, { phase:'before', priority:30 })

  MTScreenHooks.register('transactionSave', 'onboarding.first-save-nudge', function (context) {
    if ((typeof _obDataIsReal === 'function' && !_obDataIsReal()) || context.result !== true || !context.metadata.onboardingFirstSave || !(S.transactions || []).length) return
    if (!_obGet().firstTxNudgeSeen) {
      _obPatch({ firstTxNudgeSeen:true })
      setTimeout(function () {
        try {
          toast('บันทึกรายการแรกแล้ว ดูสรุปได้ที่หน้ารายงาน')
        } catch (_) {}
      }, 600)
    }
  }, { priority:60 })

  // ════════════════════════════════════════════════════════════
  // PRIORITY 4: Smart Empty State — Reports Tab
  // Shows a one-line hint with CTA when there are no transactions
  // ════════════════════════════════════════════════════════════

  MTScreenHooks.register('reports', 'onboarding.empty-reports', function () {
    if (_obDismissed()) return
    if ((S.transactions || []).length > 0) return

    const content = document.getElementById('reports-content')
    if (!content || content.querySelector('.ob-reports-hint')) return

    const hasWallet = (S.wallets || []).length > 0
    const hint = document.createElement('div')
    hint.className = 'ob-reports-hint'
    hint.style.cssText = 'display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;padding:14px 16px;background:var(--card);border-radius:var(--radius,12px);border:1px solid var(--border);margin-bottom:12px;font-size:13px;color:var(--muted)'
    const calmHead = content.querySelector(':scope > .rpt-head')
    hint.innerHTML = hasWallet
      ? `<span>รายงานจะแสดงทันทีหลังบันทึกรายการแรก</span>
      <button type="button" class="cm-btn sm" onclick="App.openAddTx()">บันทึกรายการ</button>`
      : `<span>เพิ่มกระเป๋าเงินก่อนเริ่มบันทึกรายการแรก</span>
      <button type="button" class="cm-btn sm" onclick="App.showPage('wallets')">เพิ่มกระเป๋า</button>`
    if (calmHead) calmHead.insertAdjacentElement('afterend', hint)
    else content.insertAdjacentElement('afterbegin', hint)
  }, { priority: 100 })

  // ════════════════════════════════════════════════════════════
  // PRIORITY 5: More Tab — One-time Context Hint
  // Nudges user toward Recurring after first transaction exists
  // but no advanced features are set up yet. Dismissable.
  // ════════════════════════════════════════════════════════════

  App._dismissMoreHint = function () {
    if (_obDataIsReal()) _obPatch({ moreHintSeen: true })
    document.querySelector('.ob-more-hint')?.remove()
  }

  MTScreenHooks.register('more', 'onboarding.recurring-hint', function () {
    if (_obGet().moreHintSeen) return

    const hasTx        = (S.transactions || []).length > 0
    const hasRecurring = (S.recurring || []).length > 0
    const hasBudget    = ((S.budgets || []).length + (S.incomeBudgets || []).length) > 0
    if (!hasTx || hasRecurring || hasBudget) return

    const content = document.getElementById('more-content')
    if (!content || content.querySelector('.ob-more-hint')) return

    // Find "ควบคุมเงินเดือนนี้" section title to inject before it
    const secTitles  = content.querySelectorAll('.sec-title, .more-sec-label')
    const targetSec  = Array.from(secTitles).find(el => el.textContent.includes('ควบคุมเงินเดือนนี้'))
    if (!targetSec) return

    const hint = document.createElement('div')
    hint.className = 'ob-more-hint'
    // Calm Minimal: info banner with a line glyph instead of the emoji hint.
    hint.className = 'ob-more-hint cm-banner info'
    hint.innerHTML = `${window.MTIcons.glyph('info', 20)}<span>มีรายการจ่ายซ้ำทุกเดือน? ตั้ง "รายการประจำ" ให้บันทึกเองอัตโนมัติ</span><button type="button" onclick="App._dismissMoreHint()" aria-label="ปิดคำแนะนำ">ปิด</button>`
    targetSec.insertAdjacentElement('beforebegin', hint)
  }, { priority: 200 })

  // ════════════════════════════════════════════════════════════
  // INITIAL PAINT
  // Join the boot render coordinator so the checklist and empty-state
  // hooks are present before the first screen is built.
  // ════════════════════════════════════════════════════════════
  try { App.requestRender('onboarding-ready') } catch (_) {}

})()
