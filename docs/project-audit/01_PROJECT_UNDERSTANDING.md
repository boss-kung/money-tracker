# 01 — Project Understanding

## แอปนี้คืออะไร
Financial Tracker เป็น PWA การเงินส่วนตัวภาษาไทย ใช้งานผ่านการ "เพิ่มไปยังหน้าจอโฮม" บน iPhone ผู้ใช้หลักมีหลายบัญชีและบัตรเครดิต ต้องการรู้ 3 เรื่อง: ตอนนี้ใช้ได้เท่าไร ต้องจ่ายอะไรเมื่อไร และเงินหายไปกับอะไร ข้อมูลอยู่ในเครื่องก่อน แล้วค่อยซิงก์ขึ้น cloud แบบเข้ารหัส

## สถาปัตยกรรม

| ชั้น | สิ่งที่ใช้ | หน้าที่ |
|---|---|---|
| หน้าจอ | `index.html`, `style_v2.css`, `ui_v2.css`, `icons_v2.js` | Calm Minimal ไม่มี framework |
| แกน | `app_v2.js` (IIFE ต่อกัน ขยาย `window.App`), state เดียว `S` | หน้าจอ ฟอร์ม กติกาส่วนใหญ่ |
| บันทึก | `persist()` → `state_commit.js` → `storage_v2.js` (localStorage) | revision, lock, ตรวจอ่านกลับ, ย้อนเมื่อพลาด |
| บัญชี | `ledger.js` (`MTLedger.compute`) | แหล่งเดียวของยอดกระเป๋า |
| คำนวณ | `calculations.js`, `finance_intelligence.js` | เงินพร้อมใช้ รายงาน คะแนน คาดการณ์ |
| module | `loans_v2`, `bnpl`, `split_bill`, `credit_card_cycles`, `crypto_vault`, `statement_import*`, `shortcut_*`, `notifications_v2`, `ai_insights` | โหลดหลังบ้าน บางกลุ่มผ่าน `feature_loader.js` |
| ออฟไลน์ | `service-worker_v2.js` + `release_manifest.js` | cache ของรุ่น |
| cloud | Supabase: 12 edge functions, 26 migrations | login Google (PKCE), vault เข้ารหัส, push, รับข้อมูลจาก iOS Shortcut |
| deploy | GitHub Pages จาก main | ไม่มี build |

## เส้นทางข้อมูล
1. ผู้ใช้จดรายการ → `App.saveTx()` → แก้ `S` → `persist(reason)`
2. State Commit คำนวณยอดใหม่ด้วย `MTLedger` → เขียน localStorage → อ่านกลับมาตรวจ → ถ้าพลาดย้อนและแจ้ง error
3. ตั้ง `dirty` → `auth_sync.js` เข้ารหัสทั้งก้อน → PATCH พร้อม revision เดิม ถ้าไม่ตรงแปลว่ามีอีกเครื่อง
4. การแจ้งเตือนส่งเฉพาะ snapshot ที่จำเป็น และรายการจาก Shortcut เข้ากล่องรอตรวจก่อนเสมอ

## กติกาธุรกิจที่ต้องรักษา
- ยอดกระเป๋า = `openingBalance` + flow จาก ledger ห้ามแก้ยอดตรง
- หนี้บัตรเป็นยอดติดลบ การจ่ายบัตรเป็นการย้ายเงิน ไม่ใช่รายจ่าย
- เงินพร้อมใช้ = เงินสดและบัญชีที่เป็นบวก − หนี้บัตรทั้งหมด − บิลที่รอจ่าย
- รายการจาก Shortcut และ statement ต้องให้ผู้ใช้ตรวจก่อน
- การสร้างแผน BNPL ปิดไว้โดยตั้งใจ ไม่ใช่ฟีเจอร์ค้าง

## ข้อตกลงของเจ้าของที่ audit นี้เคารพ
- ออกแบบและตรวจเฉพาะ 440×956 ทั้งสว่างและมืด
- Calm Minimal คือหน้าตาที่อนุมัติแล้ว สเปกคุมคือ `docs/UI_DESIGN_SPEC.md`
- ข้อเสนอเรื่อง first-run ที่เคยปฏิเสธ (ข้อ 6–9 ใน UX polish audit) ไม่ถูกเสนอซ้ำ
- การตัดสินใจค้าง (มูลค่าทอง เงินกู้ในสินทรัพย์สุทธิ คืนเงิน ขนาด localStorage) ยังเป็นของเจ้าของ
