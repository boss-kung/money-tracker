/* ============================================================
   Transactions / Reports / Keyboard Interaction
   Transactions page, recurring screen, installment editing, iOS form fixes
   ============================================================ */

/* ============================================================
   Transactions / reports UX corrections
   Filters, merchant dropdown, recurring screens, installment editing
   ============================================================ */
;(function(){
  const esc = MTSafeRender.escapeHtml
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const today = () => getTODAY()



  // ── 1. Compact transaction search/filter header ───────────────────────────
  App.toggleTxFilterPanel = function() { S.txFilterOpen = !S.txFilterOpen; App.renderTransactions() }
  App.clearTxFilters = function() {
    S.txType = 'all'; S.txWalletFilter = ''; S.txCategoryFilter = ''; S.txAmtMin = ''; S.txAmtMax = ''; S.txSearch = ''; S.txFilterOpen = false
    S.txListLimit = 40
    App.renderTransactions()
  }

  // ── 2/3. Credit-card detail order + compact statement + Thai reward ledger ──

  // Add delete action into transaction details opened from a credit-card detail screen.
  App.openTxDetailSub = function(id, backType, backId) {
    const tx = (S.transactions || []).find(t => t.id === id)
    if (!tx) return
    const back = backType === 'cc' ? `App.openCCDetail(${MTSafeRender.jsArg(backId)})` : backType === 'wallet' ? `App.openWalletDetail(${MTSafeRender.jsArg(backId)})` : 'App.closeSubScreen()'
    const I = window.MTIcons
    App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="${back}">${I.glyph('chevL', 22)}</button><h2>รายละเอียดรายการ</h2></div><div class="sub-scroll tx-detail-sub-screen">${App._txDetailRowsHtml(tx)}<div class="tx-detail-actions tx-detail-actions-calm"><button type="button" class="cm-btn" onclick="App.closeSubScreen();App.openEditTx(${MTSafeRender.jsArg(tx.id)})">แก้ไขรายการ</button><div class="tx-detail-actions-row"><button type="button" class="cm-btn ghost" onclick="App.closeSubScreen();App.openDuplicateTx(${MTSafeRender.jsArg(tx.id)})">ทำซ้ำ</button><button type="button" class="cm-btn danger-soft" onclick="App.deleteTxFromSub(${MTSafeRender.jsArg(tx.id)},${MTSafeRender.jsArg(backType || '')},${MTSafeRender.jsArg(backId || '')})">ลบรายการ</button></div>${tx.isRewardReceived ? '<p class="cm-caption">ถ้าลบรายการนี้ จะรับ Cashback รอบนี้ได้ใหม่</p>' : ''}</div></div>`)
  }

  // ── 4. Reports rollback: restore previous report structure ─────────────────
  // ── Net Worth Trend Chart ────────────────────────────────────────
  // ── Calm Minimal reports (spec §4.7) ─────────────────────
  // Rendered only under the ui-v2 flag: large title + month seg + view seg,
  // then chart → summary (md) → breakdown in every built-in view. The
  // ความมั่งคั่ง view folds into สินทรัพย์ (same snapshots, same range).
  // Extension views (trend, calendar) keep their body under the Calm head.
  const RPT_CURRENT_STATE = new Set(['assets', 'credit', 'health'])
  const rptShade = i => [1, 0.7, 0.5, 0.34, 0.22, 0.14][Math.min(i, 5)]
  const rptPrevMonth = m => { const [y, mo] = String(m).split('-').map(Number); const d = new Date(y, mo - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
  const rptShortMonth = m => String(Calc.monthLabel(m) || '').split(' ')[0]
  const rptShortDate = s => (Calc.shortDate ? Calc.shortDate(s) : s)
  const rptPct = pct => `${Math.abs(Number(pct || 0)) >= 10 ? Math.abs(Number(pct || 0)).toFixed(0) : Math.abs(Number(pct || 0)).toFixed(1)}%`

  // Three groups instead of one long strip (r273, U-09). The first view of a
  // group is its page; the others open from its rows, so every view is two taps away.
  const RPT_GROUPS = [
    { label: 'ใช้จ่าย', views: ['expense', 'income', 'cashflow', 'budget', 'trend', 'calendar'] },
    { label: 'สินทรัพย์', views: ['assets', 'credit'] },
    { label: 'สุขภาพ', views: ['health'] },
  ]
  const rptGroup = view => RPT_GROUPS.find(g => g.views.includes(view)) || RPT_GROUPS[0]
  App._rptIsDetail = view => rptGroup(view).views[0] !== view
  App.closeReportDetail = () => App.setRptView(rptGroup(S.rptView).views[0])
  // Back leaves a detail before it leaves the page.
  App._trackReportDetail = function (page = S.page) {
    if (page === 'more') return // settings opened on top of it
    const open = page === 'reports' && App._rptIsDetail(S.rptView)
    if (open === !!App._rptLayer) return
    App._rptLayer = open
    if (open) App._backLayers?.push()
    else App._backLayers?.pop()
  }

  const RPT_DRILL = {
    income: ['salary', 'แหล่งรายได้และสัดส่วน'],
    cashflow: ['transfer', 'เงินเข้าเทียบเงินออก 6 เดือน'],
    budget: ['budget', 'ใช้ไปเทียบงบที่ตั้ง'],
    trend: ['invest', 'หมวดที่เปลี่ยนจากเดือนก่อน'],
    calendar: ['calendar', 'ใช้จ่ายรายวัน'],
    credit: ['card', 'ยอดถึงกำหนดและยอดผ่อน'],
  }
  function rptDrill(views, values = {}) {
    const I = window.MTIcons
    const group = rptGroup(S.rptView)
    const rows = views.filter(([v]) => v !== group.views[0] && rptGroup(v) === group)
    return rptSection('ดูเพิ่ม', `<div class="cm-card rpt-list rpt-drill">${rows.map(([v, l]) => {
      const [tile, sub] = RPT_DRILL[v] || ['summary', '']
      return `<button type="button" class="cm-row" data-view="${esc(v)}" onclick="App.setRptView(${MTSafeRender.jsArg(v)})">${I.tile(tile, { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">${esc(l)}</span>${sub ? `<span class="cm-row-sub">${esc(sub)}</span>` : ''}</span>${values[v] ? `<span class="cm-row-value">${values[v]}</span>` : ''}<span class="cm-chev">${I.glyph('chevR', 18)}</span></button>`
    }).join('')}</div>`)
  }

  function rptCalmHead(views) {
    const view = S.rptView
    const group = rptGroup(view)
    const detail = App._rptIsDetail(view)
    const title = detail ? (views.find(([v]) => v === view) || [])[1] || 'รายงาน' : 'รายงาน'
    const monthSeg = RPT_CURRENT_STATE.has(view) ? '' : `<div class="cm-seg scroll rpt-month-seg" role="group" aria-label="เลือกเดือน">${Calc.getMonths(36).map(m => `<button type="button" aria-pressed="${m === S.rptMonth}" onclick="App.setRptMonth(${MTSafeRender.jsArg(m)})">${esc(Calc.monthLabel(m))}</button>`).join('')}</div>`
    return `<header class="rpt-head">
      <div class="page-title-row">${detail ? `<button type="button" class="wallet-head-btn more-back" aria-label="กลับไป${esc(group.label)}" onclick="App.closeReportDetail()">${window.MTIcons.glyph('chevL', 22)}</button>` : ''}<h1 class="cm-title">${esc(title)}</h1>${App._avatarSlot()}</div>
      <div class="cm-seg rpt-view-seg" role="group" aria-label="กลุ่มรายงาน">${RPT_GROUPS.map(g => `<button type="button" data-view="${g.views[0]}" aria-pressed="${g === group}" onclick="App.setRptView('${g.views[0]}')">${g.label}</button>`).join('')}</div>
      ${monthSeg}
    </header>`
  }
  function rptCalmSettle(figure) {
    document.querySelectorAll('#reports-content .rpt-head .cm-seg').forEach(seg => {
      const on = seg.querySelector('[aria-pressed="true"]')
      if (on) seg.scrollLeft = Math.max(0, on.offsetLeft - (seg.clientWidth - on.offsetWidth) / 2)
    })
    App._headerB?.('page-reports', { title: 'รายงาน', figure })
  }
  // Extension views render their own body; the Calm head goes on top.
  function rptCalmMountHead(views) {
    const content = document.getElementById('reports-content')
    if (!content) return
    content.querySelector(':scope > .rpt-head')?.remove()
    content.insertAdjacentHTML('afterbegin', rptCalmHead(views))
    rptCalmSettle(content.querySelector('.rpt-hero, .hb-score > b')?.textContent || '')
  }

  // Charts (spec §3.8): neutral bars/lines, one highlighted period,
  // comparison as a dashed --muted-2 line, no grid except the baseline.
  function rptBars(cols, label, cls = '') {
    const pair = cols.some(c => c.b != null)
    const max = Math.max(1, ...cols.flatMap(c => [Number(c.a) || 0, Number(c.b) || 0]))
    const h = v => `${Number(v) > 0 ? Math.max(3, Math.round(Number(v) / max * 100)) : 0}%`
    return `<div class="rpt-bars${pair ? ' is-pair' : ''}${cls}" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>${cols.map(c => `<div class="rpt-bar-col${c.active ? ' is-active' : ''}"><div class="rpt-bar-stack"><i class="rpt-bar-a" style="--h:${h(c.a)}"></i>${pair ? `<i class="rpt-bar-b" style="--h:${h(c.b)}"></i>` : ''}</div><span>${esc(c.label)}</span></div>`).join('')}</div>`
  }
  function rptLine({ points, ref = null, xMax, zero = false, label = '', axis = null }) {
    const ys = [...points, ...(ref || [])].map(p => Number(p.y) || 0)
    let lo = Math.min(...ys)
    let hi = Math.max(...ys)
    if (zero) lo = Math.min(0, lo)
    if (hi === lo) { hi += 1; if (!zero) lo -= 1 }
    const pad = (hi - lo) * 0.1
    if (!zero) lo -= pad
    hi += pad
    const X = x => (xMax > 0 ? Number(x) / xMax : 0) * 300
    const Y = y => 100 - ((Number(y) || 0) - lo) / (hi - lo) * 100
    const path = pts => pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(' ')
    const last = points[points.length - 1]
    return `<div class="rpt-line" role="img" aria-label="${esc(label)}"><svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true"><line class="rpt-line-base" x1="0" y1="100" x2="300" y2="100"/>${ref ? `<path class="rpt-line-ref" d="${path(ref)}"/>` : ''}<path class="rpt-line-main" d="${path(points)}"/></svg><i class="rpt-line-dot" style="left:${(X(last.x) / 3).toFixed(2)}%;top:${Y(last.y).toFixed(2)}%"></i></div>${axis ? `<div class="rpt-axis"><span>${esc(axis[0])}</span><span>${esc(axis[1])}</span></div>` : ''}`
  }
  function rptDonut(rows, total, label, center) {
    const gap = rows.length > 1 ? 1 : 0
    let start = 0
    const segs = rows.map((r, i) => {
      const v = total > 0 ? Number(r.amount || 0) / total * 100 : 0
      const len = Math.max(0, v - gap)
      const seg = `<circle class="rpt-donut-seg" cx="21" cy="21" r="15.9155" style="--o:${rptShade(i)}" stroke-dasharray="${len.toFixed(2)} ${(100 - len).toFixed(2)}" stroke-dashoffset="${(25 - start).toFixed(2)}"/>`
      start += v
      return seg
    }).join('')
    return `<div class="rpt-donut" role="img" aria-label="${esc(label)}"><svg viewBox="0 0 42 42" aria-hidden="true"><circle class="rpt-donut-track" cx="21" cy="21" r="15.9155"/>${segs}</svg><div class="rpt-donut-center">${center}</div></div>`
  }
  const rptChart = (title, chart, right = '', foot = '') => `<section class="cm-card rpt-chart"><div class="rpt-chart-head"><span class="cm-caption">${esc(title)}</span>${right}</div>${chart}${foot}</section>`
  const rptLegend = items => `<div class="rpt-legend">${items.map(([cls, text]) => `<span><i class="rpt-key ${cls}"></i>${esc(text)}</span>`).join('')}</div>`
  const rptSummary = ({ label, hero, caption = '', stats = [], ring = '' }) => `<section class="rpt-summary">${ring ? '<div class="rpt-summary-top"><div class="rpt-summary-main">' : ''}${hero ? `<span class="cm-stat-label">${esc(label)}</span><div class="cm-hero md rpt-hero">${hero}</div>` : ''}${caption ? `<p class="cm-caption rpt-summary-caption">${caption}</p>` : ''}${ring ? `</div>${ring}</div>` : ''}${stats.length ? `<div class="cm-card cm-stats rpt-stats">${stats.map(([l, v, cls = '']) => `<div class="cm-stat"><span class="cm-stat-label">${esc(l)}</span><b class="cm-num${cls ? ` ${cls}` : ''}">${v}</b></div>`).join('')}</div>` : ''}</section>`
  const rptSection = (title, body, action = '') => `<section class="rpt-sec"><div class="rpt-sec-head"><h3>${esc(title)}</h3>${action}</div>${body}</section>`
  const rptEmpty = (key, title, desc, action = '') => `<div class="cm-card rpt-empty">${App._emptyState(key, title, desc)}${action}</div>`
  function rptCatRows(rows, total) {
    const I = window.MTIcons
    return `<div class="cm-card rpt-list">${rows.map(row => {
      const pct = total > 0 ? Number(row.amount || 0) / total * 100 : 0
      return `<div class="cm-row rpt-cat-row">${I.tile(I.iconFor(row, 'other'), { size: 'sm' })}<div class="cm-row-main"><div class="cm-row-title">${esc(row.label)}</div><div class="cm-row-sub">${Number(row.count || 0)} รายการ · ${rptPct(pct)}</div><div class="cm-meter rpt-cat-meter" aria-hidden="true"><i style="--v:${Math.min(100, Math.max(0, pct)).toFixed(1)}%"></i></div></div><div class="cm-row-value">${money(row.amount)}</div></div>`
    }).join('')}</div>`
  }

  // ── Expense chart with a scrub (spec §4.7) ──────────────────────
  // One card, three looks: รายเดือน (6 bars), รายวัน (a bar per day) and
  // สะสม (this month's running total over last month's, dashed). A finger,
  // the mouse or the arrow keys pick a bar or a day; the line above the
  // chart reads it out. Each point carries its own read-out text, built
  // here with money() so hidden amounts stay hidden.
  const RPT_EXP_MODES = [['month', 'รายเดือน'], ['day', 'รายวัน'], ['cum', 'สะสม']]
  const rptDailyExpense = month => {
    const days = {}
    Calc.getMonthlyTransactions(S.transactions, month).forEach(t => {
      if (t.type !== 'expense') return
      const d = Number(String(t.date || '').slice(8, 10))
      if (d) days[d] = (days[d] || 0) + (Number(Calc.getExpenseLedgerAmount(t)) || 0)
    })
    return days
  }
  const rptDaysIn = m => { const [y, mo] = String(m).split('-').map(Number); return new Date(y, mo, 0).getDate() }
  const rptDayLabel = (m, d) => `${d} ${rptShortMonth(m)}`
  const rptTone = (up, text) => `<span class="${up ? 'cm-out' : 'cm-in'}">${text}</span>`
  function rptScrub({ mode, label, points, at, body, span = 0 }) {
    const p = points[at] || { label: '', amt: '', sub: '' }
    return `<div class="rpt-scrub-read" aria-hidden="true"><span class="rpt-scrub-label">${esc(p.label)}</span><b class="cm-num rpt-scrub-amt">${p.amt}</b><span class="rpt-scrub-sub">${p.sub}</span></div>
      <div class="rpt-scrub rpt-scrub-${mode}" tabindex="0" role="slider" aria-label="${esc(label)} · ลากหรือใช้ลูกศรเพื่อดูแต่ละจุด" aria-valuemin="1" aria-valuemax="${points.length}" aria-valuenow="${at + 1}" aria-valuetext="${esc(`${p.label} ${String(p.amt).replace(/<[^>]*>/g, '')}`)}" data-at="${at}" data-home="${at}"${span ? ` data-span="${span}"` : ''} data-points="${esc(JSON.stringify(points))}">${body}</div>`
  }
  function rptExpenseChart(d, series, out) {
    const { month, monthly } = d
    const mode = RPT_EXP_MODES.some(([v]) => v === S.rptExpChart) ? S.rptExpChart : 'month'
    const grow = App._rptExpGrow ? ' is-grow' : ''
    App._rptExpGrow = false
    const seg = `<div class="cm-seg rpt-exp-seg" role="group" aria-label="รูปแบบกราฟรายจ่าย">${RPT_EXP_MODES.map(([v, l]) => `<button type="button" aria-pressed="${v === mode}" onclick="App.setRptExpChart('${v}')">${l}</button>`).join('')}</div>`
    const pctText = (a, b) => rptPct(Math.abs(a - b) / b * 100)
    let title = ''
    let chart = ''
    if (mode === 'month') {
      title = 'รายจ่าย 6 เดือน'
      const at = Math.max(0, series.findIndex(x => x.m === month))
      const points = series.map(({ m, s }, i) => {
        const prev = i ? Number(series[i - 1].s.expense) || 0 : 0
        const v = Number(s.expense) || 0
        return {
          label: `รายจ่าย ${Calc.monthLabel(m)}`, amt: out(v),
          sub: i && prev > 0 ? `${rptTone(v > prev, `${v > prev ? 'เพิ่มขึ้น' : 'ลดลง'} ${pctText(v, prev)}`)} จากเดือนก่อน` : (i ? 'เดือนก่อนไม่มีรายจ่าย' : ''),
        }
      })
      chart = rptScrub({ mode, label: 'กราฟรายจ่าย 6 เดือนล่าสุด', points, at, body: rptBars(series.map(({ m, s }) => ({ label: rptShortMonth(m), a: s.expense, active: m === month })), '', grow) })
    } else if (mode === 'day') {
      title = `รายจ่ายรายวัน ${Calc.monthLabel(month)}`
      const n = rptDaysIn(month)
      const daily = rptDailyExpense(month)
      const avg = d.elapsedDays > 0 ? (Number(monthly.expense) || 0) / d.elapsedDays : 0
      const at = Math.min(n, d.elapsedDays) - 1
      const points = Array.from({ length: n }, (_, i) => {
        const v = daily[i + 1] || 0
        const future = d.isCurrentMonth && i + 1 > d.elapsedDays
        return {
          label: `รายจ่าย ${rptDayLabel(month, i + 1)}`, amt: future ? '—' : out(v),
          sub: future ? 'ยังมาไม่ถึง' : avg > 0 && Math.abs(v - avg) >= 0.5 ? `${rptTone(v > avg, `${v > avg ? 'สูงกว่า' : 'ต่ำกว่า'}เฉลี่ย ${money(Math.abs(v - avg))}`)}` : avg > 0 ? 'เท่าค่าเฉลี่ยต่อวัน' : '',
        }
      })
      const ticks = new Set([1, 5, 10, 15, 20, 25, n])
      chart = rptScrub({ mode, label: `กราฟรายจ่ายรายวัน ${Calc.monthLabel(month)}`, points, at, body: rptBars(points.map((_, i) => ({ label: ticks.has(i + 1) ? String(i + 1) : '', a: daily[i + 1] || 0, active: i === at })), '', ` is-dense${grow}`) })
    } else {
      title = 'ใช้จ่ายสะสม เทียบเดือนก่อน'
      const pm = rptPrevMonth(month)
      const n = rptDaysIn(month)
      const pn = rptDaysIn(pm)
      const run = (days, len) => { let sum = 0; return Array.from({ length: len }, (_, i) => (sum += days[i + 1] || 0)) }
      const cur = run(rptDailyExpense(month), Math.min(n, d.elapsedDays))
      const prev = run(rptDailyExpense(pm), pn)
      const xMax = Math.max(n, pn) - 1
      const top = Math.max(1, ...cur, ...prev) * 1.08
      const X = i => (xMax > 0 ? i / xMax * 100 : 0)
      const Y = v => 100 - v / top * 100
      const path = arr => arr.map((v, i) => `${i ? 'L' : 'M'}${(X(i) * 3).toFixed(1)} ${Y(v).toFixed(2)}`).join(' ')
      const at = cur.length - 1
      const points = cur.map((v, i) => {
        const p = prev[Math.min(i, prev.length - 1)] || 0
        return {
          label: `สะสมถึง ${rptDayLabel(month, i + 1)}`, amt: out(v),
          sub: p > 0 ? `${rptShortMonth(pm)} ณ วันเดียวกัน ${money(p)} · ${rptTone(v > p, `${v > p ? 'สูงกว่า' : 'ต่ำกว่า'} ${pctText(v, p)}`)}` : `${rptShortMonth(pm)} ณ วันเดียวกันยังไม่มีรายจ่าย`,
          x: +X(i).toFixed(2), y: +Y(v).toFixed(2), py: +Y(p).toFixed(2),
        }
      })
      const last = points[at]
      chart = rptScrub({ mode, span: xMax, label: `กราฟรายจ่ายสะสม ${Calc.monthLabel(month)} เทียบ ${Calc.monthLabel(pm)}`, points, at, body: `<div class="rpt-line rpt-cum${grow}" style="--x:${last.x}%;--y:${last.y}%;--py:${last.py}%"><svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true"><line class="rpt-line-base" x1="0" y1="100" x2="300" y2="100"/><path class="rpt-line-ref" d="${path(prev)}"/><path class="rpt-line-main" pathLength="1" d="${path(cur)}"/></svg><i class="rpt-cum-rule" aria-hidden="true"></i><i class="rpt-cum-prev" aria-hidden="true"></i><i class="rpt-line-dot rpt-cum-dot" aria-hidden="true"></i></div><div class="rpt-axis" aria-hidden="true"><span>1 ${esc(rptShortMonth(month))}</span><span>${Math.max(n, pn)}</span></div>` })
        + rptLegend([['rpt-key-main', rptShortMonth(month)], ['rpt-key-ref', `${rptShortMonth(pm)} (เดือนก่อน)`]])
    }
    return `<section class="cm-card rpt-chart rpt-exp-chart"><div class="rpt-chart-head"><span class="cm-caption">${esc(title)}</span>${seg}</div>${chart}</section>`
  }

  // Category meter (spec §4.7): one stacked bar, the top five in shades of
  // --text and the rest as อื่น ๆ; tapping a row lights its share.
  function rptCatMeter(rows, total) {
    const top = rows.slice(0, 5)
    const rest = rows.slice(5).reduce((sum, r) => sum + Number(r.amount || 0), 0)
    const segs = top.map((r, i) => ({ k: String(i), amount: Number(r.amount || 0), o: rptShade(i), label: r.label }))
    if (rest > 0) segs.push({ k: 'rest', amount: rest, o: rptShade(5), label: 'อื่น ๆ' })
    const pctOf = v => (total > 0 ? Number(v || 0) / total * 100 : 0)
    return `<div class="cm-card rpt-meter-card" data-on="">
      <div class="rpt-meter" role="img" aria-label="${esc(`สัดส่วนรายจ่าย ${segs.map(s => `${s.label} ${rptPct(pctOf(s.amount))}`).join(', ')}`)}">${segs.map(s => `<i class="rpt-meter-seg" data-k="${s.k}" style="--g:${Math.max(0.0001, s.amount).toFixed(2)};--o:${s.o}"></i>`).join('')}</div>
      ${rows.map((row, i) => {
        const k = i < 5 ? String(i) : 'rest'
        return `<button type="button" class="rpt-meter-row" data-k="${k}" aria-pressed="false"><i class="rpt-meter-dot" style="--o:${rptShade(Math.min(i, 5))}" aria-hidden="true"></i><span class="rpt-meter-name">${esc(row.label)}<small>${Number(row.count || 0)} รายการ · ${rptPct(pctOf(row.amount))}</small></span><b class="cm-num">${money(row.amount)}</b></button>`
      }).join('')}
    </div>`
  }

  App.setRptExpChart = function(mode) {
    if (!RPT_EXP_MODES.some(([v]) => v === mode) || S.rptExpChart === mode) return
    S.rptExpChart = mode
    App._rptExpGrow = true
    App.renderReports()
  }

  if (!App._rptScrubBound) {
    App._rptScrubBound = true
    const pointsOf = el => { try { return JSON.parse(el.dataset.points || '[]') } catch (_) { return [] } }
    const scrubTo = (el, i) => {
      const pts = pointsOf(el)
      if (!pts.length) return
      i = Math.max(0, Math.min(pts.length - 1, i))
      if (String(i) === el.dataset.at) return
      el.dataset.at = String(i)
      const p = pts[i]
      el.querySelectorAll('.rpt-bar-col').forEach((c, j) => c.classList.toggle('is-active', j === i))
      const line = el.querySelector('.rpt-cum')
      if (line && p.x != null) { line.style.setProperty('--x', `${p.x}%`); line.style.setProperty('--y', `${p.y}%`); line.style.setProperty('--py', `${p.py}%`) }
      const read = el.previousElementSibling
      if (read?.classList.contains('rpt-scrub-read')) {
        read.querySelector('.rpt-scrub-label').textContent = p.label
        read.querySelector('.rpt-scrub-amt').innerHTML = p.amt
        read.querySelector('.rpt-scrub-sub').innerHTML = p.sub
      }
      el.setAttribute('aria-valuenow', String(i + 1))
      el.setAttribute('aria-valuetext', `${p.label} ${String(p.amt).replace(/<[^>]*>/g, '')}`)
      // A picked point keeps its rule and last-month line after the finger lifts (P2-11).
      el.classList.toggle('is-pinned', String(i) !== String(el.dataset.home))
      window.MTSound?.play('tick')
    }
    const indexAt = (el, x) => {
      const n = pointsOf(el).length
      const r = el.getBoundingClientRect()
      const f = Math.max(0, Math.min(0.9999, (x - r.left) / r.width))
      // Bars own equal slots; the line's days sit on a 0…span axis.
      return el.dataset.span ? Math.round(f * Number(el.dataset.span)) : Math.floor(f * n)
    }
    let held = null
    let pending = null
    const grab = (el, e) => {
      held = { el, id: e.pointerId }
      try { el.setPointerCapture(e.pointerId) } catch (_) {}
      el.classList.add('is-scrubbing')
      scrubTo(el, indexAt(el, e.clientX))
    }
    document.addEventListener('pointerdown', e => {
      const el = e.target.closest?.('.rpt-scrub')
      if (!el) return
      // A finger scrubs only once it moves sideways; an up/down drag scrolls
      // the page (P2-11). Mouse and pen scrub at once.
      if (e.pointerType === 'touch') { pending = { el, id: e.pointerId, x: e.clientX, y: e.clientY }; return }
      grab(el, e)
    })
    document.addEventListener('pointermove', e => {
      if (pending && e.pointerId === pending.id) {
        const dx = Math.abs(e.clientX - pending.x)
        const dy = Math.abs(e.clientY - pending.y)
        if (dx < 6 && dy < 6) return
        const el = pending.el
        pending = null
        if (dx > dy) grab(el, e)
        return
      }
      if (held && e.pointerId === held.id) { scrubTo(held.el, indexAt(held.el, e.clientX)); return }
      if (e.pointerType !== 'mouse') return
      const el = e.target.closest?.('.rpt-scrub')
      if (el) scrubTo(el, indexAt(el, e.clientX))
    })
    const release = e => {
      // A tap without a drag picks the point under the finger.
      if (pending && e.pointerId === pending.id) {
        if (e.type === 'pointerup') scrubTo(pending.el, indexAt(pending.el, e.clientX))
        pending = null
      }
      if (held && e.pointerId === held.id) { held.el.classList.remove('is-scrubbing'); held = null }
    }
    document.addEventListener('pointerup', release)
    document.addEventListener('pointercancel', release)
    // The mouse leaving gives the chart back its own month or day.
    document.addEventListener('pointerout', e => {
      if (e.pointerType !== 'mouse' || held) return
      const el = e.target.closest?.('.rpt-scrub')
      if (el && !el.contains(e.relatedTarget)) scrubTo(el, Number(el.dataset.home) || 0)
    })
    document.addEventListener('keydown', e => {
      const el = e.target.closest?.('.rpt-scrub')
      if (!el) return
      const at = Number(el.dataset.at) || 0
      const n = pointsOf(el).length
      const next = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: n - 1 }[e.key]
      if (next === undefined) return
      e.preventDefault()
      scrubTo(el, next)
    })
    document.addEventListener('click', e => {
      const row = e.target.closest?.('.rpt-meter-row')
      if (!row) return
      const card = row.closest('.rpt-meter-card')
      const k = card.dataset.on === row.dataset.k ? '' : row.dataset.k
      card.dataset.on = k
      card.querySelectorAll('[data-k]').forEach(x => {
        x.classList.toggle('is-on', !!k && x.dataset.k === k)
        if (x.matches('button')) x.setAttribute('aria-pressed', String(!!k && x.dataset.k === k))
      })
    })
  }

  // Shared with the extension views (trend, calendar) in other blocks.
  App._rptCalm = {
    bars: rptBars, line: rptLine, chart: rptChart, legend: rptLegend,
    summary: rptSummary, section: rptSection, empty: rptEmpty, pct: rptPct,
    shortMonth: rptShortMonth, prevMonth: rptPrevMonth,
  }

  function renderReportsCalm(d) {
    const I = window.MTIcons
    const hide = !!S.settings?.hideMoney
    const neg = n => (Number(n) < 0 && !hide ? '−' : '')
    const signed = (n, plus = true) => `${Number(n) < 0 && !hide ? '−' : plus && Number(n) > 0 && !hide ? '+' : ''}${money(Math.abs(Number(n) || 0))}`
    const out = n => `${Number(n) > 0 && !hide ? '−' : ''}${money(Math.abs(Number(n) || 0))}`
    const cmp = (pct, positiveIsGood) => {
      if (!d.hasPrevData || pct === null || pct === undefined || !Number.isFinite(Number(pct))) return 'ไม่มีข้อมูลเดือนก่อน'
      if (Math.abs(Number(pct)) < 0.05) return 'ใกล้เคียงเดือนก่อน'
      const up = Number(pct) > 0
      return `<span class="${up === positiveIsGood ? 'cm-in' : 'cm-out'}">${up ? 'เพิ่มขึ้น' : 'ลดลง'} ${rptPct(pct)}</span> จากเดือนก่อน`
    }
    const { month, monthly } = d
    const coach = typeof InsightEngine !== 'undefined' ? '<div class="cm-card ai-advisor-card rpt-coach"></div>' : ''
    const series = (() => {
      const months = [month]
      while (months.length < 6) months.unshift(rptPrevMonth(months[0]))
      return months.map(m => ({ m, s: m === month ? monthly : Calc.getMonthlyIncomeExpense(S.transactions, m, S.loans, S.wallets) }))
    })()
    const snapshots = (S.netWorthSnapshots || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))
    const snapshotsSince = monthsBack => {
      if (monthsBack == null) return snapshots
      const t = new Date(`${today()}T00:00:00`)
      const c = new Date(t.getFullYear(), t.getMonth() - monthsBack, t.getDate())
      const cutoff = `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}-${String(c.getDate()).padStart(2, '0')}`
      return snapshots.filter(s => String(s.date) >= cutoff)
    }
    // P1-19: snapshots only start when the app started keeping them, so a
    // user with a year of transactions saw "1 จุด". Walk back from the first
    // snapshot with posted income and expense (transfers, card payments and
    // trades only move money between the user's own wallets) to month ends.
    // Price changes and opening balances are not in it, so it is drawn dashed
    // and called an estimate.
    const estimatedNetRows = (() => {
      const first = snapshots[0]
      if (!first?.date) return []
      const firstDate = String(first.date)
      const todayIso = today()
      const isPosted = t => (typeof Calc.isPostedTx === 'function' ? Calc.isPostedTx(t) : true)
      const flows = (S.transactions || []).filter(t => (t.type === 'income' || t.type === 'expense') && String(t.date || '') && String(t.date) <= firstDate && String(t.date) <= todayIso && isPosted(t))
      const before = flows.filter(t => String(t.date) < firstDate)
      if (!before.length) return []
      const delta = t => {
        const amount = Number(t.ledgerAmount ?? t.amount ?? 0) || 0
        return t.type === 'income' ? amount : -amount
      }
      const earliest = before.reduce((min, t) => (String(t.date) < min ? String(t.date) : min), firstDate)
      const iso = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
      const [ey, em, ed] = earliest.split('-').map(Number)
      const dates = [iso(new Date(ey, em - 1, ed - 1))]
      for (let k = 0; k < 36; k++) {
        const end = iso(new Date(ey, em + k, 0))
        if (end >= firstDate) break
        if (end > dates[dates.length - 1]) dates.push(end)
      }
      const firstNet = Number(first.net || 0)
      return dates.slice(-25).map(date => {
        const after = flows.reduce((sum, t) => (String(t.date) > date ? sum + delta(t) : sum), 0)
        return { date, net: Math.round((firstNet - after) * 100) / 100, estimated: true }
      })
    })()
    const netRowsSince = monthsBack => {
      const real = snapshotsSince(monthsBack)
      const cutoff = (() => {
        if (monthsBack == null) return ''
        const t = new Date(`${today()}T00:00:00`)
        const c = new Date(t.getFullYear(), t.getMonth() - monthsBack, t.getDate())
        return `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}-${String(c.getDate()).padStart(2, '0')}`
      })()
      return [...estimatedNetRows.filter(r => !cutoff || r.date >= cutoff), ...real]
    }
    const netLine = (rows, label) => {
      const est = rows.filter(r => r.estimated)
      const real = rows.filter(r => !r.estimated)
      if (rows.length < 2 || !real.length) return snapLine(real, 'net', label)
      const pts = rows.map((r, i) => ({ x: i, y: Number(r.net || 0) }))
      const realPts = pts.slice(est.length)
      // The dashed estimate runs into the first real point so the line is unbroken.
      const estPts = est.length ? pts.slice(0, est.length + 1) : null
      // Across a year end, "7 ธ.ค. – 7 ธ.ค." needs its years (Buddhist era, 2 digits).
      const a = String(rows[0].date), z = String(rows[rows.length - 1].date)
      const withYear = d => (a.slice(0, 4) !== z.slice(0, 4) ? `${rptShortDate(d)} ${String(Number(d.slice(0, 4)) + 543).slice(-2)}` : rptShortDate(d))
      return rptLine({ points: realPts, ref: estPts, xMax: rows.length - 1, label, axis: [withYear(a), withYear(z)] })
        + (est.length ? rptLegend([['rpt-key-main', 'บันทึกจริง'], ['rpt-key-ref', 'ประมาณการจากรายการย้อนหลัง']]) : '')
    }
    const snapLine = (rows, key, label, sign = 1) => rows.length >= 2
      ? rptLine({ points: rows.map((s, i) => ({ x: i, y: sign * Number(s[key] || 0) })), xMax: rows.length - 1, label, axis: [rptShortDate(rows[0].date), rptShortDate(rows[rows.length - 1].date)] })
      : `<p class="cm-caption rpt-chart-note">${rows.length ? 'มีข้อมูลเพียง 1 จุดในช่วงนี้ · ใช้แอปต่อไปเพื่อเห็นแนวโน้ม' : 'ยังไม่มีข้อมูลในช่วงนี้'}</p>`

    let html = ''
    let heroFigure = ''
    const view = S.rptView

    if (view === 'assets') {
      const ab = d.assetBreakdown
      const range = S.nwRange || '3M'
      const rangeMonths = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12, all: null }
      const rows = netRowsSince(Object.prototype.hasOwnProperty.call(rangeMonths, range) ? rangeMonths[range] : 3)
      const rangeSeg = `<div class="cm-seg scroll rpt-range-seg" role="group" aria-label="ช่วงเวลา">${[['1M', '1 เดือน'], ['3M', '3 เดือน'], ['6M', '6 เดือน'], ['1Y', '1 ปี'], ['all', 'ทั้งหมด']].map(([v, l]) => `<button type="button" aria-pressed="${range === v}" onclick="App._setNWRange('${v}')">${l}</button>`).join('')}</div>`
      html += rptChart('สินทรัพย์สุทธิ', snapshots.length ? netLine(rows, 'กราฟสินทรัพย์สุทธิ') : '<p class="cm-caption rpt-chart-note">ยังไม่มีข้อมูลความมั่งคั่ง · เพิ่มกระเป๋าเงินและรายการเพื่อเริ่มติดตาม</p>', '', rangeSeg)
      const delta = rows.length >= 2 ? Number(rows[rows.length - 1].net || 0) - Number(rows[0].net || 0) : null
      heroFigure = `${neg(ab.netWorth)}${money(Math.abs(ab.netWorth))}`
      html += rptSummary({
        label: 'สินทรัพย์สุทธิ',
        hero: heroFigure,
        caption: delta === null ? '' : `<span class="${delta >= 0 ? 'cm-in' : 'cm-out'}">${delta >= 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${money(Math.abs(delta))}</span> จากต้นช่วง`,
        stats: [['สินทรัพย์', money(ab.assets)], ['หนี้สิน', money(ab.liabilities)]],
      })
      html += rptDrill(d.views, { credit: money(d.creditSummary.totals.statementDue) })
      html += coach
      const assetRows = [
        ['cash', 'เงินสด / ธนาคาร / E-Wallet', ab.cash],
        ['invest', 'การลงทุน', ab.investment],
        ['gold', 'ทองคำ', ab.gold],
        ['fcd', 'FCD / เงินตราต่างประเทศ', ab.fcd],
        ['crypto', 'Crypto', ab.crypto],
        ['loan', 'เงินให้ยืมที่ยังไม่ได้คืน', ab.receivables, 'ไม่นับรวมในสินทรัพย์สุทธิ'],
        ['card', 'หนี้สินและยอดผูกพัน', ab.liabilities],
      ]
      // Only what the user holds; cash and debt always show so the total adds up
      const shownAssetRows = assetRows.filter(([key, , value]) => key === 'cash' || key === 'card' || Math.abs(Number(value) || 0) > 0)
      html += rptSection('แยกตามประเภท', ab.assets || ab.liabilities
        ? `<div class="cm-card rpt-list">${shownAssetRows.map(([key, label, value, sub]) => `<div class="cm-row rpt-asset-row">${I.tile(key, { size: 'sm' })}<div class="cm-row-main"><div class="cm-row-title">${esc(label)}</div>${sub ? `<div class="cm-row-sub">${esc(sub)}</div>` : ''}</div><div class="cm-row-value">${money(value)}</div></div>`).join('')}</div>`
        : rptEmpty('bank', 'ยังไม่มีข้อมูลสินทรัพย์', 'เพิ่มกระเป๋าเงินหรือพอร์ตลงทุนเพื่อดูภาพรวมสินทรัพย์'))
    } else if (view === 'expense') {
      html += rptExpenseChart(d, series, out)
      const count = d.expenseBreakdown.reduce((sum, r) => sum + Number(r.count || 0), 0)
      heroFigure = out(monthly.expense)
      html += rptSummary({
        // The monthly chart already reads out this month's total and change.
        ...(RPT_EXP_MODES.some(([v]) => v !== 'month' && v === S.rptExpChart)
          ? { label: `รายจ่าย ${Calc.monthLabel(month)}`, hero: heroFigure, caption: cmp(d.comparison.expensePctChange, false) } : {}),
        stats: [['เฉลี่ยต่อวัน', money(d.elapsedDays > 0 ? monthly.expense / d.elapsedDays : 0)], ['จำนวนรายการ', `${count}`]],
      })
      html += rptDrill(d.views, {
        income: money(monthly.income),
        cashflow: signed(monthly.netCashflow),
        budget: d.totalBudget > 0 ? `${Math.round(d.totalBudgetSpent / d.totalBudget * 100)}%` : 'ยังไม่ตั้ง',
      })
      html += coach
      html += rptSection('ตามหมวดหมู่', d.expenseBreakdown.length ? rptCatMeter(d.expenseBreakdown, monthly.expense) : rptEmpty('summary', 'ไม่มีข้อมูลหมวดหมู่', 'เพิ่มรายการพร้อมหมวดหมู่เพื่อดูการกระจาย'), d.expenseBreakdown.length ? '<span class="cm-caption rpt-meter-note">แตะหมวดเพื่อไฮไลต์</span>' : '')
      if (d.merchantBreakdown.length) {
        const total = Math.max(0, Number(monthly.expense || 0))
        html += rptSection('ร้านค้าที่ใช้เงินมากที่สุด', `<div class="cm-card rpt-list">${d.merchantBreakdown.slice(0, 6).map(row => `<div class="cm-row rpt-merchant-row">${I.tile('store', { size: 'sm' })}<div class="cm-row-main"><div class="cm-row-title">${esc(row.merchant)}</div><div class="cm-row-sub">${Number(row.count || 0)} รายการ · ${rptPct(total > 0 ? row.amount / total * 100 : 0)}</div></div><div class="cm-row-value">${money(row.amount)}</div></div>`).join('')}</div>`)
      }
      const forecast = typeof FinanceIntelligence !== 'undefined' ? FinanceIntelligence.forecasts(FinanceIntelligence.buildContext(S)) : { categories: [] }
      // `.mt-category-forecast-card` tells the forecast hook this view already has it.
      // A past month gets no forecast for this month (P2-11).
      if (d.isCurrentMonth) html += rptSection('คาดการณ์รายจ่ายตามหมวด', `<div class="cm-card rpt-list mt-category-forecast-card">${forecast.categories.slice(0, 5).map(c => `<div class="cm-row rpt-forecast-row"><div class="cm-row-main"><div class="cm-row-title">${esc(c.label)}</div>${c.accuracy?.mape !== null && c.accuracy?.mape !== undefined ? `<div class="cm-row-sub">คลาดเคลื่อน ${(c.accuracy.mape * 100).toFixed(0)}%</div>` : ''}</div><div class="cm-row-value">${money(c.projected)}</div></div>`).join('') || '<p class="cm-caption rpt-chart-note">ยังไม่มีข้อมูลคาดการณ์</p>'}</div>`)
    } else if (view === 'income') {
      const top = d.incomeBreakdown.slice(0, 5)
      const rest = d.incomeBreakdown.slice(5).reduce((sum, r) => sum + Number(r.amount || 0), 0)
      const slices = rest > 0 ? [...top, { label: 'อื่นๆ', amount: rest }] : top
      html += rptChart('แหล่งรายได้', d.incomeBreakdown.length
        ? `<div class="rpt-donut-wrap">${rptDonut(slices, monthly.income, 'สัดส่วนรายรับตามหมวด', `<b class="cm-num">${money(monthly.income)}</b><span class="cm-caption">รวม</span>`)}<div class="rpt-donut-legend">${slices.map((r, i) => `<span><i class="rpt-key rpt-key-shade" style="--o:${rptShade(i)}"></i><span class="rpt-legend-label">${esc(r.label)}</span><b class="cm-num">${rptPct(monthly.income > 0 ? r.amount / monthly.income * 100 : 0)}</b></span>`).join('')}</div></div>`
        : '<p class="cm-caption rpt-chart-note">ยังไม่มีรายรับในเดือนนี้</p>')
      heroFigure = `${Number(monthly.income) > 0 && !hide ? '+' : ''}${money(monthly.income)}`
      html += rptSummary({
        label: `รายรับ ${Calc.monthLabel(month)}`,
        hero: heroFigure,
        caption: `${cmp(d.comparison.incomePctChange, true)}${monthly.reimbursementInflow ? ` · เงินคืนจากเพื่อน ${money(monthly.reimbursementInflow)} แสดงแยก ไม่รวมในรายรับ` : ''}`,
        stats: [['จำนวนรายการ', `${d.incomeTxCount}`], ['แหล่งรายได้', `${d.incomeBreakdown.length}`]],
      })
      html += coach
      html += rptSection('ตามหมวดหมู่', d.incomeBreakdown.length ? rptCatRows(d.incomeBreakdown, monthly.income) : rptEmpty('wallet', 'ยังไม่มีข้อมูลรายรับ', 'เพิ่มรายการรายรับเพื่อดูการกระจาย'))
    } else if (view === 'cashflow') {
      html += rptChart('เงินเข้า / ออก 6 เดือน', rptBars(series.map(({ m, s }) => ({ label: rptShortMonth(m), a: s.income, b: s.expense, active: m === month })), 'รายรับและรายจ่าย 6 เดือนล่าสุด'), '', rptLegend([['rpt-key-in', 'รายรับ'], ['rpt-key-out', 'รายจ่าย']]))
      heroFigure = signed(monthly.netCashflow)
      const cashNet = monthly.cashNetCashflow ?? monthly.netCashflow
      html += rptSummary({
        label: 'กระแสเงินสดสุทธิ',
        hero: heroFigure,
        caption: `${d.previous && d.comparison.netCashflowDelta !== null ? `ต่างจากเดือนก่อน ${signed(d.comparison.netCashflowDelta || 0)} · ` : ''}ไม่รวมเงินคืนจากเพื่อน · เงินสดจริง ${signed(cashNet)}`,
        stats: [['รายรับ', money(monthly.income), 'cm-in'], ['เงินคืน', money(monthly.reimbursementInflow || 0)], ['รายจ่าย', out(monthly.expense), 'cm-out']],
      })
      html += coach
      html += rptSection('รายจ่ายสูงสุด', d.expenseBreakdown.length ? rptCatRows(d.expenseBreakdown.slice(0, 5), monthly.expense) : rptEmpty('summary', 'ไม่มีข้อมูลหมวดหมู่', 'เพิ่มรายการพร้อมหมวดหมู่เพื่อดูการกระจาย'))
      html += rptSection('รายรับ', d.incomeBreakdown.length ? rptCatRows(d.incomeBreakdown.slice(0, 5), monthly.income) : rptEmpty('wallet', 'ยังไม่มีข้อมูลรายรับ', 'เพิ่มรายการรายรับเพื่อดูภาพรวม'))
    } else if (view === 'credit') {
      const cs = d.creditSummary
      html += rptChart('หนี้รวม 6 เดือน', snapshots.length ? snapLine(snapshotsSince(6), 'debt', 'กราฟหนี้รวม 6 เดือน') : '<p class="cm-caption rpt-chart-note">ยังไม่มีข้อมูลย้อนหลัง</p>')
      heroFigure = money(cs.totals.statementDue)
      html += rptSummary({
        label: 'ยอดถึงกำหนดชำระ',
        hero: heroFigure,
        stats: [['ใช้ในรอบ', money(cs.totals.currentCycleSpending)], ['ผ่อนอนาคต', money(cs.totals.committedInstallments)]],
      })
      html += coach
      html += rptSection('แยกตามบัตร', cs.cards.length
        ? `<div class="cm-card rpt-list">${cs.cards.map(row => `<div class="cm-row rpt-card-row" role="button" tabindex="0" onclick="App.openCCDetail(${MTSafeRender.jsArg(row.card.id)})">${I.tile('card', { size: 'sm' })}<div class="cm-row-main"><div class="cm-row-title">${esc(row.card.name)}</div><div class="cm-row-sub">${row.nextDueLabel ? `ครบกำหนด ${esc(row.nextDueLabel)}` : 'ยังไม่มีวันครบกำหนด'}</div><div class="cm-row-sub">ใช้ในรอบ ${money(row.currentCycleSpending)} · วงเงินเหลือ ${money(row.availableLimit)}${Number(row.committedInstallments) ? ` · ผ่อน ${money(row.committedInstallments)}` : ''}</div></div><div class="cm-row-value">${money(row.statementDue)}</div></div>`).join('')}</div>`
        : rptEmpty('card', 'ยังไม่มีบัตรเครดิต', 'เพิ่มกระเป๋าประเภทบัตรเครดิตเพื่อดูรายงานหนี้'))
    } else if (view === 'budget') {
      if (d.budget.length) {
        const points = [{ x: 0, y: 0 }]
        for (let day = 1; day <= d.elapsedDays; day++) {
          const ds = `${month}-${String(day).padStart(2, '0')}`
          const txs = (S.transactions || []).filter(t => String(t.date || '').slice(0, 10) <= ds)
          points.push({ x: day, y: Calc.getBudgetProgress(txs, S.budgets, S.categories, month).reduce((sum, r) => sum + Number(r.spent || 0), 0) })
        }
        html += rptChart('ใช้จ่ายสะสม เทียบงบ', rptLine({ points, ref: [{ x: 0, y: 0 }, { x: d.totalDays, y: d.totalBudget }], xMax: d.totalDays, zero: true, label: 'รายจ่ายสะสมเทียบเส้นงบตามวัน', axis: ['วันที่ 1', `วันที่ ${d.totalDays}`] }), '', rptLegend([['rpt-key-main', 'ใช้จริง'], ['rpt-key-ref', 'งบตามวัน']]))
      }
      const over = d.budgetRemaining < 0
      heroFigure = d.budget.length ? `${over ? 'เกิน ' : ''}${money(Math.abs(d.budgetRemaining))}` : ''
      if (d.budget.length) html += rptSummary({
        label: over ? 'เกินงบรวม' : 'เหลือใช้ได้',
        hero: over ? `<span class="cm-out">${money(Math.abs(d.budgetRemaining))}</span>` : money(d.budgetRemaining),
        caption: d.remainingDays > 0 ? `แนะนำใช้ได้อีกเฉลี่ยวันละ ${money(Math.max(0, d.suggestedDailyBudget || 0))} ใน ${d.remainingDays} วันที่เหลือ` : d.isCurrentMonth ? 'วันนี้เป็นวันสุดท้ายของเดือนแล้ว' : 'เดือนที่เลือกสิ้นสุดแล้ว',
        stats: [['ใช้ไปแล้ว', money(d.totalBudgetSpent)], ['เฉลี่ยต่อวัน', money(d.avgDailySpend)], ['งบรวม', money(d.totalBudget)]],
        ring: (() => {
          const used = d.totalBudget > 0 ? d.totalBudgetSpent / d.totalBudget * 100 : 0
          return App._cmRing(used, { size: 76, stroke: 7, label: `${Math.round(used)}%`, aria: `ใช้งบรวมไป ${Math.round(used)}%`, key: `rpt-budget-total:${month}` })
        })(),
      })
      html += coach
      html += rptSection('รายหมวด', d.budget.length
        ? `<div class="cm-card rpt-budget-card">${d.budget.map(b => {
          const raw = Number(b.rawPct ?? b.pct) || 0
          const ring = App._cmRing(raw, { size: 44, label: `${Math.round(raw)}%`, aria: `${b.label} ใช้ไป ${Math.round(raw)}% ของงบ`, tone: b.over ? 'expense' : undefined, key: `rpt-budget:${month}:${b.id || b.label}` })
          return `<div class="cm-row rpt-budget-row">${I.tile(I.iconFor(b, 'budget'), { size: 'sm' })}<div class="cm-row-main"><div class="cm-row-title rpt-budget-name">${esc(b.label)}</div><div class="cm-row-sub"><span class="cm-num rpt-budget-amt">${money(b.spent)} / ${money(b.monthlyLimit)}</span> · <span class="rpt-budget-foot${b.over ? ' cm-out' : ''}">${b.over ? `เกิน ${money(b.spent - b.monthlyLimit)}` : `เหลือ ${money(b.monthlyLimit - b.spent)}`}</span></div></div>${ring}</div>`
        }).join('')}</div>`
        : rptEmpty('wallet', 'ยังไม่ได้ตั้งงบประมาณ', 'ตั้งงบรายเดือนเพื่อดูการใช้จ่ายเทียบงบ', '<button type="button" class="cm-btn sm" onclick="App.openBudgetScreen()">ตั้งงบประมาณ</button>'))
    }

    const content = document.getElementById('reports-content')
    if (content) {
      const saved = content.scrollTop
      content.innerHTML = rptCalmHead(d.views) + `<div class="rpt-body rpt-view-${esc(view)}">${html}</div>`
      if (saved > 0) content.scrollTop = saved
    }
    const figText = String(heroFigure).replace(/<[^>]*>/g, '')
    rptCalmSettle(figText)
  }

  App._reportViewExtensions ||= {}
  App.renderReports = function() {
    const defaultReportViews = [
      ['assets','สินทรัพย์'],
      ['expense','ใช้จ่าย'],
      ['income','รายรับ'],
      ['cashflow','กระแสเงินสด'],
      ['credit','บัตร/หนี้'],
      ['budget','งบประมาณ'],
    ]
    const extensionReportViews = Object.entries(App._reportViewExtensions || {})
      .filter(([, extension]) => extension && typeof extension.render === 'function')
      .map(([value, extension]) => [value, extension.label || value])
    const reportViews = [...defaultReportViews, ...extensionReportViews]
    if (S.rptView === 'networth') S.rptView = 'assets'
    if (!reportViews.some(([value]) => value === S.rptView)) S.rptView = 'assets'
    const selectedExtension = App._reportViewExtensions?.[S.rptView]
    if (selectedExtension && typeof selectedExtension.render === 'function') {
      selectedExtension.render()
      rptCalmMountHead(reportViews)
      return
    }
    const month = S.rptMonth
    const prevMonth = Calc.getPreviousMonth?.(month) || Calc.getMonths(2)[1]
    const monthly = Calc.getMonthlyIncomeExpense(S.transactions, month, S.loans, S.wallets)
    const previous = prevMonth ? Calc.getMonthlyIncomeExpense(S.transactions, prevMonth, S.loans, S.wallets) : null
    const comparison = Calc.getMonthComparison(S.transactions, month, {
      expenseCategories: S.categories?.expense || [],
      loans: S.loans,
      wallets: S.wallets,
    })
    const expenseBreakdown = Calc.getCategoryBreakdown(S.transactions, month, { type: 'expense', categories: S.categories?.expense || [] })
    const incomeBreakdown = Calc.getCategoryBreakdown(S.transactions, month, { type: 'income', categories: S.categories?.income || [], uncategorizedIcon: 'wallet' })
    const merchantBreakdown = Calc.getMerchantBreakdown(S.transactions, month)
    const budget = Calc.getBudgetProgress(S.transactions, S.budgets, S.categories, month)
    const creditSummary = Calc.getCreditLiabilitySummary(S.wallets, { refDate: today() })
    const assetBreakdown = App.getFinancialPosition()
    const postedMonthTx = Calc.getMonthlyTransactions(S.transactions, month)
    const incomeTxCount = postedMonthTx.filter(t => t.type === 'income' && !(Calc.isNonIncomeTx?.(t) || App.isReimbursementTx?.(t))).length
    const hasPrevData = !!(previous && (previous.income || previous.expense))
    const isCurrentMonth = month === today().slice(0, 7)
    const [year, monthNo] = month.split('-').map(Number)
    const totalDays = new Date(year, monthNo, 0).getDate()
    const dayOfMonth = isCurrentMonth ? Number(today().slice(8, 10)) : totalDays
    const elapsedDays = Math.max(1, Math.min(totalDays, dayOfMonth))
    const remainingDays = isCurrentMonth ? Math.max(0, totalDays - dayOfMonth) : 0
    const totalBudget = budget.reduce((sum, row) => sum + Number(row.monthlyLimit || 0), 0)
    const totalBudgetSpent = budget.reduce((sum, row) => sum + Number(row.spent || 0), 0)
    const budgetRemaining = totalBudget - totalBudgetSpent
    const avgDailySpend = elapsedDays > 0 ? totalBudgetSpent / elapsedDays : 0
    const suggestedDailyBudget = remainingDays > 0 ? budgetRemaining / remainingDays : null
    renderReportsCalm({
      views: reportViews, month, monthly, previous, comparison, hasPrevData,
      expenseBreakdown, incomeBreakdown, merchantBreakdown, incomeTxCount,
      budget, creditSummary, assetBreakdown,
      isCurrentMonth, totalDays, elapsedDays, remainingDays,
      totalBudget, totalBudgetSpent, budgetRemaining, avgDailySpend, suggestedDailyBudget,
    })
  }
  App.setRptView = function(v) {
    // A row opens its view from the top; Back returns to where the row was.
    const box = document.getElementById('reports-content')
    const from = S.rptView
    const back = App._rptIsDetail(from) && !App._rptIsDetail(v) && rptGroup(from) === rptGroup(v)
    if (App._rptIsDetail(v) && !App._rptIsDetail(from)) App._rptScroll = box?.scrollTop || 0
    S.rptView = v
    App.renderReports()
    if (box && from !== v) box.scrollTop = back ? App._rptScroll || 0 : 0
    App._trackReportDetail()
  }
  App.setRptMonth = function(m) {
    S.rptMonth = m
    if (S.page === 'reports' && /^\d{4}-\d{2}$/.test(String(m || ''))) {
      try { history.replaceState(null, '', `${location.pathname}${location.search}#reports?month=${encodeURIComponent(m)}`) } catch (_) {}
    }
    App.renderReports()
  }
  App._setRptYear = function(year) {
    S.rptYear = year
    const allMonths = Calc.getMonths ? Calc.getMonths(36) : []
    const months = allMonths.filter(m => m.startsWith(String(year)))
    if (months.length && !months.includes(S.rptMonth)) S.rptMonth = months[0]
    App.renderReports()
  }

  App._setNWRange = function(range) {
    S.nwRange = range
    App.renderReports()
  }

  // ── 6. Robust merchant dropdown: pick existing or type a new merchant ──────
