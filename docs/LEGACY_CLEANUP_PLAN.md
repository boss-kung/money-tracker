# แผนเก็บกวาดโค้ดหน้าตาเดิม (Legacy clean-up) หลังเปลี่ยนเป็น Calm Minimal

วันที่ 4 ธันวาคม 2026 · วัดจาก `main` ที่ release `2026.12.04-bnpl-calm-r217` (merge ของ PR #89) · สถานะ: **แผน รออนุมัติก่อนลงมือ**

เอกสารนี้ต่อจาก [UI_REDESIGN_PLAN.md](UI_REDESIGN_PLAN.md) (Calm ครบทุกจอและเป็นค่าเริ่มต้นตั้งแต่ r209) และไม่ซ้ำกับ [CODE_CLEANUP_PLAN.md](CODE_CLEANUP_PLAN.md) ซึ่งเป็นงานลดงานซ้ำด้าน performance หลักการ "แยกโค้ดก่อนตัดสินใจลบ" ในเอกสารนั้นยังใช้ทุกข้อ

## 1. เป้าหมายและขอบเขต

**เป้าหมาย:** ให้ Calm Minimal เป็นหน้าตาเดียวของแอป ลบทางแยก flag-off ทั้งหมด รวมถึงโค้ด, CSS, test และเครื่องมือที่มีไว้ให้หน้าตาเดิมเท่านั้น และต้องไม่เปลี่ยนหน้าตา พฤติกรรม หรือข้อมูลการเงินที่ผู้ใช้เห็นใน Calm วันนี้

**อยู่ในขอบเขต**
- สวิตช์ `S.settings.uiV2`, `?uiv2=`, `App.setUIV2`, accent picker เดิม
- จุดแยก Calm/เดิม 341 จุดใน 10 ไฟล์ และโค้ดหลังจุดแยกเหล่านั้น
- ฟังก์ชัน 64 ตัวที่จะไม่มีผู้เรียกเมื่อทางแยกหายไป
- hook/selector ที่เล็ง class ของหน้าเดิม, CSS ที่ใช้กับหน้าเดิมเท่านั้น, CSS/overlay ที่ JS ฉีดเข้าไป
- test ที่ยืนยัน markup เดิม, การ์ด DEMO, หน้า preview และเอกสาร

**นอกขอบเขต** (ดู §8): แยก `app_v2.js` เป็น module, รวม wrapper chain, เปลี่ยนชื่อฟังก์ชัน `*Calm`, emoji ที่อยู่ในตารางข้อมูล (ตาม [EMOJI_ICON_MIGRATION.md](EMOJI_ICON_MIGRATION.md)), ออกแบบหน้าจอใหม่

**ข้อห้าม:** ไม่แก้ Ledger, schema ของ Storage หรือรูปแบบ backup; ไม่ลบ key เดิมใน settings; ไม่ skip/ปิด test เพื่อให้ผ่าน; ไม่ลดความเข้มของ test ด้าน security หรือ escaping (ให้ย้ายไปตรวจทาง Calm แทน)

## 2. หลักฐานที่วัดได้

วัดด้วย parser จริง (acorn/postcss), dry run บนสำเนา repo และ crawl ด้วย Playwright (demo, 440×956) ครอบคลุม 98 จอ และ 223 action (ปุ่มละหนึ่ง action ต่อฟังก์ชัน) ทั้ง Calm light, Calm dark และหน้าเดิม (`?uiv2=0`) **ไม่มี page error ทั้งสามรอบ** วิธีวัดอยู่ใน §9

### 2.1 สวิตช์ปัจจุบัน

| ส่วน | ที่อยู่ | หน้าที่ |
| --- | --- | --- |
| `_uiV2Force` จาก `?uiv2=0/1` | `app_v2.js:1406-1410` | บังคับเปิด/ปิด เฉพาะการโหลดครั้งนั้น |
| `applyTheme()` | `app_v2.js:1446-1450` | toggle class `ui-v2` (`S.settings?.uiV2 !== false`) และตั้ง `--primary` จาก `accentColor` เมื่อปิด Calm |
| `App.setUIV2(on)` | `app_v2.js:2739-2747` | บันทึก `S.settings.uiV2` |
| `App.setAccent(color)` | `app_v2.js:1763` | เรียกจาก accent picker ใน More หน้าเดิมเท่านั้น (`app_v2.js:29093`) |
| `<html class="ui-v2">` แบบ static | `index.html`, `demo/index.html`, `ui_v2_preview.html` | ให้ Calm แสดงตั้งแต่ก่อน JS โหลด |
| `setThemeMode` เขียน `S.settings.darkMode` | `app_v2.js:1758` | เขียนไว้ให้ "จอหน้าเดิมและแอปรุ่นเก่า" อ่าน |

### 2.2 จุดแยกและขนาดโค้ดหน้าเดิม

มี **341 จุด** ใน 10 ไฟล์ (เช็ก `classList.contains('ui-v2')`, helper `isCalm*` 24 ตัว และตัวแปร `calm*` ที่มาจากสองอย่างนี้)

| รูปแบบ | จำนวน | ทำอะไรตอนลบ |
| --- | ---: | --- |
| `if (calm) return calmX()` แล้วตามด้วยโค้ดเดิม | 133 | ลบโค้ดที่ตามมา เหลือ `return calmX()` |
| `calm && x` (ส่วนเสริมของ Calm) | 98 | เหลือ `x` |
| `calm ? A : B` | 66 | เหลือ `A` |
| `if (calm) {…} else {…}` | 5 | เหลือ block แรก |
| `if (!calm) {…}` / `calm \|\| x` | 12 | ลบ block / `x` |
| เพิ่มเฉพาะ Calm (`if (calm) el.add…`) | 2 | ถอด if |
| **ผสมกับเงื่อนไขอื่น** (แก้ด้วยมือ ดูภาคผนวก B) | 25 | เช่น `calm && S.rptView === 'networth'` → `S.rptView === 'networth'` |

| ไฟล์ | จุดแยก | บรรทัดที่ตายเมื่อลบ (ทางแยก + ฟังก์ชันที่ตายตาม) | ทั้งไฟล์ |
| --- | ---: | ---: | ---: |
| `app_v2.js` | 240 | 3,566 (11.8%) | 30,157 |
| `split_bill.js` | 15 | 628 (26%) | 2,415 |
| `loans_v2.js` | 5 | 240 (33%) | 736 |
| `auth_sync.js` | 15 | 144 | 2,413 |
| `notifications_v2.js` | 5 | 126 | 1,405 |
| `shortcut_capture.js` | 8 | 88 | 978 |
| `app_lock.js` | 19 | 84 | 937 |
| `onboarding.js` | 12 | 73 | 287 |
| `bnpl.js` | 13 | 68 | 865 |
| `shortcut_profiles.js` | 9 | 8 | 603 |
| **รวม** | **341** | **5,025** | |

- โค้ดหลังทางแยกโดยตรงมี 3,951 บรรทัด อีก 64 ฟังก์ชันจะไม่มีผู้เรียกเมื่อทางแยกหายไป (คำนวณสองรอบจนนิ่ง: รอบแรก 50 ตัว รอบสอง 14 ตัว) รายชื่ออยู่ในภาคผนวก A
- ไม่มี function declaration ในโค้ดเดิมที่ฝั่ง Calm อ้างถึง (hoisting) ที่เจอมีแค่ `row`/`pane` ซึ่งเป็น local ภายใน `App.renderMore` และฝั่ง Calm ไม่ได้ใช้
- App method ที่ถูกกำหนดซ้ำมี 30 ตัว ทุกตัวเป็น wrapper chain ที่เก็บตัวก่อนหน้าไว้เรียกต่อ จึงไม่ใช่โค้ดตาย ห้ามลบตัวฐาน (ดู §7)

### 2.3 Dry run: ลบจริงบนสำเนาแล้วดูว่าอะไรพัง

| การทดลองบนสำเนา (`git archive`) | ผล |
| --- | --- |
| ใส่ `throw` ไว้ต้นทุกทางแยกเดิม (tripwire) | test 25 ไฟล์วิ่งเข้าโค้ดหน้าเดิมตอน runtime เพราะ VM ไม่ได้ตั้ง `ui-v2` (รายชื่อในภาคผนวก C) |
| ลบเฉพาะทางแยก | `node --check` ผ่านทุกไฟล์ · `app_v2.js` 30,157 → 27,433 บรรทัด · test พัง 74 ข้อใน 55 ไฟล์ |
| ลบทางแยก + 64 ฟังก์ชันที่ตายตาม | `app_v2.js` → 26,784 (−3,373), `split_bill.js` 2,415 → 1,806, `loans_v2.js` 736 → 505, `auth_sync.js` 2,413 → 2,277, `app_lock.js` 937 → 859 · test พัง 102 ข้อใน 58 ไฟล์ |
| เปิดสำเนาที่ลบทั้งหมดแล้วด้วย crawl ชุดเดียวกัน (Calm light) | 98 จอ + 223 action **page error = 0** (ยืนยันแล้วว่า browser โหลดไฟล์ที่ถูกลบจริง เช่น `App.archiveGoal` เป็น `undefined`) |

test ที่พังเพิ่มในรอบที่สอง (29 ข้อ) เกิดจาก test ที่ตัด source ด้วยชื่อฟังก์ชันเป็นจุดเริ่ม/จบ เช่น `derived_app_runtime.test.js` (23 ข้อ) และ `commit_result_enforcement.test.js` มี test ที่ตัด source แบบนี้ราว 12 ไฟล์ ต้องย้าย marker ใน PR เดียวกับที่ลบฟังก์ชัน

### 2.4 CSS (crawl Calm light + dark เทียบกับหน้าเดิม + ตรวจ class แบบ static)

"ตาย static" หมายถึงทุก selector ใน rule อ้าง class ที่ไม่มีโค้ดที่ยังมีชีวิตสร้างอีกแล้ว วันนี้โค้ดสร้าง class 1,917 ชื่อ ในนั้น 361 ชื่อมีแต่โค้ดที่จะตายเป็นผู้สร้าง วิธีนี้พลาดได้ประมาณ 1% กับ class ที่ไม่มีขีดและต่อด้วย template (`del`, `lg`, `light`) จึงใช้คู่กับ coverage และ pixel diff เสมอ

| | `style_v2.css` | `ui_v2.css` |
| --- | --- | --- |
| ทั้งหมด | 1,768 rules / 211.5 KB | 2,327 rules / 228.8 KB |
| ตรงกับ Calm (light/dark) | 378 / 52.6 KB | 1,057 / 108.7 KB |
| ตรงเฉพาะหน้าเดิม | 668 / 75.2 KB (ตาย static 394 / 43.4 KB) | 2 |
| ไม่ตรงเลยและตาย static | 237 / 27.8 KB | 396 / 33.2 KB |
| ไม่ตรงเลยแต่ class ยังมีชีวิต (state ที่ crawl ไปไม่ถึง) | 485 / 55.9 KB | 872 / 86.8 KB |

- `ui_v2.css` บรรทัด 1-1146 คือชุด "Calm Banking + AI Bento" ที่ปลดระวางแล้ว มี 538 rules (49 KB) และยัง**ตรงกับ Calm อยู่ 53 rules** ส่วน Calm section มี `!important` 93 จุด ส่วนหนึ่งมีไว้เพื่อชนะ rule ชุดเก่า
- CSS ที่ JS ฉีดเอง ซึ่ง coverage ข้างบนไม่นับ: `app_v2.js:29303` (ปุ่ม back + แถบ More tab) และ `split_bill.js:2407` (`#sb-styles`)
- overlay หน้าเดิมที่ฉีดตอนโหลดเสมอ: `BNPL.ui.injectOverlays()` (`bnpl.js:825`, modal จ่าย/แก้ไขแบบเดิม)

### 2.5 hook และ selector ที่ไม่มีวันตรงเมื่อหน้าเดิมหายไป

- **17 selector ไม่มีวันตรงอีก** เช่น animation hooks บน `.mt-net-card`, `.mt-wallet-mini`, `.insight-body`, `.list-item/.recurring-item`, `injectWalletAvailabilityRows` (`.wallet-card`), แถบ `.wallet-tab` และ deep link ของ notification (ดู §3.1)
- **16 selector มีครึ่งที่ตาย** เช่น `.s-value, .cm-row-value` ให้ตัดเหลือแต่ครึ่ง Calm
- รายการเต็มอยู่ในภาคผนวก D

### 2.6 Emoji หลังลบ (ตัวเลขใหม่ของ emoji ratchet)

| ไฟล์ | วันนี้ | หลังลบ |
| --- | ---: | ---: |
| `app_v2.js` | 535 | 310 |
| `split_bill.js` | 26 | 2 |
| `loans_v2.js` | 17 | 0 |
| `onboarding.js` | 9 | 0 |
| `notifications_v2.js` | 7 | 0 |
| `bnpl.js` | 5 | 3 |
| `shortcut_profiles.js` | 2 | 0 |

emoji ที่เหลือใน `app_v2.js` ส่วนใหญ่อยู่ในตารางข้อมูล เช่น `EMOJIS` 31, `CAT_ICONS_*` 41, `MERCHANT_ICONS` 24, `ASK_TILE_CALM` 28 และข้อความตอบของ `buildAskAnswer` 61 ซึ่งเป็นงานของ EMOJI_ICON_MIGRATION ไม่ใช่งานนี้

### 2.7 ตัวแปลง markup ตอน runtime (bridge)

`App._applyCalmChrome` (`app_v2.js:3013`) กับ MutationObserver ที่เฝ้า `document.body` ทั้ง subtree แปลงปุ่ม `←`/`✕`/`×` แบบข้อความให้เป็น glyph ตอนนี้มีปุ่มแบบนี้ 74 จุด แต่ 70 จุดอยู่ในโค้ดตาย เหลือ 4 จุดในโค้ดที่ยังใช้ แก้ 4 จุดนี้ให้สร้าง glyph เองแล้ว bridge และ observer ก็ลบได้ทั้งคู่

## 3. สิ่งที่พบระหว่างสำรวจ และต้องจัดการก่อนลบ

### 3.1 ช่องว่างจริงใน Calm (แก้ก่อน ใน Phase 1)

| จุด | อาการ | ทางแก้ |
| --- | --- | --- |
| Notification deep link `open=creditCards` (`notifications_v2.js:1369`) | หา `.wallet-section-block` / `.wallet-section-title` ซึ่ง Calm ไม่มี จึงไม่เลื่อนไปที่กลุ่มบัตรเครดิต | ใส่ `data-wallet-group` ที่หัวกลุ่มใน `App._renderWalletsCalm` แล้วให้ deep link เล็งตัวนั้น พร้อม test |
| ปุ่มหมวด "เงินสด" / "การลงทุน" บนหน้าแรกของ Calm (พบตอนแก้ Phase 1) | เรียก `App._scrollToWalletSection('wallet-anchor-*')` แต่ Calm ไม่มี anchor จึงเปิดหน้ากระเป๋าแล้วไม่เลื่อน | ทางแก้เดียวกัน: anchor id บนหัวกลุ่ม และ `_scrollToWalletSection` สลับไปแท็บ "ทั้งหมด" ถ้ากลุ่มอยู่นอกแท็บที่เปิด (**ทำแล้วใน Phase 1**) |

### 3.2 hook ที่ต้องยืนยันว่า Calm ทำแทนแล้ว ก่อนลบ (ตรวจใน PR ของส่วนนั้น)

| hook | ที่อยู่ | สิ่งที่ต้องยืนยันใน Calm |
| --- | --- | --- |
| `injectWalletAvailabilityRows` | `app_v2.js:958` | แถววงเงินคงเหลือของบัตรแสดงในแถว wallet แบบ Calm แล้ว |
| empty state ของรายการ | `app_v2.js:21647` | ผลค้นหาว่างใช้ `cm-empty` และล้างตัวกรองได้ |
| empty state รายรับในรายงาน | `app_v2.js:21907` | มุมมองรายรับตามหมวดของ Calm มี empty state ของตัวเอง |
| animation hooks (`.mt-net-card`, `.mt-wallet-mini`, `.insight-body`, insight rows, `.reward-grid`) | `app_v2.js:26877-28431` | ใน Calm ไม่ทำอะไรอยู่แล้ว ลบได้โดยไม่เปลี่ยนพฤติกรรม |

### 3.3 จอ Calm ที่เข้าได้จากลิงก์หน้าเดิมเท่านั้น

`openScenarioLabCalm` (`app_v2.js:25909`) เข้าได้ทาง `App.openScenarioLab()` เท่านั้น และลิงก์นั้นอยู่ใน `App._financeJourneyLinks` ของหน้าเดิม ฝั่ง Calm มีแท็บ "ลอง" ใน `openLifePlanningCalm` แทนอยู่แล้ว **ข้อเสนอ:** ลบทั้งคู่ (ดูข้อตัดสินใจ D3)

### 3.4 test ด้านพฤติกรรมที่ผูกกับ markup เดิม (ต้องย้ายไปตรวจทาง Calm ห้ามลบทิ้ง)

ตรวจแล้วว่า Calm ทำพฤติกรรมเหล่านี้ได้ครบ จึงย้าย assertion ไปที่โค้ด Calm ได้เลย
- นับแถวที่นำเข้าไม่ได้: Calm แสดง badge บนแถวรายการและรวมเหตุผลเป็นกลุ่ม (`openImportPreviewCalm`)
- Shortcut token: กิจกรรมล่าสุด (`shortcut_capture.js:760`)
- Shortcut: pill "อาจซ้ำ" (`shortcut_capture.js:680`)
- auth gate: ทางเข้าเดโม (`auth_sync.js:1755`)
- เป้าหมาย: เก็บถาวรผ่าน segment สถานะในฟอร์ม
- กฎแจ้งเตือน: ปุ่มทดสอบในฟอร์ม
- Split: เปลี่ยนชื่อคนผ่าน action sheet
- เหตุผล feedback คำแนะนำ: `openFeedbackReasonCalm`

test ที่ยังไม่ได้ไล่ (`auth_sync_security`, `auth_sync_deadline`, `split_bill_static` ส่วน jsArg, `cc_benefit_rule_sheet_static`, `credit_card_benefits_runtime`) ให้ยืนยันใน PR ของส่วนนั้น ถ้า Calm ขาดอะไร ให้หยุดและทำ PR แก้ช่องว่างก่อน

### 3.5 ความเข้ากันได้ของข้อมูล

`S.settings.uiV2`, `accentColor` และ `darkMode` อยู่ใน backup และ cloud sync แล้ว
- **คง key ทั้งหมดไว้**
- หยุดอ่าน `uiV2` และ `accentColor`
- **ยังเขียน `darkMode` ต่อ** เพราะเครื่องที่ยังเปิดแอปรุ่นเก่าจาก cache อ่านค่านี้อยู่
- การ import backup เก่าที่มี `uiV2:false` ต้องผ่านตามเดิมและไม่มีผลใด ๆ

## 4. ข้อตัดสินใจ (พร้อมข้อเสนอ)

| # | เรื่อง | ข้อเสนอ |
| --- | --- | --- |
| D1 | เก็บ class `ui-v2` บน `<html>` และ prefix `.ui-v2 ` ใน selector ไว้ไหม | **เก็บ** ถ้าเอาออกต้องแก้ selector ราว 2,300 ตัวโดยผู้ใช้ไม่ได้อะไรเพิ่ม และ specificity จะเปลี่ยนทั้งระบบ ให้ `applyTheme` ใส่ class เสมอและเอาการ toggle ออก |
| D2 | ลบ `?uiv2=0` และ `App.setUIV2` | **ลบใน Phase 2** หลังเก็บ baseline แล้ว เพราะไม่ต้องเทียบกับหน้าเดิมอีก |
| D3 | Scenario Lab แบบจอแยก | **ลบ** (`openScenarioLab`, `openScenarioLabCalm`) แท็บ "ลอง" ใน Calm ทำหน้าที่นี้แล้ว |
| D4 | สีเน้น (accent) | **ลบ UI และ setter** เก็บ key ในข้อมูลไว้ Calm ใช้ `--primary` ค่าเดียวตาม spec |
| D5 | ระดับการลบ CSS | ลบอัตโนมัติเฉพาะ rule ที่ "ไม่ตรงใน crawl **และ** ตาย static" ที่เหลือต้องเพิ่ม state เข้า crawl หรือรีวิวก่อน |
| D6 | การ์ด DEMO ใน More → ตั้งค่า | **ทำเป็นกลุ่ม Calm** (`cm-label` + แถว `cm-row`) และ**ทำ mockup ก่อน**ตามกติกา |

## 5. กติกาของทุก PR

1. **หนึ่งส่วนต่อ PR** ตามตารางใน §6 ส่วนใหญ่ของ diff ต้องเป็นการลบ
2. **โค้ด Calm ต้องไม่เปลี่ยนแม้แต่ตัวอักษร** แก้ได้เฉพาะตัวส่งต่อ ดังนี้
   - `if (isCalmX()) return f()` → `return f()`
   - `calm ? A : B` → `A`
   - `calm && x` → `x`
   - ลบ helper `isCalmX` และตัวแปร `calm` เมื่อไม่มีผู้ใช้แล้ว
3. **ไม่ลบตัวฐานของ wrapper chain** ลบได้เฉพาะทางแยกเดิมที่อยู่ข้างใน
4. **test**
   - ลบได้เฉพาะ assertion ประเภท "flag off keeps legacy"
   - assertion ด้านพฤติกรรม/security/escaping ต้องย้ายไปที่ทาง Calm
   - test ที่วิ่งใน VM ให้ใช้ helper `calm_env` (Phase 0)
   - ย้าย marker ของ test ที่ตัด source ตามชื่อฟังก์ชันใน PR เดียวกัน
5. **ไม่แตะ CSS ใน Phase 3** ทำทีเดียวใน Phase 5 หลัง JS นิ่งแล้ว เพื่อให้การวัดว่า class ไหนยังมีชีวิตถูกต้อง
6. **ทุก PR bump release** (`release_manifest.js` + `node scripts/update-release-version.js`)
7. **rollback** = `git revert` merge commit นั้น ไม่มี data migration ใด ๆ

## 6. ลำดับงาน

รวมประมาณ 30 PR เรียงจากความเสี่ยงต่ำไปสูง โดยส่วนความปลอดภัยไว้ท้ายสุด

**รูปแบบ PR (ปรับตามที่ผู้ใช้ขอ):** รวมเป็น 1 PR ต่อ 1 เฟส ภายในแยก commit ต่อส่วนงาน (เช่น Phase 3 = 1 PR ที่มี 18 commit ตามตารางด้านล่าง) ทุก commit ต้องผ่าน gate ใน §6.1 ด้วยตัวเอง เพื่อให้ revert เฉพาะส่วนได้ และงบใน `tests/legacy_ratchet.test.js` ลดทีละ commit

### Phase 0: ตาข่ายกันพลาด (2 PR, ไม่เปลี่ยนแอป)

- **0.1 เครื่องมือวัด + test env**
  - commit เครื่องมือใน §9 ไว้ที่ `scripts/legacy-audit/` (dev-only ไม่อยู่ใน `coreAssets`)
  - commit รายชื่อ 98 จอสำหรับ crawl
  - เพิ่ม `tests/helpers/calm_env.js` สำหรับ VM: `document` ที่มี `ui-v2` และโหลด `icons_v2.js` ตัวจริง
  - ย้าย test ใน VM ที่ยังวิ่งเข้าโค้ดหน้าเดิมมาใช้ helper นี้ (ผลจริงดูใต้ภาคผนวก C): 5 ไฟล์ ได้แก่ `app_lock_reset`, `auth_notification_events`, `auth_sync_deadline`, `shortcut_capture_close_runtime`, `shortcut_capture_ui_static`
  - **ทำแล้ว (Phase 0.1):** สคริปต์วัดอยู่ที่ `scripts/legacy-audit/` พร้อม README และ gate ต่อ PR, `dry_run.js` คัดลอก working tree (ไม่ใช่ HEAD) เพื่อให้ทดสอบ test ที่ยังไม่ commit ได้
- **0.2 Legacy ratchet**
  - `tests/legacy_ratchet.test.js` เก็บงบต่อไฟล์ของจำนวนจุดแยกและฟังก์ชันที่ตายตาม (ตัวเลขใน §2.2) งบลดลงได้อย่างเดียว
  - ห้ามเพิ่ม `classList.contains('ui-v2')` ใหม่
- **baseline (เก็บนอก repo)**
  - screenshot 98 จอ + 223 action ทั้ง light, dark, ตัวอักษร 130% และความกว้าง iPad
  - CSS coverage และจำนวน page error (ตอนนี้ = 0)

### Phase 1: แก้ช่องว่างของ Calm (1 PR)

- **1.1** deep link `open=creditCards` ใน §3.1 พร้อม test

### Phase 2: ปิดสวิตช์ (1 PR)

- **2.1 แก้สวิตช์**
  - `applyTheme` ใส่ `ui-v2` เสมอ
  - ลบ `_uiV2Force`/`?uiv2`, `App.setUIV2`, การตั้ง `--primary` จาก accent และ `App.setAccent`
  - คง key ในข้อมูลตาม §3.5
- **boot guard:** ถ้าไม่มี `window.MTIcons` (ไฟล์ไอคอนโหลดไม่ขึ้น) ให้ไปทาง reload/rescue เดิม เพราะหลัง Phase 3 จะไม่มีทางถอยไปหน้าเดิมแล้ว
- **อัปเดต test:** `calm_readiness` ส่วน flag และ test ที่ใช้ `setUIV2`
- ผลคือโค้ดหน้าเดิมทั้งหมดเข้าไม่ถึงอีก งานใน Phase 3 จึงเป็นการลบโค้ดตายล้วน ๆ

### Phase 3: ลบทางแยกเดิมทีละส่วน (18 PR)

จำนวนบรรทัดเป็นค่าประมาณจาก inventory (ทางแยก + ฟังก์ชันที่ตายตาม) ทุก PR ทำตาม checklist ใน §6.1

| PR | ส่วน | ฟังก์ชัน/จุดหลัก | ~บรรทัด | test ที่ต้องแก้ |
| --- | --- | --- | ---: | --- |
| 3.1 | Shell + dialog | `toast`, `showConfirm`, `_emptyState`, `_headerB`; legacy `renderMore` (รวม accent picker, `secHdr`, `_sectionHeader`); แก้ปุ่ม `←` 4 จุด (`app_v2.js:4533`, `14662`, `22982`, `23631`) แล้วลบ `_applyCalmChrome` + observer; `.nav-fab-space` | 170 | calm_shell, calm_dialogs, calm_readiness, calm_more_screen, calm_header_motion |
| 3.2 | รายการ + เพิ่มรายการ | `_txRow`, `openTxDetailSub`, `_txDetailRowsHtml`, `_renderAddTxAmount`, `_renderAddTxDetail`/`optIcon`, `openDaySheet`, หมวด/ร้าน/ช่องทาง, emoji picker (`pickEmoji`, `toggleEmojiPanel`, `customEmoji`, `renderEditorEmoji`), hook `.empty-state` | 215 | calm_add_tx, calm_tx_detail, calm_transactions, calm_categories, transaction_list_ux_static, shortcut_capture_close_runtime |
| 3.3 | กระเป๋า + บัตรเครดิต | `renderWallets` (102), wallet detail/form, balance repair, `openCCDetail`/`_renderCCCycleContent` + `_renderCCCyclePager`/`_renderCCStatementPanel`/`_renderCCBenefitPanel`, `openCCPay`/`srcIcon`, `injectWalletAvailabilityRows`, `.wallet-tab`, `.wc-action-row` | 200 | calm_wallets_list, calm_wallet_detail, calm_wallet_form, calm_balance_repair, calm_cc_detail, calm_cc_pay_day_sheet |
| 3.4 | หน้าแรก | legacy `renderDashboard` (232: `v2-dash-greet`, `v2-month-nav`, `v2-ai-bar`, `v2-bento`, `v2-budget-*`, `v2-day-label`, `renderNetSparkline/Ring/Metric`), `injectDashboardUpcomingAlerts`, `injectDashboardPrivilegeAlerts`, hooks `.mt-net-card`/`.mt-wallet-mini`/`.insight-body`, fallback ใน `onboarding.js:64` | 250 | calm_home, dashboard_net_card_static, home_dialogs_calm |
| 3.5 | รายงาน | legacy `renderReports` (162: `compareText`, `buildSummaryCard`, `renderCategoryCard`, `renderMerchantCard`), `_showMonthlySummaryDetail`, hook flip ของ insight, fix empty state รายรับ | 180 | calm_reports, calm_reports_d3 |
| 3.6 | บิล + รายการประจำ | `openUpcomingBillsScreen`/form/reschedule, `buildUpcomingBillRow`, `reminderChip`, `toggleUpcomingReminderDay`, `billStatusPill`, `openUpcomingScreen`, recurring screen/form/actions, `postRecurringNow`, `showRecurringDeleteChoice`, ครึ่ง selector `.upcoming-bill-card`/`.recurring-item` | 275 | calm_bills, calm_recurring, recurring_delete_calm |
| 3.7 | งบ + เป้าหมาย | `openBudgetScreen`, `openGoalsScreen`, `openGoalForm`, `archiveGoal` | 75 | calm_budget, calm_goals, commit_result_enforcement (marker) |
| 3.8 | กฎสิทธิประโยชน์บัตร | wizard เดิม (`_ccbrRenderStep`, ขั้น 1-3, `_ccbrToggleChip`, dots/grid), overview, import, copy, rule transactions, cap breakdown | 400 | calm_benefits, calm_benefit_overview, rule_wizard_calm, cc_benefit_rule_sheet_static, credit_card_benefits_runtime |
| 3.9 | สิทธิพิเศษ + reward + ผ่อน | `openPrivilegesScreen`, `openPrivilegeDetailSheet`, `openPrivilegeUsedDialog`, `_renderPrivilegeCard`, `renderPrivilegeNoteHtml`, `openRewardLedgerScreen` (106), `recordActualRewards` (72), `openInstallmentCenter` | 480 | calm_privileges, privilege_note_link_static, calm_installments, derived_app_runtime (marker) |
| 3.10 | คริปโต + ลงทุน | `openCryptoPortfolioDetail`, holding/tx form, `createHoldingRow`, `_renderCryptoPresetResults` | 195 | calm_crypto |
| 3.11a | ผู้ช่วย: สรุปเดือน, Ask, coaching, memory | `openMonthlyReview` (159), `openAskMyMoney`, `openCoachingHub`, `openFinancialMemory`, `_renderFeatureHistory`, `saveRecommendationFeedbackReason` | 450 | calm_assistant, finance_app_background |
| 3.11b | วางแผน + labs + เงินร่วม | `openLifePlanning`, `openPlanningLab` (77), `openSharedFinanceDashboard`, `_finance*` 17 ตัว (ภาคผนวก A), `openScenarioLab` + `openScenarioLabCalm` (D3), `prefillLifePlan` | 560 | calm_planning, calm_shared_finance |
| 3.12 | ข้อมูล + ระบบ | `openImportPreview`, `_showHealthyBreakdown`, `openStorageDiagnostics`, `runDataHealthCheck` | 100 | import_dropped_rows_warning_static (ย้าย), calm_notifications_data |
| 3.13 | Loans + BNPL | `_renderLoanList/Detail/Form`, `_renderRepaymentForm`, `_walletOptions`, `_walletName`; BNPL `_planListHtml`, `_heroHtml`, modal เดิม + `injectOverlays` | 310 | calm_loans, bnpl_calm |
| 3.14 | Split bill | ขั้น `_sbStep1-6`, `openSplitBillDetail`/`Screen`/`PeopleScreen` เดิม, `stepHeader`, `navRow`, `stepBar`, `pName`, `pillBtn`, `_sbItemFormHtml`, `_sbSaveEditPerson` | 630 | calm_split_wizard, split_bill_static (ย้ายการตรวจ jsArg ไป Calm) |
| 3.15 | แจ้งเตือน + Shortcut + onboarding | `openNotificationRuleForm` (81), custom rules, `renderNotificationSettings`, `testCustomNotificationRule`; Shortcut inbox/token/review/guide/launcher, `amountLabel`, `tokenActivityMarkup`, `renderList`; `onboarding.js` `stepRow` | 300 | notification_lifecycle, calm_shortcut, shortcut_capture_feedback (4 ข้อ ย้าย), shortcut_capture_ui_static, shortcut_profiles_ui, calm_onboarding |
| 3.16a | App Lock | `legacyOverlay`, `keypadHtml`, `renderSettings`/`renderSetup` เดิม, จุดผสม 7 จุด | 85 | calm_app_lock, app_lock_reset |
| 3.16b | Auth + บัญชี | `renderAuthGate` เดิม, sheet ของ recovery key, vault locked, delete account, demo warning, จุดผสม 3 จุดใน `bindUi` | 145 | calm_auth_gate, calm_recovery_key, calm_delete_account, auth_sync_security, auth_sync_deadline, auth_gate_demo_entry_static, auth_notification_events |

ส่วน 3.16 แตะความปลอดภัย จึงต้องมี QA มือในเดโม/sandbox เพิ่ม:
- เข้าสู่ระบบ
- ล็อก/ปลดล็อก, ลืม PIN
- recovery key แสดง/กรอก
- ลบบัญชีด้วย OTP
- ข้อความ session หมดอายุ

#### 6.1 Checklist ของ PR ใน Phase 3

**ก่อนแก้**
1. รัน inventory ของส่วนนั้น ได้รายการจุดแยก, ช่วงที่ลบ และฟังก์ชันที่ตายตาม (ใส่ตัวเลขใน PR)
2. grep ทุกฟังก์ชันที่จะลบ ทั้งใน JS, HTML, demo, test (ทั้งผู้เรียกและ marker) และ `onclick` string
3. ยืนยันว่า Calm ทำแทนครบตาม §3.2/§3.4 ถ้าขาดให้หยุด แล้วทำ PR แก้ช่องว่างก่อน

**แก้**

4. ลบทางแยกเดิมและฟังก์ชันที่ตายตาม ยุบตัวส่งต่อตามกติกาข้อ 2 แก้จุดผสมด้วยมือ
5. ตัดครึ่ง selector ที่ตายในส่วนนั้น
6. แก้ test ตามกติกาข้อ 4

**ตรวจ**

7. `node --check` ไฟล์ที่แก้ และ `node --test tests/*.test.js` ผ่านทั้งหมด legacy ratchet ลดลง emoji ratchet ไม่เพิ่ม
8. crawl จอและ action ของส่วนนั้น: page error = 0, screenshot light/dark/130% ตรงกับ baseline ทุกพิกเซล (ถ้าต่าง ต้องอธิบายได้ว่าไม่ใช่การเปลี่ยนที่ผู้ใช้เห็น)
9. QA เดโมที่ 440×956 ในจอหลักของส่วนนั้น

**ส่งงาน**

10. bump release, เปิด PR พร้อมตัวเลขบรรทัดที่ลบ, merge และบันทึกผลใน `LEGACY_CLEANUP_RESULTS.md`

### Phase 4: กวาดรอบสุดท้ายฝั่ง JS (1 PR)

- เก็บ helper `isCalm*`, ตัวแปร `calm*` และจุดผสมที่ยังเหลือ
- legacy ratchet ต้องเป็น 0 และใน JS ต้องไม่เหลือการเช็ก `ui-v2` ยกเว้นใน `applyTheme`
- รัน inventory ซ้ำ: ต้องไม่เหลือฟังก์ชันที่ตายตาม

### Phase 5: CSS (4 PR, หลัง JS นิ่ง)

ทุก PR ใช้ gate: screenshot ตรงกับ baseline ทุกจอ/action ทั้ง light, dark, 130% และ iPad รายงานขนาดไฟล์ก่อน/หลัง

- **5.1 ชุดเก่าใน `ui_v2.css`** (บรรทัด 1-1146)
  - ลบ 485 rules ที่ไม่ตรงกับ Calm
  - 53 rules ที่ยังตรง: ถ้ามีผลจริงให้ย้ายเข้า Calm section ด้วย token ถ้าถูก override อยู่แล้วให้ลบ
  - ทบทวน `!important` ใน Calm section ทีละตัว ตัวที่มีไว้ชนะชุดเก่าเท่านั้นให้ลบ
- **5.2 `style_v2.css` ส่วนที่ตายแน่นอน**
  - rules ที่ตรงเฉพาะหน้าเดิมและตาย static (394 / 43.4 KB)
  - rules ที่ไม่ตรงเลยและตาย static (237 / 27.8 KB)
  - ลบเป็นชุดตาม section
- **5.3 rules ที่ class ยังมีชีวิตแต่ crawl ไปไม่ถึง** (485 + 872)
  - เพิ่ม state เข้า crawl ก่อน: ว่าง, error, offline, เปิดครั้งแรก, iPad/แนวนอน, reduced motion, ตัวอักษรใหญ่
  - ลบเฉพาะที่พิสูจน์ได้ว่าตาย ส่วนที่เหลือเก็บไว้
  - ใน `style_v2.css` ให้รวม rules ที่ตรงเฉพาะหน้าเดิมแต่ class ยังมีชีวิต (274 / 31.8 KB) เข้ากองนี้ด้วย
- **5.4 CSS ที่ JS ฉีด** (`app_v2.js:29303`, `#sb-styles`)
  - ย้ายส่วนที่ยังใช้เข้า `ui_v2.css` ด้วย token ส่วนที่เหลือลบ

### Phase 6: เดโม, preview, ratchet, เอกสาร (3 PR)

- **6.1 เดโม**
  - การ์ด DEMO เป็นกลุ่ม Calm (D6, mockup ก่อน)
  - `removeAiSurfaces` เหลือแต่ selector ของ Calm (`.more-row`, `.more-sec-label`)
- **6.2 preview + ratchet**
  - `ui_v2_preview.html`: ลบส่วน "Legacy Calm Banking (v2-*)" และปุ่ม Toggle ui-v2
  - ลดงบ emoji ratchet ตาม §2.6
  - legacy ratchet: เก็บไว้เป็นตัวกันที่ 0
- **6.3 เอกสาร**
  - `CLAUDE.md` (ส่วน UI, ตำแหน่งบรรทัด, ขนาดไฟล์)
  - `UI_DESIGN_SPEC.md` (เลิกพูดถึง flag)
  - `UI_REDESIGN_PLAN.md` (สถานะ)
  - `EMOJI_ICON_MIGRATION.md` (ตัวเลขใหม่)
  - เขียน `LEGACY_CLEANUP_RESULTS.md` สรุปตัวเลขก่อน/หลัง

## 7. ความเสี่ยงและวิธีกัน

| ความเสี่ยง | วิธีกัน |
| --- | --- |
| โค้ด Calm พึ่งโค้ดเดิมโดยไม่รู้ตัว (hoisting, helper ใน block เดิม) | ตรวจ hoisting แล้วไม่พบ · dry run ลบทั้งหมดแล้ว crawl · ทุก PR ต้องมี page error = 0 |
| `MTIcons` โหลดไม่ขึ้นหลังไม่มี fallback | boot guard ใน Phase 2 · `icons_v2.js` อยู่ใน `coreAssets` และโหลดก่อน `app_v2.js` |
| test ด้าน security/escaping ผูกกับ markup เดิม | ย้ายไปตรวจทาง Calm ห้ามลบ (กติกาข้อ 4) · รายชื่อในภาคผนวก C |
| test ตัด source ตามชื่อฟังก์ชัน (12 ไฟล์) | grep ชื่อก่อนลบ และย้าย marker ใน PR เดียวกัน |
| ลบ wrapper chain ผิดตัว (30 method) | ไม่ลบตัวฐาน ลบได้เฉพาะทางแยกเดิมข้างใน |
| ลบ CSS แล้ว Calm เพี้ยน (rule ที่ match แต่ถูก override, state ที่ crawl ไม่ถึง) | coverage + ตาย static + pixel diff · ลบกลุ่มที่ตายแน่นอนก่อน |
| crawl ไปไม่ถึงบาง state | เพิ่ม fixture ก่อน Phase 5.3 · QA มือตามรายการ |
| backup/อุปกรณ์เก่ามี `uiV2:false` | ไม่อ่านค่านี้แล้ว คง key ไว้ ยังเขียน `darkMode` |
| service worker เสิร์ฟคนละรุ่น | bump release ทุก PR (precache เป็นชุดเดียว) |
| เดโมยังอ้าง class เดิม | Phase 6.1 · crawl รันบนเดโม |
| PR ใหญ่จนรีวิวยาก | หนึ่งส่วนต่อ PR · diff ส่วนใหญ่เป็นการลบ · PR ระบุรายชื่อฟังก์ชันที่ลบ |

## 8. ไม่ทำในรอบนี้ (เสนอเป็นงานถัดไป)

- **แยก `app_v2.js` เป็น module ตามส่วน** ทำได้ง่ายขึ้นมากหลังรอบนี้ เพราะไฟล์จะเหลือราว 26,800 บรรทัดและไม่มีทางแยกแล้ว
- **รวม wrapper chain 30 method และย้าย animation hooks เข้าที่เดียว** ต้องทำ profiling ตาม CODE_CLEANUP_PLAN
- **เปลี่ยนชื่อ `*Calm` และ inline ตัวส่งต่อ** เป็นงานความสวยงาม ประโยชน์ต่ำและ diff กว้าง
- **เอา prefix `.ui-v2 ` ออก** ไม่แนะนำ (D1)
- **emoji ในตารางข้อมูลและคำตอบ Ask** ตาม EMOJI_ICON_MIGRATION
- **inline style / hex ในโค้ดส่วนกลาง** หลังลบยังเหลือ inline style 370 จุด และ hex 278 จุด (นับรวมข้อมูลตัวอย่าง, เดโม และ `icons_v2.js`) ควรเก็บตามจอใน PR ออกแบบ

## 9. เครื่องมือวัด (commit ใน Phase 0.1 ที่ `scripts/legacy-audit/`)

เครื่องมือนี้ใช้นอกแอปเท่านั้น ต้องติดตั้ง dependency ชั่วคราวนอก repo ก่อน (`npm i --prefix <tmp> acorn@8 acorn-walk@8 postcss@8 postcss-selector-parser@6`) ส่วน Playwright มีในเครื่องแล้ว

| สคริปต์ | ทำอะไร | ผลที่ได้ |
| --- | --- | --- |
| `inventory.js` | parse ทุกไฟล์ด้วย acorn: หาจุดแยก (รวมรูปแบบ `calm && <guard>`), ช่วงโค้ดเดิมตามรูปแบบ, ฟังก์ชันที่ตายตาม (วนจนนิ่ง), ตรวจ hoisting, จัดกลุ่มตามส่วน, คาดการณ์ emoji | ตาราง §2.2, §2.6 และภาคผนวก A, B |
| `dry_run.js --mode trip\|remove\|remove-all` | สร้างสำเนาด้วย `git archive` แล้วใส่ tripwire หรือลบจริง จากนั้นรัน test แบบ TAP และสรุปข้อที่พัง | §2.3 และภาคผนวก C |
| `liveness.js` | หา class ที่ยังมีชีวิตจากโค้ดที่เหลือ, หา selector ใน JS ที่ไม่มีวันตรง, แยกกลุ่ม CSS ด้วย postcss เทียบกับ coverage | §2.4, §2.5 และภาคผนวก D |
| `crawl.js --look calm\|legacy --theme light\|dark [--base URL] [--coverage] [--shots DIR]` | เปิดเดโม 98 จอ + action ละหนึ่งต่อฟังก์ชัน `onclick` แล้วเก็บ CSS coverage, page error และ screenshot | baseline และ gate ทุก PR |
| `screens.js` | รายชื่อ 98 จอพร้อมคำสั่งเปิด (`I.cc`, `I.bank`, `I.tx`, …) | ใช้ร่วมกันใน crawl |
| `shot_diff.js` | เทียบ screenshot สองชุด แสดงเฉพาะจอที่ต่าง พร้อมภาพเทียบ | gate ข้อ 8 |

---

## ภาคผนวก A: ฟังก์ชันที่ตายตาม (64 ตัว, จำนวนบรรทัดในวงเล็บ)

- `app_v2.js`:
  - **บิล:** `buildUpcomingBillRow` (32), `reminderChip` (4), `App.toggleUpcomingReminderDay` (9), `billStatusPill` (5)
  - **รายการ/emoji:** `cssAmountColor` (1), `renderEditorEmoji` (5), `App.customEmoji` (5), `App.pickEmoji` (9), `App.toggleEmojiPanel` (5)
  - **หน้าแรก/รายงาน:** `secHdr` (5), `App._sectionHeader` (3), `renderNetSparkline` (29), `renderNetRing` (27), `renderNetMetric` (8), `compareText` (8), `buildSummaryCard` (6), `renderCategoryCard` (19), `renderMerchantCard` (16)
  - **บัตร:** `App._ccbrToggleChip` (7), `App._renderCCCyclePager` (13), `App._renderCCStatementPanel` (22), `App._renderCCBenefitPanel` (20), `renderPrivilegeNoteHtml` (24), `App._renderPrivilegeCard` (36)
  - **คริปโต:** `createHoldingRow` (36)
  - **เป้าหมาย:** `App.archiveGoal` (21)
  - **ผู้ช่วย/วางแผน:** `App._financeScreenIntro` (15), `App._financeJourneyLinks` (5), `App._financeLifeIcon` (3), `App._financeScenarioStrip` (13), `App._financeExplainPanel` (19), `App._financeGoalBoard` (26), `App._financeAlertRows` (17), `App._financeCopilotActionQueue` (12), `App._financeWeeklyBrief` (15), `App._financeMonthlyCloseChecklist` (19), `App._financeDecisionBoard` (65), `App._financeCockpitPanel` (58), `App._financePill` (3), `App._financeScenarioIcon` (3), `App._financeSplitBar` (7), `App._financeSparkBars` (7), `App._financeEmptyVisual` (7), `App.prefillLifePlan` (6), `App.openScenarioLab` (24), `openScenarioLabCalm` (12), `App.saveRecommendationFeedbackReason` (5)
- `loans_v2.js`: `_renderLoanList` (65), `_renderLoanDetail` (66), `_renderLoanForm` (52), `_renderRepaymentForm` (38), `_walletOptions` (8), `_walletName` (4)
- `split_bill.js`: `stepHeader` (7), `navRow` (6), `stepBar` (5), `pName` (4), `_sbItemFormHtml` (75), `App._sbSaveEditPerson` (10)
- `shortcut_capture.js`: `amountLabel` (5), `tokenActivityMarkup` (10)
- `notifications_v2.js`: `App.testCustomNotificationRule` (5)
- `app_lock.js`: `legacyOverlay` (5), `keypadHtml` (14)

ถ้านับแบบหลวม ๆ (ทุกการอ้างชื่อนับว่ายังมีชีวิต) ฟังก์ชันที่เป็น local helper ซึ่งชื่อซ้ำกับที่อื่นจะยังไม่ถูกนับ จึงอาจพบเพิ่มระหว่างทำแต่ละส่วน

## ภาคผนวก B: จุดผสม 25 จุดที่ต้องแก้ด้วยมือ

| ไฟล์ | บรรทัด |
| --- | --- |
| `app_lock.js` | 167, 706, 736, 785, 808, 883, 912 |
| `app_v2.js` | 1875 (`srcIcon`), 3145 (`openEditTx`), 3165 (`openDuplicateTx`), 3246 (`ico`), 4521 (`optIcon`), 4537-4538 (`_renderAddTxDetail`), 4945 (`showConfirm`), 8127 (`renderReports`), 16517 (`_refreshCryptoLocationControls`), 21598, 21619 (`calmSetup`), 25567 (`_askPreset`), 25574 (`submitAskQuery`), 26284 (`renderScenarioPreview`) |
| `auth_sync.js` | 2304-2306 (`bindUi` ขั้นลบบัญชี) |

## ภาคผนวก C: test ที่ได้รับผล

- **วิ่งเข้าโค้ดหน้าเดิมตอน runtime (tripwire, 25 ไฟล์):**
  - app_lock_reset, auth_notification_events, bnpl_calm, shortcut_capture_close_runtime, shortcut_capture_ui_static, shortcut_profiles_ui
  - calm_add_tx, calm_auth_gate, calm_balance_repair, calm_benefit_overview, calm_benefits, calm_cc_pay_day_sheet, calm_dialogs, calm_header_motion, calm_loans, calm_privileges, calm_readiness, calm_reports, calm_shell, calm_split_wizard, calm_transactions, calm_tx_detail, calm_wallet_detail, calm_wallet_form
  - home_dialogs_calm
- **test ใน VM ที่ไม่ได้ตั้ง `ui-v2` (23 ไฟล์; ตรวจแล้วมีแค่ 5 ที่ต้องย้ายไป `calm_env`):**
  - app_lock_reset, auth_notification_events, auth_sync_deadline
  - back_button_nav_confirm
  - credit_billing_migration, credit_card_benefits_runtime, credit_dashboard_alerts, credit_payment_flow
  - derived_app_runtime, finance_app_background, finance_background
  - number_input_plain_read, p1_regressions, p2_regressions, phase2_integrity, runtime_cleanup
  - service_worker_update, shortcut_capture_close_runtime, shortcut_capture_transport, shortcut_capture_ui_static
  - storage_concurrency, storage_recovery, upcoming_obligations
  - **ผลตรวจใน Phase 0.1:** อีก 18 ไฟล์ไม่เคยวิ่งเข้าโค้ดหน้าเดิม (tripwire 0) และไม่พังตอนลบ จึงไม่ต้องย้าย; `credit_card_benefits_runtime` และ `finance_app_background` พังเพราะเรียกฟังก์ชันหน้าเดิมโดยตรง ย้ายไปทำใน PR 3.8 และ 3.11a ตามตาราง
  - หลังย้าย 5 ไฟล์แล้ว tripwire เหลือ 21 ไฟล์ ซึ่งเป็น test ของ Calm ที่ตั้งใจเช็กว่า flag-off ยังเป็นหน้าเดิม (เช่น `legacy toast unchanged`) ให้ลบ assertion เหล่านั้นใน PR ของส่วนนั้น
- **พังเมื่อลบทั้งหมด (102 ข้อ, 58 ไฟล์):**
  - ไฟล์ test ของ Calm 41 ไฟล์ ส่วนใหญ่เป็น assertion "flag off keeps legacy" ซึ่งลบได้
  - ต้องย้ายไปตรวจทาง Calm:
    - auth_gate_demo_entry_static (2), auth_sync_deadline (2), auth_sync_security (1)
    - cc_benefit_rule_sheet_static (2), credit_card_benefits_runtime (1)
    - dashboard_net_card_static (1), finance_app_background (1)
    - import_dropped_rows_warning_static (2), notification_lifecycle (1), privilege_note_link_static (2)
    - shortcut_capture_feedback (4), shortcut_capture_ui_static (1), shortcut_profiles_ui (1)
    - split_bill_static (2), transaction_list_ux_static (2)
  - marker ต้องย้าย: derived_app_runtime (23), commit_result_enforcement (1)

## ภาคผนวก D: selector ใน JS ที่ตายเมื่อหน้าเดิมหายไป

- **ไม่มีวันตรง (17):**
  - `app_v2.js`:
    - 959 `.wallet-card[onclick*=openWalletDetail]`
    - 3718 `.nav-fab-space`
    - 6045 `.wc-action-row`
    - 17534 `.wallet-tab`
    - 21597, 26877, 27281 `.mt-net-card`
    - 21647, 21907 `.empty-state`
    - 27176 `.insight-body`
    - 27554 `#reports-content .insight-row`
    - 27727, 27740 `.mt-wallet-mini`
    - 27858 `.list-item`, `.recurring-item`
  - `notifications_v2.js`: 1369 `.wallet-section-block`, 1371 `.wallet-section-title`
  - `onboarding.js`: 64 fallback `.mt-net-card`
- **ตัดครึ่งที่ตาย (16), ทั้งหมดใน `app_v2.js`:** 26658, 26808, 27203, 27420, 27494, 27523, 27595, 27642, 27673, 27687, 27729, 27742, 28077, 28140, 28145, 28431
