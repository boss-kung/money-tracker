# 12 — Audit Progress

baseline: commit `1547f65`, release r265, branch `claude/practical-hawking-661luj`

| ขั้น | สถานะ |
|---|---|
| Phase 0 เข้าใจระบบ + inventory | เสร็จ มีส่วนที่อ่านไม่ครบ ระบุใน 02 |
| Part 1 audit โค้ด ความปลอดภัย ความเร็ว ทดสอบ | เสร็จ |
| Part 2 iOS PWA และ UX | เสร็จในเบราว์เซอร์จำลอง รอเครื่องจริง |
| Phase 3 mockup 54 ภาพ, หน้ารีวิว, prototype | เสร็จ ทดสอบ 25 ขั้นตอน |
| Phase 4 roadmap | เสร็จ |
| อนุมัติจากเจ้าของ | แนวทาง A และสูตรเดียว (เงินพร้อมใช้หักหนี้บัตรกับบิลรอจ่าย, สุขภาพการเงินคะแนนเดียวเต็ม 100) อนุมัติแล้ว |
| Roadmap ระยะ 0–1 (C-01, C-02, C-03, C-04, C-12, C-13, C-22) | แก้ใน r266 บน branch นี้ ยังไม่ merge และไม่ deploy รอทดสอบบน iPhone |
| Roadmap ระยะ 2 (C-05 ถึง C-11, C-14 ถึง C-21, manifest) | แก้ใน r267 ผ่าน test และเบราว์เซอร์จำลอง ยังไม่ merge รอทดสอบบน iPhone |
| Roadmap ระยะ 3 | ยังไม่เริ่ม รอเจ้าของยืนยัน |

## ทำต่อครั้งหน้า
1. ถ้า commit เปลี่ยนจาก baseline ให้ตรวจเลขบรรทัดใน 04 ใหม่ เริ่มจาก `auth_sync.js`
2. อ่านส่วนที่เหลือใน 02 เริ่มจาก `shortcut_profiles.js`, `statement_import.js` และช่วงที่เหลือของ `app_v2.js`
3. ทดสอบบน iPhone ตามตารางใน 07 รวมถึง 130%
4. ปิด finding ใน 04 พร้อมลิงก์ PR

## วิธีทำซ้ำ
- เปิด server: `python3 -m http.server 8765` แล้วเปิด `docs/project-audit/mockups/index.html`
- prototype รับ hash รูปแบบ `#แนวทาง-หน้า-ธีม-สถานะ-still` เช่น `#a-home-dark-offline-still` เปิดที่ 440×956
- บั๊กซิงก์: ใช้ Playwright `route` จำลอง `/rest/v1/mt_user_vaults` ใน memory มี `data_version` และปฏิเสธ PATCH ที่ revision ไม่ตรง ห้ามยิงไป production

## สมมติฐานที่ตรวจแล้วตกไป
ดู 06 หัวข้อ "สมมติฐานที่ตรวจแล้วตกไป" จะได้ไม่ต้องไล่ซ้ำ
