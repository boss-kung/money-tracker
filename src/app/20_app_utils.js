/* ============================================================
   Transaction Engine / Storage Meta / Shared Helpers
   Ledger source of truth, saveTx, import validation, App.utils hub
   ============================================================ */

/* ============================================================
   App.utils
   Shared helper hub for later blocks
   ============================================================ */
;(function installAppUtils(){
  function _pad2(n) { return String(n).padStart(2, '0') }
  function _clampDay(year, monthIndex, day) {
    return Math.max(1, Math.min(Number(day) || 1, new Date(year, monthIndex + 1, 0).getDate()))
  }
  function _today() {
    return getTODAY()
  }
  function _addDays(dateStr, days) {
    const [y, m, d] = String(dateStr || _today()).split('-').map(Number)
    const dt = new Date(y, (m || 1) - 1, d || 1)
    dt.setDate(dt.getDate() + Number(days || 0))
    return `${dt.getFullYear()}-${_pad2(dt.getMonth() + 1)}-${_pad2(dt.getDate())}`
  }
  function _addMonths(dateStr, months, preferredDay) {
    const [y, m, d] = String(dateStr || _today()).split('-').map(Number)
    const target = new Date((y || new Date().getFullYear()), (m || 1) - 1 + Number(months || 0), 1)
    const day = _clampDay(target.getFullYear(), target.getMonth(), preferredDay || d || 1)
    return `${target.getFullYear()}-${_pad2(target.getMonth() + 1)}-${_pad2(day)}`
  }
  function _walletById(id) { return (S.wallets || []).find(w => w.id === id) || null }
  function _catById(id) {
    return [...(S.categories?.expense || []), ...(S.categories?.income || [])].find(c => c.id === id) || null
  }
  App.utils = {
    esc: App._esc,
    clampDay: _clampDay,
    today: _today,
    addDays: _addDays,
    addMonths: _addMonths,
    walletById: _walletById,
    catById: _catById,
  }
})();

