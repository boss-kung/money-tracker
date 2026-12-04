# แผนเลิกใช้ emoji → ไอคอน 2.5D / ไอคอนเส้น

> ส่วนหนึ่งของ redesign Calm Minimal ([`UI_DESIGN_SPEC.md`](UI_DESIGN_SPEC.md) §5) · นับเมื่อ ธ.ค. 2569 จากไฟล์ runtime (ไม่รวม tests / docs)

## 1. ขนาดงาน

พบ emoji **521 จุด** (114 แบบ) ใน 15 ไฟล์

| ไฟล์ | จุด | | ไฟล์ | จุด |
|---|---|---|---|---|
| `app_v2.js` | 416 | | `bnpl.js` | 5 |
| `split_bill.js` | 26 | | `shortcut_profiles.js` | 4 |
| `sample-data_v2.js` | 23 | | `ui_v2_preview.html` | 4 |
| `loans_v2.js` | 17 | | `privacy.html` | 3 |
| `notifications_v2.js` | 7 | | อื่น ๆ (`calculations.js`, `quick_capture.js`, `shortcut_capture.js`, `upcoming_obligations.js`, `index.html`) | 9 |
| `onboarding.js` | 7 | | | |

ใช้บ่อยสุด: 💳 28 · 💰 24 · 📦 19 · ✏️ 17 · ⚠️ 25 · 📈 16 · 🏦 15 · 🎯 15 · 🏪 14 · 📅 14 · 🔁 13 · 📋 11 · 🛍️ 11 · 🧾 10 · 🗑 10 · 💡 10

## 2. แยกตามชนิด (แต่ละชนิดแก้ต่างกัน)

| ชนิด | ตัวอย่าง | วิธีแก้ |
|---|---|---|
| **A. ข้อมูลผู้ใช้** — `icon` ของหมวดหมู่และกระเป๋าที่เก็บใน `S.categories`, `S.wallets`, backup | `DEFAULT_CATEGORIES` (`icon: '🍔'`), `cat.icon \|\| '📦'`, `wallet.icon \|\| '👛'` | **ห้ามเขียนทับข้อมูลเดิม** · เพิ่มฟิลด์ `iconKey` (ไม่บังคับ) · render ผ่าน `iconFor(entity)` ที่ใช้ `iconKey` ก่อน ถ้าไม่มีให้ map จาก emoji (ตาราง §3) ถ้าไม่รู้จักให้ใช้ไอคอน `other` · ฟอร์มหมวดหมู่เปลี่ยนเป็นตารางไอคอน 2.5D (เลิก `App.customEmoji` / `prompt()`) · import/backup ต้องรับทั้ง `icon` และ `iconKey` |
| **B. ไอคอนนำหน้าใน UI** — หัวข้อ แถวตั้งค่า ปุ่ม การ์ด | `row({ icon: '🔒' })`, `🎨 สีธีม`, empty state `empty-icon` | แทนด้วย tile 2.5D (สิ่งของ) หรือไอคอนเส้น (การกระทำ) ตาม spec §5 |
| **C. ข้อความ** — toast, คำเตือน, ป้ายสถานะ | `⚠️ ...`, `✅ ...`, `🔴🟡🟢` | ลบ emoji ออกจากข้อความ · ใช้วงไอคอนของ toast / badge สีตามสถานะ |
| **D. `<select><option>`** | `${w.icon} ${w.name}` ใน option | option แสดง SVG ไม่ได้ → ข้อความล้วน หรือเปลี่ยนเป็น sheet เลือกรายการ (แบบ "เลือกหมวดหมู่") |
| **E. ข้อมูลตัวอย่างและหน้าเอกสาร** | `sample-data_v2.js`, `privacy.html` | ตัวอย่างใช้ `iconKey` · หน้าเอกสารลบ emoji |

## 3. ตาราง map emoji → ไอคอน (ส่วนแรก)

ชื่อไอคอนตรงกับชุด 2.5D ใน mockup (`ICO`) และชุดเส้น (`GL`)

