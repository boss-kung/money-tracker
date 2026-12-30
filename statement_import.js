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

  async function readStatement(lib, file, onPage) {
    const doc = await openPdf(lib, await file.arrayBuffer(), file.name)
    if (!doc) return { name: file.name, status: 'locked' }
    try {
      const items = []
      for (let p = 1; p <= doc.numPages; p++) {
        await onPage?.(p, doc.numPages)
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
    const found = list.find(c => c.id === id) || App._findCat?.(id)
    return found?.label || found?.name || ''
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
      notTransfers: [...imp.notTransfers],
    })
    for (const it of plan.items) applyEdit(it, imp.edits[it.importKey])
    // Accounts set to "do not import" stay out of the list.
    imp.items = plan.items.filter(it => it.rows.some(r => r.walletId))
  }

  function applyEdit(it, edit) {
    if (!edit) return
    if (edit.type) {
      it.type = edit.type
      if (edit.walletId !== undefined) it.walletId = edit.walletId || ''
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

  // ── Step player (spec §4.4) ────────────────────────────────
  // While files are read the pick card becomes four steps on one track:
  // อ่านไฟล์ → จับคู่กระเป๋า → ตรวจซ้ำ → พร้อมตรวจ. The current step's bar
  // fills with real progress (file and page), the line under it says what
  // is being done, and reading can be paused between pages or cancelled.
  const STEPS = ['อ่านไฟล์', 'จับคู่กระเป๋า', 'ตรวจซ้ำ', 'พร้อมตรวจ']
  function playerState() {
    const pl = imp.player
    const n = STEPS.length - 1
    const done = pl.step >= n
    const overall = done ? 1 : (pl.step + Math.min(1, pl.p)) / n
    const title = done ? `อ่านครบ ${pl.okFiles} ไฟล์แล้ว` : `${pl.paused ? 'หยุดชั่วคราว · ' : ''}${STEPS[pl.step]} (${pl.step + 1}/${n})`
    return { pl, n, done, overall, title }
  }
  function playerHtml() {
    const { pl, n, done, overall, title } = playerState()
    const steps = STEPS.map((label, i) => {
      const state = done || i < pl.step ? 'done' : i === pl.step ? 'now' : ''
      const bar = i < n ? `<span class="stmt-step-bar"><i style="--p:${state === 'done' ? 1 : state === 'now' ? Math.min(1, pl.p).toFixed(3) : 0}"></i></span>` : ''
      return `<span class="stmt-step-dot"${state ? ` data-state="${state}"` : ''}>${MTIcons.glyph('check', 14)}</span>${bar}`
    }).join('')
    const labels = STEPS.map((label, i) => `<span${done || i <= pl.step ? ' class="is-on"' : ''}>${esc(label)}</span>`).join('')
    const actions = done
      ? `<button type="button" class="cm-btn" onclick="App._stmtContinue()">${pl.found ? `ตรวจ ${pl.found} รายการ` : 'ไปต่อ'}</button>`
      : `<div class="stmt-player-actions"><button type="button" class="cm-btn ghost" onclick="App._stmtPause()" aria-pressed="${!!pl.paused}">${pl.paused ? 'ทำต่อ' : 'หยุดชั่วคราว'}</button><button type="button" class="cm-btn ghost" onclick="App._stmtCancel()">ยกเลิก</button></div>`
    return `<div class="stmt-player">
      <div class="stmt-player-head"><b class="stmt-player-title">${esc(title)}</b><span class="stmt-player-pct cm-num">${Math.round(overall * 100)}%</span></div>
      <div class="stmt-steps" role="progressbar" aria-label="ขั้นตอนการนำเข้า" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(overall * 100)}" aria-valuetext="${esc(title)}">${steps}</div>
      <div class="stmt-step-labels" aria-hidden="true">${labels}</div>
      <p class="stmt-player-detail" role="status" aria-live="polite">${esc(pl.detail || '')}</p>
      ${actions}
    </div>`
  }
  // Repaints the player in place, so the bar can move on every page.
  function paintPlayer() {
    const card = document.querySelector('#sub-screen .stmt-pick')
    if (!card || imp?.shown !== 'pick') { if (imp) renderPick(); return }
    const { pl, done, overall, title } = playerState()
    if (done || !card.querySelector('.stmt-player') || card.querySelector('.stmt-player-actions [aria-pressed]')?.getAttribute('aria-pressed') !== String(!!pl.paused)) {
      card.innerHTML = playerHtml()
      return
    }
    card.querySelector('.stmt-player-title').textContent = title
    card.querySelector('.stmt-player-pct').textContent = `${Math.round(overall * 100)}%`
    const track = card.querySelector('.stmt-steps')
    track.setAttribute('aria-valuenow', String(Math.round(overall * 100)))
    track.setAttribute('aria-valuetext', title)
    track.querySelectorAll('.stmt-step-dot').forEach((dot, i) => {
      const state = i < pl.step ? 'done' : i === pl.step ? 'now' : ''
      if (state) dot.dataset.state = state
      else delete dot.dataset.state
    })
    track.querySelectorAll('.stmt-step-bar > i').forEach((bar, i) => bar.style.setProperty('--p', i < pl.step ? '1' : i === pl.step ? Math.min(1, pl.p).toFixed(3) : '0'))
    card.querySelectorAll('.stmt-step-labels > span').forEach((el, i) => el.classList.toggle('is-on', i <= pl.step))
    const detail = card.querySelector('.stmt-player-detail')
    if (detail.textContent !== (pl.detail || '')) detail.textContent = pl.detail || ''
  }

  function renderPick() {
    const I = window.MTIcons
    const busy = imp.reading || imp.loadingLib
    // The PDF reader loads on first use, which can take a moment on a slow
    // network: say so on the button (UX audit r257 P1-27).
    const pickLabel = imp.loadingLib
      ? 'กำลังเตรียมตัวอ่าน PDF…'
      : `${I.glyph('upload', 18)}เลือกไฟล์`
    // Files from the last pick that gave nothing, each with its reason.
    const failed = (imp.failedFiles || []).length
      ? `<div class="cm-label"><span>อ่านไม่ได้</span><span>${imp.failedFiles.length} ไฟล์</span></div>
        <div class="cm-card stmt-failed">${imp.failedFiles.map(f => {
          const [label] = FILE_STATUS[f.status] || FILE_STATUS.error
          return `<div class="cm-row stmt-file"><span class="cm-row-main"><span class="cm-row-title stmt-file-name">${esc(f.name)}</span><span class="cm-row-sub stmt-why">${esc(label)}</span></span></div>`
        }).join('')}</div>`
      : ''
    const inner = imp.player
      ? playerHtml()
      : `${I.tile('clipboard', { size: 'lg' })}
          <b>เลือกไฟล์ e-statement (PDF)</b>
          <p class="cm-caption">เลือกได้หลายไฟล์พร้อมกัน ทั้งบัญชีธนาคาร e-wallet และบัตรเครดิต ไฟล์เดือนเดียวกันช่วยให้จับคู่การโอนและการจ่ายบัตรได้</p>
          <button type="button" class="cm-btn" onclick="document.getElementById('stmt-file').click()"${busy ? ' disabled' : ''}${imp.loadingLib ? ' aria-busy="true"' : ''}>${pickLabel}</button>`
    openStep('pick', `${head('นำเข้า statement')}
      <div class="sub-scroll stmt-calm">
        <div class="cm-banner info">${I.glyph('lock', 18)}<span>แอปอ่านไฟล์ PDF ในเครื่องนี้ ไม่ส่งไฟล์หรือรหัสไปที่ไหน ทุกรายการจะให้ตรวจก่อนบันทึก</span></div>
        <div class="cm-card stmt-pick${imp.player ? ' is-playing' : ''}">
          ${inner}
        </div>
        ${imp.player ? '' : failed}
        <input type="file" id="stmt-file" accept="application/pdf,.pdf" multiple hidden onchange="App._stmtFiles(this)">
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

  function accountTitle(st, acc) {
    return `${acc.label || st.sourceLabel}${acc.last4 ? ` ···${acc.last4}` : ''}`
  }

  // One line per account: what it is, and the wallet it saves into.
  function accountRow({ st, acc }) {
    const I = window.MTIcons
    const kind = acc.kind === 'card' ? 'card' : 'deposit'
    const current = imp.mapping[acc.key] || ''
    const sub = [`${acc.rows.length} รายการ`, periodText(st, acc)].filter(Boolean).join(' · ')
    const warn = acc.check?.ok ? '' : '<span class="cm-row-sub stmt-why">ยอดรวมไม่ตรงกับ statement ตรวจรายการให้ดี</span>'
    const target = current ? esc(walletName(current)) : '<span class="stmt-why">ไม่นำเข้า</span>'
    return `<button type="button" class="cm-row stmt-acc" onclick="App._stmtPickAccountWallet(${jsArg(acc.key)})" aria-label="${esc(`${accountTitle(st, acc)} บันทึกลง ${current ? walletName(current) : 'ไม่นำเข้า'}`)}">
      ${I.tile(kind === 'card' ? 'card' : 'bank', { size: 'sm' })}
      <span class="cm-row-main"><span class="cm-row-title">${esc(accountTitle(st, acc))}</span><span class="cm-row-sub">${esc(sub)}</span>${warn}</span>
      <span class="cm-row-value meta">${target}</span>${I.glyph('chevR', 18)}
    </button>`
  }

  function itemTitle(it) {
    if (it.type === 'transfer') return `โอนไป ${walletName(it.toWalletId)}`
    if (it.type === 'cc_payment') return `จ่ายบัตร ${walletName(it.toWalletId)}`
    return it.merchant || core().merchantFrom(it.desc) || 'รายการ'
  }

  // The second line: what the row is filed as. Dates are the list's headers.
  function itemSub(it) {
    const parts = []
    if (it.type === 'expense' || it.type === 'income') {
      if (core().isCardCredit(it)) parts.push('ลดหนี้บัตร')
      else parts.push(catName(it.categoryId, it.type) || (it.type === 'income' ? 'รายรับ' : 'รายจ่าย'))
      parts.push(walletName(it.walletId))
    } else if (it.walletId) parts.push(`จาก ${walletName(it.walletId)}`)
    if (it.splitOf) parts.push(`ส่วนหนึ่งของ ${money(it.splitOf)}`)
    if (it.fx) parts.push(`${it.fx.currency} ${Number(it.fx.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}`)
    if (it.installment) parts.push(`งวด ${it.installment.n}/${it.installment.of}`)
    return parts.join(' · ')
  }

  function itemAmount(it, amount = it.amount) {
    if (it.type === 'expense') return { text: `−${money(amount)}`, tone: 'expense' }
    if (it.type === 'income') return { text: `+${money(amount)}`, tone: 'income' }
    return { text: money(amount), tone: '' }
  }

  // Why a row waits for the user, most important first. Each becomes one
  // section of the "ต้องตรวจ" tab, so rows carry no badges.
  const REASONS = [
    ['payment_source', 'เลือกบัญชีที่ใช้จ่ายบัตร', 'statement บัตรบอกแค่ว่าได้รับชำระ แตะรายการแล้วเลือกบัญชีที่จ่าย'],
    ['own_account', 'อาจเป็นการโอนระหว่างบัญชีของคุณ', 'ถ้าใช่ แตะแล้วเลือกกระเป๋าอีกฝั่ง ถ้าไม่ใช่ ติ๊กเพื่อนำเข้า'],
    ['maybe_transfer', 'อาจเป็นการโอน', 'ยอดเท่ากันและวันใกล้กัน แต่ข้อความไม่ได้บอกว่าเป็นบัญชีของคุณ ถ้าไม่ใช่ แตะแล้วเลือกแยกเป็น 2 รายการ'],
    ['duplicate', 'อาจซ้ำกับที่บันทึกไว้แล้ว', 'ติ๊กเฉพาะรายการที่ยังไม่ได้บันทึก'],
    ['installment_plan', 'งวดผ่อนที่แอปลงให้อยู่แล้ว', 'แผนผ่อนในแอปลงงวดนี้ให้แล้ว ไม่ต้องนำเข้าซ้ำ'],
    ['unsure', 'อ่านไม่ชัด', 'ตรวจยอดกับ statement ก่อนติ๊ก'],
    ['no_wallet', 'ยังไม่ได้เลือกกระเป๋า', 'เลือกกระเป๋าในหน้าบัญชีก่อน'],
    ['imported', 'นำเข้าไปแล้ว', ''],
  ]
  function reasonOf(it) {
    return REASONS.find(([flag]) => it.flags.includes(flag))?.[0] || ''
  }
  function needsReview(it) {
    return !!reasonOf(it)
  }

  // Rows that differ only by date (a daily test transfer, a monthly fee) are
  // shown once with a count; the user can still open them one by one.
  const repeatKey = it => [it.type, it.walletId, it.toWalletId, round2(it.amount), itemTitle(it), reasonOf(it)].join('|')
  function groupRepeats(items) {
    const byKey = new Map()
    for (const it of items) byKey.set(repeatKey(it), [...(byKey.get(repeatKey(it)) || []), it])
    const out = []
    const placed = new Set()
    for (const it of items) {
      const key = repeatKey(it)
      const members = byKey.get(key)
      if (members.length >= 3 && !imp.expanded.has(key)) {
        if (!placed.has(key)) { placed.add(key); out.push({ group: true, key, items: members }) }
      } else out.push(it)
    }
    return out
  }

  function itemRow(it) {
    const amt = itemAmount(it)
    const title = itemTitle(it)
    const needsPick = it.type === 'cc_payment' && !it.walletId
    const sub = needsPick ? '<span class="cm-row-sub stmt-why">ยังไม่ได้เลือกบัญชีที่จ่าย</span>' : `<span class="cm-row-sub">${esc(itemSub(it))}</span>`
    return `<div class="cm-row stmt-row${it.selected ? '' : ' is-off'}">
      <input type="checkbox" class="stmt-check"${it.selected ? ' checked' : ''} aria-label="${esc(`นำเข้า ${title} ${amt.text}`)}" onchange="App._stmtToggle(${jsArg(it.id)}, this.checked)">
      <button type="button" class="stmt-row-btn" onclick="App._stmtEdit(${jsArg(it.id)})" aria-label="${esc(`แก้ไข ${title}`)}">
        <span class="cm-row-main"><span class="cm-row-title">${esc(title)}</span>${sub}</span>
        <span class="cm-row-value cm-num ${amt.tone}">${esc(amt.text)}</span>
      </button>
    </div>`
  }

  function groupRow(g) {
    const first = g.items[0]
    const on = g.items.filter(it => it.selected).length
    const total = round2(g.items.reduce((t, it) => t + it.amount, 0))
    const amt = itemAmount(first, total)
    const title = itemTitle(first)
    const dates = `${shortDate(g.items[0].date)} – ${shortDate(g.items[g.items.length - 1].date)}`
    return `<div class="cm-row stmt-row${on ? '' : ' is-off'}">
      <input type="checkbox" class="stmt-check"${on === g.items.length ? ' checked' : ''}${on && on < g.items.length ? ' data-mixed="1"' : ''} aria-label="${esc(`นำเข้าทั้ง ${g.items.length} รายการ ${title}`)}" onchange="App._stmtToggleGroup(${jsArg(g.key)}, this.checked)">
      <button type="button" class="stmt-row-btn" onclick="App._stmtEditGroup(${jsArg(g.key)})" aria-label="${esc(`${title} ${g.items.length} รายการ`)}">
        <span class="cm-row-main"><span class="cm-row-title">${esc(title)}</span><span class="cm-row-sub">${esc(`${g.items.length} รายการ · ${dates} · ${money(first.amount)} ต่อครั้ง`)}</span></span>
        <span class="cm-row-value cm-num ${amt.tone}">${esc(amt.text)}</span>
      </button>
    </div>`
  }

  const rowHtml = r => (r.group ? groupRow(r) : itemRow(r))

  function dayLabel(iso) {
    const d = new Date(`${iso}T00:00:00`)
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' })
  }

  // ต้องตรวจ: one section per reason. ทั้งหมด: one section per day.
  function listHtml(items) {
    const sections = []
    if (imp.filter === 'review') {
      for (const [flag, label, help] of REASONS) {
        const rows = items.filter(it => reasonOf(it) === flag)
        if (!rows.length) continue
        sections.push(`<div class="cm-label"><span>${esc(label)}</span><span>${rows.length}</span></div>${help ? `<p class="cm-caption stmt-help">${esc(help)}</p>` : ''}<div class="cm-card stmt-list">${groupRepeats(rows).map(rowHtml).join('')}</div>`)
      }
      return sections.join('')
    }
    let count = 0
    const days = new Map()
    for (const r of groupRepeats(items)) {
      const date = r.group ? r.items[0].date : r.date
      days.set(date, [...(days.get(date) || []), r])
    }
    // Long statements show LIST_LIMIT rows at a time. Rows not shown yet are
    // still imported, so the note says how many and "แสดงเพิ่ม" opens them
    // (UX audit r257 P1-27).
    const limit = imp.listLimit || LIST_LIMIT
    for (const [date, rows] of days) {
      if (count >= limit) break
      count += rows.length
      sections.push(`<div class="cm-label"><span>${esc(dayLabel(date))}</span></div><div class="cm-card stmt-list">${rows.map(rowHtml).join('')}</div>`)
    }
    const total = [...days.values()].reduce((sum, rows) => sum + rows.length, 0)
    const hidden = total - count
    return sections.join('') + (hidden > 0
      ? `<div class="stmt-more"><p class="cm-caption">ยังไม่แสดงอีก ${hidden} รายการ รายการที่เลือกไว้จะนำเข้าด้วย</p><button type="button" class="cm-btn ghost" onclick="App._stmtShowMore()">แสดงเพิ่ม</button></div>`
      : '')
  }

  function totals(items) {
    let out = 0
    let inn = 0
    let moves = 0
    let credits = 0
    for (const it of items) {
      if (it.type === 'expense') out += Number(it.amount || 0)
      else if (core().isCardCredit(it)) credits += Number(it.amount || 0)
      else if (it.type === 'income') inn += Number(it.amount || 0)
      else moves++
    }
    return { out: round2(out), inn: round2(inn), credits: round2(credits), moves }
  }

  function toggleRow(id, label, sub, on, handler) {
    return `<div class="cm-row stmt-opt">
      <span class="cm-row-main"><span class="cm-row-title" id="${id}-label">${esc(label)}</span><span class="cm-row-sub">${esc(sub)}</span></span>
      <button type="button" class="cm-toggle${on ? ' on' : ''}" role="switch" aria-checked="${on}" aria-labelledby="${id}-label" onclick="App.${handler}()"></button>
    </div>`
  }

  // A re-render of the same step keeps its place and does not slide in again.
  function openStep(step, html) {
    const same = imp.shown === step
    const scroll = same ? document.querySelector('#sub-screen .sub-scroll')?.scrollTop || 0 : 0
    imp.shown = step
    App.openSubScreen(html, { animate: !same })
    const el = document.querySelector('#sub-screen .sub-scroll')
    if (el && scroll) el.scrollTop = scroll
  }

  function renderAccounts() {
    const accs = accounts()
    const skipped = imp.files.filter(f => f.status !== 'ok')
    const unmapped = accs.filter(({ acc }) => !imp.mapping[acc.key]).length
    const fileRows = skipped.map(f => {
      const [label] = FILE_STATUS[f.status] || FILE_STATUS.error
      return `<div class="cm-row stmt-file"><span class="cm-row-main"><span class="cm-row-title stmt-file-name">${esc(f.name)}</span><span class="cm-row-sub">${esc(label)}</span></span></div>`
    }).join('')
    openStep('accounts', `${head('บัญชีในไฟล์')}
      <div class="sub-scroll stmt-calm">
        <p class="cm-caption stmt-help">แตะบัญชีเพื่อเลือกกระเป๋าที่จะบันทึกลง แอปจำไว้ให้ครั้งหน้า${unmapped ? ` · ยังไม่ได้เลือก ${unmapped} บัญชี` : ''}</p>
        <div class="cm-card stmt-accs">${accs.map(accountRow).join('')}</div>
        ${fileRows ? `<div class="cm-label"><span>ไฟล์ที่ไม่ได้อ่าน</span><span>${skipped.length}</span></div><div class="cm-card stmt-files">${fileRows}</div>` : ''}
        <button type="button" class="cm-btn ghost stmt-more-files" onclick="App._stmtAddFiles()">${MTIcons.glyph('plus', 18)}เพิ่มไฟล์</button>
        <input type="file" id="stmt-file" accept="application/pdf,.pdf" multiple hidden onchange="App._stmtFiles(this)">
        <div class="stmt-foot"><button type="button" class="cm-btn" onclick="App._stmtShowItems()">ตรวจรายการ</button></div>
      </div>`)
  }

  function renderReview() {
    const I = window.MTIcons
    const accs = accounts()
    const items = imp.items || []
    const selected = selectedItems()
    const review = items.filter(needsReview)
    const t = totals(selected)
    const mapped = accs.filter(({ acc }) => imp.mapping[acc.key]).length
    const skipped = imp.files.filter(f => f.status !== 'ok').length
    const accSub = [`บันทึกลงกระเป๋า ${mapped}/${accs.length}`, skipped ? `ข้าม ${skipped} ไฟล์` : ''].filter(Boolean).join(' · ')
    const seg = [['review', 'ต้องตรวจ', review.length], ['all', 'ทั้งหมด', items.length]]
      .map(([key, label, n]) => `<button type="button" aria-pressed="${imp.filter === key}" onclick="App._stmtFilter('${key}')">${label} ${n}</button>`).join('')
    // Accounts whose rows do not add up to the statement's own totals: say so
    // here too, not only on the accounts screen (UX audit r257 P1-27).
    const offAccs = accs.filter(({ acc }) => imp.mapping[acc.key] && acc.check && !acc.check.ok)
    const offNote = offAccs.length
      ? `<div class="cm-banner stmt-off" role="note">${I.glyph('warn', 18)}<span>${esc(offAccs.length === 1 ? `ยอดรวมของ ${accountTitle(offAccs[0].st, offAccs[0].acc)} ไม่ตรงกับ statement อาจอ่านบางรายการไม่ครบ ตรวจก่อนนำเข้า` : `ยอดรวมของ ${offAccs.length} บัญชีไม่ตรงกับ statement อาจอ่านบางรายการไม่ครบ ตรวจก่อนนำเข้า`)}</span></div>`
      : ''
    const shown = imp.filter === 'review' ? review : items
    const list = shown.length
      ? listHtml(shown)
      : `<div class="cm-empty">${I.tile('review', { size: 'lg' })}<b>${imp.filter === 'review' ? 'ไม่มีรายการที่ต้องตรวจ' : 'ไม่มีรายการ'}</b>${imp.filter === 'review' ? '<p>รายการที่เหลือพร้อมนำเข้าแล้ว</p>' : ''}</div>`
    openStep('review', `${head('ตรวจรายการก่อนนำเข้า')}
      <div class="sub-scroll stmt-calm">
        <section class="cm-card stmt-summary" aria-label="สรุป">
          <span class="cm-caption">พร้อมนำเข้า</span>
          <div class="cm-hero md">${selected.length} รายการ</div>
          <span class="cm-caption stmt-sum-line">รายจ่าย <b class="cm-num">${esc(money(t.out))}</b> · รายรับ <b class="cm-num">${esc(money(t.inn))}</b>${t.moves ? ` · โอน/จ่ายบัตร ${t.moves}` : ''}</span>
        </section>
        <div class="cm-card stmt-acc-link">
          <button type="button" class="cm-row" onclick="App._stmtShowAccounts()">
            ${I.tile('bank', { size: 'sm' })}
            <span class="cm-row-main"><span class="cm-row-title">${accs.length} บัญชีจากไฟล์</span><span class="cm-row-sub${mapped < accs.length ? ' stmt-why' : ''}">${esc(accSub)}</span></span>
            ${I.glyph('chevR', 18)}
          </button>
        </div>
        ${offNote}
        <div class="cm-seg stmt-seg" role="group" aria-label="ตัวกรองรายการ">${seg}</div>
        ${list}
        <div class="stmt-foot">
          <button type="button" class="cm-btn" id="stmt-save" onclick="App._stmtConfirm()"${selected.length ? '' : ' disabled'}>${selected.length ? `นำเข้า ${selected.length} รายการ` : 'เลือกอย่างน้อย 1 รายการ'}</button>
        </div>
      </div>`)
    document.querySelectorAll('#sub-screen .stmt-check[data-mixed]').forEach(el => { el.indeterminate = true })
  }

  function render() {
    if (!imp) return
    if (imp.step === 'accounts') renderAccounts()
    else if (imp.step === 'review') renderReview()
    else renderPick()
  }

  // The last step: what will be saved, and how balances are kept right.
  function renderConfirm() {
    const selected = selectedItems()
    if (!selected.length) return
    const t = totals(selected)
    const targets = closingTargets()
    const later = laterAdjustmentCount(selected)
    const left = (imp.items || []).length - selected.length
    const line = (label, value, tone = '') => `<div class="cm-row stmt-sum-row"><span class="cm-row-main"><span class="cm-row-title">${esc(label)}</span></span><span class="cm-row-value cm-num ${tone}">${esc(value)}</span></div>`
    const options = [
      targets.length ? toggleRow('stmt-opt-closing', 'ปรับยอดให้ตรง statement', `${targets.length} กระเป๋า ส่วนต่างเป็นการปรับยอด ณ วันปิด statement ไม่นับเป็นรายรับรายจ่าย`, imp.options.closing, '_stmtToggleClosing') : '',
      later ? toggleRow('stmt-opt-keep', 'คงยอดที่เคยปรับไว้', 'ยอดวันนี้ไม่เปลี่ยนเพราะรายการย้อนหลัง', imp.options.keep, '_stmtToggleKeep') : '',
    ].filter(Boolean).join('')
    App.openDynamicSheet('stmt-confirm-sheet', `นำเข้า ${selected.length} รายการ`, `<div class="stmt-confirm">
      <div class="cm-card stmt-sum">${line('รายจ่าย', `−${money(t.out)}`, 'expense')}${line('รายรับ', `+${money(t.inn)}`, 'income')}${t.credits ? line('ลดหนี้บัตร (ไม่นับเป็นรายรับ)', money(t.credits)) : ''}${t.moves ? line('โอนและจ่ายบัตร', `${t.moves} รายการ`) : ''}${left ? line('ไม่นำเข้า', `${left} รายการ`, 'meta') : ''}</div>
      ${options ? `<div class="cm-card stmt-opts">${options}</div>` : ''}
      <button type="button" class="cm-btn" onclick="App._stmtSave()">นำเข้า</button>
      <p class="cm-caption stmt-help">บันทึกแล้วกดเลิกทำได้</p>
    </div>`)
  }

  // ── Actions ────────────────────────────────────────────────
  App._openStatementImport = function () {
    if (!core() || !window.MTLedger) { toast('เปิดหน้านำเข้าไม่ได้ ลองรีโหลดแอป', 'error'); return }
    imp = { step: 'pick', files: [], mapping: {}, edits: {}, hints: {}, notTransfers: new Set(), items: [], filter: 'review', options: { closing: true, keep: true }, reading: null, expanded: new Set() }
    renderPick()
  }

  App._stmtAddFiles = function () {
    document.getElementById('stmt-file')?.click()
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const CANCELLED = { cancelled: true }
  // The matching and duplicate steps take a moment of real work; each stays
  // on screen long enough to be read (less under reduced motion).
  const dwell = () => sleep(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 120 : 420)

  App._stmtFiles = async function (input) {
    const picked = [...(input?.files || [])].filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')
    if (input) input.value = ''
    if (!imp || imp.reading || imp.loadingLib) return
    if (!picked.length) { toast('เลือกไฟล์ PDF', 'info'); return }
    imp.failedFiles = []
    let lib
    const loadingRun = imp
    imp.loadingLib = true
    if (imp.step === 'pick') renderPick()
    try { lib = await loadPdfjs() } catch (error) {
      console.warn('[Money Tracker] pdf.js failed to load', error)
      toast('โหลดตัวอ่าน PDF ไม่ได้ ต่ออินเทอร์เน็ตแล้วลองใหม่', 'error')
      return
    } finally {
      loadingRun.loadingLib = false
      if (imp === loadingRun && imp.step === 'pick' && !imp.reading) renderPick()
    }
    if (imp !== loadingRun) return
    const C = core()
    const known = new Set(imp.files.map(f => `${f.name}|${f.size}`))
    const fresh = picked.filter(f => !known.has(`${f.name}|${f.size}`))
    if (!fresh.length) { toast('เลือกไฟล์นี้ไปแล้ว', 'info'); return }
    const before = { files: imp.files.slice(), mapping: { ...imp.mapping }, step: imp.step }
    const run = imp
    imp.reading = { total: fresh.length }
    imp.player = { step: 0, p: 0, paused: false, cancel: false, detail: '', okFiles: 0, found: 0, dups: 0 }
    imp.step = 'pick'
    renderPick()
    const pl = imp.player
    // Waits while paused; stops the run when cancelled.
    const gate = async () => {
      while (pl.paused && !pl.cancel) await sleep(120)
      if (pl.cancel || imp !== run) throw CANCELLED
    }
    try {
      for (let i = 0; i < fresh.length; i++) {
        const file = fresh[i]
        let result
        try {
          result = await readStatement(lib, file, async (page, pages) => {
            await gate()
            pl.p = (i + (page - 1) / pages) / fresh.length
            pl.detail = `กำลังอ่าน ${file.name} · หน้า ${page}/${pages}${fresh.length > 1 ? ` · ไฟล์ ${i + 1}/${fresh.length}` : ''}`
            paintPlayer()
          })
        } catch (error) {
          if (error === CANCELLED) throw error
          console.warn('[Money Tracker] statement read failed', error)
          result = { name: file.name, status: 'error' }
        }
        await gate()
        result.size = file.size
        // The same statement saved twice under another name is read once.
        if (result.status === 'ok') {
          result.signature = statementSignature(result.statement)
          if (imp.files.some(f => f.signature === result.signature)) result.status = 'same'
        }
        imp.files.push(result)
        pl.p = (i + 1) / fresh.length
        paintPlayer()
      }
      pl.okFiles = imp.files.filter(f => f.status === 'ok').length
      if (!pl.okFiles) {
        const locked = imp.files.every(f => f.status === 'locked')
        // Keep why each file failed on the pick screen (UX audit r257 P1-27).
        imp.failedFiles = imp.files.map(f => ({ name: f.name, status: f.status }))
        imp.files = []
        imp.reading = null
        imp.player = null
        renderPick()
        toast(locked ? 'ยังไม่ได้เปิดไฟล์ที่ล็อกรหัส' : 'ยังอ่านรายการจากไฟล์นี้ไม่ได้', 'info')
        return
      }

      // 2. จับคู่กระเป๋า: each new account gets its remembered or best wallet.
      Object.assign(pl, { step: 1, p: 0, detail: 'จับคู่บัญชีในไฟล์กับกระเป๋าของคุณ' })
      paintPlayer()
      const saved = savedMap()
      const pairs = []
      for (const f of imp.files) {
        if (f.status !== 'ok') continue
        for (const acc of f.statement.accounts) {
          if (imp.mapping[acc.key] === undefined) {
            const kind = acc.kind === 'card' ? 'card' : 'deposit'
            const remembered = saved[acc.key] && walletsFor(kind).some(w => w.id === saved[acc.key]) ? { [acc.key]: saved[acc.key] } : {}
            imp.mapping[acc.key] = C.suggestWallet(acc, walletsFor(kind), remembered) || ''
          }
          const w = walletById(imp.mapping[acc.key])
          pairs.push(`${accountTitle(f.statement, acc)} → ${w ? w.name : 'ยังไม่ได้เลือก'}`)
        }
      }
      pl.p = 1
      pl.detail = pairs.slice(0, 3).join(' · ') + (pairs.length > 3 ? ` · อีก ${pairs.length - 3} บัญชี` : '')
      paintPlayer()
      await dwell()
      await gate()

      // 3. ตรวจซ้ำ: category guesses come from the capture group (MTQuickCapture).
      Object.assign(pl, { step: 2, p: 0, detail: 'เทียบกับรายการที่มีอยู่' })
      paintPlayer()
      await window.MTFeatureLoader?.load?.('capture', { render: false }).catch(() => false)
      await gate()
      rebuild()
      pl.found = imp.items.length
      pl.dups = imp.items.filter(it => it.flags.includes('duplicate')).length
      pl.p = 1
      pl.detail = `เทียบกับรายการที่มีอยู่ · พบที่อาจซ้ำ ${pl.dups} รายการ`
      paintPlayer()
      await dwell()
      await gate()
    } catch (error) {
      if (error !== CANCELLED) throw error
      if (imp !== run) return
      // Cancel puts the import back as it was before these files.
      Object.assign(imp, { files: before.files, mapping: before.mapping, reading: null, player: null })
      if (imp.files.some(f => f.status === 'ok')) { rebuild(); imp.step = before.step === 'pick' ? 'review' : before.step; render() }
      else { imp.step = 'pick'; renderPick() }
      toast('ยกเลิกการอ่านไฟล์แล้ว', 'info')
      return
    }

    // 4. พร้อมตรวจ: nothing is saved yet; the button opens the review.
    imp.reading = null
    if (!imp.items.some(needsReview)) imp.filter = 'all'
    Object.assign(pl, { step: 3, p: 1, detail: `พบ ${pl.found} รายการ${pl.dups ? ` · อาจซ้ำ ${pl.dups} รายการ` : ''} (ยังไม่ได้บันทึก จะให้ตรวจก่อน)` })
    paintPlayer()
    document.querySelector('#sub-screen .stmt-pick .cm-btn')?.focus?.({ preventScroll: true })
  }

  App._stmtPause = function () {
    const pl = imp?.player
    if (!pl || !imp.reading) return
    pl.paused = !pl.paused
    paintPlayer()
  }
  App._stmtCancel = function () {
    const pl = imp?.player
    if (!pl || !imp.reading) return
    pl.cancel = true
    pl.paused = false
  }
  App._stmtContinue = function () {
    if (!imp || imp.reading) return
    imp.player = null
    imp.step = accounts().some(({ acc }) => !imp.mapping[acc.key]) ? 'accounts' : 'review'
    render()
  }

  App._stmtShowAccounts = function () { if (imp) { imp.step = 'accounts'; render() } }
  App._stmtShowItems = function () { if (imp) { imp.step = 'review'; render() } }

  App._stmtPickAccountWallet = function (key) {
    const found = imp && accounts().find(({ acc }) => acc.key === key)
    if (!found) return
    const { st, acc } = found
    const current = imp.mapping[key] || ''
    const choose = walletId => { imp.mapping[key] = walletId; rebuild(); render() }
    const wallets = walletsFor(acc.kind === 'card' ? 'card' : 'deposit')
    App.openActionSheet({
      title: accountTitle(st, acc),
      sub: wallets.length ? 'บันทึกลงกระเป๋าไหน' : (acc.kind === 'card' ? 'ยังไม่มีบัตรเครดิตในแอป เพิ่มบัตรก่อนแล้วเลือกไฟล์ใหม่' : 'ยังไม่มีบัญชีในแอป เพิ่มกระเป๋าก่อนแล้วเลือกไฟล์ใหม่'),
      actions: [
        ...wallets.map(w => ({ label: w.name || '', tone: w.id === current ? 'ghost is-current' : 'ghost', run: () => choose(w.id) })),
        { label: 'ไม่นำเข้าบัญชีนี้', tone: current ? 'text danger' : 'ghost is-current', run: () => choose('') },
      ],
    })
  }

  App._stmtShowMore = function () {
    if (!imp) return
    const el = document.querySelector('#sub-screen .sub-scroll')
    const scroll = el?.scrollTop || 0
    imp.listLimit = (imp.listLimit || LIST_LIMIT) + LIST_LIMIT
    renderReview()
    const next = document.querySelector('#sub-screen .sub-scroll')
    if (next) next.scrollTop = scroll
  }

  App._stmtFilter = function (key) {
    if (!imp) return
    imp.filter = key
    render()
  }

  App._stmtToggleClosing = function () { if (imp) { imp.options.closing = !imp.options.closing; renderConfirm() } }
  App._stmtToggleKeep = function () { if (imp) { imp.options.keep = !imp.options.keep; renderConfirm() } }
  App._stmtConfirm = function () { if (imp) renderConfirm() }

  function groupItems(key) {
    return (imp?.items || []).filter(it => repeatKey(it) === key)
  }

  App._stmtToggleGroup = function (key, on) {
    const items = groupItems(key)
    if (!items.length) return
    if (on && !items.every(it => core().isSelectable(it))) { render(); App._stmtEditGroup(key); return }
    items.forEach(it => { it.selected = !!on; editOf(it).selected = !!on })
    render()
  }

  App._stmtEditGroup = function (key) {
    const items = groupItems(key)
    if (!items.length) return
    const first = items[0]
    const actions = [
      { label: `นำเข้าทั้ง ${items.length} รายการ`, icon: 'check', run: () => App._stmtToggleGroup(key, true) },
      { label: 'ไม่นำเข้า', icon: 'x', run: () => App._stmtToggleGroup(key, false) },
    ]
    // A transfer naming one account: linking it converts every row at once.
    if (core().accountRef(first.desc) && first.rows.length === 1 && first.rows[0].accountKind !== 'card' && (first.type === 'expense' || first.type === 'income')) {
      const out = first.rows[0].flow < 0
      actions.push({ label: out ? 'เป็นการโอนไปกระเป๋าของฉัน' : 'เป็นการโอนจากกระเป๋าของฉัน', icon: 'swap', run: () => App._stmtPickWallet(first.id, out ? 'to' : 'from') })
    }
    actions.push({ label: 'ดูทีละรายการ', icon: 'list', run: () => { imp.expanded.add(key); render() } })
    App.openActionSheet({ title: itemTitle(first), sub: `${items.length} รายการ · ${money(first.amount)} ต่อครั้ง · ${String(first.desc || '').slice(0, 60)}`, actions })
  }

  App._stmtToggle = function (id, on) {
    const it = imp?.items.find(x => x.id === id)
    if (!it) return
    if (on && !core().isSelectable(it)) {
      render()
      toast(it.type === 'cc_payment' ? 'เลือกบัญชีที่ใช้จ่ายก่อน' : 'เลือกกระเป๋าของบัญชีนี้ก่อน', 'info')
      if (it.type === 'cc_payment') App._stmtPickWallet(id, 'from')
      return
    }
    it.selected = !!on
    editOf(it).selected = !!on
    render()
  }

  App._stmtEdit = function (id) {
    const it = imp?.items.find(x => x.id === id)
    if (!it) return
    const single = it.rows.length === 1
    const out = it.rows[0]?.flow < 0
    const onCard = it.rows[0]?.accountKind === 'card'
    const actions = [it.selected
      ? { label: 'ไม่นำเข้ารายการนี้', icon: 'x', run: () => App._stmtToggle(id, false) }
      : { label: 'นำเข้ารายการนี้', icon: 'check', run: () => App._stmtToggle(id, true) }]
    if (it.type === 'expense' || it.type === 'income') {
      if (!core().isCardCredit(it)) actions.push({ label: 'เปลี่ยนหมวด', icon: 'edit', run: () => App._stmtPickCategory(id) })
      if (single && (!onCard || (it.flags || []).includes('unsure'))) {
        actions.push({ label: it.type === 'income' ? 'เปลี่ยนเป็นรายจ่าย' : 'เปลี่ยนเป็นรายรับ', icon: 'swap', run: () => App._stmtFlipType(id) })
      }
      if (single && !onCard) actions.push({ label: out ? 'เป็นการโอนไปกระเป๋าของฉัน' : 'เป็นการโอนจากกระเป๋าของฉัน', icon: 'swap', run: () => App._stmtPickWallet(id, out ? 'to' : 'from') })
    }
    if (it.type === 'transfer' && !single) actions.push({ label: 'ไม่ใช่การโอน แยกเป็น 2 รายการ', icon: 'list', run: () => App._stmtSplitPair(id) })
    if (it.type === 'cc_payment' && single && onCard) actions.push({ label: 'เลือกบัญชีที่ใช้จ่าย', icon: 'wallet', run: () => App._stmtPickWallet(id, 'from') })
    if ((it.type === 'transfer' || it.type === 'cc_payment') && single && !onCard) {
      actions.push({ label: 'เปลี่ยนกระเป๋าอีกฝั่ง', icon: 'swap', run: () => App._stmtPickWallet(id, out ? 'to' : 'from') })
    }
    if (single && it.type !== (out ? 'expense' : 'income') && !(onCard && it.type === 'expense') && !(it.flags || []).includes('unsure')) {
      actions.push({ label: out ? 'เป็นรายจ่ายธรรมดา' : 'เป็นรายรับธรรมดา', icon: 'list', run: () => App._stmtSetPlain(id) })
    }
    App.openActionSheet({ title: itemTitle(it), sub: [shortDate(it.date), money(it.amount), String(it.desc || '').replace(/\s+/g, ' ').slice(0, 70)].join(' · '), actions })
  }

  App._stmtFlipType = function (id) {
    const it = imp?.items.find(x => x.id === id)
    if (!it) return
    const nextType = it.type === 'income' ? 'expense' : 'income'
    const nextCat = inferCategory(it.merchant || it.desc, nextType) || ''
    Object.assign(editOf(it), { type: nextType, categoryId: nextCat, walletId: it.rows?.[0]?.walletId || it.walletId || '', toWalletId: '' })
    it.type = nextType
    it.categoryId = nextCat
    rebuild()
    render()
  }

  App._stmtPickCategory = function (id) {
    const it = imp?.items.find(x => x.id === id)
    if (!it) return
    const list = (S.categories?.[it.type === 'income' ? 'income' : 'expense'] || []).filter(c => c && !c.archived)
    App.openActionSheet({
      title: 'เลือกหมวด',
      sub: itemTitle(it),
      actions: list.map(c => ({ label: c.label || c.name || c.id, tone: c.id === it.categoryId ? 'ghost is-current' : 'ghost', run: () => {
        editOf(it).categoryId = c.id
        it.categoryId = c.id
        render()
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
        render()
      } })),
    })
  }

  // Two rows paired by amount that are not one move: back to one row each.
  App._stmtSplitPair = function (id) {
    const it = imp?.items.find(x => x.id === id)
    if (!it || it.rows.length !== 2) return
    delete imp.edits[it.importKey]
    imp.notTransfers.add(it.rows[0].importKey)
    rebuild()
    render()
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
    render()
  }

  App._stmtBack = async function () {
    if (imp?.reading) { App._stmtCancel(); return }
    if (imp?.step === 'accounts' && (imp.items || []).length && !imp?.player) { imp.step = 'review'; render(); return }
    if (imp?.player || (imp?.step === 'review' && (imp.items || []).length) || (imp?.step === 'accounts' && (imp.files || []).length)) {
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
    App.closeDynamicSheet('stmt-confirm-sheet')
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
    // Rows left out because they look like ones already saved; after the
    // save a toast offers to check them one by one (App.openStmtDuplicates).
    const dupLeft = (imp.items || []).filter(it => it.flags.includes('duplicate') && !it.selected && C.isSelectable(it))
      .map(it => JSON.parse(JSON.stringify(it)))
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
        window.MTSound?.play('till')
        App._withUndo(`นำเข้า ${txs.length} รายการแล้ว${adjusted}`, () => {
          S.transactions = (S.transactions || []).filter(t => !ids.has(t.id))
          if (R) R.revert(S.wallets, closing)
          C.revertKeep(S.wallets, keepChanges)
          recalc()
          App.render()
          // Undoing the import also drops the duplicate check that came with it.
          if (dupReview?.ids === ids) { dupReview.toast?.dismiss?.(); dupReview = null; if (document.querySelector('#sub-screen .stmt-dups')) App.closeSubScreen() }
        }, () => {})
        if (dupLeft.length) offerDuplicates(dupLeft, keep, ids)
      },
    })
    if (!committed) toast('บันทึกไม่สำเร็จ ข้อมูลยังเหมือนเดิม', 'error')
  }

  // ── อาจซ้ำ: rows held back as duplicates (spec §4.4) ──────────
  // Each card puts the statement row over the one already in the app;
  // "ซ้ำจริง · ข้าม" keeps the app's row, "ไม่ซ้ำ · นำเข้า" saves the
  // statement row through the same commit as the import. Both can be undone.
  let dupReview = null

  function offerDuplicates(items, keep, ids) {
    dupReview = { items, keep, ids, res: {}, toast: null }
    const sub = items.slice(0, 2).map(it => `${itemTitle(it)} ${money(it.amount)}`).join(' · ') + (items.length > 2 ? ` · อีก ${items.length - 2}` : '')
    dupReview.toast = window.MTToast?.show(`ข้าม ${items.length} รายการที่อาจซ้ำ`, {
      type: 'warn', sub, force: true, life: Infinity,
      action: { label: 'ตรวจ', run: () => App.openStmtDuplicates() },
    }) || null
  }

  function existingTx(it) {
    return (S.transactions || []).find(t => t.id === it.duplicateOf) || null
  }
  function txHow(tx) {
    if (tx.importKey || (Array.isArray(tx.importKeys) && tx.importKeys.length)) return 'นำเข้าจาก statement'
    if (tx.recurringId) return 'รายการประจำ'
    return 'บันทึกเอง'
  }
  function txTitle(tx) {
    if (tx.type === 'transfer') return `โอนไป ${walletName(tx.toWalletId)}`
    if (tx.type === 'cc_payment') return `จ่ายบัตร ${walletName(tx.toWalletId)}`
    return tx.merchant || tx.note || catName(tx.categoryId, tx.type) || 'รายการ'
  }

  function dupCard(it, i) {
    const r = dupReview.res[i]
    const a = itemAmount(it)
    const old = existingTx(it)
    const oldAmt = old ? itemAmount(old, Number(old.amount) || 0) : null
    const foot = r
      ? `<div class="stmt-dup-done"><span>${r.kind === 'add' ? 'นำเข้าแล้ว · มี 2 รายการ' : 'ข้ามแล้ว · เก็บรายการเดิมไว้'}</span><button type="button" class="cm-btn ghost sm" onclick="App._stmtDupUndo(${i})">เลิกทำ</button></div>`
      : `<div class="stmt-dup-actions"><button type="button" class="cm-btn ghost" onclick="App._stmtDupSkip(${i})">ซ้ำจริง · ข้าม</button><button type="button" class="cm-btn" onclick="App._stmtDupAdd(${i})">ไม่ซ้ำ · นำเข้า</button></div>`
    return `<section class="cm-card stmt-dup${r ? ' is-done' : ''}" aria-label="${esc(`${itemTitle(it)} ${shortDate(it.date)}`)}">
      <div class="stmt-dup-row"><span class="cm-row-main"><span class="stmt-dup-from">จาก statement</span><span class="cm-row-title">${esc(itemTitle(it))} · ${esc(shortDate(it.date))}</span><span class="cm-row-sub">${esc(itemSub(it))}</span></span><b class="cm-num ${a.tone}">${esc(a.text)}</b></div>
      <div class="stmt-dup-row"><span class="cm-row-main"><span class="stmt-dup-from">มีอยู่แล้วในแอป</span>${old
        ? `<span class="cm-row-title">${esc(txTitle(old))} · ${esc(shortDate(String(old.date).slice(0, 10)))}</span><span class="cm-row-sub">${esc(txHow(old))} · ${esc(walletName(old.walletId))}</span>`
        : '<span class="cm-row-title">รายการเดิมถูกลบไปแล้ว</span>'}</span>${oldAmt ? `<b class="cm-num ${oldAmt.tone}">${esc(oldAmt.text)}</b>` : ''}</div>
      ${foot}
    </section>`
  }

  function renderDuplicates(animate) {
    if (!dupReview) return
    const prevScroll = !animate ? (document.querySelector('#sub-screen .sub-scroll')?.scrollTop || 0) : 0
    const left = dupReview.items.filter((_, i) => !dupReview.res[i]).length
    App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${MTIcons.glyph('chevL', 22)}</button><h2>อาจซ้ำ</h2></div>
      <div class="sub-scroll stmt-calm stmt-dups">
        <p class="cm-caption stmt-help" role="status" aria-live="polite">${left ? `ยังไม่ได้นำเข้า ${left} รายการ เพราะคล้ายกับที่บันทึกไว้แล้ว เลือกทีละรายการ` : 'ตรวจครบแล้ว'}</p>
        ${dupReview.items.map(dupCard).join('')}
        ${left ? '' : '<div class="stmt-foot"><button type="button" class="cm-btn" onclick="App.closeSubScreen()">เสร็จ</button></div>'}
      </div>`, { animate })
    if (prevScroll > 0) {
      const next = document.querySelector('#sub-screen .sub-scroll')
      if (next) next.scrollTop = prevScroll
    }
  }

  App.openStmtDuplicates = function () {
    if (!dupReview) { toast('ไม่มีรายการที่ต้องตรวจแล้ว', 'info'); return }
    dupReview.toast?.dismiss?.()
    renderDuplicates(true)
  }

  App._stmtDupSkip = function (i) {
    if (!dupReview?.items[i] || dupReview.res[i]) return
    dupReview.res[i] = { kind: 'skip' }
    renderDuplicates(false)
  }

  App._stmtDupAdd = function (i) {
    const it = dupReview?.items[i]
    if (!it || dupReview.res[i]) return
    const C = core()
    const [tx] = buildTransactions([it])
    const keep = dupReview.keep
    let keepChanges = []
    const recalc = () => App.recalculateWalletBalances?.({ save: false, recordSnapshot: false })
    const committed = commitMutation({
      mutate: () => {
        S.transactions = S.transactions || []
        S.transactions.unshift(tx)
        if (keep) {
          keepChanges = C.keepAdjustments({ wallets: S.wallets, deltas: C.walletDeltas([tx]) })
          C.applyKeep(S.wallets, keepChanges)
        }
        recalc()
      },
      rollback: () => {
        S.transactions = (S.transactions || []).filter(t => t.id !== tx.id)
        C.revertKeep(S.wallets, keepChanges)
        recalc()
      },
      onSuccess: () => {
        dupReview.res[i] = { kind: 'add', id: tx.id, keepChanges }
        App.render()
        renderDuplicates(false)
      },
    })
    if (!committed) toast('บันทึกไม่สำเร็จ ข้อมูลยังเหมือนเดิม', 'error')
  }

  App._stmtDupUndo = function (i) {
    const r = dupReview?.res[i]
    if (!r) return
    if (r.kind !== 'add') { dupReview.res[i] = null; renderDuplicates(false); return }
    const C = core()
    const removed = (S.transactions || []).find(t => t.id === r.id)
    const recalc = () => App.recalculateWalletBalances?.({ save: false, recordSnapshot: false })
    const committed = commitMutation({
      mutate: () => {
        S.transactions = (S.transactions || []).filter(t => t.id !== r.id)
        C.revertKeep(S.wallets, r.keepChanges || [])
        recalc()
      },
      rollback: () => {
        if (removed) S.transactions.unshift(removed)
        C.applyKeep(S.wallets, r.keepChanges || [])
        recalc()
      },
      onSuccess: () => {
        dupReview.res[i] = null
        App.render()
        renderDuplicates(false)
      },
    })
    if (!committed) toast('เลิกทำไม่สำเร็จ ข้อมูลยังเหมือนเดิม', 'error')
  }
})()
