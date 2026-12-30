/* ============================================================
   Credit Cards / Benefits / Rewards
   Credit-card settings, reward books, credit limits, due/statement logic
   ============================================================ */

/* ============================================================
   Credit-card benefits + reward capture
   Benefit rules, reward confirmation, and credit-card wallet UI
   ============================================================ */
;(function() {
  const esc = MTSafeRender.escapeHtml
  const jsArg = MTSafeRender.jsArg
  // Whole baht without “.00”, the same as Calc.fmt elsewhere (P3-4).
  const fmt = n => { const v = Number(n || 0); return v.toLocaleString('th-TH', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits:2 }) }
  const money = n => `฿${fmt(n)}`
  const walletById = id => (S.wallets || []).find(w => w.id === id)
  // Shared with the benefit-rules IIFE — needed by createPromotionDraft
  function parseRuleNumber(value, fallback = null) {
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? n : fallback
  }

  function normalizeTrackChannels(trigger = {}, rule = {}) {
    const legacyChannel = trigger.trackChannel || rule.unlockCondition?.channel || ''
    const raw = Array.isArray(trigger.trackChannels) ? trigger.trackChannels : (legacyChannel ? [legacyChannel] : [])
    return [...new Set(raw.map(v => String(v || '').trim()).filter(Boolean))]
  }

  function getTriggerTrackChannels(trigger = {}) {
    return normalizeTrackChannels(trigger)
  }

  function channelMatchesAny(ruleChannels = [], txChannel = '') {
    const channels = Array.isArray(ruleChannels) ? ruleChannels.filter(Boolean) : []
    if (!channels.length) return true
    return channels.some(value => {
      if (typeof App._channelMatches === 'function') return App._channelMatches(value, txChannel)
      const left = String(value || '').trim().toLowerCase()
      const right = String(txChannel || '').trim().toLowerCase()
      if (!left || left === 'any') return true
      return left === right
    })
  }

  function formatTrackChannelLabel(channels = []) {
    const values = Array.isArray(channels) ? channels.filter(Boolean) : []
    if (!values.length) return ''
    const opts = App.getBenefitChannelOptions?.() || []
    return values.map(value => opts.find(([v]) => v === value)?.[1] || value).join(', ')
  }

  function humanizeFetchError(msg) {
    const m = String(msg || '').toLowerCase()
    if (!msg || m === 'unknown') return 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ กรุณาลองใหม่'
    if (/fetch|network|failed to fetch|networkerror/i.test(m)) return 'ไม่สามารถเชื่อมต่ออินเทอร์เน็ตได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองใหม่'
    if (/timeout|abort|aborted/i.test(m)) return 'ใช้เวลานานเกินไป (timeout) — เว็บไซต์อาจช้าหรือไม่ตอบสนอง ลองใหม่อีกครั้ง'
    if (/http 429|429/i.test(m)) return 'เซิร์ฟเวอร์ยุ่งอยู่ ลองใหม่สักครู่'
    if (/http 403|403/i.test(m)) return 'เว็บไซต์ไม่อนุญาตให้ดึงข้อมูล (403 Forbidden)'
    if (/http 404|404/i.test(m)) return 'ไม่พบหน้าเว็บนี้ (404) — ลิงก์อาจผิดหรือหมดอายุแล้ว'
    if (/http 5\d\d|500|502|503|504/i.test(m)) return 'เว็บไซต์มีปัญหาชั่วคราว กรุณาลองใหม่ในภายหลัง'
    if (/cors|cross.?origin/i.test(m)) return 'เว็บไซต์ไม่อนุญาตให้แอปอื่นดึงข้อมูล (CORS)'
    if (/not defined|is not a function|cannot read/i.test(m)) return 'เกิดข้อผิดพลาด ลองรีโหลดแอปดู'
    if (/gemini error|endpoint http/i.test(m)) return 'โหลดข้อมูลไม่ได้ ลองอีกครั้ง'
    if (/น้อยเกินไป|เนื้อหาน้อย/i.test(m)) return 'ดึงเนื้อหาจากหน้าเว็บได้น้อยเกินไป ลองใช้ลิงก์หน้าโปรโมชันโดยตรง'
    // Fallback: ตัดชื่อ function ออกถ้ายังมีติดมา
    return m.replace(/[a-z_][a-z0-9_]*\s+is not (a function|defined)/gi, 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง').slice(0, 120)
  }
  const persist = () => { try { return App.saveAll?.('credit-card-benefits') === true } catch (_) { return false } }
  const notify = (msg, type = 'info') => { try { App.showToast?.(msg, type) || toast(msg, type) } catch (_) {} }
  const genId = () => (typeof Calc?.genId === 'function' ? Calc.genId() : (Date.now().toString(36) + Math.random().toString(36).slice(2)))

  // ═══════════════════════════════════════════════════════════════════
  // Benefit rule screen + statement settings
  // ═══════════════════════════════════════════════════════════════════
  // Billing-cycle fields (ccb-* ids read by App.saveCCBenefit), shared by the
  // legacy accordion and the Calm cycle sheet.
  function ccCycleInfo(w) {
    const _dueMode        = w.dueDateMode === 'fixedDay' ? 'fixedDay' : 'afterCycle'
    const _fixedDueDay    = Number(w.fixedDueDay) || 23
    const _holidayShiftOn = w.holidayShiftEnabled !== false
    const _defaultsOn     = w.includeDefaultHolidays !== false
    const _customStr      = Array.isArray(w.customHolidays) ? w.customHolidays.join('\n') : ''
    const cycleSummary = w.cycleDay
      ? `ตัดวันที่ ${w.cycleDay}${_dueMode === 'fixedDay' ? ` · ชำระวันที่ ${_fixedDueDay} ของเดือนถัดไป` : w.dueAfterCycleDays ? ` · ชำระใน ${w.dueAfterCycleDays} วัน` : ''}`
      : 'ยังไม่ได้ตั้งค่า'
    const fieldsHtml = `        <div class="form-group"><label class="form-label">วันตัดรอบบัญชี</label>${App._cycleRulerHtml('ccb-cycleDay', w.cycleDay, '_refreshCCBDueDatePreview')}</div>
        <div class="benefit-form-grid">
          <div class="form-group"><label class="form-label">ชำระหลังวันตัดยอดกี่วัน</label><input class="form-input" type="number" inputmode="numeric" step="1" min="1" max="30" id="ccb-dueAfterCycleDays" value="${w.dueAfterCycleDays || ''}" placeholder="1–30" oninput="App._refreshCCBDueDatePreview?.()"></div>
        </div>
        <div class="form-group" style="margin-top:4px">
          <label class="form-label">วิธีคำนวณวันชำระ</label>
          <div class="v5-limit-mode-tabs" id="ccb-due-mode-tabs">
            <button type="button" class="v5-lm-tab${_dueMode==='afterCycle'?' active':''}" onclick="App._selectCCBDueDateMode('afterCycle')">หลังวันตัดรอบ X วัน</button>
            <button type="button" class="v5-lm-tab${_dueMode==='fixedDay'?' active':''}" onclick="App._selectCCBDueDateMode('fixedDay')">วันที่กำหนดของเดือนถัดไป</button>
          </div>
          <input type="hidden" id="ccb-due-date-mode" value="${_dueMode}">
        </div>
        <div id="ccb-due-fixed-block" style="${_dueMode==='fixedDay'?'':'display:none'}">
          <div class="form-group">
            <label class="form-label">วันกำหนดชำระในทุก ๆ เดือน</label>
            <input class="form-input" type="number" inputmode="numeric" id="ccb-fixed-due-day" min="1" max="31" value="${_fixedDueDay}" placeholder="(1–31)" oninput="App._refreshCCBDueDatePreview?.()">
            <div class="form-hint">หากเกินจำนวนวันในเดือนนั้น ระบบจะใช้วันสุดท้ายของเดือนแทน</div>
          </div>
          <div class="form-group">
            <label class="cc-toggle-row">
              <input type="checkbox" id="ccb-holiday-shift" ${_holidayShiftOn?'checked':''} onchange="App._refreshCCBDueDatePreview?.()">
              <span><strong style="font-weight: 600 !important;">เลื่อนวันชำระเป็นวันทำการก่อนหน้า</strong><br><small>หากตรงกับวันเสาร์–อาทิตย์หรือวันหยุดธนาคาร</small></span>
            </label>
          </div>
          <div class="form-group">
            <label class="cc-toggle-row">
              <input type="checkbox" id="ccb-default-holidays" ${_defaultsOn?'checked':''} onchange="App._refreshCCBDueDatePreview?.()">
              <span>
                <strong style="font-weight: 600 !important;">ใช้รายการวันหยุดธนาคารไทย</strong>
                <br><small id="ccb-holidays-meta">${(() => {
                  const meta = App._getThaiHolidayMeta?.()
                  if (!meta) return 'ปีใหม่ • สงกรานต์ • แรงงาน • พ่อ • แม่ ฯลฯ'
                  return App._thaiHolidayCoverageText(meta)
                })()}</small>
              </span>
            </label>
          </div>
          <div class="form-group">
            <label class="form-label">วันหยุดเพิ่มเติม (ไม่บังคับ)</label>
            <textarea class="form-input" id="ccb-custom-holidays" rows="2" placeholder="เช่น 2026-05-13 หรือ 12-31" oninput="App._refreshCCBDueDatePreview?.()">${esc(_customStr)}</textarea>
            <div class="form-hint">YYYY-MM-DD หรือ MM-DD — คั่นด้วย comma หรือขึ้นบรรทัดใหม่</div>
          </div>
        </div>
        <div id="ccb-due-preview" class="form-hint cc-due-preview" style="margin-top:8px"></div>`
    return { cycleSummary, fieldsHtml }
  }

  // ── Calm Minimal card benefits (atlas "สิทธิประโยชน์บัตร" / "เมนูกฎ" /
  // "คัดลอกกฎ"). One row per rule: tile · name · what it gives · earned this
  // cycle, with the on/off switch as the row's one action; tapping the row
  // opens the rule menu (edit, copy, matching items, caps, pause, delete).
  // The billing-cycle accordion becomes the card row, which opens a sheet with
  // the same ccb-* fields that App.saveCCBenefit reads.
  const BENEFIT_TILE = { cashback: 'cashback', points: 'star', both: 'gift', discount: 'tag' }
  const plainNum = n => Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 })

  function benefitRateCalm(rule) {
    const cb = rule.cashback || {}, pt = rule.points || {}, dc = rule.discount || {}
    const cash = cb.mode === 'fixed' && cb.fixedAmount ? `เงินคืน ${money(cb.fixedAmount)}` : cb.rate ? `เงินคืน ${plainNum(cb.rate)}%${cb.everyBaht ? ` คืนทุก ${money(cb.everyBaht)}` : ''}` : ''
    const points = pt.bahtPerPoint ? `ทุก ${plainNum(pt.bahtPerPoint)} บาท = ${plainNum(pt.multiplier || 1)} คะแนน` : ''
    const disc = dc.mode === 'fixed' && dc.fixedAmount ? `ส่วนลด ${money(dc.fixedAmount)}` : dc.rate ? `ส่วนลด ${plainNum(dc.rate)}%` : ''
    if (rule.type === 'points') return points
    if (rule.type === 'discount') return disc
    if (rule.type === 'both') return [cash, points].filter(Boolean).join(' + ')
    return cash
  }

  function benefitScopeCalm(rule) {
    const cond = rule.suggestedConditions || {}
    const catLabels = new Map((S.categories?.expense || []).map(c => [c.id, c.label]))
    const channelLabels = new Map((App.getBenefitChannelOptions?.() || []).map(([v, l]) => [v, l]))
    const merchants = (cond.merchants || []).filter(Boolean)
    const cats = (cond.categories || []).map(id => catLabels.get(id) || id).filter(Boolean)
    const channels = (cond.channels || []).map(v => channelLabels.get(v) || v).filter(Boolean)
    const list = merchants.length ? merchants : cats.length ? cats : channels
    if (!list.length) return 'ทุกยอดใช้จ่าย'
    return list.length > 3 ? `${list.slice(0, 3).join(', ')} +${list.length - 3}` : list.join(', ')
  }

  function benefitCycleCalm(cardId, rule) {
    const today = getTODAY()
    const cycle = App.getBenefitRuleSheetCyclePeriod?.(cardId, today, rule) || App.getCyclePeriodForDate?.(cardId, today, rule) || { start: today, end: today }
    const usage = App.getRuleCycleUsage?.(rule.id, cardId, cycle.start, cycle.end, '', getTriggerTrackChannels(rule.rewardTrigger || {}), '', '', rule) || {}
    const isPoints = rule.type === 'points'
    const earned = isPoints ? Number(usage.pointsUsedBefore || 0) : rule.type === 'discount' ? Number(usage.discountUsedBefore || 0) : Number(usage.cashbackUsedBefore || 0)
    const triggerAmt = rule.rewardTrigger?.mode === 'cycle_spend_threshold' ? Number(rule.rewardTrigger?.thresholdAmount || 0) : 0
    const trackSpent = Number(usage.trackChannelSpendBefore || 0)
    const cap = Number(rule.limits?.maxRewardAmountPerCycle || 0)
    const fmtReward = n => isPoints ? `${Math.floor(Number(n || 0)).toLocaleString('th-TH')} คะแนน` : money(n)
    return { earned, cap, locked: triggerAmt > 0 && trackSpent < triggerAmt, remainToUnlock: Math.max(0, triggerAmt - trackSpent), fmtReward }
  }

  function benefitRuleRowCalm(cardId, rule) {
    const I = window.MTIcons
    const on = rule.active !== false
    const st = benefitCycleCalm(cardId, rule)
    const sub = [benefitRateCalm(rule), benefitScopeCalm(rule)].filter(Boolean).join(' · ')
    const earnedLine = st.earned > 0 ? `ได้ ${st.fmtReward(st.earned)} รอบนี้` : ''
    const meter = st.cap > 0
      ? (() => {
        const capPct = st.cap ? (st.earned / st.cap) * 100 : 0
        return `<div class="cm-row-sub benefit-cap">${App._cmRing(capPct, { size: 32, aria: `ใช้เพดานรอบนี้ ${Math.round(capPct)}%`, tone: capPct >= 100 ? 'income' : 'primary', key: `cap:${cardId}:${rule.id}:${Math.round(capPct)}` })}<span>${esc(`${st.fmtReward(st.earned)} จากเพดาน ${st.fmtReward(st.cap)}/รอบ`)}</span></div>`
      })()
      : earnedLine ? `<div class="cm-row-sub">${esc(earnedLine)}</div>` : ''
    const badges = [
      on ? '' : '<span class="cm-badge">ปิดอยู่</span>',
      rule.isBaseRule ? '<span class="cm-badge">สิทธิ์พื้นฐาน</span>' : '',
      on && st.locked ? `<span class="cm-badge amber">${esc(`ใช้อีก ${money(st.remainToUnlock)} จึงได้สิทธิ์`)}</span>` : '',
    ].filter(Boolean).join('')
    return `<div class="cm-row benefit-rule-row${on ? '' : ' is-off'}" role="button" tabindex="0" data-rule-id="${esc(rule.id)}" aria-label="${esc(rule.name || 'กฎ')} ตัวเลือกเพิ่มเติม" onclick="App._ccBenefitRuleActionsCalm(${jsArg(rule.id)})">
      ${I.tile(BENEFIT_TILE[rule.type] || 'cashback')}
      <div class="cm-row-main"><div class="cm-row-title">${esc(rule.name || 'ไม่ระบุชื่อ')}</div>${sub ? `<div class="cm-row-sub">${esc(sub)}</div>` : ''}${meter}${badges ? `<div class="cm-row-badges">${badges}</div>` : ''}</div>
      <button type="button" class="cm-toggle" role="switch" aria-checked="${on}" aria-label="${on ? 'ปิดกฎนี้' : 'เปิดกฎนี้'}" onclick="event.stopPropagation();App.toggleCCBenefitRule(${jsArg(rule.id)})"></button>
    </div>`
  }

  function openCCBenefitScreenCalm(cardId, w, rules, cycleSummary, backCall) {
    const I = window.MTIcons
    const jc = jsArg(cardId)
    const list = rules.length
      ? `<div class="benefit-calm-head"><span class="cm-caption">กฎที่ใช้อยู่</span><span class="cm-caption">${rules.length} กฎ</span></div>
        <div class="cm-card benefit-calm-list">${rules.map(rule => benefitRuleRowCalm(cardId, rule)).join('')}</div>
        <p class="cm-caption benefit-calm-hint">แตะกฎเพื่อแก้ คัดลอก ดูรายการ หรือลบ</p>`
      : `<div class="cm-empty">${I.tile('gift', { size: 'xl' })}<b>ยังไม่มีกฎสิทธิประโยชน์</b><p>เพิ่มเงินคืนหรือคะแนนของบัตรใบนี้ แอปจะคำนวณให้ทุกครั้งที่บันทึกรายการ</p><button type="button" class="cm-btn sm" onclick="App.openCCBenefitRuleForm(${jc})">${I.glyph('plus', 18)}เพิ่มกฎ</button></div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="${backCall}">${I.glyph('chevL', 22)}</button>
        <h2>สิทธิประโยชน์บัตร</h2>
        <button type="button" class="cm-btn ghost sm benefit-calm-import" onclick="App.openCCBenefitImportDialog(${jc})">วางลิงก์</button>
        <button type="button" class="btn-icon" aria-label="เพิ่มกฎ" onclick="App.openCCBenefitRuleForm(${jc})">${I.glyph('plus', 22)}</button>
      </div>
      <div class="sub-scroll benefit-calm">
        <div class="cm-card benefit-calm-card">
          <div class="cm-row" role="button" tabindex="0" aria-label="ตั้งค่ารอบบัญชีบัตร" onclick="App._openCCCycleSheetCalm(${jc})">
            ${I.tile(I.iconFor(w, 'card'))}
            <div class="cm-row-main"><div class="cm-row-title">${esc(w.name || 'บัตรเครดิต')}</div><div class="cm-row-sub">${esc(w.cycleDay ? cycleSummary : 'ยังไม่ได้ตั้งรอบบัญชี แตะเพื่อตั้ง')}</div></div>
            <span class="cm-chev">${I.glyph('chevR', 18)}</span>
          </div>
        </div>
        ${list}
      </div>`)
  }

  App._openCCCycleSheetCalm = function(cardId) {
    const w = walletById(cardId)
    if (!w) return
    const { fieldsHtml } = ccCycleInfo(w)
    App.openDynamicSheet('cc-cycle-sheet', 'รอบบัญชีบัตร', `<div class="cc-cycle-calm">${fieldsHtml}</div>`,
      `<button type="button" class="cm-btn sm" onclick="App.saveCCBenefit(${jsArg(cardId)})">บันทึก</button>`)
    try { App._refreshCCBDueDatePreview?.() } catch (_) {}
  }

  App._ccBenefitRuleActionsCalm = function(ruleId) {
    const rule = (S.ccBenefitRules || []).find(r => r.id === ruleId)
    if (!rule) return
    const cardId = rule.cardId
    const card = walletById(cardId) || {}
    const on = rule.active !== false
    const limits = rule.limits || {}
    const hasCapBreakdown = ['maxRewardAmountPerMerchantPerCycle', 'maxEligibleSpendPerMerchantPerCycle', 'maxRewardAmountPerChannelPerCycle', 'maxEligibleSpendPerChannelPerCycle'].some(k => Number(limits[k] || 0) > 0)
    App.openActionSheet({
      title: rule.name || 'กฎสิทธิประโยชน์',
      sub: card.name || '',
      actions: [
        { label: 'แก้ไขกฎ', icon: 'edit', run: () => App.openCCBenefitRuleForm(cardId, rule.id) },
        { label: 'คัดลอกไปบัตรอื่น', icon: 'copy', run: () => App.openCCBenefitRuleCopyDialog(cardId, rule.id) },
        { label: 'ดูรายการที่เข้าเงื่อนไข', icon: 'list', run: () => App.openRuleTransactionsSheet(rule.id, cardId) },
        hasCapBreakdown ? { label: 'ดูเพดานรายร้าน / ช่องทาง', icon: 'chart', run: () => App.openBenefitCapBreakdownSheet(rule.id, cardId) } : null,
        { label: on ? 'ปิดกฎชั่วคราว' : 'เปิดใช้กฎนี้', icon: on ? 'eyeOff' : 'eye', run: () => App.toggleCCBenefitRule(rule.id) },
        { label: 'ลบกฎ', icon: 'trash', tone: 'text danger', run: () => App.deleteCCBenefitRule(rule.id) },
      ].filter(Boolean),
    })
  }

  // Copy: with no other card there is nothing to pick, so say how to go on.
  function openCCBenefitRuleCopyCalm(cardId, sourceCard, sourceRules, targetCards) {
    const I = window.MTIcons
    const what = sourceRules.length === 1 ? `"${sourceRules[0].name || 'กฎนี้'}"` : `${sourceRules.length} กฎ`
    if (!targetCards.length) {
      App.showConfirm({
        title: 'ต้องมีบัตรอีกใบก่อนคัดลอก',
        icon: 'card',
        body: `ตอนนี้มี ${sourceCard.name || 'บัตรนี้'} ใบเดียว เพิ่มบัตรเครดิตอีกใบแล้วกลับมาคัดลอก ${what} ได้`,
        cancelLabel: 'ปิด',
        confirmLabel: 'เพิ่มบัตรเครดิต',
        onConfirm: () => { App.openWalletForm(null); App._selectWalletType?.('credit') },
      })
      return
    }
    const rows = targetCards.map(card => `<label class="cm-row ccbr-copy-row">
        ${I.tile(I.iconFor(card, 'card'))}
        <span class="cm-row-main"><span class="cm-row-title">${esc(card.name || 'บัตรเครดิต')}</span></span>
        <input type="checkbox" class="ccbr-copy-target" value="${esc(card.id)}" aria-label="คัดลอกไป ${esc(card.name || 'บัตรเครดิต')}">
      </label>`).join('')
    App.openDynamicSheet('cc-benefit-rule-copy-dialog', 'คัดลอกกฎ', `<div class="ccbr-copy-calm">
        <p class="cm-hint">คัดลอก ${esc(what)} จาก ${esc(sourceCard.name || 'บัตรนี้')} เป็นกฎใหม่บนบัตรที่เลือก กฎเดิมของบัตรนั้นไม่ถูกแทนที่</p>
        <span class="form-label">เลือกบัตรปลายทาง</span>
        <div class="cm-card">${rows}</div>
      </div>`,
      `<button type="button" class="cm-btn sm" onclick="App.copyCCBenefitRulesToCards(${jsArg(cardId)},${jsArg(sourceRules.map(rule => rule.id).join(','))})">คัดลอก</button>`)
  }

  App.openCCBenefitScreen = function(cardId) {
    App.ensureCCBenefitRulesState?.()
    const w = walletById(cardId) || {}
    const rules = App.getCreditCardBenefitRules(cardId)
    const { cycleSummary, fieldsHtml: cycleFields } = ccCycleInfo(w)
    const _ccBenefitBack = App._ccBenefitScreenReturn === 'overview'
      ? `App._ccBenefitScreenReturn=null;App.openCCBenefitOverviewScreen()`
      : `App.openCCDetail(${jsArg(cardId)})`
    return openCCBenefitScreenCalm(cardId, w, rules, cycleSummary, _ccBenefitBack)
  }

  App._benefitRuleTemplate = function(template = 'base_cashback', cardId = '') {
    const base = { cardId, active: true, allowStacking: true, isBaseRule: false, priority: 0 }
    if (template === 'base_points') return { ...base, name: 'คะแนนพื้นฐาน', type: 'points', description: 'สิทธิ์พื้นฐานของบัตร', points: { bahtPerPoint: 25, multiplier: 1, multiplierMode: 'total' }, allowStacking: true, isBaseRule: true, priority: 10 }
    if (template === 'cashback_targeted') return { ...base, name: 'เงินคืนตามหมวด', type: 'cashback', cashback: { mode: 'percent', rate: 10 }, allowStacking: false }
    if (template === 'points_targeted') return { ...base, name: 'คะแนนพิเศษ', type: 'points', points: { bahtPerPoint: 25, multiplier: 5, multiplierMode: 'total' }, allowStacking: true }
    if (template === 'instant_discount') return { ...base, name: 'ส่วนลดอัตโนมัติทันที', type: 'discount', description: 'ลดทันทีตั้งแต่ตอนตัดบัตร', discount: { mode: 'percent', rate: 5, fixedAmount: null }, allowStacking: false }
    if (template === 'cycle_cashback') return { ...base, name: 'เงินคืนยอดสะสมรายเดือน', type: 'cashback', description: 'สะสมยอดใช้จ่ายผ่านช่องทางที่กำหนด ครบยอดแล้วรับเงินคืน', suggestedConditions: { channels: ['truemoney'], minSpend: null }, validity: { statementCycleHint: 'calendar_month' }, cashback: { mode: 'fixed', fixedAmount: 100 }, rewardTrigger: { mode: 'cycle_spend_threshold', thresholdAmount: 2000, grantMode: 'once_per_cycle', trackChannels: ['truemoney'], trackChannel: 'truemoney' }, allowStacking: false }
    if (template === 'cashback_per_merchant') return { ...base, name: 'เงินคืนตามร้านค้า (จำกัดต่อร้าน/เดือน)', type: 'cashback', description: 'เงินคืน % จำกัดยอดใช้จ่ายและยอดเงินคืนแยกตามแต่ละร้านค้าต่อเดือน', suggestedConditions: { merchants: [], minSpend: null }, validity: { statementCycleHint: 'calendar_month' }, cashback: { mode: 'percent', rate: 15 }, limits: { maxEligibleSpendPerMerchantPerCycle: 200, maxRewardAmountPerMerchantPerCycle: 30 }, allowStacking: false }
    return { ...base, name: 'เงินคืนพื้นฐาน', type: 'cashback', description: 'สิทธิ์พื้นฐานของบัตร', cashback: { mode: 'percent', rate: 1 }, allowStacking: false, isBaseRule: true, priority: 10 }
  }

  App._ccbrDraft = null

  App._ccbrNext = function() {
    const d = App._ccbrDraft; if (!d) return
    App._ccbrReadStep(d._step)
    d._step = Math.min(3, d._step + 1)
    App._ccbrRenderStep(d._step, false)
  }
  App._ccbrBack = function() {
    const d = App._ccbrDraft; if (!d) return
    App._ccbrReadStep(d._step)
    d._step = Math.max(1, d._step - 1)
    App._ccbrRenderStep(d._step, false)
  }
  App._ccbrSetType = function(displayType) {
    const d = App._ccbrDraft; if (!d) return
    const nameEl = document.getElementById('ccbr-name')
    if (nameEl) d.name = nameEl.value
    const activeEl = document.getElementById('ccbr-active')
    if (activeEl) d.active = activeEl.classList.contains('on')
    if (displayType === 'cashback')       { d.type = 'cashback'; d._cashbackMode = 'percent' }
    else if (displayType === 'cashback_fixed') { d.type = 'cashback'; d._cashbackMode = 'fixed' }
    else if (displayType === 'points')    { d.type = 'points'; d._cashbackMode = 'percent' }
    else if (displayType === 'both')      { d.type = 'both'; d._cashbackMode = 'percent' }
    else if (displayType === 'discount')  { d.type = 'discount'; d._cashbackMode = 'percent' }
    App._ccbrRenderStep(1, false)
  }
  App._ccbrLoadTemplate = function(tplId) {
    const d = App._ccbrDraft; if (!d) return
    App._ccbrReadStep(d._step)
    const base = App.normalizeBenefitRule?.(App._benefitRuleTemplate(tplId, d._cardId), d._cardId) || App._benefitRuleTemplate(tplId, d._cardId)
    App._ccbrDraft = {
      ...base,
      _cardId: d._cardId, _ruleId: d._ruleId, _step: 1,
      _cashbackMode: base.cashback?.mode === 'fixed' ? 'fixed' : 'percent',
      _channels: [...(base.suggestedConditions?.channels || [])],
      _categories: [...(base.suggestedConditions?.categories || [])],
      _trackChannels: [...getTriggerTrackChannels(base.rewardTrigger || {})],
    }
    App._ccbrRenderStep(1, false)
  }
  App._ccbrToggleTrigger = function() {
    const btn = document.getElementById('ccbr-trigger-toggle')
    const body = document.getElementById('ccbr-trigger-body')
    if (!btn || !body) return
    btn.classList.toggle('on')
    btn.setAttribute('aria-checked', String(btn.classList.contains('on')))
    body.style.display = btn.classList.contains('on') ? '' : 'none'
  }
  App._ccbrReadStep = function(step) {
    const d = App._ccbrDraft; if (!d) return
    const readNum = id => { const n = Number(document.getElementById(id)?.value || 0); return Number.isFinite(n) && n > 0 ? n : null }
    const readStr = id => String(document.getElementById(id)?.value || '').trim()
    if (step === 1) {
      d.name = readStr('ccbr-name') || d.name
      const activeEl = document.getElementById('ccbr-active')
      if (activeEl) d.active = activeEl.classList.contains('on')
      const dt = d.type === 'cashback' && d._cashbackMode === 'fixed' ? 'cashback_fixed' : d.type === 'cashback' ? 'cashback' : d.type
      if (dt === 'cashback')       d.cashback  = { ...(d.cashback  || {}), mode: 'percent', rate: readNum('ccbr-val-rate'), everyBaht: readNum('ccbr-val-every') }
      else if (dt === 'cashback_fixed') d.cashback = { ...(d.cashback || {}), mode: 'fixed', fixedAmount: readNum('ccbr-val-fixed') }
      else if (dt === 'points')    d.points    = { ...(d.points    || {}), bahtPerPoint: readNum('ccbr-val-baht'), multiplier: readNum('ccbr-val-multi') || 1, multiplierMode: 'total' }
      else if (dt === 'both') {
        d.cashback = { ...(d.cashback || {}), mode: 'percent', rate: readNum('ccbr-val-rate'), everyBaht: readNum('ccbr-val-every') }
        d.points = { ...(d.points || {}), bahtPerPoint: readNum('ccbr-val-baht'), multiplier: readNum('ccbr-val-multi') || 1, multiplierMode: 'total' }
      }
      else if (dt === 'discount') {
        const isFixed = document.getElementById('ccbr-disc-fix')?.classList.contains('active')
        d.discount = { mode: isFixed ? 'fixed' : 'percent', rate: readNum('ccbr-val-disc-rate'), fixedAmount: readNum('ccbr-val-disc-fixed') }
      }
    } else if (step === 2) {
      const startDate = readStr('ccbr-validity-start')
      const endDate   = readStr('ccbr-validity-end')
      d.validity = {
        mode: (startDate || endDate) ? 'range' : 'always',
        startDate, endDate,
        statementCycleHint: document.getElementById('ccbr-cycle-cal')?.classList.contains('active') ? 'calendar_month' : 'statement_cycle',
      }
      d.suggestedConditions = {
        channels:          [...(d._channels   || [])],
        categories:        [...(d._categories || [])],
        merchants:         App.splitRuleListInput?.(readStr('ccbr-merchants')) || [],
        excludedMerchants: App.splitRuleListInput?.(readStr('ccbr-excluded-merchants')) || [],
        merchantChannelMatchMode: document.getElementById('ccbr-merchant-channel-any')?.classList.contains('active') ? 'any' : 'all',
        minSpend:          readNum('ccbr-minSpend'),
      }
    } else if (step === 3) {
      const triggerOn = document.getElementById('ccbr-trigger-toggle')?.classList.contains('on')
      const triggerChannels = triggerOn ? [...new Set((d._trackChannels || []).map(v => String(v || '').trim()).filter(Boolean))] : []
      d.rewardTrigger = {
        ...(d.rewardTrigger || {}),
        mode: triggerOn ? 'cycle_spend_threshold' : 'none',
        trackChannels: triggerChannels,
        trackChannel: triggerChannels[0] || '',
        thresholdAmount: triggerOn ? readNum('ccbr-trigger-threshold') : null,
        grantMode: document.getElementById('ccbr-grant-every')?.classList.contains('active') ? 'every_threshold' : 'once_per_cycle',
      }
      d.limits = {
        ...(d.limits || {}),
        maxRewardAmountPerTx: readNum('ccbr-limit-reward-tx'),
        maxRewardAmountPerCycle: readNum('ccbr-limit-reward-cycle'),
        maxEligibleSpendPerTx: readNum('ccbr-limit-eligible-tx'),
        maxEligibleSpendPerCycle: readNum('ccbr-limit-eligible-cycle'),
        maxEligibleSpendPerMerchantPerCycle: readNum('ccbr-limit-eligible-merchant'),
        maxRewardAmountPerMerchantPerCycle: readNum('ccbr-limit-reward-merchant'),
        maxEligibleSpendPerChannelPerCycle: readNum('ccbr-limit-eligible-channel'),
        maxRewardAmountPerChannelPerCycle: readNum('ccbr-limit-reward-channel'),
      }
      d.allowStacking = document.getElementById('ccbr-stacking')?.classList.contains('on')
      d.isBaseRule = document.getElementById('ccbr-base')?.classList.contains('on')
      d.priority = Number(document.getElementById('ccbr-priority')?.value || 0) || 0
    }
  }
  // ── Calm Minimal rule wizard (gap atlas "ตัวช่วยเพิ่มกฎสิทธิประโยชน์ 3 ขั้น") ──
  // Same draft, ids and .on/.active state that _ccbrReadStep and
  // saveCCBenefitRule read; only the markup changes. Types are a radio
  // list, channels/categories/merchants are summary rows that open a
  // picker sheet, and the rarely used caps sit in <details> rows so every
  // limit input stays in the DOM for the save.
  App._ccbrCalmJs = function(value) {
    return typeof MTSafeRender !== 'undefined' && MTSafeRender.jsArg ? MTSafeRender.jsArg(value) : JSON.stringify(String(value ?? ''))
  }
  App._ccbrCalmField = function(id, label, value, unit, opts = {}) {
    const input = `<input class="form-input" type="number" inputmode="decimal" step="${opts.step || 1}" id="${id}" value="${esc(value ?? '')}" placeholder="${esc(opts.ph || '')}">`
    return `<div class="form-group"><label class="form-label" for="${id}">${esc(label)}</label>${unit ? `<div class="ccbr-suffix">${input}<span class="ccbr-input-unit">${esc(unit)}</span></div>` : input}${opts.hint ? `<span class="cm-hint">${esc(opts.hint)}</span>` : ''}</div>`
  }
  App._ccbrCalmSeg = function(label, options) {
    const js = App._ccbrCalmJs
    return `<div class="form-group"><span class="form-label">${esc(label)}</span><div class="cm-seg ccbr-seg" role="group" aria-label="${esc(label)}">${options.map(o => `<button type="button" id="${o.id}" class="${o.on ? 'active' : ''}" aria-pressed="${!!o.on}" onclick="App._ccbrSeg(this${o.show ? `,${js(o.show)},${js(o.hide)}` : ''})">${esc(o.label)}</button>`).join('')}</div></div>`
  }
  App._ccbrSeg = function(btn, showId = '', hideId = '') {
    btn?.parentElement?.querySelectorAll('button').forEach(b => {
      const on = b === btn
      b.classList.toggle('active', on)
      b.setAttribute('aria-pressed', String(on))
    })
    if (showId) { const el = document.getElementById(showId); if (el) el.style.display = '' }
    if (hideId) { const el = document.getElementById(hideId); if (el) el.style.display = 'none' }
  }
  App._ccbrSwitch = function(btn) {
    if (!btn) return
    btn.classList.toggle('on')
    btn.setAttribute('aria-checked', String(btn.classList.contains('on')))
  }
  App._ccbrCalmSwitchRow = function(id, title, sub, on, onclick) {
    return `<div class="cm-row ccbr-switch-row"><span class="cm-row-main"><span class="cm-row-title" id="${id}-label">${esc(title)}</span>${sub ? `<span class="cm-row-sub">${esc(sub)}</span>` : ''}</span><button type="button" id="${id}" class="cm-toggle${on ? ' on' : ''}" role="switch" aria-checked="${!!on}" aria-labelledby="${id}-label" onclick="${onclick || 'App._ccbrSwitch(this)'}"></button></div>`
  }
  App._ccbrPickOptions = function(field) {
    if (field === '_categories') return (S.categories?.expense || []).map(c => ({ value: c.id, label: c.label, tile: window.MTIcons.iconFor(c, 'other') || 'other' }))
    return (App.getBenefitChannelOptions?.() || []).filter(([val]) => val !== '').map(([value, label]) => ({ value, label, tile: '' }))
  }
  App._ccbrPickSummary = function(field, values) {
    const list = Array.isArray(values) ? values : []
    if (!list.length) return field === '_categories' ? 'ทุกหมวด' : field === '_trackChannels' ? 'ทุกรายการบนบัตร' : 'ทุกช่องทาง'
    const labels = new Map(App._ccbrPickOptions(field).map(o => [o.value, o.label]))
    return list.map(v => labels.get(v) || v).join(', ')
  }
  App._ccbrListSummary = function(kind, values) {
    const list = Array.isArray(values) ? values.filter(Boolean) : []
    return list.length ? list.join(', ') : (kind === 'excluded' ? 'ไม่มี' : 'ทุกร้าน')
  }
  const CCBR_PICK_TEXT = {
    _channels: ['ช่องทางที่ใช้ได้', 'ไม่เลือก = ทุกช่องทาง'],
    _categories: ['หมวดหมู่ที่ใช้ได้', 'ไม่เลือก = ทุกหมวด'],
    _trackChannels: ['ช่องทางที่นับสะสม', 'ไม่เลือก = นับทุกรายการบนบัตร'],
  }
  App._ccbrPickApplyLabel = function(n) {
    return n ? `เลือก ${n} รายการ` : 'ใช้ทั้งหมด'
  }
  App._ccbrPick = function(field) {
    const d = App._ccbrDraft; if (!d || !CCBR_PICK_TEXT[field]) return
    const I = window.MTIcons
    const js = App._ccbrCalmJs
    const selected = new Set(d[field] || [])
    App._ccbrPickState = { field, selected }
    const opts = App._ccbrPickOptions(field)
    const rows = opts.length ? opts.map(o => {
      const on = selected.has(o.value)
      return `<button type="button" class="cm-row ccbr-pick-row" role="checkbox" aria-checked="${on}" onclick="App._ccbrPickToggle(this,${js(o.value)})">${o.tile ? I.tile(o.tile, { size: 'sm' }) : ''}<span class="cm-row-main"><span class="cm-row-title">${esc(o.label)}</span></span><span class="ccbr-pick-box">${I.glyph(on ? 'boxOn' : 'boxOff', 22)}</span></button>`
    }).join('') : `<p class="cm-caption ccbr-pick-empty">${field === '_categories' ? 'ยังไม่มีหมวดหมู่รายจ่าย' : 'ยังไม่มีช่องทาง'}</p>`
    const [title, hint] = CCBR_PICK_TEXT[field]
    App.openDynamicSheet('ccbr-pick-sheet', title, `<div class="ccbr-pick-calm"><p class="cm-caption">${esc(hint)}</p><div class="cm-card ccbr-pick-list">${rows}</div><button type="button" class="cm-btn ccbr-pick-apply" id="ccbr-pick-apply" onclick="App._ccbrPickApply()">${esc(App._ccbrPickApplyLabel(selected.size))}</button></div>`)
  }
  App._ccbrPickToggle = function(btn, value) {
    const st = App._ccbrPickState; if (!st || !btn) return
    if (st.selected.has(value)) st.selected.delete(value)
    else st.selected.add(value)
    const on = st.selected.has(value)
    btn.setAttribute('aria-checked', String(on))
    const box = btn.querySelector('.ccbr-pick-box')
    if (box) box.innerHTML = window.MTIcons.glyph(on ? 'boxOn' : 'boxOff', 22)
    const apply = document.getElementById('ccbr-pick-apply')
    if (apply) apply.textContent = App._ccbrPickApplyLabel(st.selected.size)
  }
  App._ccbrPickApply = function() {
    const d = App._ccbrDraft, st = App._ccbrPickState
    if (!d || !st) return
    // Keep the option order so the summary reads the same as the list.
    const order = App._ccbrPickOptions(st.field).map(o => o.value)
    const extra = [...st.selected].filter(v => !order.includes(v))
    d[st.field] = [...order.filter(v => st.selected.has(v)), ...extra]
    const sum = document.getElementById(`ccbr-sum${st.field.replace(/_/g, '-')}`)
    if (sum) sum.textContent = App._ccbrPickSummary(st.field, d[st.field])
    App._ccbrPickState = null
    App.closeDynamicSheet('ccbr-pick-sheet')
  }
  App._ccbrEditList = function(kind) {
    const inputId = kind === 'excluded' ? 'ccbr-excluded-merchants' : 'ccbr-merchants'
    const hidden = document.getElementById(inputId); if (!hidden) return
    const title = kind === 'excluded' ? 'ร้านที่ไม่ร่วม' : 'ร้านค้าที่ร่วม'
    const hint = kind === 'excluded' ? 'คั่นด้วยจุลภาค · ว่าง = ไม่มีร้านที่ยกเว้น' : 'คั่นด้วยจุลภาค · ว่าง = ทุกร้าน'
    const ph = kind === 'excluded' ? 'เช่น Tops, Big C' : 'เช่น Shopee, Grab, Netflix'
    App.openDynamicSheet('ccbr-list-sheet', title, `<div class="ccbr-pick-calm"><div class="form-group"><label class="form-label" for="ccbr-list-input">ชื่อร้าน</label><textarea class="form-input ccbr-list-input" id="ccbr-list-input" rows="3" placeholder="${esc(ph)}">${esc(hidden.value)}</textarea><span class="cm-hint">${esc(hint)}</span></div><button type="button" class="cm-btn ccbr-pick-apply" onclick="App._ccbrListApply(${App._ccbrCalmJs(kind)})">เสร็จ</button></div>`)
  }
  App._ccbrListApply = function(kind) {
    const inputId = kind === 'excluded' ? 'ccbr-excluded-merchants' : 'ccbr-merchants'
    const hidden = document.getElementById(inputId)
    const raw = document.getElementById('ccbr-list-input')?.value || ''
    const items = App.splitRuleListInput?.(raw) || raw.split(',').map(s => s.trim()).filter(Boolean)
    if (hidden) hidden.value = items.join(', ')
    const sum = document.getElementById(kind === 'excluded' ? 'ccbr-sum-excluded' : 'ccbr-sum-merchants')
    if (sum) sum.textContent = App._ccbrListSummary(kind, items)
    App.closeDynamicSheet('ccbr-list-sheet')
  }
  App._ccbrStep1Html = function(d) {
    const dt = d.type === 'cashback' && d._cashbackMode === 'fixed' ? 'cashback_fixed' : d.type === 'cashback' ? 'cashback' : d.type
    const I = window.MTIcons
    const js = App._ccbrCalmJs
    const F = App._ccbrCalmField
    const types = [
      { id: 'cashback',       tile: 'cashback', label: 'เงินคืน %',       sub: 'คืนเป็นเปอร์เซ็นต์ของยอด' },
      { id: 'cashback_fixed', tile: 'cash',     label: 'เงินคืนคงที่',     sub: 'คืนจำนวนเท่ากันทุกครั้ง' },
      { id: 'points',         tile: 'star',     label: 'คะแนน',          sub: 'ได้คะแนนตามยอดใช้จ่าย' },
      { id: 'both',           tile: 'gift',     label: 'เงินคืน + คะแนน', sub: 'ได้ทั้งสองอย่าง' },
      { id: 'discount',       tile: 'tag',      label: 'ส่วนลดทันที',      sub: 'ลดตอนจ่าย ไม่รอรอบบิล' },
    ]
    const typeRows = types.map(t => {
      const on = dt === t.id
      return `<button type="button" class="cm-row ccbr-type-row${on ? ' active' : ''}" role="radio" aria-checked="${on}" onclick="App._ccbrSetType(${js(t.id)})">${I.tile(t.tile, { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">${esc(t.label)}</span><span class="cm-row-sub">${esc(t.sub)}</span></span><span class="ccbr-radio">${I.glyph(on ? 'radioOn' : 'radioOff', 22)}</span></button>`
    }).join('')
    const rate = F('ccbr-val-rate', 'อัตราเงินคืน', d.cashback?.rate, '%', { step: '0.01', ph: 'เช่น 5' })
    const every = F('ccbr-val-every', 'คืนทุก ๆ', d.cashback?.everyBaht, 'บาท', { ph: 'ไม่กำหนด', hint: 'ว่าง = คิดจากยอดเต็ม' })
    const pts = `<div class="ccbr-pair">${F('ccbr-val-baht', 'ใช้จ่ายทุก ๆ', d.points?.bahtPerPoint, 'บาท/คะแนน', { ph: '25' })}${F('ccbr-val-multi', 'ตัวคูณ', d.points?.multiplier || 1, '×', { step: '0.5', ph: '1' })}</div>`
    let reward = ''
    if (dt === 'cashback') reward = `<div class="ccbr-pair">${rate}${every}</div>`
    else if (dt === 'cashback_fixed') reward = F('ccbr-val-fixed', 'เงินคืนคงที่', d.cashback?.fixedAmount, 'บาท', { ph: 'เช่น 100', hint: 'คืนเมื่อครบเงื่อนไข' })
    else if (dt === 'points') reward = pts
    else if (dt === 'both') reward = `<div class="ccbr-pair">${rate}${every}</div>${pts}`
    else if (dt === 'discount') {
      const isFixed = d.discount?.mode === 'fixed'
      reward = `${App._ccbrCalmSeg('ส่วนลดแบบ', [
        { id: 'ccbr-disc-pct', label: 'เปอร์เซ็นต์', on: !isFixed, show: 'ccbr-disc-pct-row', hide: 'ccbr-disc-fix-row' },
        { id: 'ccbr-disc-fix', label: 'จำนวนคงที่', on: isFixed, show: 'ccbr-disc-fix-row', hide: 'ccbr-disc-pct-row' },
      ])}<div id="ccbr-disc-pct-row"${isFixed ? ' style="display:none"' : ''}>${F('ccbr-val-disc-rate', 'ส่วนลด', d.discount?.rate, '%', { step: '0.01', ph: 'เช่น 5' })}</div><div id="ccbr-disc-fix-row"${!isFixed ? ' style="display:none"' : ''}>${F('ccbr-val-disc-fixed', 'ส่วนลด', d.discount?.fixedAmount, 'บาท', { ph: 'เช่น 50' })}</div>`
    }
    const tpls = [['base_cashback','เงินคืนพื้นฐาน'],['base_points','คะแนนพื้นฐาน'],['cashback_targeted','เงินคืนตามเงื่อนไข'],['cashback_per_merchant','เงินคืนต่อร้าน'],['cycle_cashback','เงินคืนยอดสะสม'],['instant_discount','ส่วนลดทันที']]
    return `<div class="cm-label">เริ่มจากแบบสำเร็จ</div><div class="cm-chips ccbr-tpl-chips">${tpls.map(([id, lbl]) => `<button type="button" class="cm-chip" onclick="App._ccbrLoadTemplate(${js(id)})">${esc(lbl)}</button>`).join('')}</div>
      <div class="cm-label">ประเภทรางวัล</div><div class="cm-card ccbr-type-list" role="radiogroup" aria-label="ประเภทรางวัล">${typeRows}</div>
      <div class="cm-label">รายละเอียด</div><div class="cm-card pad ccbr-form-card"><div class="form-group"><label class="form-label" for="ccbr-name">ชื่อกฎ</label><input class="form-input" id="ccbr-name" value="${esc(d.name)}" placeholder="เช่น TrueMoney 3%, คะแนนพื้นฐาน"></div>${reward}</div>
      <div class="cm-card ccbr-switch-card">${App._ccbrCalmSwitchRow('ccbr-active', 'ใช้งานกฎนี้', 'ปิดไว้ได้โดยไม่ต้องลบ', d.active !== false)}</div>`
  }
  App._ccbrStep2Html = function(d) {
    const I = window.MTIcons
    const js = App._ccbrCalmJs
    const validity = d.validity || {}
    const isCal = (validity.statementCycleHint || '') === 'calendar_month'
    const sc = d.suggestedConditions || {}
    const mode = sc.merchantChannelMatchMode === 'any' ? 'any' : 'all'
    const merchants = sc.merchants || []
    const excluded = sc.excludedMerchants || []
    const row = (tile, title, sumId, sum, onclick) => `<button type="button" class="cm-row ccbr-cond-row" onclick="${onclick}">${I.tile(tile, { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">${esc(title)}</span><span class="cm-row-sub" id="${sumId}">${esc(sum)}</span></span><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>`
    return `<div class="cm-label">ช่วงเวลา</div><div class="cm-card pad ccbr-form-card"><div class="ccbr-pair"><div class="form-group"><label class="form-label" for="ccbr-validity-start">วันเริ่ม</label><input class="form-input" type="date" id="ccbr-validity-start" value="${esc(validity.startDate || '')}"></div><div class="form-group"><label class="form-label" for="ccbr-validity-end">วันสิ้นสุด</label><input class="form-input" type="date" id="ccbr-validity-end" value="${esc(validity.endDate || '')}"></div></div><span class="cm-hint ccbr-hint">เว้นว่าง = ไม่จำกัด</span>${App._ccbrCalmSeg('นับรอบแบบ', [
        { id: 'ccbr-cycle-stmt', label: 'รอบบิลบัตร', on: !isCal },
        { id: 'ccbr-cycle-cal', label: 'เดือนปฏิทิน', on: isCal },
      ])}</div>
      <div class="cm-label">ใช้กับ</div><div class="cm-card ccbr-cond-list">
        ${row('store', 'ช่องทาง', 'ccbr-sum-channels', App._ccbrPickSummary('_channels', d._channels), `App._ccbrPick(${js('_channels')})`)}
        ${row('layers', 'หมวดหมู่', 'ccbr-sum-categories', App._ccbrPickSummary('_categories', d._categories), `App._ccbrPick(${js('_categories')})`)}
        ${row('shopping', 'ร้านค้า', 'ccbr-sum-merchants', App._ccbrListSummary('merchants', merchants), `App._ccbrEditList(${js('merchants')})`)}
        ${row('trash', 'ร้านที่ไม่ร่วม', 'ccbr-sum-excluded', App._ccbrListSummary('excluded', excluded), `App._ccbrEditList(${js('excluded')})`)}
        <input type="hidden" id="ccbr-merchants" value="${esc(merchants.join(', '))}"><input type="hidden" id="ccbr-excluded-merchants" value="${esc(excluded.join(', '))}">
        <div class="ccbr-cond-mode">${App._ccbrCalmSeg('ถ้าเลือกทั้งร้านและช่องทาง', [
          { id: 'ccbr-merchant-channel-all', label: 'ต้องตรงทั้งคู่', on: mode === 'all' },
          { id: 'ccbr-merchant-channel-any', label: 'ตรงอย่างใดอย่างหนึ่ง', on: mode === 'any' },
        ])}<span class="cm-hint ccbr-hint">ถ้าตรงทั้งร้านและช่องทางพร้อมกัน จะใช้โควตาช่องทาง</span></div>
      </div>
      <div class="cm-label">ยอดขั้นต่ำ</div><div class="cm-card pad ccbr-form-card">${App._ccbrCalmField('ccbr-minSpend', 'ต่อรายการ', sc.minSpend, 'บาท', { ph: 'ไม่กำหนด' })}</div>`
  }
  App._ccbrStep3Html = function(d) {
    const I = window.MTIcons
    const js = App._ccbrCalmJs
    const F = App._ccbrCalmField
    const limits = d.limits || {}
    const trigger = d.rewardTrigger || {}
    const hasTrigger = trigger.mode === 'cycle_spend_threshold'
    const isEvery = trigger.grantMode === 'every_threshold'
    const isPoints = d.type === 'points'
    const fmt = (n, unit) => n == null || n === '' ? '' : unit === 'คะแนน' ? `${Number(n).toLocaleString('th-TH')} คะแนน` : `฿${Number(n).toLocaleString('th-TH')}`
    const pair = (a, aLabel, b, bLabel, unitA, unitB) => {
      const parts = [a != null && a !== '' ? `${aLabel} ${fmt(a, unitA)}` : '', b != null && b !== '' ? `${bLabel} ${fmt(b, unitB)}` : ''].filter(Boolean)
      return parts.length ? parts.join(' · ') : 'ไม่จำกัด'
    }
    const rewardUnit = isPoints ? 'คะแนน' : '฿'
    // Reward-cap inputs keep a "฿" unit span right after the input: the
    // points wrapper above rewrites exactly that span for point rules.
    const more = (title, sum, body) => `<details class="ccbr-more"><summary class="cm-row"><span class="cm-row-main"><span class="cm-row-title">${esc(title)}</span><span class="cm-row-sub">${esc(sum)}</span></span><span class="cm-chev ccbr-more-chev">${I.glyph('chevD', 18)}</span></summary><div class="ccbr-more-body"><div class="ccbr-pair">${body}</div></div></details>`
    const trackSum = App._ccbrPickSummary('_trackChannels', d._trackChannels || getTriggerTrackChannels(trigger))
    return `<div class="cm-label">เพดานรางวัล <span class="cm-caption">ว่าง = ไม่จำกัด</span></div><div class="cm-card pad ccbr-form-card"><div class="ccbr-pair">${F('ccbr-limit-reward-tx', 'ต่อรายการ', limits.maxRewardAmountPerTx, '฿', { ph: 'ไม่จำกัด' })}${F('ccbr-limit-reward-cycle', 'ต่อรอบบิล', limits.maxRewardAmountPerCycle, '฿', { ph: 'ไม่จำกัด' })}</div></div>
      <div class="cm-label">เพดานเพิ่มเติม</div><div class="cm-card ccbr-more-list">
        ${more('ยอดที่นับได้', pair(limits.maxEligibleSpendPerTx, 'ต่อรายการ', limits.maxEligibleSpendPerCycle, 'ต่อรอบ', '฿', '฿'), `${F('ccbr-limit-eligible-tx', 'ต่อรายการ', limits.maxEligibleSpendPerTx, '฿', { ph: 'ไม่จำกัด' })}${F('ccbr-limit-eligible-cycle', 'ต่อรอบบิล', limits.maxEligibleSpendPerCycle, '฿', { ph: 'ไม่จำกัด' })}`)}
        ${more('เพดานต่อร้านค้า', pair(limits.maxEligibleSpendPerMerchantPerCycle, 'ยอด', limits.maxRewardAmountPerMerchantPerCycle, isPoints ? 'คะแนน' : 'คืน', '฿', rewardUnit), `${F('ccbr-limit-eligible-merchant', 'ยอดคำนวณสูงสุด/ร้าน', limits.maxEligibleSpendPerMerchantPerCycle, '฿', { ph: 'ไม่จำกัด' })}${F('ccbr-limit-reward-merchant', 'เงินคืนสูงสุด/ร้าน', limits.maxRewardAmountPerMerchantPerCycle, '฿', { ph: 'ไม่จำกัด' })}`)}
        ${more('เพดานต่อช่องทาง', pair(limits.maxEligibleSpendPerChannelPerCycle, 'ยอด', limits.maxRewardAmountPerChannelPerCycle, isPoints ? 'คะแนน' : 'คืน', '฿', rewardUnit), `${F('ccbr-limit-eligible-channel', 'ยอดคำนวณสูงสุด/ช่องทาง', limits.maxEligibleSpendPerChannelPerCycle, '฿', { ph: 'ไม่จำกัด' })}${F('ccbr-limit-reward-channel', 'เงินคืนสูงสุด/ช่องทาง', limits.maxRewardAmountPerChannelPerCycle, '฿', { ph: 'ไม่จำกัด' })}`)}
        ${App._ccbrCalmSwitchRow('ccbr-trigger-toggle', 'ต้องใช้ครบยอดก่อนปลดล็อก', 'ได้รางวัลเมื่อยอดสะสมในรอบถึงเป้า', hasTrigger, 'App._ccbrToggleTrigger()')}
        <div id="ccbr-trigger-body" class="ccbr-trigger-body"${hasTrigger ? '' : ' style="display:none"'}>
          <button type="button" class="cm-row ccbr-cond-row" onclick="App._ccbrPick(${js('_trackChannels')})"><span class="cm-row-main"><span class="cm-row-title">ช่องทางที่นับสะสม</span><span class="cm-row-sub" id="ccbr-sum-trackChannels">${esc(trackSum)}</span></span><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>
          <div class="ccbr-more-body">${F('ccbr-trigger-threshold', 'สะสมครบต่อรอบ', trigger.thresholdAmount, 'บาท', { ph: 'เช่น 2000' })}${App._ccbrCalmSeg('ให้รางวัล', [
            { id: 'ccbr-grant-once', label: 'ครั้งเดียวต่อรอบ', on: !isEvery },
            { id: 'ccbr-grant-every', label: 'ทุกครั้งที่ครบยอด', on: isEvery },
          ])}</div>
        </div>
      </div>
      <div class="cm-label">ตั้งค่าเพิ่มเติม</div><div class="cm-card ccbr-switch-card">
        ${App._ccbrCalmSwitchRow('ccbr-stacking', 'ใช้ร่วมกับสิทธิ์อื่นได้', '', d.allowStacking !== false)}
        ${App._ccbrCalmSwitchRow('ccbr-base', 'เป็นสิทธิ์พื้นฐานของบัตร', '', !!d.isBaseRule)}
        <div class="cm-row ccbr-priority-row"><span class="cm-row-main"><label class="cm-row-title" for="ccbr-priority">ลำดับความสำคัญ</label><span class="cm-row-sub">เลขมากถูกเลือกก่อน</span></span><input class="form-input ccbr-priority" type="number" inputmode="numeric" step="1" id="ccbr-priority" value="${esc(d.priority || 0)}"></div>
      </div>`
  }
  // Reward caps are denominated in points for point-only rules. Keep the existing
  // shared markup, but correct only the reward-cap unit/label without changing
  // eligible-spend fields (which remain Baht for every rule type).
  const _ccbrStep3Html = App._ccbrStep3Html
  App._ccbrStep3Html = function (d) {
    let html = _ccbrStep3Html(d)
    if (d?.type === 'points') {
      html = html
        .replace(/(id="ccbr-limit-reward-(?:tx|cycle|merchant|channel)"[\s\S]*?<span[^>]*>)฿(<\/span>)/g, '$1คะแนน$2')
        .replace(/เงินคืนสูงสุด\/ร้าน/g, 'คะแนนสูงสุด\/ร้าน')
        .replace(/เงินคืนสูงสุด\/ช่องทาง/g, 'คะแนนสูงสุด\/ช่องทาง')
    }
    return html
  }
  App._ccbrRenderCalm = function(step, body, animate) {
    const d = App._ccbrDraft; if (!d) return
    const I = window.MTIcons
    const js = App._ccbrCalmJs
    const cardId = d._cardId, ruleId = d._ruleId
    const names = ['รางวัล', 'เงื่อนไข', 'เพดาน']
    const backFn = step > 1 ? 'App._ccbrBack()' : `App._onCCBenefitRuleFormBack(${js(cardId)})`
    const primary = step < 3
      ? `<button type="button" class="cm-btn" onclick="App._ccbrNext()">ถัดไป</button>`
      : `<button type="button" class="cm-btn" onclick="App.saveCCBenefitRule(${js(cardId)},${js(ruleId)})">บันทึกกฎ</button>`
    App.openSubScreen(`<div class="sub-header cm-subhead ccbr-head"><button type="button" class="btn-icon" aria-label="${step > 1 ? 'ย้อนกลับ' : 'ยกเลิก'}" onclick="${backFn}">${I.glyph('chevL', 22)}</button><div class="ccbr-head-text"><h2>${ruleId ? 'แก้ไขกฎ' : 'เพิ่มกฎ'}</h2><span class="cm-caption">ขั้น ${step} จาก 3 · ${names[step - 1]}</span></div></div>
      <div class="ccbr-steps-calm" role="progressbar" aria-label="ขั้นตอน" aria-valuemin="1" aria-valuemax="3" aria-valuenow="${step}">${[1, 2, 3].map(n => `<i class="${n <= step ? 'on' : ''}"></i>`).join('')}</div>
      <div class="sub-scroll ccbr-calm">${body}<div class="ccbr-foot"><button type="button" class="cm-btn outline" onclick="${backFn}">${step > 1 ? 'ย้อนกลับ' : 'ยกเลิก'}</button>${primary}</div></div>`, { animate })
  }
  App._ccbrRenderStep = function(step, animate = true) {
    const d = App._ccbrDraft; if (!d) return
    const cardId = d._cardId, ruleId = d._ruleId, isEdit = !!ruleId
    let body = ''
    if (step === 1) body = App._ccbrStep1Html(d)
    else if (step === 2) body = App._ccbrStep2Html(d)
    else body = App._ccbrStep3Html(d)
    return App._ccbrRenderCalm(step, body, animate)
  }

  App.openCCBenefitRuleForm = function(cardId, ruleId = '', template = 'base_cashback', opts = {}) {
    App.ensureCCBenefitRulesState?.()
    const current = opts?.draftRule || (ruleId ? (S.ccBenefitRules || []).find(rule => rule.id === ruleId) : null)
    const base = App.normalizeBenefitRule?.(current || App._benefitRuleTemplate(template, cardId), cardId) || (current || App._benefitRuleTemplate(template, cardId))
    App._ccbrDraft = {
      ...base,
      _cardId: cardId, _ruleId: ruleId, _step: 1,
      _isImportDraft: Boolean(opts?.draftRule),
      _cashbackMode: base.cashback?.mode === 'fixed' ? 'fixed' : 'percent',
      _channels: [...(base.suggestedConditions?.channels || [])],
      _categories: [...(base.suggestedConditions?.categories || [])],
      _trackChannels: [...getTriggerTrackChannels(base.rewardTrigger || {})],
    }
    App._ccbrRenderStep(1)
  }

  App.saveCCBenefitRule = function(cardId, ruleId = '') {
    App.ensureCCBenefitRulesState?.()
    const d = App._ccbrDraft
    if (!d) { notify('เกิดข้อผิดพลาด กรุณาลองใหม่', 'error'); return }
    const card = walletById(cardId)
    if (!card || card.type !== 'credit') { notify('ไม่พบบัตรเครดิตสำหรับกฎนี้', 'error'); return }
    App._ccbrReadStep(3)
    if (!String(d.name || '').trim()) { notify('กรุณาระบุชื่อกฎ', 'error'); return }
    const readNum = id => {
      const n = Number(document.getElementById(id)?.value || 0)
      return Number.isFinite(n) && n > 0 ? n : null
    }
    const triggerOn = document.getElementById('ccbr-trigger-toggle')?.classList.contains('on')
    const triggerChannels = triggerOn ? [...new Set((d._trackChannels || []).map(v => String(v || '').trim()).filter(Boolean))] : []
    const isEvery = document.getElementById('ccbr-grant-every')?.classList.contains('active')
    const rule = App.normalizeBenefitRule?.({
      id: ruleId || d.id || genId(),
      cardId,
      name: d.name,
      active: d.active !== false,
      type: d.type || 'cashback',
      suggestedConditions: {
        channels:          [...(d._channels || [])],
        categories:        [...(d._categories || [])],
        merchants:         [...(d.suggestedConditions?.merchants || [])],
        excludedMerchants: [...(d.suggestedConditions?.excludedMerchants || [])],
        merchantChannelMatchMode: d.suggestedConditions?.merchantChannelMatchMode === 'any' ? 'any' : 'all',
        minSpend:          d.suggestedConditions?.minSpend ?? null,
      },
      validity: { ...(d.validity || {}) },
      cashback: { ...(d.cashback || {}) },
      discount: { ...(d.discount || {}) },
      points: { ...(d.points || {}) },
      limits: {
        maxRewardAmountPerTx: readNum('ccbr-limit-reward-tx'),
        maxRewardAmountPerCycle: readNum('ccbr-limit-reward-cycle'),
        maxEligibleSpendPerTx: readNum('ccbr-limit-eligible-tx'),
        maxEligibleSpendPerCycle: readNum('ccbr-limit-eligible-cycle'),
        maxEligibleSpendPerMerchantPerCycle: readNum('ccbr-limit-eligible-merchant'),
        maxRewardAmountPerMerchantPerCycle: readNum('ccbr-limit-reward-merchant'),
        maxEligibleSpendPerChannelPerCycle: readNum('ccbr-limit-eligible-channel'),
        maxRewardAmountPerChannelPerCycle: readNum('ccbr-limit-reward-channel'),
      },
      rewardTrigger: {
        mode: triggerOn ? 'cycle_spend_threshold' : 'none',
        trackChannels: triggerChannels,
        trackChannel: triggerChannels[0] || '',
        thresholdAmount: readNum('ccbr-trigger-threshold'),
        grantMode: isEvery ? 'every_threshold' : 'once_per_cycle',
      },
      allowStacking: document.getElementById('ccbr-stacking')?.classList.contains('on'),
      isBaseRule: document.getElementById('ccbr-base')?.classList.contains('on'),
      priority: Number(document.getElementById('ccbr-priority')?.value || 0) || 0,
    }, cardId) || null
    if (!rule?.name) { notify('กรุณาระบุชื่อกฎ', 'error'); return }
    const validationError = App.validateBenefitRule?.(rule) || ''
    if (validationError) { notify(validationError, 'error'); return }
    const isImportDraft = Boolean(d._isImportDraft)
    if (isImportDraft && App._benefitDraftEditReturn === cardId) {
      App._ccbrDraft = null
      App._benefitDraftEditReturn = null
      const preview = App._ccBenefitImportPreview
      if (preview) {
        const draft = (preview.ruleDrafts || []).find(dr => dr.rule?.id === rule.id)
        if (draft) draft.rule = rule
      }
      App._reopenCCBenefitImportDialog(cardId)
      notify('อัปเดตตัวอย่างกฎแล้ว — กดนำเข้าเมื่อพร้อม', 'success')
      return
    }
    const previousRules = (S.ccBenefitRules || []).slice()
    const idx = (S.ccBenefitRules || []).findIndex(row => row.id === rule.id)
    if (idx >= 0) S.ccBenefitRules[idx] = rule
    else S.ccBenefitRules.push(rule)
    if (!persist()) { S.ccBenefitRules = previousRules; return }
    App._ccbrDraft = null
    if (App._benefitDraftEditReturn === cardId) {
      App._benefitDraftEditReturn = null
      const preview = App._ccBenefitImportPreview
      if (preview) {
        const draft = (preview.ruleDrafts || []).find(dr => dr.rule?.id === rule.id)
        if (draft) draft.rule = rule
      }
      App._reopenCCBenefitImportDialog(cardId)
      notify('บันทึกกฎแล้ว — กลับมาเลือกสิทธิประโยชน์', 'success')
      return
    }
    if (App._ccBenefitRuleFormReturn === 'overview') {
      App._ccBenefitRuleFormReturn = null
      App.openCCBenefitOverviewScreen()
      notify('บันทึกกฎสิทธิประโยชน์แล้ว', 'success')
      return
    }
    App.openCCBenefitScreen(cardId)
    notify('บันทึกกฎสิทธิประโยชน์แล้ว', 'success')
  }

  App.openCCBenefitRuleCopyDialog = function(cardId, ruleId = '') {
    App.ensureCCBenefitRulesState?.()
    const sourceCard = walletById(cardId) || {}
    const sourceRules = (ruleId
      ? (S.ccBenefitRules || []).filter(rule => rule.cardId === cardId && rule.id === ruleId)
      : App.getCreditCardBenefitRules(cardId)
    ).map(rule => App.normalizeBenefitRule?.(rule, cardId) || rule)
    if (!sourceRules.length) {
      notify('ยังไม่มีกฎให้คัดลอก', 'error')
      return
    }
    const targetCards = (S.wallets || []).filter(w => w.type === 'credit' && !w.archived && w.id !== cardId)
    return openCCBenefitRuleCopyCalm(cardId, sourceCard, sourceRules, targetCards)
  }

  App.copyCCBenefitRulesToCards = function(sourceCardId, ruleIdsCsv = '') {
    App.ensureCCBenefitRulesState?.()
    const dialog = document.getElementById('cc-benefit-rule-copy-dialog')
    const targetIds = Array.from(dialog?.querySelectorAll('.ccbr-copy-target:checked') || []).map(input => input.value).filter(Boolean)
    if (!targetIds.length) {
      notify('เลือกบัตรปลายทางอย่างน้อย 1 ใบ', 'error')
      return
    }
    const ruleIds = String(ruleIdsCsv || '').split(',').map(s => s.trim()).filter(Boolean)
    const sourceRules = (S.ccBenefitRules || [])
      .filter(rule => rule.cardId === sourceCardId && ruleIds.includes(rule.id))
      .map(rule => App.normalizeBenefitRule?.(rule, sourceCardId) || rule)
    if (!sourceRules.length) {
      notify('ไม่พบกฎต้นทาง', 'error')
      return
    }
    const previousRules = (S.ccBenefitRules || []).slice()
    let created = 0
    targetIds.forEach(targetCardId => {
      sourceRules.forEach(sourceRule => {
        const clone = JSON.parse(JSON.stringify(sourceRule))
        clone.id = genId()
        clone.cardId = targetCardId
        clone.copiedFromCardId = sourceCardId
        clone.copiedFromRuleId = sourceRule.id
        clone.copiedAt = new Date().toISOString()
        S.ccBenefitRules.push(App.normalizeBenefitRule?.(clone, targetCardId) || clone)
        created += 1
      })
    })
    if (!persist()) { S.ccBenefitRules = previousRules; return }
    App.closeDynamicSheet('cc-benefit-rule-copy-dialog')
    App.openCCBenefitScreen(sourceCardId)
    notify(`คัดลอกกฎแล้ว ${created} รายการ`, 'success')
  }

  // Calm Minimal (atlas "นำเข้ากฎ"): the same link analysis, in the shared
  // sheet; the result lists each draft rule with a checkbox, a badge when it
  // needs checking or will update a rule the card already has, and one
  // "แก้ไข" action, then "นำเข้า N กฎ".
  function importStatusCalm(tile, title, sub = '') {
    return `<div class="cm-empty import-calm-status">${window.MTIcons.tile(tile, { size: 'lg' })}<b>${esc(title)}</b>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`
  }

  App.openCCBenefitImportDialog = function(cardId) {
    const dialogId = 'cc-benefit-import-dialog'
    document.getElementById(dialogId)?.remove()
    App._ccBenefitImportPreview = null
    const jc = jsArg(cardId)
    App.openDynamicSheet(dialogId, 'นำเข้ากฎจากลิงก์', `<div class="import-calm">
          <div class="cm-field">
            <label for="cc-benefit-import-url">ลิงก์หน้าโปรโมชันของบัตร</label>
            <input class="cm-input" id="cc-benefit-import-url" type="url" inputmode="url" autocomplete="off" placeholder="https://" onkeydown="if(event.key==='Enter'){event.preventDefault();App.analyzeCCBenefitLink(${jc})}">
            <span class="cm-hint">แอปอ่านหน้าเว็บแล้วสร้างกฎให้ตรวจก่อน ยังไม่บันทึกจนกว่าจะกดนำเข้า</span>
          </div>
          <button type="button" class="cm-btn import-calm-analyze" onclick="App.analyzeCCBenefitLink(${jc})">วิเคราะห์ลิงก์</button>
          <div id="cc-benefit-import-result" aria-live="polite"></div>
        </div>`)
    setTimeout(() => document.getElementById('cc-benefit-import-url')?.focus(), 80)
  }

  function normalizeBenefitImportUrl(url = '') {
    const trimmed = String(url || '').trim()
    if (!trimmed) return ''
    try {
      const parsed = new URL(trimmed)
      parsed.hash = ''
      return parsed.toString()
    } catch (_) {
      return trimmed
    }
  }

  function flattenImportText(value = '') {
    return String(value || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;|&#160;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
  }

  function normalizeImportCompareText(value = '') {
    return flattenImportText(value)
      .toLowerCase()
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
  }

  function splitImportLines(value = '') {
    return String(value || '')
      .split(/\r?\n+/)
      .map(line => flattenImportText(line))
      .filter(Boolean)
  }

  function clampConfidence(value) {
    const n = Number(value || 0)
    return Math.max(0, Math.min(1, Math.round(n * 100) / 100))
  }

  function detectBenefitSourceSiteKey(url = '') {
    const normalized = normalizeImportCompareText(url)
    if (normalized.includes('unionpayintl.com')) return 'unionpay'
    if (normalized.includes('cardx.co.th')) return 'cardx'
    if (normalized.includes('firstchoice.co.th')) return 'firstchoice'
    if (normalized.includes('aeon.co.th')) return 'aeon'
    if (normalized.includes('uob.co.th')) return 'uob'
    if (normalized.includes('ktc.co.th')) return 'ktc'
    if (normalized.includes('kasikornbank.com') || normalized.includes('kbank.co.th')) return 'kbank'
    if (normalized.includes('bangkokbank.com')) return 'bbl'
    if (normalized.includes('krungsricard.com') || normalized.includes('krungsri.com')) return 'krungsri'
    if (normalized.includes('ttbbank.com')) return 'ttb'
    if (normalized.includes('specialoffers.jcb') || normalized.includes('jcbcard.th')) return 'jcb'
    return 'unknown'
  }

  function detectBenefitSourceType(siteKey = 'unknown', html = '', mainText = '') {
    const rawHtml = String(html || '')
    const flatText = flattenImportText(mainText)
    if (siteKey === 'cardx' && /<div id="root"><\/div>/i.test(rawHtml)) return 'spa-shell'
    if (siteKey === 'unionpay') return 'merchant-offer-directory'
    if (siteKey === 'aeon') return 'card-product-page'
    if (siteKey === 'firstchoice') return 'static-html-rich'
    if (siteKey === 'uob') return 'static-html-noisy'
    if (flatText.length < 400) return 'partial'
    return 'static-html-rich'
  }

  function extractHtmlDocumentMeta(rawHtml = '', url = '') {
    if (/^\s*[\[{]/.test(String(rawHtml || ''))) {
      const text = flattenImportText(rawHtml)
      return { title: url, description: '', bodyText: text, doc: null }
    }
    const isHtml = /<html[\s>]|<body[\s>]|<title>/i.test(rawHtml)
    let title = ''
    let description = ''
    let bodyText = String(rawHtml || '')
    let doc = null
    if (isHtml && typeof DOMParser !== 'undefined') {
      try {
        doc = new DOMParser().parseFromString(rawHtml, 'text/html')
        title = flattenImportText(doc.querySelector('title')?.textContent || doc.querySelector('h1')?.textContent || '')
        description = flattenImportText(doc.querySelector('meta[name="description"]')?.getAttribute('content') || '')
        bodyText = String(doc.body?.innerText || doc.documentElement?.innerText || rawHtml)
      } catch (_) {}
    }
    return { title: title || url, description, bodyText, doc }
  }

  function sliceBetween(text = '', startPattern, endPattern = null) {
    const src = String(text || '')
    const start = src.search(startPattern)
    if (start < 0) return ''
    const tail = src.slice(start)
    if (!endPattern) return tail.trim()
    const end = tail.search(endPattern)
    return (end > 0 ? tail.slice(0, end) : tail).trim()
  }

  function buildSourceDocument({
    url,
    normalizedUrl,
    fetchMode,
    siteKey,
    sourceType,
    title,
    description,
    rawHtml,
    rawText,
    mainContentText,
    diagnostics,
    status,
  }) {
    return {
      url,
      normalizedUrl,
      fetchedAt: new Date().toISOString(),
      fetchMode,
      siteKey,
      sourceType,
      status,
      title: title || normalizedUrl,
      description: description || '',
      rawHtml: rawHtml || '',
      rawText: rawText || '',
      mainContentText: mainContentText || '',
      diagnostics: diagnostics || [],
    }
  }

  App._extractBenefitMainContent = function(docMeta = {}, url = '', siteKey = 'unknown') {
    const bodyText = String(docMeta.bodyText || '')
    const doc = docMeta.doc
    let mainText = bodyText
    if (siteKey === 'unionpay') {
      const ranged = sliceBetween(bodyText, /เวลากิจกรรม[:：]|หัวข้อกิจกรรม[:：]/i, /บทความที่เกี่ยวข้อง|ข่าวสารอื่นๆ|Copyright/i)
      if (ranged) mainText = ranged
    } else if (siteKey === 'aeon') {
      const ranged = sliceBetween(bodyText, /\*ข้อกำหนดและเงื่อนไขสิทธิประโยชน์/i, /สมัครบัตร|เอกสารประกอบการสมัคร|สิทธิประโยชน์อื่น/i)
      if (ranged) mainText = ranged
    } else if (siteKey === 'firstchoice') {
      const ranged = sliceBetween(bodyText, /เครดิตเงินคืน|cashback/i, /บทความแนะนำ|โปรโมชั่นอื่น|ติดต่อเรา/i)
      if (ranged) mainText = ranged
    } else if (siteKey === 'uob') {
      const ranged = sliceBetween(bodyText, /รายละเอียดโปรโมชัน|เงื่อนไขโปรโมชัน|ข้อกำหนดและเงื่อนไข/i, /บัตรเครดิตที่ร่วมโปรโมชัน|คำเตือน|footer/i)
      if (ranged) mainText = ranged
    } else if (doc) {
      const candidates = ['main', 'article', '.content', '.promotion-detail', '.container']
      for (const selector of candidates) {
        const text = flattenImportText(doc.querySelector(selector)?.innerText || '')
        if (text.length > flattenImportText(mainText).length / 2 && text.length > 300) {
          mainText = text
          break
        }
      }
    }
    return String(mainText || '').trim()
  }

  App._fetchBenefitSourceDocument = async function(url) {
    const normalizedUrl = normalizeBenefitImportUrl(url)
    if (!/^https?:\/\//i.test(normalizedUrl)) throw new Error('กรุณาใส่ลิงก์ที่ขึ้นต้นด้วย http:// หรือ https://')
    const isFileOrigin = typeof location !== 'undefined' && location.protocol === 'file:'
    const isLocalhost = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
    const siteKeyHint = detectBenefitSourceSiteKey(normalizedUrl)
    const cardxSlug = siteKeyHint === 'cardx' ? (normalizedUrl.match(/\/promotion\/([^/?#]+)/i)?.[1] || '') : ''
    const cardxApiUrl = cardxSlug ? `https://cdx-prod-ssc-frontend.cardx.co.th/content/th-TH/promotion/slug-name/${encodeURIComponent(cardxSlug)}` : ''
    const attempts = [
      ...(cardxApiUrl && !isFileOrigin ? [{ url: cardxApiUrl, fetchMode: 'cardx-api' }] : []),
      ...(!isFileOrigin && isLocalhost ? [{ url: normalizedUrl, fetchMode: 'direct' }] : []),
      { url: `https://r.jina.ai/http://${normalizedUrl.replace(/^https?:\/\//i, '')}`, fetchMode: 'mirror' },
      { url: `https://api.allorigins.win/raw?url=${encodeURIComponent(normalizedUrl)}`, fetchMode: 'mirror' },
      { url: `https://corsproxy.io/?${encodeURIComponent(normalizedUrl)}`, fetchMode: 'mirror' },
    ]
    const diagnostics = []
    let lastError = null
    for (const attempt of attempts) {
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
        const timeoutId = controller ? setTimeout(() => controller.abort(), attempt.fetchMode === 'direct' ? 10000 : 16000) : null
        const res = await fetch(attempt.url, { cache: 'no-store', signal: controller?.signal })
        if (timeoutId) clearTimeout(timeoutId)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const rawHtml = await res.text()
        if (!flattenImportText(rawHtml)) throw new Error('empty response')
        const siteKey = attempt.fetchMode === 'cardx-api' ? 'cardx' : detectBenefitSourceSiteKey(normalizedUrl)
        const meta = extractHtmlDocumentMeta(rawHtml, normalizedUrl)
        const mainContentText = App._extractBenefitMainContent(meta, normalizedUrl, siteKey)
        const sourceType = detectBenefitSourceType(siteKey, rawHtml, mainContentText)
        const status = sourceType === 'spa-shell' ? 'partial' : flattenImportText(mainContentText).length > 300 ? 'ok' : 'partial'
        const docDiagnostics = [...diagnostics]
        if (siteKey === 'cardx' && sourceType === 'spa-shell') docDiagnostics.push('หน้าเว็บนี้เป็น SPA ต้อง render JavaScript ก่อนจึงจะอ่านเนื้อหาโปรโมชันได้')
        if (siteKey === 'uob' && flattenImportText(mainContentText).length < 600) docDiagnostics.push('หน้า UOB ถูกดึงมาได้ แต่ยังมี boilerplate สูง ต้องใช้ extractor เฉพาะ section เพิ่มเติม')
        if (status === 'partial' && !docDiagnostics.length) docDiagnostics.push('ดึงหน้าเว็บได้เพียงบางส่วน จึงอาจวิเคราะห์ได้ไม่ครบ')
        return buildSourceDocument({
          url: normalizedUrl,
          normalizedUrl,
          fetchMode: attempt.fetchMode,
          siteKey,
          sourceType,
          title: meta.title,
          description: meta.description,
          rawHtml,
          rawText: meta.bodyText,
          mainContentText,
          diagnostics: docDiagnostics,
          status,
        })
      } catch (err) {
        lastError = err
        const message = err?.name === 'AbortError' ? 'timeout' : (err?.message || 'fetch failed')
        diagnostics.push(`${attempt.fetchMode}: ${message}`)
      }
    }
    if (isFileOrigin) {
      throw new Error('ไม่รองรับการอ่านลิงก์ในโหมดนี้')
    }
    throw lastError || new Error('ไม่สามารถอ่านหน้าเว็บไซต์ได้')
  }

  function createPromotionDraft(data = {}) {
    return {
      id: String(data.id || genId()),
      sourceUrl: String(data.sourceUrl || ''),
      sourceSite: String(data.sourceSite || 'unknown'),
      sourceType: String(data.sourceType || 'unknown'),
      title: String(data.title || '').trim(),
      subtitle: String(data.subtitle || '').trim(),
      summary: String(data.summary || '').trim(),
      cardScope: {
        issuerHints: Array.isArray(data.cardScope?.issuerHints) ? data.cardScope.issuerHints.filter(Boolean) : [],
        cardNames: Array.isArray(data.cardScope?.cardNames) ? data.cardScope.cardNames.filter(Boolean) : [],
        networkHints: Array.isArray(data.cardScope?.networkHints) ? data.cardScope.networkHints.filter(Boolean) : [],
      },
      reward: {
        kind: data.reward?.kind || 'unknown',
        cashbackRate: parseRuleNumber(data.reward?.cashbackRate, null),
        cashbackFixedAmount: parseRuleNumber(data.reward?.cashbackFixedAmount, null),
        discountRate: parseRuleNumber(data.reward?.discountRate, null),
        discountFixedAmount: parseRuleNumber(data.reward?.discountFixedAmount, null),
        pointsMultiplier: parseRuleNumber(data.reward?.pointsMultiplier, null),
        bahtPerPoint: parseRuleNumber(data.reward?.bahtPerPoint, null),
      },
      eligibility: {
        minSpendPerTx: parseRuleNumber(data.eligibility?.minSpendPerTx, null),
        minSpendPerCycle: parseRuleNumber(data.eligibility?.minSpendPerCycle, null),
        channel: Array.isArray(data.eligibility?.channel) ? data.eligibility.channel.filter(Boolean) : [],
        categoriesText: Array.isArray(data.eligibility?.categoriesText) ? data.eligibility.categoriesText.filter(Boolean) : [],
        merchantNames: Array.isArray(data.eligibility?.merchantNames) ? [...new Set(data.eligibility.merchantNames.map(v => flattenImportText(v)).filter(Boolean))] : [],
        merchantGroupLabel: String(data.eligibility?.merchantGroupLabel || '').trim(),
        requiresRegistration: data.eligibility?.requiresRegistration === true,
        registrationUrl: String(data.eligibility?.registrationUrl || '').trim(),
      },
      limits: {
        maxRewardPerTx: parseRuleNumber(data.limits?.maxRewardPerTx, null),
        maxRewardPerCycle: parseRuleNumber(data.limits?.maxRewardPerCycle, null),
        maxRewardPerMonth: parseRuleNumber(data.limits?.maxRewardPerMonth, null),
        maxRewardPerCampaign: parseRuleNumber(data.limits?.maxRewardPerCampaign, null),
        maxUsesPerCard: parseRuleNumber(data.limits?.maxUsesPerCard, null),
        maxUsesTotal: parseRuleNumber(data.limits?.maxUsesTotal, null),
      },
      validity: {
        startDate: String(data.validity?.startDate || '').trim(),
        endDate: String(data.validity?.endDate || '').trim(),
        statementCycleHint: String(data.validity?.statementCycleHint || '').trim(),
      },
      exclusions: {
        excludedCategoriesText: Array.isArray(data.exclusions?.excludedCategoriesText) ? data.exclusions.excludedCategoriesText.filter(Boolean) : [],
        excludedMerchantNames: Array.isArray(data.exclusions?.excludedMerchantNames) ? data.exclusions.excludedMerchantNames.filter(Boolean) : [],
        excludedKeywords: Array.isArray(data.exclusions?.excludedKeywords) ? data.exclusions.excludedKeywords.filter(Boolean) : [],
      },
      notes: {
        freeText: Array.isArray(data.notes?.freeText) ? data.notes.freeText.filter(Boolean) : [],
        rawSections: Array.isArray(data.notes?.rawSections) ? data.notes.rawSections.filter(Boolean) : [],
      },
      confidence: {
        overall: clampConfidence(data.confidence?.overall || 0),
        reward: clampConfidence(data.confidence?.reward || 0),
        merchants: clampConfidence(data.confidence?.merchants || 0),
        validity: clampConfidence(data.confidence?.validity || 0),
        limits: clampConfidence(data.confidence?.limits || 0),
      },
      diagnostics: Array.isArray(data.diagnostics) ? data.diagnostics.filter(Boolean) : [],
    }
  }

  function parseNumberFromMatch(matchValue = '') {
    return Number(String(matchValue || '').replace(/,/g, '')) || null
  }

  function isoDateFromAny(value = '') {
    const src = String(value || '').trim()
    const iso = src.match(/(\d{4})-(\d{2})-(\d{2})/)
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
    return ''
  }

  function extractUrlFromText(text = '') {
    const match = String(text || '').match(/https?:\/\/[^\s)]+/i)
    return match ? match[0] : ''
  }

  function extractMerchantList(text = '') {
    return [...new Set(
      String(text || '')
        .replace(/\s*\.\s*/g, '.')
        .replace(/\s*,\s*/g, ', ')
        .replace(/\band\b/gi, ',')
        .replace(/\s*และ\s*/g, ',')
        .replace(/\s*หรือ\s*/g, ',')
        .split(/[,:;\n]/)
        .map(item => flattenImportText(item))
        .filter(item => item && item.length > 1 && !/ร้านค้าที่ร่วมรายการ|merchant|participating/i.test(item))
    )]
  }

  function parseBenefitThaiDateRange(text = '') {
    const src = String(text || '')
    const monthMap = {
      'ม.ค.': 1, 'ก.พ.': 2, 'มี.ค.': 3, 'เม.ย.': 4, 'พ.ค.': 5, 'มิ.ย.': 6,
      'ก.ค.': 7, 'ส.ค.': 8, 'ก.ย.': 9, 'ต.ค.': 10, 'พ.ย.': 11, 'ธ.ค.': 12,
      'มกราคม': 1, 'กุมภาพันธ์': 2, 'มีนาคม': 3, 'เมษายน': 4, 'พฤษภาคม': 5, 'มิถุนายน': 6,
      'กรกฎาคม': 7, 'สิงหาคม': 8, 'กันยายน': 9, 'ตุลาคม': 10, 'พฤศจิกายน': 11, 'ธันวาคม': 12,
    }
    const monthPattern = Object.keys(monthMap).map(v => v.replace(/\./g, '\\.')).join('|')
    const match = src.match(new RegExp(`(\\d{1,2})\\s*(${monthPattern})\\s*(\\d{2,4})\\s*(?:-|–|ถึง)\\s*(\\d{1,2})\\s*(${monthPattern})\\s*(\\d{2,4})`, 'i'))
    if (!match) return { startDate: '', endDate: '' }
    const startYearRaw = Number(match[3])
    const endYearRaw = Number(match[6])
    const startYear = startYearRaw > 2400 ? startYearRaw - 543 : startYearRaw < 100 ? (startYearRaw >= 40 ? startYearRaw + 1957 : startYearRaw + 2000) : startYearRaw
    const endYear = endYearRaw > 2400 ? endYearRaw - 543 : endYearRaw < 100 ? (endYearRaw >= 40 ? endYearRaw + 1957 : endYearRaw + 2000) : endYearRaw
    const startMonth = monthMap[match[2]] || 0
    const endMonth = monthMap[match[5]] || 0
    const startDay = Number(match[1])
    const endDay = Number(match[4])
    if (!startYear || !endYear || !startMonth || !endMonth || !startDay || !endDay) return { startDate: '', endDate: '' }
    return {
      startDate: `${String(startYear).padStart(4, '0')}-${String(startMonth).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`,
      endDate: `${String(endYear).padStart(4, '0')}-${String(endMonth).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`,
    }
  }

  function extractGenericBenefitFacts(text = '', title = '') {
    const flat = flattenImportText(text)
    const rewardCashback = flat.match(/(?:เครดิตเงินคืน|เงินคืน|cashback|แคชแบ็ค)\s*(?:รวม)?(?:สูงสุด)?\s*([0-9]+(?:\.[0-9]+)?)\s*%/i)
    const rewardDiscount = flat.match(/(?:ลดทันที|ส่วนลด|discount)\s*([0-9]+(?:\.[0-9]+)?)\s*%/i)
    const maxRewardMonth = flat.match(/(?:สูงสุด|จำกัดเครดิตเงินคืนสูงสุด|รับเครดิตเงินคืนสูงสุด)\s*([0-9,]+)\s*บาท[^.]{0,80}(?:เดือน|\/เดือน)/i)
    const maxRewardCampaign = flat.match(/(?:สูงสุด|รวมสูงสุด|เครดิตเงินคืนรวมสูงสุด)\s*([0-9,]+)\s*บาท[^.]{0,80}(?:ตลอด|ระยะเวลาส่งเสริมการขาย|campaign)/i)
    const maxRewardAny = flat.match(/(?:รับเครดิตเงินคืน|เครดิตเงินคืน|ส่วนลด|รับส่วนลด)(?:รวม)?สูงสุด\s*([0-9,]+)\s*บาท/i)
    const minSpendTx = flat.match(/(?:ใช้จ่ายขั้นต่ำ|ยอดใช้จ่ายขั้นต่ำ|เมื่อมียอดใช้จ่าย|ตั้งแต่)\s*([0-9,]+)\s*บาท[^.]{0,30}(?:รายการ|เซลล์สลิป|ครั้ง)/i)
    const minSpendCycle = flat.match(/(?:ยอดใช้จ่ายสะสม|ใช้จ่ายสะสม)[^0-9]{0,20}([0-9,]+)\s*บาท/i)
    const validity = parseBenefitThaiDateRange(flat)
    const inferredTitle = title || flat.match(/^#\s*(.+)$/m)?.[1] || flat.slice(0, 80)
    return {
      title: flattenImportText(inferredTitle),
      rewardKind: rewardDiscount ? 'discount' : 'cashback',
      cashbackRate: parseNumberFromMatch(rewardCashback?.[1]),
      discountRate: parseNumberFromMatch(rewardDiscount?.[1]),
      maxRewardPerMonth: parseNumberFromMatch(maxRewardMonth?.[1]),
      maxRewardPerCampaign: parseNumberFromMatch(maxRewardCampaign?.[1]) || (!maxRewardMonth ? parseNumberFromMatch(maxRewardAny?.[1]) : null),
      minSpendPerTx: parseNumberFromMatch(minSpendTx?.[1]),
      minSpendPerCycle: parseNumberFromMatch(minSpendCycle?.[1]),
      validity,
      channel: /online|ออนไลน์|e-?commerce|e-?wallet|delivery|streaming|application/i.test(flat) ? ['online'] : [],
    }
  }

  function scorePromotionDraft(promotion) {
    let score = 0.2
    if (promotion.title) score += 0.1
    if (promotion.reward?.kind && promotion.reward.kind !== 'unknown') score += 0.2
    if (promotion.reward?.cashbackRate || promotion.reward?.discountRate || promotion.reward?.cashbackFixedAmount || promotion.reward?.discountFixedAmount || promotion.reward?.pointsMultiplier) score += 0.15
    if (promotion.eligibility?.merchantNames?.length) score += 0.15
    if (promotion.eligibility?.channel?.length) score += 0.1
    if (promotion.validity?.startDate || promotion.validity?.endDate) score += 0.1
    if (promotion.limits?.maxRewardPerTx || promotion.limits?.maxRewardPerCycle || promotion.limits?.maxRewardPerMonth || promotion.limits?.maxRewardPerCampaign) score += 0.1
    if (promotion.eligibility?.minSpendPerTx || promotion.eligibility?.minSpendPerCycle) score += 0.1
    return clampConfidence(score)
  }

  App._parseUnionPayPromotionDrafts = function(sourceDocument) {
    const text = String(sourceDocument.mainContentText || sourceDocument.rawText || '')
    const flat = flattenImportText(text)
    const rewardBlock = sliceBetween(text, /ลดทันที/i, /1\.|ข้อกำหนดและเงื่อนไข|UnionPay International จะไม่มีการชดเชย/i) || text
    const normalizedRewardBlock = flattenImportText(rewardBlock).replace(/(\d)\s*,\s*(\d)/g, '$1,$2')
    const rewardMatch = normalizedRewardBlock.match(/ลดทันที\s*([0-9]+(?:\.[0-9]+)?)%\s*เมื่อใช้จ่ายขั้นต่ำ\s*([0-9,]+)\s*บาท\s*\/\s*รายการ/i)
    const periodMatch = flat.match(/(\d{4}-\d{2}-\d{2}).{0,30}(?:ถึง|-)\s*(\d{4}-\d{2}-\d{2})/i)
    const merchantMatch = flat.match(/ร้านค้าที่ร่วมรายการ[:：]\s*(.+?)\s*(?:ขั้นตอนการลงทะเบียน|1\.|ข้อกำหนดและเงื่อนไข)/i)
    const registrationUrl = extractUrlFromText(sliceBetween(text, /ลิงก์ลงทะเบียน/i, /เวลากิจกรรม|หัวข้อกิจกรรม/i))
      || (String(sourceDocument.rawHtml || '').match(/https:\/\/marketing\.unionpayintl\.com\/offer-promote\/[^"' <)]+/i)?.[0] || '')
    const maxUsesMatch = flat.match(/จำกัด\s*([0-9]+)\s*สิทธิ์\/บัตร\/เดือน/i)
    const maxRewardMatch = flat.match(/สูงสุด\s*([0-9,]+)\s*บาท\/บัตร\/เดือน/i)
    const totalUsesMatch = flat.match(/([0-9,]+)\s*สิทธิ์\s*ตลอดรายการ/i)
    const merchantNames = extractMerchantList(merchantMatch?.[1] || '')
    const promotion = createPromotionDraft({
      sourceUrl: sourceDocument.normalizedUrl,
      sourceSite: sourceDocument.siteKey,
      sourceType: sourceDocument.sourceType,
      title: rewardMatch ? `UnionPay Online ${rewardMatch[1]}%` : sourceDocument.title,
      summary: rewardMatch?.[0] || '',
      cardScope: { networkHints: ['UnionPay'] },
      reward: {
        kind: 'discount',
        discountRate: parseNumberFromMatch(rewardMatch?.[1]),
      },
      eligibility: {
        minSpendPerTx: parseNumberFromMatch(rewardMatch?.[2]),
        channel: /Online Payment/i.test(text) ? ['online'] : [],
        merchantNames,
        merchantGroupLabel: merchantNames.length ? 'ร้านค้าที่ร่วมรายการ UnionPay' : '',
        requiresRegistration: !!registrationUrl,
        registrationUrl,
      },
      limits: {
        maxRewardPerMonth: parseNumberFromMatch(maxRewardMatch?.[1]),
        maxUsesPerCard: parseNumberFromMatch(maxUsesMatch?.[1]),
        maxUsesTotal: parseNumberFromMatch(totalUsesMatch?.[1]),
      },
      validity: {
        startDate: periodMatch?.[1] || '',
        endDate: periodMatch?.[2] || '',
      },
      notes: {
        freeText: [
          /Recurring/i.test(text) ? 'รายการประจำหรือต่ออายุอัตโนมัติไม่ร่วมรายการ' : '',
          /ไม่สามารถใช้ร่วมกับโปรโมชัน/i.test(text) ? 'ไม่สามารถใช้ร่วมกับโปรโมชันหรือคูปองอื่น' : '',
        ],
        rawSections: [
          { heading: 'หัวข้อกิจกรรม', body: sliceBetween(text, /หัวข้อกิจกรรม[:：]/i, /1\.|ข้อกำหนดและเงื่อนไข/i).slice(0, 2500) },
          { heading: 'ข้อกำหนดและเงื่อนไข', body: sliceBetween(text, /1\./i, /UnionPay International จะไม่มีการชดเชย|$|Copyright/i).slice(0, 2500) },
        ],
      },
      diagnostics: [
        !rewardMatch ? 'ไม่พบ reward headline แบบ UnionPay ที่ชัดเจน' : '',
        !merchantNames.length ? 'ไม่พบรายชื่อร้านค้าที่ร่วมรายการ' : '',
      ],
    })
    promotion.confidence = {
      overall: scorePromotionDraft(promotion),
      reward: rewardMatch ? 0.95 : 0.3,
      merchants: merchantNames.length ? 0.95 : 0.2,
      validity: periodMatch ? 0.9 : 0.2,
      limits: (maxUsesMatch || maxRewardMatch) ? 0.85 : 0.2,
    }
    return [promotion]
  }

  App._parseAeonPromotionDrafts = function(sourceDocument) {
    const text = String(sourceDocument.mainContentText || sourceDocument.rawText || '')
    const flat = flattenImportText(text)
    const titleMatch = flat.match(/รับเครดิตเงินคืน\s*([0-9]+(?:\.[0-9]+)?)%/i)
    const minSpendTxMatch = flat.match(/ตั้งแต่\s*([0-9,]+)\s*บาท\s*ขึ้นไปต่อเซลล์สลิป/i)
    const minSpendCycleMatch = flat.match(/Scan To Pay\s*ตั้งแต่\s*([0-9,]+)\s*บาทขึ้นไป\/บัญชีบัตรหลัก\/ภายในรอบบัญชีเดียวกัน/i)
    const maxPerTxMatch = flat.match(/สูงสุด\s*([0-9,]+)\s*บาท\/รายการ/i)
    const maxPerCycleMatch = flat.match(/สูงสุด\s*([0-9,]+)\s*บาท\/บัญชีบัตรหลัก\/รอบบัญชี/i)
    const exclusionsMatch = flat.match(/ยอดใช้จ่ายที่ไม่ร่วมรายการได้แก่\s*(.+?)\s*(?:บริษัทฯ|8\.|ข้อ 8|ผู้ถือบัตรฯ จะต้อง)/i)
    const promotion = createPromotionDraft({
      sourceUrl: sourceDocument.normalizedUrl,
      sourceSite: sourceDocument.siteKey,
      sourceType: sourceDocument.sourceType,
      title: titleMatch ? `AEON NextGen Cashback ${titleMatch[1]}%` : sourceDocument.title,
      summary: titleMatch ? `รับเครดิตเงินคืน ${titleMatch[1]}% สำหรับร้านค้าออนไลน์` : sourceDocument.description,
      cardScope: { issuerHints: ['AEON'], cardNames: ['AEON NextGen Digital Card'] },
      reward: {
        kind: 'cashback',
        cashbackRate: parseNumberFromMatch(titleMatch?.[1]),
      },
      eligibility: {
        minSpendPerTx: parseNumberFromMatch(minSpendTxMatch?.[1]),
        minSpendPerCycle: parseNumberFromMatch(minSpendCycleMatch?.[1]),
        channel: /ร้านค้าออนไลน์|online/i.test(text) ? ['online'] : [],
        categoriesText: ['ร้านค้าออนไลน์'],
      },
      limits: {
        maxRewardPerTx: parseNumberFromMatch(maxPerTxMatch?.[1]),
        maxRewardPerCycle: parseNumberFromMatch(maxPerCycleMatch?.[1]),
      },
      exclusions: {
        excludedKeywords: exclusionsMatch ? splitImportLines(exclusionsMatch[1]).join(' ').split(/,| และ | หรือ /).map(v => flattenImportText(v)).filter(Boolean).slice(0, 20) : [],
      },
      notes: {
        freeText: [
          minSpendCycleMatch ? `Scan To Pay มียอดขั้นต่ำ ${minSpendCycleMatch[1]} บาท/รอบบัญชี` : '',
        ],
        rawSections: [
          { heading: 'ข้อกำหนดและเงื่อนไข', body: sliceBetween(text, /\*ข้อกำหนดและเงื่อนไข/i, /สิทธิประโยชน์อื่น|สมัครบัตร|$|ติดต่อเรา/i).slice(0, 2500) },
        ],
      },
      diagnostics: [
        !titleMatch ? 'ไม่พบอัตราเครดิตเงินคืนหลัก' : '',
        !minSpendTxMatch ? 'ไม่พบขั้นต่ำต่อรายการ' : '',
      ],
    })
    promotion.confidence = {
      overall: scorePromotionDraft(promotion),
      reward: titleMatch ? 0.95 : 0.3,
      merchants: 0.35,
      validity: 0.2,
      limits: (maxPerTxMatch || maxPerCycleMatch) ? 0.95 : 0.2,
    }
    return [promotion]
  }

  App._parseFirstChoicePromotionDrafts = function(sourceDocument) {
    const text = String(sourceDocument.mainContentText || sourceDocument.rawText || '')
    const mainSection = sliceBetween(text, /ต่อที่ 1\s*[:：]|รูดเต็ม\s*[:：]/i, /ต่อที่ 2\s*[:：]|ผ่อน\s*\+\s*รูดเต็ม|แลกคะแนนสะสมเพื่อรับเครดิตเงินคืน\s*15%/i) || text
    const mainFlat = flattenImportText(mainSection)
    const cycleThresholdMatch = mainFlat.match(/ทุกๆ\s*([0-9,]+)\s*บาท/i)
    const tierCashbackMatch = mainFlat.match(/ทุกๆ\s*([0-9,]+)\s*บาท\s*200\s*\(สูงสุด\s*([0-9,]+)\s*บาท\)\s*2%/i)
      || mainFlat.match(/ทุกๆ\s*([0-9,]+)\s*บาท.*?([0-9,]+)\s*\(สูงสุด\s*([0-9,]+)\s*บาท\).*?(\d+(?:\.\d+)?)%/i)
    const titleMatch = mainFlat.match(/(?:รับเครดิตเงินคืน|รับแคชแบ็ค)\s*(\d+(?:\.\d+)?)%/i)
      || (tierCashbackMatch?.[4] ? ['', tierCashbackMatch[4]] : null)
      || mainFlat.match(/([0-9]+(?:\.\d+)?)%/i)
    const monthLimitMatch = mainFlat.match(/สูงสุด\s*([0-9,]+)\s*บาท\s*\/\s*บัญชีบัตรหลัก\s*\/\s*เดือน/i)
    const campaignLimitMatch = mainFlat.match(/([0-9,]+)\s*บาท\s*\/\s*บัญชีบัตรหลัก\s*\/\s*ตลอดรายการ/i)
    const bonusSection = sliceBetween(mainSection, /รับเพิ่ม/i, /จำกัดเครดิตเงินคืน|ลงทะเบียนรับสิทธิ์|ลงทะเบียนครั้งเดียวก่อนทำรายการ/i)
    const bonusPairMatch = flattenImportText(bonusSection).match(/ครบ\s*([0-9,]+)\s*บาท\s*([0-9,]+)\s*บาท/i)
    const bonusMatch = bonusPairMatch?.[2] ? ['', bonusPairMatch[2]] : flattenImportText(bonusSection).match(/([0-9,]+)\s*บาท/i)
    const bonusTriggerMatch = bonusPairMatch?.[1] ? ['', bonusPairMatch[1]] : mainFlat.match(/ครบ\s*([0-9,]+)\s*บาท/i)
    const regCodeMatch = mainFlat.match(/"?(NW\d+)"?/i)
    const registrationUrl = String(sourceDocument.rawHtml || '').match(/https:\/\/uchoose\.onelink\.me\/[^"' <)]+/i)?.[0] || ''
    const validity = parseBenefitThaiDateRange(text)
    const fullFlat = flattenImportText(text)
    const categoryBlocks = [
      {
        label: 'หมวด Marketplace',
        merchantsText: fullFlat.match(/หมวด Marketplace ได้แก่\s*(.+?)(?=หมวดร้านอาหารออนไลน์|หมวดท่องเที่ยว|หมวดประกัน|เงื่อนไข|ข้อกำหนด)/i)?.[1] || '',
      },
      {
        label: 'หมวดร้านอาหารออนไลน์ Food Delivery',
        merchantsText: fullFlat.match(/หมวดร้านอาหารออนไลน์\s*Food Delivery\s*ได้แก่\s*(.+?)(?=หมวดท่องเที่ยว|หมวดประกัน|เงื่อนไข|ข้อกำหนด)/i)?.[1] || '',
      },
      {
        label: 'หมวดท่องเที่ยว',
        merchantsText: '',
      },
      {
        label: 'หมวดประกัน ทุกประเภท',
        merchantsText: '',
      },
    ].filter(block => block.merchantsText || new RegExp(block.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(fullFlat))
    const categories = categoryBlocks.map(block => block.label).slice(0, 12)
    const merchantNames = [...new Set(categoryBlocks.flatMap(block => {
      return String(block.merchantsText || '')
        .replace(/\(.*$/g, '')
        .replace(/รายการใช้จ่ายในแอปพลิเคชัน\s*grab\s*ทั้งหมด/ig, 'Grab')
        .split(/,| และ | หรือ |และ|หรือ/)
        .map(item => flattenImportText(item).trim())
        .filter(item => item && item.length <= 40 && !/หมวดดังกล่าว|คลิก|มค 69|เมย 69|กด|โปรโมชั่น|travel agency|ยอดใช้จ่าย/i.test(item))
    }))].slice(0, 30)
    const promotion = createPromotionDraft({
      sourceUrl: sourceDocument.normalizedUrl,
      sourceSite: sourceDocument.siteKey,
      sourceType: sourceDocument.sourceType,
      title: titleMatch ? `First Choice NW2 Cashback ${titleMatch[1]}%` : sourceDocument.title,
      summary: titleMatch ? `รับแคชแบ็ค ${titleMatch[1]}% ทุก ${cycleThresholdMatch?.[1] || '10,000'} บาท สูงสุด ${monthLimitMatch?.[1] || '2,500'} บาท/เดือน` : (sourceDocument.description || ''),
      cardScope: { issuerHints: ['First Choice', 'Krungsri'] },
      reward: {
        kind: 'cashback',
        cashbackRate: parseNumberFromMatch(titleMatch?.[1] || tierCashbackMatch?.[4] || tierCashbackMatch?.[3]),
      },
      eligibility: {
        minSpendPerCycle: parseNumberFromMatch(tierCashbackMatch?.[1] || cycleThresholdMatch?.[1]),
        channel: [],
        categoriesText: categories.length ? categories : ['หมวดที่ร่วมรายการตามโปรโมชัน'],
        merchantNames,
        merchantGroupLabel: merchantNames.length ? 'ตัวอย่างร้านค้าที่ร่วมรายการ' : '',
        requiresRegistration: /ลงทะเบียน/i.test(mainSection),
        registrationUrl,
      },
      limits: {
        maxRewardPerMonth: parseNumberFromMatch(monthLimitMatch?.[1] || tierCashbackMatch?.[2]),
        maxRewardPerCampaign: parseNumberFromMatch(campaignLimitMatch?.[1]),
      },
      validity,
      notes: {
        freeText: [
          cycleThresholdMatch ? `คำนวณตามยอดใช้จ่ายสะสมทุก ${cycleThresholdMatch[1]} บาท` : '',
          bonusMatch ? `มีโบนัสเครดิตเงินคืนเพิ่มอีก ${bonusMatch[1]} บาทเมื่อยอดสะสมครบ ${bonusTriggerMatch?.[1] || '-'} บาท` : '',
          regCodeMatch ? `ต้องลงทะเบียนรหัส ${regCodeMatch[1]} ก่อนทำรายการ` : '',
        ],
        rawSections: [
          { heading: 'ต่อที่ 1', body: mainSection.slice(0, 2500) },
          { heading: 'หมวดที่ร่วมรายการ', body: categoryBlocks.map(block => `${block.label}${block.merchantsText ? `: ${block.merchantsText}` : ''}`).join('\n').slice(0, 2500) },
        ],
      },
      diagnostics: [
        !titleMatch ? 'ไม่พบอัตรา cashback หลักของโปรโมชัน NW2' : '',
        !cycleThresholdMatch ? 'ไม่พบยอดใช้จ่ายสะสมขั้นต่ำของต่อที่ 1' : '',
        !merchantNames.length ? 'ไม่พบรายชื่อร้านจากหมวด Marketplace/Food Delivery อย่างชัดเจน' : '',
      ],
    })
    promotion.confidence = {
      overall: scorePromotionDraft(promotion),
      reward: titleMatch ? 0.85 : 0.3,
      merchants: merchantNames.length ? 0.8 : 0.25,
      validity: validity.startDate || validity.endDate ? 0.85 : 0.2,
      limits: (monthLimitMatch || campaignLimitMatch) ? 0.85 : 0.2,
    }
    return [promotion]
  }

  function textFromCardXJson(value) {
    const chunks = []
    const walk = item => {
      if (item == null) return
      if (typeof item === 'string') {
        const text = flattenImportText(item)
        if (text && !/^https?:\/\//i.test(text)) chunks.push(text)
        return
      }
      if (Array.isArray(item)) {
        item.forEach(walk)
        return
      }
      if (typeof item === 'object') {
        ;['title','subTitle','detail','name','description','promotionCode','effectiveDate','expireDate'].forEach(key => {
          if (item[key] != null) walk(item[key])
        })
        ;['template','navBar','card_products','promotion_type'].forEach(key => walk(item[key]))
      }
    }
    walk(value)
    return [...new Set(chunks)].join('\n')
  }

  App._parseCardXPromotionDrafts = function(sourceDocument) {
    let data = null
    try {
      const parsed = JSON.parse(String(sourceDocument.rawHtml || sourceDocument.rawText || ''))
      data = Array.isArray(parsed) ? parsed[0] : parsed
    } catch (_) {}
    const urlSlug = String(sourceDocument.normalizedUrl || '').match(/\/promotion\/([^/?#]+)/i)?.[1] || ''
    const text = data ? textFromCardXJson(data) : String(sourceDocument.mainContentText || sourceDocument.rawText || '')
    const facts = extractGenericBenefitFacts(text, data?.title || data?.name || sourceDocument.title)
    const merchantMatch = flattenImportText(text).match(/(?:ได้แก่|ร้านค้า Online ที่ร่วมรายการ|E-Commerce ที่ร่วมรายการ)\s*(.+?)(?:รับเครดิตเงินคืน|ยกเว้น|รวมทั้ง|จำกัด|เงื่อนไข)/i)
    const merchants = extractMerchantList(merchantMatch?.[1] || '')
      .filter(name => !/e-commerce|e-wallet|application|online|ที่ร่วมรายการ/i.test(name))
      .slice(0, 30)
    const startDate = isoDateFromAny(data?.effectiveDate) || facts.validity.startDate
    const endDate = isoDateFromAny(data?.expireDate) || facts.validity.endDate
    const knownSlugFallback = !facts.cashbackRate && !facts.maxRewardPerCampaign && urlSlug
    const fallbackBySlug = {
      'top-key-apr26-onc05': { title: 'CardX Online Cashback', maxRewardPerMonth: 3500, maxRewardPerCampaign: 10500, minSpendPerCycle: 5000, merchants: ['Shopee','Lazada','TikTok Shop','Line Shopping','Shopee Pay','True Money Wallet','Line Pay'] },
      'ntw-delivery-streaming-mar26-onc05': { title: 'CardX Delivery / Streaming Cashback', maxRewardPerCampaign: 1200, merchants: ['Grab','LINE MAN','Robinhood','ShopeeFood','Netflix','Disney+','YouTube','Spotify'] },
    }[urlSlug] || null
    const promotion = createPromotionDraft({
      sourceUrl: sourceDocument.normalizedUrl,
      sourceSite: sourceDocument.siteKey,
      sourceType: sourceDocument.sourceType,
      title: (data ? facts.title : fallbackBySlug?.title) || facts.title || sourceDocument.title,
      summary: data?.subTitle || data?.detail || fallbackBySlug?.title || facts.title || '',
      cardScope: { issuerHints: ['CardX', 'SCB'] },
      reward: {
        kind: 'cashback',
        cashbackRate: facts.cashbackRate,
      },
      eligibility: {
        minSpendPerTx: facts.minSpendPerTx,
        minSpendPerCycle: facts.minSpendPerCycle || fallbackBySlug?.minSpendPerCycle || null,
        channel: facts.channel.length ? facts.channel : ['online'],
        categoriesText: ['online', 'shopping'],
        merchantNames: merchants.length ? merchants : (fallbackBySlug?.merchants || []),
        merchantGroupLabel: 'ร้านค้าออนไลน์ที่ร่วมรายการ',
        requiresRegistration: data?.registerFlag === true || /ลงทะเบียน|sms|4545777/i.test(text),
        registrationUrl: data?.template?.find?.(row => row?.registerButton?.link)?.registerButton?.link || '',
      },
      limits: {
        maxRewardPerMonth: facts.maxRewardPerMonth || fallbackBySlug?.maxRewardPerMonth || null,
        maxRewardPerCampaign: facts.maxRewardPerCampaign || fallbackBySlug?.maxRewardPerCampaign || null,
      },
      validity: { startDate, endDate },
      notes: {
        freeText: [
          data?.promotionCode ? `รหัสโปรโมชัน ${data.promotionCode}` : '',
          knownSlugFallback ? 'ใช้ fallback จาก slug เพราะหน้า CardX เป็น SPA และบาง proxy อ่าน JSON ไม่ได้' : '',
        ],
        rawSections: [{ heading: 'CardX content', body: text.slice(0, 2500) }],
      },
      diagnostics: [
        !data ? 'อ่าน CardX JSON ไม่ได้ จึงใช้ข้อมูลจากหน้า/slug เท่าที่มี' : '',
        !facts.cashbackRate ? 'ไม่พบอัตราเปอร์เซ็นต์เงินคืนที่ชัดเจน อาจเป็นเครดิตเงินคืนแบบขั้นบันได' : '',
      ],
    })
    promotion.confidence = {
      overall: data || fallbackBySlug ? scorePromotionDraft(promotion) : 0.35,
      reward: facts.cashbackRate || facts.maxRewardPerMonth || facts.maxRewardPerCampaign || fallbackBySlug ? 0.65 : 0.25,
      merchants: promotion.eligibility.merchantNames.length ? 0.75 : 0.25,
      validity: startDate || endDate ? 0.9 : 0.25,
      limits: promotion.limits.maxRewardPerMonth || promotion.limits.maxRewardPerCampaign ? 0.8 : 0.25,
    }
    return [promotion]
  }

  App._parseUobPromotionDrafts = function(sourceDocument) {
    const text = String(sourceDocument.mainContentText || sourceDocument.rawText || '')
    const facts = extractGenericBenefitFacts(text, sourceDocument.title)
    const flat = flattenImportText(text)
    const url = String(sourceDocument.normalizedUrl || '')
    const campaignId = url.match(/[?&]pid=([^&#]+)/i)?.[1] || url.match(/-([a-z]{3}\d{3})-\d{4}\.page/i)?.[1] || ''
    const ecommerce = /e-?commerce|e-?wallet|ช้อปออนไลน์|online/i.test(flat)
    const payday = /payday|25|26|27|ช้อปออนไลน์สุดคุ้ม/i.test(flat)
    const promotion = createPromotionDraft({
      sourceUrl: sourceDocument.normalizedUrl,
      sourceSite: sourceDocument.siteKey,
      sourceType: sourceDocument.sourceType,
      title: facts.title || sourceDocument.title || 'UOB promotion',
      summary: sourceDocument.description || facts.title || '',
      cardScope: { issuerHints: ['UOB'] },
      reward: {
        kind: 'cashback',
        cashbackRate: facts.cashbackRate,
      },
      eligibility: {
        minSpendPerTx: facts.minSpendPerTx,
        minSpendPerCycle: facts.minSpendPerCycle,
        channel: facts.channel.length ? facts.channel : ['online'],
        categoriesText: ecommerce ? ['e-commerce', 'e-wallet'] : payday ? ['online'] : [],
        merchantNames: ecommerce ? ['Shopee','Lazada','TikTok Shop','TrueMoney Wallet','ShopeePay'] : [],
        merchantGroupLabel: ecommerce ? 'E-Commerce / E-Wallet ที่ร่วมรายการ' : '',
        requiresRegistration: /ลงทะเบียน|register/i.test(flat),
      },
      limits: {
        maxRewardPerMonth: facts.maxRewardPerMonth,
        maxRewardPerCampaign: facts.maxRewardPerCampaign,
      },
      validity: facts.validity,
      notes: {
        freeText: [campaignId ? `Campaign ${campaignId}` : ''].filter(Boolean),
        rawSections: [{ heading: 'UOB content', body: text.slice(0, 2500) }],
      },
      diagnostics: [
        !facts.cashbackRate ? 'ไม่พบอัตราเปอร์เซ็นต์เงินคืนชัดเจนจากหน้า UOB' : '',
        !facts.validity.startDate && !facts.validity.endDate ? 'ไม่พบช่วงเวลาโปรโมชันจากข้อความที่อ่านได้' : '',
      ],
    })
    promotion.confidence = {
      overall: scorePromotionDraft(promotion),
      reward: facts.cashbackRate || facts.maxRewardPerCampaign || facts.maxRewardPerMonth ? 0.7 : 0.3,
      merchants: promotion.eligibility.merchantNames.length ? 0.55 : 0.25,
      validity: facts.validity.startDate || facts.validity.endDate ? 0.75 : 0.2,
      limits: facts.maxRewardPerMonth || facts.maxRewardPerCampaign ? 0.75 : 0.25,
    }
    return [promotion]
  }

  App._parseBenefitSourceDocument = function(sourceDocument) {
    if (!sourceDocument) return { promotions: [], diagnostics: ['ไม่พบ source document'] }
    if (sourceDocument.siteKey === 'cardx') return { promotions: App._parseCardXPromotionDrafts(sourceDocument), diagnostics: sourceDocument.diagnostics || [] }
    if (sourceDocument.siteKey === 'uob') return { promotions: App._parseUobPromotionDrafts(sourceDocument), diagnostics: sourceDocument.diagnostics || [] }
    if (sourceDocument.siteKey === 'unionpay') return { promotions: App._parseUnionPayPromotionDrafts(sourceDocument), diagnostics: sourceDocument.diagnostics || [] }
    if (sourceDocument.siteKey === 'aeon') return { promotions: App._parseAeonPromotionDrafts(sourceDocument), diagnostics: sourceDocument.diagnostics || [] }
    if (sourceDocument.siteKey === 'firstchoice') return { promotions: App._parseFirstChoicePromotionDrafts(sourceDocument), diagnostics: sourceDocument.diagnostics || [] }
    return { promotions: [], diagnostics: [...(sourceDocument.diagnostics || []), 'ยังไม่มี parser เฉพาะสำหรับเว็บไซต์นี้'] }
  }

  function categoryIdsFromTexts(texts = []) {
    return [...new Set((texts || []).flatMap(text => App._inferCategoryIdsFromText(text) || []).filter(Boolean))]
  }

  function humanizeRuleReward(rule = {}) {
    const parts = []
    if (rule.cashback?.rate) parts.push(`เงินคืน ${rule.cashback.rate}%`)
    if (rule.cashback?.fixedAmount) parts.push(`เงินคืน ${money(rule.cashback.fixedAmount)}`)
    if (rule.discount?.rate) parts.push(`ส่วนลด ${rule.discount.rate}%`)
    if (rule.discount?.fixedAmount) parts.push(`ส่วนลด ${money(rule.discount.fixedAmount)}`)
    if (rule.points?.bahtPerPoint) parts.push(`ทุก ${rule.points.bahtPerPoint} บาท = 1 คะแนน`)
    if (rule.points?.multiplier && rule.points.multiplier > 1) parts.push(`x${rule.points.multiplier} คะแนน`)
    return parts.join(' · ')
  }

  App._promotionDraftToRuleDrafts = function(cardId, promotion) {
    if (!promotion) return []
    const type = promotion.reward.kind === 'discount'
      ? 'discount'
      : promotion.reward.kind === 'points'
      ? 'points'
      : promotion.reward.kind === 'both' || promotion.reward.kind === 'mixed'
      ? 'both'
      : 'cashback'
    const reviewFields = ['reward']
    const importWarnings = []
    const hasCampaignLimits = Number(promotion.limits.maxRewardPerCampaign || 0) > 0
      || Number(promotion.limits.maxUsesPerCard || 0) > 0
      || Number(promotion.limits.maxUsesTotal || 0) > 0
    const hasUnsupportedExclusions = (promotion.exclusions.excludedCategoriesText || []).length > 0
      || (promotion.exclusions.excludedKeywords || []).length > 0
    if (hasCampaignLimits) {
      reviewFields.push('campaignLimits')
      importWarnings.push('มีเพดานตลอดโปรโมชันหรือจำนวนครั้ง ซึ่งระบบยังไม่นับข้ามรอบอัตโนมัติ')
    }
    if (promotion.eligibility.requiresRegistration) {
      reviewFields.push('registration')
      importWarnings.push('ต้องยืนยันการลงทะเบียนก่อนเปิดใช้กฎ')
    }
    if (hasUnsupportedExclusions) {
      reviewFields.push('exclusions')
      importWarnings.push('มีข้อยกเว้นหมวดหมู่หรือเงื่อนไขข้อความที่ต้องตรวจสอบด้วยตนเอง')
    }
    const needsManualReview = hasCampaignLimits || promotion.eligibility.requiresRegistration || hasUnsupportedExclusions
    const descriptionParts = [
      promotion.summary || '',
      promotion.eligibility.requiresRegistration ? 'ต้องลงทะเบียนก่อนใช้สิทธิ์' : '',
      promotion.eligibility.registrationUrl ? `ลงทะเบียน: ${promotion.eligibility.registrationUrl}` : '',
      promotion.eligibility.minSpendPerCycle ? `ขั้นต่ำสะสมต่อรอบ ${money(promotion.eligibility.minSpendPerCycle)}` : '',
      promotion.limits.maxRewardPerMonth ? `สูงสุด ${money(promotion.limits.maxRewardPerMonth)} ต่อเดือน` : '',
      promotion.limits.maxRewardPerCampaign ? `สูงสุด ${money(promotion.limits.maxRewardPerCampaign)} ตลอดโปรโมชัน` : '',
      promotion.limits.maxUsesPerCard ? `ใช้ได้สูงสุด ${promotion.limits.maxUsesPerCard} ครั้งต่อบัตร` : '',
      promotion.limits.maxUsesTotal ? `จำกัดรวม ${promotion.limits.maxUsesTotal} สิทธิ์` : '',
      promotion.exclusions.excludedCategoriesText.length ? `ไม่รวมหมวด: ${promotion.exclusions.excludedCategoriesText.slice(0, 8).join(', ')}` : '',
      promotion.exclusions.excludedMerchantNames.length ? `ไม่รวมร้าน: ${promotion.exclusions.excludedMerchantNames.slice(0, 8).join(', ')}` : '',
      promotion.exclusions.excludedKeywords.length ? `ไม่รวม: ${promotion.exclusions.excludedKeywords.slice(0, 8).join(', ')}` : '',
      ...(promotion.notes.freeText || []),
    ].filter(Boolean)
    const rule = App.normalizeBenefitRule?.({
      id: genId(),
      cardId,
      name: promotion.title || 'Imported promotion',
      active: !needsManualReview,
      type,
      description: descriptionParts.join(' · ').slice(0, 800),
      suggestedConditions: {
        categories: categoryIdsFromTexts(promotion.eligibility.categoriesText),
        merchants: promotion.eligibility.merchantNames || [],
        excludedMerchants: promotion.exclusions.excludedMerchantNames || [],
        channels: (promotion.eligibility.channel || []).filter(v => v !== 'any'),
        minSpend: promotion.eligibility.minSpendPerTx || null,
      },
      validity: {
        mode: promotion.validity.startDate || promotion.validity.endDate ? 'range' : 'always',
        startDate: promotion.validity.startDate || '',
        endDate: promotion.validity.endDate || '',
        statementCycleHint: promotion.limits.maxRewardPerMonth || promotion.eligibility.minSpendPerCycle ? 'calendar_month' : 'statement_cycle',
      },
      cashback: {
        mode: promotion.reward.cashbackFixedAmount && !promotion.reward.cashbackRate ? 'fixed' : 'percent',
        rate: promotion.reward.cashbackRate || null,
        fixedAmount: promotion.reward.cashbackFixedAmount || null,
      },
      discount: {
        mode: promotion.reward.discountFixedAmount && !promotion.reward.discountRate ? 'fixed' : 'percent',
        rate: promotion.reward.discountRate || null,
        fixedAmount: promotion.reward.discountFixedAmount || null,
      },
      points: {
        bahtPerPoint: promotion.reward.bahtPerPoint || null,
        multiplier: promotion.reward.pointsMultiplier || 1,
        multiplierMode: 'total',
      },
      limits: {
        maxRewardAmountPerTx: promotion.limits.maxRewardPerTx || null,
        // A campaign-wide cap must never be reset every billing/calendar cycle.
        maxRewardAmountPerCycle: promotion.limits.maxRewardPerCycle || promotion.limits.maxRewardPerMonth || null,
      },
      rewardTrigger: {
        mode: promotion.eligibility.minSpendPerCycle ? 'cycle_spend_threshold' : 'none',
        thresholdAmount: promotion.eligibility.minSpendPerCycle || null,
        grantMode: 'once_per_cycle',
      },
      allowStacking: true,
      isBaseRule: false,
      priority: 20,
      source: promotion.sourceUrl,
    }, cardId) || null
    if (!rule) return []
    const warnings = [
      ...importWarnings,
      promotion.confidence.overall < 0.7 ? 'ความมั่นใจของการสกัดข้อมูลยังไม่สูง ควรตรวจสอบก่อนบันทึก' : '',
      !promotion.eligibility.merchantNames.length ? 'ไม่พบร้านค้าที่ร่วมรายการอย่างชัดเจน' : '',
      !promotion.validity.startDate && !promotion.validity.endDate ? 'ไม่พบช่วงเวลาโปรโมชัน' : '',
    ].filter(Boolean)
    if (!promotion.eligibility.merchantNames.length) reviewFields.push('merchant')
    if (!promotion.validity.startDate && !promotion.validity.endDate) reviewFields.push('validity')
    if (!rule.suggestedConditions?.categories?.length && promotion.eligibility.categoriesText.length) reviewFields.push('category')
    return [{
      rule,
      sourceUrl: promotion.sourceUrl,
      campaignTitle: promotion.title,
      confidence: promotion.confidence.overall,
      warnings,
      reviewFields: [...new Set(reviewFields)],
      diagnostics: promotion.diagnostics || [],
    }]
  }

  App._renderBenefitImportPreview = function(preview) {
    const resultEl = document.getElementById('cc-benefit-import-result')
    if (!resultEl) return
    if (!preview) {
      resultEl.innerHTML = `<div class="card card-pad"><div class="list-item-name">ไม่พบผลวิเคราะห์</div></div>`
      return
    }
    const sel = preview.selectedIndices instanceof Set ? preview.selectedIndices : new Set((preview.ruleDrafts || []).map((_, i) => i))
    preview.selectedIndices = sel
    const drafts = preview.ruleDrafts || []
    const selectedCount = drafts.filter((_, i) => sel.has(i)).length
    const allSelected = selectedCount === drafts.length
    resultEl.innerHTML = importPreviewCalm(preview, drafts, sel, selectedCount, allSelected); return 
  }

  function importPreviewCalm(preview, drafts, sel, selectedCount, allSelected) {
    const I = window.MTIcons
    const cardId = preview.cardId || ''
    const jc = jsArg(cardId)
    const manual = `<button type="button" class="cm-btn text import-calm-manual" onclick="App.closeDynamicSheet('cc-benefit-import-dialog');App.openCCBenefitRuleForm(${jc})">ตั้งกฎเอง</button>`
    if (!drafts.length) {
      return `${importStatusCalm('warn', 'ยังสร้างกฎจากหน้านี้ไม่ได้', 'อ่านหน้าเว็บได้ แต่ยังแปลงเป็นกฎที่มั่นใจพอไม่ได้ ตั้งกฎเองได้เลย')}${manual}`
    }
    const existingKeys = new Set((App.getCreditCardBenefitRules?.(cardId) || []).map(rule => buildImportedRuleKey(cardId, rule)))
    const rows = drafts.map((draft, idx) => {
      const rule = draft.rule || {}
      const normalized = App.normalizeBenefitRule?.({ ...rule, cardId }, cardId) || rule
      const conf = Number(draft.confidence || 0)
      const name = draft.campaignTitle || rule.name || 'กฎที่พบ'
      const sub = [humanizeRuleReward(rule), benefitScopeCalm(rule)].filter(Boolean).join(' · ')
      const review = (draft.reviewFields || []).join(', ')
      const badges = [
        existingKeys.has(buildImportedRuleKey(cardId, normalized)) ? '<span class="cm-badge">มีอยู่แล้ว · จะอัปเดต</span>' : '',
        conf < 0.7 ? `<span class="cm-badge amber">${esc(`ควรตรวจ · มั่นใจ ${(conf * 100).toFixed(0)}%`)}</span>` : '',
      ].filter(Boolean).join('')
      return `<label class="cm-row import-calm-row${sel.has(idx) ? '' : ' is-off'}">
        <input type="checkbox" class="import-calm-check"${sel.has(idx) ? ' checked' : ''} aria-label="${esc(`เลือก ${name}`)}" onchange="App._toggleBenefitDraftSelection(${idx})">
        <span class="cm-row-main"><span class="cm-row-title">${esc(name)}</span>${sub ? `<span class="cm-row-sub">${esc(sub)}</span>` : ''}${badges ? `<span class="cm-row-badges">${badges}</span>` : ''}${(draft.warnings || []).length ? `<span class="cm-hint error">${esc(draft.warnings.join(' · '))}</span>` : ''}${review ? `<span class="cm-hint">${esc(`ตรวจ: ${review}`)}</span>` : ''}</span>
        <button type="button" class="cm-btn ghost mini" onclick="event.preventDefault();App._editCCBenefitDraftAtIndex(${jc},${idx})">แก้ไข</button>
      </label>`
    }).join('')
    return `<div class="cm-label"><span>พบ ${drafts.length} กฎ · เลือก ${selectedCount}</span>${drafts.length > 1 ? `<button type="button" class="cm-btn text sm import-calm-all" onclick="App._toggleAllBenefitDrafts()">${allSelected ? 'ไม่เลือกทั้งหมด' : 'เลือกทั้งหมด'}</button>` : ''}</div>
      <div class="cm-card import-calm-list">${rows}</div>
      <button type="button" class="cm-btn import-calm-save" onclick="App.saveImportedCCBenefitRules(${jc})"${selectedCount ? '' : ' disabled'}>${selectedCount ? `นำเข้า ${selectedCount} กฎ` : 'เลือกอย่างน้อย 1 กฎ'}</button>
      ${manual}`
  }

  App._toggleBenefitDraftSelection = function(idx) {
    const preview = App._ccBenefitImportPreview
    if (!preview) return
    if (preview.selectedIndices.has(idx)) preview.selectedIndices.delete(idx)
    else preview.selectedIndices.add(idx)
    App._renderBenefitImportPreview(preview)
  }

  App._toggleAllBenefitDrafts = function() {
    const preview = App._ccBenefitImportPreview
    if (!preview) return
    const allSelected = preview.selectedIndices.size === (preview.ruleDrafts || []).length
    preview.selectedIndices = allSelected
      ? new Set()
      : new Set((preview.ruleDrafts || []).map((_, i) => i))
    App._renderBenefitImportPreview(preview)
  }

  App._reopenCCBenefitImportDialog = function(cardId) {
    App.closeSubScreen()
    const preview = App._ccBenefitImportPreview
    if (!preview || String(preview.cardId || '') !== String(cardId || '')) return
    const dialogId = 'cc-benefit-import-dialog'
    document.getElementById(dialogId)?.remove()
    App.openDynamicSheet(dialogId, 'นำเข้ากฎจากลิงก์', '<div class="import-calm"><div id="cc-benefit-import-result" aria-live="polite"></div></div>')
    App._renderBenefitImportPreview(preview)
  }

  App._onCCBenefitRuleFormBack = function(cardId) {
    if (App._benefitDraftEditReturn === cardId) {
      App._benefitDraftEditReturn = null
      App._reopenCCBenefitImportDialog(cardId)
      return
    }
    if (App._ccBenefitRuleFormReturn === 'overview') {
      App._ccBenefitRuleFormReturn = null
      App.openCCBenefitOverviewScreen()
      return
    }
    App.openCCBenefitScreen(cardId)
  }

  App._editCCBenefitDraftAtIndex = function(cardId, draftIdx) {
    const preview = App._ccBenefitImportPreview
    if (!preview || !preview.ruleDrafts?.[draftIdx]) return
    const draft = preview.ruleDrafts[draftIdx]
    // Ensure stable id (should already be set by analyzeCCBenefitLink, but guard here too)
    if (draft.rule && !draft.rule.id) draft.rule.id = genId()
    const rule = App.normalizeBenefitRule?.({ ...(draft.rule || {}), cardId }, cardId)
    if (!rule) return
    // Edit in memory only — do not persist into S.ccBenefitRules until user taps นำเข้า
    App._benefitDraftEditReturn = cardId
    // Close the import dialog (z-index 780) before opening sub-screen (z-index 600)
    App.closeDynamicSheet('cc-benefit-import-dialog')
    App.openCCBenefitRuleForm(cardId, rule.id, 'base_cashback', { draftRule: rule })
  }

  App.analyzeCCBenefitLink = async function(cardId) {
    const url = String(document.getElementById('cc-benefit-import-url')?.value || '').trim()
    const resultEl = document.getElementById('cc-benefit-import-result')
    if (!url) { notify('กรุณาใส่ลิงก์ก่อน', 'error'); return }
    if (resultEl) resultEl.innerHTML = importStatusCalm('import', 'กำลังวิเคราะห์ลิงก์…')
    try {
      const sourceDocument = await App._fetchBenefitSourceDocument(url)
      if (resultEl) resultEl.innerHTML = importStatusCalm('import', 'กำลังอ่านเงื่อนไขในเครื่อง…')

      const mainLen = String(sourceDocument.mainContentText || '').trim().length
      const rawLen = String(sourceDocument.rawText || '').trim().length
      const contentLen = Math.max(mainLen, rawLen)
      const diagnostics = [`ดึงเนื้อหาผ่าน ${sourceDocument.fetchMode} (${sourceDocument.siteKey}): ${contentLen} ตัวอักษร`]
      const parsed = App._parseBenefitSourceDocument(sourceDocument)
      const promotions = Array.isArray(parsed.promotions) ? parsed.promotions : []
      const ruleDrafts = promotions.flatMap(p => App._promotionDraftToRuleDrafts(cardId, p))
      diagnostics.push(...(parsed.diagnostics || []))
      if (!ruleDrafts.length && contentLen > 100) {
        diagnostics.push('หน้านี้ยังไม่มี parser เฉพาะ จึงไม่สามารถแปลงเป็นกฎสิทธิประโยชน์อัตโนมัติได้')
      }

      // Stamp stable ids once so repeated edit-button clicks don't generate new ids
      ruleDrafts.forEach(draft => { if (draft.rule && !draft.rule.id) draft.rule.id = genId() })
      App._ccBenefitImportPreview = {
        cardId,
        url: sourceDocument.normalizedUrl,
        sourceDocument,
        promotions: [],
        ruleDrafts,
        diagnostics,
        // All selected by default; persists across edit round-trips
        selectedIndices: new Set(ruleDrafts.map((_, i) => i)),
      }
      App._renderBenefitImportPreview(App._ccBenefitImportPreview)
    } catch (err) {
      if (resultEl) resultEl.innerHTML = importStatusCalm('warn', 'วิเคราะห์ไม่สำเร็จ', humanizeFetchError(err?.message))
    }
  }

  function buildImportedRuleKey(cardId, rule) {
    return [
      String(cardId || ''),
      String(rule?.source || '').trim(),
      normalizeImportCompareText(rule?.name || ''),
      String(rule?.type || ''),
    ].join('|')
  }

  App.saveImportedCCBenefitRules = function(cardId) {
    const preview = App._ccBenefitImportPreview
    if (!preview || String(preview.cardId || '') !== String(cardId || '') || !Array.isArray(preview.ruleDrafts) || !preview.ruleDrafts.length) {
      notify('ยังไม่มีผลวิเคราะห์ให้บันทึก', 'warn')
      return
    }
    const sel = preview.selectedIndices instanceof Set ? preview.selectedIndices : new Set(preview.ruleDrafts.map((_, i) => i))
    const selectedDrafts = preview.ruleDrafts.filter((_, i) => sel.has(i))
    if (!selectedDrafts.length) { notify('กรุณาเลือกอย่างน้อย 1 กฎก่อนบันทึก', 'warn'); return }
    const card = walletById(cardId)
    if (!card || card.type !== 'credit') { notify('ไม่พบบัตรเครดิตสำหรับกฎที่นำเข้า', 'error'); return }
    App.ensureCCBenefitRulesState?.()
    const previousRules = (S.ccBenefitRules || []).slice()
    // Deduplication is scoped to the card being imported. Including every
    // card's rule in this map lets an import for card B mutate card A's rule
    // when source/name/type happen to match.
    const existingByKey = new Map((S.ccBenefitRules || [])
      .filter(rule => String(rule?.cardId || '') === String(cardId || ''))
      .map(rule => [buildImportedRuleKey(cardId, rule), rule]))
    let created = 0
    let updated = 0
    selectedDrafts.forEach(draft => {
      const normalized = App.normalizeBenefitRule?.({ ...(draft.rule || {}), id: draft.rule?.id || genId(), cardId }, cardId) || null
      if (!normalized) return
      if (App.validateBenefitRule?.(normalized)) normalized.active = false
      const key = buildImportedRuleKey(cardId, normalized)
      const existing = existingByKey.get(key)
      if (existing) {
        const idx = (S.ccBenefitRules || []).findIndex(rule => rule.id === existing.id)
        if (idx >= 0) {
          S.ccBenefitRules[idx] = { ...existing, ...normalized, id: existing.id }
          updated++
        }
      } else {
        normalized.id = genId()
        S.ccBenefitRules.push(normalized)
        existingByKey.set(key, normalized)
        created++
      }
    })
    if (!persist()) { S.ccBenefitRules = previousRules; return }
    App.closeDynamicSheet('cc-benefit-import-dialog')
    App._ccBenefitImportPreview = null
    App.openCCBenefitScreen(cardId)
    notify(`นำเข้าสิทธิประโยชน์แล้ว · เพิ่ม ${created} · อัปเดต ${updated}`, 'success')
  }

  App.toggleCCBenefitRule = function(ruleId, returnTo = '', refMonth = '', filter = '', showAll = undefined) {
    App.ensureCCBenefitRulesState?.()
    const rule = (S.ccBenefitRules || []).find(row => row.id === ruleId)
    if (!rule) return
    const nextActive = !rule.active
    if (nextActive) {
      const validationError = App.validateBenefitRule?.({ ...rule, active:true }) || ''
      if (validationError) { notify(validationError, 'error'); return }
    }
    const previousActive = rule.active
    rule.active = nextActive
    if (!persist()) { rule.active = previousActive; return }
    if (returnTo === 'overview') {
      App.openCCBenefitOverviewScreen(refMonth || S._ccOverviewMonth, filter || S._ccOverviewFilter || 'all', '', showAll === undefined ? S._ccOverviewShowAll : showAll)
    } else {
      App.openCCBenefitScreen(rule.cardId)
    }
  }

  App.deleteCCBenefitRule = function(ruleId) {
    App.ensureCCBenefitRulesState?.()
    const rule = (S.ccBenefitRules || []).find(row => row.id === ruleId)
    if (!rule) return
    App.showConfirm?.({
      title: 'ลบกฎสิทธิประโยชน์',
      danger: true,
      body: `ต้องการลบ "${rule.name}" หรือไม่?`,
      confirmLabel: 'ลบ',
      onConfirm() {
        const previousRules = (S.ccBenefitRules || []).slice()
        const previousMigrations = S.migrations
        S.ccBenefitRules = (S.ccBenefitRules || []).filter(row => row.id !== ruleId)
        // Rules made from the old S.ccBenefits data are rebuilt on every read,
        // so a deleted one has to be remembered (flat key: imports merge keys).
        if (String(ruleId).startsWith('legacy-')) S.migrations = { ...(S.migrations || {}), [`benefitRuleRemoved:${ruleId}`]: true }
        if (!persist()) { S.ccBenefitRules = previousRules; S.migrations = previousMigrations; return }
        App.openCCBenefitScreen(rule.cardId)
        notify('ลบกฎสิทธิประโยชน์แล้ว', 'success')
      },
    })
  }

  // ═══════════════════════════════════════════════════════════════════
  // Credit card benefit overview (consolidated view across all cards)
  // ═══════════════════════════════════════════════════════════════════
  // _direction: 'next' | 'prev' | '' (filter/toggle change) | undefined (full openSubScreen)
  App.openCCBenefitOverviewScreen = function (refMonth, filter, _direction, showAll) {
    App.ensureCCBenefitRulesState?.()
    const todayStr = getTODAY()
    const todayMonth = todayStr.slice(0, 7)
    if (!refMonth) refMonth = todayMonth
    S._ccOverviewMonth = refMonth
    if (filter === undefined) filter = S._ccOverviewFilter || 'all'
    S._ccOverviewFilter = filter
    if (showAll === undefined) showAll = S._ccOverviewShowAll || false
    S._ccOverviewShowAll = showAll

    const [year, month] = refMonth.split('-').map(Number)
    const lastDayOfMonth = new Date(year, month, 0).getDate()
    const calStart = `${refMonth}-01`
    const calEnd   = `${refMonth}-${String(lastDayOfMonth).padStart(2, '0')}`

    const prevD = new Date(year, month - 2, 1)
    const nextD = new Date(year, month, 1)
    const prevStr = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, '0')}`
    const nextStr = `${nextD.getFullYear()}-${String(nextD.getMonth() + 1).padStart(2, '0')}`
    const overviewRefDate = refMonth === todayMonth ? todayStr : `${refMonth}-15`

    const THAI_MONTHS = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
    const monthLabel = `${THAI_MONTHS[month - 1]} ${year + 543}`

    function getCyclePeriod(cardId, rule) {
      const hint = String(rule?.validity?.statementCycleHint || 'statement_cycle')
      if (hint === 'calendar_month') return { start: calStart, end: calEnd }
      return App.getCyclePeriodForDate?.(cardId, overviewRefDate, rule) || { start: calStart, end: calEnd }
    }

    function fmtNum(n, isPoints) {
      return isPoints ? `${Math.floor(Number(n || 0)).toLocaleString('en-US')} คะแนน` : money(n)
    }

    const SHORT_MONTHS = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
    const jsArg = typeof MTSafeRender !== 'undefined' && MTSafeRender.jsArg
      ? MTSafeRender.jsArg
      : value => JSON.stringify(String(value ?? ''))

    function getRuleStatus(cardId, rule) {
      const cycle      = getCyclePeriod(cardId, rule)
      const usage      = App.getRuleCycleUsage(rule.id, cardId, cycle.start, cycle.end, '', getTriggerTrackChannels(rule.rewardTrigger || {}), '', '', rule)
      const isPoints   = rule.type === 'points'
      const hasTrigger = rule.rewardTrigger?.mode === 'cycle_spend_threshold'
      const triggerAmt = Number(rule.rewardTrigger?.thresholdAmount || 0)
      const trackSpent = Number(usage.trackChannelSpendBefore || 0)
      const rewardCap  = Number(rule.limits?.maxRewardAmountPerCycle || 0)
      const spendCap   = Number(rule.limits?.maxEligibleSpendPerCycle || 0)
      const rewardUsed = rule.type === 'points'
        ? Number(usage.pointsUsedBefore || 0)
        : rule.type === 'discount'
          ? Number(usage.discountUsedBefore || 0)
          : Number(usage.cashbackUsedBefore || 0)
      const potentialRewardUsed = rule.type === 'points'
        ? Number(usage.potentialPointsUsedBefore ?? usage.pointsUsedBefore ?? 0)
        : rule.type === 'discount'
          ? Number(usage.potentialDiscountUsedBefore ?? usage.discountUsedBefore ?? 0)
          : Number(usage.potentialCashbackUsedBefore ?? usage.cashbackUsedBefore ?? 0)
      const eligUsed   = Number(usage.eligibleSpendUsedBefore || 0)
      const potentialEligUsed = Number(usage.potentialEligibleSpendUsedBefore ?? usage.eligibleSpendUsedBefore ?? 0)
      const pointsUsed = Number(usage.pointsUsedBefore || 0)
      const potentialPointsUsed = Number(usage.potentialPointsUsedBefore ?? usage.pointsUsedBefore ?? 0)

      const locked = hasTrigger && triggerAmt > 0 && trackSpent < triggerAmt
      const full   = !locked && (
        (rewardCap > 0 && rewardUsed >= rewardCap) ||
        (spendCap  > 0 && eligUsed  >= spendCap)
      )
      const rewardName = rule.type === 'points' ? 'คะแนนที่ได้รับ' : rule.type === 'discount' ? 'ส่วนลดที่ได้รับ' : rule.type === 'both' ? 'เงินคืนที่ได้รับ' : 'เงินคืนที่ได้รับ'
      return { usage, isPoints, hasTrigger, triggerAmt, trackSpent, rewardCap, spendCap, rewardUsed, potentialRewardUsed, pointsUsed, potentialPointsUsed, eligUsed, potentialEligUsed, locked, full, rewardName }
    }

    // rules with measurable progress (cap or threshold)
    function isTrackable(rule) {
      return rule.rewardTrigger?.mode === 'cycle_spend_threshold' ||
             Number(rule.limits?.maxRewardAmountPerCycle  || 0) > 0 ||
             Number(rule.limits?.maxEligibleSpendPerCycle || 0) > 0 ||
             Number(rule.limits?.maxRewardAmountPerMerchantPerCycle  || 0) > 0 ||
             Number(rule.limits?.maxEligibleSpendPerMerchantPerCycle || 0) > 0 ||
             Number(rule.limits?.maxRewardAmountPerChannelPerCycle   || 0) > 0 ||
             Number(rule.limits?.maxEligibleSpendPerChannelPerCycle  || 0) > 0
    }

    const sa = String(showAll)  // safe to embed in onclick strings

    // compute summary counts (trackable rules only — tiles always reflect trackable)
    const creditCards = (S.wallets || []).filter(w => w.type === 'credit' && !w.archived)
    let cntAvail = 0, cntLocked = 0, cntFull = 0
    creditCards.forEach(card => {
      App.getCreditCardBenefitRules(card.id).filter(r => r.active !== false && (showAll ? true : isTrackable(r))).forEach(r => {
        const s = getRuleStatus(card.id, r)
        if (s.locked)    cntLocked++
        else if (s.full) cntFull++
        else             cntAvail++
      })
    })

    function tileHtml(key, count, label, numColor) {
      const active    = filter === key
      const newFilter = active ? 'all' : key
      const border    = active ? `border:2px solid ${numColor};` : 'border:2px solid transparent;'
      return `<div onclick="App.openCCBenefitOverviewScreen(${MTSafeRender.jsArg(refMonth)},'${newFilter}','',${sa})"
        style="background:var(--elevated,#1e2a3a);border-radius:12px;padding:10px;text-align:center;cursor:pointer;${border}">
        <div style="font-size:22px;font-weight:700;color:${numColor}">${count}</div>
        <div style="font-size:11px;color:var(--text-secondary,#6b7280);margin-top:2px">${label}</div>
      </div>`
    }


    const summaryHtml = `
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:16px">
        ${tileHtml('available', cntAvail,  'ใช้ได้',    'var(--primary,#2563EB)')}
        ${tileHtml('locked',   cntLocked, 'ยังไม่ปลด', 'var(--warning,#D97706)')}
        ${tileHtml('full',     cntFull,   'เต็มแล้ว',  'var(--success,#059669)')}
      </div>`


    // Calm Minimal (atlas "ภาพรวมสิทธิประโยชน์"): month stepper, tracked/all
    // segmented control, three filter stats, then one list card per credit
    // card with a row per rule: tile · name · what is left · earned this
    // cycle. The row opens a menu (matching items, edit, caps, pause, card
    // settings) so each row keeps one action.
    App._ccOverviewRefDate = overviewRefDate
    function overviewRowCalm(cardId, rule) {
      const I = window.MTIcons
      const s = getRuleStatus(cardId, rule)
      const on = rule.active !== false
      const shownReward = s.locked ? s.potentialRewardUsed : s.rewardUsed
      const pct = (used, cap) => Math.min(100, cap > 0 ? (used / cap) * 100 : 0).toFixed(1)
      const meterHtml = (tone, used, cap, label) => `<div class="cm-meter ${tone}" role="progressbar" aria-valuemin="0" aria-valuemax="${cap}" aria-valuenow="${Math.min(used, cap)}" aria-label="${esc(label)}"><i style="--v:${pct(used, cap)}%"></i></div>`
      let sub = 'ไม่จำกัดเพดาน'
      let meter = ''
      if (s.locked) {
        sub = `ใช้อีก ${money(Math.max(0, s.triggerAmt - s.trackSpent))} จึงได้สิทธิ์`
        meter = meterHtml('warn', s.trackSpent, s.triggerAmt, 'ยอดสะสมเพื่อปลดสิทธิ์')
      } else if (s.rewardCap > 0) {
        sub = s.full ? 'เต็มเพดานรอบนี้แล้ว' : `เหลือ ${fmtNum(Math.max(0, s.rewardCap - shownReward), s.isPoints)}`
        meter = meterHtml('ok', shownReward, s.rewardCap, 'ใช้เพดานรอบนี้')
      } else if (s.spendCap > 0) {
        sub = s.full ? 'เต็มยอดใช้จ่ายที่นับแล้ว' : `นับยอดได้อีก ${money(Math.max(0, s.spendCap - s.eligUsed))}`
        meter = meterHtml('ok', s.eligUsed, s.spendCap, 'ยอดใช้จ่ายที่นับรอบนี้')
      }
      const shownPoints = s.locked ? s.potentialPointsUsed : s.pointsUsed
      const value = s.isPoints
        ? `${Math.floor(shownReward).toLocaleString('th-TH')}<small>คะแนน</small>`
        : `${money(shownReward)}${rule.type === 'both' && shownPoints > 0 ? `<small>+ ${Math.floor(shownPoints).toLocaleString('th-TH')} คะแนน</small>` : ''}`
      const badges = [
        on ? '' : '<span class="cm-badge">ปิดอยู่</span>',
        on && s.locked && shownReward > 0 ? '<span class="cm-badge amber">คาดว่าจะได้ · รอปลดล็อก</span>' : '',
      ].filter(Boolean).join('')
      return `<div class="cm-row benefit-ov-row${on ? '' : ' is-off'}" role="button" tabindex="0" data-rule-id="${esc(rule.id)}" aria-label="${esc(rule.name || 'กฎ')} ตัวเลือกเพิ่มเติม" onclick="App._ccOverviewRuleActionsCalm(${jsArg(rule.id)},${jsArg(cardId)})">
        ${I.tile(BENEFIT_TILE[rule.type] || 'cashback')}
        <div class="cm-row-main"><div class="cm-row-title">${esc(rule.name || 'ไม่ระบุชื่อ')}</div><div class="cm-row-sub">${esc(sub)}</div>${meter}${badges ? `<div class="cm-row-badges">${badges}</div>` : ''}</div>
        <div class="cm-row-value">${value}</div>
      </div>`
    }
    function overviewContentCalm() {
      const I = window.MTIcons
      const jm = jsArg(refMonth)
      const stat = (key, count, label) => `<button type="button" class="cm-stat" aria-pressed="${filter === key}" onclick="App.openCCBenefitOverviewScreen(${jm},'${filter === key ? 'all' : key}','',${sa})"><span class="cm-stat-label">${label}</span><span class="cm-stat-value">${count}</span></button>`
      const sections = creditCards.map(card => {
        const allRules = App.getCreditCardBenefitRules(card.id)
        if (!allRules.length) return ''
        const pool = showAll ? allRules : allRules.filter(isTrackable)
        const rules = filter === 'all' ? pool : pool.filter(r => {
          if (r.active === false) return false
          const s = getRuleStatus(card.id, r)
          if (filter === 'locked') return s.locked
          if (filter === 'full') return s.full
          return !s.locked && !s.full
        })
        if (!rules.length) return ''
        return `<div class="cm-label benefit-ov-head"><button type="button" class="benefit-ov-card" aria-label="ตั้งค่าสิทธิ์ของ ${esc(card.name || 'บัตร')}" onclick="App._ccBenefitScreenReturn='overview';App.openCCBenefitScreen(${jsArg(card.id)})">${esc(card.name || 'บัตรเครดิต')}${I.glyph('chevR', 16)}</button><span>${rules.length} กฎ</span></div>
          <div class="cm-card benefit-ov-list">${rules.map(r => overviewRowCalm(card.id, r)).join('')}</div>`
      }).join('')
      const empty = !creditCards.length
        ? `<div class="cm-empty">${I.tile('card', { size: 'xl' })}<b>ยังไม่มีบัตรเครดิต</b><p>เพิ่มบัตรเครดิตก่อน แล้วตั้งกฎเงินคืนหรือคะแนนของบัตรนั้น</p><button type="button" class="cm-btn sm" onclick="App.openWalletForm(null);App._selectWalletType?.('credit')">${I.glyph('plus', 18)}เพิ่มบัตรเครดิต</button></div>`
        : filter !== 'all'
          ? `<div class="cm-empty">${I.tile('gift', { size: 'xl' })}<b>ไม่มีกฎในกลุ่มนี้</b><p>แตะตัวเลขอีกครั้งเพื่อดูทุกกฎ</p></div>`
          : !showAll
            ? `<div class="cm-empty">${I.tile('gift', { size: 'xl' })}<b>ยังไม่มีกฎที่ติดตามได้</b><p>กฎที่มีเพดานหรือยอดขั้นต่ำจะแสดงที่นี่ ดูกฎทุกข้อได้ที่ "ทั้งหมด"</p></div>`
            : `<div class="cm-empty">${I.tile('gift', { size: 'xl' })}<b>ยังไม่มีกฎสิทธิประโยชน์</b><p>ตั้งกฎได้ที่หน้าบัตรแต่ละใบ</p></div>`
      return `<div class="cm-month-step">
          <button type="button" class="cm-month-nav" aria-label="เดือนก่อน" onclick="App.openCCBenefitOverviewScreen(${jsArg(prevStr)},${jsArg(filter)},'prev',${sa})">${I.glyph('chevL', 20)}</button>
          <b>${esc(monthLabel)}</b>
          <button type="button" class="cm-month-nav" aria-label="เดือนถัดไป" onclick="App.openCCBenefitOverviewScreen(${jsArg(nextStr)},${jsArg(filter)},'next',${sa})"${refMonth >= todayMonth ? ' disabled' : ''}>${I.glyph('chevR', 20)}</button>
        </div>
        <div class="cm-seg benefit-ov-seg" role="group" aria-label="แสดงกฎ">
          <button type="button" aria-pressed="${!showAll}" onclick="App.openCCBenefitOverviewScreen(${jm},${jsArg(filter)},'',false)">ติดตามได้</button>
          <button type="button" aria-pressed="${!!showAll}" onclick="App.openCCBenefitOverviewScreen(${jm},${jsArg(filter)},'',true)">ทั้งหมด</button>
        </div>
        <div class="cm-stats benefit-ov-stats" role="group" aria-label="กรองตามสถานะ">${stat('available', cntAvail, 'ใช้ได้')}${stat('locked', cntLocked, 'ยังไม่ปลด')}${stat('full', cntFull, 'เต็มแล้ว')}</div>
        ${sections || empty}`
    }

    const contentHtml = overviewContentCalm()

    // In-page update (month nav or filter change) — no full openSubScreen
    if (_direction !== undefined) {
      const body = document.getElementById('cc-benefit-overview-body')
      if (body) {
        if (_direction === 'next' || _direction === 'prev') {
          const dx = _direction === 'next' ? 28 : -28
          body.style.cssText = `transform:translateX(${dx}px);opacity:0;transition:none`
          body.innerHTML = contentHtml
          requestAnimationFrame(() => requestAnimationFrame(() => {
            body.style.cssText = 'transform:translateX(0);opacity:1;transition:transform .2s ease,opacity .15s ease'
          }))
        } else {
          body.innerHTML = contentHtml
        }
        return
      }
      // body missing (came back from sub-screen) — fall through to full render
    }

    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${window.MTIcons.glyph('chevL', 22)}</button>
        <h2>ภาพรวมสิทธิประโยชน์</h2>
      </div>
      <div class="sub-scroll benefit-ov-calm"><div id="cc-benefit-overview-body">${contentHtml}</div></div>`)
  }

  // Rule menu on the overview: same items as the card screen, but every path
  // comes back to the overview month the user was looking at.
  App._ccOverviewRuleActionsCalm = function(ruleId, cardId) {
    const rule = (S.ccBenefitRules || []).find(r => r.id === ruleId)
    if (!rule) return
    const card = walletById(cardId) || {}
    const refDate = App._ccOverviewRefDate || getTODAY()
    const on = rule.active !== false
    const limits = rule.limits || {}
    const hasCapBreakdown = ['maxRewardAmountPerMerchantPerCycle', 'maxEligibleSpendPerMerchantPerCycle', 'maxRewardAmountPerChannelPerCycle', 'maxEligibleSpendPerChannelPerCycle'].some(k => Number(limits[k] || 0) > 0)
    App.openActionSheet({
      title: rule.name || 'กฎสิทธิประโยชน์',
      sub: card.name || '',
      actions: [
        { label: 'ดูรายการที่เข้าเงื่อนไข', icon: 'list', run: () => App.openRuleTransactionsSheet(rule.id, cardId, refDate) },
        hasCapBreakdown ? { label: 'ดูเพดานรายร้าน / ช่องทาง', icon: 'chart', run: () => App.openBenefitCapBreakdownSheet(rule.id, cardId, refDate) } : null,
        { label: 'แก้ไขกฎ', icon: 'edit', run: () => { App._ccBenefitRuleFormReturn = 'overview'; App.openCCBenefitRuleForm(cardId, rule.id) } },
        { label: on ? 'ปิดกฎชั่วคราว' : 'เปิดใช้กฎนี้', icon: on ? 'eyeOff' : 'eye', run: () => App.toggleCCBenefitRule(rule.id, 'overview') },
        { label: 'กฎทั้งหมดของบัตรนี้', icon: 'chevR', run: () => { App._ccBenefitScreenReturn = 'overview'; App.openCCBenefitScreen(cardId) } },
      ].filter(Boolean),
    })
  }

  App.openBenefitCapBreakdownSheet = function(ruleId, cardId, refDate = '') {
    App.ensureCCBenefitRulesState?.()
    const rule = (S.ccBenefitRules || []).find(r => r.id === ruleId)
    if (!rule) return

    const esc = MTSafeRender.escapeHtml
    const todayStr = getTODAY()
    const cycle = App.getBenefitRuleSheetCyclePeriod?.(cardId, refDate || todayStr, rule)
      || App.getCyclePeriodForDate(cardId, refDate || todayStr, rule)
    const limits = rule.limits || {}
    const cond = rule.suggestedConditions || {}
    const merchants = Array.isArray(cond.merchants) ? cond.merchants.filter(Boolean) : []
    const channels  = Array.isArray(cond.channels)  ? cond.channels.filter(Boolean)  : []

    const rewardCap    = Number(limits.maxRewardAmountPerMerchantPerCycle  || 0)
    const eligCap      = Number(limits.maxEligibleSpendPerMerchantPerCycle || 0)
    const chRewardCap  = Number(limits.maxRewardAmountPerChannelPerCycle   || 0)
    const chEligCap    = Number(limits.maxEligibleSpendPerChannelPerCycle  || 0)

    const hasMerchantCap = rewardCap > 0 || eligCap > 0
    const hasChannelCap  = chRewardCap > 0 || chEligCap > 0

    const breakdown = App.getBenefitCapBreakdown(ruleId, cardId, cycle.start, cycle.end, merchants, channels)
    const usage = App.getRuleCycleUsage?.(ruleId, cardId, cycle.start, cycle.end, '', getTriggerTrackChannels(rule.rewardTrigger || {}), '', '', rule) || {}
    const pendingUnlock = rule.rewardTrigger?.mode === 'cycle_spend_threshold' && usage.thresholdUnlocked === false
    const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : `฿${Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`)
    const isPoints = rule.type === 'points'
    const rewardLabel = isPoints ? 'คะแนน' : rule.type === 'discount' ? 'ส่วนลด' : 'เงินคืน'
    const rewardValue = n => isPoints ? `${Math.floor(Number(n || 0)).toLocaleString('en-US')} คะแนน` : money(n)
    const displayMerchants = merchants.length ? merchants : [...new Set([
      ...Object.keys(breakdown.merchantCashback || {}),
      ...Object.keys(breakdown.merchantEligible || {}),
    ])]
    const displayChannels = channels.length ? channels : [...new Set([
      ...Object.keys(breakdown.channelCashback || {}),
      ...Object.keys(breakdown.channelEligible || {}),
    ])]

    function barHtml(used, cap, isReward) {
      const pct = cap > 0 ? Math.min(100, (used / cap) * 100) : 0
      const full = pct >= 100
      const remain = Math.max(0, cap - used)
      const color = pendingUnlock && used > 0 ? 'var(--warning,#D97706)' : (full ? 'var(--success,#059669)' : 'var(--primary,#2563EB)')
      const hint = pendingUnlock && used > 0
        ? `<span style="color:var(--warning,#D97706);font-size:11px">คาดการณ์ · รอปลดล็อก</span>`
        : full
        ? `<span style="color:var(--success,#059669);font-size:11px">✓ ครบแล้ว</span>`
        : `<span style="color:var(--text-secondary,#6b7280);font-size:11px">เหลือ ${isReward ? rewardValue(remain) : money(remain)}</span>`
      return `<div style="display:flex;justify-content:space-between;margin-top:2px">
        <span style="font-size:11px;color:var(--text-secondary,#6b7280)">${isReward ? rewardLabel : 'ยอดคำนวณ'}</span>
        <span style="font-size:11px;color:var(--text-secondary,#6b7280)">${isReward ? rewardValue(used) : money(used)} / ${isReward ? rewardValue(cap) : money(cap)}</span>
      </div>
      <div style="height:5px;background:var(--border,#e5e7eb);border-radius:3px;overflow:hidden;margin:3px 0 1px">
        <div style="height:100%;width:${pct.toFixed(1)}%;background:${color};border-radius:3px"></div>
      </div>${hint}`
    }

    function itemRow(label, rewardUsed, eligUsed, isRewardCap, capValue, isEligCap, eligCapValue) {
      const full = (isRewardCap && rewardUsed >= capValue) || (!isRewardCap && isEligCap && eligUsed >= eligCapValue)
      return `<div style="padding:10px 0;border-bottom:1px solid var(--border)">
        <div style="font-weight:600;font-size:14px${full ? ';color:var(--success,#059669)' : ''}">${esc(label)}${full ? ' ✓' : ''}</div>
        ${isRewardCap ? barHtml(rewardUsed, capValue,    true)  : ''}
        ${isEligCap   ? barHtml(eligUsed,   eligCapValue, false) : ''}
      </div>`
    }

    const channelOptions = App.getBenefitChannelOptions?.() || []
    function channelLabel(val) {
      const found = channelOptions.find(([v]) => v === val)
      return found ? found[1] : val
    }

    let merchantSection = ''
    if (hasMerchantCap && displayMerchants.length > 0) {
      const rows = displayMerchants.map(m => {
        const rewardUsed = Math.round((breakdown.merchantCashback[m]  || 0) * 100) / 100
        const eligUsed   = Math.round((breakdown.merchantEligible[m]  || 0) * 100) / 100
        return itemRow(m, rewardUsed, eligUsed, rewardCap > 0, rewardCap, eligCap > 0, eligCap)
      }).join('')
      merchantSection = `<div style="margin-bottom:16px">
        <div style="font-weight:700;font-size:13px;color:var(--text-secondary,#6b7280);margin-bottom:2px;letter-spacing:.5px">ร้านค้า (${displayMerchants.length})</div>
        ${rows}
      </div>`
    }

    let channelSection = ''
    if (hasChannelCap && displayChannels.length > 0) {
      const rows = displayChannels.map(ch => {
        const key = String(ch || '').trim().toLowerCase()
        const rewardUsed = Math.round((breakdown.channelCashback[key]  || 0) * 100) / 100
        const eligUsed   = Math.round((breakdown.channelEligible[key]  || 0) * 100) / 100
        return itemRow(channelLabel(ch), rewardUsed, eligUsed, chRewardCap > 0, chRewardCap, chEligCap > 0, chEligCap)
      }).join('')
      channelSection = `<div style="margin-bottom:16px">
        <div style="font-weight:700;font-size:13px;color:var(--text-secondary,#6b7280);margin-bottom:2px;letter-spacing:.5px">ช่องทาง (${displayChannels.length})</div>
        ${rows}
      </div>`
    }


    // Calm Minimal (atlas "เพดานเงินคืน"): what this rule gave this cycle
    // against its cycle cap, then one row per merchant/channel cap with a
    // meter and what is left, and a way to the items that counted.
    const I = window.MTIcons
    const MON = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
    const shortDate = iso => { const [, m, d] = String(iso || '').split('-').map(Number); return d ? `${d} ${MON[m - 1] || ''}` : '' }
    const used = isPoints
      ? Number((pendingUnlock ? usage.potentialPointsUsedBefore : usage.pointsUsedBefore) || 0)
      : rule.type === 'discount'
        ? Number((pendingUnlock ? usage.potentialDiscountUsedBefore : usage.discountUsedBefore) || 0)
        : Number((pendingUnlock ? usage.potentialCashbackUsedBefore : usage.cashbackUsedBefore) || 0)
    const cycleCap = Number(limits.maxRewardAmountPerCycle || 0)
    const pctOf = (u, c) => Math.min(100, c > 0 ? (u / c) * 100 : 0).toFixed(1)
    const hideMoney = !!S.settings?.hideMoney
    const heroValue = isPoints
      ? `${Math.floor(used).toLocaleString('th-TH')} <small>คะแนน</small>`
      : hideMoney
        ? money(used)
        : `<span class="cm-baht">฿</span>${Number(used).toLocaleString('th-TH', { minimumFractionDigits: Number.isInteger(used) ? 0 : 2, maximumFractionDigits: 2 })}`
    const heroSub = cycleCap > 0
      ? `จากเพดาน ${rewardValue(cycleCap)}/รอบ · ${used >= cycleCap ? 'เต็มแล้ว' : `เหลือ ${rewardValue(Math.max(0, cycleCap - used))}`}`
      : `${rewardLabel}รอบนี้ · ไม่จำกัดเพดานต่อรอบ`
    const capRow = (tile, label, rewardUsed, eligUsed, rCap, eCap) => {
      const primaryUsed = rCap > 0 ? rewardUsed : eligUsed
      const primaryCap = rCap > 0 ? rCap : eCap
      const fmt = n => rCap > 0 ? rewardValue(n) : money(n)
      const full = primaryCap > 0 && primaryUsed >= primaryCap
      const tone = pendingUnlock && primaryUsed > 0 ? 'warn' : 'ok'
      const lines = [
        full ? 'ครบแล้ว' : `เหลือ ${fmt(Math.max(0, primaryCap - primaryUsed))}`,
        rCap > 0 && eCap > 0 ? `ยอดที่นับ ${money(eligUsed)} / ${money(eCap)}` : '',
      ].filter(Boolean).join(' · ')
      return `<div class="cm-row cap-calm-row">
          ${I.tile(tile)}
          <div class="cm-row-main"><div class="cm-row-title">${esc(label)}</div><div class="cm-row-sub">${esc(lines)}</div><div class="cm-meter ${tone}" role="progressbar" aria-valuemin="0" aria-valuemax="${primaryCap}" aria-valuenow="${Math.min(primaryUsed, primaryCap)}" aria-label="${esc(label)}"><i style="--v:${pctOf(primaryUsed, primaryCap)}%"></i></div></div>
          <div class="cm-row-value">${fmt(primaryUsed)}<small>จาก ${fmt(primaryCap)}</small></div>
        </div>`
    }
    const round2 = n => Math.round((Number(n) || 0) * 100) / 100
    const merchantRows = hasMerchantCap ? displayMerchants.map(m => capRow('store', m, round2(breakdown.merchantCashback[m]), round2(breakdown.merchantEligible[m]), rewardCap, eligCap)).join('') : ''
    const channelRows = hasChannelCap ? displayChannels.map(ch => {
      const key = String(ch || '').trim().toLowerCase()
      return capRow(App._channelTileCalm?.(ch) || 'tag', channelLabel(ch), round2(breakdown.channelCashback[key]), round2(breakdown.channelEligible[key]), chRewardCap, chEligCap)
    }).join('') : ''
    const titleCalm = document.getElementById('benefit-cap-breakdown-title')
    if (titleCalm) titleCalm.textContent = rule.name
    const bodyCalm = document.getElementById('benefit-cap-breakdown-content')
    if (bodyCalm) bodyCalm.innerHTML = `<div class="cap-calm">
        <p class="cm-caption cap-calm-cycle">รอบ ${esc(shortDate(cycle.start))} – ${esc(shortDate(cycle.end))}</p>
        <div class="cm-hero md">${heroValue}</div>
        <p class="cap-calm-sub">${esc(heroSub)}</p>
        ${cycleCap > 0 ? `<div class="cm-meter ${pendingUnlock ? 'warn' : 'ok'}" role="progressbar" aria-valuemin="0" aria-valuemax="${cycleCap}" aria-valuenow="${Math.min(used, cycleCap)}" aria-label="ใช้เพดานรอบนี้"><i style="--v:${pctOf(used, cycleCap)}%"></i></div>` : ''}
        ${pendingUnlock ? '<div class="cm-row-badges"><span class="cm-badge amber">คาดการณ์ · ยังไม่ครบยอดปลดสิทธิ์</span></div>' : ''}
        ${merchantRows ? `<div class="cm-label"><span>ร้านค้า</span><span>${esc(rewardCap > 0 ? `เพดาน ${rewardValue(rewardCap)}/ร้าน` : `นับยอด ${money(eligCap)}/ร้าน`)}</span></div><div class="cm-card">${merchantRows}</div>` : ''}
        ${channelRows ? `<div class="cm-label"><span>ช่องทาง</span><span>${esc(chRewardCap > 0 ? `เพดาน ${rewardValue(chRewardCap)}/ช่องทาง` : `นับยอด ${money(chEligCap)}/ช่องทาง`)}</span></div><div class="cm-card">${channelRows}</div>` : ''}
        ${!merchantRows && !channelRows ? '<p class="cm-caption cap-calm-none">ยังไม่มีร้านหรือช่องทางที่ใช้สิทธิ์ในรอบนี้</p>' : ''}
        <button type="button" class="cm-btn ghost cap-calm-items" onclick="App.closeOverlay('overlay-benefit-cap-breakdown');App.openRuleTransactionsSheet(${jsArg(rule.id)},${jsArg(cardId)},${jsArg(refDate || '')})">${I.glyph('list', 18)}ดูรายการที่นับ</button>
      </div>`
    App.openOverlay('overlay-benefit-cap-breakdown')
  }

  App._openRuleTransactionsSheetImpl = function(ruleId, cardId, refDate = '') {
    App.ensureCCBenefitRulesState?.()
    const rule = (S.ccBenefitRules || []).find(r => String(r.id || '') === String(ruleId || ''))
    if (!rule) return

    const esc = MTSafeRender.escapeHtml
    const todayStr = getTODAY()
    const cycleForRuleSheet = App.getBenefitRuleSheetCyclePeriod?.(cardId, refDate || todayStr, rule)
      || App.getCyclePeriodForDate?.(cardId, refDate || todayStr, rule)
      || { start: todayStr, end: todayStr }
    const cycle = cycleForRuleSheet
    const limits = rule.limits || {}
    const cashbackCfg = rule.cashback || {}
    const discountCfg = rule.discount || {}
    const pointsCfg = rule.points || {}
    const isPoints = rule.type === 'points'
    const isThresholdMode = rule.rewardTrigger?.mode === 'cycle_spend_threshold' && Number(rule.rewardTrigger?.thresholdAmount || 0) > 0
    const cycleCashbackCap  = Number(limits.maxRewardAmountPerCycle || 0)
    const cycleEligibleCap  = Number(limits.maxEligibleSpendPerCycle || 0)
    const perMerchantRewCap = Number(limits.maxRewardAmountPerMerchantPerCycle || 0)
    const perMerchantElgCap = Number(limits.maxEligibleSpendPerMerchantPerCycle || 0)
    const perChannelRewCap  = Number(limits.maxRewardAmountPerChannelPerCycle || 0)
    const perChannelElgCap  = Number(limits.maxEligibleSpendPerChannelPerCycle || 0)
    const channelOptions = App.getBenefitChannelOptions?.() || []
    const chLabel = val => {
      const f = channelOptions.find(opt => Array.isArray(opt) && opt[0] === val)
      return f ? f[1] : val
    }
    const resolveTxChannel = tx => {
      if (typeof App._resolveBenefitTxChannel === 'function') return App._resolveBenefitTxChannel(tx)
      return String(tx?.channel || '').trim()
    }
    const resolveTxDate = tx => {
      if (typeof App._resolveBenefitTxDate === 'function') return App._resolveBenefitTxDate(tx)
      return String(tx?.date || '').trim().slice(0, 10)
    }
    const calcBenefitAmount = tx => {
      if (typeof App.getBenefitCalculationAmount === 'function') return App.getBenefitCalculationAmount(tx)
      const base = Number(tx?.benefitBaseAmount)
      if (Number.isFinite(base) && base > 0) return Math.round(base * 100) / 100
      return Math.round(Number(tx?.amount || 0) * 100) / 100
    }
    const getEligibility = tx => {
      try {
        return App._getRuleEligibility(tx, rule)
      } catch (err) {
        console.warn('[Benefits] get rule eligibility failed', { ruleId, txId: tx?.id, err })
        return { matched: false, reasons: [] }
      }
    }

    // Collect txs in cycle with this rule selected, sorted oldest→newest for cap accumulation
    const txHasRule = tx => {
      try {
        return App._txShouldCountForRule(tx, rule, ruleId)
      } catch (err) {
        console.warn('[Benefits] check tx rule match failed', { ruleId, txId: tx?.id, err })
        return false
      }
    }
    const txsInCycle = (S.transactions || [])
      .filter(tx => {
        if (tx.type !== 'expense' || String(tx.walletId || '') !== String(cardId || '')) return false
        if (typeof App._isPostedTx === 'function') {
          try { if (!App._isPostedTx(tx)) return false } catch (_) {}
        }
        const d = resolveTxDate(tx)
        return d >= cycle.start && d <= cycle.end
      })
    if (typeof ensureTransactionCreationSequence === 'function') ensureTransactionCreationSequence()
    const txIndexById = new Map(txsInCycle.map((tx, index) => [String(tx.id || ''), index]))
    const durableOrder = tx => {
      const sequence = Number(tx?.createdSequence)
      if (Number.isFinite(sequence)) return sequence
      const created = Date.parse(String(tx?.createdAt || ''))
      return Number.isFinite(created) ? created : (txIndexById.get(String(tx?.id || '')) ?? 0)
    }
    txsInCycle.sort((a, b) => String(resolveTxDate(a) || '').localeCompare(String(resolveTxDate(b) || '')) || durableOrder(a) - durableOrder(b) || String(a.id || '').localeCompare(String(b.id || '')))

    // Compute per-tx reward on-the-fly applying all caps in date order
    let eligAccum = 0, rewardAccum = 0, cashbackAccum = 0, discountAccum = 0, pointsAccum = 0, trackAccum = 0
    const sheetMerchRewAccum = {}, sheetMerchElgAccum = {}, sheetChRewAccum = {}, sheetChElgAccum = {}
    const trackChannels = getTriggerTrackChannels(rule.rewardTrigger || {})
    const thresholdAmount = Number(rule.rewardTrigger?.thresholdAmount || 0)
    const cycleTrackTotal = isThresholdMode
      ? Math.round(txsInCycle.reduce((sum, tx) => sum + (channelMatchesAny(trackChannels, resolveTxChannel(tx)) ? calcBenefitAmount(tx) : 0), 0) * 100) / 100
      : 0
    const thresholdUnlocked = !isThresholdMode || (thresholdAmount > 0 && cycleTrackTotal >= thresholdAmount)
    const rows = txsInCycle.map(tx => {
      // Keep this view in lock-step with the engine used when saving a transaction.
      // The legacy branch below remains as a defensive fallback for partially
      // hydrated runtimes that do not yet expose the engine methods.
      if (typeof App.getRuleCycleUsage === 'function' && typeof App.applyBenefitRule === 'function') {
        const eligibility = getEligibility(tx)
        const includedByRule = txHasRule(tx)
        const txChannel = resolveTxChannel(tx)
        const trackContribution = isThresholdMode && channelMatchesAny(trackChannels, txChannel) ? calcBenefitAmount(tx) : 0
        const usage = App.getRuleCycleUsage(ruleId, cardId, cycle.start, cycle.end, tx.id || '', trackChannels, tx.merchant || '', txChannel, rule, resolveTxDate(tx)) || {}
        const engineTx = txChannel && String(tx.channel || '').trim() !== txChannel ? { ...tx, channel: txChannel } : tx
        const applied = App.applyBenefitRule(engineTx, rule, usage) || {}
        const relevantToRule = isThresholdMode
          ? includedByRule || eligibility.matched || trackContribution > 0
          : includedByRule || eligibility.matched
        if (!relevantToRule) return null
        const eligible = Math.round(Number(applied.eligibleAmount || 0) * 100) / 100
        const reward = Math.round(Number(applied.cashback || applied.discount || 0) * 100) / 100
        const pts = Math.floor(Number(applied.points || 0))
        const potentialCashback = Math.round(Number(applied.potentialCashback || 0) * 100) / 100
        const potentialDiscount = Math.round(Number(applied.potentialDiscount || 0) * 100) / 100
        const potentialPoints = Math.floor(Number(applied.potentialPoints || 0))
        const trackBefore = Number(usage.trackChannelSpendBefore || 0)
        const trackAfter = Math.round(Number(applied.cycleSpendAfter ?? (trackBefore + trackContribution)) * 100) / 100
        const trackOnly = isThresholdMode && !includedByRule && !eligibility.matched && trackContribution > 0
        const pendingReward = isThresholdMode && reward <= 0 && pts <= 0
          && (potentialCashback > 0 || potentialDiscount > 0 || potentialPoints > 0)
          && (rule.rewardTrigger?.grantMode !== 'every_threshold' || trackAfter < thresholdAmount)
        eligAccum += eligible
        cashbackAccum += Number(applied.cashback || 0)
        discountAccum += Number(applied.discount || 0)
        pointsAccum += pts
        trackAccum = Math.max(trackAccum, trackAfter)
        return { tx, eligible, reward, pts, potentialCashback, potentialDiscount, potentialPoints, trackContribution, trackBefore, trackAfter, trackOnly, pendingReward, includedByRule, eligibilityMatched: !!eligibility.matched }
      }
      let eligible = 0, reward = 0, pts = 0
      let trackContribution = 0
      let trackBefore = 0
      let trackAfter = 0
      let trackOnly = false
      let pendingReward = false
      let includedByRule = false
      let eligibility = { matched: false, reasons: [] }
      if (isThresholdMode) {
        eligibility = getEligibility(tx)
        const txChannel = resolveTxChannel(tx)
        trackContribution = channelMatchesAny(trackChannels, txChannel) ? calcBenefitAmount(tx) : 0
        trackBefore = trackAccum
        trackAfter = Math.round((trackBefore + trackContribution) * 100) / 100
        trackAccum = trackAfter
        includedByRule = txHasRule(tx)
        const relevantToRule = includedByRule || eligibility.matched || trackContribution > 0
        if (!relevantToRule) return null
        if (eligibility.matched) {
          const txMK = App._normalizeCompareText(tx.merchant || '')
          const txCK = resolveTxChannel(tx).trim().toLowerCase()
          eligible = Math.max(0, calcBenefitAmount(tx))
          if (limits.maxEligibleSpendPerTx > 0 && eligible > limits.maxEligibleSpendPerTx) eligible = Number(limits.maxEligibleSpendPerTx)
          if (cycleEligibleCap  > 0) eligible = Math.min(eligible, Math.max(0, cycleEligibleCap  - eligAccum))
          if (perMerchantElgCap > 0) eligible = Math.min(eligible, Math.max(0, perMerchantElgCap - (sheetMerchElgAccum[txMK] || 0)))
          if (perChannelElgCap  > 0) eligible = Math.min(eligible, Math.max(0, perChannelElgCap  - (sheetChElgAccum[txCK]   || 0)))
          eligible = Math.round(eligible * 100) / 100
          if (rule.type === 'cashback' || rule.type === 'both') {
            reward = cashbackCfg.mode === 'fixed' ? Number(cashbackCfg.fixedAmount || 0) : eligible * (Number(cashbackCfg.rate || 0) / 100)
            if (limits.maxRewardAmountPerTx > 0 && reward > limits.maxRewardAmountPerTx) reward = Number(limits.maxRewardAmountPerTx)
            if (cycleCashbackCap  > 0) reward = Math.min(reward, Math.max(0, cycleCashbackCap  - rewardAccum))
            if (perMerchantRewCap > 0) reward = Math.min(reward, Math.max(0, perMerchantRewCap - (sheetMerchRewAccum[txMK] || 0)))
            if (perChannelRewCap  > 0) reward = Math.min(reward, Math.max(0, perChannelRewCap  - (sheetChRewAccum[txCK]   || 0)))
            reward = Math.round(reward * 100) / 100
          }
          if (rule.type === 'points' || rule.type === 'both') {
            const bahtPer = Number(pointsCfg.bahtPerPoint || 0)
            pts = bahtPer > 0 ? Math.floor(eligible / bahtPer) * Number(pointsCfg.multiplier || 1) : 0
          }
          if (rule.type === 'discount') {
            reward = discountCfg.mode === 'fixed' ? Number(discountCfg.fixedAmount || 0) : eligible * (Number(discountCfg.rate || 0) / 100)
            if (limits.maxRewardAmountPerTx > 0 && reward > limits.maxRewardAmountPerTx) reward = Number(limits.maxRewardAmountPerTx)
            if (cycleCashbackCap > 0) reward = Math.min(reward, Math.max(0, cycleCashbackCap - rewardAccum))
            reward = Math.round(reward * 100) / 100
          }
          pendingReward = !thresholdUnlocked && (eligible > 0 || reward > 0 || pts > 0)
          if (txMK) { sheetMerchElgAccum[txMK] = (sheetMerchElgAccum[txMK] || 0) + eligible; sheetMerchRewAccum[txMK] = (sheetMerchRewAccum[txMK] || 0) + reward }
          if (txCK) { sheetChElgAccum[txCK]    = (sheetChElgAccum[txCK]    || 0) + eligible; sheetChRewAccum[txCK]    = (sheetChRewAccum[txCK]    || 0) + reward }
        } else if (!includedByRule && trackContribution > 0) {
          trackOnly = true
        }
      } else {
        includedByRule = txHasRule(tx)
        eligibility = getEligibility(tx)
        if (!includedByRule && !eligibility.matched) return null
        if (eligibility.matched) {
          const txMK = App._normalizeCompareText(tx.merchant || '')
          const txCK = resolveTxChannel(tx).trim().toLowerCase()
          eligible = Math.max(0, calcBenefitAmount(tx))
          if (limits.maxEligibleSpendPerTx > 0 && eligible > limits.maxEligibleSpendPerTx) eligible = Number(limits.maxEligibleSpendPerTx)
          if (cycleEligibleCap  > 0) eligible = Math.min(eligible, Math.max(0, cycleEligibleCap  - eligAccum))
          if (perMerchantElgCap > 0) eligible = Math.min(eligible, Math.max(0, perMerchantElgCap - (sheetMerchElgAccum[txMK] || 0)))
          if (perChannelElgCap  > 0) eligible = Math.min(eligible, Math.max(0, perChannelElgCap  - (sheetChElgAccum[txCK]   || 0)))
          eligible = Math.round(eligible * 100) / 100
          if (rule.type === 'cashback' || rule.type === 'both') {
            reward = cashbackCfg.mode === 'fixed' ? Number(cashbackCfg.fixedAmount || 0) : eligible * (Number(cashbackCfg.rate || 0) / 100)
            if (limits.maxRewardAmountPerTx > 0 && reward > limits.maxRewardAmountPerTx) reward = Number(limits.maxRewardAmountPerTx)
            if (cycleCashbackCap  > 0) reward = Math.min(reward, Math.max(0, cycleCashbackCap  - rewardAccum))
            if (perMerchantRewCap > 0) reward = Math.min(reward, Math.max(0, perMerchantRewCap - (sheetMerchRewAccum[txMK] || 0)))
            if (perChannelRewCap  > 0) reward = Math.min(reward, Math.max(0, perChannelRewCap  - (sheetChRewAccum[txCK]   || 0)))
            reward = Math.round(reward * 100) / 100
          } else if (rule.type === 'discount') {
            reward = discountCfg.mode === 'fixed' ? Number(discountCfg.fixedAmount || 0) : eligible * (Number(discountCfg.rate || 0) / 100)
            reward = Math.round(reward * 100) / 100
          } else if (rule.type === 'points' || rule.type === 'both') {
            const bahtPer = Number(pointsCfg.bahtPerPoint || 0)
            pts = bahtPer > 0 ? Math.floor(eligible / bahtPer) * Number(pointsCfg.multiplier || 1) : 0
            reward = pts
          }
          if (txMK) { sheetMerchElgAccum[txMK] = (sheetMerchElgAccum[txMK] || 0) + eligible; sheetMerchRewAccum[txMK] = (sheetMerchRewAccum[txMK] || 0) + reward }
          if (txCK) { sheetChElgAccum[txCK]    = (sheetChElgAccum[txCK]    || 0) + eligible; sheetChRewAccum[txCK]    = (sheetChRewAccum[txCK]    || 0) + reward }
        }
      }
      eligAccum   += eligible
      rewardAccum += isPoints ? 0 : reward
      if (isThresholdMode && trackContribution > 0 && eligible <= 0 && reward <= 0 && pts <= 0) trackOnly = true
      return { tx, eligible, reward, pts, trackContribution, trackBefore, trackAfter, trackOnly, pendingReward, includedByRule, eligibilityMatched: !!eligibility.matched }
    }).filter(Boolean)
    rows.reverse() // newest-first for display

    const THAI_MONTHS = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
    const fmtDate = iso => {
      const [, m, d] = String(iso || '').split('-').map(Number)
      return d ? `${d} ${THAI_MONTHS[m - 1] || ''}` : ''
    }
    const fmtMoney = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : `฿${Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`)
    const fmtPoints = n => `${Math.floor(Number(n) || 0).toLocaleString('en-US')} คะแนน`
    const fmtReward = n => isPoints ? fmtPoints(n) : fmtMoney(n)
    const fmtCombinedReward = (cashback, discount, points) => {
      const parts = []
      if (Number(cashback || 0) > 0) parts.push(fmtMoney(cashback))
      if (Number(discount || 0) > 0) parts.push(fmtMoney(discount))
      if (Number(points || 0) > 0) parts.push(fmtPoints(points))
      return parts.length ? parts.join(' + ') : (rule.type === 'both' ? `${fmtMoney(0)} + ${fmtPoints(0)}` : fmtMoney(0))
    }
    const jsArg = typeof MTSafeRender !== 'undefined' && MTSafeRender.jsArg
      ? MTSafeRender.jsArg
      : value => JSON.stringify(String(value ?? ''))
    const rewardLabel = { cashback:'เงินคืน', discount:'ส่วนลด', points:'คะแนน', both:'เงินคืน + คะแนน' }[rule.type] || 'รางวัล'
    const spendConditionLabel = (() => {
      const cond = rule.suggestedConditions || {}
      const parts = []
      const channels = Array.isArray(cond.channels) ? cond.channels.filter(Boolean) : []
      const merchants = Array.isArray(cond.merchants) ? cond.merchants.filter(Boolean) : []
      const categories = Array.isArray(cond.categories) ? cond.categories.filter(Boolean) : []
      if (channels.length) parts.push(formatTrackChannelLabel(channels) || channels.join(', '))
      if (merchants.length) parts.push(`ร้าน ${merchants.join(', ')}`)
      if (categories.length) parts.push(`หมวด ${categories.join(', ')}`)
      if (Number(cond.minSpend || 0) > 0) parts.push(`ขั้นต่ำ ${fmtMoney(cond.minSpend)}/รายการ`)
      return parts.join(' · ')
    })()
    const unlockConditionLabel = (() => {
      if (!isThresholdMode) return ''
      const trackChannels = getTriggerTrackChannels(rule.rewardTrigger || {})
      const trackLabel = formatTrackChannelLabel(trackChannels) || 'ทุกช่องทาง'
      const grantLabel = rule.rewardTrigger?.grantMode === 'every_threshold'
        ? `ทุก ${fmtMoney(rule.rewardTrigger?.thresholdAmount || 0)}`
        : `ครบ ${fmtMoney(rule.rewardTrigger?.thresholdAmount || 0)} ต่อรอบ`
      return `${trackLabel} · ${grantLabel}`
    })()

    const actualCashback = Math.round(rows.reduce((sum, row) => sum + Number(row.cashback ?? (rule.type === 'cashback' || rule.type === 'both' ? row.reward : 0)), 0) * 100) / 100
    const actualDiscount = Math.round(rows.reduce((sum, row) => sum + Number(row.discount ?? (rule.type === 'discount' ? row.reward : 0)), 0) * 100) / 100
    const actualPoints = Math.floor(rows.reduce((sum, row) => sum + Number(row.pts || 0), 0))
    const pendingCashback = Math.round(rows.reduce((sum, row) => sum + Number(row.potentialCashback || 0), 0) * 100) / 100
    const pendingDiscount = Math.round(rows.reduce((sum, row) => sum + Number(row.potentialDiscount || 0), 0) * 100) / 100
    const pendingPoints = Math.floor(rows.reduce((sum, row) => sum + Number(row.potentialPoints || 0), 0))
    const showingPendingReward = isThresholdMode && !thresholdUnlocked
    const shownCashback = showingPendingReward ? pendingCashback : actualCashback
    const shownDiscount = showingPendingReward ? pendingDiscount : actualDiscount
    const shownPoints = showingPendingReward ? pendingPoints : actualPoints
    const totalElig   = Math.round(eligAccum * 100) / 100
    const totalReward = isPoints ? shownPoints : rule.type === 'discount' ? shownDiscount : shownCashback
    const totalRewardHtml = rule.type === 'both' ? fmtCombinedReward(shownCashback, shownDiscount, shownPoints) : fmtReward(totalReward)
    const totalTrack  = Math.round(trackAccum * 100) / 100
    const trackCount  = rows.filter(row => Number(row.trackContribution || 0) > 0).length
    const rewardPending = isThresholdMode && !thresholdUnlocked && (shownCashback > 0 || shownDiscount > 0 || shownPoints > 0)
    const rewardColor = rewardPending ? 'var(--warning,#D97706)' : 'var(--success,#059669)'

    const cycleHint = (() => {
      const hint = String(rule?.validity?.statementCycleHint || 'statement_cycle')
      if (hint === 'calendar_month') return `รอบปฏิทิน: ${fmtDate(cycle.start)} – ${fmtDate(cycle.end)}`
      return `รอบบัตร: ${fmtDate(cycle.start)} – ${fmtDate(cycle.end)}`
    })()

    const summaryHtml = `
      <div style="display:flex;gap:16px;padding:12px 0 14px;border-bottom:1px solid var(--border)">
        <div style="flex:1;text-align:center">
          <div style="font-size:11px;color:var(--text-secondary,#6b7280);margin-bottom:2px">${rows.length} รายการ</div>
          <div style="font-weight:700;font-size:15px">${fmtMoney(totalElig)}</div>
          <div style="font-size:10px;color:var(--text-secondary,#6b7280)">ยอดใช้จ่ายที่นับ</div>
        </div>
        <div style="width:1px;background:var(--border)"></div>
        <div style="flex:1;text-align:center">
          <div style="font-size:11px;color:var(--text-secondary,#6b7280);margin-bottom:2px">${rewardPending ? `${rewardLabel}คาดการณ์` : rewardLabel}</div>
          <div style="font-weight:700;font-size:15px;color:${rewardColor}">${totalRewardHtml}</div>
          <div style="font-size:10px;color:var(--text-secondary,#6b7280)">${cycleHint}</div>
        </div>
      </div>`

    const trackSummaryHtml = isThresholdMode
      ? `<div style="padding:10px 0 12px;border-bottom:1px solid var(--border)">
          <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-end">
            <div>
              <div style="font-size:11px;color:var(--text-secondary,#6b7280)">ยอดสะสมปลดล็อก</div>
              <div style="font-weight:700;font-size:15px">${fmtMoney(totalTrack)} / ${fmtMoney(rule.rewardTrigger?.thresholdAmount || 0)}</div>
            </div>
            <div style="font-size:11px;color:var(--text-secondary,#6b7280);text-align:right">${trackCount} รายการที่นับสะสม</div>
          </div>
        </div>`
      : ''

    const conditionHtml = (unlockConditionLabel || spendConditionLabel)
      ? `<div style="padding:10px 0 12px;border-bottom:1px solid var(--border);font-size:12px;color:var(--text-secondary,#6b7280);line-height:1.45">
          ${unlockConditionLabel ? `<div>นับปลดล็อกจาก: ${esc(unlockConditionLabel)}</div>` : ''}
          ${spendConditionLabel ? `<div style="margin-top:${unlockConditionLabel ? '3px' : '0'}">สิทธิ์นี้ใช้กับ: ${esc(spendConditionLabel)}</div>` : ''}
        </div>`
      : ''

    const debugData = App.getBenefitRuleDebugData?.(ruleId, cardId, refDate) || null
    const displayedTxIds = new Set(rows.map(row => String(row?.tx?.id || '')).filter(Boolean))
    const usageDebug = App.getRuleCycleUsage?.(ruleId, cardId, cycle.start, cycle.end, '', getTriggerTrackChannels(rule.rewardTrigger || {}), '', '', rule) || {}
    const excludedRows = (debugData?.rows || []).filter(row =>
      row.inCycle &&
      row.posted &&
      !displayedTxIds.has(String(row.txId || ''))
    )
    const diagnostic = {
      openedAt: new Date().toISOString(),
      rule: {
        id: String(rule.id || ''),
        name: String(rule.name || ''),
        type: String(rule.type || ''),
        active: rule.active !== false,
        cycleHint: String(rule?.validity?.statementCycleHint || 'statement_cycle'),
      },
      cardId: String(cardId || ''),
      refDate: String(refDate || todayStr),
      cycle: { start: cycle.start, end: cycle.end },
      sheet: {
        rowCount: rows.length,
        totalEligible: totalElig,
        totalReward,
        totalTrack,
        trackCount,
        thresholdUnlocked,
        renderedTxIds: Array.from(displayedTxIds),
      },
      usage: usageDebug,
      debugSummary: debugData?.summary || null,
      excludedRows,
      rows: debugData?.rows || [],
    }
    App._lastRuleTransactionsDebug = diagnostic

    const listHtml = rows.length === 0
      ? `<div style="text-align:center;padding:32px 0;color:var(--text-secondary,#6b7280);font-size:14px">ยังไม่มีรายการในรอบนี้</div>`
      : rows.map(({ tx, eligible, reward, pts, potentialCashback, potentialDiscount, potentialPoints, trackContribution, trackBefore, trackAfter, trackOnly, pendingReward, includedByRule, eligibilityMatched }) => {
          const rewardVal = isPoints ? (pendingReward ? potentialPoints : pts) : (pendingReward ? (rule.type === 'discount' ? potentialDiscount : potentialCashback) : reward)
          const rewardDisplay = rule.type === 'both'
            ? fmtCombinedReward(pendingReward ? potentialCashback : reward, 0, pendingReward ? potentialPoints : pts)
            : fmtReward(rewardVal)
          const label = String(tx.merchant || tx.note || '').trim() || 'ไม่ระบุร้าน'
          const ch = resolveTxChannel(tx).trim()
          const openTxCall = `App.openTxDetailFromRuleTransactions(${jsArg(tx.id)})`
          const benefitDate = resolveTxDate(tx)
          const benefitDateLine = tx.benefitDateOverride && benefitDate && benefitDate !== String(tx.date || '').slice(0, 10)
            ? `นับสิทธิ์ ${fmtDate(benefitDate)}`
            : ''
          const unlockLine = isThresholdMode && trackContribution > 0
            ? `สะสมปลดล็อก ${fmtMoney(trackContribution)}${trackOnly ? ` · รวม ${fmtMoney(trackAfter)}` : ''}`
            : ''
          const ruleLine = pendingReward ? 'รอปลดล็อกสิทธิ์' : (!includedByRule && eligibilityMatched ? 'ตรงเงื่อนไขกฎจากข้อมูลจริง' : '')
          const sub = [ch ? chLabel(ch) : null, benefitDateLine, tx.note && tx.merchant ? esc(tx.note) : null, unlockLine, ruleLine].filter(Boolean).join(' · ')
          return `<div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--border,#1e2a3a);cursor:pointer" onclick="${openTxCall}">
            <div style="flex-shrink:0;text-align:center;min-width:32px">
              <div style="font-size:12px;font-weight:600">${fmtDate(tx.date)}</div>
            </div>
            <div style="flex:1;min-width:0">
              <div style="font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(label)}</div>
              ${sub ? `<div style="font-size:11px;color:var(--text-secondary,#6b7280)">${sub}</div>` : ''}
            </div>
            <div style="text-align:right;flex-shrink:0">
              <div style="font-size:13px;font-weight:600">${fmtMoney(tx.amount)}</div>
              <div style="font-size:11px;color:${trackOnly ? 'var(--primary,#2563EB)' : pendingReward ? 'var(--warning,#D97706)' : 'var(--success,#059669)'}">${trackOnly ? 'นับสะสมปลดล็อก' : `${pendingReward ? 'คาดว่าจะได้ ' : '+'}${rewardDisplay}`}</div>
              ${eligible < calcBenefitAmount(tx) - 0.005 ? `<div style="font-size:10px;color:var(--text-secondary,#6b7280)">นับ ${fmtMoney(eligible)}</div>` : ''}
            </div>
          </div>`
        }).join('')

    const titleEl = document.getElementById('rule-transactions-title')
    if (titleEl) titleEl.textContent = rule.name

    const body = document.getElementById('rule-transactions-content')
    if (body) body.innerHTML = `<div style="padding:0 0 32px">${summaryHtml}${trackSummaryHtml}${conditionHtml}<div style="padding-top:4px">${listHtml}</div></div>`

    App.openOverlay('overlay-rule-transactions')
  }

  App.openRuleTransactionsSheet = function(ruleId, cardId, refDate = '') {
    try {
      return App._openRuleTransactionsSheetImpl(ruleId, cardId, refDate)
    } catch (err) {
      console.error('[Benefits] open rule transactions sheet failed', err)
      const rule = (S.ccBenefitRules || []).find(r => String(r.id || '') === String(ruleId || ''))
      const titleEl = document.getElementById('rule-transactions-title')
      if (titleEl) titleEl.textContent = rule?.name || 'รายการที่นับยอด'
      const body = document.getElementById('rule-transactions-content')
      if (body) {
        App._lastRuleTransactionsDebug = {
          openedAt: new Date().toISOString(),
          ruleId: String(ruleId || ''),
          cardId: String(cardId || ''),
          refDate: String(refDate || ''),
          error: { message: String(err?.message || err || ''), stack: String(err?.stack || '') },
        }
        // Calm Minimal: a plain message with a way on, not the stack trace;
        // the details stay in App._lastRuleTransactionsDebug for "คัดลอก".
        const I = window.MTIcons
        body.innerHTML = `<div class="cm-empty rule-tx-error">${I.tile('warn', { size: 'xl' })}<b>เปิดรายการไม่สำเร็จ</b><p>ลองเปิดอีกครั้ง ถ้ายังไม่ได้ คัดลอกรายละเอียดไว้แจ้งปัญหา</p><div class="rule-tx-error-actions"><button type="button" class="cm-btn ghost sm" onclick="App._copyRuleTransactionsDebug()">${I.glyph('copy', 18)}คัดลอกรายละเอียด</button><button type="button" class="cm-btn sm" onclick="App.openRuleTransactionsSheet(${MTSafeRender.jsArg(String(ruleId || ''))},${MTSafeRender.jsArg(String(cardId || ''))},${MTSafeRender.jsArg(String(refDate || ''))})">ลองใหม่</button></div></div>`
        App.openOverlay('overlay-rule-transactions')
        return
      }
      App.openOverlay('overlay-rule-transactions')
    }
  }

  App._copyRuleTransactionsDebug = function() {
    const text = JSON.stringify(App._lastRuleTransactionsDebug || {}, null, 2)
    const done = ok => toast(ok ? 'คัดลอกรายละเอียดแล้ว' : 'คัดลอกไม่ได้ในเบราว์เซอร์นี้', ok ? 'success' : 'warn')
    try { navigator.clipboard.writeText(text).then(() => done(true), () => done(false)) } catch (_) { done(false) }
  }

  App.openTxDetailFromRuleTransactions = function(txId) {
    if (!txId) return
    App.closeOverlay?.('overlay-rule-transactions')
    setTimeout(() => {
      App.openTxDetail?.(txId)
    }, 180)
  }

  App.getBenefitRuleDebugData = function(ruleId, cardId, refDate = '') {
    App.ensureCCBenefitRulesState?.()
    const todayStr = getTODAY()
    const rule = (S.ccBenefitRules || []).find(r => String(r.id || '') === String(ruleId || ''))
    if (!rule) {
      return null
    }
    const cycle = App.getBenefitRuleSheetCyclePeriod?.(cardId, refDate || todayStr, rule)
      || App.getCyclePeriodForDate?.(cardId, refDate || todayStr, rule)
      || { start: todayStr, end: todayStr }
    const trackChannels = getTriggerTrackChannels(rule.rewardTrigger || {})
    const resolveTxDate = tx => {
      if (typeof App._resolveBenefitTxDate === 'function') return App._resolveBenefitTxDate(tx)
      return String(tx?.date || '').trim().slice(0, 10)
    }
    const resolveTxChannel = tx => {
      if (typeof App._resolveBenefitTxChannel === 'function') return App._resolveBenefitTxChannel(tx)
      return String(tx?.channel || '').trim()
    }
    const calcBenefitAmount = tx => {
      if (typeof App.getBenefitCalculationAmount === 'function') return App.getBenefitCalculationAmount(tx)
      const base = Number(tx?.benefitBaseAmount)
      if (Number.isFinite(base) && base > 0) return Math.round(base * 100) / 100
      return Math.round(Number(tx?.amount || 0) * 100) / 100
    }
    const rows = (S.transactions || [])
      .filter(tx => tx.type === 'expense' && String(tx.walletId || '') === String(cardId || ''))
      .map(tx => {
        const resolvedDate = resolveTxDate(tx)
        const resolvedChannel = resolveTxChannel(tx)
        const posted = typeof App._isPostedTx === 'function' ? !!App._isPostedTx(tx) : tx.scheduled !== true
        const inCycle = !!resolvedDate && resolvedDate >= cycle.start && resolvedDate <= cycle.end
        const trackContribution = channelMatchesAny(trackChannels, resolvedChannel) ? calcBenefitAmount(tx) : 0
        const explicitIds = Array.isArray(tx.rewardRuleIds) ? tx.rewardRuleIds.map(id => String(id || '')).filter(Boolean) : []
        const estimateRuleIds = Array.isArray(tx.rewardEstimate?.rules) ? tx.rewardEstimate.rules.map(row => String(row.ruleId || '')).filter(Boolean) : []
        const eligibility = (() => {
          try { return App._getRuleEligibility(tx, rule) } catch (err) { return { matched: false, reasons: [`eligibility error: ${err?.message || err}`] } }
        })()
        const txMatchesRule = (() => {
          try { return App._txShouldCountForRule(tx, rule, ruleId) } catch (_) { return false }
        })()
        const reasons = []
        if (!posted) reasons.push('scheduled/not-posted')
        if (!inCycle) reasons.push(`out-of-cycle (${resolvedDate || 'no-date'})`)
        if (trackContribution <= 0 && rule.rewardTrigger?.mode === 'cycle_spend_threshold' && !eligibility?.matched) reasons.push(`unlock-track-channel-miss (${resolvedChannel || 'no-channel'})`)
        if (!txMatchesRule) reasons.push('rule-match-false')
        if (!eligibility?.matched) reasons.push(...(eligibility?.reasons || ['eligibility-false']))
        return {
          txId: String(tx.id || ''),
          date: String(tx.date || ''),
          resolvedDate,
          amount: calcBenefitAmount(tx),
          merchant: String(tx.merchant || ''),
          note: String(tx.note || ''),
          channel: String(tx.channel || ''),
          resolvedChannel,
          posted,
          inCycle,
          trackContribution,
          txMatchesRule,
          eligibilityMatched: !!eligibility?.matched,
          explicitRuleIds: explicitIds.join(','),
          estimateRuleIds: estimateRuleIds.join(','),
          reasons: reasons.join(' | '),
        }
      })
      .sort((a, b) => String(a.resolvedDate || '').localeCompare(String(b.resolvedDate || '')) || String(a.txId).localeCompare(String(b.txId)))

    const summary = {
      ruleId: String(rule.id || ''),
      ruleName: String(rule.name || ''),
      cardId: String(cardId || ''),
      cycleStart: cycle.start,
      cycleEnd: cycle.end,
      txCount: rows.length,
      inCycleCount: rows.filter(row => row.inCycle).length,
      postedCount: rows.filter(row => row.posted).length,
      inCyclePostedCount: rows.filter(row => row.inCycle && row.posted).length,
      matchedCount: rows.filter(row => row.txMatchesRule).length,
      inCyclePostedMatchedCount: rows.filter(row => row.inCycle && row.posted && row.txMatchesRule).length,
      eligibilityMatchedCount: rows.filter(row => row.eligibilityMatched).length,
      inCyclePostedEligibilityMatchedCount: rows.filter(row => row.inCycle && row.posted && row.eligibilityMatched).length,
      trackCount: rows.filter(row => row.trackContribution > 0).length,
      trackSpend: rows.filter(row => row.inCycle && row.posted).reduce((sum, row) => sum + Number(row.trackContribution || 0), 0),
    }
    return { summary, rows }
  }

  App.debugBenefitRule = function(ruleId, cardId, refDate = '') {
    const data = App.getBenefitRuleDebugData(ruleId, cardId, refDate)
    if (!data) {
      console.warn('[Benefits][debug] rule not found', { ruleId, cardId, refDate })
      return null
    }
    const { summary, rows } = data
    console.groupCollapsed?.(`[Benefits][debug] ${summary.ruleName} (${summary.cycleStart}..${summary.cycleEnd})`)
    console.log('summary', summary)
    try { console.table(rows) } catch (_) { console.log(rows) }
    console.groupEnd?.()
    return data
  }

  // ═══════════════════════════════════════════════════════════════════
  // Crypto pricing helpers reused by wallet cards
  // ═══════════════════════════════════════════════════════════════════
  const CRYPTO_MAP = {
    BTC:'bitcoin', ETH:'ethereum', BNB:'binancecoin', USDT:'tether',
    SOL:'solana', ADA:'cardano', XRP:'ripple', DOGE:'dogecoin',
    DOT:'polkadot', AVAX:'avalanche-2', MATIC:'matic-network',
    LINK:'chainlink', UNI:'uniswap', LTC:'litecoin', ATOM:'cosmos',
    XLM:'stellar', BCH:'bitcoin-cash', ETC:'ethereum-classic',
    FIL:'filecoin', TRX:'tron', NEAR:'near', APT:'aptos',
    OP:'optimism', ARB:'arbitrum', SUI:'sui', PEPE:'pepe',
    SHIB:'shiba-inu', USDC:'usd-coin', TON:'the-open-network',
    HBAR:'hedera-hashgraph', ALGO:'algorand', VET:'vechain',
    MANA:'decentraland', SAND:'the-sandbox', AXS:'axie-infinity',
    CRO:'crypto-com-chain', FTM:'fantom', AAVE:'aave', MKR:'maker',
    INJ:'injective-protocol', IMX:'immutable-x', STX:'blockstack',
    THETA:'theta-token', FLOW:'flow', CHZ:'chiliz', ENJ:'enjincoin',
    GALA:'gala', GMT:'stepn', COMP:'compound-governance-token',
  }

  App._cryptoId = function(w) {
    if (!w) return null
    if (w.coinGeckoId) return w.coinGeckoId
    const sym = String(w.symbol || '').trim().toUpperCase()
    return sym ? (CRYPTO_MAP[sym] || sym.toLowerCase()) : null
  }

})();

