/* ============================================================
   Split Bill v2 — 6-step flow
   Standalone module. No wallet/transaction/report dependency.
   ============================================================ */
;(function () {
  'use strict'
  if (typeof App === 'undefined') return

  // ── Constants ────────────────────────────────────────────────
  const BILLS_KEY  = 'mt_split_bills'
  const PEOPLE_KEY = 'mt_split_people'

  // ── Utilities ────────────────────────────────────────────────
  const SafeRender = globalThis.MTSafeRender || (typeof require === 'function' ? require('./safe_render.js') : null)
  const esc     = SafeRender.escapeHtml
  const jsArg   = SafeRender.jsArg
  const nowISO  = () => new Date().toISOString()
  const genId   = () => Date.now().toString(36) + Math.random().toString(36).slice(2)
  const fmt     = n => { const v = Number(n||0); return '฿' + (v === 0 ? '0' : v.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2})) }
  const notify  = (msg, type='info') => { try { toast(msg, type) } catch(_) {} }
  const r2      = n => Math.round((Number(n)||0) * 100) / 100
  const numVal  = el => parseFloat(String(el?.value||'').replace(/,/g,'')) || 0
  const finite  = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback
  const clone   = value => JSON.parse(JSON.stringify(value))
  const todayStr = () => {
    try { if (typeof getTODAY === 'function') return getTODAY() } catch(_) {}
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
  }
  const thaiDate = s => {
    if (!s) return ''
    const [y,m,d] = s.split('-').map(Number)
    return `${d} ${['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'][m-1]} ${y+543}`
  }

  // ── Store ────────────────────────────────────────────────────
  function durableCollectionSave(storageKey, stateKey, value) {
    const hasState = typeof S !== 'undefined'
    const previousState = hasState ? clone(S[stateKey] ?? null) : null
    const previousRaw = (() => { try { return localStorage.getItem(storageKey) } catch (_) { return null } })()
    if (hasState) S[stateKey] = value

    // Production writes go through State Commit so readback, rollback and Vault
    // dirty revisions stay coupled. The direct path remains for isolated tests and
    // early boot environments where the main app has not installed App.saveAll yet.
    if (hasState && typeof App?.saveAll === 'function' && typeof Storage !== 'undefined') {
      if (App.saveAll('split-bill') === true) return true
      S[stateKey] = previousState
      try {
        if (previousRaw === null || previousRaw === undefined) localStorage.removeItem(storageKey)
        else localStorage.setItem(storageKey, previousRaw)
      } catch (_) {}
      return false
    }

    try {
      localStorage.setItem(storageKey, JSON.stringify(value))
      if (localStorage.getItem(storageKey) !== JSON.stringify(value)) throw new Error('readback mismatch')
      return true
    } catch (_) {
      if (hasState) S[stateKey] = previousState
      try {
        if (previousRaw === null || previousRaw === undefined) localStorage.removeItem(storageKey)
        else localStorage.setItem(storageKey, previousRaw)
      } catch (_) {}
      return false
    }
  }

  function loadArray(storageKey) {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || '[]')
      return Array.isArray(value)
        ? value.filter(row => row && typeof row === 'object' && !Array.isArray(row))
        : []
    } catch (_) { return [] }
  }

  const SbStore = {
    loadBills:    () => loadArray(BILLS_KEY),
    saveBills:    b  => durableCollectionSave(BILLS_KEY, 'splitBills', b),
    loadPeople:   () => loadArray(PEOPLE_KEY),
    savePeople:   p  => durableCollectionSave(PEOPLE_KEY, 'splitPeople', p),
    getBill:      id => SbStore.loadBills().find(b => b.id === id) || null,
    getPerson:    id => SbStore.loadPeople().find(p => p.id === id) || null,
    upsertBill:   bill => {
      const list = SbStore.loadBills(); const i = list.findIndex(b => b.id === bill.id)
      if (i >= 0) list[i] = bill; else list.unshift(bill); return SbStore.saveBills(list)
    },
    archiveBill:  id => {
      const bill = SbStore.getBill(id)
      return bill ? SbStore.upsertBill({ ...bill, archived: true, updatedAt: nowISO() }) : false
    },
    deleteBill:   id => SbStore.archiveBill(id),
    upsertPerson: person => {
      const list = SbStore.loadPeople(); const i = list.findIndex(p => p.id === person.id)
      if (i >= 0) list[i] = person; else list.unshift(person); return SbStore.savePeople(list)
    },
    archivePerson: id => {
      const person = SbStore.getPerson(id)
      return person ? SbStore.upsertPerson({ ...person, archived: true, updatedAt: nowISO() }) : false
    },
    deletePerson: id => SbStore.archivePerson(id),
  }

  // ── Data helpers ─────────────────────────────────────────────
  function defaultPipeline() {
    return [
      { id: 'discount', type: 'discount', label: 'ส่วนลด',         enabled: false, mode: 'percent', value: 0,  base: 'running' },
      { id: 'service',  type: 'service',  label: 'Service Charge', enabled: false, mode: 'percent', value: 10, base: 'running' },
      { id: 'vat',      type: 'vat',      label: 'VAT',            enabled: false, mode: 'percent', value: 7,  base: 'running' },
    ]
  }

  function newDraft(base = {}) {
    return {
      id:          base.id       || genId(),
      title:       base.title    || '',
      date:        base.date     || todayStr(),
      manualTotal: Number(base.manualTotal) || 0,
      ownerPersonId: base.ownerPersonId || '',
      linkedTransactionId: base.linkedTransactionId || '',
      peopleIds:   Array.isArray(base.peopleIds) ? base.peopleIds.filter(id => typeof id === 'string' || typeof id === 'number').map(String) : [],
      items:       Array.isArray(base.items) ? JSON.parse(JSON.stringify(base.items
        .filter(item => item && typeof item === 'object' && !Array.isArray(item))
        .map(item => ({
          ...item,
          participants: Array.isArray(item.participants) ? item.participants.filter(p => p && typeof p === 'object' && !Array.isArray(p)) : [],
          discount: item.discount && typeof item.discount === 'object' && !Array.isArray(item.discount)
            ? { ...item.discount }
            : { enabled: false, mode: 'percent', value: 0 },
        })))) : [],
      pipeline:    Array.isArray(base.pipeline) ? JSON.parse(JSON.stringify(base.pipeline.filter(step => step && typeof step === 'object' && !Array.isArray(step)))) : defaultPipeline(),
      payments:    base.payments && typeof base.payments === 'object' && !Array.isArray(base.payments) ? { ...base.payments } : {},
      rounding:    (() => {
        const r = base.rounding
        if (!r || r === false || r === 0) return { mode: 'off', amount: 0 }
        if (r === true || r === 25) return { mode: 'satang25', amount: 0 }
        if (typeof r === 'object' && r !== null) return { mode: r.mode || 'off', amount: Number(r.amount) || 0 }
        return { mode: 'off', amount: 0 }
      })(),
      createdAt:   base.createdAt || nowISO(),
      updatedAt:   nowISO(),
    }
  }

  // ── Calculator ───────────────────────────────────────────────
  function itemEffectivePrice(item = {}) {
    // Support legacy format (qty × pricePerUnit) and new format (price)
    const rawBase = item.price != null
      ? finite(item.price)
      : Math.max(0, finite(item.qty, 1)) * Math.max(0, finite(item.pricePerUnit))
    const base = r2(Math.max(0, rawBase))
    if (!item.discount?.enabled) return r2(base)
    const value = Math.max(0, finite(item.discount.value))
    const disc = item.discount.mode === 'percent'
      ? base * Math.min(100, value) / 100
      : Math.min(base, value)
    return r2(Math.max(0, base - disc))
  }

  function itemSubtotal(draft) {
    const items = Array.isArray(draft?.items) ? draft.items : []
    return r2(items.reduce((s, item) => s + (item && typeof item === 'object' ? itemEffectivePrice(item) : 0), 0))
  }

  function roundToUnit(satang, unit) {
    const r = satang % unit
    return r <= unit / 2 ? satang - r : satang - r + unit
  }

  function allocateCents(ids, weights, totalAmount) {
    const totalCents = Math.round(r2(totalAmount) * 100)
    const shares = {}
    ids.forEach(id => { shares[id] = 0 })
    const totalWeight = weights.reduce((sum, w) => sum + Math.max(0, Number(w) || 0), 0)
    if (!ids.length || totalCents <= 0 || totalWeight <= 0) return shares
    const rawRows = ids.map((id, i) => {
      const raw = Math.max(0, Number(weights[i]) || 0) / totalWeight * totalCents
      const cents = Math.floor(raw)
      return { id, cents, frac: raw - cents, order: i }
    })

    let used = rawRows.reduce((sum, row) => sum + row.cents, 0)
    let remaining = totalCents - used
    const byFracDesc = [...rawRows].sort((a, b) => (b.frac - a.frac) || (a.order - b.order))
    const byFracAsc = [...rawRows].sort((a, b) => (a.frac - b.frac) || (a.order - b.order))
    while (remaining > 0) {
      byFracDesc[(remaining - 1) % byFracDesc.length].cents += 1
      remaining -= 1
    }
    while (remaining < 0) {
      const row = byFracAsc.find(r => r.cents > 0)
      if (!row) break
      row.cents -= 1
      remaining += 1
    }

    rawRows.forEach(row => { shares[row.id] = r2(row.cents / 100) })
    return shares
  }

  function runPipeline(subtotal, pipeline, rounding = false) {
    const foodBase = r2(Math.max(0, finite(subtotal)))
    let amount = foodBase
    const steps = [{ label: 'ยอดอาหาร', amount, delta: 0, type: 'base' }]
    for (const p of (Array.isArray(pipeline) ? pipeline : [])) {
      if (!p || typeof p !== 'object' || !p.enabled) continue
      const base = p.base === 'food' ? foodBase : amount
      const value = Math.max(0, finite(p.value))
      const raw = p.mode === 'percent' ? base * value / 100 : value
      const delta = p.type === 'discount' ? -Math.min(amount, Math.abs(r2(raw))) : Math.abs(r2(raw))
      amount = r2(Math.max(0, amount + delta))
      steps.push({ label: p.label, amount, delta, type: p.type, mode: p.mode, value: p.value, base: p.base })
    }
    let roundingDelta = 0
    const rm = (typeof rounding === 'object' && rounding !== null) ? rounding
      : { mode: rounding > 0 ? 'satang25' : 'off', amount: 0 }
    if (rm.mode === 'satang25') {
      const rounded = roundToUnit(Math.round(amount * 100), 25) / 100
      roundingDelta = r2(rounded - amount)
      amount = rounded
    } else if (rm.mode === 'custom') {
      roundingDelta = r2(Number(rm.amount) || 0)
      amount = r2(Math.max(0, amount + roundingDelta))
    }
    return { finalTotal: Math.max(0, amount), steps, roundingDelta }
  }

  function validateDraft(draft = {}) {
    const errors = []
    const peopleIds = Array.isArray(draft.peopleIds) ? draft.peopleIds : []
    const knownPeople = new Set(peopleIds)
    if (!peopleIds.length) errors.push({ code: 'people_required', message: 'เลือกอย่างน้อย 1 คน' })

    ;(Array.isArray(draft.items) ? draft.items : []).forEach((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        errors.push({ code: 'invalid_item', index, message: `รายการที่ ${index + 1} มีข้อมูลไม่ถูกต้อง` })
        return
      }
      const rawPrice = item.price != null
        ? Number(item.price)
        : Number(item.qty ?? 1) * Number(item.pricePerUnit ?? 0)
      const basePrice = itemEffectivePrice({ ...item, discount: { ...(item.discount || {}), enabled: false } })
      const effectivePrice = itemEffectivePrice(item)
      if (!Number.isFinite(rawPrice) || rawPrice < 0 || !Number.isFinite(basePrice)) errors.push({ code: 'invalid_price', index, message: `รายการที่ ${index + 1} มีราคาไม่ถูกต้อง` })
      const parts = (Array.isArray(item.participants) ? item.participants : []).filter(p => p && typeof p === 'object' && knownPeople.has(p.personId))
      if (!parts.length && effectivePrice > 0) errors.push({ code: 'missing_participants', index, message: `รายการที่ ${index + 1} ยังไม่ได้เลือกผู้ร่วมรายการ` })
      if (item.splitMode === 'ratio') {
        const invalid = parts.some(p => !Number.isFinite(Number(p.ratio)) || Number(p.ratio) <= 0)
        if (invalid) errors.push({ code: 'invalid_ratio', index, message: `รายการที่ ${index + 1} ต้องใช้สัดส่วนมากกว่า 0` })
      }
      if (item.discount?.enabled) {
        const value = Number(item.discount.value)
        if (!Number.isFinite(value) || value < 0 || (item.discount.mode === 'percent' && value > 100) || (item.discount.mode !== 'percent' && value > basePrice)) {
          errors.push({ code: 'invalid_discount', index, message: `ส่วนลดของรายการที่ ${index + 1} ไม่ถูกต้อง` })
        }
      }
    })

    ;(Array.isArray(draft.pipeline) ? draft.pipeline : []).forEach((step, index) => {
      if (!step || typeof step !== 'object' || Array.isArray(step)) {
        errors.push({ code: 'invalid_pipeline', index, message: `ขั้นตอนที่ ${index + 1} มีข้อมูลไม่ถูกต้อง` })
        return
      }
      const value = Number(step.value)
      if (step.enabled && (!Number.isFinite(value) || value < 0 || (step.mode === 'percent' && value > 100))) {
        errors.push({ code: 'invalid_pipeline', index, message: `ค่าขั้นตอนที่ ${index + 1} ไม่ถูกต้อง` })
      }
    })
    return errors
  }

  function calcShares(draft = {}) {
    const peopleIds = Array.isArray(draft.peopleIds) ? draft.peopleIds : []
    const byPerson = {}
    peopleIds.forEach(id => { byPerson[id] = 0 })
    let unassignedSubtotal = 0
    let unassignedItemCount = 0

    ;(Array.isArray(draft.items) ? draft.items : []).forEach(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return
      const total = itemEffectivePrice(item)
      const parts = (Array.isArray(item.participants) ? item.participants : []).filter(p => p && typeof p === 'object' && peopleIds.includes(p.personId))
      if (!parts.length) { if (total > 0) { unassignedSubtotal = r2(unassignedSubtotal + total); unassignedItemCount++ }; return }
      if (item.splitMode === 'ratio') {
        const invalidPart = parts.some(p => !Number.isFinite(Number(p.ratio)) || Number(p.ratio) <= 0)
        if (invalidPart) { unassignedSubtotal = r2(unassignedSubtotal + total); unassignedItemCount++; return }
        const validParts = parts.map(p => ({ ...p, ratio: Number(p.ratio) }))
        const sum = validParts.reduce((s,p) => s + p.ratio, 0)
        if (!sum) { unassignedSubtotal = r2(unassignedSubtotal + total); unassignedItemCount++; return }
        validParts.forEach(p => { byPerson[p.personId] += p.ratio / sum * total })
      } else {
        parts.forEach(p => { byPerson[p.personId] += total / parts.length })
      }
    })

    const sub = r2(Object.values(byPerson).reduce((s,v)=>s+v,0))
    const itemTotal = itemSubtotal(draft)
    const { finalTotal } = runPipeline(itemTotal, draft.pipeline, draft.rounding)
    const ids = peopleIds
    const allocationTotal = unassignedItemCount && itemTotal > 0
      ? r2(finalTotal * Math.min(1, sub / itemTotal))
      : finalTotal
    const shares = allocateCents(ids, ids.map(id => byPerson[id] || 0), allocationTotal)

    return { shares, sub, finalTotal, unassignedSubtotal, unassignedItemCount }
  }

  function calcResult(draft = {}) {
    const people  = SbStore.loadPeople()
    const pNameFn = id => { const p = people.find(x=>x.id===id); return p ? p.name : '?' }
    const { shares, finalTotal, unassignedSubtotal, unassignedItemCount } = calcShares(draft)
    const payments = draft.payments || {}

    const peopleIds = Array.isArray(draft.peopleIds) ? draft.peopleIds : []
    const personResults = peopleIds.map(id => {
      const finalShare = r2(shares[id] || 0)
      const paid       = r2(payments[id] || 0)
      const net        = r2(paid - finalShare)
      return { id, name: pNameFn(id), finalShare, paid, net }
    })

    const creditors = personResults.filter(p=>p.net> 0.005).map(p=>({...p,amt:Math.round(p.net*100)})).sort((a,b)=>b.amt-a.amt)
    const debtors   = personResults.filter(p=>p.net<-0.005).map(p=>({...p,amt:Math.round(-p.net*100)})).sort((a,b)=>b.amt-a.amt)
    const transfers = []
    let ci=0, di=0
    while (ci < creditors.length && di < debtors.length) {
      const c = creditors[ci], d = debtors[di]
      const amt = Math.min(c.amt, d.amt)
      if (amt > 0) transfers.push({ from: d.id, fromName: d.name, to: c.id, toName: c.name, amount: r2(amt/100) })
      c.amt -= amt; d.amt -= amt
      if (c.amt <= 0) ci++
      if (d.amt <= 0) di++
    }

    const warnings = []
    if (unassignedItemCount) warnings.push(`${unassignedItemCount} รายการยังไม่ได้ระบุผู้ร่วมรายการ รวม ${fmt(unassignedSubtotal)}`)
    const sub = itemSubtotal(draft)
    const { finalTotal: calcTotal } = runPipeline(sub, draft.pipeline, draft.rounding)

    if (draft.manualTotal > 0 && Math.abs(r2(draft.manualTotal - calcTotal)) > 0.5) {
      const diff = r2(draft.manualTotal - calcTotal)
      if (diff > 0) warnings.push(`ยอดคำนวณ ${fmt(calcTotal)} น้อยกว่ายอดบิล ${fmt(draft.manualTotal)} อยู่ ${fmt(diff)} — อาจมีรายการที่ยังไม่ได้เพิ่ม หรือยังไม่ได้เปิด VAT/SC`)
      else          warnings.push(`ยอดคำนวณ ${fmt(calcTotal)} มากกว่ายอดบิล ${fmt(draft.manualTotal)} อยู่ ${fmt(Math.abs(diff))} — กรุณาตรวจสอบราคารายการ`)
    }

    const totalPaid = peopleIds.reduce((s,id) => s + r2(payments[id]||0), 0)
    if (peopleIds.length && Math.abs(r2(totalPaid - finalTotal)) > 0.5) {
      warnings.push(`ยอดที่จ่ายรวม ${fmt(totalPaid)} ${totalPaid < finalTotal ? 'น้อยกว่า' : 'มากกว่า'} ยอดสุดท้าย ${fmt(finalTotal)}`)
    }

    return { personResults, transfers, finalTotal, calcTotal, warnings }
  }

  window.SplitBillCalc = { calcResult, runPipeline, itemSubtotal, calcShares, validateDraft }
  window.SbStore = SbStore

  function findTx(id) {
    if (!id || typeof S === 'undefined') return null
    return (S.transactions || []).find(t => t.id === id) || null
  }

  function splitBillOwnerSummary(bill) {
    const result = calcResult(bill)
    const ownerId = bill?.ownerPersonId || ''
    const owner = ownerId ? SbStore.getPerson(ownerId) : null
    const ownerResult = ownerId ? result.personResults.find(p => p.id === ownerId) || null : null
    const paidAmount = r2(ownerId ? Number((bill.payments || {})[ownerId] || 0) : 0)
    const shareAmount = r2(ownerResult?.finalShare || 0)
    const reimbursableAmount = r2(Math.max(0, paidAmount - shareAmount))
    return {
      result,
      ownerId,
      owner,
      ownerName: owner?.name || '',
      paidAmount,
      shareAmount,
      reimbursableAmount,
    }
  }

  function splitBillLinkState(bill) {
    if (!bill) return { status: 'missing_bill', billId: '', billTitle: '', message: 'ไม่พบบิลหารที่เคยเชื่อมไว้' }
    const summary = splitBillOwnerSummary(bill)
    const billTitle = bill.title || 'บิลร่วม'
    const linkedTxId = bill.linkedTransactionId || ''
    if (!summary.ownerId) {
      return {
        status: 'needs_owner',
        billId: bill.id,
        billTitle,
        linkedTxId,
        expected: summary,
        message: 'เลือกคนที่เป็นเราเพื่อสร้างรายการจ่าย',
      }
    }
    if (!(summary.paidAmount > 0)) {
      return {
        status: 'needs_payment',
        billId: bill.id,
        billTitle,
        linkedTxId,
        expected: summary,
        message: 'ระบุยอดที่เราจ่ายก่อน จึงจะสร้างรายการจ่ายได้',
      }
    }
    if (!linkedTxId) {
      return {
        status: 'unlinked',
        billId: bill.id,
        billTitle,
        linkedTxId: '',
        expected: summary,
        message: 'ยังไม่ได้สร้างรายการจ่ายจากบิลนี้',
      }
    }
    const tx = findTx(linkedTxId)
    if (!tx) {
      return {
        status: 'orphaned',
        billId: bill.id,
        billTitle,
        linkedTxId,
        expected: summary,
        message: 'ไม่พบรายการจ่ายที่เคยเชื่อมไว้',
      }
    }
    const diffs = []
    if (Math.abs(Number(tx.amount || 0) - summary.paidAmount) > 0.005) diffs.push('ยอดที่เราจ่าย')
    if (Math.abs(Number((tx.ledgerAmount ?? tx.amount) || 0) - summary.shareAmount) > 0.005) diffs.push('ส่วนของเรา')
    if (String(tx.date || '') !== String(bill.date || '')) diffs.push('วันที่')
    const txTitle = String(tx.merchant || '').trim()
    const billTitleText = String(bill.title || '').trim()
    if (billTitleText && txTitle && txTitle !== billTitleText) diffs.push('ชื่อรายการ')
    return {
      status: diffs.length ? 'mismatch' : 'linked',
      billId: bill.id,
      billTitle,
      linkedTxId,
      tx,
      expected: summary,
      diffFields: diffs,
      message: diffs.length ? `ข้อมูลยังไม่ตรงกัน: ${diffs.join(', ')}` : 'เชื่อมกับรายการจ่ายแล้ว',
    }
  }

  function defaultExpenseCategoryId() {
    const cats = (S?.categories?.expense || []).filter(c => !c.archived)
    return cats.find(c => /อาหาร|กิน|food|restaurant/i.test(`${c.id} ${c.label}`))?.id || cats[0]?.id || ''
  }

  function defaultWalletId() {
    return (S?.wallets || []).find(w => w.type !== 'credit' && !w.archived)?.id
      || (S?.wallets || []).find(w => !w.archived)?.id
      || ''
  }

  App.getSplitBillLinkStateByTxId = function (txId) {
    const tx = findTx(txId)
    if (!tx?.splitBillId) return null
    const bill = SbStore.getBill(tx.splitBillId)
    if (!bill) {
      return {
        status: 'missing_bill',
        billId: tx.splitBillId,
        billTitle: tx.merchant || 'บิลร่วม',
        linkedTxId: tx.id,
        tx,
        expected: {
          ownerId: tx.splitBillOwnerPersonId || '',
          ownerName: '',
          paidAmount: r2(Number(tx.amount || 0)),
          shareAmount: r2(Number(tx.ledgerAmount || 0)),
          reimbursableAmount: r2(Math.max(0, Number(tx.amount || 0) - Number(tx.ledgerAmount || 0))),
        },
        message: 'ไม่พบบิลหารที่เคยเชื่อมไว้',
      }
    }
    const state = splitBillLinkState(bill)
    if (state.linkedTxId && state.linkedTxId !== tx.id) {
      return {
        ...state,
        status: 'mismatch',
        tx,
        message: 'บิลนี้กำลังเชื่อมกับรายการจ่ายอื่นอยู่',
      }
    }
    return { ...state, tx }
  }

  App.linkSplitBillToTransaction = function (billId, txId, { save = true } = {}) {
    const bill = save ? SbStore.getBill(billId) : (typeof S !== 'undefined' ? S.splitBills || [] : []).find(b => b.id === billId)
    if (!bill) return false
    bill.linkedTransactionId = txId
    bill.updatedAt = nowISO()
    return save ? SbStore.upsertBill(bill) : true
  }

  App.openSplitBillLinkedTxForm = function (billId) {
    const bill = SbStore.getBill(billId)
    const state = splitBillLinkState(bill)
    if (!bill) return notify('ไม่พบบิล', 'error')
    if (state.status === 'needs_owner' || state.status === 'needs_payment') {
      notify(state.message, 'info')
      return App.openSplitBillForm(billId)
    }
    const tx = state.linkedTxId ? findTx(state.linkedTxId) : null
    const expected = state.expected
    const date = bill.date || todayStr()
    S.txMode = tx ? 'edit' : 'add'
    S.editingTxId = tx?.id || null
    S.tx = {
      step: 'detail',
      type: 'expense',
      amount: String(expected.paidAmount || 0),
      calcOp: '',
      calcLeft: '',
      walletId: tx?.walletId || defaultWalletId(),
      toWalletId: '',
      categoryId: tx?.categoryId || defaultExpenseCategoryId(),
      merchant: bill.title || tx?.merchant || '',
      channel: tx?.channel || '',
      note: tx?.note || '',
      date,
      isRecurring: false,
      isInstallment: false,
      installmentMonths: '',
      sharedExpense: { enabled:false, peopleCount:2, myShare:0, reimbursableAmount:0, status:'pending' },
      splitBillId: bill.id,
      splitBillOwnerPersonId: expected.ownerId || '',
      splitBillOwnerShare: expected.shareAmount || 0,
      splitBillOwnerPaidAmount: expected.paidAmount || 0,
      rewardRuleIds: Array.isArray(tx?.rewardRuleIds) ? [...new Set(tx.rewardRuleIds.filter(Boolean))] : [],
      txSuggestedFields: {},
      rewardEstimate: tx?.rewardEstimate || null,
      rewardIncludePoints: tx?.rewardIncludePoints !== false,
      rewardIncludeCashback: tx?.rewardIncludeCashback !== false,
      recurrenceType: 'monthly',
      everyDays: 30,
      durationMonths: '',
      recurringDayOfMonth: parseInt(String(date).slice(-2), 10) || 1,
    }
    App._renderAddTxDetail?.()
    App.openOverlay?.('overlay-add-tx')
  }

  App.openSplitBillLinkedTransaction = function (billId) {
    const state = splitBillLinkState(SbStore.getBill(billId))
    if (!state.linkedTxId) return App.openSplitBillLinkedTxForm(billId)
    if (state.status === 'mismatch' || state.status === 'orphaned') return App.openSplitBillLinkedTxForm(billId)
    App.openTxDetail?.(state.linkedTxId)
  }

  App._fmtNum = function (el) {
    if (!el) return
    const raw    = el.value.replace(/[^0-9.]/g, '')
    const dot    = raw.indexOf('.')
    const intPart = dot >= 0 ? raw.slice(0, dot) : raw
    const decPart = dot >= 0 ? raw.slice(dot)    : ''
    const formatted = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + decPart
    const pos = el.selectionStart
    const diff = formatted.length - el.value.length
    el.value = formatted
    try { el.setSelectionRange(pos + diff, pos + diff) } catch (_) {}
  }

  // ── Wizard state ─────────────────────────────────────────────
  const DRAFT_KEY = 'mt_split_bill_draft'
  let _draft = null
  let _step  = 1
  let _editingItemIdx = -1
  let _editingItemOriginal = null
  let _editingNewItem = false

  function _saveDraft() {
    if (!_draft) return false
    const draft = { ..._draft, _step }
    const hasState = typeof S !== 'undefined'
    const previousState = hasState ? clone(S.splitBillDraft ?? null) : null
    const previousRaw = (() => { try { return localStorage.getItem(DRAFT_KEY) } catch (_) { return null } })()
    if (hasState) S.splitBillDraft = draft

    if (hasState && typeof App?.saveAll === 'function' && typeof Storage !== 'undefined') {
      if (App.saveAll('split-bill-draft') === true) return true
      S.splitBillDraft = previousState
      try {
        if (previousRaw === null || previousRaw === undefined) localStorage.removeItem(DRAFT_KEY)
        else localStorage.setItem(DRAFT_KEY, previousRaw)
      } catch (_) {}
      return false
    }

    try {
      const serialized = JSON.stringify(draft)
      localStorage.setItem(DRAFT_KEY, serialized)
      if (localStorage.getItem(DRAFT_KEY) !== serialized) throw new Error('readback mismatch')
      return true
    } catch (_) {
      if (hasState) S.splitBillDraft = previousState
      try {
        if (previousRaw === null || previousRaw === undefined) localStorage.removeItem(DRAFT_KEY)
        else localStorage.setItem(DRAFT_KEY, previousRaw)
      } catch (_) {}
      return false
    }
  }

  function _clearDraft(persist = true) {
    const hasState = typeof S !== 'undefined'
    const previousState = hasState ? clone(S.splitBillDraft ?? null) : null
    const previousRaw = (() => { try { return localStorage.getItem(DRAFT_KEY) } catch (_) { return null } })()
    if (hasState) S.splitBillDraft = null

    if (!persist) {
      try { localStorage.removeItem(DRAFT_KEY) } catch (_) {}
      return true
    }
    if (hasState && typeof App?.saveAll === 'function' && typeof Storage !== 'undefined') {
      if (App.saveAll('split-bill-draft-clear') === true) return true
      S.splitBillDraft = previousState
      try {
        if (previousRaw === null || previousRaw === undefined) localStorage.removeItem(DRAFT_KEY)
        else localStorage.setItem(DRAFT_KEY, previousRaw)
      } catch (_) {}
      return false
    }
    try {
      localStorage.removeItem(DRAFT_KEY)
      if (localStorage.getItem(DRAFT_KEY) !== null) throw new Error('readback mismatch')
      return true
    } catch (_) {
      if (hasState) S.splitBillDraft = previousState
      try {
        if (previousRaw === null || previousRaw === undefined) localStorage.removeItem(DRAFT_KEY)
        else localStorage.setItem(DRAFT_KEY, previousRaw)
      } catch (_) {}
      return false
    }
  }

  function _loadDraft() {
    try {
      const stateDraft = typeof S !== 'undefined' && S.splitBillDraft && typeof S.splitBillDraft === 'object'
        ? S.splitBillDraft
        : null
      const raw = localStorage.getItem(DRAFT_KEY)
      const storedDraft = raw ? JSON.parse(raw) : null
      const draft = stateDraft || storedDraft
      return draft && typeof draft === 'object' && !Array.isArray(draft) ? draft : null
    } catch (_) { return null }
  }

  const STEP_TITLES = ['','ข้อมูลบิล & คน','รายการอาหาร','ส่วนลด / ค่าบริการอื่น','ระบุคนจ่าย','สรุป']
  const noAnim = { animate: false }

  function stepBar() {
    return `<div class="ccbr-steps">
      ${[1,2,3,4,5].map(n=>`<div class="ccbr-step-dot${n===_step?' active':n<_step?' done':''}"></div>`).join('')}
    </div>`
  }

  function stepHeader(backFn) {
    return `<div class="sub-header">
      <button class="btn-icon" onclick="${backFn}">←</button>
      <h2 style="flex:1">${esc(STEP_TITLES[_step])}</h2>
      <span style="font-size:12px;color:var(--muted)">${_step}/5</span>
    </div>${stepBar()}`
  }

  function navRow(nextLabel, nextFn, backFn) {
    return `<div style="display:flex;gap:8px;padding:16px 0 0">
      ${backFn ? `<button class="btn btn-secondary" onclick="${backFn}" style="width:auto;padding:0 20px">←</button>` : ''}
      <button class="btn btn-primary" onclick="${nextFn}" style="flex:1">${nextLabel}</button>
    </div>`
  }

  function pName(id) {
    const p = SbStore.getPerson(id)
    return p ? `${p.emoji||'👤'} ${p.name}` : '?'
  }

  function _lineText(bill, result) {
    if (isCalmSb()) return _lineTextCalm(bill, result)
    const div = '──────────────'
    const transferLines = result.transfers.length
      ? result.transfers.map(t => `• ${t.fromName} โอนให้ ${t.toName} ${fmt(t.amount)}`).join('\n')
      : 'ทุกคนไม่ติดค้างแล้ว 🎉'
    const shareLines = result.personResults.map(p => `• ${p.name}: ${fmt(p.finalShare)}`).join('\n')
    return [
      `🍽️ ${bill.title||'หารบิล'}  ${thaiDate(bill.date)}`,
      div,
      '💸 สรุปการโอน',
      transferLines,
      div,
      '💰 ยอดจ่ายต่อคน',
      shareLines,
      div,
      `ยอดรวม ${fmt(result.finalTotal)}`,
    ].join('\n')
  }

  // Calm: the same message without emoji (the copy people paste in chat).
  function _lineTextCalm(bill, result) {
    const transferLines = result.transfers.length
      ? result.transfers.map(t => `• ${t.fromName} โอนให้ ${t.toName} ${fmt(t.amount)}`).join('\n')
      : 'ทุกคนจ่ายครบแล้ว ไม่ต้องโอนกัน'
    return [
      `${bill.title || 'หารบิล'} · ${thaiDate(bill.date)}`,
      '',
      'สรุปการโอน',
      transferLines,
      '',
      'ยอดของแต่ละคน',
      result.personResults.map(p => `• ${p.name}: ${fmt(p.finalShare)}`).join('\n'),
      '',
      `ยอดรวม ${fmt(result.finalTotal)}`,
    ].join('\n')
  }

  function _fallbackCopy(elId) {
    const el = document.getElementById(elId)
    if (!el) return
    const prev = el.style.cssText
    el.style.cssText = 'position:static;opacity:1;left:auto'
    el.select()
    try { document.execCommand('copy'); notify('คัดลอกแล้ว', 'success') } catch(_) { notify('กรุณา copy เอง', 'info') }
    el.style.cssText = prev
  }

  function _clipCopy(text, elId) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text)
        .then(() => notify('คัดลอกแล้ว', 'success'))
        .catch(() => _fallbackCopy(elId))
    } else {
      _fallbackCopy(elId)
    }
  }

  // ── Calm Minimal split bill (atlas "หารบิล" / "รายละเอียดบิล" /
  // "สมาชิก" / "เก็บบิล" / "เก็บสมาชิก" / "หารบิล · ว่าง") ─────────────
  // One row per bill (the row opens the detail); per-person rows carry one
  // action ("ได้รับ") only when a linked payment can take the money back;
  // the rest sits in the "…" menu. People rows open a menu (แก้ชื่อ / เก็บ).
  const isCalmSb = () => document.documentElement.classList.contains('ui-v2') && !!window.MTIcons
  const initialSb = name => esc((Array.from(String(name || '').trim())[0] || '?').toUpperCase())
  const shortDateSb = d => {
    const full = thaiDate(d)
    const year = ' ' + String(Number(String(todayStr()).slice(0, 4)) + 543)
    return full.endsWith(year) ? full.slice(0, -year.length) : full
  }

  function billStateCalm(b) {
    const result = calcResult(b)
    const total = runPipeline(itemSubtotal(b), b.pipeline, b.rounding).finalTotal
    const ownerId = b.ownerPersonId || ''
    const linkState = splitBillLinkState(b)
    const receivable = linkState.linkedTxId && typeof App.getSharedReceivableForTx === 'function' ? App.getSharedReceivableForTx(linkState.linkedTxId) : null
    const owner = ownerId ? result.personResults.find(x => x.id === ownerId) : null
    const ownerNet = r2(owner?.net || 0)
    const waiting = ownerNet > 0.005 ? r2(receivable ? Number(receivable.remaining || 0) : ownerNet) : 0
    const owe = ownerNet < -0.005 ? r2(-ownerNet) : 0
    const settlements = receivable?.transferSettlements || []
    const settledCount = settlements.filter(x => Number(x.remaining || 0) <= 0.005).length
    const done = !result.transfers.length || (!!receivable && waiting <= 0.005 && owe <= 0.005)
    return { result, total, ownerId, linkState, receivable, waiting, owe, settlements, settledCount, done }
  }

  function billRowCalm(b) {
    const I = window.MTIcons
    const st = billStateCalm(b)
    const n = (b.peopleIds || []).length
    const sub = [shortDateSb(b.date), `${n} คน`, st.settlements.length && !st.done ? `ได้คืน ${st.settledCount}/${st.settlements.length}` : ''].filter(Boolean).join(' · ')
    if (b.archived) {
      return `<div class="cm-row sb-row is-done" data-bill-id="${esc(b.id)}">
        ${I.tile('split')}
        <div class="cm-row-main"><span class="cm-row-title">${esc(b.title || 'ไม่มีชื่อ')}</span><span class="cm-row-sub">${esc(`${shortDateSb(b.date)} · เก็บแล้ว`)}</span></div>
        <button type="button" class="cm-btn ghost sm" onclick="App._sbRestoreBill(${jsArg(b.id)})">เรียกคืน</button>
      </div>`
    }
    return `<div class="cm-row sb-row${st.done ? ' is-done' : ''}" role="button" tabindex="0" data-bill-id="${esc(b.id)}" onclick="App.openSplitBillDetail(${jsArg(b.id)})">
      ${I.tile('split')}
      <div class="cm-row-main">
        <span class="cm-row-title">${esc(b.title || 'ไม่มีชื่อ')}</span>
        <span class="cm-row-sub">${esc(sub)}</span>
        ${st.done && st.result.personResults.length ? '<span class="cm-row-badges"><span class="cm-badge income">ครบแล้ว</span></span>' : ''}
      </div>
      <div class="cm-row-value sb-value"><b class="cm-num">${fmt(st.total)}</b>${st.waiting > 0 ? `<span class="cm-caption">รอรับ ${fmt(st.waiting)}</span>` : st.owe > 0 ? `<span class="cm-caption">ต้องจ่าย ${fmt(st.owe)}</span>` : ''}</div>
      ${I.glyph('chevR', 18)}
    </div>`
  }

  function openSplitBillScreenCalm(bills, archivedBills) {
    const I = window.MTIcons
    const states = bills.map(billStateCalm)
    const hasOwner = bills.some(b => b.ownerPersonId)
    const waiting = states.reduce((sum, st) => sum + st.waiting, 0)
    const owe = states.reduce((sum, st) => sum + st.owe, 0)
    const body = bills.length || archivedBills.length
      ? `${bills.length && hasOwner ? `<div class="cm-stats sb-stats">
            <div class="cm-stat"><span class="cm-stat-label">รอรับคืน</span><b class="cm-num">${fmt(r2(waiting))}</b></div>
            <div class="cm-stat"><span class="cm-stat-label">ต้องจ่ายคืน</span><b class="cm-num">${fmt(r2(owe))}</b></div>
          </div>` : ''}
        ${bills.length ? `<div class="cm-card sb-list">${bills.map(billRowCalm).join('')}</div>` : '<p class="cm-caption sb-hint">ไม่มีบิลที่ยังใช้งาน</p>'}
        ${archivedBills.length ? `<div class="cm-label"><span>บิลที่เก็บไว้</span><span>${archivedBills.length} บิล</span></div><div class="cm-card sb-list">${archivedBills.map(billRowCalm).join('')}</div>` : ''}`
      : `<div class="cm-empty">${I.tile('split', { size: 'xl' })}<b>ยังไม่มีบิลร่วม</b><p>สร้างบิลแล้วใส่รายการอาหาร แอปจะคิดยอดต่อคนพร้อมค่าบริการและ VAT ให้</p><button type="button" class="cm-btn sm" onclick="App.openSplitBillForm()">${I.glyph('plus', 18)}สร้างบิล</button></div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>หารบิล</h2>
        <div class="sb-head-actions">
          <button type="button" class="btn-icon" aria-label="สมาชิก" onclick="App.openSplitPeopleScreen()">${I.glyph('people', 22)}</button>
          <button type="button" class="btn-icon" aria-label="สร้างบิล" onclick="App.openSplitBillForm()">${I.glyph('plus', 22)}</button>
        </div>
      </div>
      <div class="sub-scroll sb-calm">${body}</div>`)
  }

  function sbPersonRowCalm(p, st, bill) {
    const I = window.MTIcons
    const isOwner = p.id === st.ownerId
    const out = st.result.transfers.filter(t => t.from === p.id)
    const inn = st.result.transfers.filter(t => t.to === p.id)
    const settle = st.settlements.find(x => x.from === p.id && x.to === st.ownerId) || null
    let badge = ''
    if (isOwner) badge = '<span class="cm-badge primary">คุณ</span>'
    else if (settle) badge = Number(settle.remaining || 0) <= 0.005 ? '<span class="cm-badge income">คืนแล้ว</span>' : Number(settle.received || 0) > 0 ? '<span class="cm-badge amber">คืนบางส่วน</span>' : '<span class="cm-badge amber">ค้าง</span>'
    const sub = isOwner
      ? `ส่วนของคุณ · จ่ายไป ${fmt(p.paid)}`
      : out.length ? out.map(t => `โอนให้ ${t.toName} ${fmt(t.amount)}`).join(' · ')
        : inn.length ? `ได้รับคืน ${fmt(inn.reduce((sum, t) => sum + t.amount, 0))}`
          : 'ไม่ติดค้าง'
    const canReceive = st.linkState.linkedTxId && settle && Number(settle.remaining || 0) > 0.005
    const action = canReceive
      ? `<button type="button" class="cm-btn ghost sm" onclick="App.openSharedExpenseReimbursement(${jsArg(st.linkState.linkedTxId)},{amount:${r2(settle.remaining)},splitBillId:${jsArg(bill.id)},fromSplitPersonId:${jsArg(settle.from)},toSplitPersonId:${jsArg(settle.to)},sourceName:${jsArg(bill.title || 'บิลร่วม')}})">ได้รับ</button>`
      : ''
    return `<div class="cm-row sb-person-row">
      <span class="sb-initial" aria-hidden="true">${initialSb(p.name)}</span>
      <div class="cm-row-main"><span class="cm-row-title">${esc(p.name)}</span><span class="cm-row-sub">${esc(sub)}</span>${badge ? `<span class="cm-row-badges">${badge}</span>` : ''}</div>
      <b class="cm-num sb-share">${fmt(p.finalShare)}</b>
      ${action}
    </div>`
  }

  function sbLinkedCalm(bill, st) {
    const I = window.MTIcons
    const ls = st.linkState
    const tx = ls.tx || (ls.linkedTxId ? findTx(ls.linkedTxId) : null)
    if (tx && (ls.status === 'linked' || ls.status === 'mismatch')) {
      const cat = (S?.categories?.expense || []).find(c => c.id === tx.categoryId)
      const wallet = (S?.wallets || []).find(w => w.id === tx.walletId)
      return `<div class="cm-row sb-linked-row" role="button" tabindex="0" onclick="App.openSplitBillLinkedTransaction(${jsArg(bill.id)})">
        ${I.tile(I.iconFor(cat || {}, 'food'))}
        <div class="cm-row-main"><span class="cm-row-title">${esc(tx.merchant || bill.title || 'รายการจ่าย')}</span><span class="cm-row-sub">${esc([wallet?.name, shortDateSb(tx.date)].filter(Boolean).join(' · '))}</span>${ls.status === 'mismatch' ? `<span class="cm-row-badges"><span class="cm-badge amber">ข้อมูลไม่ตรง · แตะเพื่ออัปเดต</span></span>` : ''}</div>
        <b class="cm-num cm-out">−${fmt(tx.amount)}</b>
        ${I.glyph('chevR', 18)}
      </div>`
    }
    const title = ls.status === 'orphaned' ? 'สร้างรายการจ่ายใหม่' : 'สร้างรายการจ่าย'
    return `<div class="cm-row sb-linked-row" role="button" tabindex="0" onclick="App.openSplitBillLinkedTxForm(${jsArg(bill.id)})">
      <span class="sb-link-ico" aria-hidden="true">${I.glyph('link', 18)}</span>
      <div class="cm-row-main"><span class="cm-row-title">${title}</span><span class="cm-row-sub">${esc(ls.message || '')}</span></div>
      ${I.glyph('chevR', 18)}
    </div>`
  }

  function openSplitBillDetailCalm(bill) {
    const I = window.MTIcons
    const st = billStateCalm(bill)
    const result = st.result
    const payers = result.personResults.filter(p => p.paid > 0.005)
    const payerName = p => p.id === st.ownerId ? 'คุณ' : p.name
    const paidLine = payers.length === 1
      ? `${payerName(payers[0])} จ่าย${Math.abs(payers[0].paid - result.finalTotal) <= 0.5 ? 'ทั้งบิล' : ` ${fmt(payers[0].paid)}`}`
      : payers.length ? `จ่ายร่วม ${payers.length} คน` : 'ยังไม่ได้ระบุคนจ่าย'
    const rec = st.receivable
    const stats = rec && Number(rec.expectedReimbursement || 0) > 0
      ? `<div class="cm-stats sb-stats"><div class="cm-stat"><span class="cm-stat-label">รอรับ</span><b class="cm-num">${fmt(rec.remaining)}</b></div><div class="cm-stat"><span class="cm-stat-label">ได้คืนแล้ว</span><b class="cm-num cm-in">${fmt(rec.received)}</b></div></div>`
      : st.waiting > 0 ? `<div class="cm-stats sb-stats"><div class="cm-stat"><span class="cm-stat-label">รอรับ</span><b class="cm-num">${fmt(st.waiting)}</b></div></div>` : ''
    const warns = result.warnings.map(w => `<div class="sb-warn" role="note">${I.glyph('warn', 18)}<span>${esc(w)}</span></div>`).join('')
    const unassigned = rec?.reimbursements?.filter(t => !t.fromSplitPersonId).reduce((sum, t) => sum + Number(t.amount || 0), 0) || 0
    const manual = bill.manualTotal && Math.abs(r2(bill.manualTotal - result.finalTotal)) > 0.5 ? ` · ยอดบนใบเสร็จ ${fmt(bill.manualTotal)}` : ''
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.openSplitBillScreen()">${I.glyph('chevL', 22)}</button>
        <h2>${esc(bill.title || 'ไม่มีชื่อ')}</h2>
        <div class="sb-head-actions">
          <button type="button" class="btn-icon" aria-label="แก้ไขบิล" onclick="App.openSplitBillForm(${jsArg(bill.id)})">${I.glyph('edit', 20)}</button>
          <button type="button" class="btn-icon" aria-label="ตัวเลือกเพิ่มเติม" onclick="App._sbDetailActionsCalm(${jsArg(bill.id)})">${I.glyph('dots', 22)}</button>
        </div>
      </div>
      <div class="sub-scroll sb-calm sb-detail-calm">
        <section class="sb-hero" aria-label="ยอดบิล">
          <span class="cm-caption">ยอดบิล</span>
          <div class="cm-hero">${fmt(result.finalTotal)}</div>
          <span class="cm-caption">${esc(`${thaiDate(bill.date)} · ${paidLine}${manual}`)}</span>
        </section>
        ${stats}
        ${warns}
        ${result.personResults.length ? `<div class="cm-card sb-list">${result.personResults.map(p => sbPersonRowCalm(p, st, bill)).join('')}</div>` : '<p class="cm-caption sb-hint">ยังไม่มีคนในบิลนี้ แตะแก้ไขเพื่อเพิ่ม</p>'}
        ${unassigned > 0 ? `<p class="cm-caption sb-hint">รับคืนไม่ระบุคน ${fmt(unassigned)}</p>` : ''}
        <div class="cm-label"><span>ผูกกับรายการจ่าย</span></div>
        <div class="cm-card sb-list">${sbLinkedCalm(bill, st)}</div>
        <textarea id="sb-detail-copy" class="sb-copy-buffer" aria-hidden="true" tabindex="-1">${esc(_lineText(bill, result))}</textarea>
      </div>`)
  }

  App._sbDetailActionsCalm = function (billId) {
    const bill = SbStore.getBill(billId)
    if (!bill) return
    const st = billStateCalm(bill)
    const rec = st.receivable
    App.openActionSheet({
      title: bill.title || 'บิลร่วม',
      sub: `${fmt(st.result.finalTotal)} · ${thaiDate(bill.date)}`,
      actions: [
        { label: 'แก้ไขบิล', icon: 'edit', run: () => App.openSplitBillForm(billId) },
        rec && Number(rec.remaining || 0) > 0.005 ? { label: `บันทึกรับคืน ${fmt(rec.remaining)}`, icon: 'down', run: () => App.openSharedExpenseReimbursement(st.linkState.linkedTxId, { splitBillId: bill.id, sourceName: bill.title || 'บิลร่วม' }) } : null,
        { label: 'คัดลอกข้อความสรุป', icon: 'copy', run: () => App._sbDetailCopyLine() },
        { label: 'ทำซ้ำบิล', icon: 'list', run: () => App._sbCopy(billId) },
        { label: 'เก็บบิล', icon: 'inbox', tone: 'text danger', run: () => App._sbDelete(billId) },
      ].filter(Boolean),
    })
  }

  function openSplitPeopleScreenCalm() {
    const I = window.MTIcons
    const people = SbStore.loadPeople()
    const active = people.filter(p => !p.archived)
    const archived = people.filter(p => p.archived)
    const row = p => `<div class="cm-row sb-member-row${p.archived ? ' is-done' : ''}" role="button" tabindex="0" onclick="App._sbPersonActionsCalm(${jsArg(p.id)})">
        <span class="sb-initial" aria-hidden="true">${initialSb(p.name)}</span>
        <div class="cm-row-main"><span class="cm-row-title">${esc(p.name)}</span>${p.archived ? '<span class="cm-row-sub">เก็บแล้ว · แตะเพื่อเรียกคืน</span>' : ''}</div>
        ${I.glyph('dots', 18)}
      </div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.openSplitBillScreen()">${I.glyph('chevL', 22)}</button>
        <h2>สมาชิก</h2>
        <span class="sb-head-gap" aria-hidden="true"></span>
      </div>
      <div class="sub-scroll sb-calm sb-people-calm">
        <div class="sb-add-person">
          <input class="form-input" id="sbp-newname" placeholder="พิมพ์ชื่อสมาชิก" maxlength="50" aria-label="ชื่อสมาชิกใหม่" onkeydown="if(event.key==='Enter')App._sbAddPerson()">
          <button type="button" class="cm-btn sm" onclick="App._sbAddPerson()">เพิ่ม</button>
        </div>
        ${active.length ? `<div class="cm-card sb-list">${active.map(row).join('')}</div>` : (archived.length ? '' : `<div class="cm-empty">${I.tile('people', { size: 'xl' })}<b>ยังไม่มีสมาชิก</b><p>เพิ่มชื่อเพื่อนที่หารบิลด้วยกันบ่อย ๆ ไว้เลือกตอนสร้างบิล</p></div>`)}
        ${archived.length ? `<div class="cm-label"><span>เก็บไว้</span><span>${archived.length} คน</span></div><div class="cm-card sb-list">${archived.map(row).join('')}</div>` : ''}
      </div>`, noAnim)
  }

  App._sbPersonActionsCalm = function (personId) {
    const p = SbStore.getPerson(personId)
    if (!p) return
    const actions = p.archived
      ? [{ label: 'เรียกคืน', icon: 'refresh', run: () => App._sbRestorePerson(personId) }]
      : [
          { label: 'แก้ชื่อ', icon: 'edit', run: () => App._sbRenamePersonCalm(personId) },
          { label: 'เก็บสมาชิก', icon: 'inbox', tone: 'text danger', run: () => App._sbDeletePerson(personId) },
        ]
    App.openActionSheet({ title: p.name, actions: actions.filter(Boolean) })
  }

  App._sbRenamePersonCalm = function (personId) {
    const p = SbStore.getPerson(personId)
    if (!p) return
    App.askText({ title: 'แก้ชื่อสมาชิก', label: 'ชื่อ', value: p.name, maxLength: 50, confirmLabel: 'บันทึก' }).then(value => {
      if (value == null) return
      const name = String(value).trim()
      if (!name) return notify('กรุณากรอกชื่อ', 'error')
      const err = (window._fieldTooLong || function () {})(name, (window.FIELD_MAX || {}).name || 50, 'ชื่อสมาชิก')
      if (err) return notify(err, 'error')
      const existing = SbStore.getPerson(personId); if (!existing) return
      if (!SbStore.upsertPerson({ ...existing, name, updatedAt: nowISO() })) return notify('บันทึกสมาชิกไม่สำเร็จ กรุณาลองใหม่', 'error')
      notify('แก้ไขแล้ว', 'success')
      App.openSplitPeopleScreen()
    })
  }

  // ── Calm shared money (atlas "เงินที่แชร์กับคนอื่น") ────────────────
  // Who owes you and whom you owe, from your side of each active bill
  // (bills that say which person is you), net of refunds already recorded
  // against the linked expense. Opened from App.openSharedFinanceDashboard.
  function sharedLedgerCalm() {
    const bills = SbStore.loadBills().filter(b => !b.archived)
    const rows = new Map()
    let waiting = 0, owe = 0, noOwner = 0
    bills.forEach(b => {
      const ownerId = b.ownerPersonId || ''
      if (!ownerId) { if ((b.items || []).length) noOwner++; return }
      const st = billStateCalm(b)
      st.result.transfers.forEach(t => {
        let otherId, otherName, amount
        if (String(t.to) === String(ownerId)) {
          const settle = st.settlements.find(x => String(x.from) === String(t.from) && String(x.to) === String(ownerId))
          amount = r2(settle ? Math.max(0, Number(settle.remaining || 0)) : t.amount)
          otherId = t.from; otherName = t.fromName
          waiting += amount
        } else if (String(t.from) === String(ownerId)) {
          amount = -r2(t.amount)
          otherId = t.to; otherName = t.toName
          owe += -amount
        } else return
        const row = rows.get(otherId) || { id: otherId, name: SbStore.getPerson(otherId)?.name || otherName || 'ไม่ทราบชื่อ', net: 0, bills: [] }
        row.net = r2(row.net + amount)
        row.bills.push({ id: b.id, title: b.title || 'ไม่มีชื่อ', amount })
        rows.set(otherId, row)
      })
    })
    const people = [...rows.values()].sort((a, b) => (Math.abs(b.net) > 0.005) - (Math.abs(a.net) > 0.005) || Math.abs(b.net) - Math.abs(a.net))
    return { billCount: bills.length, waiting: r2(waiting), owe: r2(owe), net: r2(waiting - owe), people, noOwner }
  }

  function sharedPersonRowCalm(row) {
    const I = window.MTIcons
    const open = row.bills.filter(x => Math.abs(x.amount) > 0.005)
    const settled = !open.length
    const titles = (settled ? row.bills : open).map(x => x.title)
    const sub = settled ? 'เคลียร์แล้ว' : titles.slice(0, 2).join(', ') + (titles.length > 2 ? ` และอีก ${titles.length - 2} บิล` : '')
    const value = settled ? '' : `<b class="cm-num ${row.net >= 0 ? 'cm-in' : 'cm-out'}">${row.net >= 0 ? '+' : '−'}${fmt(Math.abs(row.net))}</b>`
    return `<div class="cm-row sb-row shared-person-row${settled ? ' is-done' : ''}" role="button" tabindex="0" data-person-id="${esc(row.id)}" onclick="App._sharedPersonBillsCalm(${jsArg(row.id)})">
      <span class="sb-initial" aria-hidden="true">${initialSb(row.name)}</span>
      <div class="cm-row-main"><span class="cm-row-title">${esc(row.name)}</span><span class="cm-row-sub">${esc(sub)}</span>${settled ? '<span class="cm-row-badges"><span class="cm-badge income">สมดุล</span></span>' : row.net < 0 ? '<span class="cm-row-badges"><span class="cm-badge amber">คุณต้องจ่าย</span></span>' : ''}</div>
      ${value ? `<div class="cm-row-value">${value}</div>` : ''}
      ${I.glyph('chevR', 18)}
    </div>`
  }

  App._openSharedFinanceDashboardCalm = function () {
    const I = window.MTIcons
    const s = sharedLedgerCalm()
    const caption = s.net > 0.005 ? 'คนอื่นค้างคุณมากกว่า' : s.net < -0.005 ? 'คุณค้างคนอื่นมากกว่า' : s.people.length ? 'ไม่มียอดค้างกัน' : 'ยังไม่มียอดค้าง'
    const hero = `<section class="sb-hero shared-hero" aria-label="ยอดสุทธิ">
        <span class="cm-caption">สุทธิ</span>
        <div class="cm-hero ${s.net > 0.005 ? 'cm-in' : s.net < -0.005 ? 'cm-out' : ''}">${s.net > 0.005 ? '+' : s.net < -0.005 ? '−' : ''}${fmt(Math.abs(s.net))}</div>
        <span class="cm-caption">${caption}</span>
      </section>
      <div class="cm-stats sb-stats">
        <div class="cm-stat"><span class="cm-stat-label">รอรับ</span><b class="cm-num">${fmt(s.waiting)}</b></div>
        <div class="cm-stat"><span class="cm-stat-label">ต้องจ่าย</span><b class="cm-num">${fmt(s.owe)}</b></div>
      </div>`
    const hint = s.noOwner ? `<p class="cm-hint sb-hint">มี ${s.noOwner} บิลที่ยังไม่ได้ระบุว่าใครคือคุณ จึงยังไม่นับในยอดนี้ แก้ได้ที่ "คนที่เป็นเรา" ในบิล</p>` : ''
    const links = `<div class="shared-links">
        <button type="button" class="cm-btn ghost" onclick="App.openSplitBillScreen()">ไปหารบิล</button>
        <button type="button" class="cm-btn ghost" onclick="App.openGoalRebalanceCompare?.()">เทียบแผนเป้าหมาย</button>
      </div>`
    const body = s.billCount
      ? `${hero}
        ${s.people.length ? `<div class="cm-card sb-list">${s.people.map(sharedPersonRowCalm).join('')}</div>` : '<p class="cm-caption sb-hint">ยังไม่มีใครต้องคืนเงินกัน</p>'}
        ${hint}${links}`
      : `<div class="cm-empty">${I.tile('people', { size: 'xl' })}<b>ยังไม่มีบิลร่วม</b><p>สร้างบิลแรกเพื่อดูว่าใครต้องคืนเงินคุณ และคุณต้องคืนใคร</p><button type="button" class="cm-btn sm" onclick="App.openSplitBillForm()">${I.glyph('plus', 18)}สร้างบิล</button></div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>เงินที่แชร์กับคนอื่น</h2>
      </div>
      <div class="sub-scroll sb-calm sb-detail-calm shared-calm">${body}</div>`)
  }

  // Row tap: one bill opens it; several list them to pick from.
  App._sharedPersonBillsCalm = function (personId) {
    const row = sharedLedgerCalm().people.find(x => String(x.id) === String(personId))
    if (!row) return
    const open = row.bills.filter(x => Math.abs(x.amount) > 0.005)
    const list = open.length ? open : row.bills
    if (list.length === 1) return App.openSplitBillDetail(list[0].id)
    App.openActionSheet({
      title: row.name,
      sub: row.net > 0.005 ? `ค้างคุณ ${fmt(row.net)}` : row.net < -0.005 ? `คุณต้องจ่าย ${fmt(-row.net)}` : 'เคลียร์แล้ว',
      actions: list.map(x => ({ label: Math.abs(x.amount) > 0.005 ? `${x.title} · ${x.amount > 0 ? '+' : '−'}${fmt(Math.abs(x.amount))}` : x.title, icon: 'split', run: () => App.openSplitBillDetail(x.id) })).filter(Boolean),
    })
  }

  // ══════════════════════════════════════════════════════════════
  //  HOME / HISTORY
  // ══════════════════════════════════════════════════════════════
  App.openSplitBillScreen = function () {
    if (isCalmSb()) { const all = SbStore.loadBills(); return openSplitBillScreenCalm(all.filter(b => !b.archived), all.filter(b => b.archived)) }
    const allBills = SbStore.loadBills()
    const bills = allBills.filter(b => !b.archived)
    const archivedBills = allBills.filter(b => b.archived)

    const cards = bills.map(b => {
      const sub   = itemSubtotal(b)
      const total = runPipeline(sub, b.pipeline, b.rounding).finalTotal
      const n     = (b.peopleIds||[]).length
      return `<div class="card card-pad sb-bill-row" onclick="App.openSplitBillDetail(${jsArg(b.id)})">
        <div style="display:flex;align-items:center;gap:10px">
          <div style="flex:1;min-width:0">
            <div style="font-weight:700;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(b.title||'ไม่มีชื่อ')}</div>
            <div style="font-size:12px;color:var(--muted);margin-top:2px">${thaiDate(b.date)} · ${n} คน</div>
          </div>
          <div style="text-align:right;flex-shrink:0">
            <div style="font-weight:800;color:var(--primary)">${fmt(total)}</div>
          </div>
        </div>
      </div>`
    }).join('')
    const archivedCards = archivedBills.map(b => `<div class="card card-pad" style="opacity:.62">
      <div style="display:flex;align-items:center;gap:10px">
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(b.title||'ไม่มีชื่อ')}</div>
          <div style="font-size:12px;color:var(--muted);margin-top:2px">${thaiDate(b.date)} · เก็บแล้ว</div>
        </div>
        <button class="btn btn-secondary btn-sm" onclick="event.stopPropagation();App._sbRestoreBill(${jsArg(b.id)})" style="width:auto">เรียกคืน</button>
      </div>
    </div>`).join('')

    App.openSubScreen(`
      <div class="sub-header">
        <button class="btn-icon" onclick="App.closeSubScreen()">←</button>
        <h2 style="flex:1">หารบิล</h2>
        <button class="btn btn-secondary btn-sm" onclick="App.openSplitPeopleScreen()" style="width:auto">สมาชิก</button>
        <button class="btn btn-primary btn-sm" onclick="App.openSplitBillForm()" style="width:auto;margin-left:6px">+ เพิ่มบิล</button>
      </div>
      <div class="sub-scroll" style="padding:12px 16px 40px">
        ${bills.length
          ? `<div style="display:flex;flex-direction:column;gap:8px">${cards}</div>`
          : `<div style="text-align:center;padding:48px 0;color:var(--muted)">
              <div style="font-size:40px">🍽️</div>
              <div style="font-weight:700;margin-top:8px">ยังไม่มีบิล</div>
              <div style="font-size:13px;margin-top:4px">แตะ + บิล เพื่อเริ่ม</div>
            </div>`}
        ${archivedBills.length ? `<details style="margin-top:18px"><summary style="font-size:13px;color:var(--muted);cursor:pointer">บิลที่เก็บไว้ (${archivedBills.length})</summary><div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">${archivedCards}</div></details>` : ''}
      </div>`)
  }

  // ══════════════════════════════════════════════════════════════
  //  BILL DETAIL
  // ══════════════════════════════════════════════════════════════
  App.openSplitBillDetail = function (billId) {
    const bill = SbStore.getBill(billId)
    if (!bill) return notify('ไม่พบบิล', 'error')
    if (isCalmSb()) return openSplitBillDetailCalm(bill)
    const result = calcResult(bill)
    const linkState = splitBillLinkState(bill)
    const ownerSummary = linkState.expected || splitBillOwnerSummary(bill)
    const ownerPersonId = ownerSummary.ownerId || bill.ownerPersonId || ''
    const receivable = linkState.linkedTxId && typeof App.getSharedReceivableForTx === 'function'
      ? App.getSharedReceivableForTx(linkState.linkedTxId)
      : null

    const personRows = result.personResults.map(p => `
      <div class="detail-row">
        <div style="flex:1">
          <div style="font-weight:600">${esc(p.name)}</div>
          <div style="font-size:12px;color:var(--muted)">ยอดจ่าย ${fmt(p.finalShare)} · จ่ายไปแล้ว ${fmt(p.paid)}</div>
        </div>
        <div style="text-align:right;font-weight:700;color:${p.net>0?'var(--income)':p.net<0?'var(--expense)':'var(--muted)'}">
          ${p.net>0?`ได้คืน ${fmt(p.net)}`:p.net<0?`ต้องจ่าย ${fmt(-p.net)}`:'ไม่ติดค้าง'}
        </div>
      </div>`).join('')

    const transferRows = result.transfers.length
      ? result.transfers.map(t=>{
          const settlement = receivable?.transferSettlements?.find(row => row.from === t.from && row.to === t.to) || null
          const received = r2(settlement?.received || 0)
          const remaining = settlement ? r2(settlement.remaining || 0) : r2(t.amount || 0)
          return `
          <div class="detail-row">
            <div style="flex:1">
              <div style="display:flex;align-items:center;gap:6px;font-weight:600">
                <span>${esc(t.fromName)}</span>
                <span style="color:var(--primary);font-size:18px;line-height:1">→</span>
                <span>${esc(t.toName)}</span>
              </div>
              ${settlement ? `<div style="font-size:12px;color:var(--muted);margin-top:2px">คืนแล้ว ${fmt(received)} · ค้าง ${fmt(remaining)}${settlement.status === 'over_reimbursed' ? ' · รับเกิน' : ''}</div>` : ''}
            </div>
            <div style="display:flex;align-items:center;gap:8px">
              <div style="font-weight:800;color:var(--primary)">${fmt(t.amount)}</div>
              ${linkState.linkedTxId && remaining > 0 && String(t.to || '') === String(ownerPersonId || '') ? `<button class="btn btn-secondary btn-sm" style="width:auto" onclick="App.openSharedExpenseReimbursement(${jsArg(linkState.linkedTxId)},{amount:${remaining},splitBillId:${jsArg(bill.id)},fromSplitPersonId:${jsArg(t.from)},toSplitPersonId:${jsArg(t.to)},sourceName:${jsArg(bill.title || 'บิลร่วม')}})">รับคืน</button>` : ''}
            </div>
          </div>`
        }).join('')
      : `<div style="color:var(--muted);font-size:13px;padding:8px 0">ทุกคนไม่ติดค้างแล้ว 🎉</div>`
    const unassignedReceived = receivable?.reimbursements
      ?.filter(t => !t.fromSplitPersonId)
      .reduce((sum, t) => sum + Number(t.amount || 0), 0) || 0
    const unassignedRow = unassignedReceived > 0
      ? `<div class="detail-row" style="background:rgba(100,116,139,.08);border-radius:8px;margin-top:8px">
          <div style="font-size:12px;color:var(--muted)">รับคืนไม่ระบุคน</div>
          <div style="font-weight:800;color:var(--income)">${fmt(unassignedReceived)}</div>
        </div>`
      : ''

    const warnHtml = result.warnings.map(w =>
      `<div style="background:var(--elevated);border-radius:8px;padding:10px 12px;margin-bottom:8px;font-size:13px;color:var(--expense)">⚠️ ${esc(w)}</div>`
    ).join('')
    const linkTone = linkState.status === 'linked'
      ? { bg: 'rgba(34,197,94,.10)', color: 'var(--success,#22c55e)' }
      : linkState.status === 'mismatch'
        ? { bg: 'rgba(245,158,11,.10)', color: 'var(--warning,#f59e0b)' }
        : linkState.status === 'needs_owner' || linkState.status === 'needs_payment'
          ? { bg: 'rgba(100,116,139,.10)', color: 'var(--muted)' }
          : { bg: 'rgba(239,68,68,.08)', color: 'var(--expense)' }
    const linkCard = `
      <div class="card card-pad" style="margin-bottom:12px;background:${linkTone.bg};border:1px solid var(--border)">
        <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start">
          <div>
            <div style="font-size:12px;color:var(--muted)">รายการจ่ายที่เชื่อม</div>
            <div style="font-weight:700;color:${linkTone.color};margin-top:4px">${esc(linkState.message)}</div>
            ${ownerSummary.ownerName ? `<div style="font-size:12px;color:var(--muted);margin-top:6px">เรา: ${esc(ownerSummary.ownerName)} · จ่าย ${fmt(ownerSummary.paidAmount)} · ส่วนเรา ${fmt(ownerSummary.shareAmount)}</div>` : ''}
          </div>
            ${ownerSummary.reimbursableAmount > 0 ? `<div style="text-align:right;flex-shrink:0"><div style="font-size:12px;color:var(--muted)">เพื่อนค้างเรา</div><div style="font-weight:800;color:var(--income)">${fmt(receivable?.remaining ?? ownerSummary.reimbursableAmount)}</div>${receivable?.received ? `<div style="font-size:11px;color:var(--muted);margin-top:2px">รับแล้ว ${fmt(receivable.received)}</div>` : ''}</div>` : ''}
        </div>
      </div>`
    const linkButtons = linkState.status === 'linked'
      ? `<button class="btn btn-primary flex-1" onclick="App.openSplitBillLinkedTransaction(${jsArg(billId)})">เปิดรายการจ่าย</button>`
      : `<button class="btn btn-primary flex-1" onclick="App.openSplitBillLinkedTxForm(${jsArg(billId)})">${linkState.status === 'mismatch' ? 'อัปเดตรายการจ่าย' : 'สร้างรายการจ่าย'}</button>`

    const copyText = _lineText(bill, result)

    App.openSubScreen(`
      <div class="sub-header">
        <button class="btn-icon" onclick="App.openSplitBillScreen()">←</button>
        <h2 style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(bill.title||'ไม่มีชื่อ')}</h2>
        <button class="btn btn-secondary btn-sm" onclick="App.openSplitBillForm(${jsArg(billId)})" style="width:auto">✏️ แก้ไข</button>
      </div>
      <div class="sub-scroll" style="padding:12px 16px 40px">
        <div style="font-size:13px;color:var(--muted);margin-bottom:10px">📅 ${thaiDate(bill.date)}</div>

        <div class="card" style="padding:14px;margin-bottom:12px;text-align:center">
          <div style="font-size:12px;color:var(--muted)">ยอดสุดท้าย</div>
          <div style="font-size:28px;font-weight:800;color:var(--primary)">${fmt(result.finalTotal)}</div>
          ${bill.manualTotal&&Math.abs(r2(bill.manualTotal-result.finalTotal))>0.5
            ?`<div style="font-size:12px;color:var(--muted)">ยอดบิล: ${fmt(bill.manualTotal)}</div>`:''}
        </div>

        ${warnHtml}
        ${linkCard}

        <div class="sec-title">สรุปต่อคน</div>
        <div class="card card-pad" style="padding: 0px 10px;">${personRows||'<div style="color:var(--muted)">ยังไม่มีคน</div>'}</div>

        <div class="sec-title">โอนเงิน</div>
        <div class="card card-pad" style="padding: 0px 10px;">${transferRows}${unassignedRow}</div>

        <textarea id="sb-detail-copy" style="position:absolute;left:-9999px;top:0;opacity:0;width:1px;height:1px">${esc(copyText)}</textarea>

        <div style="display:flex;gap:8px;margin-top:16px">
          ${linkButtons}
          ${linkState.linkedTxId && receivable?.remaining > 0 ? `<button class="btn btn-secondary flex-1" onclick="App.openSharedExpenseReimbursement(${jsArg(linkState.linkedTxId)},{splitBillId:${jsArg(bill.id)},sourceName:${jsArg(bill.title || 'บิลร่วม')}})">รับคืน ${fmt(receivable.remaining)}</button>` : ''}
        </div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn btn-secondary flex-1" onclick="App.openSplitBillForm(${jsArg(billId)})">✏️ แก้ไข</button>
          <button class="btn btn-secondary flex-1" onclick="App._sbCopy(${jsArg(billId)})">⧉ ทำซ้ำ</button>
          <button class="btn btn-secondary flex-1" onclick="App._sbDetailCopyLine()">📋 ข้อความ</button>
        </div>
        <div style="height:1px;background:var(--border);margin:12px 0"></div>
        <button class="btn btn-outline" onclick="App._sbDelete(${jsArg(billId)})" style="width:100%;color:var(--expense);border-color:var(--expense)">🗑 ลบบิล</button>
      </div>`)
  }

  App._sbDetailCopyLine = function () {
    const el = document.getElementById('sb-detail-copy')
    if (el) _clipCopy(el.value, 'sb-detail-copy')
  }

  App._sbCopy = function (billId) {
    const bill = SbStore.getBill(billId); if (!bill) return
    const copy = { ...JSON.parse(JSON.stringify(bill)), id: genId(), linkedTransactionId: '', title: (bill.title||'บิล') + ' (สำเนา)', date: todayStr(), payments: {}, createdAt: nowISO(), updatedAt: nowISO() }
    if (!SbStore.upsertBill(copy)) return notify('ทำสำเนาบิลไม่สำเร็จ กรุณาลองใหม่', 'error')
    notify('ทำสำเนาบิลแล้ว', 'success')
    App.openSplitBillDetail(copy.id)
  }

  App._sbDelete = function (billId) {
    const bill = SbStore.getBill(billId); if (!bill) return
    const go = () => {
      if (!SbStore.archiveBill(billId)) return notify('เก็บบิลไม่สำเร็จ กรุณาลองใหม่', 'error')
      notify('เก็บบิลแล้ว', 'success'); App.openSplitBillScreen()
    }
    if (isCalmSb()) return App.showConfirm({ title:`เก็บบิล "${bill.title||'บิล'}"?`, confirmLabel:'เก็บ', body:'บิลจะย้ายไปที่ "บิลที่เก็บไว้" ข้อมูลการหารยังอยู่ครบ และเรียกคืนได้ทุกเมื่อ', onConfirm: go })
    App.showConfirm({ title:'เก็บบิล', danger:true, confirmLabel:'เก็บ', body:`เก็บ "${bill.title||'บิล'}" ออกจากรายการ?`, onConfirm: go })
  }

  App._sbRestoreBill = function (billId) {
    const bill = SbStore.getBill(billId); if (!bill) return
    if (!SbStore.upsertBill({ ...bill, archived: false, updatedAt: nowISO() })) return notify('เรียกคืนบิลไม่สำเร็จ กรุณาลองใหม่', 'error')
    notify('เรียกคืนบิลแล้ว', 'success')
    App.openSplitBillScreen()
  }

  // ══════════════════════════════════════════════════════════════
  //  WIZARD ENTRY
  // ══════════════════════════════════════════════════════════════
  App.openSplitBillForm = function (billId = '', opts = {}) {
    const existing = billId ? SbStore.getBill(billId) : null
    if (existing) {
      _draft = newDraft(JSON.parse(JSON.stringify(existing)))
      _step  = 1
    } else if (opts?.draftData) {
      _draft = newDraft(opts.draftData)
      _step  = 1
    } else {
      const saved = _loadDraft()
      if (saved) {
        const { _step: savedStep, ...draftData } = saved
        _draft = newDraft(draftData)
        _step  = Number(savedStep) || 1
      } else {
        _draft = newDraft({})
        _step  = 1
      }
    }
    _editingItemIdx = -1
    _editingItemOriginal = null
    _editingNewItem = false
    _sbRender()
  }

  let _sbPrevStep = 1

  function _sbRender(opts) {
    const animate = !opts || opts.animate !== false
    const dir = _step >= _sbPrevStep ? 'next' : 'prev'
    _sbPrevStep = _step

    switch (_step) {
      case 1: _sbStep1(noAnim); break
      case 2: _sbStep3(noAnim); break
      case 3: _sbStep4(noAnim); break
      case 4: _sbStep5(noAnim); break
      case 5: _sbStep6(noAnim); break
    }

    if (animate) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const scroll = document.querySelector('#sub-screen .sub-scroll')
        if (!scroll) return
        const cls = dir === 'prev' ? 'ccbr-panel-prev' : 'ccbr-panel-next'
        scroll.classList.add(cls)
        setTimeout(() => scroll.classList.remove('ccbr-panel-prev', 'ccbr-panel-next'), 1000)
      }))
    }
  }

  // ══════════════════════════════════════════════════════════════
  //  STEP 1 — ข้อมูลบิล + คน (merged)
  // ══════════════════════════════════════════════════════════════
  function _sbStep1(opts) {
    if (isCalmSb()) return _sbStep1Calm(opts)
    const selected = _draft.peopleIds
    const people   = SbStore.loadPeople().filter(p => !p.archived || selected.includes(p.id))
    const ownerOptions = selected.map(id => {
      const person = SbStore.getPerson(id)
      if (!person) return ''
      return `<option value="${esc(id)}"${_draft.ownerPersonId === id ? ' selected' : ''}>${esc(person.name)}</option>`
    }).join('')

    const chips = people.map(p => {
      const on = selected.includes(p.id)
      return `<button class="chip sb-person-chip${on?' active':''}" onclick="App._sbTogglePerson(${jsArg(p.id)})" style="min-width:60px">
        ${esc(p.emoji||'👤')} ${esc(p.name)}
      </button>`
    }).join('')

    App.openSubScreen(`
      ${stepHeader('App.openSplitBillScreen()')}
      <div class="sub-scroll" style="padding:16px 16px 40px">
        <div class="form-group">
          <label class="form-label">ชื่อบิล</label>
          <input class="form-input" id="sb1-title" value="${esc(_draft.title)}" placeholder="เช่น ข้าวเย็นวันศุกร์">
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:4px">
          <div class="form-group">
            <label class="form-label">วันที่</label>
            <input class="form-input" type="date" id="sb1-date" value="${esc(_draft.date)}">
          </div>
          <div class="form-group">
            <label class="form-label">ยอดบิล (฿)</label>
            <input class="form-input" type="text" inputmode="decimal" id="sb1-total" value="${_draft.manualTotal||''}" placeholder="ไม่ระบุ" oninput="App._fmtNum(this)">
          </div>
        </div>
        <div class="mt-divider" style="border-bottom:1px solid var(--border)"></div>
        <div style="display:flex;align-items:center;margin-top:4px;margin-bottom:8px">
          <span class="sec-title" style="font-size: 18px !important;color:var(--primary);margin: 0 !important;flex:1">สมาชิกในบิลนี้</span>
          <div style="display:flex;gap:6px">
            <button onclick="App._sbSelectAllPeople()" style="font-size:11px !important;color:var(--muted);background:transparent;border:1px solid var(--border);border-radius:8px;padding:2px 8px">เลือกทั้งหมด</button>
            <button onclick="App._sbClearAllPeople()" style="font-size:11px !important;color:var(--muted);background:transparent;border:1px solid var(--border);border-radius:8px;padding:2px 8px">ล้าง</button>
          </div>
        </div>
        ${chips ? `<div class="chips" style="flex-wrap:wrap;gap:8px;padding:0 0 12px">${chips}</div>` : ''}
        <div style="display:flex;gap:8px;margin-bottom:4px">
          <input class="form-input" id="sb2-newname" placeholder="พิมพ์ชื่อสมาชิกแล้วกด +"
            style="flex:1" onkeydown="if(event.key==='Enter')App._sbQuickAdd()">
          <button class="btn btn-secondary" onclick="App._sbQuickAdd()"
            style="width:80px;padding:0 18px;font-size:20px;line-height:1">+ เพิ่ม</button>
        </div>
        <div class="form-group">
          <label class="form-label">คนที่เป็นเรา <span style="color:var(--muted);font-weight:400">(ไว้ใช้เชื่อมรายการจ่าย)</span></label>
          <select class="form-input" id="sb1-owner">
            <option value="">ยังไม่ระบุ</option>
            ${ownerOptions}
          </select>
        </div>

        ${navRow(`ถัดไป: รายการอาหาร → (${selected.length} คน)`, 'App._sbNext1()')}
      </div>`, opts)
  }

  App._sbNext1 = function () {
    _draft.title       = document.getElementById('sb1-title')?.value.trim() || 'บิลใหม่'
    _draft.date        = document.getElementById('sb1-date')?.value || todayStr()
    _draft.manualTotal = numVal(document.getElementById('sb1-total'))
    _draft.ownerPersonId = document.getElementById('sb1-owner')?.value || ''
    const _sbTErr = (window._fieldTooLong || function(){})(  _draft.title, (window.FIELD_MAX || {}).title || 100, 'ชื่อบิล')
    if (_sbTErr) return notify(_sbTErr, 'error')
    if (!_draft.peopleIds.length) return notify('เลือกอย่างน้อย 1 คน', 'error')
    if (_draft.ownerPersonId && !_draft.peopleIds.includes(_draft.ownerPersonId)) _draft.ownerPersonId = ''
    ;(_draft.items||[]).forEach(item => {
      if (!item.participants?.length) {
        item.participants = _draft.peopleIds.map(id => ({ personId: id, ratio: 1 }))
      }
    })
    const previousStep = _step
    _step = 2
    if (!_saveDraft()) { _step = previousStep; return notify('บันทึกแบบร่างไม่สำเร็จ กรุณาลองใหม่', 'error') }
    _sbRender()
  }

  // Step 1 re-renders on every people change; keep what was typed so a
  // chip tap does not wipe the bill name, date, total or owner.
  function _sbKeepStep1Fields() {
    if (!_draft) return
    const title = document.getElementById('sb1-title')
    if (!title) return
    _draft.title = title.value.trim()
    const date = document.getElementById('sb1-date')?.value
    if (date) _draft.date = date
    const total = document.getElementById('sb1-total')
    if (total) _draft.manualTotal = numVal(total)
    const owner = document.getElementById('sb1-owner')
    if (owner) _draft.ownerPersonId = owner.value || ''
  }

  App._sbTogglePerson = function (id) {
    _sbKeepStep1Fields()
    const i = _draft.peopleIds.indexOf(id)
    if (i >= 0) {
      _draft.peopleIds.splice(i, 1)
      if (_draft.ownerPersonId === id) _draft.ownerPersonId = ''
      ;(_draft.items||[]).forEach(item => {
        item.participants = (item.participants||[]).filter(p => p.personId !== id)
      })
    } else {
      _draft.peopleIds.push(id)
    }
    _sbStep1(noAnim)
  }

  App._sbSelectAllPeople = function () {
    _sbKeepStep1Fields()
    const people = SbStore.loadPeople().filter(p => !p.archived)
    people.forEach(p => { if (!_draft.peopleIds.includes(p.id)) _draft.peopleIds.push(p.id) })
    _sbStep1(noAnim)
  }

  App._sbClearAllPeople = function () {
    _sbKeepStep1Fields()
    _draft.peopleIds = []
    _draft.ownerPersonId = ''
    _sbStep1(noAnim)
  }

  App._sbQuickAdd = function () {
    const input = document.getElementById('sb2-newname')
    const name  = input?.value.trim()
    if (!name) return
    const person = { id: genId(), name, emoji: '👤', color: '#2563EB', note: '', archived: false, createdAt: nowISO(), updatedAt: nowISO() }
    if (!SbStore.upsertPerson(person)) return notify('เพิ่มสมาชิกไม่สำเร็จ กรุณาลองใหม่', 'error')
    _sbKeepStep1Fields()
    _draft.peopleIds.push(person.id)
    _sbStep1(noAnim)
  }

  // ══════════════════════════════════════════════════════════════
  //  STEP 3 — รายการอาหาร (inline form, no sub-screen)
  // ══════════════════════════════════════════════════════════════
  function _sbItemFormHtml(item) {
    const personChips = _draft.peopleIds.map(id => {
      const ip     = (item.participants||[]).find(p=>p.personId===id)
      const on     = !!ip
      const person = SbStore.getPerson(id)
      const label  = person ? person.name : '?'
      return `<button class="chip${on?' active':''}" onclick="App._sbItemTogglePerson(${jsArg(id)})"
        style="${on?'background:var(--primary);color:#fff;border-color:var(--primary);min-width:60px!important;':'min-width:60px!important'}">
        ${esc(label)}
      </button>`
    }).join('')

    let ratioInputs = ''
    if (item.splitMode === 'ratio') {
  const activeParts = (item.participants || []).filter(p => _draft.peopleIds.includes(p.personId))
  ratioInputs = `<div style="padding-top:8px; display:flex; gap:16px; flex-wrap:wrap; padding-bottom:8px;">
    ${activeParts.map(p => `
      <div style="display:flex; flex-direction:column; align-items:center; gap:6px; min-width:70px;">
        <span style="font-size:13px; text-align:center; white-space:nowrap;">${esc(pName(p.personId))}</span>
        <input class="form-input" type="number" inputmode="decimal" id="sbi-ratio-${esc(p.personId)}" value="${p.ratio||1}" style="width:70px;text-align:center;padding: 0px !important;min-height: 36px !important;">
        <span style="color:var(--muted); font-size:13px;">ส่วน</span>
      </div>
    `).join('')}
  </div>`
}

    const discEnabled = item.discount?.enabled
    const discMode    = item.discount?.mode || 'percent'
    const discVal     = item.discount?.value || ''
    // For legacy items with qty/pricePerUnit, compute display price
    const displayPrice = item.price != null ? (item.price || '') : ((Number(item.qty)||1) * (Number(item.pricePerUnit)||0) || '')

    return `<div class="card" style="padding:14px;border:2px solid var(--primary)">
      <input class="form-input" id="sbi-name" value="${esc(item.name)}" placeholder="ชื่อรายการ เช่น ผัดไทย" style="margin-bottom:8px;font-weight:600">
      <div style="display:grid;grid-template-columns:68% 32%;gap:4px;padding: 8px 0px;">
      <div>
        <span style="color:var(--muted);font-size:13px;white-space:nowrap">ราคา ฿</span>
      </div>
      <div></div>
      <input class="form-input" type="text" inputmode="decimal" id="sbi-price" value="${displayPrice}" placeholder="0" oninput="App._fmtNum(this)" style="flex:1">
      <div style="display:flex;align-items:center;gap:8px;margin:0px 0px 4px 10px">
        <button class="toggle${discEnabled?' on':''}" onclick="App._sbItemToggleDiscount()" aria-label="ส่วนลด"></button>
        <span style="font-size:13px;color:var(--muted)">ส่วนลด</span>
      </div>
      </div>
      ${discEnabled ? `
      <div style="display:flex;gap:6px;margin-bottom:8px;margin-top:4px">
        <select class="form-input" id="sbi-disc-mode" style="flex:0 0 auto;width:45%">
          <option value="percent" ${discMode==='percent'?'selected':''}>ลด % เปอร์เซ็นต์</option>
          <option value="fixed"   ${discMode==='fixed'  ?'selected':''}>ลด ฿ จำนวนเงิน</option>
        </select>
        <input class="form-input" type="text" inputmode="decimal" id="sbi-disc-val" value="${discVal}" placeholder="0" oninput="App._fmtNum(this)" style="flex:1;text-align:right">
      </div>` : ''}

      <div style="margin-bottom:8px">
        <div style="font-size:12px;color:var(--muted);margin-bottom:4px">วิธีหาร</div>
        <div class="chips" style="padding:0">
          <button class="chip${item.splitMode!=='ratio'?' active':''}" onclick="App._sbItemSetMode('equal')" style="min-width: 70px !important;">เท่ากัน</button>
          <button class="chip${item.splitMode==='ratio'?' active':''}" onclick="App._sbItemSetMode('ratio')" style="min-width: 70px !important;">สัดส่วน</button>
        </div>
      </div>

      <div style="margin-bottom:10px">
        <div style="font-size:12px;color:var(--muted);margin-bottom:4px">เลือกคนที่กินรายการนี้</div>
        <div class="chips" style="flex-wrap:wrap;gap:6px;padding:0">${personChips}</div>
      </div>

      ${ratioInputs}

      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn btn-secondary" onclick="App._sbItemCancel()" style="flex:1">ยกเลิก</button>
        <button class="btn btn-primary" onclick="App._sbItemSave()" style="flex:1">ตกลง</button>
      </div>
    </div>`
  }

  function _sbStep3(opts) {
    if (isCalmSb()) return _sbStep3Calm(opts)
    const items = _draft.items || []
    const sub   = itemSubtotal(_draft)

    const rows = items.map((item, i) => {
      if (i === _editingItemIdx) return _sbItemFormHtml(item)

      const price    = itemEffectivePrice(item)
      const discHtml = item.discount?.enabled
        ? `<span style="color:var(--income);font-size:11px;margin-left:4px">-${item.discount.mode==='percent'?item.discount.value+'%':fmt(item.discount.value)}</span>`
        : ''
      const who = (item.participants||[]).map(p => {
        const person = SbStore.getPerson(p.personId)
        return person ? (person.emoji||'👤') : '?'
      }).join('')

      return `<div class="card card-pad sb-item-row" onclick="App._sbEditItem(${i})">
        <div style="display:flex;align-items:center;gap:8px">
          <div style="flex:1;min-width:0">
            <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(item.name||'รายการที่'+(i+1))}</div>
            <div style="font-size:12px;color:var(--muted);margin-top:2px">
              ${item.splitMode==='ratio'?'สัดส่วน · ':''}${who||'ไม่มีคน'}${discHtml}
            </div>
          </div>
          <div style="font-weight:700;color:var(--primary);flex-shrink:0">${fmt(price)}</div>
          <button class="btn-icon" onclick="event.stopPropagation();App._sbDeleteItem(${i})" style="color:var(--muted)">✕</button>
        </div>
      </div>`
    }).join('')

    const editing = _editingItemIdx !== -1

    App.openSubScreen(`
      ${stepHeader('App._sbBack()')}
      <div class="sub-scroll" style="padding:16px 16px 40px">
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:10px">${rows}</div>
        ${!editing ? `<button class="btn btn-secondary" onclick="App._sbAddItem()" style="margin-bottom:16px">+ เพิ่มรายการ</button>` : ''}
        ${items.length && !editing ? `<div class="card" style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;border-color: var(--primary) !important;">
          <span style="font-size:16px!important;color:var(--muted)">ยอดรายการรวม</span>
          <span style="font-size:18px!important;font-weight:800;color:var(--primary)">${fmt(sub)}</span>
        </div>` : ''}
        ${!editing ? navRow('ถัดไป: ส่วนลด / ค่าบริการอื่น →', 'App._sbNext3()', 'App._sbBack()') : ''}
      </div>`, opts)

    if (editing) {
      setTimeout(() => document.getElementById('sbi-name')?.focus(), 80)
    }
  }

  App._sbAddItem = function () {
    if (!_draft.items) _draft.items = []
    _draft.items.push({
      id: genId(), name: '', price: 0,
      discount: { enabled: false, mode: 'percent', value: 0 },
      splitMode: 'equal',
      participants: _draft.peopleIds.map(id => ({ personId: id, ratio: 1 })),
    })
    _editingItemIdx = _draft.items.length - 1
    _editingItemOriginal = null
    _editingNewItem = true
    _sbStep3(noAnim)
  }

  App._sbEditItem = function (i) {
    if (_editingItemIdx !== -1) _sbItemSaveFields()
    _editingItemIdx = i
    _editingItemOriginal = clone(_draft.items[i])
    _editingNewItem = false
    _sbStep3(noAnim)
  }

  App._sbDeleteItem = function (i) {
    if (_editingItemIdx === i)       _editingItemIdx = -1
    else if (_editingItemIdx > i)    _editingItemIdx--
    _draft.items.splice(i, 1)
    _editingItemOriginal = null
    _editingNewItem = false
    _sbStep3(noAnim)
  }

  App._sbNext3 = function () {
    const error = validateDraft(_draft)[0]
    if (error) return notify(error.message, 'error')
    const previousStep = _step
    _step = 3
    if (!_saveDraft()) { _step = previousStep; return notify('บันทึกแบบร่างไม่สำเร็จ กรุณาลองใหม่', 'error') }
    _sbRender()
  }

  function _sbItemSaveFields() {
    const item = _draft.items[_editingItemIdx]
    if (!item) return
    item.name  = document.getElementById('sbi-name')?.value.trim() || ''
    item.price = numVal(document.getElementById('sbi-price'))
    // Clear legacy fields if present
    delete item.qty; delete item.pricePerUnit
    if (!item.discount) item.discount = { enabled: false, mode: 'percent', value: 0 }
    const discModeEl = document.getElementById('sbi-disc-mode')
    const discValEl  = document.getElementById('sbi-disc-val')
    if (discModeEl) item.discount.mode  = discModeEl.value
    if (discValEl)  item.discount.value = numVal(discValEl)
    if (item.splitMode === 'ratio') {
      ;(Array.isArray(item.participants) ? item.participants : []).forEach(p => {
        const el = document.getElementById(`sbi-ratio-${p.personId}`)
        if (el) p.ratio = Number.isFinite(Number(el.value)) ? Number(el.value) : 0
      })
    }
  }

  App._sbItemTogglePerson = function (personId) {
    _sbItemSaveFields()
    const item = _draft.items[_editingItemIdx]; if (!item) return
    const i = (item.participants||[]).findIndex(p => p.personId === personId)
    if (i >= 0) item.participants.splice(i, 1)
    else (item.participants = item.participants||[]).push({ personId, ratio: 1 })
    _sbStep3(noAnim)
  }

  App._sbItemSetMode = function (mode) {
    _sbItemSaveFields()
    const item = _draft.items[_editingItemIdx]; if (!item) return
    item.splitMode = mode
    _sbStep3(noAnim)
  }

  App._sbItemToggleDiscount = function () {
    _sbItemSaveFields()
    const item = _draft.items[_editingItemIdx]; if (!item) return
    if (!item.discount) item.discount = { enabled: false, mode: 'percent', value: 0 }
    item.discount.enabled = !item.discount.enabled
    _sbStep3(noAnim)
  }

  App._sbItemSave = function () {
    _sbItemSaveFields()
    const item = _draft.items[_editingItemIdx]
    const error = validateDraft({ ..._draft, items: item ? [item] : [] }).find(e => e.index === 0)
    if (error) return notify(error.message, 'error')
    if (item && !item.name && !item.price) _draft.items.splice(_editingItemIdx, 1)
    _editingItemIdx = -1
    _editingItemOriginal = null
    _editingNewItem = false
    _sbStep3(noAnim)
  }

  App._sbItemCancel = function () {
    const item = _draft.items[_editingItemIdx]
    if (_editingItemOriginal && _editingItemIdx >= 0) _draft.items[_editingItemIdx] = _editingItemOriginal
    else if (_editingNewItem && item) _draft.items.splice(_editingItemIdx, 1)
    _editingItemIdx = -1
    _editingItemOriginal = null
    _editingNewItem = false
    _sbStep3(noAnim)
  }

  // ══════════════════════════════════════════════════════════════
  //  STEP 4 — ส่วนลด / ค่าบริการอื่น SC / VAT + rounding
  // ══════════════════════════════════════════════════════════════
  function _sbBuildPreviewRows() {
    if (isCalmSb()) return _sbPreviewRowsCalm()
    const sub = itemSubtotal(_draft)
    const { finalTotal, steps, roundingDelta } = runPipeline(sub, _draft.pipeline, _draft.rounding)
    const lines = []
    lines.push(`<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:13px">
        <span>ยอดอาหาร</span><span>${fmt(sub)}</span>
      </div>`)
    steps.slice(1).forEach(s => {
      const sign  = s.delta < 0 ? '−' : '+'
      const color = s.delta < 0 ? 'var(--income)' : 'var(--expense)'
      const note  = s.base === 'food' ? `<span style="font-size:11px;margin-left:4px">(จากยอดอาหาร)</span>` : ''
      lines.push(`<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:13px">
        <span style="color:var(--muted)">${esc(s.label)}${note}</span>
        <span style="color:${color}">${sign} ${fmt(Math.abs(s.delta))}</span>
      </div>`)
    })
    if (_draft.rounding.mode !== 'off' && roundingDelta !== 0) {
      const sign  = roundingDelta < 0 ? '−' : '+'
      const color = roundingDelta < 0 ? 'var(--income)' : 'var(--expense)'
      lines.push(`<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:13px">
        <span style="color:var(--muted)">ปัดเศษ</span>
        <span style="color:${color}">${sign} ${fmt(Math.abs(roundingDelta))}</span>
      </div>`)
    }
    lines.push(`<div style="display:flex;justify-content:space-between;padding:10px 0 2px;font-size:16px;font-weight:800;border-top:1px solid var(--border);margin-top:8px;color:var(--primary)">
        <span>ยอดรวม</span><span>${fmt(finalTotal)}</span>
      </div>`)
    return lines.join('')
  }

  App._sbUpdatePreview = function () {
    const card = document.getElementById('sb-preview-card')
    if (!card) return
    _sbPipeSaveAll()
    const el = document.getElementById('rounding-custom')
    if (el) {
      const sign = _draft.rounding.amount > 0 ? 1 : -1
      _draft.rounding.amount = sign * (Math.abs(Number(el.value)) / 100 || 0)
    }
    card.innerHTML = _sbBuildPreviewRows()
  }

  function _sbStep4(opts) {
    if (isCalmSb()) return _sbStep4Calm(opts)
    const sub = itemSubtotal(_draft)
    const pipeline = _draft.pipeline
    const rm = _draft.rounding

    const pillBtn = (label, active, onclick) =>
      `<button onclick="${onclick}" style="border:1px solid ${active?'var(--primary)':'var(--border)'};border-radius:12px;padding:2px 10px;font-size:12px;background:${active?'var(--primary)':'transparent'};color:${active?'#fff':'var(--muted)'};">${label}</button>`

    const pipelineRows = pipeline.map((p, i) => {
      const isFirst   = i === 0
      const isLast    = i === pipeline.length - 1
      const showBasePills = p.enabled && p.mode === 'percent' && p.type !== 'discount'
      return `<div class="card card-pad" style="margin-bottom:6px;opacity:${p.enabled?1:0.5}">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:${p.enabled?'8':'0'}px">
          <button class="toggle${p.enabled?' on':''}" onclick="App._sbPipeToggle(${i})" aria-label="${esc(p.label)}"></button>
          <span style="font-weight:600;flex:1">${esc(p.label)}</span>
          <div style="display:flex;gap:4px">
            ${!isFirst?`<button class="btn-icon" onclick="App._sbPipeMove(${i},-1)">↑</button>`:'<div style="width:32px"></div>'}
            ${!isLast ?`<button class="btn-icon" onclick="App._sbPipeMove(${i}, 1)">↓</button>`:'<div style="width:32px"></div>'}
          </div>
        </div>
        ${p.enabled ? `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
            <select class="form-input" id="pipe-mode-${i}" onchange="App._sbPipeSave();App._sbUpdatePreview()">
              <option value="percent" ${p.mode==='percent'?'selected':''}>% (เปอร์เซ็นต์)</option>
              <option value="fixed"   ${p.mode==='fixed'?'selected':''}>฿ (จำนวนเงิน)</option>
            </select>
            <input class="form-input" type="text" inputmode="decimal" id="pipe-val-${i}" value="${p.value||''}" oninput="App._fmtNum(this);App._sbPipeSave();App._sbUpdatePreview()">
          </div>
          ${showBasePills ? `
          <div style="display:flex;gap:4px;margin-top:8px">
            ${pillBtn('ยอดสะสม', p.base !== 'food', `App._sbPipeBaseToggle(${i},'running')`)}
            ${pillBtn('ยอดอาหาร', p.base === 'food', `App._sbPipeBaseToggle(${i},'food')`)}
          </div>` : ''}` : ''}
      </div>`
    }).join('')

    App.openSubScreen(`
      ${stepHeader('App._sbBack()')}
      <div class="sub-scroll" style="padding:16px 16px 40px">
        ${sub > 0
          ? `<div id="sb-preview-card" class="card" style="padding:12px 14px;margin-bottom:14px">${_sbBuildPreviewRows()}</div>`
          : `<div style="color:var(--muted);font-size:13px;margin-bottom:14px">ยังไม่มีรายการอาหาร (ยอดจะคำนวณเมื่อเพิ่มรายการแล้ว)</div>`}
        ${pipelineRows}
        <div class="card card-pad" style="margin-top:8px">
          <div style="display:flex;gap:10px;align-items:center;">
            <button class="toggle${rm.mode!=='off'?' on':''}" onclick="App._sbToggleRounding()" aria-label="ปัดเศษ" style="align-self: flex-start"></button>
            <div style="flex:1">
              <div style="font-weight:600">ปัดเศษยอดรวมบิล</div>
              ${rm.mode !== 'off' ? `
              <div style="display:flex;gap:4px;margin-top:6px">
                ${pillBtn('ทุก 25 สต.', rm.mode==='satang25', "App._sbSetRoundingMode('satang25')")}
                ${pillBtn('กำหนดเอง',   rm.mode==='custom',   "App._sbSetRoundingMode('custom')")}
              </div>
              ${rm.mode === 'custom' ? `
              <div style="display:flex;align-items:center;gap:6px;margin-top:6px">
                <button onclick="App._sbToggleRoundingSign()" style="width:28px;height:28px;border-radius:50%;border:1.5px solid var(--primary);background:${rm.amount>0?'transparent':'var(--primary)'};color:${rm.amount>0?'var(--primary)':'#fff'};font-size:16px;font-weight:700;line-height:1;padding:0;flex-shrink:0">${rm.amount>0?'+':'−'}</button>
                <input class="form-input" type="number" inputmode="numeric" id="rounding-custom" value="${Math.round(Math.abs(rm.amount)*100)||''}" placeholder="0" min="0" max="99" step="1" oninput="if(this.value !== '' && this.value > 99) this.value = 99; if(this.value !== '' && this.value < 0) this.value = 0; App._sbUpdatePreview()" style="width:70px;padding:0px 10px !important;min-height:36px !important;">
                <span style="font-size:13px;color:var(--muted)">สตางค์</span>
              </div>` : ''}` : ''}
            </div>
          </div>
        </div>
        ${navRow('ถัดไป: ระบุคนจ่าย →', 'App._sbNext4()', 'App._sbBack()')}
      </div>`, opts)
  }

  App._sbToggleRounding = function () {
    _sbPipeSaveAll()
    _draft.rounding = _draft.rounding.mode !== 'off'
      ? { mode: 'off', amount: 0 }
      : { mode: 'satang25', amount: 0 }
    _sbStep4(noAnim)
  }

  App._sbSetRoundingMode = function (mode) {
    _sbPipeSaveAll()
    _draft.rounding = { mode, amount: _draft.rounding.amount || 0 }
    _sbStep4(noAnim)
  }

  App._sbToggleRoundingSign = function () {
    const el = document.getElementById('rounding-custom')
    const absVal = el ? Math.abs(Number(el.value) || 0) / 100 : Math.abs(_draft.rounding.amount || 0)
    _draft.rounding.amount = _draft.rounding.amount > 0 ? -absVal : absVal
    _sbStep4(noAnim)
  }

  App._sbPipeToggle = function (i) {
    _sbPipeSaveAll()
    _draft.pipeline[i].enabled = !_draft.pipeline[i].enabled
    _sbStep4(noAnim)
  }

  App._sbPipeBaseToggle = function (i, val) {
    _sbPipeSaveAll()
    _draft.pipeline[i].base = val
    _sbStep4(noAnim)
  }

  App._sbPipeMove = function (i, dir) {
    _sbPipeSaveAll()
    const j = i + dir
    if (j < 0 || j >= _draft.pipeline.length) return
    ;[_draft.pipeline[i], _draft.pipeline[j]] = [_draft.pipeline[j], _draft.pipeline[i]]
    _sbStep4(noAnim)
  }

  App._sbPipeSave = function () { _sbPipeSaveAll() }

  function _sbPipeSaveAll() {
    ;(_draft.pipeline||[]).forEach((p, i) => {
      const modeEl = document.getElementById(`pipe-mode-${i}`)
      const valEl  = document.getElementById(`pipe-val-${i}`)
      if (modeEl) p.mode  = modeEl.value
      if (valEl)  p.value = numVal(valEl)
    })
  }

  App._sbNext4 = function () {
    _sbPipeSaveAll()
    const error = validateDraft(_draft)[0]
    if (error) return notify(error.message, 'error')
    const previousStep = _step
    _step = 4
    if (!_saveDraft()) { _step = previousStep; return notify('บันทึกแบบร่างไม่สำเร็จ กรุณาลองใหม่', 'error') }
    _sbRender()
  }

  // ══════════════════════════════════════════════════════════════
  //  STEP 5 — ใครจ่ายไปแล้ว
  // ══════════════════════════════════════════════════════════════
  function _sbStep5(opts) {
    if (isCalmSb()) return _sbStep5Calm(opts)
    const { finalTotal } = runPipeline(itemSubtotal(_draft), _draft.pipeline, _draft.rounding)

    const { shares } = calcShares(_draft)
    const rows = _draft.peopleIds.map(id => {
      const person  = SbStore.getPerson(id)
      const name    = person ? person.name : '?'
      const share   = r2(shares[id] || 0)
      const paidRaw = _draft.payments[id] || 0
      const paid    = paidRaw ? String(paidRaw).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : ''
      const hasPaid = paidRaw > 0
      const domId   = esc(id)
      const jsId    = jsArg(id)
      return `<div class="detail-row" style="align-items:center">
        <div style="flex:4">
          <div style="font-weight:600">${esc(name)}</div>
          <div style="font-size:12px;color:var(--muted)">ยอดจ่าย ${fmt(share)}</div>
        </div>
        <div style="display:flex;flex:5;align-items:center;gap:6px">
          <span style="color:var(--muted)">฿</span>
          <div style="position:relative;display:flex;align-items:center;flex:1">
            <input class="form-input" type="text" inputmode="decimal" id="pay-${domId}"
              value="${paid||''}" placeholder="0"
              style="width:100%;text-align:right;padding-right:${hasPaid?'28':'10'}px !important"
              oninput="App._fmtNum(this);(function(v,id){var n=parseFloat(v.replace(/,/g,''))||0;var x=document.getElementById('pay-x-'+id);if(x){x.style.display=n>0?'flex':'none'};document.getElementById('pay-'+id).style.setProperty('padding-right',n>0?'28px':'10px','important')})(this.value,${jsId});App._sbUpdatePayRemaining()">
            <button id="pay-x-${domId}" onclick="App._sbPayClear(${jsId})"
              style="display:${hasPaid?'flex':'none'};position:absolute;right:6px;background:none;border:none;cursor:pointer;color:var(--muted);padding:2px;align-items:center;font-size:13px;line-height:1">✕</button>
          </div>
          <button class="btn btn-secondary btn-sm" onclick="App._sbPayAll(${jsId})" style="width:auto;padding:0 10px;font-size:12px">ทั้งหมด</button>
        </div>
      </div>`
    }).join('')

    App.openSubScreen(`
      ${stepHeader('App._sbBack()')}
      <div class="sub-scroll" style="padding:16px 16px 40px">
        <div style="font-size:13px;color:var(--muted);margin-bottom:10px">ระบุว่าใครจ่ายเงินไปแล้วบ้าง ถ้าไม่ได้จ่ายเว้นว่างไว้</div>
        <div class="card card-pad">
          ${rows||'<div style="color:var(--muted)">ยังไม่มีคน</div>'}
          <div id="sb-pay-remaining" style="padding-top:8px;margin-top:4px;font-size:14px"></div>
          <div style="padding-top:4px;font-size:16px;color:var(--muted)">ยอดรวมทั้งหมด <span style="font-weight:800;font-size:18px;color:var(--primary)">${fmt(finalTotal)}</span></div>
        </div>
        ${navRow('ถัดไป: สรุป →', 'App._sbNext5()', 'App._sbBack()')}
      </div>`, opts)
    App._sbUpdatePayRemaining()
  }

  App._sbPayAll = function (personId) {
    _sbSavePayments()
    const { finalTotal } = runPipeline(itemSubtotal(_draft), _draft.pipeline, _draft.rounding)
    _draft.payments[personId] = finalTotal
    _sbStep5(noAnim)
  }

  App._sbPayClear = function (personId) {
    _sbSavePayments()
    _draft.payments[personId] = 0
    _sbStep5(noAnim)
  }

  function _sbSavePayments() {
    _draft.peopleIds.forEach(id => {
      const el = document.getElementById(`pay-${id}`)
      _draft.payments[id] = el ? numVal(el) : (_draft.payments[id] || 0)
    })
  }

  App._sbNext5 = function () {
    _sbSavePayments()
    const previousStep = _step
    _step = 5
    if (!_saveDraft()) { _step = previousStep; return notify('บันทึกแบบร่างไม่สำเร็จ กรุณาลองใหม่', 'error') }
    _sbRender()
  }

  App._sbUpdatePayRemaining = function () {
    const el = document.getElementById('sb-pay-remaining')
    if (!el) return
    const { finalTotal } = runPipeline(itemSubtotal(_draft), _draft.pipeline, _draft.rounding)
    let paid = 0
    _draft.peopleIds.forEach(id => {
      const inp = document.getElementById(`pay-${id}`)
      paid = r2(paid + (inp ? numVal(inp) : (_draft.payments[id] || 0)))
    })
    const remaining = r2(finalTotal - paid)
    if (isCalmSb()) {
      el.innerHTML = remaining === 0 ? '<span class="cm-badge income">จ่ายครบยอดบิลแล้ว</span>'
        : remaining > 0 ? `<span class="cm-badge amber">ยังขาดอีก ${fmt(remaining)}</span>`
          : `<span class="cm-badge">จ่ายเกินมา ${fmt(Math.abs(remaining))}</span>`
      _draft.peopleIds.forEach(id => {
        const x = document.getElementById(`pay-x-${id}`)
        const inp = document.getElementById(`pay-${id}`)
        if (x && inp) x.hidden = !(numVal(inp) > 0)
      })
      return
    }
    if (remaining === 0) {
      el.innerHTML = `<span style="color:var(--success,#22c55e);font-weight:600">ครบแล้ว</span>`
    } else if (remaining > 0) {
      el.innerHTML = `ยังขาดอีก <span style="font-weight:700;color:var(--warning,#f59e0b)">${fmt(remaining)}</span>`
    } else {
      el.innerHTML = `จ่ายเกินมา <span style="font-weight:700;color:var(--muted)">${fmt(Math.abs(remaining))}</span>`
    }
  }

  // ══════════════════════════════════════════════════════════════
  //  STEP 6 — สรุป
  // ══════════════════════════════════════════════════════════════
  function _sbStep6(opts) {
    if (isCalmSb()) return _sbStep6Calm(opts)
    const result = calcResult(_draft)

    const transferRows = result.transfers.length
      ? result.transfers.map(t => `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border)">
            <div style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:15px">
              <span>${esc(t.fromName)}</span>
              <span style="color:var(--primary);font-size:18px;line-height:1">→</span>
              <span>${esc(t.toName)}</span>
            </div>
            <div style="font-size:20px;font-weight:800;color:var(--primary)">${fmt(t.amount)}</div>
          </div>`).join('')
      : `<div style="text-align:center;padding:16px 0;color:var(--muted)">ทุกคนไม่ติดค้างแล้ว 🎉</div>`

    const detailRows = result.personResults.map(p => `
      <div class="detail-row" style="font-size:13px">
        <div style="flex:1">${esc(p.name)}</div>
        <div style="text-align:right;color:var(--muted)">ยอดจ่าย ${fmt(p.finalShare)}</div>
      </div>`).join('')

    const warnHtml = result.warnings.map(w =>
      `<div style="font-size:12px;color:var(--expense);margin-bottom:4px">⚠️ ${esc(w)}</div>`
    ).join('')

    const copyText = _lineText(_draft, result)

    App.openSubScreen(`
      ${stepHeader('App._sbBack()')}
      <div class="sub-scroll" style="padding:16px 16px 40px">
        <div class="card" style="padding:14px;margin-bottom:12px;text-align:center">
          <div style="font-size:12px;color:var(--muted)">ยอดสุดท้าย</div>
          <div style="font-size:28px;font-weight:800;color:var(--primary)">${fmt(result.finalTotal)}</div>
          ${_draft.manualTotal&&Math.abs(r2(_draft.manualTotal-result.finalTotal))>0.5
            ?`<div style="font-size:12px;color:var(--muted)">ยอดบิล: ${fmt(_draft.manualTotal)}</div>`:''}
        </div>

        ${warnHtml}

        <div style="margin-bottom:16px">${transferRows}</div>

        <details style="margin-bottom:16px">
          <summary style="font-size:13px;color:var(--muted);cursor:pointer;padding:4px 0">ยอดจ่ายต่อคน</summary>
          <div class="card card-pad" style="margin-top:8px;padding:0px 10px">${detailRows}</div>
        </details>

        <textarea id="sb6-copy-text" style="position:absolute;left:-9999px;top:0;opacity:0;width:1px;height:1px">${esc(copyText)}</textarea>
        <button class="btn btn-primary" onclick="App._sbSaveBill()" style="width:100%;margin-bottom:8px">💾 บันทึกบิล</button>
        <button class="btn btn-secondary" onclick="App._sbCopyLine()" style="width:100%">📋 ข้อความ</button>
      </div>`, opts)
  }

  App._sbCopyLine = function () {
    const el = document.getElementById('sb6-copy-text')
    if (el) _clipCopy(el.value, 'sb6-copy-text')
  }

  App._sbSaveBill = function () {
    if (!_draft) return
    const error = validateDraft(_draft)[0]
    if (error) return notify(error.message, 'error')
    _draft.updatedAt = nowISO()
    const draftBeforeClear = typeof S !== 'undefined' ? clone(S.splitBillDraft ?? null) : null
    const rawDraftBeforeClear = (() => { try { return localStorage.getItem(DRAFT_KEY) } catch (_) { return null } })()
    if (typeof S !== 'undefined') S.splitBillDraft = null
    const saved = SbStore.upsertBill(_draft)
    if (!saved) {
      if (typeof S !== 'undefined') S.splitBillDraft = draftBeforeClear
      try {
        if (rawDraftBeforeClear === null || rawDraftBeforeClear === undefined) localStorage.removeItem(DRAFT_KEY)
        else localStorage.setItem(DRAFT_KEY, rawDraftBeforeClear)
      } catch (_) {}
      return notify('บันทึกบิลไม่สำเร็จ กรุณาลองใหม่', 'error')
    }
    _clearDraft(false)
    const id = _draft.id; _draft = null
    notify(isCalmSb() ? 'บันทึกบิลแล้ว' : 'บันทึกบิลแล้ว 🎉', 'success')
    App.openSplitBillDetail(id)
  }

  // ── Calm Minimal bill wizard (atlas "สร้างบิล 1–5") ─────────────────
  // Same draft, ids and handlers as the legacy steps; only the markup
  // changes. Back lives in the header, the next step is one button in a
  // sticky footer, items are rows with no buttons (tap to edit, delete
  // inside the item card).
  const SB_STEP_TITLES_CALM = ['', 'ข้อมูลบิลและคน', 'รายการอาหาร', 'ค่าบริการและส่วนลด', 'ใครจ่ายไปแล้ว', 'สรุปและส่ง']

  function sbWizHeadCalm(backFn) {
    const I = window.MTIcons
    return `<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="ย้อนกลับ" onclick="${backFn}">${I.glyph('chevL', 22)}</button>
        <h2>${esc(SB_STEP_TITLES_CALM[_step])}</h2>
        <span class="cm-caption sb-wiz-count">${_step}/5</span>
      </div>
      <div class="sb-wiz-steps" role="progressbar" aria-label="ขั้นตอน" aria-valuemin="1" aria-valuemax="5" aria-valuenow="${_step}">${[1, 2, 3, 4, 5].map(n => `<i class="${n < _step ? 'done' : n === _step ? 'on' : ''}"></i>`).join('')}</div>`
  }
  function sbWizFootCalm(label, fn) {
    return `<div class="sb-wiz-foot"><button type="button" class="cm-btn" onclick="${fn}">${esc(label)}</button></div>`
  }
  function sbWizOpenCalm(html, opts) {
    App.openSubScreen(html, opts)
  }

  function _sbStep1Calm(opts) {
    const I = window.MTIcons
    const selected = _draft.peopleIds
    const people = SbStore.loadPeople().filter(p => !p.archived || selected.includes(p.id))
    const ownerOptions = selected.map(id => {
      const person = SbStore.getPerson(id)
      return person ? `<option value="${esc(id)}"${_draft.ownerPersonId === id ? ' selected' : ''}>${esc(person.name)}</option>` : ''
    }).join('')
    const chips = people.map(p => {
      const on = selected.includes(p.id)
      return `<button type="button" class="cm-chip sb-person-chip" aria-pressed="${on}" onclick="App._sbTogglePerson(${jsArg(p.id)})"><span class="sb-chip-initial" aria-hidden="true">${initialSb(p.name)}</span>${esc(p.name)}</button>`
    }).join('')
    sbWizOpenCalm(`${sbWizHeadCalm('App._sbBack()')}
      <div class="sub-scroll sb-calm sb-wiz-calm">
        <div class="form-group"><label class="form-label" for="sb1-title">ชื่อบิล</label><input class="form-input" id="sb1-title" value="${esc(_draft.title)}" placeholder="เช่น ข้าวเย็นวันศุกร์"></div>
        <div class="sb-pair">
          <div class="form-group"><label class="form-label" for="sb1-date">วันที่</label><input class="form-input" type="date" id="sb1-date" value="${esc(_draft.date)}"></div>
          <div class="form-group"><label class="form-label" for="sb1-total">ยอดบิล</label><div class="sb-suffix"><input class="form-input" type="text" inputmode="decimal" id="sb1-total" value="${_draft.manualTotal || ''}" placeholder="ไม่ระบุ" oninput="App._fmtNum(this)"><span>บาท</span></div></div>
        </div>
        <div class="cm-label sb-wiz-label"><span>สมาชิกในบิลนี้</span><span class="sb-wiz-label-actions"><button type="button" class="cm-btn text sm" onclick="App._sbSelectAllPeople()">เลือกทั้งหมด</button><button type="button" class="cm-btn text sm" onclick="App._sbClearAllPeople()">ล้าง</button></span></div>
        ${chips ? `<div class="cm-chips sb-person-chips" role="group" aria-label="สมาชิกในบิลนี้">${chips}</div>` : '<p class="cm-hint">ยังไม่มีสมาชิก พิมพ์ชื่อด้านล่างเพื่อเพิ่ม</p>'}
        <div class="sb-add-person"><input class="form-input" id="sb2-newname" placeholder="เพิ่มคนใหม่" maxlength="50" aria-label="ชื่อสมาชิกใหม่" onkeydown="if(event.key==='Enter')App._sbQuickAdd()"><button type="button" class="cm-btn ghost sm" onclick="App._sbQuickAdd()">${I.glyph('plus', 18)}เพิ่ม</button></div>
        <div class="form-group"><label class="form-label" for="sb1-owner">คนที่เป็นเรา</label><select class="form-input" id="sb1-owner"><option value="">ยังไม่ระบุ</option>${ownerOptions}</select><span class="cm-hint">ใช้เชื่อมกับรายการจ่ายของคุณ และติดตามเงินที่เพื่อนต้องคืน</span></div>
        ${sbWizFootCalm(`ถัดไป: รายการอาหาร (${selected.length} คน)`, 'App._sbNext1()')}
      </div>`, opts)
  }

  function _sbItemFormCalm(item, index) {
    const I = window.MTIcons
    const chips = _draft.peopleIds.map(id => {
      const on = !!(item.participants || []).find(p => p.personId === id)
      const person = SbStore.getPerson(id)
      return `<button type="button" class="cm-chip" aria-pressed="${on}" onclick="App._sbItemTogglePerson(${jsArg(id)})">${esc(person ? person.name : '?')}</button>`
    }).join('')
    const ratio = item.splitMode === 'ratio'
      ? `<div class="sb-ratio-grid">${(item.participants || []).filter(p => _draft.peopleIds.includes(p.personId)).map(p => {
          const person = SbStore.getPerson(p.personId)
          return `<label class="sb-ratio"><span>${esc(person ? person.name : '?')}</span><input class="form-input" type="number" inputmode="decimal" id="sbi-ratio-${esc(p.personId)}" value="${p.ratio || 1}" aria-label="สัดส่วนของ ${esc(person ? person.name : '?')}"><small>ส่วน</small></label>`
        }).join('')}</div>`
      : ''
    const disc = item.discount || {}
    const displayPrice = item.price != null ? (item.price || '') : ((Number(item.qty) || 1) * (Number(item.pricePerUnit) || 0) || '')
    return `<div class="cm-card sb-item-form">
      <div class="form-group"><label class="form-label" for="sbi-name">ชื่อรายการ</label><input class="form-input" id="sbi-name" value="${esc(item.name)}" placeholder="เช่น ผัดไทย"></div>
      <div class="form-group"><label class="form-label" for="sbi-price">ราคา</label><div class="sb-suffix"><input class="form-input" type="text" inputmode="decimal" id="sbi-price" value="${displayPrice}" placeholder="0" oninput="App._fmtNum(this)"><span>บาท</span></div></div>
      <div class="sb-switch-row"><span>ส่วนลดเฉพาะรายการนี้</span><button type="button" class="cm-toggle" role="switch" aria-checked="${!!disc.enabled}" aria-label="ส่วนลดเฉพาะรายการนี้" onclick="App._sbItemToggleDiscount()"></button></div>
      ${disc.enabled ? `<div class="sb-pair"><select class="form-input" id="sbi-disc-mode" aria-label="ชนิดส่วนลด"><option value="percent"${(disc.mode || 'percent') === 'percent' ? ' selected' : ''}>ลด %</option><option value="fixed"${disc.mode === 'fixed' ? ' selected' : ''}>ลดเป็นบาท</option></select><input class="form-input" type="text" inputmode="decimal" id="sbi-disc-val" value="${disc.value || ''}" placeholder="0" aria-label="ส่วนลด" oninput="App._fmtNum(this)"></div>` : ''}
      <span class="form-label">วิธีหาร</span>
      <div class="cm-seg sb-mode-seg" role="group" aria-label="วิธีหาร"><button type="button" aria-pressed="${item.splitMode !== 'ratio'}" onclick="App._sbItemSetMode('equal')">เท่ากัน</button><button type="button" aria-pressed="${item.splitMode === 'ratio'}" onclick="App._sbItemSetMode('ratio')">ตามสัดส่วน</button></div>
      <span class="form-label">ใครกินรายการนี้</span>
      <div class="cm-chips sb-item-people" role="group" aria-label="ใครกินรายการนี้">${chips}</div>
      ${ratio}
      <div class="sb-item-actions">
        ${_editingNewItem ? '' : `<button type="button" class="cm-btn text danger sm" onclick="App._sbDeleteItem(${index})">${I.glyph('trash', 18)}ลบรายการ</button>`}
        <span class="sb-item-actions-gap"></span>
        <button type="button" class="cm-btn ghost sm" onclick="App._sbItemCancel()">ยกเลิก</button>
        <button type="button" class="cm-btn sm" onclick="App._sbItemSave()">ตกลง</button>
      </div>
    </div>`
  }

  function _sbStep3Calm(opts) {
    const I = window.MTIcons
    const items = _draft.items || []
    const sub = itemSubtotal(_draft)
    const editing = _editingItemIdx !== -1
    const rowCalm = (item, i) => {
      const who = (item.participants || []).map(p => SbStore.getPerson(p.personId)?.name).filter(Boolean)
      const disc = item.discount?.enabled ? ` · ลด ${item.discount.mode === 'percent' ? `${item.discount.value}%` : fmt(item.discount.value)}` : ''
      const people = who.length === _draft.peopleIds.length && who.length > 1 ? 'ทุกคน' : who.join(', ') || 'ยังไม่เลือกคน'
      return `<div class="cm-row sb-item-row" role="button" tabindex="0" onclick="App._sbEditItem(${i})">
        <div class="cm-row-main"><span class="cm-row-title">${esc(item.name || `รายการที่ ${i + 1}`)}</span><span class="cm-row-sub">${esc(`${item.splitMode === 'ratio' ? 'ตามสัดส่วน · ' : ''}${people}${disc}`)}</span></div>
        <b class="cm-num">${fmt(itemEffectivePrice(item))}</b>
      </div>`
    }
    const group = list => list.length ? `<div class="cm-card sb-list sb-items">${list.map(([item, i]) => rowCalm(item, i)).join('')}</div>` : ''
    const indexed = items.map((item, i) => [item, i])
    const list = editing
      ? `${group(indexed.slice(0, _editingItemIdx))}${_sbItemFormCalm(items[_editingItemIdx], _editingItemIdx)}${group(indexed.slice(_editingItemIdx + 1))}`
      : group(indexed)
    sbWizOpenCalm(`${sbWizHeadCalm('App._sbBack()')}
      <div class="sub-scroll sb-calm sb-wiz-calm">
        ${items.length ? list : '<p class="cm-hint sb-hint">ยังไม่มีรายการ เพิ่มอาหารที่สั่งทีละรายการ แล้วเลือกว่าใครกินบ้าง</p>'}
        ${editing ? '' : `<button type="button" class="cm-btn ghost sb-add-item" onclick="App._sbAddItem()">${I.glyph('plus', 18)}เพิ่มรายการ</button>`}
        ${items.length && !editing ? `<div class="sb-fact sb-subtotal"><span>รวมก่อนค่าบริการ</span><b class="cm-num">${fmt(sub)}</b></div>` : ''}
        ${editing ? '' : sbWizFootCalm('ถัดไป: ค่าบริการ', 'App._sbNext3()')}
      </div>`, opts)
    if (editing) setTimeout(() => document.getElementById('sbi-name')?.focus({ preventScroll: true }), 80)
  }

  function _sbPreviewRowsCalm() {
    const sub = itemSubtotal(_draft)
    const { finalTotal, steps, roundingDelta } = runPipeline(sub, _draft.pipeline, _draft.rounding)
    const line = (label, value, cls = '') => `<div class="sb-fact${cls}"><span>${label}</span><b class="cm-num">${value}</b></div>`
    return [
      line('ยอดอาหาร', fmt(sub)),
      ...steps.slice(1).map(st => line(`${esc(st.label)}${st.base === 'food' ? ' (จากยอดอาหาร)' : ''}`, `${st.delta < 0 ? '−' : '+'}${fmt(Math.abs(st.delta))}`)),
      _draft.rounding.mode !== 'off' && roundingDelta !== 0 ? line('ปัดเศษ', `${roundingDelta < 0 ? '−' : '+'}${fmt(Math.abs(roundingDelta))}`) : '',
      line('ยอดรวม', fmt(finalTotal), ' is-total'),
    ].join('')
  }

  function _sbStep4Calm(opts) {
    const I = window.MTIcons
    const sub = itemSubtotal(_draft)
    const pipeline = _draft.pipeline
    const rm = _draft.rounding
    const run = runPipeline(sub, pipeline, rm)
    let enabledIdx = 0
    const rows = pipeline.map((p, i) => {
      const step = p.enabled ? run.steps[++enabledIdx] : null
      const showBase = p.enabled && p.mode === 'percent' && p.type !== 'discount'
      return `<div class="sb-pipe-row${p.enabled ? '' : ' is-off'}">
        <div class="sb-pipe-head">
          <span class="sb-pipe-name">${esc(p.label)}${p.enabled && p.mode === 'percent' ? ` ${esc(String(p.value || 0))}%` : ''}</span>
          ${step ? `<b class="cm-num">${step.delta < 0 ? '−' : '+'}${fmt(Math.abs(step.delta))}</b>` : ''}
          <button type="button" class="cm-toggle" role="switch" aria-checked="${!!p.enabled}" aria-label="${esc(p.label)}" onclick="App._sbPipeToggle(${i})"></button>
        </div>
        ${p.enabled ? `<div class="sb-pipe-body">
          <div class="sb-pair">
            <select class="form-input" id="pipe-mode-${i}" aria-label="หน่วยของ ${esc(p.label)}" onchange="App._sbPipeSave();App._sbUpdatePreview()"><option value="percent"${p.mode === 'percent' ? ' selected' : ''}>เปอร์เซ็นต์ (%)</option><option value="fixed"${p.mode === 'fixed' ? ' selected' : ''}>จำนวนเงิน (บาท)</option></select>
            <input class="form-input" type="text" inputmode="decimal" id="pipe-val-${i}" aria-label="ค่าของ ${esc(p.label)}" value="${p.value || ''}" oninput="App._fmtNum(this);App._sbPipeSave();App._sbUpdatePreview()">
          </div>
          <div class="sb-pipe-tools">
            ${showBase ? `<div class="cm-chips" role="group" aria-label="คิดจาก"><button type="button" class="cm-chip" aria-pressed="${p.base !== 'food'}" onclick="App._sbPipeBaseToggle(${i},'running')">คิดจากยอดสะสม</button><button type="button" class="cm-chip" aria-pressed="${p.base === 'food'}" onclick="App._sbPipeBaseToggle(${i},'food')">คิดจากยอดอาหาร</button></div>` : '<span></span>'}
            <span class="sb-pipe-move">${i > 0 ? `<button type="button" class="btn-icon" aria-label="เลื่อนขึ้น" onclick="App._sbPipeMove(${i},-1)">${I.glyph('up', 18)}</button>` : ''}${i < pipeline.length - 1 ? `<button type="button" class="btn-icon" aria-label="เลื่อนลง" onclick="App._sbPipeMove(${i}, 1)">${I.glyph('down', 18)}</button>` : ''}</span>
          </div>
        </div>` : ''}
      </div>`
    }).join('')
    sbWizOpenCalm(`${sbWizHeadCalm('App._sbBack()')}
      <div class="sub-scroll sb-calm sb-wiz-calm">
        <div class="cm-card sb-pipe">${rows}
          <div class="sb-pipe-row${rm.mode !== 'off' ? '' : ' is-off'}">
            <div class="sb-pipe-head"><span class="sb-pipe-name">ปัดเศษยอดรวม</span><button type="button" class="cm-toggle" role="switch" aria-checked="${rm.mode !== 'off'}" aria-label="ปัดเศษยอดรวม" onclick="App._sbToggleRounding()"></button></div>
            ${rm.mode !== 'off' ? `<div class="sb-pipe-body">
              <div class="cm-chips" role="group" aria-label="วิธีปัดเศษ"><button type="button" class="cm-chip" aria-pressed="${rm.mode === 'satang25'}" onclick="App._sbSetRoundingMode('satang25')">ทุก 25 สตางค์</button><button type="button" class="cm-chip" aria-pressed="${rm.mode === 'custom'}" onclick="App._sbSetRoundingMode('custom')">กำหนดเอง</button></div>
              ${rm.mode === 'custom' ? `<div class="sb-round-custom"><button type="button" class="cm-btn ghost sm" aria-label="สลับบวกหรือลบ" onclick="App._sbToggleRoundingSign()">${rm.amount > 0 ? 'บวก' : 'ลบ'}</button><input class="form-input" type="number" inputmode="numeric" id="rounding-custom" value="${Math.round(Math.abs(rm.amount) * 100) || ''}" placeholder="0" min="0" max="99" step="1" aria-label="สตางค์" oninput="if(this.value !== '' && this.value > 99) this.value = 99; if(this.value !== '' && this.value < 0) this.value = 0; App._sbUpdatePreview()"><span class="cm-caption">สตางค์</span></div>` : ''}
            </div>` : ''}
          </div>
        </div>
        <div class="cm-label"><span>ยอดหลังค่าบริการ</span></div>
        ${sub > 0 ? `<div id="sb-preview-card" class="cm-card sb-preview">${_sbPreviewRowsCalm()}</div>` : '<p class="cm-hint sb-hint">ยังไม่มีรายการอาหาร ยอดจะคำนวณเมื่อเพิ่มรายการแล้ว</p>'}
        ${sbWizFootCalm('ถัดไป: ใครจ่ายไปแล้ว', 'App._sbNext4()')}
      </div>`, opts)
  }

  function _sbStep5Calm(opts) {
    const I = window.MTIcons
    const { finalTotal } = runPipeline(itemSubtotal(_draft), _draft.pipeline, _draft.rounding)
    const { shares } = calcShares(_draft)
    const rows = _draft.peopleIds.map(id => {
      const person = SbStore.getPerson(id)
      const name = person ? person.name : '?'
      const paidRaw = _draft.payments[id] || 0
      const paid = paidRaw ? String(paidRaw).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : ''
      const domId = esc(id)
      const jsId = jsArg(id)
      return `<div class="cm-row sb-pay-row">
        <span class="sb-initial" aria-hidden="true">${initialSb(name)}</span>
        <div class="cm-row-main"><span class="cm-row-title">${esc(name)}${id === _draft.ownerPersonId ? ' (คุณ)' : ''}</span><span class="cm-row-sub">ส่วนที่ต้องจ่าย ${fmt(r2(shares[id] || 0))}</span><button type="button" class="sb-pay-all" onclick="App._sbPayAll(${jsId})">จ่ายทั้งบิล</button></div>
        <div class="sb-pay-input"><input class="form-input" type="text" inputmode="decimal" id="pay-${domId}" value="${paid || ''}" placeholder="0" aria-label="${esc(name)} จ่ายไป" oninput="App._fmtNum(this);App._sbUpdatePayRemaining()"><button type="button" id="pay-x-${domId}" class="sb-pay-clear" aria-label="ล้าง" ${paidRaw > 0 ? '' : 'hidden'} onclick="App._sbPayClear(${jsId})">${I.glyph('x', 16)}</button></div>
      </div>`
    }).join('')
    sbWizOpenCalm(`${sbWizHeadCalm('App._sbBack()')}
      <div class="sub-scroll sb-calm sb-wiz-calm">
        <p class="cm-hint sb-hint">ใส่ยอดที่แต่ละคนจ่ายไปแล้ว คนที่ยังไม่ได้จ่ายเว้นว่างไว้</p>
        <div class="cm-card sb-list">${rows || '<p class="cm-caption sb-hint">ยังไม่มีคน</p>'}</div>
        <div class="sb-fact is-total"><span>ยอดรวมทั้งหมด</span><b class="cm-num">${fmt(finalTotal)}</b></div>
        <div id="sb-pay-remaining" class="sb-pay-remaining" aria-live="polite"></div>
        ${sbWizFootCalm('ถัดไป: สรุป', 'App._sbNext5()')}
      </div>`, opts)
    App._sbUpdatePayRemaining()
  }

  function _sbStep6Calm(opts) {
    const I = window.MTIcons
    const result = calcResult(_draft)
    const copyText = _lineText(_draft, result)
    const transfers = result.transfers.length
      ? result.transfers.map(t => `<div class="cm-row sb-transfer-row"><div class="cm-row-main"><span class="cm-row-title">${esc(t.fromName)} โอนให้ ${esc(t.toName)}</span></div><b class="cm-num">${fmt(t.amount)}</b></div>`).join('')
      : '<p class="cm-caption sb-hint">ทุกคนจ่ายครบตามส่วนแล้ว ไม่ต้องโอนกัน</p>'
    const shares = result.personResults.map(p => `<div class="sb-fact"><span>${esc(p.name)}</span><b class="cm-num">${fmt(p.finalShare)}</b></div>`).join('')
    const warns = result.warnings.map(w => `<div class="sb-warn" role="note">${I.glyph('warn', 18)}<span>${esc(w)}</span></div>`).join('')
    sbWizOpenCalm(`${sbWizHeadCalm('App._sbBack()')}
      <div class="sub-scroll sb-calm sb-wiz-calm sb-detail-calm">
        <section class="sb-hero" aria-label="ยอดสุดท้าย"><span class="cm-caption">ยอดสุดท้าย</span><div class="cm-hero">${fmt(result.finalTotal)}</div>${_draft.manualTotal && Math.abs(r2(_draft.manualTotal - result.finalTotal)) > 0.5 ? `<span class="cm-caption">ยอดบนใบเสร็จ ${fmt(_draft.manualTotal)}</span>` : ''}</section>
        ${warns}
        <div class="cm-label"><span>ใครต้องโอนให้ใคร</span></div>
        ${result.transfers.length ? `<div class="cm-card sb-list">${transfers}</div>` : transfers}
        <div class="cm-label"><span>ส่วนของแต่ละคน</span></div>
        <div class="cm-card sb-preview">${shares}</div>
        <div class="cm-label"><span>ข้อความสรุปสำหรับส่งในแชต</span></div>
        <div class="cm-card sb-message"><textarea id="sb6-copy-text" class="sb-message-text" readonly rows="${copyText.split('\n').length + 1}" aria-label="ข้อความสรุป">${esc(copyText)}</textarea></div>
        <button type="button" class="cm-btn ghost sb-copy-btn" onclick="App._sbCopyLine()">${I.glyph('copy', 18)}คัดลอกข้อความ</button>
        ${sbWizFootCalm('บันทึกบิล', 'App._sbSaveBill()')}
      </div>`, opts)
  }

  // ── Back helper ───────────────────────────────────────────────
  App._sbBack = function () {
    if (_step === 2 && _editingItemIdx !== -1) {
      App._sbItemCancel()
      return
    }
    if (_step <= 1) {
      if (!_clearDraft()) return notify('ยกเลิกไม่สำเร็จ กรุณาลองใหม่', 'error')
      return App.openSplitBillScreen()
    }
    _step--; _sbRender()
  }

  // ══════════════════════════════════════════════════════════════
  //  PEOPLE MANAGEMENT
  // ══════════════════════════════════════════════════════════════
  App.openSplitPeopleScreen = function (_editingId) {
    if (isCalmSb()) return openSplitPeopleScreenCalm()
    const people = SbStore.loadPeople()
    const rows = people.map(p => {
      if (_editingId === p.id) {
        return `
          <div class="settings-row" style="padding: 0px 8px 0px 0px;gap:8px;align-items:center">
            <input class="form-input" id="sbp-edit-${esc(p.id)}" value="${esc(p.name)}"
              style="flex:1;padding:8px 10px;font-size:14px"
              onkeydown="if(event.key==='Enter')App._sbSaveEditPerson(${jsArg(p.id)});if(event.key==='Escape')App.openSplitPeopleScreen()">
            <button class="btn btn-primary btn-sm" onclick="App._sbSaveEditPerson(${jsArg(p.id)})" style="width:auto;padding:8px 14px">บันทึก</button>
            <button class="btn-icon" onclick="App.openSplitPeopleScreen()" style="color:var(--muted)">✕</button>
          </div>`
      }
      return `
        <div class="settings-row" style="padding:0px 8px;opacity:${p.archived ? '.58' : '1'}">
          <div class="s-label" style="flex:1">${esc(p.name)}${p.archived ? ' <span style="font-size:11px;color:var(--muted)">(เก็บแล้ว)</span>' : ''}</div>
          ${p.archived
            ? `<button class="btn-icon" onclick="App._sbRestorePerson(${jsArg(p.id)})" style="color:var(--primary);font-size:13px" title="เรียกคืน">↩</button>`
            : `<button class="btn-icon" onclick="App.openSplitPeopleScreen(${jsArg(p.id)})" style="color:var(--muted);font-size:13px" title="แก้ไข">✏️</button>
               <button class="btn-icon" onclick="App._sbDeletePerson(${jsArg(p.id)})" style="color:var(--expense);font-size:13px" title="เก็บ">🗑</button>`}
        </div>`
    }).join('')

    App.openSubScreen(`
      <div class="sub-header">
        <button class="btn-icon" onclick="App.openSplitBillScreen()">←</button>
        <h2>สมาชิก</h2>
        <div style="width:32px"></div>
      </div>
      <div class="sub-scroll" style="padding:12px 16px 40px">
        <div style="display:flex;gap:8px;margin-bottom:16px">
          <input class="form-input" id="sbp-newname" placeholder="พิมพ์ชื่อสมาชิกแล้วกด +"
            style="flex:1;padding:10px 14px;font-size:14px"
            onkeydown="if(event.key==='Enter')App._sbAddPerson()">
          <button class="btn btn-primary" onclick="App._sbAddPerson()" style="width:70px;padding:10px 18px;flex-shrink:0">+ เพิ่ม</button>
        </div>
        ${people.length
          ? `<div class="card card-pad" style="padding:3px 8px">${rows}</div>`
          : `<div style="text-align:center;padding:32px 0;color:var(--muted)"><div style="font-size:32px">👥</div><div style="margin-top:8px">ยังไม่มีสมาชิก</div></div>`}
      </div>`, noAnim)
    if (_editingId) {
      setTimeout(() => document.getElementById(`sbp-edit-${_editingId}`)?.focus(), 80)
    } else {
      setTimeout(() => document.getElementById('sbp-newname')?.focus(), 80)
    }
  }

  App._sbAddPerson = function () {
    const name = document.getElementById('sbp-newname')?.value.trim()
    if (!name) return notify('กรุณากรอกชื่อ', 'error')
    const _sbpErr = (window._fieldTooLong || function(){})(name, (window.FIELD_MAX || {}).name || 50, 'ชื่อสมาชิก')
    if (_sbpErr) return notify(_sbpErr, 'error')
    const person = { id: genId(), name, emoji:'👤', color:'#2563EB', note:'', archived:false, createdAt: nowISO(), updatedAt: nowISO() }
    if (!SbStore.upsertPerson(person)) return notify('เพิ่มสมาชิกไม่สำเร็จ กรุณาลองใหม่', 'error')
    notify('เพิ่มสมาชิกแล้ว', 'success')
    App.openSplitPeopleScreen()
  }

  App._sbSaveEditPerson = function (personId) {
    const name = document.getElementById(`sbp-edit-${personId}`)?.value.trim()
    if (!name) return notify('กรุณากรอกชื่อ', 'error')
    const _sbpeErr = (window._fieldTooLong || function(){})(name, (window.FIELD_MAX || {}).name || 50, 'ชื่อสมาชิก')
    if (_sbpeErr) return notify(_sbpeErr, 'error')
    const existing = SbStore.getPerson(personId); if (!existing) return
    if (!SbStore.upsertPerson({ ...existing, name, updatedAt: nowISO() })) return notify('บันทึกสมาชิกไม่สำเร็จ กรุณาลองใหม่', 'error')
    notify('แก้ไขแล้ว', 'success')
    App.openSplitPeopleScreen()
  }

  App._sbDeletePerson = function (personId) {
    const p = SbStore.getPerson(personId); if (!p) return
    const go = () => {
      if (!SbStore.archivePerson(personId)) return notify('เก็บสมาชิกไม่สำเร็จ กรุณาลองใหม่', 'error')
      notify('เก็บสมาชิกแล้ว', 'success'); App.openSplitPeopleScreen()
    }
    if (isCalmSb()) return App.showConfirm({ title:`เก็บ "${p.name}"?`, confirmLabel:'เก็บ', body:'ชื่อนี้จะไม่แสดงตอนสร้างบิลใหม่ ประวัติในบิลเก่ายังอยู่ครบ และเรียกคืนได้ทุกเมื่อ', onConfirm: go })
    App.showConfirm({ title:'เก็บสมาชิก', danger:true, confirmLabel:'เก็บ', body:`เก็บ "${p.name}" ไว้เพื่อรักษาประวัติ?`, onConfirm: go })
  }

  App._sbRestorePerson = function (personId) {
    const person = SbStore.getPerson(personId); if (!person) return
    if (!SbStore.upsertPerson({ ...person, archived: false, updatedAt: nowISO() })) return notify('เรียกคืนสมาชิกไม่สำเร็จ กรุณาลองใหม่', 'error')
    notify('เรียกคืนสมาชิกแล้ว', 'success')
    App.openSplitPeopleScreen()
  }

  // ══════════════════════════════════════════════════════════════
  //  CSS
  // ══════════════════════════════════════════════════════════════
  if (!document.getElementById('sb-styles')) {
    const s = document.createElement('style'); s.id = 'sb-styles'
    s.textContent = `.sb-bill-row{cursor:pointer;transition:opacity .15s}.sb-bill-row:active{opacity:.8}.sb-item-row{cursor:pointer;transition:opacity .15s}.sb-item-row:active{opacity:.8}.flex-1{flex:1}`
    document.head.appendChild(s)
  }

  // ── Init ──────────────────────────────────────────────────────
  try { if (typeof S !== 'undefined' && S.page === 'more') App.renderMore?.() } catch(_) {}
})()
