/* ============================================================
   Category / merchant / dashboard polish
   Editors, wallet cards, tx list UI, advisor helpers
   ============================================================ */
;(function(){
  const esc = MTSafeRender.escapeHtml
  const fmt = n => moneyFmt(Number(n) || 0)
  const COLORS = ['#2563EB','#16A34A','#DC2626','#F59E0B','#7C3AED','#0891B2','#BE185D']

  // ── Transfer wallet helpers ─────────────────────────────────
  const TRANSFERABLE_WALLET_TYPES = new Set(['cash', 'bank', 'ewallet', 'saving'])
  function isTransferableWallet(w) {
    return !!w && !w.archived && TRANSFERABLE_WALLET_TYPES.has(String(w.type || '').toLowerCase())
  }
  function getTransferableWallets() {
    return (S.wallets || []).filter(isTransferableWallet)
  }
  function latestTransferPair() {
    const walletIds = new Set(getTransferableWallets().map(w => w.id))
    return [...(S.transactions || [])]
      .filter(t => t.type === 'transfer' && walletIds.has(t.walletId) && walletIds.has(t.toWalletId) && t.walletId !== t.toWalletId)
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      [0] || null
  }
  function applyLatestTransferDefault() {
    if (!S.tx || S.tx.type !== 'transfer') return
    const latest = latestTransferPair()
    if (!latest) return
    S.tx.walletId = latest.walletId
    S.tx.toWalletId = latest.toWalletId
  }
  function normalizeTransferDraft() {
    if (!S.tx || S.tx.type !== 'transfer') return
    const wallets = getTransferableWallets()
    if (!wallets.length) { S.tx.walletId = ''; S.tx.toWalletId = ''; return }
    if (!wallets.some(w => w.id === S.tx.walletId)) S.tx.walletId = wallets[0].id
    const dests = wallets.filter(w => w.id !== S.tx.walletId)
    if (!dests.some(w => w.id === S.tx.toWalletId)) S.tx.toWalletId = dests[0]?.id || ''
  }
  App._normalizeTransferDraft = normalizeTransferDraft
  App._applyLatestTransferDefault = applyLatestTransferDefault

  function typeColor(type) {
    if (type === 'income') return 'var(--income)'
    if (type === 'transfer') return 'var(--primary)'
    return 'var(--expense)'
  }


  function signedAmount(tx) {
    if (S.settings?.hideMoney) return '฿*****'
    if (App.isReimbursementTx?.(tx)) return '+' + fmt(tx.amount)
    if (tx.type === 'income') return '+' + fmt(tx.amount)
    if (tx.type === 'expense') return '-' + fmt(tx.amount)
    if (tx.type === 'cc_payment') return '-' + fmt(App.getCCPaymentCashAmount ? App.getCCPaymentCashAmount(tx) : (tx.cashAmount || tx.amount))
    if (tx.type === 'bnpl_payment') return '-' + fmt(tx.amount)
    return fmt(tx.amount)
  }

  function findMerchantForTx(tx) {
    const name = String(tx?.merchant || '').trim().toLowerCase()
    if (!name) return null
    return (S.merchants || []).find(m => String(m?.name || '').trim().toLowerCase() === name) || null
  }

  function txVisual(tx) {
    const cat = App._findCat?.(tx.categoryId)
    const merchant = findMerchantForTx(tx)
    const wallet = S.wallets.find(w => w.id === tx.walletId)
    const toWallet = S.wallets.find(w => w.id === tx.toWalletId)
    const isTransfer = tx.type === 'transfer'
    const isReimbursement = App.isReimbursementTx?.(tx)
    const title = isTransfer ? `${wallet?.name || 'ไม่ระบุ'} → ${toWallet?.name || 'ไม่ระบุ'}` : (isReimbursement ? (tx.merchant || 'คืนเงินจากเพื่อน') : (tx.merchant || tx.note || cat?.label || 'รายการ'))
    const showMerchant = merchant?.emoji && !isTransfer && !isReimbursement && !['cc_payment', 'bnpl_payment'].includes(tx.type) ? merchant.emoji : ''
    const meta = []
    if (isReimbursement) {
      const parent = tx.reimbursesSharedExpenseTxId ? (S.transactions || []).find(row => row.id === tx.reimbursesSharedExpenseTxId) : null
      meta.push('เงินคืนจากเพื่อน')
      if (parent) meta.push(`จาก ${parent.merchant || parent.note || 'บิลร่วม'}`)
      else if (tx.reimbursesSharedExpenseTxId) meta.push('รายการต้นทางหาย')
    } else if (Calc.isCardCreditTx?.(tx)) meta.push('ลดหนี้บัตร')
    else if (cat?.label && title !== cat.label) meta.push(cat.label) // no repeat when the title is the category (P2-7)
    if (wallet?.name && !isTransfer) meta.push(wallet.name)
    if (isTransfer) meta.push('โอนเงิน')
    if (tx.type === 'cc_payment' && Number(tx.discountAmount || 0) > 0) meta.push(`ตัดบัตร ${fmt(tx.amount)} · ส่วนลด ${fmt(tx.discountAmount)}`)
    if (tx.type === 'expense' && tx.splitBillId) {
      meta.push('หารบิลเชื่อมแล้ว')
    } else if (tx.type === 'expense' && tx.sharedExpense?.enabled) {
      // The row's amount already shows "งบ <ส่วนเรา>" (P2-7).
      meta.push('หารบิล')
    }
    if (tx.isRecurring) meta.push('ประจำ')
    if (tx.isInstallment) meta.push(`ผ่อน ${tx.installmentNo || 1}/${tx.installmentMonths || '?'}`)
    return { cat, merchant: showMerchant ? merchant : null, wallet, toWallet, title, meta }
  }

  function renderEditorColor(prefix, current, targetId) {
    const normalized = current || '#2563EB'
    return `<div class="color-picker-row compact-colors">${COLORS.map(c => `<button type="button" class="color-swatch${c.toLowerCase() === String(normalized).toLowerCase() ? ' active' : ''}" data-color="${c}" style="background:${c}" onclick="App.pickColor('${prefix}','${c}')" aria-label="เลือกสี ${c}"></button>`).join('')}<label class="color-swatch color-swatch-custom" style="--picked:${esc(normalized)}" aria-label="เลือกสีเอง"><input type="color" id="${prefix}-color-native" value="${esc(normalized)}" oninput="App.pickColor('${prefix}', this.value)"><span>＋</span></label></div>
      <input type="hidden" id="${targetId}" value="${esc(normalized)}">`
  }
  App.renderEditorColor = renderEditorColor

  App.pickColor = function(prefix, color) {
    const hiddenId = prefix === 'cat' ? 'cat-color' : prefix === 'mer' ? 'mer-color' : prefix === 'wf' ? 'wf-color' : `${prefix}-color`
    const hidden = document.getElementById(hiddenId)
    if (hidden) hidden.value = color
    const native = document.getElementById(prefix + '-color-native')
    if (native) native.value = color
    document.querySelectorAll('.color-swatch[data-color]').forEach(btn => btn.classList.toggle('active', String(btn.dataset.color).toLowerCase() === String(color).toLowerCase()))
    document.querySelectorAll('.color-swatch-custom').forEach(el => el.style.setProperty('--picked', color))
  }

  // ── Calm Minimal categories, merchants, channels (atlas "หมวดหมู่" /
  // "เพิ่มหมวดหมู่" / "ร้านค้า" / "แก้ไขร้านค้า" / "ช่องทางการจ่าย") ──
  // One row shape: tile · name · chevron; the whole row is the one action.
  // Forms keep the legacy field ids (cat-name/cat-icon/cat-color,
  // mer-name/mer-emoji/mer-color) so saveCategory/saveMerchant are unchanged.
  // The 2.5D picker stores the emoji the icon map already reads. The choice
  // lists name tiles; MTIcons.emojiFor gives the emoji each choice stores.
  const CAT_ICONS_EXPENSE = [['food', 'อาหาร'], ['coffee', 'กาแฟ'], ['drink', 'เครื่องดื่ม/เบียร์'], ['dessert', 'ขนม'], ['basket', 'ซูเปอร์มาร์เก็ต'], ['household', 'ของใช้'], ['shopping', 'ช้อปปิ้ง'], ['clothes', 'เสื้อผ้า'], ['beauty', 'ความงาม'], ['car', 'รถ'], ['fuel', 'น้ำมัน'], ['motorbike', 'มอเตอร์ไซค์'], ['train', 'ขนส่งสาธารณะ'], ['travel', 'ท่องเที่ยว'], ['home', 'บ้าน'], ['furniture', 'เฟอร์นิเจอร์'], ['wrench', 'ซ่อมแซม'], ['laundry', 'ซักรีด'], ['plant', 'ต้นไม้'], ['receipt', 'บิล'], ['bolt', 'ค่าไฟ'], ['water', 'ค่าน้ำ'], ['internet', 'อินเทอร์เน็ต'], ['phone', 'มือถือ'], ['tv', 'สตรีมมิง'], ['recurring', 'สมาชิกรายเดือน'], ['health', 'สุขภาพ'], ['fitness', 'ฟิตเนส'], ['spa', 'ผ่อนคลาย'], ['ticket', 'บันเทิง'], ['music', 'ดนตรี'], ['game', 'เกม'], ['toy', 'ของเล่น'], ['party', 'ปาร์ตี้'], ['education', 'การศึกษา'], ['baby', 'ลูก'], ['pet', 'สัตว์เลี้ยง'], ['people', 'ครอบครัว'], ['user', 'ตัวเอง'], ['gift', 'ของขวัญ'], ['envelope', 'ซองงาน'], ['heart', 'ทำบุญ'], ['shield', 'ประกัน'], ['tax', 'ภาษี'], ['card', 'บัตร'], ['lottery', 'หวย'], ['parcel', 'ต้นทุน/ค่าส่ง'], ['laptop', 'คอมพิวเตอร์'], ['electronics', 'อิเล็กทรอนิกส์'], ['appliance', 'เครื่องใช้ไฟฟ้า'], ['camera', 'กล้อง'], ['cooking', 'ทำอาหาร'], ['jewelry', 'เครื่องประดับ'], ['watch', 'นาฬิกา'], ['art', 'งานอดิเรก'], ['bicycle', 'จักรยาน'], ['ads', 'โฆษณา'], ['other', 'อื่น ๆ']]
  const CAT_ICONS_INCOME = [['salary', 'เงินเดือน'], ['star', 'โบนัส'], ['laptop', 'ฟรีแลนซ์'], ['store', 'ขายของ'], ['cashback', 'เงินคืน'], ['invest', 'ลงทุน'], ['coins', 'ปันผล'], ['bank', 'ดอกเบี้ย'], ['home', 'ค่าเช่า'], ['cash', 'เงินสด'], ['moneybag', 'ถุงเงิน'], ['piggy', 'เงินออม'], ['gift', 'ของขวัญ'], ['envelope', 'ซองงาน'], ['lottery', 'ถูกหวย'], ['tax', 'คืนภาษี'], ['gold', 'ทอง'], ['crypto', 'คริปโต'], ['fcd', 'ค่าเงิน'], ['people', 'ครอบครัว'], ['recurring', 'รายรับประจำ'], ['target', 'เป้าหมาย'], ['other', 'อื่น ๆ']]
  const MERCHANT_ICONS = [['store', 'ร้านค้า'], ['food', 'ร้านอาหาร'], ['coffee', 'คาเฟ่'], ['dessert', 'ร้านขนม'], ['drink', 'บาร์'], ['basket', 'ซูเปอร์มาร์เก็ต'], ['shopping', 'ช้อปปิ้ง'], ['clothes', 'ร้านเสื้อผ้า'], ['beauty', 'ความงาม'], ['car', 'เรียกรถ'], ['fuel', 'ปั๊มน้ำมัน'], ['motorbike', 'วินมอเตอร์ไซค์'], ['train', 'ขนส่ง'], ['travel', 'สายการบิน'], ['ticket', 'โรงหนัง'], ['tv', 'สตรีมมิง'], ['music', 'เพลง'], ['game', 'เกม'], ['internet', 'อินเทอร์เน็ต'], ['phone', 'แอป / มือถือ'], ['health', 'โรงพยาบาล'], ['fitness', 'ฟิตเนส'], ['spa', 'สปา'], ['bolt', 'การไฟฟ้า'], ['water', 'การประปา'], ['home', 'ที่พัก'], ['furniture', 'ของแต่งบ้าน'], ['education', 'การศึกษา'], ['pet', 'สัตว์เลี้ยง'], ['shield', 'ประกัน'], ['card', 'บัตร'], ['bank', 'ธนาคาร'], ['gift', 'ของขวัญ'], ['laptop', 'ไอที'], ['electronics', 'ร้านอิเล็กทรอนิกส์'], ['appliance', 'เครื่องใช้ไฟฟ้า'], ['jewelry', 'เครื่องประดับ'], ['camera', 'กล้อง'], ['bicycle', 'จักรยาน'], ['parcel', 'ขนส่งพัสดุ'], ['other', 'อื่น ๆ']]
  const CHANNEL_TILES = { online: 'internet', offline: 'store', truemoney: 'ewallet', line_pay: 'chat', shopeepay: 'shopping', rabbit_line_pay: 'card', qr_payment: 'qr' }
  // Shared with the card-benefit cap sheet, which lists channels too.
  App._channelTileCalm = value => CHANNEL_TILES[String(value || '').toLowerCase()] || 'tag'
  const sameEmoji = (a, b) => String(a || '').replace(/[\uFE0E\uFE0F]/g, '') === String(b || '').replace(/[\uFE0E\uFE0F]/g, '')
  const calmSearchField = (id, value, placeholder, oninput, onclear) => `<div class="search-field-wrap cm-search">${window.MTIcons.glyph('search', 18)}<input class="cm-input" id="${id}" type="search" autocomplete="off" placeholder="${placeholder}" aria-label="${placeholder}" value="${esc(value)}" oninput="App._syncSearchClear(this); ${oninput}"><button type="button" class="search-clear-btn" aria-label="ล้างการค้นหา"${value ? '' : ' hidden'} onclick="const input=this.parentElement.querySelector('input'); input.value=''; App._syncSearchClear(input); ${onclear}; input.focus()">${window.MTIcons.glyph('x', 18)}</button></div>`

  // Tiles for the picker. The stored emoji is kept until another tile is
  // picked: a choice that draws the same tile (a burger and a noodle bowl
  // are both "food")
  // shows as selected, and a tile not in the list is added first.
  function iconPickerCalm(inputId, current, choices, fallback, currentKey) {
    const I = window.MTIcons
    const tileOf = emoji => I.iconFor({ icon: emoji }, fallback)
    const options = choices.map(([key, label]) => [I.emojiFor(key) || key, label])
    // currentKey: the tile the row shows (a category may get it from its name).
    const currentTile = currentKey && I.has(currentKey) ? currentKey : tileOf(current)
    const match = options.find(([e]) => sameEmoji(e, current) && tileOf(e) === currentTile) || options.find(([e]) => tileOf(e) === currentTile)
    const list = match ? options : [[current, 'ไอคอนเดิม'], ...options]
    const selected = match ? match[0] : current
    const buttons = list.map(([emoji, label]) => `<button type="button" role="radio" aria-checked="${emoji === selected}" aria-label="${esc(label)}" onclick="App._iconPickCalm(this, '${inputId}', ${MTSafeRender.jsArg(emoji)})">${I.tile(!match && emoji === current ? currentTile : tileOf(emoji))}</button>`).join('')
    return `<input type="hidden" id="${inputId}" value="${esc(current)}"><div class="cm-icon-pick" role="radiogroup" aria-labelledby="${inputId}-label">${buttons}</div>`
  }
  App._iconPickCalm = function(btn, inputId, emoji) {
    const input = document.getElementById(inputId)
    if (input) input.value = emoji
    btn?.parentElement?.querySelectorAll('[role="radio"]').forEach(b => b.setAttribute('aria-checked', b === btn ? 'true' : 'false'))
  }

  function categoryRefs(id) {
    return (S.transactions || []).filter(t => t.categoryId === id).length + (S.recurring || []).filter(r => r.categoryId === id).length
  }

  function categoryRowCalm(c) {
    const I = window.MTIcons
    const label = c.label || 'ไม่มีชื่อหมวด'
    return `<div class="cm-row cat-row${c.archived ? ' is-archived' : ''}" role="button" tabindex="0" data-category-id="${esc(c.id || '')}" aria-label="${esc(label)} แก้ไข" onclick="App.openCategoryForm(${MTSafeRender.jsArg(c.id || '')})">
      ${I.tile(I.iconFor(c, 'other'))}
      <div class="cm-row-main"><div class="cm-row-title">${esc(label)}</div>${c.archived ? '<div class="cm-row-badges"><span class="cm-badge">ซ่อนอยู่</span></div>' : ''}</div>
      <span class="cm-chev">${I.glyph('chevR', 18)}</span>
    </div>`
  }

  App.openCategoryScreen = function(type = 'expense', q = '') {
    const I = window.MTIcons
    type = type === 'income' ? 'income' : 'expense'
    S.catManageType = type
    const all = S.categories?.[type] || []
    const needle = String(q || '').toLowerCase()
    // Hidden categories go last; they stay editable and can be shown again.
    const cats = all.filter(c => !needle || String(c.label || '').toLowerCase().includes(needle)).sort((a, b) => (a.archived ? 1 : 0) - (b.archived ? 1 : 0))
    const count = kind => (S.categories?.[kind] || []).filter(c => !c.archived).length
    const listHtml = cats.length
      ? cats.map(categoryRowCalm).join('')
      : all.length
        ? `<p class="cm-caption cat-calm-none">ไม่พบหมวดที่ตรงกับ “${esc(q)}”</p>`
        : `<div class="cm-empty">${I.tile('tag', { size: 'xl' })}<b>ยังไม่มีหมวด${type === 'income' ? 'รายรับ' : 'รายจ่าย'}</b><p>หมวดช่วยแยกดูว่าเงินเข้าออกไปกับอะไร</p><button type="button" class="cm-btn sm" onclick="App.openCategoryForm()">${I.glyph('plus', 18)}เพิ่มหมวดหมู่</button></div>`
    const tabs = [['expense', 'รายจ่าย'], ['income', 'รายรับ']].map(([kind, label]) => `<button type="button" data-cat-tab="${kind}" aria-pressed="${kind === type}" onclick="App._catCalmTab('${kind}')">${label} ${count(kind)}</button>`).join('')
    const list = document.getElementById('cat-calm-list')
    if (list && document.getElementById('sub-screen')?.classList.contains('open')) {
      list.innerHTML = listHtml
      list.classList.toggle('is-empty', !cats.length)
      document.querySelectorAll('#sub-screen [data-cat-tab]').forEach(btn => {
        const kind = btn.dataset.catTab
        btn.setAttribute('aria-pressed', kind === type ? 'true' : 'false')
        btn.textContent = `${kind === 'income' ? 'รายรับ' : 'รายจ่าย'} ${count(kind)}`
      })
      return
    }
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>หมวดหมู่</h2>
        <button type="button" class="btn-icon" aria-label="เพิ่มหมวดหมู่" onclick="App.openCategoryForm()">${I.glyph('plus', 22)}</button>
      </div>
      <div class="sub-scroll cat-calm">
        <div class="cm-seg cat-calm-tabs" role="group" aria-label="ชนิดหมวด">${tabs}</div>
        ${calmSearchField('cat-search', q, 'ค้นหาหมวดหมู่', 'App.openCategoryScreen(S.catManageType, this.value)', 'App.openCategoryScreen(S.catManageType, \'\')')}
        <div class="cm-card cat-calm-list${cats.length ? '' : ' is-empty'}" id="cat-calm-list">${listHtml}</div>
        <p class="cm-caption cat-calm-hint">แตะที่แถวเพื่อแก้ไข ซ่อน หรือลบ</p>
      </div>`)
  }

  App._catCalmTab = function(kind) {
    const input = document.getElementById('cat-search')
    if (input) { input.value = ''; App._syncSearchClear(input) }
    App.openCategoryScreen(kind, '')
  }

  App.openCategoryForm = function(id) {
    const type = S.catManageType === 'income' ? 'income' : 'expense'
    const c = id ? (S.categories?.[type] || []).find(x => x.id === id) : null
    if (id && !c) return
    const icon = c?.icon || '📦'
    const refs = c ? categoryRefs(c.id) : 0
    const jsId = MTSafeRender.jsArg(id || '')
    let footer = ''
    if (c?.archived) {
      footer = `<p class="cm-hint">หมวดนี้ซ่อนอยู่ จึงไม่แสดงตอนบันทึกรายการ</p>
        <button type="button" class="cm-btn ghost cat-form-action" onclick="App._catCalmUnarchive(${jsId})">แสดงหมวดนี้อีกครั้ง</button>
        ${refs ? '' : `<button type="button" class="cm-btn text danger cat-form-action" onclick="App._catCalmDelete(${jsId})">ลบหมวดหมู่</button>`}`
    } else if (c) {
      footer = refs
        ? `<button type="button" class="cm-btn text danger cat-form-action" onclick="App._catCalmDelete(${jsId})">ซ่อนหมวดหมู่</button><p class="cm-hint cat-form-note">มี ${refs.toLocaleString('th-TH')} รายการใช้หมวดนี้ จึงซ่อนแทนการลบ รายการเดิมไม่เปลี่ยน</p>`
        : `<button type="button" class="cm-btn text danger cat-form-action" onclick="App._catCalmDelete(${jsId})">ลบหมวดหมู่</button>`
    }
    App.openDynamicSheet('category-form-overlay', c ? 'แก้ไขหมวดหมู่' : 'เพิ่มหมวดหมู่', `<div class="cm-icon-form">
        <div class="form-group"><label class="form-label" for="cat-name">ชื่อหมวดหมู่</label><input class="form-input" id="cat-name" value="${esc(c?.label || '')}" placeholder="${type === 'income' ? 'เช่น เงินเดือน, ฟรีแลนซ์' : 'เช่น อาหาร, เดินทาง'}" autocomplete="off"></div>
        <div class="form-group"><span class="form-label" id="cat-icon-label">ไอคอน</span>${iconPickerCalm('cat-icon', icon, type === 'income' ? CAT_ICONS_INCOME : CAT_ICONS_EXPENSE, 'other', c ? window.MTIcons.iconFor(c, 'other') : '')}</div>
        <input type="hidden" id="cat-color" value="${esc(c?.color || '#2563EB')}"><!-- Calm shows no category colour: the picker is gone, the stored value stays (P2-15) -->
        ${footer}
      </div>`,
      `<button type="button" class="cm-btn sm" onclick="App.saveCategory(${jsId})">บันทึก</button>`)
    if (!c) setTimeout(() => document.getElementById('cat-name')?.focus(), 80)
  }
  App._catCalmDelete = function(id) {
    App.closeDynamicSheet('category-form-overlay')
    App.deleteCategory(id)
  }
  App._catCalmUnarchive = function(id) {
    App.closeDynamicSheet('category-form-overlay')
    App.unarchiveCategory(id)
  }

  // The category used most often with each merchant name, for the row sub line.
  function merchantTopCategories() {
    const byName = new Map()
    for (const tx of S.transactions || []) {
      const name = String(tx.merchant || '').trim().toLowerCase()
      if (!name || !tx.categoryId) continue
      const counts = byName.get(name) || new Map()
      counts.set(tx.categoryId, (counts.get(tx.categoryId) || 0) + 1)
      byName.set(name, counts)
    }
    const labels = new Map([...(S.categories?.expense || []), ...(S.categories?.income || [])].map(c => [c.id, c.label]))
    const top = new Map()
    for (const [name, counts] of byName) {
      const [catId] = [...counts].sort((a, b) => b[1] - a[1])[0]
      if (labels.get(catId)) top.set(name, labels.get(catId))
    }
    return top
  }

  function merchantRowCalm(m, uses, topCat) {
    const I = window.MTIcons
    const name = String(m.name || '') || 'ไม่มีชื่อร้าน'
    const sub = uses ? [topCat, `ใช้ ${uses.toLocaleString('th-TH')} ครั้ง`].filter(Boolean).join(' · ') : 'ยังไม่มีรายการ'
    return `<div class="cm-row merchant-row" role="button" tabindex="0" data-merchant-id="${esc(m.id || '')}" aria-label="${esc(name)} แก้ไข" onclick="App.openMerchantForm(${MTSafeRender.jsArg(m.id || '')})">
      ${I.tile(I.iconFor({ icon: m.emoji }, 'store'))}
      <div class="cm-row-main"><div class="cm-row-title">${esc(name)}</div><div class="cm-row-sub">${esc(sub)}</div></div>
      <span class="cm-chev">${I.glyph('chevR', 18)}</span>
    </div>`
  }

  App.openMerchantScreen = function(q = '') {
    const I = window.MTIcons
    App._ensureV2State?.()
    const usage = Calc.getMerchantUsage(S.transactions || [])
    const top = merchantTopCategories()
    const all = S.merchants || []
    const needle = String(q || '').toLowerCase()
    const list = all.filter(m => !needle || String(m.name || '').toLowerCase().includes(needle))
    const listHtml = list.length
      ? list.map(m => merchantRowCalm(m, usage[String(m.name || '')] || 0, top.get(String(m.name || '').trim().toLowerCase()))).join('')
      : all.length
        ? `<p class="cm-caption cat-calm-none">ไม่พบร้านที่ตรงกับ “${esc(q)}”</p>`
        : `<div class="cm-empty">${I.tile('store', { size: 'xl' })}<b>ยังไม่มีร้านค้า</b><p>ชื่อร้านที่กรอกตอนบันทึกรายการจะถูกเพิ่มที่นี่ให้เอง</p><button type="button" class="cm-btn sm" onclick="App.openMerchantForm()">${I.glyph('plus', 18)}เพิ่มร้านค้า</button></div>`
    const existing = document.getElementById('merchant-calm-list')
    if (existing && document.getElementById('sub-screen')?.classList.contains('open')) {
      existing.innerHTML = listHtml
      existing.classList.toggle('is-empty', !list.length)
      return
    }
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>ร้านค้า</h2>
        <button type="button" class="btn-icon" aria-label="เพิ่มร้านค้า" onclick="App.openMerchantForm()">${I.glyph('plus', 22)}</button>
      </div>
      <div class="sub-scroll cat-calm">
        ${all.length ? calmSearchField('merchant-search', q, 'ค้นหาร้าน', 'App.openMerchantScreen(this.value)', 'App.openMerchantScreen(\'\')') : ''}
        <div class="cm-card cat-calm-list${list.length ? '' : ' is-empty'}" id="merchant-calm-list">${listHtml}</div>
        ${all.length ? '<p class="cm-caption cat-calm-hint">แตะที่แถวเพื่อแก้ไขหรือลบ</p>' : ''}
      </div>`)
  }

  App.openMerchantForm = function(id) {
    App._ensureV2State?.()
    const m = id ? (S.merchants || []).find(x => x.id === id) : null
    if (id && !m) return
    const jsId = MTSafeRender.jsArg(id || '')
    App.openDynamicSheet('merchant-form-overlay', m ? 'แก้ไขร้านค้า' : 'เพิ่มร้านค้า', `<div class="cm-icon-form">
        <div class="form-group"><label class="form-label" for="mer-name">ชื่อร้าน</label><input class="form-input" id="mer-name" value="${esc(m?.name || '')}" placeholder="เช่น Grab, Netflix" autocomplete="off"></div>
        <div class="form-group"><span class="form-label" id="mer-emoji-label">ไอคอน</span>${iconPickerCalm('mer-emoji', m?.emoji || '🏪', MERCHANT_ICONS, 'store')}</div>
        <input type="hidden" id="mer-color" value="${esc(m?.color || '#2563EB')}">
        ${m ? `<p class="cm-hint">เปลี่ยนชื่อที่นี่ไม่แก้ชื่อร้านในรายการที่บันทึกไว้แล้ว</p><button type="button" class="cm-btn text danger cat-form-action" onclick="App._merchantCalmDelete(${jsId})">ลบร้านค้า</button>` : ''}
      </div>`,
      `<button type="button" class="cm-btn sm" onclick="App.saveMerchant(${jsId})">บันทึก</button>`)
    if (!m) setTimeout(() => document.getElementById('mer-name')?.focus(), 80)
  }
  App._merchantCalmDelete = function(id) {
    App.closeDynamicSheet('merchant-form-overlay')
    App.deleteMerchant(id)
  }

  function openChannelScreenCalm(allChannels) {
    const I = window.MTIcons
    const rows = allChannels.map(c => `<div class="cm-row channel-row" role="button" tabindex="0" data-channel="${esc(c.value)}" aria-label="${esc(c.label)} ตัวเลือกเพิ่มเติม" onclick="App._channelActionsCalm(${MTSafeRender.jsArg(c.value)})">
        ${I.tile(c.isDefault ? (CHANNEL_TILES[c.value] || 'tag') : 'tag')}
        <div class="cm-row-main"><div class="cm-row-title">${esc(c.label)}</div>${c.isDefault ? '' : '<div class="cm-row-sub">เพิ่มเอง</div>'}</div>
        <span class="cm-chev">${I.glyph('chevR', 18)}</span>
      </div>`).join('')
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>ช่องทางการจ่าย</h2>
      </div>
      <div class="sub-scroll cat-calm">
        <div class="channel-add-calm">
          <input class="cm-input" id="new-channel-label" placeholder="เช่น PromptPay, Paotang" aria-label="ชื่อช่องทางใหม่" autocomplete="off" onkeydown="if(event.key==='Enter')App.saveCustomChannel()">
          <button type="button" class="cm-btn sm" onclick="App.saveCustomChannel()">เพิ่ม</button>
        </div>
        <div class="cm-card cat-calm-list">${rows}</div>
        <p class="cm-caption cat-calm-hint">ใช้เลือกตอนบันทึกรายจ่ายและตั้งสิทธิ์บัตร แตะที่แถวเพื่อเปลี่ยนชื่อหรือลบ</p>
      </div>`)
  }

  App._channelActionsCalm = function(value) {
    const c = channelList().find(x => x.value === value)
    if (!c) return
    App.openActionSheet({
      title: c.label,
      sub: c.isDefault ? 'ช่องทางเริ่มต้น ลบไม่ได้' : 'ช่องทางที่เพิ่มเอง',
      actions: [
        { label: 'เปลี่ยนชื่อ', icon: 'edit', run: () => App.renameChannel(c.value, c.label) },
        c.isDefault ? null : { label: 'ลบ', icon: 'trash', tone: 'text danger', run: () => App.deleteCustomChannel(c.value) },
      ].filter(Boolean),
    })
  }

  // Calm Minimal tx row (spec §3 list row): tile → title / one sub line →
  // signed amount. Keeps .tx-row, .tx-row--{type} and data-txid so swipe,
  // tap-to-detail, stagger animations and hooks keep finding the row.
  const TX_FALLBACK_ICON = { income: 'salary', transfer: 'transfer', cc_payment: 'card', bnpl_payment: 'installment', investment_buy: 'invest', investment_sell: 'invest', investment_adjust: 'invest' }
  const stripEmoji = text => String(text || '').replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu, '').trim()
  function calmTxRow(tx, v, opts) {
    const I = window.MTIcons
    const reimb = App.isReimbursementTx?.(tx)
    const isTrade = tx.type === 'investment_buy' || tx.type === 'investment_sell'
    const fallback = reimb ? 'people' : isTrade ? I.iconFor(v.wallet, 'invest') : (TX_FALLBACK_ICON[tx.type] || 'other')
    const key = (v.merchant && I.keyForEmoji(v.merchant.emoji)) || (v.cat ? I.iconFor(v.cat, fallback) : fallback)
    const scheduled = tx.scheduled === true && String(tx.date || '') > getTODAY()
    const dateLabel = opts.showDate && tx.date ? (Calc.labelDate ? Calc.labelDate(tx.date) : tx.date) : ''
    // Inside a wallet's own screen its name on every row is noise (P1-20).
    const ownWalletName = opts.inWalletId && tx.walletId === opts.inWalletId ? v.wallet?.name : ''
    const sub = [dateLabel, ...v.meta.filter(m => !ownWalletName || m !== ownWalletName).map(stripEmoji)].filter(Boolean).join(' · ')
    const tone = scheduled ? '' : (reimb || tx.type === 'income') ? 'cm-in' : ['expense', 'cc_payment', 'bnpl_payment'].includes(tx.type) ? 'cm-out' : ''
    const shared = tx.type === 'expense' && tx.sharedExpense?.enabled ? (App._sharedExpenseFromTx?.(tx) || tx.sharedExpense) : null
    const note = scheduled ? 'ยังไม่หัก' : shared ? `งบ ${fmt(shared.myShare || 0)}` : ''
    let amount = signedAmount(tx).replace(/^-/, '\u2212')
    // Inside a wallet a transfer reads as money in or out of that wallet (P2-9).
    let inTone = ''
    if (tx.type === 'transfer' && opts.inWalletId && !S.settings?.hideMoney) {
      if (tx.toWalletId === opts.inWalletId) { amount = `+${amount}`; inTone = 'cm-in' }
      else if (tx.walletId === opts.inWalletId) amount = `\u2212${amount}`
    }
    return `<div class="tx-row tx-row-modern tx-row-calm cm-row tx-row--${esc(tx.type)}${scheduled ? ' tx-row--scheduled' : ''}" data-txid="${esc(tx.id)}" role="button" tabindex="0">
      ${I.tile(key)}
      <div class="cm-row-main"><span class="cm-row-title">${esc(v.title)}</span>${sub ? `<span class="cm-row-sub">${esc(sub)}</span>` : ''}${scheduled ? '<span class="cm-row-badges"><span class="cm-badge">ตามแผน</span></span>' : ''}</div>
      <div class="cm-row-value ${tone || inTone}">${amount}${note ? `<small>${esc(note)}</small>` : ''}</div>
    </div>`
  }

  App._txVisual = txVisual
  App._txRow = function(tx, opts = {}) {
    const v = txVisual(tx)
    return calmTxRow(tx, v, opts)
  }

  function getFrequentCategories(type) {
    const cats = (S.categories[type] || []).filter(c => !c.archived)
    const usage = {}
    S.transactions.filter(t => t.type === type && t.categoryId).forEach(t => usage[t.categoryId] = (usage[t.categoryId] || 0) + 1)
    return [...cats].sort((a,b) => (usage[b.id] || 0) - (usage[a.id] || 0))
  }
  const DEFAULT_CHANNELS_LIST = [
    ['online', 'ออนไลน์'],
    ['offline', 'หน้าร้าน / ออฟไลน์'],
    ['truemoney', 'TrueMoney / Wallet ผูกบัตร'],
    ['line_pay', 'LINE Pay'],
    ['shopeepay', 'ShopeePay'],
    ['rabbit_line_pay', 'Rabbit LINE Pay'],
    ['qr_payment', 'QR / Scan to Pay'],
  ]
  App.getBenefitChannelOptions = function() {
    const labels = S.settings?.channelLabels || {}
    const defaults = DEFAULT_CHANNELS_LIST.map(([v, l]) => [v, labels[v] || l])
    const custom = (S.settings?.customChannels || []).map(c => [c.value, labels[c.value] || c.label])
    return [['', 'ไม่ระบุ'], ...defaults, ...custom]
  }

  function channelList() {
    const labels = S.settings?.channelLabels || {}
    return [
      ...DEFAULT_CHANNELS_LIST.map(([v, l]) => ({ value: v, label: labels[v] || l, isDefault: true })),
      ...(S.settings?.customChannels || []).map(c => ({ value: c.value, label: labels[c.value] || c.label, isDefault: false })),
    ]
  }

  App.openChannelScreen = function() {
    S.settings ||= {}
    const allChannels = channelList()
    return openChannelScreenCalm(allChannels)
  }

  function applyChannelRename(value, trimmed) {
    S.settings ||= {}
    S.settings.channelLabels ||= {}
    S.settings.channelLabels[value] = trimmed
    const ci = (S.settings.customChannels || []).findIndex(c => c.value === value)
    if (ci >= 0) S.settings.customChannels[ci].label = trimmed
    persist()
    App.openChannelScreen()
    toast('เปลี่ยนชื่อแล้ว', 'success')
  }

  // The name comes back through the dialog's own text field: showConfirm
  // removes the dialog before onConfirm runs, so an input placed in the body
  // can no longer be read there (the rename used to be lost every time).
  App.renameChannel = function(value, currentLabel) {
    App.askText({ title: 'เปลี่ยนชื่อช่องทาง', label: 'ชื่อช่องทาง', placeholder: 'ชื่อช่องทาง', value: currentLabel, confirmLabel: 'บันทึก' }).then(v => {
      const trimmed = String(v || '').trim()
      if (trimmed && trimmed !== currentLabel) applyChannelRename(value, trimmed)
    })
  }

  App.saveCustomChannel = function() {
    const label = String(document.getElementById('new-channel-label')?.value || '').trim()
    if (!label) { toast('กรุณากรอกชื่อช่องทาง', 'warn'); return }
    S.settings ||= {}
    S.settings.customChannels ||= []
    if (S.settings.customChannels.some(c => c.label === label)) { toast('ช่องทางนี้มีอยู่แล้ว', 'warn'); return }
    const slug = label.toLowerCase().replace(/[^a-z0-9ก-๙]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 28)
    // "A+" and "A-" make the same slug: number the later one.
    const base = 'custom_' + (slug || Date.now())
    let value = base
    for (let n = 2; S.settings.customChannels.some(c => c.value === value); n++) value = `${base}_${n}`
    S.settings.customChannels.push({ value, label })
    persist()
    App.openChannelScreen()
    toast('เพิ่มช่องทางแล้ว', 'success')
  }

  App.deleteCustomChannel = function(value) {
    S.settings ||= {}
    const ch = (S.settings.customChannels || []).find(c => c.value === value)
    if (!ch) return
    App.showConfirm({
      title: `ลบช่องทาง "${ch.label}"`,
      body: 'ช่องทางที่ลบจะหายจากตัวเลือกทั้งหมด',
      confirmLabel: 'ลบ',
      danger: true,
      onConfirm() {
        S.settings.customChannels = S.settings.customChannels.filter(c => c.value !== value)
        if (S.settings.channelLabels) delete S.settings.channelLabels[value]
        persist()
        App.openChannelScreen()
        toast('ลบช่องทางแล้ว', 'success')
      }
    })
  }

  App._setTxRecurringType = function(type) {
    S.tx.recurrenceType = type === 'days' ? 'days' : 'monthly'
    App._initRecurringDefaults?.()
    App._renderAddTxDetail?.()
  }
  App._selectCat = function(id) {
    S.tx.categoryId = id
    const grid = document.getElementById('cat-grid')
    document.querySelectorAll('#cat-grid .cat-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.catid === id))
    grid?.classList.remove('input-error')
    grid?.parentElement?.querySelector('.field-error-msg')?.remove()
    App._refreshAddTx()
  }

  // Wallets the add form can use for a type (the transfer list has its own rule).
  App._addTxWallets = function (type) {
    if (type === 'transfer') return getTransferableWallets()
    const invest = new Set(['gold', 'crypto', 'fcd'])
    return (S.wallets || []).filter(w => !w.archived && !invest.has(w.type) && (BNPL_FEATURE_ENABLED ? (type !== 'income' || w.type !== 'bnpl') : w.type !== 'bnpl'))
  }

  // Category buttons, most used first; the suggested or picked one leads.
  App._catButtonsHtml = function (type) {
    const I = window.MTIcons
    const all = getFrequentCategories(type === 'income' ? 'income' : 'expense')
    const front = S.tx.txSuggestedFields?.categoryId || S.tx.categoryId || ''
    const ordered = front ? [all.find(c => c.id === front), ...all.filter(c => c.id !== front)].filter(Boolean) : all
    return ordered.map(c => `<button type="button" data-catid="${esc(c.id)}" class="cat-btn${S.tx.categoryId === c.id ? ' active' : ''}" aria-pressed="${S.tx.categoryId === c.id}" onclick="App._selectCat(${MTSafeRender.jsArg(c.id)})"><span class="cat-icon">${I.tile(I.iconFor(c, 'other'))}</span><span class="cat-label">${esc(c.label)}</span></button>`).join('')
  }

  App._updateBNPLInstallmentPreview = function() {
    const preview = document.getElementById('tx-bnpl-schedule-preview')
    if (!preview) return
    const installments = Number(S.tx?.bnplInstallments || 0)
    const amount = Number(S.tx?.amount || 0)
    if (!(installments > 1) || !(amount > 0)) {
      preview.textContent = ''
      return
    }
    const perInstallment = Math.round(amount / installments * 100) / 100
    preview.textContent = `งวดละ ≈ ${typeof Calc !== 'undefined' && Calc.fmt ? Calc.fmt(perInstallment) : '฿' + perInstallment.toFixed(2)} · ${installments} งวด`
  }

  // Transfer (spec §4.3, bencho "Asset swap"): one card with จาก / ไป rows,
  // each showing the balance before → after; a round swap button turns 180°
  // and the rows trade places with a spring; tapping a row lists the wallets
  // to pick from right under the card.
  App._transferPairHtml = function(wallets, amount) {
    const I = window.MTIcons
    const byId = id => wallets.find(w => w.id === id)
    const pick = S.tx._transferPick || ''
    const turns = Number(S.tx._transferTurns || 0)
    const fmtBal = n => signedMoneyFmt(Math.round(Number(n || 0) * 100) / 100)
    const slot = (role, id) => {
      const w = byId(id)
      const delta = role === 'from' ? -amount : amount
      const bal = w ? `คงเหลือ ${fmtBal(w.balance)} → ${fmtBal(Number(w.balance || 0) + delta)}` : 'แตะเพื่อเลือกกระเป๋า'
      const label = role === 'from' ? 'จาก' : 'ไป'
      return `<button type="button" class="transfer-slot ${role}${pick === role ? ' is-picking' : ''}" aria-expanded="${pick === role}" aria-label="${label} ${esc(w?.name || 'ยังไม่เลือก')} แตะเพื่อเปลี่ยน" onclick="App._pickTransferSlot('${role}')">
        <span class="transfer-role">${label}</span>
        <span class="cm-dot" style="--wallet-color:${esc(w?.color || 'var(--muted)')}"></span>
        <span class="transfer-main"><span class="transfer-name">${esc(w?.name || 'เลือกกระเป๋า')}</span><span class="transfer-bal">${esc(bal)}</span></span>
        ${I.glyph('chevD', 18)}
      </button>`
    }
    const choices = pick ? (() => {
      const other = pick === 'from' ? S.tx.toWalletId : S.tx.walletId
      const current = pick === 'from' ? S.tx.walletId : S.tx.toWalletId
      const rows = wallets.filter(w => w.id !== other).map(w => `<button type="button" role="radio" class="transfer-choice" aria-checked="${w.id === current}" onclick="App._chooseTransferWallet(${MTSafeRender.jsArg(w.id)})">
          <span class="cm-dot" style="--wallet-color:${esc(w.color || 'var(--muted)')}"></span><span class="transfer-choice-name">${esc(w.name)}</span><span class="transfer-choice-bal">${esc(fmtBal(w.balance))}</span>${w.id === current ? I.glyph('check', 18) : ''}
        </button>`).join('')
      return `<div class="transfer-choices"><div class="cm-caption">${pick === 'from' ? 'โอนจากกระเป๋า' : 'โอนไปกระเป๋า'}</div><div class="cm-card" role="radiogroup" aria-label="${pick === 'from' ? 'โอนจากกระเป๋า' : 'โอนไปกระเป๋า'}">${rows}</div></div>`
    })() : ''
    return `<div class="transfer-pair${S.tx._transferSwapped ? ' swap-in' : ''}" style="--turns:${turns}">
        ${slot('from', S.tx.walletId)}${slot('to', S.tx.toWalletId)}
        <button type="button" class="transfer-swap" aria-label="สลับต้นทางกับปลายทาง" onclick="App._swapTransfer()"${S.tx.toWalletId ? '' : ' disabled'}>${I.glyph('swap', 20)}</button>
      </div>${choices}`
  }
  App._pickTransferSlot = function(role) {
    S.tx._transferPick = S.tx._transferPick === role ? '' : role
    App._refreshAddTx()
  }
  App._chooseTransferWallet = function(id) {
    const role = S.tx._transferPick
    if (role === 'from') S.tx.walletId = id
    else if (role === 'to') S.tx.toWalletId = id
    S.tx._transferPick = ''
    normalizeTransferDraft()
    App._refreshAddTx()
  }
  App._swapTransfer = function() {
    if (!S.tx.walletId || !S.tx.toWalletId) return
    const from = S.tx.walletId
    S.tx.walletId = S.tx.toWalletId
    S.tx.toWalletId = from
    S.tx._transferPick = ''
    S.tx._transferTurns = Number(S.tx._transferTurns || 0) + 1
    S.tx._transferSwapped = true
    App._refreshAddTx()
    S.tx._transferSwapped = false
    // The new rows start where the old ones were, then spring into place.
    const pair = document.querySelector('#add-tx-content .transfer-pair.swap-in')
    if (!pair) return
    void pair.offsetWidth
    requestAnimationFrame(() => pair.classList.remove('swap-in'))
    try { navigator.vibrate?.(8) } catch (_) {}
  }

  App._renderAddTxDetail = function() {
    const type = S.tx.type
    const needsCat = type !== 'transfer'
    const display = Calc.fmtNum(Number(String(S.tx.amount || '0').replace(/,/g, '') || 0))
    const color = typeColor(type)
    const isTransfer = type === 'transfer'

    if (isTransfer) normalizeTransferDraft()
    const transferWallets = getTransferableWallets()
    const hasEnoughForTransfer = !isTransfer || transferWallets.length >= 2

    const pickableWallets = App._addTxWallets(type)
    const walletOptions = pickableWallets.map(w => `<option value="${esc(w.id)}"${S.tx.walletId === w.id ? ' selected' : ''}>${esc(w.name)}</option>`).join('')
    const toWalletOptions = transferWallets.filter(w => w.id !== S.tx.walletId).map(w => `<option value="${esc(w.id)}"${S.tx.toWalletId === w.id ? ' selected' : ''}>${esc(w.name)}</option>`).join('')
    const isExpense = type === 'expense'
    // Calm Minimal (spec §4.3): tiles instead of emoji, ink save; ids and handlers unchanged.
    const CI = window.MTIcons
    const sign = type === 'income' ? '+' : type === 'expense' ? ('\u2212') : ''
    const box = document.getElementById('add-tx-content')
    if (!box) return
    const _scrollEl = box.querySelector('.add-detail-scroll')
    const _savedScroll = _scrollEl ? _scrollEl.scrollTop : 0
    box.innerHTML = `<div class="sheet-header"><h2>${S.txMode === 'edit' ? 'แก้ไขรายละเอียด' : 'รายละเอียดรายการ'}</h2><button type="button" class="btn-icon" onclick="App.closeAddTx()" aria-label="ปิด">${MTIcons.glyph('x', 18)}</button></div>
      <div class="add-detail-shell">
        <div class="add-detail-scroll">
          <div class="amount-summary-card ${type === 'income' ? 'income' : type === 'transfer' ? 'transfer' : 'expense'}" onclick="App._backToAmount()"><div><small><b>${type === 'income' ? 'รายรับ' : type === 'transfer' ? 'โอนเงิน' : 'รายจ่าย'}</b><span> · แตะเพื่อแก้ไข</span></small><strong>${sign}฿${display}</strong></div>${`<span class="amount-summary-edit" aria-hidden="true">${CI.glyph('edit', 20)}</span>`}</div>
          ${needsCat ? `<div class="form-group"><label class="form-label">หมวดหมู่ที่ใช้บ่อย</label><div id="cat-grid" class="cat-strip-calm" role="group" aria-label="หมวดหมู่">${App._catButtonsHtml(type)}</div></div>` : ''}
          ${isExpense ? `<div class="form-group"><label class="form-label">ช่องทางการใช้จ่าย</label><select class="form-input" id="tx-channel" onchange="App._txField('channel',this.value);App._renderAddTxDetail()">${(App.getBenefitChannelOptions?.() || [['','ไม่ระบุ'],['online','ออนไลน์'],['offline','หน้าร้าน / ออฟไลน์']]).map(([value,label]) => `<option value="${esc(value)}"${S.tx.channel === value ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></div>` : ''}
          ${type === 'transfer'
  ? `<div class="form-group transfer-pair-group">
      <label class="form-label">โอนจาก → ไป</label>
      ${App._transferPairHtml(transferWallets, Number(String(S.tx.amount || '0').replace(/,/g, '')) || 0)}
      <select class="form-input" id="tx-wallet" hidden aria-hidden="true" tabindex="-1" onchange="App._txField('walletId',this.value);App._renderAddTxDetail()">${walletOptions}</select>
      <select class="form-input" id="tx-towallet" hidden aria-hidden="true" tabindex="-1" onchange="App._txField('toWalletId',this.value)">
        <option value="">เลือกปลายทาง</option>${toWalletOptions}
      </select>
    </div>`
  : `<div class="form-group"><label class="form-label">บัญชีที่ใช้</label><select class="form-input" id="tx-wallet" onchange="App._txField('walletId',this.value);App._renderAddTxDetail()">${walletOptions}</select></div>
    <div class="form-group">
      <label class="form-label">ร้านค้า / แหล่งที่มา</label>
      <div class="tx-merchant-input-wrap mt-merchant-wrap">
        <input
          class="form-input"
          id="tx-merchant"
          autocomplete="off"
          autocapitalize="none"
          placeholder="เช่น Grab, Netflix, เงินเดือน"
          value="${esc(S.tx.merchant)}"
          oninput="App._txField('merchant', this.value); App._showMerchantDropdown?.(this.value)"
          onfocus="App._showMerchantDropdown?.(this.value)"
          onkeydown="if(event.key==='Enter'){event.preventDefault();App._confirmTypedMerchant?.()}"
          onblur="App._merchantBlurTimer=setTimeout(()=>{if(!App._merchantDropdownInteracting)App._hideMerchantDropdown?.(true)},260)"
        >
        <button type="button" class="tx-merchant-clear" aria-label="ล้างร้านค้า" onclick="App.clearTxMerchant()">×</button>
      </div>
	      ${S.tx.merchantSuggestionNote ? `<div class="form-hint">${esc(S.tx.merchantSuggestionNote)}</div>` : ''}
	    </div>`}
          <div class="form-split-row"><div><label class="form-label">วันที่</label><input class="form-input" type="date" id="tx-date" value="${esc(S.tx.date)}" onchange="App._txField('date',this.value);App._renderAddTxDetail()"></div><div><label class="form-label">หมายเหตุ</label><input class="form-input" id="tx-note" placeholder="เพิ่มเติม..." value="${esc(S.tx.note)}" oninput="App._txField('note',this.value)"></div></div>
          ${(() => {
            if (!isExpense) return ''
            const _selWallet = S.wallets.find(w => w.id === S.tx.walletId)
            if (BNPL_FEATURE_ENABLED && _selWallet?.type === 'bnpl') {
              const _bi = Number(S.tx.bnplInstallments || 0)
              const _amt = Number(S.tx.amount || 0)
              const _schedulePreview = (_bi > 1 && _amt > 0)
                ? `งวดละ ≈ ${typeof Calc !== 'undefined' && Calc.fmt ? Calc.fmt(Math.round(_amt/_bi*100)/100) : '฿'+(_amt/_bi).toFixed(2)} · ${_bi} งวด`
                : ''
              return `<div class="form-group"><label class="form-label">แบ่งชำระ (BNPL)</label>
                <div class="installment-month-grid">
                  ${[0,3,6,12].map(m => `<button type="button" class="${_bi===m?'active':''}" onclick="App._txField('bnplInstallments',${m});App._renderAddTxDetail()">${m===0?'ไม่แบ่ง':m+' งวด'}</button>`).join('')}
                </div>
                <input class="form-input" type="number" min="2" max="600" step="1" inputmode="numeric" value="${_bi > 0 && ![3,6,12].includes(_bi) ? _bi : ''}" placeholder="หรือกรอกจำนวนงวดเอง" oninput="App._txField('bnplInstallments',this.value);App._updateBNPLInstallmentPreview()" style="margin-top:8px">
                <div id="tx-bnpl-schedule-preview" style="font-size:12px;opacity:.65;margin-top:6px">${esc(_schedulePreview)}</div>
              </div>`
            }
            return `<div class="form-group"><label class="form-label">ตัวเลือก</label><div class="tx-flag-grid"><button type="button" class="flag-pill${S.tx.isRecurring ? ' active' : ''}" onclick="App._toggleTxFlag('isRecurring')"${` aria-pressed="${!!S.tx.isRecurring}"`}>${CI.glyph('refresh', 16)} ประจำ</button><button type="button" class="flag-pill installment${S.tx.isInstallment ? ' active' : ''}" onclick="App._toggleTxFlag('isInstallment')"${` aria-pressed="${!!S.tx.isInstallment}"`}>${CI.glyph('cal', 16)} ผ่อนชำระ</button></div></div>${S.tx.isRecurring ? (App._recurringInlineHtml?.() || '') : ''}${S.tx.isInstallment ? `<div class="form-group"><label class="form-label">จำนวนงวด</label><div class="installment-month-grid">${[3,6,10,12].map(m => `<button type="button" class="${String(S.tx.installmentMonths || '') === String(m) ? 'active' : ''}" onclick="App._txField('installmentMonths','${m}');App._renderAddTxDetail()">${m}</button>`).join('')}</div><input class="form-input" type="number" min="2" max="600" step="1" inputmode="numeric" value="${esc(S.tx.installmentMonths || '')}" placeholder="หรือกรอกจำนวนงวดเอง" oninput="App._txField('installmentMonths',this.value)" style="margin-top:8px"></div>` : ''}`
          })()}
          ${(() => {
            try {
              if (type !== 'expense' || !S.tx.walletId) return ''
              const _card = S.wallets.find(w => w.id === S.tx.walletId)
              if (!_card || _card.type !== 'credit') return ''
              const _amt = Number(S.tx.amount || 0); if (!_amt) return ''
              const _today = getTODAY()
              const _draftTx = { id:S.editingTxId || '', type:'expense', amount:_amt, walletId:S.tx.walletId, categoryId:S.tx.categoryId, merchant:S.tx.merchant, note:S.tx.note, date:S.tx.date || _today, benefitDateOverride:S.tx.benefitDateOverride || '', channel:S.tx.channel || '' }
              const _rules = App.getSuggestedBenefitRules?.(_draftTx) || []
              S.tx.rewardRuleIds = Array.isArray(S.tx.rewardRuleIds) ? S.tx.rewardRuleIds : []
              if (S.tx.rewardRulesTouched !== true && App.getOptimalBenefitSelection) {
                const _optimal = App.getOptimalBenefitSelection(_draftTx)
                if (_optimal?.selectedRuleIds?.length) S.tx.rewardRuleIds = [...new Set(_optimal.selectedRuleIds.filter(Boolean))]
              }
              const _disabledRuleIds = new Set(_rules.filter(rule => rule.fullyUsed).map(rule => rule.id))
              if (_disabledRuleIds.size) {
                S.tx.rewardRuleIds = S.tx.rewardRuleIds.filter(id => !_disabledRuleIds.has(id))
              }
              const _estimate = App.calculateSelectedRewardEstimate?.(_draftTx, S.tx.rewardRuleIds) || { cashback:0, points:0, rules:[], warnings:[] }
              S.tx.rewardEstimate = _estimate
              const _selectedRules = _rules.filter(rule => S.tx.rewardRuleIds.includes(rule.id))
              const _selectedNames = _selectedRules.map(rule => rule.name)
              const _normBenefitValue = App._normalizeBenefitCompareValue || ((ruleType, value) => ruleType === 'points' ? Math.floor(Number(value || 0)) : Math.round(Number(value || 0) * 100) / 100)
              const _rows = _rules.map(rule => {
                const _selected = S.tx.rewardRuleIds.includes(rule.id)
                const _disabled = !!rule.fullyUsed
                const _typeText = rule.type === 'cashback' ? 'เงินคืน' : rule.type === 'points' ? 'คะแนน' : rule.type === 'both' ? 'เงินคืน + คะแนน' : 'ส่วนลดทันที'
                const _meta = [_typeText, rule.suggested ? 'แนะนำ' : '', rule.fullyUsedReason || '', rule.trackLocked ? `ยังไม่ถึงยอด` : '', rule.allowStacking ? '' : 'ใช้สิทธิ์ซ้อนกันไม่ได้'].filter(Boolean).join(' · ')
                const _trackHint = rule.trackLocked ? `<span class="list-item-sub" style="color:var(--expense)">สะสมผ่าน${esc(rule.trackChannelLabel)}อีก ${esc(fmt(rule.trackRemaining))} ในรอบนี้เพื่อปลดล็อก</span>` : ''
                const _disabledHint = _disabled ? `<span class="list-item-sub" style="color:var(--muted)">สิทธิ์นี้ครบแล้ว ไม่สามารถเลือกได้</span>` : ''
                const _merchantCashbackRem = rule.merchantCashbackRemaining != null ? _normBenefitValue(rule.type, rule.merchantCashbackRemaining) : null
                const _merchantEligibleRem = rule.merchantEligibleRemaining != null ? _normBenefitValue('', rule.merchantEligibleRemaining) : null
                const _channelCashbackRem = rule.channelCashbackRemaining != null ? _normBenefitValue(rule.type, rule.channelCashbackRemaining) : null
                const _channelEligibleRem = rule.channelEligibleRemaining != null ? _normBenefitValue('', rule.channelEligibleRemaining) : null
                const _merchantHint = rule.merchantCashbackRemaining != null
                  ? (_merchantCashbackRem <= 0
                    ? `<span class="list-item-sub" style="color:var(--expense)">ร้านนี้รับสิทธิ์ครบแล้ว</span>`
                    : `<span class="list-item-sub" style="color:var(--muted)">เหลือในร้านนี้ ${esc(fmt(_merchantCashbackRem))}</span>`)
                  : (rule.merchantEligibleRemaining != null && _merchantEligibleRem <= 0
                    ? `<span class="list-item-sub" style="color:var(--expense)">ยอดร้านนี้เต็มแล้ว</span>`
                    : '')
                const _channelHint = rule.channelCashbackRemaining != null
                  ? (_channelCashbackRem <= 0
                    ? `<span class="list-item-sub" style="color:var(--expense)">ช่องทางนี้ครบแล้ว</span>`
                    : `<span class="list-item-sub" style="color:var(--muted)">เหลือในช่องทางนี้ ${esc(fmt(_channelCashbackRem))}</span>`)
                  : (rule.channelEligibleRemaining != null && _channelEligibleRem <= 0
                    ? `<span class="list-item-sub" style="color:var(--expense)">ยอดช่องทางนี้เต็มแล้ว</span>`
                    : '')
                return `<button type="button" class="reward-rule-result${_selected ? ' selected' : ''}${rule.trackLocked ? ' locked' : ''}${_disabled ? ' disabled' : ''}" ${_disabled ? 'disabled aria-disabled="true"' : `onclick="App._toggleTxRewardRule(${MTSafeRender.jsArg(rule.id)})"`} aria-pressed="${_selected ? 'true' : 'false'}">
                  <span class="csr-main">
                    <span>
                      <span class="list-item-name">${esc(rule.name)}</span>
                      <span class="list-item-sub">${esc(_meta)}</span>
                      ${rule.description ? `<span class="list-item-sub">${esc(rule.description)}</span>` : ''}
                      ${_disabledHint}
                      ${_trackHint}
                      ${_merchantHint}
                      ${_channelHint}
                    </span>
                  </span>
                  <span class="reward-rule-toggle${_selected ? ' on' : ''}" aria-hidden="true"><span class="reward-rule-toggle-knob"></span></span>
                </button>`
              }).join('')
              const _warnings = (_estimate.stackingWarnings || []).map(msg => `<div class="form-hint" style="color:var(--expense)">${esc(msg)}</div>`).join('')
              const _pending = !!_estimate.rewardPending
              const _cashbackShown = _pending ? Number(_estimate.potentialCashback || 0) : Number(_estimate.cashback || 0)
              const _discountShown = _pending ? Number(_estimate.potentialDiscount || 0) : Number(_estimate.discount || 0)
              const _pointsShown = _pending ? Number(_estimate.potentialPoints || 0) : Number(_estimate.points || 0)
              const _rewardTone = _pending ? 'var(--warning,#D97706)' : 'var(--success,#059669)'
              const _capRows = (_estimate.rules || [])
                .filter(row => row.capApplied || row.cycleRewardRemainingBefore != null || row.triggerMode === 'cycle_spend_threshold' || row.merchantCashbackRemainingBefore != null || row.merchantEligibleSpendRemainingBefore != null || row.channelCashbackRemainingBefore != null || row.channelEligibleSpendRemainingBefore != null)
              const _caps = _capRows
                .map(row => {
                  const _text = App.buildBenefitCapAppliedText?.(row) || ''
                  if (!_text) return ''
                  const _prefix = _capRows.length > 1 ? `${esc(String(row.ruleName || '').slice(0, 12))}: ` : ''
                  return `<div class="form-hint">${_prefix}${esc(_text)}</div>`
                })
                .filter(Boolean)
                .join('')
              return `<div class="tx-cc-reward-section">
                <div class="form-label" style="margin-bottom:6px">สิทธิประโยชน์ที่ใช้กับรายการนี้</div>
                ${_rules.length ? `<div class="reward-rule-results">${_rows}</div>` : `<div class="card card-pad" style="margin-top:10px; padding:12px; border-radius:12px !important;"><div class="list-item-name">บัตรนี้ยังไม่มีสิทธิประโยชน์</div><div class="list-item-sub">ไปที่รายละเอียดบัตรเครดิต แล้วกด ตั้งค่า เพื่อเพิ่มสิทธิประโยชน์</div></div>`}
                <div class="card card-pad" style="margin-top:10px; padding:12px; border-radius:12px !important;">
                  <div class="list-item-name">สรุปสิทธิประโยชน์</div>
                  ${_cashbackShown > 0 ? `<div class="list-item-sub" style="color:${_rewardTone}">${_pending ? 'เงินคืนคาดการณ์หลังปลดล็อก' : 'เงินคืนโดยประมาณ'}: ${fmt(_cashbackShown)}</div>` : ''}
                  ${_discountShown > 0 ? `<div class="list-item-sub" style="color:${_rewardTone}">${_pending ? 'ส่วนลดคาดการณ์หลังปลดล็อก' : 'ส่วนลดทันทีโดยประมาณ'}: ${fmt(_discountShown)}</div>` : ''}
                  ${_pointsShown > 0 ? `<div class="list-item-sub" style="color:${_rewardTone}">${_pending ? 'คะแนนคาดการณ์หลังปลดล็อก' : 'คะแนนโดยประมาณ'}: ${esc(App.formatPointsWithEstimatedValue?.(S.tx.walletId, _pointsShown) || `${Number(_pointsShown).toLocaleString('en-US')} คะแนน`)}</div>` : ''}
                  ${_pending ? `<div class="list-item-sub" style="color:var(--warning,#D97706)">ยอดนี้ยังไม่ถือว่าได้รับจริงจนกว่าจะสะสมปลดล็อกครบในรอบนี้</div>` : ''}
                  ${_pending && (_estimate.confidenceReasons || []).length ? `<div class="list-item-sub">${esc(_estimate.confidenceReasons[0])}</div>` : ''}
                  ${_selectedNames.length ? '' : `<div class="list-item-sub">ยังไม่ได้เลือกสิทธิประโยชน์</div>`}
                  ${_caps}
                  ${_warnings}
                </div>
              </div>`
            } catch (err) {
              console.warn('credit-card reward section render failed', err)
              return ''
            }
          })()}
        </div>
        ${`<div class="add-detail-actions add-detail-actions-calm"><button type="button" class="cm-btn ghost" onclick="App._backToAmount()">แก้จำนวน</button><button type="button" class="cm-btn tx-save-btn"${hasEnoughForTransfer ? '' : ' disabled'} onclick="App.saveTx()">${S.txMode === 'edit' ? 'บันทึก' : `บันทึก ${sign}฿${display}`}</button></div>`}
      </div>`
    if (_savedScroll > 0) {
      requestAnimationFrame(() => {
        const _newScrollEl = box.querySelector('.add-detail-scroll')
        if (_newScrollEl) _newScrollEl.scrollTop = _savedScroll
      })
    }
  }

})();