function ensureMerchantWrap(inp) {
  if (!inp) return null

  const parent = inp.parentNode
  let wrap = parent
  if (parent?.classList?.contains('tx-merchant-input-wrap')) {
    parent.classList.add('mt-merchant-wrap')
    wrap = parent
  } else if (!parent?.classList?.contains('mt-merchant-wrap')) {
    wrap = document.createElement('div')
    wrap.className = 'mt-merchant-wrap'
    parent.insertBefore(wrap, inp)
    wrap.appendChild(inp)
  }

  let dd = document.getElementById('mt-merchant-dropdown')
  if (!dd) {
    dd = document.createElement('div')
    dd.id = 'mt-merchant-dropdown'
    dd.className = 'hidden'

    let startX = 0
    let startY = 0
    let moved = false

    const getItem = ev => ev.target.closest('[data-merchant-index], [data-create-merchant], [data-rule-merchant]')

    const handleStart = ev => {
      if (!getItem(ev)) return
      App._merchantDropdownInteracting = true
      clearTimeout(App._merchantBlurTimer)
      startX = ev.clientX
      startY = ev.clientY
      moved = false
    }

    const handleMove = ev => {
      if (!App._merchantDropdownInteracting) return
      if (Math.abs(ev.clientX - startX) > 8 || Math.abs(ev.clientY - startY) > 8) moved = true
    }

    const handleEnd = ev => {
      const item = getItem(ev)
      const shouldPick = !!item && !moved
      App._merchantDropdownInteracting = false
      moved = false
      if (!shouldPick) return

      ev.preventDefault()
      ev.stopPropagation()

      clearTimeout(App._merchantBlurTimer)

      if (item.dataset.createMerchant === '1' || item.dataset.ruleMerchant === '1') {
        App._pickMerchant(String(item.dataset.merchantName || ''), { create: true })
        return
      }

      const index = Number(item.dataset.merchantIndex)
      const merchant = App._merchantDropdownMatches?.[index]
      if (merchant?.name) App._pickMerchant(merchant.name, { create: false })
    }

    const handleCancel = () => {
      App._merchantDropdownInteracting = false
      moved = false
    }

    /*
     * Pick only after a tap completes. Starting selection on touchstart makes
     * vertical drags impossible on mobile because the merchant is chosen before
     * the list gets a chance to scroll.
     */
    dd.addEventListener('pointerdown', handleStart)
    dd.addEventListener('pointermove', handleMove)
    dd.addEventListener('pointerup', handleEnd)
    dd.addEventListener('pointercancel', handleCancel)
    dd.addEventListener('pointerleave', handleMove)
  }

  if (wrap && dd.parentNode !== wrap) wrap.appendChild(dd)

  return dd
}

