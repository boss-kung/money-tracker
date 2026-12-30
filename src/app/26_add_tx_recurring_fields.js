/* ============================================================
   V6.4 Add transaction hotfix
   - Preserve draft decimal display while typing (e.g. 555.)
   - Restore inline recurring schedule fields in add-tx detail
   - Create/update a recurring schedule when saving a recurring tx
   ============================================================ */
;(function(){
  const today = () => getTODAY()

  function pad2(n) { return String(n).padStart(2, '0') }
  function clampDay(year, monthIndex, day) { return Math.min(Number(day) || 1, new Date(year, monthIndex + 1, 0).getDate()) }
  function addDays(dateStr, days) {
    const [y,m,d] = String(dateStr || today()).split('-').map(Number)
    const dt = new Date(y || new Date().getFullYear(), (m || 1) - 1, d || 1)
    dt.setDate(dt.getDate() + Number(days || 0))
    return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`
  }
  function addMonths(dateStr, months, preferredDay) {
    const [y,m,d] = String(dateStr || today()).split('-').map(Number)
    const target = new Date(y || new Date().getFullYear(), (m || 1) - 1 + Number(months || 0), 1)
    const day = clampDay(target.getFullYear(), target.getMonth(), preferredDay || d || 1)
    return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(day)}`
  }

  function initRecurringDefaults() {
    const date = S.tx?.date || today()
    const day = Math.max(1, Math.min(31, parseInt(String(date).slice(-2), 10) || new Date().getDate()))
    if (!S.tx.recurrenceType) S.tx.recurrenceType = 'monthly'
    if (!S.tx.recurringDayOfMonth) S.tx.recurringDayOfMonth = day
    if (!S.tx.everyDays) S.tx.everyDays = 30
    if (S.tx.durationMonths === undefined) S.tx.durationMonths = ''
  }

  function catById(id) {
    return [...(S.categories?.expense || []), ...(S.categories?.income || [])].find(c => c.id === id) || null
  }
  function walletByIdLocal(id) { return (S.wallets || []).find(w => w.id === id) || null }
  function recurringExistsForDraft(draft) {
    return (S.recurring || []).some(r =>
      r.createdFromTxId && draft._savedTxId && r.createdFromTxId === draft._savedTxId
    )
  }
  function createRecurringFromDraft(draft) {
    if (!draft?.isRecurring || draft.type !== 'expense') return
    if (!draft.walletId || !draft.categoryId || !(Number(draft.amount) > 0)) return
    if (!S.recurring) S.recurring = []
    if (recurringExistsForDraft(draft)) return

    const cat = catById(draft.categoryId)
    const wallet = walletByIdLocal(draft.walletId)
    if (!wallet) return

    const recType = draft.recurrenceType === 'days' ? 'days' : 'monthly'
    const durationMonths = parseInt(draft.durationMonths || 0, 10) || null
    const everyDays = Math.max(1, parseInt(draft.everyDays || 30, 10) || 30)
    const dayOfMonth = Math.max(1, Math.min(31, parseInt(draft.recurringDayOfMonth || String(draft.date || today()).slice(-2), 10) || 1))
    const baseDate = draft.date || today()
    const nextDueDate = recType === 'monthly' ? addMonths(baseDate, 1, dayOfMonth) : addDays(baseDate, everyDays)
    const name = String(draft.merchant || draft.note || cat?.label || 'รายการประจำ').trim()

    const data = {
      id: Calc?.genId ? Calc.genId() : `rec_${Date.now()}`,
      name,
      type: draft.type,
      amount: Number(draft.amount || 0),
      everyDays,
      categoryId: draft.categoryId,
      categoryName: cat?.label,
      icon: cat?.icon || '🔁',
      color: cat?.color,
      walletId: draft.walletId,
      nextDueDate,
      paused: durationMonths === 1,
      createdFromTxId: draft._savedTxId || undefined,
      createdAt: new Date().toISOString(),
      recurrenceType: recType === 'monthly' ? 'monthly' : undefined,
      recurringDayOfMonth: recType === 'monthly' ? dayOfMonth : undefined,
      durationMonths: recType === 'monthly' && durationMonths ? durationMonths : undefined,
      _postedCount: durationMonths ? 1 : undefined,
      sharedExpense: draft.sharedExpense?.enabled ? {
        enabled: true,
        mode: draft.sharedExpense.mode || 'custom',
        peopleCount: Math.max(1, Number(draft.sharedExpense.peopleCount || 2)),
        myShare: Math.max(0, Math.min(Number(draft.amount || 0), Number(draft.sharedExpense.myShare || 0))),
        reimbursableAmount: Math.max(0, Number(draft.amount || 0) - Number(draft.sharedExpense.myShare || 0)),
        status: 'pending',
      } : undefined,
    }
    return data
  }

  App._initRecurringLiteDefaults = initRecurringDefaults
  App._createRecurringFromDraft = createRecurringFromDraft

})()

