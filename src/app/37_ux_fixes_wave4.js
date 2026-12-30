/* ============================================================
   Wave 4 — UX Fixes
   1. Transactions header: summary cards move into filter panel
   2. More tab: 3-tab strip (วางแผน / บัตร / ตั้งค่า)
   3. Back gesture: left-edge visual indicator + larger tap area
   4. Alert dedup: remove recurring alerts duplicated in upcoming bills
   5. Budget daily chip: exclude installment txns
   6. Budget alert toast: notify at 80% and 100%
   ============================================================ */
;(function () {
  'use strict'
  if (typeof App === 'undefined' || typeof S === 'undefined') return

  const esc = MTSafeRender.escapeHtml
  let demoEntryTapCount = 0
  let demoEntryTapTimer = null

  App.openDemoApp = function () {
    const target = new URL(window.MT_DEMO_MODE ? 'index.html' : 'demo/index.html', location.href)
    window.location.href = target.href
  }

  App.openRescue = function () {
    window.location.href = new URL('rescue.html', location.href).href
  }

  App._looksLikeDemoData = function () {
    try {
      // A name alone is not proof: "KTC Cashback" is a real card people add.
      // Only the demo ids, or the sample card's id together with its name, count.
      return (S.wallets || []).some(w => String(w?.id || '').startsWith('demo_') || (w?.id === 'w4' && w?.name === 'KTC Cashback'))
        || (S.transactions || []).some(t => String(t?.id || '').startsWith('demo_') || String(t?.walletId || '').startsWith('demo_'))
    } catch (_) {
      return false
    }
  }

  App._tapDemoEntry = function () {
    demoEntryTapCount += 1
    clearTimeout(demoEntryTapTimer)
    demoEntryTapTimer = setTimeout(() => { demoEntryTapCount = 0 }, 3000)
    if (demoEntryTapCount < 5) return
    demoEntryTapCount = 0
    App.openDemoApp()
  }

  // ── Settings behind the avatar (docs/UI_DESIGN_SPEC.md §4.8) ──────────
  // The old "เพิ่มเติม" tab had 41 rows. Each one now lives where it is used:
  // card rows under กระเป๋า, planning rows in the วางแผน tab, the rest here.
  // Search on this page still finds every one of them by its old name.
  App._moreCardSections = function () {
    const activePrivCount = App.getPrivilegesSummary().activeCount
    return [{ key: 'cards', title: 'คะแนนและสิทธิ์บัตร', rows: [
      { icon: 'star', label: 'บัญชีคะแนนบัตรเครดิต', onclick: 'App.openRewardLedgerScreen()' },
      { icon: 'cashback', label: 'รวมสิทธิประโยชน์บัตรเครดิต', value: `${(S.ccBenefitRules || []).filter(r => r.active !== false).length} สิทธิ์`, onclick: 'App.openCCBenefitOverviewScreen()' },
      { icon: 'privilege', label: 'สิทธิพิเศษ', value: `${activePrivCount} สิทธิ์`, onclick: "App.openPrivilegesScreen('active')" },
      { icon: 'installment', label: 'ศูนย์ผ่อนชำระ', onclick: 'App.openInstallmentCenter()' },
      { icon: 'layers', label: 'กลุ่มวงเงินร่วม', value: `${(S.creditLimitGroups || []).length} กลุ่ม`, onclick: 'App.openCreditLimitGroupScreen()' }
    ] }]
  }

  // `onPlan` rows already have a section of their own on the plan page
  // (App.renderPlan); they are listed here so search still finds them.
  App._morePlanSections = function () {
    const budgetCount = (S.budgets || []).length + (S.incomeBudgets || []).length
    const lifePlanCount = FinanceIntelligence.loadLifePlans().length
    const splitBillCount = (() => { try { return SbStore.loadBills().length } catch (_) { return 0 } })()
    const loans = (() => {
      const list = (typeof LoanStore !== 'undefined') ? LoanStore.outstanding() : []
      const total = list.reduce((s, l) => s + (Number(l.amount || 0) - (l.repayments || []).reduce((ss, r) => ss + Number(r.amount || 0), 0)), 0)
      const fmtLoan = typeof moneyFmt === 'function' ? moneyFmt(total) : Calc.fmt(total)
      return list.length ? `${list.length} ราย · ${fmtLoan}` : ''
    })()
    return [
      { key: 'due', title: 'บิลและงบ', rows: [
        { icon: 'clipboard', label: 'รายการรอจ่าย', value: `${(S.upcomingBills || []).filter(b => b.status === 'pending').length} รอจ่าย`, onclick: 'App.openUpcomingBillsScreen()' },
        { icon: 'recurring', label: 'รายการประจำ', value: `${(S.recurring || []).length} รายการ`, onclick: 'App.openRecurringScreen()' },
        { icon: 'calendar', label: 'ปฏิทินบิล / รายการที่จะถึง', onPlan: true, onclick: 'App.openUpcomingScreen()' },
        { icon: 'budget', label: 'งบประมาณรายรับ/รายจ่าย', value: budgetCount ? `${budgetCount} หมวด` : 'ยังไม่ตั้ง', onPlan: true, onclick: 'App.openBudgetScreen()' },
        { icon: 'target', label: 'เป้าหมายการเงิน', value: `${(S.goals || []).filter(g => g.status !== 'archived').length} เป้าหมาย`, onPlan: true, onclick: 'App.openGoalsScreen()' }
      ] },
      { key: 'future', title: 'วางแผนอนาคต', rows: [
        { icon: 'compass', label: 'แผนอนาคตของคุณ', value: `${lifePlanCount} แผน`, onclick: 'App.openLifePlanning()' },
        { icon: 'flask', label: 'ลองและเทียบแผน', desc: 'ลองดู · เทียบกัน · แนะให้ · เป้าหมาย', onclick: 'App.openPlanningLab()' }
      ] },
      { key: 'people', title: 'เงินกับคนอื่น', rows: [
        { icon: 'split', label: 'หารบิล', value: splitBillCount ? `${splitBillCount} บิล` : '', onclick: "App.ensureFeatureAndCall('advanced','openSplitBillScreen')" },
        { icon: 'loan', label: 'ให้ยืมเงิน', value: loans, onclick: "App.ensureFeatureAndCall('advanced','openLoansScreen')" },
        { icon: 'people', label: 'เงินที่แชร์กับคนอื่น', onclick: 'App.openSharedFinanceDashboard()' }
      ] }
    ]
  }

  // The สุขภาพ group of the reports: everything that sums up or answers.
  App._moreInsightSections = function () {
    const brief = App.getCachedFinanceBrief?.()
    if (!brief) App.scheduleFinanceBriefRefresh?.('health-render')
    const actionCount = FinanceIntelligence.loadActionLog().length
    const memoryCount = FinanceIntelligence.loadMemory().length
    return [
      { key: 'insight', title: 'สรุปและผู้ช่วย', rows: [
        { icon: 'chat', label: 'ถามได้เลย', desc: 'ถามเรื่องการเงินของคุณ', onclick: 'App.openAskMyMoney()' },
        { id: 'finance-summary-row', icon: 'summary', label: 'ภาพรวมการเงิน', desc: brief?.headline || 'กำลังอัปเดต', value: brief?.alerts?.length ? `${brief.alerts.length} เรื่อง` : '', keepValue: true, onclick: 'App.openFinanceSummary()' },
        { icon: 'review', label: 'รีวิวรายเดือน', desc: 'ออมได้เท่าไร ใช้ไปกับอะไร', onclick: 'App.openMonthlyReview()' },
        { icon: 'invest', label: 'ประวัติย้อนหลัง', desc: 'เทรนด์รายจ่ายรายเดือน', onclick: 'App.openFeatureHistory()' },
        { icon: 'memory', label: 'ความจำการเงิน', desc: 'บันทึกเดือนที่ไม่ปกติ', value: memoryCount ? `${memoryCount} เหตุการณ์` : '', onclick: 'App.openFinancialMemory()' },
        { icon: 'sparkle', label: 'ผู้ช่วยส่วนตัว', desc: 'ปรับสไตล์ผู้ช่วย + ดูประวัติที่ทำ', value: actionCount ? `${actionCount}` : '', onclick: 'App.openCoachingHub()' }
      ] }
    ]
  }

  App._moreSettingsSections = function () {
    const lockStatus = window.MTAppLock?.status?.() || { supported: false, enabled: false, lockOnBackground: true }
    const channels = (S.settings?.customChannels || []).length
    return [
      { title: 'ใช้งานทุกวัน', rows: [
        { icon: 'review', label: 'รายการจาก Shortcut', keywords: 'inbox shortcut รอตรวจ แจ้งเตือนธนาคาร สลิป', desc: 'ตรวจรายการจากแจ้งเตือนและสลิปก่อนบันทึก', onclick: "App.ensureFeatureAndCall('capture','openShortcutInbox')" },
        { icon: 'shortcut', label: 'เชื่อมต่อ iOS Shortcut', desc: 'จัดการ Token สำหรับแจ้งเตือน', onclick: "App.ensureFeatureAndCall('capture','openShortcutTokenSettings')" },
        { icon: 'envelope', label: 'รูปแบบแจ้งเตือนธนาคาร', desc: 'เพิ่ม UCHOOSE หรือแอปอื่นจากตัวอย่าง 2 รายการ', onclick: "App.ensureFeatureAndCall('capture','openShortcutProfileSettings')" },
        { icon: 'lock', label: 'ล็อกแอป', keywords: 'app lock ความปลอดภัย', desc: lockStatus.supported ? '' : 'ต้องใช้ HTTPS/PWA ที่รองรับ Web Crypto', value: lockStatus.enabled ? 'เปิดอยู่' : 'ปิดอยู่', onclick: 'MTAppLock.openSettings()' }
      ], after: lockStatus.enabled ? `<button type="button" class="cm-btn ghost more-lock-now" onclick="MTAppLock.lockNow()">${MTIcons.glyph('lock', 20)}ล็อกแอปตอนนี้</button>` : '' },
      { slot: 'notifications' },
      { title: 'หน้าตาและเสียง', rows: [
        { icon: 'moon', label: 'รูปลักษณ์', keywords: 'appearance theme dark mode โหมดมืด ธีม การแสดงผล', value: App._themeModeLabel(themeMode()), onclick: 'App.openAppearanceScreen()' },
        { icon: 'bell', label: 'เสียงตอบสนอง', keywords: 'sound sounds เสียง feedback haptic', value: App._soundSummary(), onclick: 'App.openSoundSettings()' }
      ] },
      { title: 'ตัวเลือกตอนจด', rows: [
        { icon: 'tag', label: 'จัดการหมวดหมู่', value: 'รายรับ/รายจ่าย', onclick: "App.openCategoryScreen('expense')" },
        { icon: 'store', label: 'ร้านค้า / Platform', value: `${(S.merchants || []).length} ร้าน`, onclick: 'App.openMerchantScreen()' },
        { icon: 'transfer', label: 'ช่องทางการใช้จ่าย', value: channels ? `+${channels} ที่กำหนดเอง` : '7 ช่องทาง', onclick: 'App.openChannelScreen()' }
      ] },
      { title: 'ข้อมูลของฉัน', rows: [
        App._looksLikeDemoData?.() ? { icon: 'lifebuoy', label: 'Rescue / กู้ข้อมูลจริง', desc: 'ใช้เมื่อข้อมูล Demo ปนเข้าแอปจริง', value: 'ฉุกเฉิน', danger: true, onclick: 'App.openRescue()' } : null,
        { icon: 'clipboard', label: 'นำเข้า statement ธนาคารและบัตร', keywords: 'statement e-statement pdf ใบแจ้งยอด นำเข้า บัตรเครดิต ธนาคาร', desc: 'อ่านไฟล์ PDF ในเครื่อง แล้วให้ตรวจก่อนบันทึก', onclick: 'App.openStatementImport()' },
        { icon: 'cloud', label: 'ส่งออกข้อมูล (JSON)', onclick: 'App.exportData()' },
        { icon: 'sheet', label: 'ส่งออก CSV', onclick: 'App.exportCSV()' },
        { icon: 'import', label: 'นำเข้าข้อมูล (JSON)', value: 'ดูตัวอย่างก่อนนำเข้า', onclick: "document.getElementById('import-file-v5b').click()" },
        { icon: 'cloudok', label: 'กู้คืน Backup ก่อน Import', onclick: 'App.restorePreImportBackup?.()' }
      ].filter(Boolean), footer: 'data' },
      { title: 'ตรวจและซ่อม', rows: [
        { icon: 'sliders', label: 'ปรับยอดตามยอดจริง', keywords: 'reconcile ปรับยอด ยอดจริง แก้ยอด หลายกระเป๋า', desc: 'กรอกยอดจริงของหลายกระเป๋าในหน้าเดียว', onclick: 'App.openBalanceReconcileScreen()' },
        { icon: 'wallet', label: 'ตรวจสอบยอดคงเหลือ', onclick: 'App.openBalanceRepairScreen()' },
        { icon: 'review', label: 'ตรวจสอบความถูกต้องของข้อมูล', onclick: 'App.runDataHealthCheck()' },
        { icon: 'database', label: 'พื้นที่จัดเก็บ', desc: 'ดูว่าอะไรใช้พื้นที่ + คืนพื้นที่เมื่อเต็ม', onclick: 'App.openStorageDiagnostics?.()' },
        { icon: 'wrench', label: 'ล้างแคชแอป', desc: 'ไม่ลบข้อมูลการเงิน', onclick: 'App.resetAppCache?.()' }
      ], after: '<button type="button" class="cm-btn text danger more-reset-all" onclick="App.resetData()">รีเซ็ตข้อมูลทั้งหมด</button>' }
    ]
  }

  // ── Appearance · Calm Minimal (docs/UI_DESIGN_SPEC.md §4.10) ─────────
  // Light / dark / follow the device. The accent picker is gone; hiding
  // amounts stays on the eye button of the home screen.
  const THEME_LABELS = { light: 'สว่าง', dark: 'มืด', system: 'ตามระบบ' }
  App._themeModeLabel = mode => THEME_LABELS[mode] || THEME_LABELS.light

  App._appearanceBody = function () {
    const I = window.MTIcons
    const mode = themeMode()
    const options = ['light', 'dark', 'system'].map(key => `<button type="button" class="theme-option${mode === key ? ' on' : ''}" data-theme-mode="${key}" aria-pressed="${mode === key ? 'true' : 'false'}" onclick="App._setThemeModeAt('${key}', event)"><span class="theme-preview ${key}" aria-hidden="true"><i class="b"></i><i></i><i class="s"></i><i></i></span><span class="theme-option-label">${THEME_LABELS[key]}</span></button>`).join('')
    const systemNote = mode === 'system'
      ? `<p class="cm-caption appearance-note">เปลี่ยนตามการตั้งค่าของเครื่อง · ตอนนี้เป็นโหมด${systemPrefersDark() ? 'มืด' : 'สว่าง'}</p>`
      : ''
    return `<div class="cm-label"><span>ธีม</span></div>
      <div class="theme-picker" role="group" aria-label="ธีม">${options}</div>
      ${systemNote}
      <div class="cm-banner info appearance-hide-note">${I.glyph('eye', 20)}<span>ซ่อนยอดเงินได้จากปุ่มตาที่หน้าหลัก แอปจำค่าไว้ให้</span></div>`
  }

  App.openAppearanceScreen = function () {
    App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${MTIcons.glyph('chevL', 22)}</button><h2>รูปลักษณ์</h2></div>
      <div class="sub-scroll appearance-calm">${App._appearanceBody()}</div>`)
  }

  App._refreshAppearanceScreen = function () {
    const body = document.querySelector('#sub-screen.open .appearance-calm')
    if (body) body.innerHTML = App._appearanceBody()
  }

  // ── Feedback sounds · Calm Minimal (docs/UI_DESIGN_SPEC.md §4.10) ─────
  // Off by default; sounds_v2.js (window.MTSound) plays them.
  const SOUND_ROWS = [
    ['paid', 'จ่ายแล้ว', 'ชำระบิลหรือบัตรสำเร็จ', 'income', [8, 14, 10, 6]],
    ['till', 'เงินเข้า', 'บันทึกรายรับ · นำเข้า statement เสร็จ', 'primary', [6, 16, 12, 18]],
    ['tick', 'แตะ', 'สลับแท็บและตัวเลือก', 'amber', [4, 10, 4, 4]]
  ]
  const soundPrefs = () => window.MTSound?.prefsOf?.(S.settings) || { on: S.settings?.sounds?.on === true, level: S.settings?.sounds?.level || 'mid' }
  const SOUND_LEVELS = [['low', 'เบา'], ['mid', 'กลาง'], ['high', 'ดัง']]
  App._playSound = (name, opts) => window.MTSound?.play(name, opts) || false
  App._soundSummary = function () {
    const p = soundPrefs()
    return p.on ? `เปิด · ${(SOUND_LEVELS.find(l => l[0] === p.level) || SOUND_LEVELS[1])[1]}` : 'ปิดอยู่'
  }

  App._soundBody = function () {
    const p = soundPrefs()
    const play = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>'
    const rows = SOUND_ROWS.map(([key, name, when, tone, bars]) => `<div class="cm-row sound-row">
        <span class="cm-wave tone-${tone}" aria-hidden="true">${bars.map(h => `<i style="--h:${h}"></i>`).join('')}</span>
        <span class="cm-row-main"><span class="cm-row-title">${name}</span><span class="cm-row-sub">${when}</span></span>
        <button type="button" class="sound-play" data-sound="${key}" aria-label="ฟังเสียง ${name}" onclick="App._previewSound('${key}', this)">${play}</button>
      </div>`).join('')
    return `<div class="cm-card"><div class="cm-row sound-toggle-row">
        <span class="cm-row-main"><span class="cm-row-title">เปิดเสียงตอบสนอง</span><span class="cm-row-sub">เสียงสั้น ๆ เมื่อบันทึกหรือชำระสำเร็จ · ปิดไว้เป็นค่าเริ่มต้น</span></span>
        <button type="button" class="cm-toggle" role="switch" aria-checked="${p.on ? 'true' : 'false'}" aria-label="เปิดเสียงตอบสนอง" onclick="App._setSoundOn(${p.on ? 'false' : 'true'})"></button>
      </div></div>
      <div class="cm-label"><span>ระดับเสียง</span></div>
      <div class="cm-seg sound-level${p.on ? '' : ' is-off'}" role="group" aria-label="ระดับเสียง">${SOUND_LEVELS.map(([key, label]) => `<button type="button" data-level="${key}" aria-pressed="${p.level === key ? 'true' : 'false'}" onclick="App._setSoundLevel('${key}')">${label}</button>`).join('')}</div>
      <div class="cm-label"><span>เสียงที่ใช้ · แตะปุ่มเล่นเพื่อฟัง</span></div>
      <div class="cm-card">${rows}</div>
      <p class="cm-caption sound-note">ถ้าเครื่องอยู่ในโหมดเงียบ อาจไม่ได้ยินเสียง</p>`
  }

  App.openSoundSettings = function () {
    App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${MTIcons.glyph('chevL', 22)}</button><h2>เสียงตอบสนอง</h2></div>
      <div class="sub-scroll sound-calm">${App._soundBody()}</div>`)
  }

  const refreshSound = () => {
    const body = document.querySelector('#sub-screen.open .sound-calm')
    if (body) body.innerHTML = App._soundBody()
    App.renderMore?.()
  }
  App._setSoundOn = function (on) {
    const p = soundPrefs()
    S.settings.sounds = { on: !!on, level: p.level }
    persist('settings')
    refreshSound()
    if (on) window.MTSound?.play('tick')
  }
  App._setSoundLevel = function (level) {
    if (!SOUND_LEVELS.some(l => l[0] === level)) return
    S.settings.sounds = { on: soundPrefs().on, level }
    persist('settings')
    refreshSound()
    // The level is heard at once, even while sounds are off.
    window.MTSound?.play('tick', { preview: true, level })
  }
  App._previewSound = function (key, btn) {
    if (!window.MTSound?.play(key, { preview: true })) return toast('เครื่องนี้เล่นเสียงไม่ได้', 'info')
    const wave = btn?.closest('.sound-row')?.querySelector('.cm-wave')
    if (!wave) return
    wave.classList.remove('is-playing')
    void wave.offsetWidth
    wave.classList.add('is-playing')
    setTimeout(() => wave.classList.remove('is-playing'), key === 'tick' ? 160 : 420)
  }

  App._moreRowHtml = function (r) {
    const I = window.MTIcons
    const lead = I.tile(r.icon)
    const attrs = `${r.id ? ` id="${r.id}"` : ''}${r.keywords ? ` data-keywords="${esc(r.keywords)}"` : ''}`
    const main = `<span class="cm-row-main"><span class="cm-row-title${r.danger ? ' cm-out' : ''}">${esc(r.label)}</span>${r.desc || r.keepValue ? `<span class="cm-row-sub">${esc(r.desc || '')}</span>` : ''}</span>`
    if (r.toggle) {
      return `<div class="cm-row more-row"${attrs}>${lead}${main}<button type="button" class="cm-toggle" role="switch" aria-checked="${r.toggle.on ? 'true' : 'false'}" aria-label="${esc(r.toggle.label)}" onclick="${r.toggle.onclick}"></button></div>`
    }
    const value = r.value || r.keepValue ? `<span class="cm-row-value meta">${esc(r.value || '')}</span>` : ''
    return `<button type="button" class="cm-row more-row"${attrs} onclick="${r.onclick}">${lead}${main}${value}<span class="cm-chev">${I.glyph('chevR', 18)}</span></button>`
  }

  App._moreSectionHtml = function (sec) {
    if (sec.slot) return `<div data-more-slot="${sec.slot}"></div>`
    const data = sec.footer === 'data' ? `<p class="cm-caption more-data-status">${esc(App._moreDataStatus())}</p><input type="file" id="import-file-v5b" accept="application/json,.json" hidden onchange="App.importData(this)">` : ''
    return `<div class="cm-label more-sec-label"><span>${esc(sec.title)}</span></div><div class="cm-card more-card">${sec.rows.map(App._moreRowHtml).join('')}</div>${data}${sec.after || ''}`
  }

  App._moreDataStatus = function () {
    const meta = S.settings?.storageMeta || {}
    const when = (at, none) => at ? new Date(at).toLocaleString('th-TH') : none
    return `บันทึกเมื่อ ${when(meta.lastSavedAt, 'ยังไม่บันทึก')} · ส่งออกล่าสุด ${when(meta.lastExportedAt, 'ยังไม่เคยส่งออก')}`
  }

  App._renderMoreCalm = function (content) {
    const I = window.MTIcons
    const version = esc(window.MT_APP_VERSION || (typeof APP_VERSION !== 'undefined' ? APP_VERSION : ''))
    const footer = `<div class="more-calm-footer">${I.tile('wallet', { size: 'lg' })}<b>Financial Tracker</b><span class="cm-caption" onclick="App._tapDemoEntry?.()" title="เวอร์ชัน">${version}</span><a class="cm-caption" href="${window.MT_DEMO_MODE ? '../privacy.html' : './privacy.html'}">นโยบายความเป็นส่วนตัว</a></div>`

    // Rows that moved to other tabs: hidden here until a search matches one.
    // They carry no id, so a value update only ever finds the row on its own page.
    const elsewhere = [...App._moreCardSections().map(sec => ({ ...sec, title: 'ในแท็บกระเป๋า' })), { title: 'ในแท็บวางแผน', rows: App._morePlanSections().flatMap(sec => sec.rows) }, { title: 'ในแท็บรายงาน › สุขภาพ', rows: App._moreInsightSections().flatMap(sec => sec.rows) }]
      .map(sec => App._moreSectionHtml({ ...sec, rows: sec.rows.map(r => ({ ...r, id: '' })) })).join('')
    // A sync in the background repaints this page: keep what is being typed.
    const typed = content.querySelector('#more-search')
    const query = typed?.value || ''
    const focused = !!typed && document.activeElement === typed

    content.innerHTML = `<div class="more-calm">
      <div class="more-calm-header">
        <div class="more-title-row">
          <button type="button" class="wallet-head-btn more-back" aria-label="กลับ" onclick="App.closeSettings()">${I.glyph('chevL', 22)}</button>
          <h1 class="cm-title more-title">บัญชีและตั้งค่า</h1>
        </div>
        ${window.MTAuthSync?.accountCardHtml ? `<div class="cm-card more-card mt-account-card">${window.MTAuthSync.accountCardHtml()}</div>` : ''}
        <div class="search-field-wrap cm-search">
          ${I.glyph('search', 18)}
          <input class="cm-input more-search-input" id="more-search" type="search" placeholder="ค้นหาการตั้งค่าและเครื่องมือ" aria-label="ค้นหาการตั้งค่าและเครื่องมือ" autocomplete="off" value="${esc(query)}" oninput="App._syncSearchClear(this); App._filterMoreContent(this.value)">
          <button type="button" class="search-clear-btn" aria-label="ล้างการค้นหา"${query ? '' : ' hidden'} onclick="const input=this.parentElement.querySelector('input'); input.value=''; App._syncSearchClear(input); App._filterMoreContent(''); input.focus()">${I.glyph('x', 18)}</button>
        </div>
      </div>
      ${App._moreSettingsSections().map(App._moreSectionHtml).join('')}
      <div class="more-elsewhere">${elsewhere}</div>
      ${footer}
      <p class="cm-empty more-search-empty" hidden><b>ไม่พบสิ่งที่ค้นหา</b></p>
    </div>`
    if (query) App._filterMoreContent(query)
    if (focused) content.querySelector('#more-search').focus({ preventScroll: true })
  }

  App.renderMore = function () {
    const moreRenderStart = performance.now()
    window.MTBoot?.mark?.('app.renderMore.start')
    const content = document.getElementById('more-content')
    if (!content) return
    App._renderMoreCalm(content)
    App._headerB('page-more', { title: 'บัญชีและตั้งค่า' })
    window.MTBoot?.mark?.('app.renderMore.done', { duration: Math.round((performance.now() - moreRenderStart) * 10) / 10 })
  }

  App._filterMoreContent = function (q) {
    q = (q || '').toLowerCase().trim()
    const content = document.getElementById('more-content')
    if (!content) return
    content.querySelector('.more-calm')?.classList.toggle('is-searching', Boolean(q))
    const rows = [...content.querySelectorAll('.more-row')]
    const matches = row => [row.querySelector('.cm-row-title')?.textContent, row.querySelector('.cm-row-sub')?.textContent, row.dataset.keywords]
      .filter(Boolean).join(' ').toLowerCase().includes(q)
    rows.forEach(row => { row.style.display = !q || matches(row) ? '' : 'none' })
    content.querySelectorAll('.more-card').forEach(card => {
      const show = !q || [...card.querySelectorAll('.more-row')].some(row => row.style.display !== 'none')
      card.style.display = show ? '' : 'none'
      // The heading goes with its card.
      const label = card.previousElementSibling
      if (label?.matches('.more-sec-label')) label.style.display = show ? '' : 'none'
    })
    const empty = content.querySelector('.more-search-empty')
    if (empty) empty.hidden = !q || rows.some(row => row.style.display !== 'none')
  }

  // ── 4. Alert dedup ────────────────────────────────────────────────────

  // ── 5. Budget daily chip ──────────────────────────────────────────────
  // The chip is computed in renderDashboard from the same budget progress as
  // the budget screen and alerts (installments included), so all three show
  // one number. It used to be recomputed here without installments.

  // ── 6. Budget alert toasts ────────────────────────────────────────────

  function checkBudgetAlerts (month) {
    if (!S.settings?.notifications?.budget_alert_enabled) return
    const progress = Calc.getBudgetProgress?.(
      S.transactions || [], S.budgets || [],
      S.categories || { expense: [], income: [] }, month
    )
    if (!progress?.length) return

    if (!S.settings.budgetAlertSent) S.settings.budgetAlertSent = {}
    const allMonths = Object.keys(S.settings.budgetAlertSent).sort()
    if (allMonths.length > 2) {
      allMonths.slice(0, allMonths.length - 2).forEach(m => delete S.settings.budgetAlertSent[m])
    }
    if (!S.settings.budgetAlertSent[month]) S.settings.budgetAlertSent[month] = {}

    let anyNew = false
    progress.forEach(b => {
      const sent = S.settings.budgetAlertSent[month][b.categoryId] || []
      const used = Number(b.rawPct ?? b.pct) || 0   // b.pct stops at 100 for the bar
      if (used >= 100 && !sent.includes(100)) {
        toast(b.over === false ? `${b.label} ใช้งบครบแล้ว` : `${b.label} เกินงบแล้ว (ใช้ไป ${Math.round(used)}%)`, b.over === false ? 'warn' : 'error')
        S.settings.budgetAlertSent[month][b.categoryId] = [...sent, 100]
        anyNew = true
      } else if (used >= 80 && used < 100 && !sent.includes(80)) {
        toast(`${b.label} ใช้งบไปแล้ว ${Math.round(used)}%`, 'warn')
        S.settings.budgetAlertSent[month][b.categoryId] = [...sent, 80]
        anyNew = true
      }
    })
    if (anyNew) persist()
  }

  MTScreenHooks.register('transactionSave', 'budgets.capture-month', function (context) {
    context.metadata.transactionMonth = (S.tx?.date || getTODAY()).slice(0, 7)
  }, { phase:'before', priority:20 })

  // The save button turns green with a check while the sheet slides away (spec §4.3).
  MTScreenHooks.register('transactionSave', 'addtx.saved-check', function (context) {
    if (context.result !== true) return
    const btn = document.querySelector('#add-tx-content .tx-save-btn')
    if (!btn) return
    const amountText = (btn.textContent.match(/[+\u2212]?฿[\d,.]+/) || [''])[0]
    btn.classList.add('is-saved')
    btn.innerHTML = `${window.MTIcons?.glyph?.('check', 20) || ''}<span></span>`
    btn.querySelector('span').textContent = amountText ? `บันทึกแล้ว ${amountText}` : 'บันทึกแล้ว'
  }, { priority:30 })

  // Income gets the till sound (feedback sounds, off by default).
  MTScreenHooks.register('transactionSave', 'sounds.capture-type', function (context) {
    context.metadata.transactionType = S.tx?.type || ''
  }, { phase:'before', priority:21 })
  MTScreenHooks.register('transactionSave', 'sounds.till', function (context) {
    if (context.result !== true) return
    if (context.metadata.transactionType === 'income') window.MTSound?.play('till')
  }, { priority:40 })

  MTScreenHooks.register('transactionSave', 'budgets.check-after-save', function (context) {
    if (context.result !== true) return
    const txMonth = context.metadata.transactionMonth
    setTimeout(() => { try { checkBudgetAlerts(txMonth) } catch (_) {} }, 200)
  }, { priority:50 })
})()