App._hideMerchantDropdown = function(applySuggestion = false) {
  const inp = document.getElementById('tx-merchant')
  document.getElementById('mt-merchant-dropdown')?.classList.add('hidden')
  if (App._merchantDropdownPositionFrame) {
    cancelAnimationFrame(App._merchantDropdownPositionFrame)
    App._merchantDropdownPositionFrame = null
  }

  if (applySuggestion && inp) {
    const typed = String(inp.value || '').trim()
    S.tx.merchant = typed
    App._applyMerchantSuggestion?.(typed)
  }
}

App._positionMerchantDropdown = function() {
  const inp = document.getElementById('tx-merchant')
  const dd = document.getElementById('mt-merchant-dropdown')
  if (!inp || !dd || dd.classList.contains('hidden')) return

  const gap = 4
  const vv = window.visualViewport
  const viewportTop = vv?.offsetTop || 0
  const viewportHeight = vv?.height || window.innerHeight || document.documentElement.clientHeight || 0
  const viewportBottom = viewportTop + viewportHeight
  const rect = inp.getBoundingClientRect()
  const desiredHeight = Math.min(dd.scrollHeight || 220, 220)
  const aboveSpace = Math.max(0, rect.top - viewportTop - gap)
  const belowSpace = Math.max(0, viewportBottom - rect.bottom - gap)
  const usableMinimum = Math.min(desiredHeight, 96)
  const placeAbove = aboveSpace >= usableMinimum || (aboveSpace > belowSpace && belowSpace < usableMinimum)
  const availableSpace = placeAbove ? aboveSpace : belowSpace
  const maxHeight = Math.max(72, Math.min(220, availableSpace))

  dd.classList.toggle('above', placeAbove)
  dd.classList.toggle('below', !placeAbove)
  dd.style.maxHeight = maxHeight + 'px'
  dd.style.setProperty('--mt-merchant-gap', gap + 'px')
  dd.style.top = placeAbove ? 'auto' : 'calc(100% + var(--mt-merchant-gap))'
  dd.style.bottom = placeAbove ? 'calc(100% + var(--mt-merchant-gap))' : 'auto'
  dd.style.left = '0'
  dd.style.right = '0'
  dd.style.width = 'auto'
}

