# UI Redesign Plan — Money Tracker (ครอบคลุมทุกหน้า)

> แผนรีดีไซน์ให้ทุกหน้าเป็นไปตาม [`UI_DESIGN_SPEC.md`](UI_DESIGN_SPEC.md) แบบ **ไม่หลุดแม้แต่หน้าเดียว**
> ใช้เป็น checklist ติดตามงานได้ — ติ๊ก `[x]` เมื่อหน้าใดเสร็จ + ผ่าน QA
> หลักการคุมดีไซน์ทั้งหมดอยู่ใน UI_DESIGN_SPEC.md — เอกสารนี้คือ "ทำหน้าไหน ลำดับใด อย่างไร ไม่ให้ bug"

---

## A. ยุทธศาสตร์: ทำไมต้องเริ่มที่ "Shared Shell"

แอปมี **90+ จุดเข้าหน้าจอ** แต่ทุกหน้าถูกสร้างผ่าน **primitive ร่วมไม่กี่ตัว**:

| Primitive | จำนวนที่เรียกใช้ | สร้างหน้าแบบ |
|---|---|---|
| `openSubScreen()` | ~65 | sub-screen (← header + scroll) |
| `*-overlay` / `openOverlay()` | ~60 / 21 | form & modal overlay |
| `showConfirm()` | ~38 | dialog ยืนยัน |
| `class="overlay"` | ~27 | overlay พื้นหลัง |
| `openDynamicSheet()` | ~5 | bottom sheet |
| route render (`renderDashboard/...`) | 5 | route page |

**กุญแจ:** ถ้ารีดีไซน์ **"เปลือก" (shell) ของ primitive เหล่านี้ครั้งเดียว** หน้าส่วนใหญ่จะเปลี่ยนตามทันทีโดยไม่ต้องแตะทีละหน้า → consistency สูงสุด + งานน้อยสุด + bug น้อยสุด. นี่คือเหตุผลที่ **เฟส 0 = Shared Shell** สำคัญที่สุดและต้องทำก่อน

### 5 Archetypes (เปลือกที่ทุกหน้าใช้)
1. **Route page** — colored header card + white sheet + nav/FAB (5 หน้า)
2. **Sub-screen** — `.sub-header` (← / title / action) + `.sub-scroll` (เปิดด้วย `openSubScreen`)
3. **Sheet** — bottom sheet (เปิดด้วย `openDynamicSheet` / overlay) + ปุ่ม primary ดำล่างสุด
4. **Form overlay** — `*-overlay` + `.form-group`/`.form-input` + header save
5. **Dialog** — `showConfirm` / `*Actions` / `*Dialog` (กล่องกลางจอ)

> รีดีไซน์ archetype 2–5 = แก้ CSS ของ `.sub-header`, `.sub-scroll`, `.overlay`, `.form-*`, dialog wrapper + เทมเพลตใน `openSubScreen/openOverlay/openDynamicSheet/showConfirm`. หน้าที่เรียกใช้ไม่ต้องแก้ markup เลย (ยกเว้นเนื้อหาเฉพาะหน้า)

---

## B. ลำดับการทำ (Roadmap) — เริ่มจากตรงนี้

