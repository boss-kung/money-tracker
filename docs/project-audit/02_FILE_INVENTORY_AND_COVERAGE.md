# 02 — File Inventory และ Audit Coverage

## รอบอ่านครบ (r274, commit `e313cdb`)

| ส่วน | บรรทัด | การอ่าน |
|---|---|---|
| ไฟล์แอปใน root (JS, CSS, HTML, สคริปต์) | 60,303 | ครบทุกบรรทัด |
| `supabase/` edge functions, migrations, test | 8,681 | ครบ |
| `tests/` | 20,767 | ครบ |
| `scripts/`, `demo/`, `.github/`, `.claude/`, ไฟล์ข้อความใน `assets/` | 3,552 | ครบ |
| `docs/` ที่ยังใช้งาน | ราว 1,900 | อ่าน 12 ไฟล์ บางไฟล์ตัดท้ายบรรทัดยาว; `UI_DESIGN_SPEC.md` อ่าน §0–4 และเปิดเฉพาะหัวข้อที่ใช้ |
| `docs/SDD/01–05`, `docs/superpowers/**`, `UI_REDESIGN_PLAN.md` | ราว 10,000 | **ไม่ได้อ่านทุกบรรทัด**: เป็นแผนของงานที่ปล่อยแล้ว หรือ snapshot เก่าที่ `CODE_AUDIT_R2.md` ระบุว่าไม่ตรงโค้ดแล้ว ใช้โค้ดจริงแทน |
| `vendor/` (pdf.js), รูป, ฟอนต์, ไฟล์ .shortcut | – | ไม่อ่าน: ของบุคคลที่สามหรือไฟล์ไบนารี |
| `outputs/`, `reports/`, `work/`, `.codex-ui-audit/` | – | ไม่อ่าน: ผลลัพธ์งานเก่า ไม่ถูกโหลดในแอปและไม่ถูก deploy |

ตัวนับใน `full-read/coverage.json` หยุดที่ 70.3% เพราะคำสั่งบันทึกความคืบหน้าถูกระบบสิทธิ์ปฏิเสธระหว่างอ่าน `tests/` ตัวเลขในตารางนี้มาจากบันทึกการอ่าน ไม่ใช่จากไฟล์นั้น บันทึกดิบอยู่ที่ [FINDINGS](full-read/FINDINGS.md)

---

ด้านล่างคือสถานะของรอบแรกที่ r265 เก็บไว้เป็นประวัติ

ไฟล์ใน git 506 ไฟล์ ตารางนี้บอกตามจริงว่าอ่านถึงไหน ไฟล์ที่ไม่ได้อ่านเต็มยังอาจมีปัญหาที่รายงานนี้ไม่เห็น

**สรุป:** แกนข้อมูล บัญชี ซิงก์ และ service worker อ่านครบหรือเกือบครบ · `app_v2.js` อ่านตรงราวหนึ่งในห้า ส่วนที่เหลือตรวจด้วย AST และเปิดใช้งานจริง 99 หน้า · UI ของ module เสริมส่วนใหญ่ตรวจจากการใช้งาน ไม่ใช่การอ่านทุกบรรทัด

## ไฟล์แอปใน root