App._syncMerchantDropdownPosition = function() {
  if (App._merchantDropdownPositionFrame) return
  const tick = () => {
    const dd = document.getElementById('mt-merchant-dropdown')
    if (!dd || dd.classList.contains('hidden')) {
      App._merchantDropdownPositionFrame = null
      return
    }
    App._positionMerchantDropdown?.()
    App._merchantDropdownPositionFrame = requestAnimationFrame(tick)
  }
  App._merchantDropdownPositionFrame = requestAnimationFrame(tick)
}

;(function _bindMerchantDropdownPositioning() {
  const reposition = () => App._positionMerchantDropdown?.()
  window.addEventListener('resize', reposition)
  window.addEventListener('scroll', reposition, true)
  window.visualViewport?.addEventListener('resize', reposition)
  window.visualViewport?.addEventListener('scroll', reposition)
})()

App._showMerchantDropdown = function(q = '') {
  App._ensureV2State?.()

  const inp = document.getElementById('tx-merchant')
  const dd = ensureMerchantWrap(inp)
  if (!inp || !dd) return

  const raw = String(q || '')
  const norm = raw.trim().toLowerCase()

  clearTimeout(App._merchantBlurTimer)

  const merchants = S.merchants || []
  const recentPopularMerchants = (() => {
    if (norm) return []

    const todayStr = getTODAY()
    const end = new Date(`${todayStr}T00:00:00`)
    const start = new Date(end)
    start.setDate(start.getDate() - 13)
    const startStr = [
      start.getFullYear(),
      String(start.getMonth() + 1).padStart(2, '0'),
      String(start.getDate()).padStart(2, '0'),
    ].join('-')

    const merchantsByName = new Map(
      merchants.map(m => [String(m.name || '').trim().toLowerCase(), m])
    )
    const counts = new Map()
    ;(S.transactions || []).forEach(tx => {
      const name = String(tx.merchant || '').trim()
      const date = String(tx.date || '')
      if (!name || date < startStr || date > todayStr) return

      const key = name.toLowerCase()
      if (!merchantsByName.has(key)) return

      const current = counts.get(key) || { count: 0, latestDate: '' }
      current.count += 1
      if (date > current.latestDate) current.latestDate = date
      counts.set(key, current)
    })

    return [...counts.entries()]
      .sort((a, b) =>
        b[1].count - a[1].count ||
        String(b[1].latestDate).localeCompare(String(a[1].latestDate)) ||
        String(merchantsByName.get(a[0])?.name || '').localeCompare(String(merchantsByName.get(b[0])?.name || ''))
      )
      .slice(0, 20)
      .map(([key]) => merchantsByName.get(key))
      .filter(Boolean)
  })()

  const matches = norm
    ? merchants
      .filter(m => String(m.name || '').toLowerCase().includes(norm))
      .slice(0, 8)
    : (recentPopularMerchants.length ? recentPopularMerchants : merchants.slice(0, 20))

  App._merchantDropdownMatches = matches

  const exact = (S.merchants || [])
    .some(m => String(m.name || '').trim().toLowerCase() === norm)

  // Rule merchant suggestions: collect from active benefit rules, match by compact text
  const compactText = s => String(s || '').toLowerCase().replace(/\s+/g, '')
  const normCompact = compactText(norm)
  const existingNames = new Set((S.merchants || []).map(m => String(m.name || '').trim().toLowerCase()))
  const ruleNames = []
  ;(S.ccBenefitRules || []).forEach(rule => {
    if (rule.active === false) return
    const cond = rule.suggestedConditions || {}
    ;[...(cond.merchants || []), ...(cond.excludedMerchants || [])].forEach(n => {
      const name = String(n || '').trim()
      if (!name) return
      if (existingNames.has(name.toLowerCase())) return
      if (ruleNames.some(r => r.toLowerCase() === name.toLowerCase())) return
      if (compactText(name).includes(normCompact)) ruleNames.push(name)
    })
  })
  const ruleMatches = norm ? ruleNames.slice(0, Math.max(0, 8 - matches.length)) : []

  const exactInRule = ruleMatches.some(n => n.toLowerCase() === norm)

  const matchRows = matches.map((m, index) => `
    <div class="mt-merchant-item" data-merchant-index="${index}">
      <span class="mmi-icon">${MTIcons.tile(MTIcons.iconFor({ icon: m.emoji }, 'store'), { size: 'sm' })}</span>
      <span class="mmi-name">${esc(m.name)}</span>
    </div>
  `).join('')

  const ruleRows = ruleMatches.map(name => `
    <div class="mt-merchant-item" data-rule-merchant="1" data-merchant-name="${esc(name)}">
      <span class="mmi-icon">${MTIcons.tile('card', { size: 'sm' })}</span>
      <span class="mmi-name">${esc(name)}</span>
    </div>
  `).join('')

  const createRow = norm && !exact && !exactInRule ? `
    <div class="mt-merchant-item create" data-create-merchant="1" data-merchant-name="${esc(raw.trim())}">
      <span class="mmi-icon">${MTIcons.glyph('plus', 18)}</span>
      <span class="mmi-name">สร้างร้านใหม่ “${esc(raw.trim())}”</span>
    </div>
  ` : ''

  dd.innerHTML = matchRows + ruleRows + createRow
  const hasItems = !!(matches.length || ruleMatches.length || createRow)
  dd.classList.toggle('hidden', !hasItems)
  if (hasItems) {
    App._positionMerchantDropdown()
    App._syncMerchantDropdownPosition?.()
    requestAnimationFrame(() => App._positionMerchantDropdown())
  }
}