> **สถานะ Phase 0 — ✅ landed (2026-06-10), gate OFF ใน production**
> - Feature flag `.ui-v2` (gate-then-flip): `applyTheme()` toggle จาก `S.settings.uiV2` · dev `App.setUIV2(true)` หรือ `?uiv2=1`
> - Icon font: Tabler subset 95 glyphs, self-host `assets/fonts/tabler-icons-subset.woff2` (17.7KB), cache ใน SW
> - Component library `ui_v2.css` (ทุก rule scope ใต้ `.ui-v2`, ใช้ prefix `v2-`): header/bento/ai-bar/list-card/seg-pill/quick-action/group/badge/progress/btn-dark + dot สีผู้ใช้ + hideMoney blur + income-header contrast fix (#15803D)
> - QA harness: `ui_v2_preview.html` (gallery, toggle dark/ui-v2/hide-money) — verify แล้ว light+dark, 81 tests เขียว, flag OFF = production ไม่เปลี่ยน, ไม่มี console error
> - **ยังเหลือ (ทยอยทำตอน build route pages):** theme-color ต่อหน้า, restyle เปลือก sheet/dialog/form เต็มตัว (ตอนนี้ทำ sub-header), chart tokens, multi-currency, state matrix เต็ม → ดู §H2
> - Versions bumped: `APP_VERSION` + `app_v2.js?v` + `ui_v2.css?v` = `2026.06.10-uiv2-r86`



| เฟส | ขอบเขต | ความเสี่ยง | ผลลัพธ์ |
|---|---|---|---|
| **0. Shared Shell + tokens** | สร้าง class กลาง §3 ของ spec + รีดีไซน์เปลือก 5 archetypes | ⚠️ กลาง (กระทบทุกหน้า — ต้องเทสต์รวม) | ทุกหน้าได้ลุคใหม่ฐาน |
| **1. Route pages (5)** | dashboard → wallets → more → transactions → reports | 🟢 ต่ำ | หน้าหลักที่ผู้ใช้เห็นบ่อยสุด |
| **2. Core flows** | add-tx sheet, tx detail, wallet detail, CC detail, CC pay | 🟡 กลาง (แตะ logic) | flow ใช้งานหลัก |
| **3. CC benefits cluster** | privileges, reward, benefit rules, credit limit groups | 🟡 กลาง | ฟีเจอร์เด่นของแอป |
| **4. Insight/Coaching cluster** | reports coach, coaching hub, ask-my-money, summaries, AI | 🟢 ต่ำ | |
| **5. Feature clusters** | goals, budget, recurring, upcoming, installments, loans, split, crypto | 🟢 ต่ำ (ใช้ shell แล้ว) | |
| **6. Forms & Dialogs (batch)** | ทุก `*Form` + `*Dialog` + `*Actions` | 🟢 ต่ำ (shell คุมแล้ว) | เก็บรายละเอียด |
| **7. Standalone/full-screen** | onboarding, app-lock (PIN), privacy.html, rescue.html, demo | 🟡 กลาง (นอก app shell) | ปิดงาน |

**เริ่มที่:** เฟส 0 → แล้ว **Dashboard (Home)** เป็นหน้าแรกของเฟส 1 (เห็นผลชัด + เป็น template ให้หน้าอื่น)

---

## C. Inventory ครบทุกหน้า + Checklist

> จัดกลุ่มตาม cluster. คอลัมน์ Archetype = เปลือกที่ใช้ (R=route, S=sub-screen, Sh=sheet, F=form, D=dialog, X=standalone)
> ทุกบรรทัด = 1 หน้าจอจริง. **ห้ามข้าม**

### C1. Route Pages — เฟส 1
- [x] `dashboard` — Home (R) · `renderDashboard` — **Calm Minimal (r177, เฟส D1):** ใต้ flag `renderDashboardCalm` ตาม spec §4.1: ทักทาย + วันที่ + ปุ่มถามเรื่องเงิน/แจ้งเตือน (glyph) · เดือนเป็น segmented เลื่อนได้ · สินทรัพย์สุทธิ 40px + ปุ่มตา + เงินพร้อมใช้ · การ์ดรายรับ/รายจ่าย + เทียบเดือนก่อน · **ต้องจัดการ** รวมบัตรใกล้ครบกำหนด (ชำระ), รายการประจำ (บันทึก) และบิลที่จะถึง (จ่ายแล้ว) ในการ์ดเดียว ทุกแถวรูปแบบเดียวกัน: badge สถานะ · ประเภท, ยอด, ปุ่มเดียวชิดขวา (แตะแถวรายการประจำเปิดเมนู ข้ามรอบนี้/เลื่อน +7 วัน/หยุดชั่วคราว, r178) · ภาพรวม (สุขภาพการเงิน/หนี้สิน/บิลค้างจ่าย + เงินสด/ลงทุน/Crypto) · วันนี้ต้องรู้ (insight ≤ 2 ใบ ปิด/ทำ/เลื่อนเตือนได้) · สิทธิ์ใกล้หมดอายุ · สรุปเดือน · งบประมาณ 3 หมวดที่ใช้มากสุด (meter + chip ต่อวัน) · รายการล่าสุดจัดกลุ่มตามวันด้วยแถว `_txRow` · Header B แสดงสินทรัพย์สุทธิ · hook เดิม (dedup, daily chip, digit roll, onboarding, privileges, insights, upcoming bills) ยึด `.home-calm-top`/`.home-overview` และคลาสเดิม · ไม่มีอีโมจิ · aurora/particles ของการ์ดเก่าไม่แสดงใต้ flag · เดิม: ✅ landed r87. Restructure ตาม mockup โดย **ไม่แตะ logic**: CSS reorder (`order`) + reskin `.mt-net-card` เป็น hero airy + **inject AI bar + quick actions (additive)**. คงทุกฟีเจอร์ (health ring, metrics→bento, alerts, month nav→seg-pill). Verify light+dark + flag-off = เดิมเป๊ะ + 81 tests เขียว
- [x] `transactions` — เมนูรายการ (R) · `renderTransactions`, `renderTransactionsList` — **Calm Minimal (r173, เฟส C1):** ใต้ flag หัว "รายการ" + ปุ่มตัวกรอง (badge จำนวน) + ช่องค้นหา (id/handler เดิม ไม่เสีย focus) · รายรับ/รายจ่าย · กราฟรายจ่าย 14 วัน (วันนี้สีแดง, ไม่นับรายการตามแผน) · เดือนเป็น segmented เลื่อนได้ · ทั้งหมด/รายรับ/รายจ่าย (โอน/ชำระบัตรอยู่ในแผงตัวกรอง) · กลุ่มตามวัน label + ยอดรวม · **แถวรายการ `_txRow` แบบ Calm ใช้ทุกหน้า:** tile MTIcons, ชื่อ, บรรทัดย่อยเดียว (ไม่มีอีโมจิ), ยอด +฿ เขียว / −฿ แดง / โอน-ซื้อขายทองสีปกติ, badge ตามแผน, ปุ่มลบปัดซ้ายเป็น glyph · เดิม: ✅ landed r89. CSS-only: chips→seg-pill, `.tx-summary-card`→bento, `.tx-group-card`→list card, `.tx-row` icon chip (shared). Verify light+dark
- [x] `wallets` — กระเป๋าเงิน (R) · `renderWallets` — **Calm Minimal (r167, เฟส B1):** `App._renderWalletsCalm` ใต้ flag: ชื่อใหญ่ + ปุ่มอัปเดตราคา/จัดเรียง/เพิ่ม · มูลค่าสุทธิ + แท่งสัดส่วนตามจุดสีกระเป๋า + หนี้สิน · segmented ทั้งหมด/บัญชี/บัตร/ลงทุน · กลุ่ม + wallet row (tile + จุดสี, ยอด, "ใช้ได้"/วงเงินเหลือ/หน่วยลงทุน) · Header B แสดงมูลค่าสุทธิ · โหมดจัดเรียงใช้ที่จับลากเดิม · ซ่อน page-header เก่า (gradient + tab emoji) · เดิม: landed r88. **CSS-only reskin (ไม่แตะ JS)**: `.page-header` (h1+summary+tabs) → brand header น้ำเงิน, `.wallet-summary-card` → bento, `.wallet-tab` → seg-pill, `.wallet-card` gradient คงเดิม. Verify light+dark (header น้ำเงินทั้ง 2 โหมด ผ่าน !important override `.page-header{bg:var(--bg)!important}` ใน dark). flag-off = เดิมรับประกัน (ไม่มี JS เปลี่ยน)
- [x] `reports` — รายงาน 7 มุมมอง (R) · `renderReports`, `setRptView` — **Calm Minimal (r179, เฟส D2):** ใต้ flag `renderReportsCalm` ตาม spec §4.7: ชื่อใหญ่ "รายงาน" + เดือนเป็น segmented เลื่อนได้ (36 เดือน ไม่แสดงในสินทรัพย์/บัตร ซึ่งเป็นยอดปัจจุบัน) + มุมมองเป็น segmented เลื่อนได้ · ทุกมุมมอง **กราฟ → ตัวเลขสรุป (md) → รายการแยก**: สินทรัพย์ (เส้นมูลค่าสุทธิ + ช่วง 1 เดือน–ทั้งหมด, รวมมุมมองความมั่งคั่งเดิมไว้ที่นี่) · ใช้จ่าย (แท่ง 6 เดือน ไฮไลต์เดือนที่เลือก + หมวด/ร้านค้า/คาดการณ์) · รายรับ (donut แหล่งรายได้) · กระแสเงินสด (แท่งคู่เข้า/ออก) · บัตร/หนี้ (เส้นหนี้รวม 6 เดือนจาก snapshot, แตะแถวเปิดบัตร) · งบประมาณ (เส้นใช้จ่ายสะสมเทียบเส้นประงบตามวัน) · AI Coach เป็นแถบ tile ไม่มีอีโมจิ · Header B แสดงตัวเลขหลักของมุมมอง · ซ่อน page-header เก่า · hook เดิมยังทำงาน (insights, forecast ไม่ซ้ำ, onboarding hint อยู่ใต้หัว, แอนิเมชันแท่งไม่แตะ icon tile) · **r180 (เฟส D3):** แนวโน้ม = แท่งสองทางต่อหมวดเทียบเดือนก่อน (ขวา = ใช้มากขึ้น, 6 หมวดที่เปลี่ยนมากสุด) → กระแสเงินสด 6 เดือน + เดือนที่ดีที่สุด → สรุปรายเดือนล่าสุดก่อน · ปฏิทิน = heatmap สีเทากลาง 6 ระดับ (วันนี้ขอบสีหลัก, แตะวันเปิด day sheet) → รายจ่ายเดือน/เฉลี่ยต่อวัน/วันที่ใช้มากสุด → 5 วันที่ใช้มากที่สุด · AI Coach sheet เป็น Calm (การ์ดหลัก + tile, คำแนะนำอื่นใช้การ์ด insight เดียวกับหน้าหลัก `insightCardCalmHtml`) · ไม่มีอีโมจิ · เดิม: ✅ landed r89. CSS-only: view/month chips→seg-pill, `#reports-content .card`→radius 16, `.report-category-title`→v2. AI Coach card เดิมเข้าธีมพอดี. Verify light+dark
- [x] `more` — เพิ่มเติม/ตั้งค่า (R) · `renderMore` — ✅ landed r89. CSS-only: `.more-tab-btn`→seg-pill, `.sec-title`→v2 label, `.card.card-pad`→group card, `.settings-row`→row + `.s-icon`→icon chip + `.s-arrow`→chevron. Verify light+dark
  - **Calm Minimal (r162):** ใต้ flag `renderMore` เรียก `App._renderMoreCalm` (markup `cm-*` + `MTIcons` ไม่มี emoji) — คงทุกรายการเดิม ยกเว้นตัวเลือกสีหลัก (spec §4.10) · CSS-only reskin เดิมของหน้านี้ถูกถอดออก · hooks (ค้นหา, แท็บ, ภาพรวมการเงิน, การแจ้งเตือน, onboarding hint, Shortcut, demo) รองรับทั้ง markup เดิมและใหม่ · ข้อความใหญ่: ค่าด้านขวาย้ายลงใต้ชื่อ (container query) 
  - **รูปลักษณ์ (r163):** แถว `รูปลักษณ์` แทน toggle โหมดมืด → `App.openAppearanceScreen` (การ์ดตัวอย่าง สว่าง / มืด / ตามระบบ) · `S.settings.themeMode` (`light`/`dark`/`system`) ข้อมูลเก่าที่มีแค่ `darkMode` ยังได้ธีมเดิม · `ตามระบบ` อ่าน `prefers-color-scheme` และเปลี่ยนตามเครื่องทันที · `setThemeMode` เก็บ `darkMode` ให้ตรงกับที่เห็นบนจอ (สำหรับหน้าแบบเดิมและเวอร์ชันเก่า) · `meta theme-color` ใช้ `--bg` เมื่อเปิด flag

### C2. Transaction Flow — เฟส 2
> **สถานะเฟส 2 (r90):** core flows เดิม **ใกล้ v2 อยู่แล้ว** (type-tabs สี semantic, amount เลขใหญ่, gradient cards, rounded tiles). ใส่ CSS polish แบบ gated (radius, reward-tile→purple bento, sub-screen card). **CSS-only → flag-off ปลอดภัย, ไม่มี error.** ⚠️ QA: sheets/sub-screens render ผ่าน positioned container — transplant ดูภาพไม่ได้ จึง verify ด้วย computed-style (reward-tile bg=#F5F3FF ✓) แทน. **ยืนยันภาพจริงควรทำในแอป (หลัง login)**
- [x] เพิ่มรายการ (Sh) · `openAddTx`, `_renderAddTxDetail`, `_setTxType` — **Calm Minimal (r175):** ใต้ flag ประเภทเป็น segmented (รายจ่าย/รายรับ/โอน) · ยอด 50px เครื่องหมาย `−` · แป้นตัวเลข + ปุ่ม ⌫ เป็นไอคอนเส้น · ปุ่มถัดไป/บันทึกเป็น ink (ว่าง = เทา) · หมวดเป็นแถบเลื่อน tile 52px (`.cat-label` ให้ hook จัด "อื่น" ไว้ท้าย) · ไม่มี emoji ในรายการบัญชี/ตัวเลือก/สรุปยอด · logic เครื่องคิดเลข, reward preview และ hook ทั้งหมดไม่แตะ
- [x] แก้ไขรายการ (Sh) · `openEditTx` — ใช้ชีต Calm เดียวกับเพิ่มรายการ (r175) เปิดที่ขั้นรายละเอียด
- [x] ทำซ้ำรายการ (Sh) · `openDuplicateTx` — ใช้ชีต Calm เดียวกับเพิ่มรายการ (r175) เปิดที่ขั้นจำนวนเงิน
- [x] รายละเอียดรายการ (S) · `openTxDetailSub`, `openTxDetail`, `openTxDetailFromRuleTransactions` — **Calm Minimal (r174):** ใต้ flag hero เป็น tile 2.5D + ชื่อ + ยอด `−฿`/`+฿` ตามสี + badge (ตามแผน/ประจำ/ผ่อน/หาร) · 3 การ์ดข้อมูลเดิมไม่มี emoji · ปุ่ม: แก้ไข (ink) แล้วแถว ทำซ้ำ / ลบ (danger-soft) · ยืนยันลบเป็นการ์ด `--expense-soft` · sub-screen ใช้ลุคเดียวกัน handler เดิมทั้งหมด
- [x] รายการของวัน (Sh) · `openDaySheet` — **Calm Minimal (r176):** ใต้ flag แถบ stat รายจ่าย `−฿`/รายรับ `+฿` + list card ใช้แถว Calm (C1) · swipe/แตะแถวเหมือนเดิม
- [x] บันทึกเร็ว / Quick Capture (Sh) · `openQuickCapture` — ไม่มีแล้ว: ถอด UI ออกก่อนหน้านี้ (test กันไว้) เหลือแค่ parser `quick_capture.js` ที่ Shortcut ใช้
- [x] ชำระบัตรเครดิต (Sh) · `openCCPay`, `saveCCPay`, `toggleCCPayDiscount` — **Calm Minimal (r176):** ใต้ flag hero ชื่อบัตร + ยอดค้าง (ไม่มี emoji) · รายการกระเป๋าไม่มี emoji · ปุ่มล้างเป็นไอคอนเส้น · ส่วนลดใช้ tile `tag` · สรุปการชำระเป็นการ์ด `--elevated` · id/handler เดิมทั้งหมด

### C3. Wallets — เฟส 1–2
- [x] รายละเอียดกระเป๋า (S) · `openWalletDetail`, range chips — **Calm Minimal (r168, เฟส B2):** ใต้ flag หัว ← ชื่อ (ไม่มีอีโมจิ) แก้ไข · tile + จุดสี, ยอดคงเหลือ/มูลค่าตามราคารับซื้อ, จำนวน + ราคา/หน่วย (ลงทุน), กันไว้จ่าย/ใช้ได้จริง · ประวัติ + chips ช่วงเวลาในการ์ด · แถวรายการยังเป็นของเดิม รอเฟส C · ปุ่มซื้อ/ขายทองอยู่ใน B3
- [x] ซื้อ/ขายทอง + FCD (Sh) · `openInvestTrade`, `saveInvestTrade` — **Calm Minimal (r169, เฟส B3):** ปุ่มซื้อ/ขายในหน้ารายละเอียด (ใต้ flag) + การ์ดราคาทอง รับซื้อ/ขายออก · sheet: จำนวน, ราคา/หน่วย (ดึงจากราคาตลาด), ยอดเงิน (คำนวณให้จนกว่าจะแก้เอง), กระเป๋าเงินสด, วันที่, โน้ต · ขายเกินที่ถือ = error ใต้ช่อง · สร้าง `investment_buy/sell` ที่ ledger คิดอยู่แล้ว · แก้/ทำซ้ำรายการเปิด sheet เดียวกัน · โน้ตอัตโนมัติสร้างใหม่เมื่อแก้
- [x] ฟอร์มกระเป๋า/เพิ่ม-แก้ (F) · `openWalletForm`, `_syncWalletFormSections`, `saveWallet` — **Calm Minimal (r171, เฟส B5):** ใต้ flag เปลี่ยนแค่หน้าตา id/handler เดิมทั้งหมด · section เป็น cm-card · ตารางประเภทใช้ไอคอน MTIcons (3+3 บน iPhone 16 Pro Max) + aria-pressed · ประเภทวงเงิน/วิธีคำนวณวันชำระเป็น segmented · ตัด 💡/📅 · ปุ่มลบเป็น danger-soft
- [x] รายละเอียดบัตรเครดิต (S) · `openCCDetail` (+ statement/cycle) — **Calm Minimal (r170, เฟส B4):** ใต้ flag การ์ด `--card-ink`: ครบกำหนด + badge (อีก N วัน / ครบกำหนดวันนี้ / เลยกำหนด N วัน / ชำระครบแล้ว) + ยอดใบแจ้งยอด + แถบ 7 วัน + ปุ่มชำระบัตร · ใช้วงเงิน (meter + ใช้ไป/คงเหลือ + ผ่อนกันวงเงิน) · pager/สรุปรอบ/สิทธิประโยชน์เดิมอยู่ใน swipe zone (ปรับสี reward เป็น token, ไม่มี ⭐) · ผ่อนชำระ + รายการล่าสุดในการ์ด
- [x] ซ่อมยอดคงเหลือ (S) · `openBalanceRepairScreen` — **Calm Minimal (r172, เฟส B6):** ใต้ flag การ์ดสรุป (ยอดทุกกระเป๋าตรงกัน / N กระเป๋ายอดไม่ตรง) · แถว tile + เก็บไว้/คำนวณ + badge ตรง/ต่าง + ปุ่มแก้ไข · กระเป๋าที่ไม่ตรงขึ้นก่อน · แก้ทั้งหมด / รีเซ็ต Baseline ด้านล่าง

### C4. CC Benefits / Rewards / Privileges — เฟส 3
> **สถานะเฟส 3 (r91):** CSS-only reskin ของ cluster (sub-screens). ครอบ **shared shell** (`.sub-scroll .sec-title`→v2 label, `.sub-scroll .chips .chip`→seg-pill) + **bespoke** (`.privilege-card`/`-icon`→purple icon chip, `.privilege-summary-card`, `.ccbr-*` rule form chips/type-grid, reward tiles→purple). Verify computed: `.privilege-card-icon` bg=#F5F3FF ✓, chips pill ✓. ⚠️ overlay sub-screens (`#sub-screen` absolute) transplant ดูภาพไม่ได้ → **ยืนยันภาพจริงบน live deploy** (`?uiv2=1`). flag-off ปลอดภัย (CSS-only)
- [x] สิทธิประโยชน์บัตร (S) · `openCCBenefitScreen` — **Calm Minimal (r193, เฟส F4a):** ใต้ flag แถวบัตร (ชื่อ + รอบบัญชี) → sheet รอบบัญชี (ช่อง `ccb-*` เดิม ใช้ร่วมกับ accordion เดิมผ่าน `ccCycleInfo`, บันทึกด้วย `saveCCBenefit`) · แถวกฎเดียวกันทุกกฎ: tile ตามชนิด · ชื่อ · อัตรา + เงื่อนไข (ชื่อหมวดแทน id) · ได้รอบนี้ / meter เพดานต่อรอบ · ป้าย ปิดอยู่ / สิทธิ์พื้นฐาน / ใช้อีก ฿x จึงได้สิทธิ์ · switch เป็น action เดียว · แตะแถว → เมนูกฎ (แก้ไข · คัดลอกไปบัตรอื่น · ดูรายการที่เข้าเงื่อนไข · ดูเพดานรายร้าน/ช่องทาง เมื่อมี · ปิด/เปิดกฎ · ลบ) · ไม่มีอีโมจิ
- [x] ภาพรวมสิทธิประโยชน์ (S) · `openCCBenefitOverviewScreen` — **Calm Minimal (r194, เฟส F4b):** ใต้ flag ปุ่มเลื่อนเดือน (ไม่ไปเดือนอนาคต) · segmented ติดตามได้/ทั้งหมด · 3 ตัวเลขกรอง ใช้ได้/ยังไม่ปลด/เต็มแล้ว (แตะซ้ำ = ทั้งหมด) · หัวข้อชื่อบัตร → หน้ากฎของบัตร (กลับมาภาพรวม) · แถวกฎ: tile · ชื่อ · เหลือ ฿x / ใช้อีก ฿x จึงได้สิทธิ์ / นับยอดได้อีก / ไม่จำกัดเพดาน · meter · ยอดที่ได้รอบนี้ทางขวา · แตะแถว → เมนู (ดูรายการ · เพดานรายร้าน/ช่องทาง · แก้ไข · ปิด/เปิด · กฎทั้งหมดของบัตร) ทุกทางกลับมาเดือนเดิม · empty state บอกทางไปต่อ
- [x] ฟอร์มกฎสิทธิประโยชน์ (F) · `openCCBenefitRuleForm` — Calm (r193): คง wizard 3 ขั้น (ชนิด/อัตรา · ช่วงเวลา+เงื่อนไข · เพดาน+ปลดล็อก) เพราะ mock หน้าเดียวไม่มีช่วงเวลา เพดานรายร้าน/ช่องทาง และยอดสะสมปลดล็อก · ใต้ flag ชนิดรางวัลใช้ tile 2.5D แทนอีโมจิ ปุ่มไม่มีลูกศร
- [x] คัดลอกกฎ (D) · `openCCBenefitRuleCopyDialog` — Calm (r193): ไม่มีบัตรอื่น → dialog "ต้องมีบัตรอีกใบก่อนคัดลอก" + ปุ่มเพิ่มบัตรเครดิต (เปิดฟอร์มกระเป๋าเลือกบัตรเครดิตไว้) · มีบัตร → sheet เลือกบัตร (checkbox `.ccbr-copy-target` เดิม) · ปิดผ่าน `closeDynamicSheet`
- [x] นำเข้ากฎ (D) · `openCCBenefitImportDialog` — Calm (r194): คงการวิเคราะห์จากลิงก์ (mock เป็นวาง JSON แต่แอปจริงอ่านหน้าเว็บ) ใน sheet กลาง · สถานะกำลังวิเคราะห์/ไม่สำเร็จเป็น empty state · แถวกฎ: checkbox · ชื่อ · อัตรา + เงื่อนไข · ป้าย "มีอยู่แล้ว · จะอัปเดต" (คีย์เดียวกับตอนบันทึก) / "ควรตรวจ · มั่นใจ N%" · ปุ่มแก้ไข 1 ปุ่ม · "นำเข้า N กฎ" + ตั้งกฎเอง · ปิด/เปิดซ้ำผ่าน overlay stack (`closeDynamicSheet`) ทั้ง flag on/off
- [x] เพดานสิทธิประโยชน์ (Sh) · `openBenefitCapBreakdownSheet` — Calm (r194): รอบ · ยอดที่ได้รอบนี้ (hero) · จากเพดาน/เหลือ + meter · ป้ายคาดการณ์เมื่อยังไม่ปลดสิทธิ์ · แถวรายร้าน/ช่องทาง (tile · เหลือ ฿x หรือครบแล้ว · meter · ใช้/เพดานทางขวา) · ปุ่ม "ดูรายการที่นับ" เปิด sheet รายการตามกฎ
- [x] กลุ่มวงเงินเครดิต (S) · `openCreditLimitGroupScreen` — Calm (r194): การ์ดกลุ่ม (ชื่อ + ปุ่มแก้ไข · คงเหลือ hero · meter ink/amber>80%/แดง≥100% · ใช้ไปจากวงเงินรวม) + แถวบัตรในกลุ่ม (สัดส่วนของวงเงินรวม · ยอดใช้ · แตะ → รายละเอียดบัตร) · empty state + สร้างกลุ่ม
- [x] ฟอร์มกลุ่มวงเงิน (F) · `openCreditLimitGroupForm` — Calm (r194): ชื่อ · ผู้ออกบัตร · วงเงินรวม (บาท) · **chip บัตรในกลุ่ม (ใหม่)** กดเลือก = `creditLimitMode:'shared'` + `creditLimitGroupId`, เอาออก = กลับเป็นวงเงินเฉพาะบัตร · ลบกลุ่ม
- [x] บัญชีคะแนน/Reward ledger (S) · `openRewardLedgerScreen` — Calm (r194): segmented บัญชีคะแนน/สิทธิ์รอรับ/ประวัติ · การ์ดบัญชี (tile · ยอดคะแนน · N คะแนน = ฿x · มูลค่าประมาณ · บัตรที่ผูก) แตะ → ฟอร์ม · ล่าสุด 5 รายการ · **บันทึกการแลกคะแนน (ใหม่ — `points_redeemed`, ห้ามเกินยอด)** · รอรับ: แถวบัตร + ปุ่มบันทึกยอด/ดูยอด · ประวัติ: chip กรองบัตร (เลือก "ทุกบัตร" ได้จริง) + จัดกลุ่มตามเดือน เรียงวันที่ล่าสุดก่อน · ไม่มีอีโมจิ
- [x] ฟอร์มบัญชีคะแนน (F) · `openRewardAccountForm` — Calm (r194): ชื่อ · ผู้ออกบัตร · **chip ผูกกับบัตร (ใหม่ — ตั้ง `rewardAccountId`)** · ทุก ๆ N คะแนน มีมูลค่า ฿x · คะแนนตั้งต้น · ปรับคะแนน + เหตุผล (แก้ไข) · ลบ
- [x] รายการตามกฎ (Sh) · `openRuleTransactionsSheet` — Calm (r193): สถานะเปิดไม่สำเร็จไม่แสดง stack trace แล้ว → tile เตือน + "คัดลอกรายละเอียด" (`_lastRuleTransactionsDebug`) + "ลองใหม่" · เนื้อ sheet ใช้ shell A2 (ไม่มีอีโมจิ)
- [x] หน้าสิทธิพิเศษ (S) · `openPrivilegesScreen` — **Calm Minimal (r195, เฟส F4c):** ใต้ flag ช่องค้นหา (พิมพ์แล้วเปลี่ยนเฉพาะรายการ คง focus) · segmented ใช้ได้/ใกล้หมดอายุ/ใช้แล้ว/หมดอายุ/ทั้งหมด พร้อมจำนวน · ประหยัดแล้ว/อาจประหยัดได้ · แถว tile 2.5D · ชื่อ · โค้ดหรือ platform + จำนวน + วันหมดอายุ · ป้าย หมดพรุ่งนี้/อีก N วัน/หมดอายุวันนี้/หมดอายุแล้ว/ใช้แล้ว · ปุ่ม "ใช้แล้ว" ปุ่มเดียว (เฉพาะที่ยังใช้ได้) · แตะแถว → รายละเอียด · หลังบันทึก/แก้ ตัวเลขสรุปอัปเดตด้วย (เดิมอัปเดตแค่รายการ) · empty state 3 แบบ
- [x] รายละเอียดสิทธิพิเศษ (S) · `openPrivilegeDetail` — Calm (r195): sheet กลาง (ปิดผ่าน overlay stack) · tile + ชื่อ + ป้าย · กล่องโค้ดตัว mono + คัดลอก ต่อโค้ด · ประเภท/Platform/ของฟรี/หมดอายุ/ใช้ล่าสุด/มูลค่า/ประหยัดแล้ว · โน้ต · ปุ่มหลัก ทำเครื่องหมายว่าใช้แล้ว (หรือ ใช้ซ้ำเป็นสิทธิ์ใหม่) · "…" → เมนู
- [x] ฟอร์มสิทธิพิเศษ (F) · `openPrivilegeForm` — Calm (r195): segmented ชนิด (โค้ดส่วนลด/Voucher/ฟรีสินค้า) · ชื่อ · Platform · โค้ดหลายช่อง (ลบด้วย ×, + เพิ่มโค้ด) · ของฟรี · หมดอายุ + มูลค่า (บาท) · จำนวนสิทธิ์ · โน้ต · ลบ — ใช้ draft/handler เดิมทั้งหมด
- [x] เมนูจัดการสิทธิพิเศษ (D) · `openPrivilegeActions` — Calm (r195): `App.openActionSheet` คัดลอกโค้ด · ทำเครื่องหมายว่าใช้แล้ว · แก้ไข · ทำสำเนา · เปิดลิงก์ในโน้ต (เมื่อมี) · เก็บถาวร (ยังใช้ได้) · ลบสิทธิ์ (มี undo) · ทางที่ไปหน้าอื่นปิด sheet รายละเอียดก่อน
- [x] ทำเครื่องหมายใช้แล้ว (D) · `openPrivilegeUsedDialog` — Calm (r195): sheet "ใช้สิทธิ์นี้แล้ว" (จำนวนเมื่อมีหลายสิทธิ์ · ประหยัดได้ บาท · วันที่) ช่อง id เดิมให้ `confirmPrivilegeUsed` · ปิดผ่าน `closeDynamicSheet` ทั้ง flag on/off (ไม่ใช่ใช้ showConfirm เพราะ input ใน body ถูกลบก่อน onConfirm)
- [x] เปิดลิงก์โน้ตสิทธิพิเศษ (D) · `openPrivilegeNoteUrl` — Calm (r195): ลิงก์ในโน้ตแสดงแค่โดเมน + glyph เปิดนอกแอป ยังเปิดผ่าน `openPrivilegeNoteUrl` (http/https เท่านั้น, opener = null)

### C5. Insight / Coaching / AI — เฟส 4
- [x] AI Coach รายงาน (S/Sh) · `openReportsCoach` — Calm sheet ใต้ flag (r180, เฟส D3)
- [x] ศูนย์โค้ชชิ่ง (S) · `openCoachingHub` — **Calm Minimal (r202, เฟส F7a):** โปรไฟล์ (เป้าหลักเป็น select · สไตล์คำแนะนำเป็น segmented) + บันทึก · เครื่องมือ (ภาพรวม / รีวิวรายเดือน / ความจำ / บันทึกการกระทำ) · การกระทำล่าสุด แถวละปุ่มเดียว "ย้อนกลับ" ผ่าน dialog ยืนยัน แล้วกลับมาที่หน้าเดิม
- [x] รีวิวรายเดือน (S) · `openMonthlyReview` — Calm (r202): cm-month-step (ปุ่มถัดไปปิดที่เดือนปัจจุบัน) · hero อัตราออม + เกรด (ไม่มี emoji) · ไฮไลต์ · "ลองทำเดือนนี้" → งบประมาณ · หมวดรายจ่ายสูงสุด · งบประมาณพร้อม meter · เป้าหมายการออม · empty state
- [x] สรุปการเงิน (S) · `openFinanceSummary` — Calm (r202): hero เงินสิ้นเดือน (คาดการณ์) + ป้ายระดับ · สุขภาพการเงิน / งบคงเหลือ · สิ่งที่ควรดูวันนี้ (แถวละปุ่มเดียวไปหน้าที่เกี่ยว) · แนะนำวันนี้ (แตะ → เมนู feedback) · รีวิว 7 วัน · เช็กก่อนปิดเดือน · "ทำไมถึงแนะนำ" เป็น details
- [x] ความจำการเงิน (S) · `openFinancialMemory` — Calm (r202): แถวละ toggle เดียว (ไม่นับเป็นค่าปกติ) แตะแถว → เมนู แก้ไข / ลบ (ยืนยัน) · ฟอร์มเป็น sheet ใช้ ids เดิม + รองรับแก้ไข (คงเดือนเดิม) · ล้างความจำทั้งหมด · แก้บั๊กเดิม: จำนวนเงินที่มี comma อ่านผิด, บันทึก/ลบไม่ persist (`App.saveAll` ไม่มีอยู่จริง), toast ไม่แสดง (`App.toast` ไม่มีอยู่จริง), ลบแล้ว rebuild ผิดเดือน
- [x] เหตุผล feedback (D) · `openRecommendationFeedbackReason` — Calm (r202): dialog chip เหตุผล + โน้ตเพิ่มเติม · "ข้าม" ยังบันทึกคะแนน (ไม่มีเหตุผล) · "ส่ง" บันทึกเหตุผล + โน้ต
- [x] พรีวิว action การเงิน (Sh) · `openFinanceActionPreview`, `renderFinanceAssumptionPreview` — Calm (r202): sheet "พรีวิวก่อนทำ" ผลกระทบ + เหตุผล + ยกเลิก/ยืนยัน · แก้บั๊กเดิม: สร้างรายการประจำจากร้านค้าได้แถวไม่ครบ (ไม่มีกระเป๋า/หมวด/รอบ) → ตอนนี้ใช้กระเป๋า+หมวดจากรายการล่าสุด รอบรายเดือนวันเดิม · ไม่มีรายการเดิมจะเปิดฟอร์มรายการประจำให้กรอก · การกระทำ persist แล้ว
- [x] ถามเรื่องเงิน / Ask My Money (Sh) · `openAskMyMoney` — Calm (r202): หน้าแชต คำถามแนะนำเป็น chip · คำตอบเป็น thread (เก็บ 20 ข้อความล่าสุด) ไอคอน 2.5D แทน emoji · ไฟจราจร 🔴🟡🟢 เป็นจุดสี · ช่องพิมพ์ด้านล่าง ส่งด้วย Enter

### C6. Planning / Scenario / Life — เฟส 5
- [ ] วางแผนชีวิต (S) · `openLifePlanning`
- [ ] ฟอร์มแผนชีวิต (F) · `openAddLifePlanForm`
- [ ] Planning Lab (S) · `openPlanningLab`
- [ ] Scenario Lab (S) · `openScenarioLab`, `renderScenarioPreview`

### C7. Goals / Budget — เฟส 5
- [x] เป้าหมายการออม (S) · `openGoalsScreen` — **Calm Minimal (r191, เฟส F2b):** ใต้ flag segmented กำลังทำ/เก็บถาวร (มีจำนวน) · การ์ดเป้าหมาย (แตะ = แก้ไข): tile 2.5D · ชื่อ · เป้า ฿x · ภายใน เดือน ปี · ผูกกับกระเป๋า · ยอดปัจจุบันตัวใหญ่ + % · meter (ทัน = เขียว, เลยวัน = แดงหม่น) · บรรทัด "ออมเดือนละ ฿x เพื่อให้ทัน / ทันเป้า / คาดว่าครบ" · ปุ่ม เทียบการจัดสรรเงินออม · empty state ตาม atlas · ไม่มีอีโมจิ
- [x] ฟอร์มเป้าหมาย (F) · `openGoalForm` — Calm (r191): sheet เดิม (`goal-form-overlay`) · ตัวเลือกไอคอน 2.5D แทนช่องพิมพ์อีโมจิ (ยังเก็บเป็นอีโมจิเพื่อให้หน้า flag-off แสดงได้; อีโมจิเดิมที่ไม่อยู่ในรายการยังเลือกได้) · segmented กรอกเอง/ผูกกับกระเป๋า · เป้าหมาย/มีแล้ว · อยากให้ครบภายใน/ออมต่อเดือน + บรรทัดคำนวณสด "ต้องออมอย่างน้อย ฿x/เดือน จึงทัน" · segmented สถานะ กำลังทำ/สำเร็จแล้ว/เก็บถาวร · ลบเป้าหมาย (มี undo) · id เดิม `saveGoal` ไม่เปลี่ยน
- [x] ปรับสมดุลเป้าหมาย (S) · `openGoalRebalanceCompare` — Calm "เทียบการจัดสรร" (r191): segmented 3 แผน (สมดุล/เร่งความมั่นคง/เร่งเป้าหมายใกล้ถึง) · 2 คอลัมน์ แบบปัจจุบัน vs แบบแนะนำ (ยอดออม/เดือนต่อเป้า + "X ช้า N เดือน" หรือ "ทันทุกเป้า") · อธิบายว่าใช้เงินเหลือเท่าไร · ปุ่ม **ใช้แบบแนะนำ** (ใหม่: ตั้งยอดออม/เดือนตามแผน มี undo) · `goalRebalanceScenarios` เพิ่ม `goalId` + `availableMonthly` (additive)
- [x] ตั้งงบประมาณ (S) · `openBudgetScreen`, `saveBudgets` — **Calm Minimal (r190, เฟส F2a):** ใต้ flag segmented รายจ่าย/รายรับ · สรุป งบรวม/เดือน (อัปเดตทันทีที่พิมพ์) + ใช้แล้ว/รับแล้ว เดือนนี้ · แถวเดียวกันทุกหมวด: tile · ชื่อ · ใช้แล้ว ฿x (เกินงบ แสดง "เกินงบ ฿x" สีแดงหม่น) · ช่องงบชิดขวา (id เดิม `saveBudgets` ไม่เปลี่ยน) · ค่าที่พิมพ์ไว้ไม่หายเมื่อสลับแท็บ และ บันทึก ครั้งเดียวได้ทั้งสองแท็บ · empty state → จัดการหมวดหมู่ · ไม่มีอีโมจิ · บั๊ก 4,500 → 4 แก้ที่ต้นเหตุแล้วใน r189

### C8. Categories / Channels / Merchants — เฟส 5
- [x] จัดการหมวดหมู่ (S) · `openCategoryScreen` — **Calm Minimal (r192, เฟส F3):** ใต้ flag segmented รายจ่าย/รายรับ พร้อมจำนวน · ค้นหา (อัปเดตรายการในที่ ช่องค้นหาไม่หลุดโฟกัส) · แถวเดียวกันทุกหมวด: tile · ชื่อ · chevron แตะทั้งแถวเพื่อแก้ไข · หมวดที่ซ่อนอยู่ลงท้ายพร้อมป้าย "ซ่อนอยู่" · ไม่มีอีโมจิ · ยังไม่มีการลากจัดลำดับ (แอปยังไม่เก็บลำดับหมวด จึงไม่ทำในเฟสนี้)
- [x] ฟอร์มหมวดหมู่ (F) · `openCategoryForm`, `saveCategory` — sheet ชื่อ · ตารางไอคอน 2.5D (รายจ่าย 24 / รายรับ 18 ตัว เก็บเป็นอีโมจิเดิมที่ icon map อ่านได้; ไอคอนที่ไม่อยู่ในรายการขึ้นเป็น "ไอคอนเดิม") · สีในกราฟ · id เดิม `saveCategory` ไม่เปลี่ยน · ปุ่มท้ายบอกตรง ๆ: หมวดที่มีรายการใช้ = "ซ่อนหมวดหมู่" + จำนวนรายการ, ไม่มี = "ลบหมวดหมู่" (undo ได้), หมวดที่ซ่อน = "แสดงหมวดนี้อีกครั้ง" · บันทึกแล้วปิด sheet ผ่าน `closeDynamicSheet` (เดิม `remove()` ทิ้ง history layer ค้าง)
- [x] จัดการช่องทาง (S) · `openChannelScreen` — ช่องเพิ่ม + ปุ่ม เพิ่ม · แถว tile · ชื่อ · chevron → เมนูแถวกลาง (เปลี่ยนชื่อ · ลบ เฉพาะที่เพิ่มเอง) · **แก้บั๊ก production:** เปลี่ยนชื่อช่องทางไม่เคยบันทึก (dialog ถูกลบก่อนอ่านช่องกรอก) → ใช้ `App.askText` ทั้งสองโหมด
- [x] ร้านค้า (S) + ฟอร์มร้านค้า (F) · `openMerchantScreen`, `openMerchantForm` — ค้นหา · แถว tile · ชื่อ · "หมวดที่ใช้บ่อย · ใช้ N ครั้ง" (คำนวณจากรายการ) · ฟอร์มตารางไอคอน 2.5D 24 ตัว + สี + ลบร้านค้า (undo ได้) · ช่องหมวดเริ่มต้น/ช่องทาง/จับคู่แจ้งเตือนธนาคารใน mock ยังไม่ทำ เพราะข้อมูลร้านยังไม่มีฟิลด์เหล่านี้

### C9. Recurring / Upcoming / Installments — เฟส 5
- [x] รายการประจำ (S) · `openRecurringScreen` — **Calm Minimal (r188, เฟส F1b):** ใต้ flag สรุป รายจ่ายประจำ/เดือน + รายรับประจำ/เดือน (แปลงทุกความถี่เป็นต่อเดือน, ไม่นับที่หยุดไว้) · แถวรูปแบบเดียว: tile · ชื่อ · ความถี่ · ถัดไป · badge (เลยกำหนด N วัน/ถึงกำหนดวันนี้/หยุดชั่วคราว/ครบแล้ว), ยอดมีเครื่องหมาย + ปุ่มเดียว (**บันทึก** เมื่อถึงกำหนด ไม่งั้น chevron) · เรียง active → หยุด → ครบ · empty state · ไม่มีอีโมจิ · dialog "บันทึกด้วยวันที่ใด" (รายการเลยกำหนด) เป็น Calm dialog: วันนี้ / วันครบกำหนด / ยกเลิก
- [x] ฟอร์มรายการประจำ (F) · `openRecurringForm` — Calm (r188): segmented รายจ่าย/รายรับ (หมวดเปลี่ยนตามประเภท) · ชื่อ · จำนวน · segmented รายเดือน/รายสัปดาห์/ทุกกี่วัน (รายสัปดาห์ = ทุก 7 วัน) · ทุกวันที่ (1–31) + จำนวนเดือน · ครบกำหนดถัดไป · บัญชี/หมวด · ใช้ id เดิม `saveRecurring` ไม่เปลี่ยน · **แก้บั๊กเดิม:** ยอด ≥ ฿1,000 ถูกปฏิเสธ (คอมมาจาก formatter) → `readNumberInput` · ไม่มี toggle "บันทึกอัตโนมัติ"/"เตือนก่อน" ตาม mock เพราะโมเดลไม่มีฟิลด์นี้
- [x] เมนูรายการประจำ (D) · `openRecurringActions` — Calm (r188): ใช้ `App.openActionSheet` ร่วมกับบิล: บันทึกรอบนี้ · ข้ามรอบนี้ · เลื่อน +7 วัน · แก้ไข · หยุดชั่วคราว/เริ่มใช้งานอีกครั้ง · ลบ (รายการที่หยุดไว้: แก้ไข/เริ่มใช้งาน/ลบ) · เมนูเดียวกันเปิดจากแถว ต้องจัดการ ในหน้าแรกและแถวรายการประจำในปฏิทินบิล
- [x] บิลที่จะถึง (S) · `openUpcomingBillsScreen`, `openUpcomingScreen` — **Calm Minimal (r187, เฟส F1a):** ใต้ flag "รายการรอจ่าย" = hero ต้องจ่ายอีก + ใช้ได้จริงหลังจ่าย + เลยกำหนด · segmented (รอจ่าย/เลยกำหนด/จ่ายแล้ว/ยกเลิก/ทั้งหมด) พร้อมจำนวน · แถวบิลรูปแบบเดียว (tile · ชื่อ · ร้าน·กระเป๋า·วันที่ · badge ครบกำหนด/ประมาณการ, ยอด + ปุ่ม **จ่าย** ปุ่มเดียวซ้อนใต้ยอด ไม่ตกบรรทัดที่ 130%) · แตะแถวเปิด **`App.openActionSheet`** (action sheet กลางใช้ซ้ำได้: จ่ายแล้ว/เลื่อนกำหนด/แก้ไข/ยกเลิกบิล; บิลที่ปิดแล้ว: ดูรายการที่บันทึก/แก้ไข) · "ปฏิทินบิล" = ตารางเดือนเริ่มจันทร์ + จุดสี (เลยกำหนด/ใกล้ครบ ≤3 วัน/ตามนัด/รายรับ) + เลื่อนเดือน + รายการของวันที่เลือก (รายการเลยกำหนดแสดงด้านบนเสมอ) + เงินที่ต้องเตรียมใน 90 วัน · แถวรายการประจำในปฏิทินแตะเปิดเมนูเดิม (ข้าม) · ไม่มีอีโมจิ
- [x] ฟอร์มบิล (F) · `openUpcomingBillForm` — Calm (r187): ชื่อ · จำนวน · toggle "ยอดไม่แน่นอน (ประมาณการ)" · ครบกำหนด · จ่ายจาก/หมวด (ชื่ออย่างเดียว) · ร้านค้า (datalist) · เตือนล่วงหน้า chip 1/3/7 วัน (สลับในที่ ไม่ re-render) · หมายเหตุ · ใช้ draft + `saveUpcomingBill` เดิม (ไม่มีช่อง "ทำซ้ำ" เพราะโมเดลบิลไม่มี — รายการซ้ำอยู่ที่ รายการประจำ)
- [x] จ่ายบิล (Sh) · `openUpcomingBillPayment` — Calm (r187): `openDynamicSheet` id เดิมทุกช่อง + บอกส่วนต่างจากยอดบิล/ประมาณการ + ปุ่มยืนยันแสดงยอด · **แก้บั๊กเดิม:** ยอด ≥ ฿1,000 ถูกปฏิเสธเพราะ formatter ใส่คอมมาตอน blur (`Number('1,912')` = NaN) → ใช้ `readNumberInput`
- [x] เลื่อนบิล (D) · `openUpcomingBillReschedule` — Calm (r187): `cm-dialog` + tile ปฏิทิน + chip +1 วัน/+3 วัน/+1 สัปดาห์ (นับจากวันครบกำหนดหรือวันนี้ แล้วแต่อันไหนหลังกว่า)
- [x] ศูนย์ผ่อนชำระ (S) · `openInstallmentCenter` — **Calm Minimal (r196, เฟส F4d):** ใต้ flag ยอดผ่อนคงเหลือ / ต่อเดือน · แถว tile 2.5D · ร้าน · บัตร · งวด x/y · ถัดไป · meter · ยอดคงเหลือ (ไม่มีปุ่มในแถว แตะแถว → แก้แผนผ่อน) · กลุ่ม "ผ่อนครบแล้ว" · ตัวกรองบัตรที่หัวจอ (เมื่อมีหลายบัตร) · ลบ/บันทึกแล้วกลับมาที่บัตรเดิม · แถวผ่อนในรายละเอียดบัตรแตะเพื่อแก้ได้
- [x] แก้กลุ่มผ่อน (F) · `openEditInstallmentGroup` — Calm (r196): sheet "แก้แผนผ่อน" จำนวนงวด · จ่ายแล้ว (อ่านอย่างเดียว) · ยอดรวม (บาท) · segmented งวดที่เหลือ/ทั้งชุด · สรุปสด ต่องวด/รวมทั้งหมด/คงเหลือ · รายละเอียด (ร้าน วันที่งวดแรก บัตร หมวด หมายเหตุ) · ลบแผนผ่อน / บันทึก — ช่อง id `ieg-*` เดิม `saveInstallmentGroupEdit` ไม่เปลี่ยน (ไม่มีช่องดอกเบี้ยเพราะข้อมูลไม่มีฟิลด์นี้)

### C10. Loans (loans_v2.js) — เฟส 5
- [x] หน้าสินเชื่อ (S) · `openLoansScreen` — **Calm Minimal (r197, เฟส F5a):** ใต้ flag ยังค้างรับ (hero) + จำนวนคน · แถว ตัวอักษรแรก · ชื่อ · ยืม ฿ · นัดคืน · ป้าย เกินกำหนด/ใกล้นัดคืน · meter เมื่อเริ่มคืน · ค้าง ฿ (ไม่มีปุ่มในแถว แตะ → รายละเอียด) · กลุ่ม "คืนครบแล้ว" · + ที่หัวจอ · empty state พร้อมปุ่ม
- [x] รายละเอียดสินเชื่อ (S) · `openLoanDetail` — Calm (r197): hero ค้างรับ + จาก ฿ · คืนแล้ว N% + meter · ให้ยืมเมื่อ/จากกระเป๋า/นัดคืน/ติดต่อ/หมายเหตุ · ประวัติการคืน (แตะแถว → เมนู ลบรายการรับคืน) · ปุ่มติดล่าง บันทึกการรับคืน · แก้ไขที่หัวจอ (ลบอยู่ในฟอร์มแก้ไข)
- [x] ฟอร์มสินเชื่อ (F) · `openLoanForm` — Calm (r197): sheet "บันทึกการให้ยืม" ปุ่มบันทึกที่หัว · ผู้ยืม · ช่องทางติดต่อ · จำนวนเงิน (บาท) · จ่ายจาก + วันที่ · นัดคืน · หมายเหตุ · ลบ (เมื่อแก้ไข) — id/draft เดิม `_loanSave` ปิด sheet เมื่อสำเร็จ
- [x] ฟอร์มชำระคืน (F) · `openRepaymentForm` — Calm (r197): sheet "รับคืนจาก…" ค้าง ฿ · ยอดใหญ่ +฿ แก้ได้ · chip ทั้งหมด/ครึ่งหนึ่ง · เข้ากระเป๋า + วันที่ · หมายเหตุ · บันทึกการรับคืน — ยอดเกินถูกปฏิเสธ (sheet ยังเปิด)

### C11. Split Bill / Shared (split_bill.js) — เฟส 5
- [x] หน้าหารบิล (S) · `openSplitBillScreen` — **Calm Minimal (r198, เฟส F5b):** ใต้ flag รอรับคืน / ต้องจ่ายคืน (เมื่อมีบิลที่ระบุว่าใครคือเรา) · แถว tile · ชื่อ · วันที่ · N คน · ได้คืน x/y · ยอดบิล + รอรับ (ไม่มีปุ่มในแถว แตะ → รายละเอียด) · ป้าย "ครบแล้ว" · "บิลที่เก็บไว้" (ปุ่มเดียว เรียกคืน) · หัวจอ สมาชิก + สร้างบิล · empty state · ยืนยันเก็บบิลแบบ Calm (ไม่ใช่ปุ่มแดง เพราะเรียกคืนได้)
- [x] รายละเอียดหารบิล (S) · `openSplitBillDetail` — Calm (r198): hero ยอดบิล + วันที่ · ใครจ่าย · รอรับ/ได้คืนแล้ว · คำเตือนแบบกล่อง amber · แถวต่อคน (ตัวอักษรแรก · โอนให้ใคร เท่าไร · ป้าย คุณ/คืนแล้ว/คืนบางส่วน/ค้าง · ส่วนของแต่ละคน · ปุ่มเดียว "ได้รับ" เมื่อรับคืนได้) · ผูกกับรายการจ่าย (แถวเดียว แตะเพื่อเปิด/สร้าง/อัปเดต) · "…" → แก้ไขบิล / บันทึกรับคืน / คัดลอกข้อความสรุป / ทำซ้ำบิล / เก็บบิล
- [x] ฟอร์มหารบิล (F) · `openSplitBillForm` — Calm (r199, เฟส F5c): 5 ขั้น (ข้อมูลบิลและคน · รายการอาหาร · ค่าบริการและส่วนลด · ใครจ่ายไปแล้ว · สรุปและส่ง) · หัวจอ ← ชื่อขั้น + n/5 + แถบ 5 ช่อง · ปุ่ม "ถัดไป" ปุ่มเดียวติดล่าง · chip สมาชิก (กดแล้วชื่อบิล/วันที่/ยอด/คนที่เป็นเราไม่หาย — แก้บั๊กเดิมทั้ง flag on/off) · แถวรายการไม่มีปุ่ม แตะเพื่อแก้ (การ์ดแก้ไขมี ลบรายการ / ยกเลิก / ตกลง · เท่ากัน/ตามสัดส่วน · ส่วนลดเฉพาะรายการ) · ค่าบริการ/VAT/ส่วนลด/ปัดเศษ สวิตช์เดียวต่อแถว + ตัวอย่างยอดสด · แถวจ่ายเงิน: ช่องยอดเป็นแอ็กชันเดียว "จ่ายทั้งบิล" อยู่ใต้ชื่อ · สรุปการโอน + ข้อความสำหรับส่งในแชตแบบไม่มี emoji · บันทึกแล้วเปิดรายละเอียดบิล
- [x] จัดการคน (S) · `openSplitPeopleScreen` — Calm (r198): ช่องเพิ่มชื่อ + ปุ่มเพิ่ม · แถวตัวอักษรแรก · ชื่อ (แตะ → เมนู แก้ชื่อผ่าน `App.askText` / เก็บสมาชิก) · กลุ่ม "เก็บไว้" แตะเพื่อเรียกคืน · ยืนยันเก็บสมาชิกแบบ Calm
- [x] ผูกรายการ (S/D) · `openSplitBillLinkedTransaction`, `openSplitBillLinkedTxForm` — Calm (r198): เข้าจากแถว "ผูกกับรายการจ่าย" ในรายละเอียดบิล · เปิด sheet เพิ่มรายการ Calm (C3) ที่กรอกค่าจากบิลไว้ หรือรายละเอียดรายการ Calm (C2) — ไม่มีหน้าเลือกรายการเดิมแบบใน atlas เพราะแอปสร้าง/อัปเดตรายการจากบิลโดยตรง
- [x] ขอรับคืน (Sh) · `openSharedExpenseReimbursement` — Calm (r200, เฟส F5d): เปิด sheet เพิ่มรายการ Calm (C3) แบบรายรับที่กรอกยอดค้าง/ชื่อบิล/คนโอนไว้แล้ว (แอปบันทึกเงินคืนเป็นรายการรายรับครั้งละรายการ ไม่มีหน้าขอคืนรายคนแบบใน atlas) · กล่องยืนยันลบรายการที่มีเงินคืนเปลี่ยนเป็น dialog Calm: "ลบพร้อมเงินคืน" (หลัก) / "ลบเฉพาะรายการนี้" / ยกเลิก — เดิมปุ่มเรียงผิดและปุ่มยกเลิกเป็นสีแดง · ข้อความแจ้งไม่ใช้คำว่า orphan
- [x] แดชบอร์ดการเงินร่วม (S) · `openSharedFinanceDashboard` — Calm (r200): ยอดสุทธิจากฝั่งคุณ (เฉพาะบิลที่ระบุว่าใครคือคุณ หักเงินคืนที่บันทึกแล้ว) · รอรับ / ต้องจ่าย · แถวต่อคน (ตัวอักษรแรก · ชื่อบิล · +/− ยอด · ป้าย สมดุล / คุณต้องจ่าย) แตะ → บิลเดียวเปิดเลย หลายบิลให้เลือก · บอกจำนวนบิลที่ยังไม่ระบุคนที่เป็นเรา · ไปหารบิล / เทียบแผนเป้าหมาย · empty state · โหลดโมดูลหารบิลผ่าน `ensureFeatureAndCall` (ของเดิมคิดยอดจากทุกคนรวมกันจึงเป็นศูนย์เสมอ)

### C12. Crypto (crypto_vault.js) — เฟส 5
- [x] พอร์ตคริปโต (S) · `openCryptoPortfolioDetail` — **Calm Minimal (r201, เฟส F6):** หัวจอ ซิงก์ราคา + เพิ่มเหรียญ · มูลค่ารวม (hero) + เวลาอัปเดตราคา · กล่องเตือน amber เมื่อซิงก์ไม่สำเร็จ/ออฟไลน์ พร้อม "ลองใหม่" · ต้นทุน / กำไร-ขาดทุน · เหรียญจัดกลุ่มตามที่เก็บ (แถวเดียวต่อเหรียญ แตะ → เมนู ซื้อเพิ่ม / ขาย / ปรับจำนวน / แก้ไขเหรียญ / ลบเหรียญ) · ปุ่ม "เรียงตาม…" เปิดเมนู 5 แบบ · ประวัติซื้อขาย (ป้าย ซื้อ/ขาย/ปรับจำนวน · จ่าย หรือกำไรที่ขายได้) · empty state ทั้งพอร์ตและประวัติ · แก้บั๊กเดิม: รายการเหรียญยอดนิยม (preset) ว่างมาตลอดเพราะอ่าน `globalThis.DEFAULT_CRYPTO_PRESETS` ซึ่งเป็น const ระดับบนสุด (ทั้ง flag on/off)
- [x] ฟอร์มเหรียญ (F) · `openCryptoHoldingForm` — Calm (r201): sheet · segmented ค้นหาเหรียญ / กำหนดเอง · ผลค้นหาเป็นแถว (เลือกแล้วมีเครื่องหมายถูก) และใช้รายการยอดนิยมเมื่อค้นหาออนไลน์ไม่ได้ · จำนวน · ต้นทุนเฉลี่ย + ราคาสำรอง · เก็บไว้ที่ (chip + จำชื่อนี้ไว้ / ลบออกจากรายการ) · บันทึก · ลบเหรียญ (แก้ไข) · ids เดิมทั้งหมด ปิด sheet เมื่อบันทึก/ลบ
- [x] ฟอร์มรายการคริปโต (F) · `openCryptoTxForm` — Calm (r201): sheet "บันทึกซื้อขาย SYM" · segmented ซื้อ / ขาย / ปรับจำนวน (สลับแล้วค่าที่พิมพ์ไม่หาย) · จำนวน/ราคา/ค่าธรรมเนียมมีหน่วยต่อท้าย · จ่ายจาก/รับเข้า · รวมจ่าย/รับสุทธิสด · ปุ่มบันทึกกดไม่ได้จนกว่าข้อมูลครบ พร้อมบอกเหตุผล (จำนวน, ราคา, ขายเกิน, เงินไม่พอ, เหตุผลการปรับ) · แอปไม่มี "โอนเข้า/โอนออก" แบบ atlas จึงใช้ "ปรับจำนวน" ตามข้อมูลจริง

### C13. BNPL (bnpl.js) — ⏸️ ซ่อนหลัง feature flag (commit 204364a)
- [ ] หน้าจัดการ BNPL plan (S) · `BNPL.ui` / `refreshPlanScreen` — **ทำเมื่อ flag เปิด** (อย่าโชว์ entry ใหม่ก่อน flag)

### C14. Notifications — เฟส 6
- [ ] กฎแจ้งเตือน custom (S) · `openCustomNotificationRulesScreen`
- [ ] ฟอร์มกฎแจ้งเตือน (F) · `openNotificationRuleForm`

### C15. Data / System / Meta — เฟส 6
- [ ] พรีวิวนำเข้าข้อมูล (S/Sh) · `openImportPreview`, `_validateImportPayload`
- [x] บันทึกการกระทำ (S) · `openActionAuditLog` — Calm (r202): แถวละปุ่มเดียว "ย้อนกลับ" (ยืนยันก่อน) · ป้ายสถานะย้อนกลับแล้ว · empty state
- [x] ประวัติฟีเจอร์ (S) · `openFeatureHistory` — Calm (r202): hero ค่าเฉลี่ยรายจ่าย + ป้ายแนวโน้ม · กราฟแท่งรายเดือน (เดือนที่มีเหตุการณ์พิเศษมีจุดใต้ชื่อเดือน) · แถวรายเดือนพร้อมป้ายเหตุการณ์ · ตัดเดือนว่างที่เก่ากว่าข้อมูลแรก
- [x] dialog ยืนยันกลาง (D) · `showConfirm` — **Calm Minimal dialog (r165):** ใต้ flag ใส่ `.cm-dialog` (การ์ด 26, ไอคอน tile ได้, ปุ่ม ghost + ink/danger) · เพิ่ม `icon`, `cancelLabel`, `input` (ช่องกรอก ค่าส่งให้ `onConfirm`) · `App.askConfirm` → Promise<boolean>, `App.askText` → Promise<string|null> · แทน `confirm()`/`prompt()` ทั้งหมดตาม spec §3.9 แล้ว (ปิด App Lock, ออกจากระบบ + เตือนเมื่อยังไม่ขึ้น cloud, ข้อมูลชนกับ cloud, รหัสกู้ข้อมูล, อีโมจิเอง, split bill) — ตารางไอคอนในฟอร์มหมวดหมู่เสร็จใน r192 (เฟส F3, ไม่มีช่องพิมพ์อีโมจิเองแล้วใต้ flag) และจอรหัส 6 กลุ่มเสร็จในเฟส E
- [x] sheet/overlay primitive (Sh) · `openDynamicSheet`, `openOverlay`, `openSubScreen` — **Calm Minimal shell (r164):** CSS ใต้ flag ปรับของเดิมใน `#sub-screen` และ `.overlay` (หัว ← / ✕, การ์ด, หัวข้อกลุ่ม, settings-row, ปุ่ม ink, ช่องกรอก, toggle, segmented, chip) · `App._applyCalmChrome` เปลี่ยนปุ่ม ← / ✕ เป็นไอคอนเส้น · `App._emptyState` ใช้ tile 2.5D · เนื้อหาเฉพาะจอยังเป็นของเดิม รอ PR ของจอนั้น
- [x] toast (—) · `toast()` / `App._withUndo` — **Calm Minimal toast (r165):** ใต้ flag เป็น pill `--ink` เหนือ nav มีวงไอคอน สำเร็จ/ผิดพลาด/ข้อมูล · แถบ undo ใช้ลุคเดียวกัน ปุ่ม "เลิกทำ" + แถบนับถอยหลัง 5s · รองรับ reduced motion
- [x] Header B + motion (—) · `App._headerB`, `App._syncSubHeader` — **(r166):** ใต้ flag ชื่อใหญ่ (`.cm-title`) ของหน้าหลักทั้ง 5 เลื่อนแล้วยุบเป็นแถบ `--surface` + เส้นล่าง แสดงชื่อ + ตัวเลขสำคัญ (ส่ง `figure` ได้) แตะแถบแล้วกลับขึ้นบน · ใช้กับหน้าเพิ่มเติมแล้ว หน้าอื่นเรียกใน PR ของหน้านั้น · หัว sub-screen เปลี่ยนเป็น `--surface` + เส้นเมื่อเลื่อน · sub-screen เข้า 400ms จากขวา หน้าเดิมเลื่อน −25% + จาง ออก 240ms · reduced motion เหลือแค่จาง

### C16. Standalone / Full-screen — เฟส 7
- [ ] Onboarding flow (X) · `onboarding.js` (welcome + step rows)
- [x] App Lock / PIN (X) · `app_lock.js` (unlock screen) — **Calm Minimal (r181, เฟส E1):** ใต้ flag ปลดล็อกเต็มจอพื้น `--bg` · tile แม่กุญแจ + หัวข้อ · จุดเท่ากับ `pinLength` ที่ตั้งไว้ ครบแล้วตรวจทันที (ล็อกเก่าที่ไม่มีความยาวยังมีปุ่มยืนยัน) · ผิด = จุดแดงสั่นแล้วล้าง + "รหัสไม่ถูกต้อง" · ผิดครบ 5 ครั้ง = แป้นปิด + นับถอยหลัง · Face ID ที่แป้นซ้ายล่าง · แป้น 3×4 รับแตะ เมาส์ และคีย์บอร์ด · ตั้งรหัสด้วยแป้น 2 ขั้น (1/2 จุดเพิ่มตามที่กด สูงสุด 12 → 2/2 ยืนยัน ไม่ตรง = สั่น) · เปลี่ยนรหัสต้องใส่รหัสปัจจุบันก่อน · หน้าตั้งค่าเป็น sub-screen "ล็อกแอป" (แถว App Lock / Face ID / ล็อกเมื่อออกจากแอป + ล็อกตอนนี้ / เปลี่ยนรหัส + ปิด App Lock) ทำให้ dialog และ toast อยู่บนสุด · จอบังข้อมูลตอนสลับแอป = blur + tile + "ข้อมูลถูกปิดไว้" · **ลืมรหัส (r182, เฟส E2):** ปุ่ม "ลืมรหัส?" (เมื่อเครื่องนี้เข้าสู่ระบบ Google อยู่) → sheet ยืนยันด้วยบัญชี Google → กลับมาแสดง "กำลังยืนยันบัญชี" → `auth_sync.js` รับ session ใหม่เฉพาะเมื่อเป็นบัญชีเจ้าของ (`mt_app_lock_reset`) บัญชีอื่นถูกทิ้ง (revoke เฉพาะ session นั้น) และคง session เจ้าของไว้ → ตั้งรหัสใหม่ 2 ขั้นแล้วปลดล็อก · ยกเลิกที่ Google = กลับจอปลดล็อก · ข้อมูลในเครื่องไม่ถูกลบ
- [x] หน้าเข้าสู่ระบบ / auth gate (X) · `auth_sync.js` `renderAuthGate` — **Calm Minimal (r183, เฟส E3):** ใต้ flag เต็มจอพื้น `--bg` (`#mt-auth-gate.cm-auth`) 4 สถานะ: เข้าสู่ระบบ (mark กระเป๋า ink + "เข้าสู่ระบบเพื่อดูข้อมูล" · ปุ่มหลักเดียว outline "ดำเนินการต่อด้วย Google" · โหมดตัวอย่างเป็นลิงก์ · หมายเหตุเข้ารหัส) · กำลังเชื่อมต่อ (`role=status` + อีเมลแบบซ่อน + spinner) · เชื่อมต่อไม่ได้ (mark wifi-off + ปุ่ม ink "ลองใหม่" + ลิงก์ "เข้าสู่ระบบใหม่") · เซสชันหมดอายุ (token ถูกปฏิเสธ = มี userId แต่ไม่มี refresh token → "เข้าสู่ระบบอีกครั้ง" แทน toast) · hook `data-mt-auth-action` และสถานะปุ่มปิดเมื่อยังไม่ตั้งค่า Supabase เหมือนเดิม · flag-off = gate เดิม + toast เดิม · boot screen (`updateBootScreen`) ไม่มี markup ใน `index.html` แล้ว จึงไม่แตะ
- [x] บัญชีและการกู้ข้อมูล (S) · `auth_sync.js` `accountMenuHtml` → `showAccountScreen` — **Calm Minimal (r184, เฟส E4a):** ใต้ flag ปุ่มวงกลมตัวอักษรเปิด sub-screen แทนเมนูลอย · แถวบัญชี · สถานะ (บันทึกขึ้น cloud แล้ว + เวลา `updated_at` / banner "มีข้อมูลที่ยังไม่ขึ้น cloud · บันทึกตอนนี้" / กำลังบันทึก) · รหัสกู้ข้อมูล › · บันทึกข้อมูลตอนนี้ · ออกจากระบบ + ลบบัญชีถาวรชิดล่าง · **ออกจากระบบ:** ปกติ = dialog 2 ปุ่ม · มีข้อมูลรอบันทึก = 3 ปุ่มเรียง (บันทึกแล้วออก / ออกโดยไม่บันทึก / ยกเลิก) บันทึกไม่สำเร็จ = ยังไม่ออก · **ข้อมูลบน cloud ใหม่กว่า:** dialog radio เลือกชุด (ค่าเริ่มต้น = cloud) ชุดที่ถูกแทนที่ดาวน์โหลดเป็นไฟล์ก่อนเสมอ · เลือกเครื่องนี้ = ต้องถอดรหัสชุด cloud ด้วยกุญแจปัจจุบันได้ก่อน แล้วเขียนทับเฉพาะ revision นั้น · ยกเลิก = ไม่เปลี่ยนอะไร · `App.showConfirm` เพิ่ม `choices`/`extraLabel` (+ `App.askChoice`/`askAction`) · flag-off = เมนูลอยและ dialog เดิม
- [x] รหัสกู้ข้อมูล / ดึงข้อมูลจาก cloud (Sh/X) · `auth_sync.js` `showRecoveryKeySheet`, `showSavedRecoveryKeySheet`, `showVaultLockedSheet`, `showDemoVaultWarning` — **Calm Minimal (r185, เฟส E4b):** ใต้ flag **ครั้งแรก** = sheet "เก็บรหัสนี้ไว้ในที่ปลอดภัย" รหัส 6 ช่อง × 4 ตัว + คัดลอก (ปุ่มเปลี่ยนเป็น "คัดลอกแล้ว") + ช่องติ๊ก "ฉันจดหรือบันทึกรหัสนี้แล้ว" ก่อนกด "เสร็จสิ้น" ได้ (ปิดด้วยฉากหลังไม่ได้) · **ดูรหัส** = ซ่อน •••• ก่อน → แตะเพื่อแสดง → ซ่อน / คัดลอก · รหัสอยู่ในตัวแปร ไม่อยู่ใน attribute · **พบข้อมูลบน cloud** = เต็มจอ ช่องกรอก 6 ช่อง (พิมพ์แล้วข้ามช่อง · วางทั้งรหัสช่องไหนก็ได้ · ปุ่มวางรหัส · Backspace ย้อนช่อง) ครบแล้วกดดึงได้ · รหัสผิด = ช่องแดง + ข้อความ ปุ่มปิดจนแก้ · ขั้นตอนจริงของ `unlockVault` (`onStep`: ดาวน์โหลด → ถอดรหัสและตรวจ → สำรองในเครื่อง → นำเข้า) · สำเร็จ = สรุปกระเป๋า/รายการ/บันทึกล่าสุด + "เข้าแอป" · **ไม่มีรหัส** = dialog ยืนยันก่อนลบ cloud (เดิมลบทันที) · **ข้อมูลตัวอย่างบน cloud** = dialog "ใช้ต่อ / ล้างและเริ่มใหม่" · flag-off = sheet เดิม
- [x] ลบบัญชีถาวร + OTP (Sh) · `auth_sync.js` `showDeleteAccountSheet`, `showDeleteAccountOtpSheet` — **Calm Minimal (r186, เฟส E4c):** ใต้ flag ขั้น 1 = รายการที่จะหาย 3 แถว (ไอคอน x แดง) + "ส่งออกข้อมูลเก็บไว้ก่อน" + บอกอีเมล (ซ่อนบางส่วน) + ปุ่มแดง "ส่งรหัสยืนยัน" (ส่งไม่ได้ = อยู่หน้าเดิม) · ขั้น 2 = ช่องจริงช่องเดียว (`autocomplete=one-time-code`, วางได้) วาดเป็นกล่อง 3+3 · ปุ่มลบปิดจนครบ 6 หลัก · "ส่งรหัสใหม่ได้ใน 1:00" นับถอยหลังแล้วเป็นลิงก์ ส่งซ้ำ = "ส่งรหัสใหม่แล้ว · ส่งอีกได้ใน …" · รหัสผิด = กล่องแดง + ข้อความ ตัวเลขยังอยู่ · ← กลับขั้น 1 · ลบสำเร็จ = reload แล้ว gate แสดง "ลบบัญชีและข้อมูลทั้งหมดแล้ว" ครั้งเดียว · flag-off = sheet เดิม
- [ ] `privacy.html` (X) — นโยบายความเป็นส่วนตัว
- [ ] `rescue.html` (X) — Money Tracker Rescue
- [ ] `demo/index.html` (X) — เดโม (sync สคริปต์เวอร์ชันให้ตรง)
- [ ] App shell skeleton / boot (X) · `index.html` boot screen (commit a72b6bf/aea255f — ระวัง white-flash)

---

## D. รายละเอียดการแก้แต่ละ Archetype (วิธีทำจริง)

### D0. Shared Shell (เฟส 0) — ทำก่อนทุกอย่าง
1. เพิ่ม class กลางใน `style_v2.css`: `.bento-card`, `.list-card`, `.ai-bar`, `.seg-pill`, `.screen-header--brand` (ตาม spec §3)
2. รีดีไซน์เปลือก archetype 2–5:
   - `.sub-header` / `.sub-scroll` (ใช้โดย `openSubScreen`) → padding, title 18/500, ปุ่ม ← เป็น icon chip
   - `.overlay` / form wrapper (`openOverlay`) → radius 22, พื้น `--surface`
   - bottom sheet (`openDynamicSheet`) → handle bar, ปุ่ม primary ดำล่าง
   - `showConfirm` dialog → radius, ปุ่มคู่ (ยืนยัน primary / ยกเลิก secondary)
   - `.toast` → radius, เงา `--shadow-float`
3. ผล: หน้า sub-screen/form/dialog ~80% ได้ลุคใหม่ทันที

### D1. Route page (เฟส 1)
- ห่อ header เดิมด้วย `.screen-header--brand` (สีตามหน้า) → bento ใน header → sheet ทับ -12px
- chips เดิม → `.seg-pill` · list เดิม → `.list-card` + `.tx-icon`
- **อย่าแตะ:** ฟังก์ชันคำนวณ/ดึงข้อมูล, id ที่ JS query, onclick

### D2. Sub-screen / D3. Sheet / D4. Form / D5. Dialog
- ส่วนใหญ่ได้จาก D0 แล้ว → แต่ละหน้าแค่เปลี่ยน **เนื้อหาเฉพาะ** ให้ใช้ `.bento-card`/`.list-card` แทน markup เดิม
- Form: ใช้ `.form-group`/`.form-input` เดิม (มีสไตล์แล้ว) — แค่จัดกลุ่ม + ปุ่ม save ดำ

---

## E. กฎกัน Bug (บังคับทุก PR) 🚫🐛

> "ฟีเจอร์ทุกอย่างต้องทำงานเหมือนเดิม ไม่ Bug" — กฎเหล่านี้กันการพังขณะเปลี่ยน UI

1. **ห้ามแตะ logic / data flow** — แก้ได้แค่ `class`, markup wrapper, inline style → CSS class. ห้ามแก้ชื่อฟังก์ชัน, signature, การคำนวณ
2. **รักษา `id=` ทุกตัวที่ JS อ้างอิง** — grep `getElementById`/`querySelector` ของหน้านั้นก่อนแก้ ห้ามเปลี่ยน/ลบ id เหล่านั้น
3. **รักษา event binding** — `onclick`, `oninput`, `onchange`, `data-*`, `aria-*` ต้องคงเดิมเป๊ะ
4. **รัน test ทุกครั้ง** — `node --test tests/` ⚠️ tests เป็น **static regex over source string** การเปลี่ยน markup อาจทำ test แดง → ต้องรันและแก้ให้เขียว
5. **เทสต์ทั้ง light + dark mode** + ความกว้าง ≤430px
6. **เทสต์ flow จริงหลังแก้แต่ละหน้า:** เพิ่ม/แก้/ลบรายการ, เปิด-ปิด sheet/overlay, submit form, dialog ยืนยัน — ครบ action ของหน้านั้น
7. **bump `?v=`** ของไฟล์ JS ที่แก้ ใน `index.html`; แก้ `index.html` → bump `APP_VERSION` ใน `service-worker_v2.js`
8. **wallet tab bar:** `.wallet-tab-bar?.remove()` ก่อน guard (ตาม CLAUDE.md)
9. **satellite module:** ถ้าแตะ loans/bnpl/split/crypto ต้องคง guard `typeof App/S !== 'undefined'` และไม่ทำลายการ patch `_ledgerFlows`
10. **1 PR = 1 cluster** (หรือ 1 หน้า) — ห้ามรวมหลาย cluster

### Definition of Done ต่อหน้า
หน้าใดติ๊ก `[x]` ได้เมื่อ: ✅ ใช้ component จาก spec · ✅ ผ่าน light+dark · ✅ ทุก action ของหน้าทำงาน · ✅ `node --test` เขียว · ✅ bump version แล้ว

---

## F. สรุปจุดเริ่ม

1. **เฟส 0** — สร้าง shared shell (`.bento-card`/`.list-card`/`.ai-bar`/`.seg-pill` + เปลือก sub-screen/sheet/form/dialog) → multiplier ที่ทำให้ทุกหน้าได้ฐานใหม่
2. **Dashboard** เป็นหน้าแรกของเฟส 1 → ใช้เป็น reference ให้ route page ที่เหลือ
3. ไล่ตาม cluster C1→C16 ตาม Roadmap §B, ติ๊ก checklist §C, ยึดกฎกัน bug §E ทุก PR

---

## G. Element Transformation Map (old → new)

> ระดับ element: ของเดิมหน้าตาไง → เปลี่ยนเป็น component ไหน + **ต้องรักษาอะไรไว้ (กันพัง)**
> **G1 = ของกลาง ใช้ทุกหน้า** (ไม่ต้องเขียนซ้ำต่อหน้า) · **G2 = element พิเศษเฉพาะหน้า** (มีแค่ 6 หน้า)
> หน้าที่ไม่อยู่ใน G2 → ใช้ G1 + archetype shell (§A) ล้วน ไม่มี element พิเศษ

### G1. Global map (ใช้ได้ทุกหน้า)
| Element เดิม | → component ใหม่ (spec §3) | ต้องรักษาไว้ (กันพัง) |
|---|---|---|
| แถวรายการ tx (`.tx`, `.list-item`) | `.list-card` + `.tx-icon` (radius 12, พื้น semantic-soft) | `onclick` เปิด tx detail, ลำดับ DOM, formatter `fmt/money` |
| chips filter (`.chip`) | `.seg-pill` (active = `--primary` ทึบ) | `onclick` เดิม (`setRptView`/`setWalletTxRange`/filter), ค่า active state |
| การ์ดสรุปเลข (div ad-hoc) | `.bento-card` (พื้น semantic-soft, label+ค่า) | id ที่ JS เขียนค่า (เช่น `tx-expense-total`, `tx-income-total`) |
| header หน้า route | `.screen-header--brand` (สี + overlap sheet -12px) | id ยอดเงิน, `onclick` toggle hideMoney |
| insight/AI กระจัดกระจาย | `.ai-bar` (พื้น `--dark-card`) | `onclick` (`openAskMyMoney`/`openReportsCoach`) |
| ปุ่ม submit ใน sheet/form | ปุ่ม primary ดำ full-width | `onclick` save (`saveTx`/`saveWallet`/...), สถานะ disabled |
| `.sub-header` (← / title / action) | icon chip ← + title 18/500 | `onclick="App.closeSubScreen()"`, ปุ่ม action ขวา |
| dialog (`showConfirm`) | wrapper radius 22 + ปุ่มคู่ | callback ยืนยัน/ยกเลิก, ปุ่ม primary/secondary |
| toggle / progress / badge | spec §3.7 | `onclick` toggle, ค่า aria-pressed |
| empty state | คงข้อความเดิม + ไอคอน | ข้อความ/CTA เดิม (เช่น "บัตรนี้ยังไม่มีสิทธิประโยชน์") |

### G2. Per-screen special elements (เฉพาะ 6 หน้านี้)

**Dashboard** (`renderDashboard`)
| เดิม | → ใหม่ | กันพัง |
|---|---|---|
| balance block (`#wf-balance`, `#wf-balance-group`) | `.screen-header--brand` พื้น `--primary` + ยอด 30px | **คง id `wf-balance*`, `wf-cc-balance*`** (JS เขียนค่า) |
| net sparkline (`.mt-net-sparkline`, `.mt-net-spark-path`) | คงกราฟ แต่ใส่ในการ์ดขาว radius 16 | คง path/viewBox/`.nw-chart-*` |
| summary banner (`.mt-summary-banner-stats`) | `.bento-card` ×2 รายรับ/รายจ่าย | formatter เดิม |
| quick actions | 4 icon วงกลม | `onclick` `openAddTx` ฯลฯ |

**Add-tx** (`_renderAddTxDetail`)
| เดิม | → ใหม่ | กันพัง |
|---|---|---|
| `.type-tabs`/`.type-tab` | สี active ตามชนิด (จ่าย แดง/รับ เขียว/โอน ฟ้า) | `onclick="App._setTxType()"`, class `type-{v}` |
| `.amount-summary-card` | ตัวเลข 38px สีตามชนิด = พระเอก | id/โครงเครื่องคิดเลข, reward preview |
| select/inputs (`#tx-channel/-wallet/-towallet/-merchant/-date/-note`) | `.form-input` จัดกลุ่ม | **คง id ทั้งหมด + `onchange`/`oninput`** |
| flag pills (`.flag-pill`) | pill `.seg-pill`-like | `onclick="App._toggleTxFlag()"` |

**Wallets** (`renderWallets`)
| เดิม | → ใหม่ | กันพัง |
|---|---|---|
| header สรุป | `.screen-header--brand` + bento สินทรัพย์/หนี้สิน | คงค่าที่ดึงจาก `_ledgerFlows` |
| wallet tab bar (`.wallet-tab-bar`) | `.seg-pill` | once-injection guard → `.wallet-tab-bar?.remove()` ก่อน guard |
| wallet card | `.wallet-card-colored` + `--wallet-color/-2` | **ห้าม inline `background:`** ตรง (ดู CLAUDE.md) |
| badge บัตรครบกำหนด | badge `--expense` | logic วันครบกำหนดเดิม |

**CC Detail** (`openCCDetail`)
| เดิม | → ใหม่ | กันพัง |
|---|---|---|
| การ์ดบัตร | gradient `--dark-card` navy + ยอดค้างเด่น | `.cc-detail-screen` (JS อ่านค่า reward จาก DOM, line 149) |
| `.reward-grid`/`.reward-tile` | bento 3: วงเงิน/ใช้ไป%/แต้ม | **คง `.reward-grid .reward-tile strong`** (JS query) |
| รอบบิล | progress `--primary` + ช่วงวันที่ | ใช้ `getCardStatement` เดิม ไม่คำนวณใหม่ |

**CC Benefits** (`openCCBenefitScreen`, reward rules)
| เดิม | → ใหม่ | กันพัง |
|---|---|---|
| สรุปคะแนน/เงินคืน | การ์ด `--purple` | formatter คะแนน `formatPointsWithEstimatedValue` |
| `.reward-rule-results` | การ์ดต่อกฎ + badge ชนิด (เงินคืน/แต้ม/ส่วนลด) | `onclick` แก้/ลบกฎ, empty state เดิม |
| เพดาน/เดือน | progress `--income` | logic cap เดิม (`openBenefitCapBreakdownSheet`) |

**Reports** (`renderReports`, `setRptView`)
| เดิม | → ใหม่ | กันพัง |
|---|---|---|
| chips 7 มุมมอง | `.seg-pill` | `onclick="App.setRptView()"`, ค่า `rptView` 7 ตัว |
| AI Coach insight | `.ai-bar` บนสุด | ข้อมูลจาก insight engine (line 3470) |
| `.report-category-title` + กราฟ | การ์ดขาว radius 16 + `.list-card` หมวด | คง `.nw-chart-*`, โครงกราฟ |

> **วิธีใช้:** ก่อนแก้หน้าใด — (1) เปิด G1 ทำตามทุกแถวที่หน้านั้นมี (2) ถ้าหน้าอยู่ใน G2 ทำ element พิเศษเพิ่ม (3) grep id/onclick ในคอลัมน์ "กันพัง" ของหน้านั้นยืนยันว่าไม่ถูกแตะ

---

## H. Open Questions & Gaps (จากการวิเคราะห์ก่อนเริ่ม)

> เรื่องที่ spec/plan แรกยังไม่ได้คิด. ✅ = ตัดสินใจแล้ว · ⬜ = ยังต้องคิด/ทำตอนเฟส 0

### H1. ตัดสินใจแล้ว (lock เข้าสเปก)
| # | เรื่อง | Decision | งานที่ตามมา |
|---|---|---|---|
| 1 | **ระบบไอคอน** | ✅ **Icon font** (self-host) | เลือก/subset webfont (แนะนำ Tabler `.woff2`), วางใน `assets/`, เพิ่มเข้า SW cache + bump. CSP `font-src 'self'` รองรับแล้ว. emoji คงไว้สำหรับข้อมูลผู้ใช้ (ดู spec §5) |
| 2 | **Rollout** | ✅ **Gate หลัง flag แล้ว flip พร้อมกัน** | สร้าง flag (เช่น `S.settings.uiV2` หรือ build flag) ครอบทุก PR; production เห็นของเก่าจน redesign ครบ แล้วเปิดทีเดียว (ดู spec §0) |
| 3 | **สีผู้ใช้ตั้งเอง** | ✅ **ใช้ได้แค่ dot เล็ก ห้ามพื้นใหญ่** | แก้จุด `style="background:${color}"`/box-shadow (app_v2.js ~1669,1691,2694) → dot (ดู spec §3.8) |

### H2. ต้องทำ/นิยามในเฟส 0 (ก่อนหรือระหว่างสร้าง shared shell)
| # | เรื่อง | สิ่งที่ต้องทำ |
|---|---|---|
| 4 | **iOS safe-area + theme-color** | header สีต้องลากถึง `safe-area-inset-top`; อัปเดต `theme-color` (`#meta-theme`, applyTheme ~1147) ให้ตรงสี header ต่อหน้า; sync boot skeleton bg (`#EEF6FF` ใน index.html) กับ `--bg` |
| 5 | **hideMoney (blur)** | ตัวเลขก้อนใหญ่ใน `.screen-header--brand`/`.bento-card` ต้องรับ class blur เดิม — ระบุ element ที่ต้อง mask |
| 6 | **State matrix ต่อ component** | นิยาม: empty (ผู้ใช้ใหม่ทุกหน้า), loading (skeleton มีแล้ว line 6942 — restyle), error/offline (API crypto/gold/fx ล่ม), overflow (ไทยยาว/เลขใหญ่) สำหรับ `.list-card`/`.bento-card`/header |
| 7 | **Multi-currency** | กฎ format/จัดแนวเมื่อ THB+USD+crypto+gold อยู่ด้วยกัน (ใช้ formatter เดิม ~482 จุด) |
| 8 | **Dark mode พื้นสีแบรนด์** | ระบุ header สี + wallet gradient ในโหมดมืด: คงสด หรือหรี่ |
| 9 | **Chart token system** | สี/แกน/เส้น grid/empty-chart รวมสำหรับ reports bar·line, dashboard sparkline (`.nw-chart-*`), crypto, gold |
| 10 | **Contrast a11y** | ขาวบนเขียว `#16A34A` ตก WCAG (~2.9:1) → header/card เขียวที่ใช้ตัวอักษรขาวต้องปรับ (เข้มขึ้น/เพิ่ม overlay) |

### H3. Process (ตั้งระบบก่อนไล่หน้า)
| # | เรื่อง | สิ่งที่ต้องทำ |
|---|---|---|
| 11 | **Visual regression QA** | `node --test` เป็น regex จับ visual ไม่ได้ → ตั้ง screenshot baseline อย่างน้อย 5 route + flow หลัก (เทียบก่อน/หลังแต่ละ PR) |
| 12 | **Motion + perf budget** | นิยาม transition (sheet/page/skeleton→content) + `prefers-reduced-motion`; ตั้งงบ perf (render innerHTML ไฟล์ 24k บรรทัด, ระวัง gradient/shadow flash) |
