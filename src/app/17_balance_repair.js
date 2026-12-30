/* ============================================================
   V3.1 Financial Safety
   1. Balance reconciliation + repair tool (openBalanceRepairScreen)
   2. deleteMerchant with showConfirm (replaces base confirm())
   ============================================================ */
;(function() {
  const esc = MTSafeRender.escapeHtml
  const fmt = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const isInvestWalletForRepair = w => ['gold','crypto','fcd'].includes(String(w?.type || '').toLowerCase())
  const round2Repair = n => Math.round((Number(n) || 0) * 100) / 100
  const round8Repair = n => Math.round((Number(n) || 0) * 1e8) / 1e8

  // ── 1. Balance reconciliation ─────────────────────────────────

  App._computeWalletFlows = function() {
    return App._ledgerFlows()
  }

  function expectedWalletStateForRepair(w, flows) {
    if (isInvestWalletForRepair(w)) {
      const openingUnits = w.openingUnits !== undefined ? Number(w.openingUnits || 0) : null
      if (openingUnits === null) return { expectedBalance: null, expectedUnits: null }
      const expectedUnits = round8Repair(openingUnits + Number(flows.units?.[w.id] || 0))
      const price = typeof App._investmentUnitPriceV4 === 'function'
        ? Number(App._investmentUnitPriceV4(w) || 0)
        : Number(App._investmentUnitPriceTHB?.(w) || w.manualPrice || 0)
      return {
        expectedUnits,
        expectedBalance: round2Repair(expectedUnits * price),
      }
    }

    const openingBalance = w.openingBalance !== undefined ? Number(w.openingBalance || 0) : null
    if (openingBalance === null) return { expectedBalance: null, expectedUnits: null }
    return {
      expectedUnits: null,
      expectedBalance: round2Repair(openingBalance + Number(flows.cash?.[w.id] || 0)),
    }
  }

  App._snapshotOpeningBalances = function() {
    const flows = App._computeWalletFlows()
    S.wallets.forEach(w => {
      if (isInvestWalletForRepair(w)) {
        if (w.openingUnits === undefined) {
          w.openingUnits = round8Repair((Number(w.units || 0) - Number(flows.units?.[w.id] || 0)))
        }
        return
      }
      if (w.openingBalance === undefined) {
        w.openingBalance = round2Repair((Number(w.balance) || 0) - Number(flows.cash?.[w.id] || 0))
      }
    })
    persist()
  }

  App._rebuildWalletBalances = function() {
    const flows = App._computeWalletFlows()
    let fixed = 0
    S.wallets.forEach(w => {
      const expected = expectedWalletStateForRepair(w, flows)
      if (expected.expectedBalance === null) return
      if (isInvestWalletForRepair(w) && expected.expectedUnits !== null && Math.abs(expected.expectedUnits - Number(w.units || 0)) > 1e-8) {
        w.units = expected.expectedUnits
        fixed++
      }
      if (Math.abs(Number(expected.expectedBalance || 0) - Number(w.balance || 0)) > 0.01) {
        w.balance = expected.expectedBalance
        fixed++
      }
    })
    persist(); App.render()
    toast(fixed > 0 ? `แก้ไข ${fixed} กระเป๋าแล้ว` : 'ยอดทุกกระเป๋าถูกต้องแล้ว', fixed > 0 ? 'success' : 'info')
  }

  App._repairOneWallet = function(id) {
    const flows = App._computeWalletFlows()
    const w = S.wallets.find(x => x.id === id)
    if (!w) return
    const expected = expectedWalletStateForRepair(w, flows)
    if (expected.expectedBalance === null) return
    if (isInvestWalletForRepair(w) && expected.expectedUnits !== null) w.units = expected.expectedUnits
    w.balance = expected.expectedBalance
    persist()
    App.openBalanceRepairScreen()
    toast('แก้ไขยอดแล้ว', 'success')
  }

  App._resetOpeningBalances = function() {
    App.showConfirm({
      title: 'รีเซ็ต Baseline', danger: true,
      body: 'ล้าง Baseline ที่บันทึกไว้และตั้งใหม่จากยอดปัจจุบัน ยืนยัน?',
      confirmLabel: 'รีเซ็ต',
      onConfirm() {
        S.wallets.forEach(w => { delete w.openingBalance; delete w.openingUnits })
        App._snapshotOpeningBalances()
        App.openBalanceRepairScreen()
        toast('รีเซ็ต Baseline แล้ว', 'success')
      }
    })
  }

  App.openBalanceRepairScreen = function() {
    const flows = App._computeWalletFlows()
    const hasBaseline = S.wallets.some(w => isInvestWalletForRepair(w) ? w.openingUnits !== undefined : w.openingBalance !== undefined)
    if (!hasBaseline) {
      App.showConfirm({
        title: 'ตั้งค่า Baseline',
        body: 'บันทึกยอดตอนนี้เป็นจุดอ้างอิง ดำเนินการต่อ?',
        confirmLabel: 'ตั้งค่า',
        onConfirm() { App._snapshotOpeningBalances(); toast('บันทึก Baseline แล้ว', 'success') }
      })
      return
    }
    const rows = S.wallets.map(w => {
      const expectedState = expectedWalletStateForRepair(w, flows)
      const baseline = isInvestWalletForRepair(w)
        ? (w.openingUnits !== undefined ? Number(w.openingUnits || 0) : null)
        : (w.openingBalance !== undefined ? Number(w.openingBalance || 0) : null)
      const netFlow = isInvestWalletForRepair(w) ? Number(flows.units?.[w.id] || 0) : Number(flows.cash?.[w.id] || 0)
      const expected = expectedState.expectedBalance
      const current = Number(w.balance) || 0
      const gap = expected !== null ? Math.abs(expected - current) : 0
      const unitGap = expectedState.expectedUnits !== null ? Math.abs(Number(expectedState.expectedUnits || 0) - Number(w.units || 0)) : 0
      return { w, netFlow, baseline, expected, current, gap, unitGap, expectedUnits: expectedState.expectedUnits }
    })
    const anyGap = rows.some(r => r.gap > 0.01 || r.unitGap > 1e-8)
    // Calm Minimal balance repair: summary → wallet rows (mismatches first)
    // → fix all / reset baseline. Same repair handlers as the legacy screen.
    const I = window.MTIcons
    const off = r => r.gap > 0.01 || r.unitGap > 1e-8
    const sorted = rows.slice().sort((a, b) => Number(off(b)) - Number(off(a)))
    const offCount = rows.filter(off).length
    const units = n => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 8 })
    const rowHtml = r => {
      const bad = off(r)
      const sub = r.expected === null
        ? 'ยังไม่มี baseline'
        : `เก็บไว้ ${fmt(r.current)} · คำนวณ ${fmt(r.expected)}${r.expectedUnits !== null ? ` · ${units(r.expectedUnits)} หน่วย` : ''}`
      const badge = bad
        ? `<span class="cm-badge expense">ต่าง ${fmt(r.gap)}${r.unitGap > 1e-8 ? ` · ${units(r.unitGap)} หน่วย` : ''}</span>`
        : '<span class="cm-badge income">ตรง</span>'
      return `<div class="cm-row repair-row${bad ? ' is-off' : ''}" data-wallet-id="${esc(r.w.id)}">${I.tile(I.iconFor(r.w, 'wallet'), { size: 'sm' })}<div class="cm-row-main"><span class="cm-row-title">${esc(r.w.name)}</span><span class="cm-row-sub">${sub}</span><span>${badge}</span></div>${bad ? `<button type="button" class="cm-btn ghost mini" onclick="App._repairOneWallet(${MTSafeRender.jsArg(r.w.id)})">แก้ไข</button>` : ''}</div>`
    }
    App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button><h2>ตรวจสอบยอดคงเหลือ</h2></div>
      <div class="sub-scroll repair-calm">
        <div class="cm-card repair-summary">${I.tile(anyGap ? 'warn' : 'success')}<div><b>${anyGap ? `${offCount} กระเป๋ายอดไม่ตรง` : 'ยอดทุกกระเป๋าตรงกัน'}</b><p class="cm-caption">เทียบยอดที่เก็บไว้กับยอดที่คำนวณจาก baseline + รายการทั้งหมด</p></div></div>
        <div class="cm-label"><span>กระเป๋า</span><span>${rows.length} รายการ</span></div>
        <div class="cm-card repair-list">${sorted.map(rowHtml).join('')}</div>
        <div class="repair-actions">
          ${anyGap ? '<button type="button" class="cm-btn" onclick="App._rebuildWalletBalances();App.closeSubScreen()">แก้ทั้งหมด</button>' : ''}
          <button type="button" class="cm-btn outline" onclick="App._resetOpeningBalances()">รีเซ็ต Baseline ใหม่</button>
        </div>
      </div>`)
  }

  // ── Calm Minimal storage (atlas "พื้นที่จัดเก็บ"): usage hero against the
  // ~5 MB browser storage, the biggest items with a bar each, same free-up action.
  const STORAGE_LABELS_CALM = {
    mt_transactions: ['รายการ', 'clipboard'],
    mt_local_backup_snapshots: ['สำรองอัตโนมัติในเครื่อง', 'cloudok'],
    mt_pre_import_backup: ['สำรองก่อนนำเข้า (ค้างจากเวอร์ชันเก่า)', 'import'],
    mt_wallets: ['กระเป๋าเงิน', 'wallet'],
    mt_categories: ['หมวดหมู่', 'tag'],
    mt_settings: ['การตั้งค่า', 'sliders'],
    mt_reward_ledger: ['ประวัติคะแนนและเงินคืน', 'cashback'],
    mt_cc_benefit_rules: ['กฎสิทธิประโยชน์บัตร', 'card'],
    mt_cc_benefits: ['สิทธิประโยชน์บัตร', 'card'],
    mt_market_prices: ['ราคาตลาด', 'invest'],
    mt_net_worth_snapshots: ['สแนปช็อตมูลค่า', 'summary'],
    mt_investment_snapshots: ['สแนปช็อตการลงทุน', 'invest'],
    mt_ai_insight_store: ['ข้อมูลผู้ช่วย', 'sparkle'],
    mt_monthly_financial_features: ['ข้อมูลย้อนหลังของผู้ช่วย', 'summary'],
    mt_recurring: ['รายการประจำ', 'recurring'],
    mt_upcoming_bills: ['รายการรอจ่าย', 'calendar'],
    mt_merchants: ['ร้านค้า', 'store'],
    mt_budgets: ['งบประมาณ', 'budget'],
    mt_goals: ['เป้าหมาย', 'target'],
    mt_privileges: ['สิทธิพิเศษ', 'privilege'],
    mt_crypto_transactions: ['รายการคริปโต', 'crypto'],
    mt_crypto_holdings: ['เหรียญที่ถือ', 'crypto'],
    mt_split_bills: ['หารบิล', 'split'],
    mt_loans: ['เงินให้ยืม', 'loan'],
    mt_boot_last_log: ['บันทึกการเปิดแอป', 'clock'],
    mt_financial_memory: ['ความจำการเงิน', 'memory'],
    mt_financial_life_plans: ['แผนชีวิต', 'compass'],
    mt_financial_action_log: ['บันทึกการกระทำของผู้ช่วย', 'review'],
    mt_financial_profile: ['โปรไฟล์ผู้ช่วย', 'user'],
    mt_financial_recommendation_feedback: ['ความเห็นต่อคำแนะนำ', 'chat'],
    mt_finance_feature_store_meta: ['สถานะข้อมูลย้อนหลัง', 'summary'],
    mt_income_budgets: ['งบรายรับ', 'budget'],
    mt_split_people: ['คนหารบิล', 'people'],
    mt_credit_limit_groups: ['กลุ่มวงเงินบัตร', 'card'],
    mt_reward_accounts: ['บัญชีคะแนน', 'cashback'],
    mt_crypto_assets: ['รายชื่อเหรียญ', 'crypto'],
    mt_bnpl_plans: ['แผน BNPL', 'installment'],
    mt_migrations: ['สถานะการอัปเกรดข้อมูล', 'wrench'],
  }
  const STORAGE_QUOTA_CALM = 5 * 1024 * 1024

  function openStorageCalm(report) {
    const I = window.MTIcons
    const e = MTSafeRender.escapeHtml
    const size = n => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(0.1, n / 1024).toFixed(1)} KB`
    const rows = report.rows.slice(0, 12)
    const top = Math.max(1, ...rows.map(r => r.bytes))
    const used = Math.min(100, report.totalBytes / STORAGE_QUOTA_CALM * 100)
    const tone = used >= 90 ? 'over' : used >= 70 ? 'warn' : 'ink'
    const row = r => {
      const [label, tile] = STORAGE_LABELS_CALM[r.key] || [r.key, 'database']
      const pct = r.bytes / top * 100
      return `<div class="cm-row st-row">${I.tile(tile, { size: 'sm' })}<div class="cm-row-main"><div class="st-head"><span class="cm-row-title">${e(label)}</span><b class="cm-num">${size(r.bytes)}</b></div><div class="cm-meter ink" role="progressbar" aria-label="${e(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="--v:${pct.toFixed(1)}%"></i></div></div></div>`
    }
    App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button><h2>พื้นที่จัดเก็บ</h2></div>
      <div class="sub-scroll st-calm">
        <section class="st-hero">
          <span class="cm-caption">ใช้ไป</span>
          <div class="cm-hero">${size(report.totalBytes)}</div>
          <p class="cm-caption">จากประมาณ 5 MB ที่เบราว์เซอร์ให้แอปเก็บในเครื่อง</p>
          <div class="cm-meter ${tone}" role="progressbar" aria-label="พื้นที่ที่ใช้" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(used)}"><i style="--v:${used.toFixed(1)}%"></i></div>
        </section>
        ${used >= 90 ? `<div class="cm-banner error st-banner">${I.glyph('warn', 18)}<span>พื้นที่ใกล้เต็ม บันทึกข้อมูลใหม่อาจไม่สำเร็จ ลองล้างสำรองในเครื่อง</span></div>` : ''}
        <div class="cm-label"><span>ใช้พื้นที่มากที่สุด</span></div>
        <div class="cm-card st-list">${rows.map(row).join('')}</div>
        <button type="button" class="cm-btn ghost st-free" onclick="App._freeUpStorageNow()">ล้างสำรองในเครื่องเพื่อคืนพื้นที่</button>
        <p class="cm-caption st-note">ไม่ลบข้อมูลการเงินของคุณ · แนะนำให้ส่งออกข้อมูล (JSON) เก็บไว้ก่อน</p>
      </div>`)
  }

  App.openStorageDiagnostics = function() {
    const report = Storage.getUsageReport()
    return openStorageCalm(report)
  }

  App._freeUpStorageNow = function() {
    App.showConfirm?.({
      title: 'ล้าง Backup ในเครื่อง',
      body: 'จะลบสำเนา backup อัตโนมัติที่เก็บไว้ในเครื่อง (ไม่ใช่ข้อมูลการเงินจริง) เพื่อคืนพื้นที่ว่าง แนะนำให้ส่งออกข้อมูล JSON ไว้ก่อน',
      confirmLabel: 'ล้างเลย',
      danger: true,
      onConfirm() {
        const freed = Storage.freeUpEmergencySpace?.() || []
        toast(freed.length ? `คืนพื้นที่แล้ว (ลบ ${freed.length} รายการ)` : 'ไม่มีอะไรให้ล้างเพิ่มแล้ว', freed.length ? 'success' : 'warn')
        App.openStorageDiagnostics()
      },
    })
  }

  App.deleteMerchant = function(id) {
    const idx = (S.merchants || []).findIndex(x => x.id === id)
    if (idx < 0) return
    const removed = S.merchants.splice(idx, 1)[0]
    App.openMerchantScreen()
    App._withUndo(`ลบ "${removed.name}" แล้ว`, () => {
      S.merchants.splice(idx, 0, removed)
      App.openMerchantScreen()
    }, () => persist())
  }

})();