// ── Sheet swipe-to-dismiss ──────────────────────────────────────────────────
;(function () {
  let _st = null, _sh = null, _ov = null

  // Full cleanup used on dismiss or cancel
  function _cleanup(sheet) {
    sheet.classList.remove('sheet-swiping')
    sheet.style.transform = ''
    sheet.style.transition = ''
    sheet.style.willChange = ''
  }

  // Partial reset used on spring-back: clear inline styles but KEEP sheet-swiping
  // so the mt-sheet-spring animation doesn't replay while the sheet is still open
  function _resetStyles(sheet) {
    sheet.style.transform = ''
    sheet.style.transition = ''
    sheet.style.willChange = ''
  }

  // Remove sheet-swiping before any overlay opens so spring animation plays fresh
  const _origOpen = App.openOverlay?.bind(App)
  App.openOverlay = function (id) {
    document.getElementById(id)?.querySelector('.sheet')?.classList.remove('sheet-swiping')
    _origOpen?.(id)
  }

  document.addEventListener('touchstart', e => {
    const t = e.target
    if (t.closest('button, .btn-icon, select, input, textarea')) return
    if (!t.closest('.sheet-handle, .sheet-header')) return
    const sheet = t.closest('.sheet')
    if (!sheet) return
    const overlay = sheet.closest('.overlay.open')
    if (!overlay) return
    // The transaction detail sheet has its own peek-to-full drag (txPeekSheet).
    if (sheet.classList.contains('tx-sheet-peekable')) return
    _sh = sheet
    _ov = overlay
    _st = { y: e.touches[0].clientY, t: Date.now() }
    sheet.classList.add('sheet-swiping')
    sheet.style.transition = 'none'
    sheet.style.willChange = 'transform'
  }, { passive: true })

  document.addEventListener('touchmove', e => {
    if (!_st || !_sh) return
    const dy = e.touches[0].clientY - _st.y
    _sh.style.transform = dy > 0 ? `translateY(${dy}px)` : ''
  }, { passive: true })

  document.addEventListener('touchend', e => {
    if (!_st || !_sh) return
    const dy = e.changedTouches[0].clientY - _st.y
    const vel = dy / Math.max(1, Date.now() - _st.t)
    const sheet = _sh, overlay = _ov
    _sh = _ov = _st = null

    // A quick flick still needs a real pull (48px), so a tap that drifts a
    // few pixels on the header never throws a half-filled form away.
    if (dy > sheet.offsetHeight * 0.6 || (vel > 0.2 && dy > 48)) {
      sheet.style.transition = 'transform 0.5s cubic-bezier(.32,.72,0,1)'
      void sheet.offsetHeight
      sheet.style.transform = 'translateY(110%)'
      setTimeout(() => {
        const isDynamic = overlay.querySelector('.overlay-backdrop')
          ?.getAttribute('onclick')?.includes('remove()')
        if (isDynamic) {
          overlay.remove()
        } else if (overlay.dataset.dynamic === '1') {
          _cleanup(sheet)
          try { App.closeDynamicSheet(overlay.id) } catch (_) {}
        } else {
          overlay.classList.remove('open')
          _cleanup(sheet)
          if (overlay.id === 'overlay-add-tx') try { App.closeAddTx() } catch (_) {}
          else try { App.closeOverlay(overlay.id) } catch (_) {}
        }
      }, 500)
    } else {
      // Spring back — keep sheet-swiping to suppress animation replay
      sheet.style.transition = 'transform 0.32s cubic-bezier(.32,.72,0,1)'
      void sheet.offsetHeight
      sheet.style.transform = ''
      setTimeout(() => _resetStyles(sheet), 320)
    }
  }, { passive: true })

  document.addEventListener('touchcancel', () => {
    if (_sh) _cleanup(_sh)
    _sh = _ov = _st = null
  }, { passive: true })
})()