| ไฟล์ | บรรทัด | การอ่าน |
|---|---|---|
| `CLAUDE.md` | 154 | อ่านครบ |
| `CONTEXT.md` | 53 | ไม่ได้อ่าน: ข้อมูลตัวอย่าง เอกสาร หรือไม่ใช้ใน runtime |
| `NOTIFICATIONS_SETUP.md` | 133 | ไม่ได้อ่าน: ข้อมูลตัวอย่าง เอกสาร หรือไม่ใช้ใน runtime |
| `ai_insights.js` | 767 | บางส่วน: ดัชนีฟังก์ชัน |
| `app_lock.js` | 875 | บางส่วน: ส่วนใหญ่ เหลือเนื้อหาหน้าตั้งค่า |
| `app_v2.js` | 27,261 | บางส่วน: ราว 5,600 จาก 27,261 บรรทัด (state, persist, nav, add/save, ledger, wallet save, หน้าหลัก, crypto, backup, import) ที่เหลือใช้ AST index และเปิดทุกหน้าจริง |
| `ask_my_money_core.js` | 52 | อ่านครบ |
| `auth_sync.js` | 2,225 | บางส่วน: เกือบทั้งหมด |
| `balance_reconcile_core.js` | 144 | อ่านครบ |
| `bnpl.js` | 662 | บางส่วน: การคำนวณ การจ่าย และ UI หลัก เหลือ HTML ท้ายไฟล์ |
| `calculations.js` | 717 | บางส่วน: เกือบทั้งหมด |
| `credit_card_cycles.js` | 452 | อ่านครบ |
| `crypto_vault.js` | 168 | อ่านครบ |
| `derived_runtime.js` | 88 | อ่านครบ |
| `feature_loader.js` | 90 | อ่านครบ |
| `finance_intelligence.js` | 1,572 | บางส่วน: คะแนนสุขภาพและดัชนีฟังก์ชัน |
| `gold-proxy-appscript.js` | 173 | ไม่ได้อ่าน: ข้อมูลตัวอย่าง เอกสาร หรือไม่ใช้ใน runtime |
| `gold_market.js` | 291 | อ่านครบ |
| `icons_v2.js` | 361 | บางส่วน: รายชื่อไอคอนและ API |
| `index.html` | 388 | อ่านครบ |
| `ledger.js` | 331 | อ่านครบ |
| `loans_v2.js` | 528 | บางส่วน: เกือบทั้งหมด เหลือกล่องยืนยันและลบ |
| `manifest.json` | 30 | อ่านครบ |
| `motion_v2.js` | 362 | ไม่ได้อ่าน (ใช้งานผ่านหน้าจอเท่านั้น) |
| `notification_config.example.js` | 20 | ไม่ได้อ่าน: ข้อมูลตัวอย่าง เอกสาร หรือไม่ใช้ใน runtime |
| `notification_config.js` | 7 | อ่านครบ |
| `notification_device_lifecycle.js` | 76 | อ่านครบ |
| `notification_snapshot.js` | 17 | อ่านครบ |
| `notification_sync.js` | 71 | อ่านครบ |
| `notifications_v2.js` | 1,299 | บางส่วน: ดัชนีฟังก์ชัน |
| `onboarding.js` | 220 | ไม่ได้อ่าน (ใช้งานผ่านหน้าจอเท่านั้น) |
| `privacy.html` | 202 | ไม่ได้อ่าน: หน้าเสริม |
| `quick_capture.js` | 309 | บางส่วน: ครึ่งแรก |
| `release_manifest.js` | 88 | อ่านครบ |
| `rescue.html` | 322 | ไม่ได้อ่าน: หน้าเสริม |
| `safe_render.js` | 31 | อ่านครบ |
| `sample-data_v2.js` | 314 | ไม่ได้อ่าน: ข้อมูลตัวอย่าง เอกสาร หรือไม่ใช้ใน runtime |
| `screen_hooks.js` | 71 | อ่านครบ |
| `service-worker_v2.js` | 240 | อ่านครบ |
| `shortcut_capture.js` | 964 | บางส่วน: ดัชนีฟังก์ชัน |
| `shortcut_capture_core.js` | 210 | อ่านครบ |
| `shortcut_profile_core.js` | 138 | อ่านครบ |
| `shortcut_profiles.js` | 646 | ไม่ได้อ่าน (ใช้งานผ่านหน้าจอเท่านั้น) |
| `sounds_v2.js` | 106 | ไม่ได้อ่าน (ใช้งานผ่านหน้าจอเท่านั้น) |
| `split_bill.js` | 1,935 | บางส่วน: การคำนวณ การเชื่อมรายการ และ draft เหลือ UI wizard |
| `state_commit.js` | 85 | อ่านครบ |
| `statement_import.js` | 1,189 | บางส่วน: ดัชนีฟังก์ชัน |
| `statement_import_core.js` | 888 | บางส่วน: การอ่านวันที่ ยอด ฝากและบัตร เหลือส่วนจับคู่ท้ายไฟล์ |
| `storage_v2.js` | 962 | อ่านครบ |
| `style_v2.css` | 5,611 | บางส่วน: สแกน pattern และช่วงที่เกี่ยวกับปุ่ม + |
| `thai_bank_holidays.js` | 156 | ไม่ได้อ่าน: ข้อมูลตัวอย่าง เอกสาร หรือไม่ใช้ใน runtime |
| `toast_v2.js` | 357 | ไม่ได้อ่าน (ใช้งานผ่านหน้าจอเท่านั้น) |
| `tombstones.js` | 122 | อ่านครบ |
| `ui_v2.css` | 3,606 | บางส่วน: สแกน pattern (class, !important, ขนาด) |
| `ui_v2_preview.html` | 158 | ไม่ได้อ่าน: หน้าเสริม |
| `upcoming_obligations.js` | 41 | อ่านครบ |

## โฟลเดอร์

| โฟลเดอร์ | ไฟล์ | การอ่าน |
|---|---|---|
| `.claude/` | 1 | ไม่อ่าน: ผลลัพธ์งานหรือเครื่องมือเก่า ไม่ใช้ใน runtime |
| `.codex-ui-audit/` | 11 | ไม่อ่าน: ผลลัพธ์งานหรือเครื่องมือเก่า ไม่ใช้ใน runtime |
| `.github/` | 2 | อ่าน workflow deploy |
| `assets/` | 34 | ไม่อ่าน: รูป ฟอนต์ splash |
| `demo/` | 4 | ไม่อ่าน แต่ crawl ครบ 99 หน้า |
| `docs/` | 50 | อ่าน `UI_DESIGN_SPEC.md` §0–4 และเอกสาร audit เดิมที่เกี่ยวข้อง |
| `outputs/` | 5 | ไม่อ่าน: ผลลัพธ์งานหรือเครื่องมือเก่า ไม่ใช้ใน runtime |
| `reports/` | 24 | ไม่อ่าน: ผลลัพธ์งานหรือเครื่องมือเก่า ไม่ใช้ใน runtime |
| `scripts/` | 36 | อ่าน `legacy-audit/{crawl,screens,states}.js` |
| `supabase/` | 79 | edge functions อ่านครบ 12 ตัว ตัว parser ส่วนใหญ่ใน `_shared` ไม่ได้อ่าน migrations ตรวจ RLS, grant และ SECURITY DEFINER ทุกไฟล์ |
| `tests/` | 185 | รันครบ อ่านเฉพาะที่เกี่ยวกับ finding |
| `vendor/` | 4 | ไม่อ่าน: pdf.js 4.10.38 ของบุคคลที่สาม |
| `work/` | 11 | ไม่อ่าน: ผลลัพธ์งานหรือเครื่องมือเก่า ไม่ใช้ใน runtime |

## เหตุผลที่ไม่อ่านครบ

เลือกอ่านตามความเสี่ยงต่อเงินและข้อมูลก่อน แล้วใช้การเปิดใช้งานจริงกับส่วนแสดงผล ตามกติกา targeted testing ของงานนี้ ส่วนที่ควรอ่านต่ออยู่ใน [12](12_AUDIT_PROGRESS.md)
