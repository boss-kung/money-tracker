/* ============================================================
   Statement import (Calm Minimal) · App._openStatementImport
   Lazy feature group 'statement' (feature_loader.js). Reads bank and
   card e-statement PDFs on the device with pdf.js, turns them into
   transactions with MTStatementImport (statement_import_core.js) and
   shows every row for review before anything is saved.
   Nothing leaves the device: no upload, the PDF password is asked in
   the app, used once and never stored.
   ============================================================ */
;(function () {
  'use strict'
  if (typeof App === 'undefined' || typeof S === 'undefined') return

  const PDFJS_DIR = 'vendor/pdfjs-4.10.38/'
  const LIST_LIMIT = 400
  const CASH_TYPES = new Set(['bank', 'cash', 'ewallet', 'saving'])
  const esc = MTSafeRender.escapeHtml
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const round2 = n => Math.round((Number(n) || 0) * 100) / 100
  const core = () => window.MTStatementImport
  const genId = () => (typeof Calc?.genId === 'function' ? Calc.genId() : Date.now().toString(36) + Math.random().toString(36).slice(2))
  const jsArg = v => esc(JSON.stringify(String(v)))
  const shortDate = iso => {
    const d = new Date(`${iso}T00:00:00`)
    return Number.isNaN(d.getTime()) ? String(iso || '') : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })
  }

  let imp = null
  let pdfjsPromise = null

  // ── pdf.js ─────────────────────────────────────────────────
  function appBase() {
    return /\/demo(?:\/|$)/.test(location.pathname) ? new URL('../', location.href) : new URL('./', location.href)
  }

  function loadPdfjs() {
    if (!pdfjsPromise) {
      const base = appBase()
      pdfjsPromise = import(new URL(`${PDFJS_DIR}pdf.min.js`, base).href).then(lib => {
        lib.GlobalWorkerOptions.workerSrc = new URL(`${PDFJS_DIR}pdf.worker.min.js`, base).href
        return lib
      }).catch(error => { pdfjsPromise = null; throw error })
    }
    return pdfjsPromise
  }

  function askPassword(name, wrong) {
    return App.askText({
      title: wrong ? 'รหัสไม่ถูกต้อง ลองอีกครั้ง' : 'ไฟล์นี้ล็อกรหัสไว้',
      body: `${name}\nกรอกรหัสเปิดไฟล์ที่ธนาคารแจ้งไว้ รหัสใช้เปิดไฟล์ในเครื่องนี้ครั้งเดียวและไม่ถูกเก็บ`,
      label: 'รหัสเปิดไฟล์ PDF',
      placeholder: 'รหัสเปิดไฟล์',
      type: 'password',
      confirmLabel: 'เปิดไฟล์',
      cancelLabel: 'ข้ามไฟล์นี้',
    })
  }

  async function openPdf(lib, buffer, name) {
    let password
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        // pdf.js hands the bytes to its worker, so each try gets a fresh copy.
        const task = lib.getDocument({ data: new Uint8Array(buffer.slice(0)), password, isEvalSupported: false, disableFontFace: true, verbosity: 0 })
        return await task.promise
      } catch (error) {
        if (error?.name !== 'PasswordException') throw error
        password = await askPassword(name, attempt > 0 || error.code === lib.PasswordResponses?.INCORRECT_PASSWORD)
        if (!password) return null
      }
    }
    return null
  }

  async function readStatement(lib, file) {
    const doc = await openPdf(lib, await file.arrayBuffer(), file.name)
    if (!doc) return { name: file.name, status: 'locked' }
    try {
      const items = []
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p)
        const content = await page.getTextContent()
        for (const it of content.items) {
          if (typeof it.str !== 'string') continue
          items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.abs(it.transform[3]), page: p })
        }
        page.cleanup?.()
      }
      const C = core()
      const lines = C.itemsToLines(items)
      if (!lines.length) return { name: file.name, status: 'empty' }
      const statement = C.parse(lines)
      const owners = C.holderNames(lines)
      if (statement.source === 'unknown' || !statement.accounts.length) return { name: file.name, status: 'unknown', statement, owners }
      return { name: file.name, status: 'ok', statement, owners }
    } finally {
      doc.destroy?.()
    }
  }

  function statementSignature(st) {
    return JSON.stringify([st.source, st.period, st.statementDate, st.accounts.map(a => [a.key, a.closing, a.rows.length])])
  }

  // ── State ──────────────────────────────────────────────────
  function savedMap() { return { ...(S.settings?.statementWalletMap || {}) } }
  function savedHints() { return { ...(S.settings?.statementAccountHints || {}) } }

  function statements() { return imp.files.filter(f => f.status === 'ok').map(f => f.statement) }
  function accounts() { return statements().flatMap(st => st.accounts.map(acc => ({ st, acc }))) }

  function walletsFor(kind) {
    return (S.wallets || [])
      .filter(w => w && !w.archived && (kind === 'card' ? w.type === 'credit' : CASH_TYPES.has(w.type)))
      .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999))
  }
  const walletById = id => (S.wallets || []).find(w => w.id === id) || null
  const walletName = id => walletById(id)?.name || 'ไม่ได้เลือก'
  const catName = (id, type) => {
    const list = S.categories?.[type === 'income' ? 'income' : 'expense'] || []
    return list.find(c => c.id === id)?.name || App._findCat?.(id)?.name || ''
  }

  function inferCategory(text, type) {
    const fn = window.MTQuickCapture?.inferCategoryId
    if (typeof fn !== 'function') return ''
    try { return fn(text, type) || '' } catch (_) { return '' }
  }

  function rebuild() {
    const C = core()
    const owners = [...new Set(imp.files.flatMap(f => f.owners || []))]
    const plan = C.buildPlan({
      statements: statements(),
      mapping: imp.mapping,
      wallets: S.wallets || [],
      transactions: S.transactions || [],
      inferCategory,
      ownerNames: owners,
      accountHints: { ...savedHints(), ...imp.hints },
    })
    for (const it of plan.items) applyEdit(it, imp.edits[it.importKey])
    // Accounts set to "do not import" stay out of the list.
    imp.items = plan.items.filter(it => it.rows.some(r => r.walletId))
  }

  function applyEdit(it, edit) {
    if (!edit) return
    if (edit.type) {
      it.type = edit.type
      it.walletId = edit.walletId || ''
      it.toWalletId = edit.toWalletId || ''
      it.flags = it.flags.filter(f => !['payment_source', 'own_account', 'card_credit', 'no_wallet'].includes(f))
      if (it.type === 'transfer' || it.type === 'cc_payment') delete it.categoryId
      else if (!it.categoryId) it.categoryId = it.type === 'income' ? 'other_income' : 'other_expense'
      it.selected = core().isSelectable(it) && !it.flags.some(f => core().BLOCKING.includes(f))
    }
    if (edit.categoryId) it.categoryId = edit.categoryId
    if (typeof edit.selected === 'boolean') it.selected = edit.selected && core().isSelectable(it)
  }

  function editOf(it) {
    imp.edits[it.importKey] = imp.edits[it.importKey] || {}
    return imp.edits[it.importKey]
  }

  // ── Balances after import ──────────────────────────────────
  function selectedItems() { return (imp?.items || []).filter(it => it.selected && core().isSelectable(it)) }

  function closingTargets() {
    return core().closingTargets(statements(), imp.mapping).filter(t => {
      const w = walletById(t.walletId)
      return w && !w.hiddenFromWalletList && w.openingBalance !== undefined && w.openingBalance !== null
    })
  }

  function laterAdjustmentCount(items) {
    const C = core()
    const deltas = C.walletDeltas(items.map(it => ({ type: it.type, amount: it.amount, date: it.date, walletId: it.walletId, toWalletId: it.toWalletId })))
    return new Set(C.keepAdjustments({ wallets: S.wallets || [], deltas }).map(c => `${c.walletId}|${c.rowId}`)).size
  }

  function flowsAt(date) {
    return window.MTLedger.compute({
      transactions: S.transactions || [],
      wallets: S.wallets || [],
      loans: S.loans || [],
      cryptoTransactions: S.cryptoTransactions || [],
      today: date,
      rewardForTx: tx => tx.rewardEstimate,
    })
  }

  // ── Rendering ──────────────────────────────────────────────
  function head(title) {
    return `<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App._stmtBack()">${MTIcons.glyph('chevL', 22)}</button><h2>${esc(title)}</h2></div>`
  }

  const SUPPORTED = 'SCB · กสิกรไทย (K PLUS) · Dime! และเกียรตินาคิน · TrueMoney · KTC · UOB และ TMRW · AEON · CardX · กรุงศรี First Choice และ NOW'

  function renderPick() {
    const I = window.MTIcons
    const busy = imp.reading
    const progress = busy ? `<p class="cm-caption stmt-progress" role="status" aria-live="polite">กำลังอ่าน ${busy.done + 1}/${busy.total} · ${esc(busy.name)}</p>` : ''
    App.openSubScreen(`${head('นำเข้า statement')}
      <div class="sub-scroll stmt-calm">
        <div class="cm-banner info">${I.glyph('lock', 18)}<span>แอปอ่านไฟล์ PDF ในเครื่องนี้ ไม่ส่งไฟล์หรือรหัสไปที่ไหน ทุกรายการจะให้ตรวจก่อนบันทึก</span></div>
        <div class="cm-card stmt-pick">
          ${I.tile('clipboard', { size: 'lg' })}
          <b>เลือกไฟล์ e-statement (PDF)</b>
          <p class="cm-caption">เลือกได้หลายไฟล์พร้อมกัน ทั้งบัญชีธนาคาร e-wallet และบัตรเครดิต ไฟล์เดือนเดียวกันช่วยให้จับคู่การโอนและการจ่ายบัตรได้</p>
          <button type="button" class="cm-btn" onclick="document.getElementById('stmt-file').click()"${busy ? ' disabled' : ''}>${I.glyph('upload', 18)}เลือกไฟล์</button>
          <input type="file" id="stmt-file" accept="application/pdf,.pdf" multiple hidden onchange="App._stmtFiles(this)">
          ${progress}
        </div>
        <div class="cm-label"><span>อ่านรายการได้แล้ว</span></div>
        <p class="cm-caption stmt-supported">${esc(SUPPORTED)}</p>
        <p class="cm-caption stmt-supported">ไฟล์ที่เป็นภาพสแกนอ่านไม่ได้ ใช้ไฟล์ที่ดาวน์โหลดจากแอปหรืออีเมลของธนาคาร</p>
      </div>`)
  }

  const FILE_STATUS = {
    locked: ['ข้ามไฟล์ที่ล็อกรหัส', 'amber'],
    same: ['ซ้ำกับไฟล์ที่เลือกแล้ว', ''],
    unknown: ['ยังอ่านรูปแบบนี้ไม่ได้', 'amber'],
    empty: ['ไม่มีข้อความในไฟล์ (อาจเป็นภาพสแกน)', 'amber'],
    error: ['เปิดไฟล์ไม่ได้', 'expense'],
  }

  function periodText(st, acc) {
    const fmt = shortDate
    if (st.period?.from && st.period?.to) return `${fmt(st.period.from)} – ${fmt(st.period.to)}`
    if (st.statementDate) return `สรุปยอด ${fmt(st.statementDate)}`
    return acc.rows.length ? `${fmt(acc.rows[0].date)} – ${fmt(acc.rows[acc.rows.length - 1].date)}` : ''
  }

  function accountRow({ st, acc }) {
    const I = window.MTIcons
    const kind = acc.kind === 'card' ? 'card' : 'deposit'
    const choices = walletsFor(kind)
    const current = imp.mapping[acc.key] || ''
    const title = `${acc.label || st.sourceLabel}${acc.last4 ? ` ···${acc.last4}` : ''}`
    const closing = acc.closing !== null && acc.closing !== undefined ? `${kind === 'card' ? 'ยอดค้าง' : 'ยอดปิด'} ${money(acc.closing)}` : ''
    const sub = [periodText(st, acc), `${acc.rows.length} รายการ`, closing].filter(Boolean).join(' · ')
    const badge = acc.check?.ok
      ? '<span class="cm-badge income">ยอดรวมตรงกับ statement</span>'
      : '<span class="cm-badge amber">ยอดรวมไม่ตรง ตรวจรายการให้ดี</span>'
    const id = `stmt-map-${esc(acc.key.replace(/[^a-z0-9]/gi, '-'))}`
    return `<div class="cm-row stmt-acc">
      ${I.tile(kind === 'card' ? 'card' : 'bank', { size: 'sm' })}
      <div class="cm-row-main"><span class="cm-row-title">${esc(title)}</span><span class="cm-row-sub">${esc(sub)}</span><span class="cm-row-badges">${badge}</span></div>
      <div class="stmt-acc-field">
        <label class="cm-caption" for="${id}">บันทึกลง</label>
        <select class="form-input stmt-map" id="${id}" onchange="App._stmtMap(${jsArg(acc.key)}, this.value)">
          <option value="">ไม่นำเข้าบัญชีนี้</option>
          ${choices.map(w => `<option value="${esc(w.id)}"${w.id === current ? ' selected' : ''}>${esc(w.name || '')}</option>`).join('')}
        </select>
        ${choices.length ? '' : `<span class="cm-hint">${kind === 'card' ? 'ยังไม่มีบัตรเครดิตในแอป' : 'ยังไม่มีบัญชีในแอป'} เพิ่มกระเป๋าก่อนแล้วเลือกไฟล์ใหม่</span>`}
      </div>
    </div>`
  }

  function itemTitle(it) {
    if (it.type === 'transfer') return `โอน ${walletName(it.walletId)} → ${walletName(it.toWalletId)}`
    if (it.type === 'cc_payment') return `จ่ายบัตร ${walletName(it.toWalletId)}${it.walletId ? ` จาก ${walletName(it.walletId)}` : ''}`
    return it.merchant || core().merchantFrom(it.desc) || 'รายการ'
  }

  function itemSub(it) {
    const parts = [shortDate(it.date)]
    if (it.type === 'expense' || it.type === 'income') {
      parts.push(walletName(it.walletId))
      const cat = catName(it.categoryId, it.type)
      if (cat) parts.push(cat)
    }
    if (it.splitOf) parts.push(`ส่วนหนึ่งของ ${money(it.splitOf)}`)
    if (it.fx) parts.push(`${it.fx.currency} ${Number(it.fx.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}`)
    if (it.installment) parts.push(`งวด ${it.installment.n}/${it.installment.of}`)
    return parts.join(' · ')
  }

  function itemAmount(it) {
    if (it.type === 'expense') return { text: `−${money(it.amount)}`, tone: 'expense' }
    if (it.type === 'income') return { text: `+${money(it.amount)}`, tone: 'income' }
    return { text: money(it.amount), tone: '' }
  }

  function needsReview(it) {
    return it.flags.some(f => core().BLOCKING.includes(f) || f === 'card_credit')
  }

  function itemRow(it) {
    const C = core()
    const amt = itemAmount(it)
    const flags = it.flags.map(f => `<span class="cm-badge ${f === 'imported' || f === 'duplicate' ? '' : 'amber'}">${esc(C.FLAG_LABELS[f] || f)}</span>`).join('')
    const title = itemTitle(it)
    // The statement's own wording, when the title does not already say it.
    const rawDesc = String(it.desc || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    const showDesc = rawDesc && rawDesc.toUpperCase() !== String(title).toUpperCase()
    return `<label class="cm-row stmt-row${it.selected ? '' : ' is-off'}">
      <input type="checkbox" class="stmt-check"${it.selected ? ' checked' : ''} aria-label="${esc(`เลือก ${title} ${amt.text}`)}" onchange="App._stmtToggle(${jsArg(it.id)}, this.checked)">
      <span class="cm-row-main"><span class="cm-row-title">${esc(title)}</span><span class="cm-row-sub">${esc(itemSub(it))}</span>${showDesc ? `<span class="cm-row-sub stmt-desc">${esc(rawDesc)}</span>` : ''}${flags ? `<span class="cm-row-badges">${flags}</span>` : ''}</span>
      <span class="stmt-row-end">
        <span class="cm-row-value cm-num ${amt.tone}">${esc(amt.text)}</span>
        <button type="button" class="cm-btn ghost mini" aria-label="${esc(`แก้ไข ${title}`)}" onclick="event.preventDefault();App._stmtEdit(${jsArg(it.id)})">แก้ไข</button>
      </span>
    </label>`
  }

  function summary(items) {
    let out = 0
    let inn = 0
    for (const it of items) {
      if (it.type === 'expense') out += it.amount
      else if (it.type === 'income') inn += it.amount
    }
    const moves = items.filter(it => it.type === 'transfer' || it.type === 'cc_payment').length
    return [`รายจ่าย ${money(round2(out))}`, `รายรับ ${money(round2(inn))}`, moves ? `โอนและจ่ายบัตร ${moves}` : ''].filter(Boolean).join(' · ')
  }

  function toggleRow(id, label, sub, on, handler) {
    return `<div class="cm-row stmt-opt">
      <span class="cm-row-main"><span class="cm-row-title" id="${id}-label">${esc(label)}</span><span class="cm-row-sub">${esc(sub)}</span></span>
      <button type="button" class="cm-toggle${on ? ' on' : ''}" role="switch" aria-checked="${on}" aria-labelledby="${id}-label" onclick="App.${handler}()"></button>
    </div>`
  }

  function renderReview() {
    const I = window.MTIcons
    const scroll = document.querySelector('#sub-screen .sub-scroll')?.scrollTop || 0
    const files = imp.files.filter(f => f.status !== 'ok')
    const accs = accounts()
    const items = imp.items || []
    const selected = selectedItems()
    const review = items.filter(needsReview)
    const filters = [['review', 'ต้องตรวจ', review.length], ['selected', 'เลือกแล้ว', selected.length], ['all', 'ทั้งหมด', items.length]]
    const shown = imp.filter === 'review' ? review : imp.filter === 'selected' ? items.filter(it => it.selected) : items
    const seg = filters.map(([key, label, n]) => `<button type="button" aria-pressed="${imp.filter === key}" onclick="App._stmtFilter('${key}')">${label} ${n}</button>`).join('')
    const targets = closingTargets()
    const later = laterAdjustmentCount(selected)
    const list = shown.length
      ? `<div class="cm-card stmt-list">${shown.slice(0, LIST_LIMIT).map(itemRow).join('')}</div>${shown.length > LIST_LIMIT ? `<p class="cm-caption">แสดง ${LIST_LIMIT} จาก ${shown.length} รายการ</p>` : ''}`
      : `<div class="cm-empty">${I.tile('review', { size: 'lg' })}<b>${imp.filter === 'review' ? 'ไม่มีรายการที่ต้องตรวจ' : 'ไม่มีรายการ'}</b></div>`
    const fileRows = files.map(f => {
      const [label, tone] = FILE_STATUS[f.status] || FILE_STATUS.error
      return `<div class="cm-row"><div class="cm-row-main"><span class="cm-row-title stmt-file-name">${esc(f.name)}</span><span class="cm-row-badges"><span class="cm-badge ${tone}">${esc(label)}</span></span></div></div>`
    }).join('')
    const options = [
      targets.length ? toggleRow('stmt-opt-closing', 'ปรับยอดให้ตรง statement', `${targets.length} กระเป๋า · ส่วนต่างบันทึกเป็นการปรับยอด ณ วันปิด statement ไม่นับเป็นรายรับหรือรายจ่าย`, imp.options.closing, '_stmtToggleClosing') : '',
      later ? toggleRow('stmt-opt-keep', 'คงยอดที่เคยปรับไว้', `มีการปรับยอดหลังวันที่ของรายการ ${later} ครั้ง ยอดปัจจุบันจะไม่เปลี่ยนเพราะรายการย้อนหลัง`, imp.options.keep, '_stmtToggleKeep') : '',
    ].filter(Boolean).join('')
    App.openSubScreen(`${head('ตรวจรายการก่อนนำเข้า')}
      <div class="sub-scroll stmt-calm">
        ${fileRows ? `<div class="cm-label"><span>ไฟล์ที่ไม่ได้นำเข้า</span><span>${files.length} ไฟล์</span></div><div class="cm-card stmt-files">${fileRows}</div>` : ''}
        <div class="cm-label"><span>บัญชีในไฟล์</span><span>${accs.length} บัญชี</span></div>
        <div class="cm-card stmt-accs">${accs.map(accountRow).join('')}</div>
        <div class="cm-label"><span>รายการ</span><button type="button" class="cm-btn text sm" onclick="App._stmtAddFiles()">เพิ่มไฟล์</button></div>
        <div class="cm-seg scroll stmt-seg" role="group" aria-label="ตัวกรองรายการ">${seg}</div>
        ${list}
        ${options ? `<div class="cm-label"><span>ยอดคงเหลือ</span></div><div class="cm-card stmt-opts">${options}</div>` : ''}
        <input type="file" id="stmt-file" accept="application/pdf,.pdf" multiple hidden onchange="App._stmtFiles(this)">
        <div class="stmt-foot">
          <p class="cm-caption stmt-total" aria-live="polite">${selected.length ? esc(summary(selected)) : 'ยังไม่ได้เลือกรายการ'}</p>
          <button type="button" class="cm-btn" id="stmt-save" onclick="App._stmtSave()"${selected.length ? '' : ' disabled'}>${selected.length ? `นำเข้า ${selected.length} รายการ` : 'เลือกอย่างน้อย 1 รายการ'}</button>
        </div>
      </div>`)
    const el = document.querySelector('#sub-screen .sub-scroll')
    if (el && scroll) el.scrollTop = scroll
  }

  function render() {
    if (!imp) return
    if (imp.step === 'review') renderReview()
    else renderPick()
  }

  // ── Actions ────────────────────────────────────────────────
  App._openStatementImport = function () {
    if (!core() || !window.MTLedger) { toast('เปิดหน้านำเข้าไม่ได้ ลองรีโหลดแอป', 'error'); return }
    imp = { step: 'pick', files: [], mapping: {}, edits: {}, hints: {}, items: [], filter: 'review', options: { closing: true, keep: true }, reading: null }
    renderPick()
  }

  App._stmtAddFiles = function () {
    document.getElementById('stmt-file')?.click()
  }

  App._stmtFiles = async function (input) {
    const picked = [...(input?.files || [])].filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')
    if (input) input.value = ''
    if (!imp || imp.reading) return
    if (!picked.length) { toast('เลือกไฟล์ PDF', 'info'); return }
    let lib
    try { lib = await loadPdfjs() } catch (error) {
      console.warn('[Money Tracker] pdf.js failed to load', error)
      toast('โหลดตัวอ่าน PDF ไม่ได้ ต่ออินเทอร์เน็ตแล้วลองใหม่', 'error')
      return
    }
    const C = core()
    const known = new Set(imp.files.map(f => `${f.name}|${f.size}`))
    for (let i = 0; i < picked.length; i++) {
      const file = picked[i]
      if (known.has(`${file.name}|${file.size}`)) continue
      imp.reading = { done: i, total: picked.length, name: file.name }
      if (imp.step === 'pick') renderPick()
      let result
      try { result = await readStatement(lib, file) } catch (error) {
        console.warn('[Money Tracker] statement read failed', error)
        result = { name: file.name, status: 'error' }
      }
      if (!imp) return
      result.size = file.size
      // The same statement saved twice under another name is read once.
      if (result.status === 'ok') {
        result.signature = statementSignature(result.statement)
        if (imp.files.some(f => f.signature === result.signature)) result.status = 'same'
      }
      imp.files.push(result)
      if (result.status === 'ok') {
        const saved = savedMap()
        for (const acc of result.statement.accounts) {
          if (imp.mapping[acc.key] !== undefined) continue
          const kind = acc.kind === 'card' ? 'card' : 'deposit'
          const remembered = saved[acc.key] && walletsFor(kind).some(w => w.id === saved[acc.key]) ? { [acc.key]: saved[acc.key] } : {}
          imp.mapping[acc.key] = C.suggestWallet(acc, walletsFor(kind), remembered) || ''
        }
      }
    }
    imp.reading = null
    // Category guesses come from the capture group (MTQuickCapture).
    await window.MTFeatureLoader?.load?.('capture', { render: false }).catch(() => false)
    if (!imp) return
    if (!imp.files.some(f => f.status === 'ok')) {
      renderPick()
      const locked = imp.files.every(f => f.status === 'locked')
      toast(locked ? 'ยังไม่ได้เปิดไฟล์ที่ล็อกรหัส' : 'ยังอ่านรายการจากไฟล์นี้ไม่ได้', 'info')
      imp.files = []
      return
    }
    imp.step = 'review'
    rebuild()
    if (!imp.items.some(needsReview)) imp.filter = 'all'
    renderReview()
  }

  App._stmtMap = function (key, walletId) {
    if (!imp) return
    imp.mapping[key] = walletId || ''
    rebuild()
    renderReview()
  }

  App._stmtFilter = function (key) {
    if (!imp) return
    imp.filter = key
    renderReview()
  }

  App._stmtToggleClosing = function () { if (imp) { imp.options.closing = !imp.options.closing; renderReview() } }
  App._stmtToggleKeep = function () { if (imp) { imp.options.keep = !imp.options.keep; renderReview() } }

  App._stmtToggle = function (id, on) {
    const it = imp?.items.find(x => x.id === id)
    if (!it) return
    if (on && !core().isSelectable(it)) {
      renderReview()
      toast(it.type === 'cc_payment' ? 'เลือกบัญชีที่ใช้จ่ายก่อน' : 'เลือกกระเป๋าของบัญชีนี้ก่อน', 'info')
      if (it.type === 'cc_payment') App._stmtPickWallet(id, 'from')
      return
    }
    it.selected = !!on
    editOf(it).selected = !!on
    renderReview()
  }

  App._stmtEdit = function (id) {
    const it = imp?.items.find(x => x.id === id)
    if (!it) return
    const single = it.rows.length === 1
    const out = it.rows[0]?.flow < 0
    const onCard = it.rows[0]?.accountKind === 'card'
    const actions = []
    if (it.type === 'expense' || it.type === 'income') {
      actions.push({ label: 'เปลี่ยนหมวด', icon: 'edit', run: () => App._stmtPickCategory(id) })
      if (single && !onCard) actions.push({ label: out ? 'เป็นการโอนไปกระเป๋าของฉัน' : 'เป็นการโอนจากกระเป๋าของฉัน', icon: 'swap', run: () => App._stmtPickWallet(id, out ? 'to' : 'from') })
    }
    if (it.type === 'cc_payment' && single && onCard) actions.push({ label: 'เลือกบัญชีที่ใช้จ่าย', icon: 'wallet', run: () => App._stmtPickWallet(id, 'from') })
    if ((it.type === 'transfer' || it.type === 'cc_payment') && single && !onCard) {
      actions.push({ label: 'เปลี่ยนกระเป๋าอีกฝั่ง', icon: 'swap', run: () => App._stmtPickWallet(id, out ? 'to' : 'from') })
    }
    if (single && it.type !== (out ? 'expense' : 'income') && !(onCard && it.type === 'expense')) {
      actions.push({ label: out ? 'เป็นรายจ่ายธรรมดา' : 'เป็นรายรับธรรมดา', icon: 'list', run: () => App._stmtSetPlain(id) })
    }
    if (!actions.length) { toast('รายการคู่นี้จับคู่จากสองบัญชี แก้ไม่ได้ ยกเลิกการเลือกได้', 'info'); return }
    App.openActionSheet({ title: itemTitle(it), sub: `${money(it.amount)} · ${String(it.desc || '').slice(0, 60)}`, actions })
  }

  App._stmtPickCategory = function (id) {
    const it = imp?.items.find(x => x.id === id)
    if (!it) return
    const list = S.categories?.[it.type === 'income' ? 'income' : 'expense'] || []
    App.openActionSheet({
      title: 'เลือกหมวด',
      sub: itemTitle(it),
      actions: list.map(c => ({ label: c.name || c.id, tone: c.id === it.categoryId ? 'ghost is-current' : 'ghost', run: () => {
        editOf(it).categoryId = c.id
        it.categoryId = c.id
        renderReview()
      } })),
    })
  }

  // side 'to': the row's money went to another wallet; 'from': it came from one.
  App._stmtPickWallet = function (id, side) {
    const it = imp?.items.find(x => x.id === id)
    if (!it) return
    const row = it.rows[0]
    const own = row.walletId
    const isCardPayment = row.accountKind === 'card'
    const choices = (S.wallets || [])
      .filter(w => w && !w.archived && w.id !== own && (CASH_TYPES.has(w.type) || (side === 'to' && w.type === 'credit')))
      .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999))
    if (!choices.length) { toast('ยังไม่มีกระเป๋าอื่นให้เลือก', 'info'); return }
    App.openActionSheet({
      title: side === 'to' ? 'โอนไปกระเป๋าไหน' : (isCardPayment ? 'จ่ายบัตรจากบัญชีไหน' : 'โอนมาจากกระเป๋าไหน'),
      sub: `${money(it.amount)} · ${String(it.desc || '').slice(0, 60)}`,
      actions: choices.map(w => ({ label: w.name || '', run: () => {
        const other = w.id
        let edit
        if (isCardPayment) edit = { type: 'cc_payment', walletId: other, toWalletId: own }
        else if (side === 'to') edit = { type: w.type === 'credit' ? 'cc_payment' : 'transfer', walletId: own, toWalletId: other }
        else edit = { type: 'transfer', walletId: other, toWalletId: own }
        Object.assign(editOf(it), edit, { selected: true })
        // "โอนไป ABC x1234": remember the account so the next import links it.
        const ref = core().accountRef(it.desc)
        if (ref && !isCardPayment) imp.hints[ref] = other
        rebuild()
        renderReview()
      } })),
    })
  }

  App._stmtSetPlain = function (id) {
    const it = imp?.items.find(x => x.id === id)
    if (!it) return
    const row = it.rows[0]
    const ref = core().accountRef(it.desc)
    if (ref && imp.hints[ref]) delete imp.hints[ref]
    const type = row.flow < 0 ? 'expense' : 'income'
    Object.assign(editOf(it), { type, walletId: row.walletId, toWalletId: '' })
    rebuild()
    renderReview()
  }

  App._stmtBack = async function () {
    if (imp?.reading) return
    if (imp?.step === 'review' && (imp.items || []).length) {
      const leave = await App.askConfirm({ title: 'ยกเลิกการนำเข้า?', body: 'รายการที่อ่านจากไฟล์จะยังไม่ถูกบันทึก', confirmLabel: 'ยกเลิกการนำเข้า', cancelLabel: 'ตรวจต่อ', danger: true })
      if (!leave) return
    }
    imp = null
    App.closeSubScreen()
  }

  // ── Save ───────────────────────────────────────────────────
  function categoryFor(it) {
    const type = it.type === 'income' ? 'income' : 'expense'
    const list = S.categories?.[type] || []
    if (list.some(c => c.id === it.categoryId)) return it.categoryId
    const fallback = type === 'income' ? 'other_income' : 'other_expense'
    return list.some(c => c.id === fallback) ? fallback : (list[0]?.id || fallback)
  }

  function buildTransactions(items) {
    const C = core()
    const now = new Date().toISOString()
    const todayIso = getTODAY()
    let seq = nextTransactionCreationSequence()
    return items.map(it => {
      const tx = C.toTransaction({ ...it, categoryId: it.type === 'expense' || it.type === 'income' ? categoryFor(it) : undefined }, { id: genId(), createdAt: now, createdSequence: seq++, today: todayIso })
      if (tx.type === 'expense') {
        tx.ledgerAmount = App.getLedgerAmountForTx?.(tx) ?? tx.amount
        const reward = walletById(tx.walletId)?.type === 'credit' ? App._rewardEstimateForTx?.(tx) : null
        if (reward) tx.rewardEstimate = reward
      }
      return tx
    })
  }

  // Each statement's closing balance becomes a dated adjustment, the same row
  // the reconcile screen writes; later adjustments absorb it when kept.
  function closingChanges(targets, createdAt) {
    const R = window.MTBalanceReconcile
    if (!R) return []
    const all = []
    let seq = (S.transactions || []).reduce((m, tx) => Math.max(m, Number(tx.createdSequence) || 0), 0) + 0.5
    for (const t of targets) {
      const w = walletById(t.walletId)
      if (!w) continue
      const plan = R.plan({ wallets: [w], flows: flowsAt(t.date), inputs: { [w.id]: String(t.value) }, date: t.date, createdAt, genId, nextSequence: seq })
      seq += 0.001
      for (const c of plan.changes) {
        Object.assign(w, c.patch)
        all.push({ ...c, date: t.date })
      }
    }
    return all
  }

  App._stmtSave = function () {
    if (!imp) return
    const C = core()
    const R = window.MTBalanceReconcile
    const items = selectedItems()
    if (!items.length) { toast('เลือกอย่างน้อย 1 รายการ', 'info'); return }
    const txs = buildTransactions(items)
    const ids = new Set(txs.map(t => t.id))
    const createdAt = new Date().toISOString()
    const before = { wallets: cloneCommitValue(S.wallets || []), settings: cloneCommitValue(S.settings || {}) }
    const targets = imp.options.closing ? closingTargets() : []
    const keep = imp.options.keep
    const mapping = { ...imp.mapping }
    const hints = { ...imp.hints }
    let keepChanges = []
    let closing = []
    const recalc = () => App.recalculateWalletBalances?.({ save: false, recordSnapshot: false })
    const committed = commitMutation({
      mutate: () => {
        S.transactions = S.transactions || []
        S.transactions.unshift(...txs.slice().reverse())
        if (keep) {
          keepChanges = C.keepAdjustments({ wallets: S.wallets, deltas: C.walletDeltas(txs) })
          C.applyKeep(S.wallets, keepChanges)
        }
        if (typeof MT_BOOT_FAST_LEDGER !== 'undefined') MT_BOOT_FAST_LEDGER = false
        if (targets.length) {
          closing = closingChanges(targets, createdAt)
          if (keep && closing.length) {
            const more = C.keepAdjustments({ wallets: S.wallets, deltas: closing.map(c => ({ walletId: c.walletId, date: c.date, amount: c.amount })), skipRowIds: closing.map(c => c.rowId) })
            C.applyKeep(S.wallets, more)
            keepChanges = keepChanges.concat(more)
          }
        }
        recalc()
        S.settings = S.settings || {}
        const map = { ...(S.settings.statementWalletMap || {}) }
        Object.entries(mapping).forEach(([k, v]) => { if (v) map[k] = v })
        S.settings.statementWalletMap = map
        S.settings.statementAccountHints = { ...(S.settings.statementAccountHints || {}), ...hints }
      },
      rollback: () => {
        S.transactions = (S.transactions || []).filter(t => !ids.has(t.id))
        S.wallets = before.wallets
        S.settings = before.settings
        recalc()
      },
      onSuccess: () => {
        imp = null
        App.closeSubScreen()
        App.render()
        const adjusted = closing.length ? ` · ปรับยอด ${closing.length} กระเป๋า` : ''
        App._withUndo(`นำเข้า ${txs.length} รายการแล้ว${adjusted}`, () => {
          S.transactions = (S.transactions || []).filter(t => !ids.has(t.id))
          if (R) R.revert(S.wallets, closing)
          C.revertKeep(S.wallets, keepChanges)
          recalc()
          App.render()
        }, () => {})
      },
    })
    if (!committed) toast('บันทึกไม่สำเร็จ ข้อมูลยังเหมือนเดิม', 'error')
  }
})()
