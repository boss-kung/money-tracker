# ผลการล้างโค้ดหน้าตาเดิม (Legacy Cleanup)

สรุปผลของแผนใน [`LEGACY_CLEANUP_PLAN.md`](LEGACY_CLEANUP_PLAN.md) หลังครบ Phase 0–6. Calm Minimal เป็นหน้าตาเดียวของแอป ไม่มี flag `ui-v2`, `uiV2`, `?uiv2=` หรือ `isCalm*()` เหลือในโค้ดที่รันจริง

## ตัวเลขก่อน/หลัง (Phase 3–5)

ก่อน = commit ก่อนเริ่ม Phase 3 (`da36c1b`), หลัง = ปัจจุบัน

| ไฟล์ | บรรทัดก่อน → หลัง | ไบต์ก่อน → หลัง |
| --- | --- | --- |
| `app_v2.js` | 30,154 → 25,708 | 1,941,899 → 1,550,626 |
| `split_bill.js` | 2,414 → 1,778 | 145,009 → 103,087 |
| `auth_sync.js` | 2,412 → 2,227 | 126,338 → 111,639 |
| `loans_v2.js` | 735 → 489 | 45,377 → 30,132 |
| `notifications_v2.js` | 1,396 → 1,261 | 85,026 → 70,810 |
| `shortcut_capture.js` | 977 → 893 | 77,191 → 65,855 |
| `bnpl.js` | 864 → 800 | 54,907 → 48,254 |
| `app_lock.js` | 936 → 833 | 47,197 → 39,151 |
| `onboarding.js` | 286 → 200 | 18,790 → 12,664 |
| `style_v2.css` | 9,738 → 6,277 | 262,493 → 183,865 |
| `ui_v2.css` | 3,463 → 3,060 | 292,778 → 263,681 |

- Emoji ceiling ใน `app_v2.js`: 535 → 251 → 98 (`tests/emoji_ratchet.test.js` ปรับเพดานตามจริง); r226 เปลี่ยนไอคอนที่โค้ดเลือกเอง (รายการ upcoming, empty state, ประเภทสิทธิพิเศษ, ข้อความ Ask, เกรดการเงิน, ตัวเลือกบัตรและร้านค้าในหน้าเพิ่มรายการ) เป็น key ของ `MTIcons` และ 5 ไฟล์เหลือ 0
- `tests/legacy_ratchet.test.js`: ทุกไฟล์ที่รันจริงเป็น 0 ไฟล์ใหม่เริ่มที่ 0 จึงเพิ่มทางแยกใหม่ไม่ได้
- CSS: ลบประมาณ 1,000 rules และ 11 `@keyframes` ที่ไม่มี class ใดถูก emit (Phase 5) พร้อม pixel diff เท่า baseline ใน light, dark, 130% และ iPad
- ปุ่ม: `btn btn-primary` / `btn-secondary` / `btn-outline` / `btn-danger` / `btn-sm` ทุกจุดย้ายไป `cm-btn` (`ghost`, `danger-soft`, `danger`, `sm`) แล้วลบ rule `.btn*` ทั้งหมด (r224) pixel diff เท่า baseline ทั้ง 4 แบบ
- CSS ที่ฉีดจาก JS: ลบ `#sb-styles` (`split_bill.js`) และ style ที่ `app_v2.js` ฉีดเอง (ตัวบอก back gesture + แถบแท็บ More); ส่วนที่ยังใช้จริง (ปุ่มกลับ 44px, กดค้างไม่เปิด callout ของ iOS) ย้ายไป `ui_v2.css` (r225) pixel diff เท่า baseline ทั้ง 14 run (4 layout + 10 state)
- ตัวส่งต่อ `foo() { return fooCalm() }` (r227): helper ที่ถูกเรียกจากที่เดียวกลายเป็นฟังก์ชันสาธารณะเอง (`App.openCategoryForm`, `App.openAskMyMoney`, `App.openPlanningLab`, ขั้นตอน rule wizard `_ccbrStepNHtml`, ขั้นตอน Split bill `_sbStepN` ฯลฯ) และ helper ที่เหลือใน `app_lock.js`, `auth_sync.js`, `shortcut_capture.js` ไม่มีคำว่า Calm ในชื่อ: ตัวส่งต่อบรรทัดเดียวลดจาก 37 เหลือ 3; pixel diff เท่า baseline ทั้ง 14 run
- ทาง fallback หน้าตาเดิมที่ Calm ไม่เคยไปถึง (r226): modal / การ์ด / overlay เดิมของ BNPL, `App._walletCard`, แบนเนอร์บันทึกแต้มซ้ำ, alert สิทธิพิเศษบนหน้าแรก, ตัวฉีดการ์ด token ของ Shortcut และ body สรุปเดือนแบบเดิม

## ที่ตั้งใจเก็บไว้

- guard `typeof App?.askX === 'function'` ใน `auth_sync.js`: ใช้ตอนโค้ดรันก่อน `app_v2.js` โหลด (มี fallback เดิม)
- `App._applyCalmChrome`: เปลี่ยนปุ่มข้อความ ← / ✕ เป็น glyph ใต้ shell กลาง ไม่ใช่ทางแยกของหน้าตา
- wrapper ที่เตรียมข้อมูลก่อนเรียก helper `*Calm(...)` (เช่น `openSplitBillDetail`, `openRepaymentForm`, `openCustomNotificationRulesScreen`) และตัวส่งต่อ 3 จุดที่ส่ง argument คงที่ (`renderSetup` → `startSetupCalm('new')`, `showVaultLockedSheet`, `showRecoveryKeySheet`): helper แยกงานจริง ไม่ใช่ชื่อซ้ำ
- ฟังก์ชันที่ไม่มีผู้เรียกแต่ตั้งใจเก็บ: `debugDashboardCreditAlerts`, `debugBenefitRule` (เรียกจากคอนโซล), `doGet` (Apps Script), `parseQuickCapture`

## ยังไม่ได้ทำ

- CSS ที่ class ยังถูก emit แต่ crawl ไปไม่ถึง และการทบทวน `!important` ใน section Calm (ต้องเพิ่ม state เข้า crawl ก่อน)

## Phase 6

- การ์ด DEMO ใน More → ตั้งค่า เป็นกลุ่ม Calm (`cm-label` + `cm-card` + `cm-row`); `removeAiSurfaces` เหลือเฉพาะ selector ของ Calm
- `ui_v2_preview.html`: ลบส่วน Legacy Calm Banking (`v2-*`) และปุ่ม Toggle ui-v2