App._confirmTypedMerchant = function() {
  const inp = document.getElementById('tx-merchant')
  const name = String(inp?.value || '').trim()
  if (!name) return

  const exists = (S.merchants || [])
    .some(m => String(m.name || '').trim().toLowerCase() === name.toLowerCase())

  App._pickMerchant(name, { create: !exists })
}

App._pickMerchant = function(name, opts = {}) {
  App._ensureV2State?.()

  const cleanName = String(name || '').trim()
  if (!cleanName) return

  S.tx.merchant = cleanName

  const inp = document.getElementById('tx-merchant')
  if (inp) inp.value = cleanName

  if (opts.create) {
    const exists = (S.merchants || [])
      .some(m => String(m.name || '').trim().toLowerCase() === cleanName.toLowerCase())

    if (!exists) {
      S.merchants.push({
        id: Calc.genId(),
        name: cleanName,
        emoji: '🏪',
        color: '#64748B',
      })
      persist()
      toast?.('เพิ่มร้านค้าใหม่แล้ว', 'success')
    }
  }

  App._hideMerchantDropdown(false)
  App._applyMerchantSuggestion?.(cleanName)
}

  function sameValue(a, b) {
    return String(a ?? '') === String(b ?? '')
  }
  function canApplySuggestedField(field) {
    const prev = S.tx?.txSuggestedFields?.[field]
    const current = S.tx?.[field]
    return current === '' || current === null || typeof current === 'undefined' || sameValue(current, prev)
  }
  function normalizeMerchantSuggestionText(value = '') {
    return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
  }
  function compactMerchantSuggestionText(value = '') {
    return normalizeMerchantSuggestionText(value).replace(/\s+/g, '')
  }
  function rankMerchantHistoryForSuggestion(name, type = '') {
    const normalized = normalizeMerchantSuggestionText(name)
    const compact = compactMerchantSuggestionText(name)
    if (!normalized) return []
    const allMatches = (S.transactions || [])
      .filter(t => ['expense', 'income'].includes(t.type))
      .filter(t => {
        const merchant = normalizeMerchantSuggestionText(t.merchant || '')
        if (!merchant) return false
        if (merchant === normalized) return true
        const merchantCompact = compactMerchantSuggestionText(merchant)
        return compact.length >= 3 && merchantCompact === compact
      })
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    if (!type) return allMatches
    const sameType = allMatches.filter(t => t.type === type)
    return sameType.length ? sameType : allMatches
  }
  function mostLikelyCategoryFromMerchantHistory(matches = []) {
    const byCategory = new Map()
    matches.forEach((tx, index) => {
      const categoryId = String(tx.categoryId || '').trim()
      if (!categoryId) return
      const current = byCategory.get(categoryId) || { categoryId, count: 0, latestDate: '', latestIndex: Number.MAX_SAFE_INTEGER }
      current.count += 1
      if (String(tx.date || '') > current.latestDate) current.latestDate = String(tx.date || '')
      current.latestIndex = Math.min(current.latestIndex, index)
      byCategory.set(categoryId, current)
    })
    return [...byCategory.values()]
      .sort((a, b) => b.count - a.count || String(b.latestDate).localeCompare(String(a.latestDate)) || a.latestIndex - b.latestIndex)[0]?.categoryId || ''
  }
  App.getMerchantSuggestion = function(name) {
    const matches = rankMerchantHistoryForSuggestion(name, S.tx?.type || '')
    if (!matches.length) return null
    const latest = matches[0]
    const categoryId = mostLikelyCategoryFromMerchantHistory(matches)
    const knownRuleIds = new Set((S.ccBenefitRules || []).map(rule => String(rule.id || '')).filter(Boolean))
    const activeRuleIds = new Set((S.ccBenefitRules || []).filter(rule => rule.active !== false).map(rule => String(rule.id || '')))
    const rewardRuleIds = Array.isArray(latest.rewardRuleIds)
      ? latest.rewardRuleIds.map(id => String(id || '')).filter(id => id && (!knownRuleIds.size || activeRuleIds.has(id)))
      : []
    return {
      merchant: latest.merchant || name,
      type: latest.type || '',
      categoryId,
      walletId: latest.walletId || '',
      rewardRuleIds
    }
  }
  App._applyMerchantSuggestion = function(name) {
    const suggestion = App.getMerchantSuggestion?.(name)
    if (!suggestion) {
      S.tx.merchantSuggestionNote = ''
      return
    }
    S.tx.txSuggestedFields ||= {}
    let changed = false
    if (suggestion.type && canApplySuggestedField('type')) {
      S.tx.type = suggestion.type
      S.tx.txSuggestedFields.type = suggestion.type
      changed = true
    }
    if (suggestion.walletId && canApplySuggestedField('walletId')) {
      S.tx.walletId = suggestion.walletId
      S.tx.txSuggestedFields.walletId = suggestion.walletId
      changed = true
    }
    if (suggestion.categoryId && canApplySuggestedField('categoryId')) {
      S.tx.categoryId = suggestion.categoryId
      S.tx.txSuggestedFields.categoryId = suggestion.categoryId
      changed = true
    }
    if (suggestion.rewardRuleIds?.length && (!Array.isArray(S.tx.rewardRuleIds) || !S.tx.rewardRuleIds.length || sameValue((S.tx.rewardRuleIds || []).join('|'), String(S.tx.txSuggestedFields.rewardRuleIds || '')))) {
      S.tx.rewardRuleIds = [...suggestion.rewardRuleIds]
      S.tx.txSuggestedFields.rewardRuleIds = suggestion.rewardRuleIds.join('|')
      changed = true
    }
    S.tx.merchantSuggestionNote = suggestion.hint
    if (changed) App._renderAddTxDetail?.()
  }

})();