| emoji | ไอคอน | | emoji | ไอคอน |
|---|---|---|---|---|
| 🍔 🍽️ 🍱 | `food` | | 🏦 | `bank` |
| ☕ | `coffee` | | 💵 💸 | `cash` |
| 🚗 | `car` | | 📱 | `ewallet` / `phone` |
| 🚆 🚇 | `train` | | 💳 | `card` |
| 🛍️ 🛒 | `shopping` / `basket` | | 🥇 🪙 | `gold` / `coins` |
| 💊 🩺 | `health` | | 💱 | `fcd` |
| 🎬 🎟️ | `ticket` | | 💰 | `wallet` |
| ⚡ | `bolt` | | 👛 | `wallet` |
| 🏠 | `home` | | 📈 | `invest` |
| 🎁 | `gift` | | 🎯 | `target` |
| ✈️ 🗺️ | `travel` | | 🔁 | `recurring` |
| 🎓 📚 | `education` | | 📅 | `calendar` |
| 🐾 | `pet` | | 🧾 📋 | `clipboard` |
| 🛡️ | `shield` | | ⭐ | `star` |
| 💼 | `salary` | | 🏪 | `store` |
| 📦 (ค่าเริ่มต้น) | `other` | | 🏷️ | `tag` |
| ✏️ 🗑 🔍 🔔 🔒 | ไอคอนเส้น `edit` `trash` `search` `bell` `lock` · ⚙️ = 2.5D `sliders` | | ⚠️ ✅ 🔴🟡🟢 💡 | ไอคอนเส้น `warn` `check` / badge / `info` |

ส่วนที่เหลือ (~60 แบบที่ใช้ 1–3 ครั้ง) ให้ map ตอนแก้แต่ละจอ แล้วเพิ่มลงตารางนี้

## 4. ลำดับงาน

1. **เฟส 0** — เพิ่ม SVG sprite ไอคอน 2.5D + ไอคอนเส้น, ฟังก์ชัน `iconFor()` + ตาราง map, ฟิลด์ `iconKey` (backward-compatible, มี backup round-trip test ตามกฎ `storage_v2.js`)
2. **ไปพร้อมการ redesign ทีละจอ** — แต่ละ PR ล้าง emoji ชนิด B/C/D ของจอนั้นให้หมด
3. **ฟอร์มหมวดหมู่และกระเป๋า** — ตารางไอคอน 2.5D แทนช่อง emoji (ชนิด A)
4. **ไฟล์ satellite** — `split_bill.js`, `loans_v2.js`, `notifications_v2.js`, `onboarding.js`, `bnpl.js`
5. **กันของใหม่** — เพิ่ม static test ที่นับ emoji ต่อไฟล์ ห้ามเกินตัวเลขปัจจุบัน (ลดลงได้อย่างเดียว) จนเหลือ 0 ยกเว้นตาราง map — ✅ `tests/emoji_ratchet.test.js` (r209) · ใต้ Calm (ค่าเริ่มต้น) ตรวจทุกจอแล้วไม่เห็นอีโมจิ (G3a) · ที่เหลือในไฟล์อยู่ใน branch flag-off, ตาราง map ของ `icons_v2.js`, ข้อมูลตัวอย่างที่ `iconFor()` แปลงเป็น tile และข้อความ push

> **สถานะ (2026-12-04):** หลังลบโค้ดหน้าตาเดิม emoji ใน `app_v2.js` เหลือ 98 (จาก 535; 251 หลัง Phase 3–5 และ 98 หลัง r226 ที่ย้ายไอคอนที่โค้ดเลือกเองไปเป็น key ของ `MTIcons`) และเพดานใน `tests/emoji_ratchet.test.js` ถูกปรับตามจริง ส่วนที่เหลือคือแผนที่ emoji → ไอคอน (`icons_v2.js`), ข้อมูลตัวอย่าง และไอคอนที่ผู้ใช้เก็บไว้ ซึ่ง `iconFor()` แปลงเป็น tile; `bnpl.js`, `onboarding.js`, `quick_capture.js`, `shortcut_capture.js` และ `upcoming_obligations.js` ไม่มี emoji แล้ว

## 5. ข้อควรระวัง

- ข้อความแจ้งเตือน push (`notifications_v2.js`) แสดงนอกแอป SVG ใช้ไม่ได้ → ข้อความล้วน
- CSV export ส่งออกชื่อหมวด ไม่ใช่ไอคอน — ไม่ต้องเปลี่ยน
- ผู้ใช้ที่เคยเลือก emoji เองที่ไม่อยู่ในตาราง จะเห็นไอคอน `other` จนกว่าจะเลือกใหม่ ควรมี badge "เลือกไอคอนใหม่" ในหน้าหมวดหมู่
