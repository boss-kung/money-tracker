# Money Tracker — Shortcut แบบง่าย

Shortcut นี้ไม่ต้องมี regex หรือ JSON 19 ช่องบน iPhone อีกต่อไป ตัว Shortcut ส่งเพียงข้อความดิบกับชนิดการจับภาพ แล้ว Money Tracker จะ parse UOB, SCB และ LINE Wallet ฝั่ง server

เวอร์ชัน Native ที่แก้ไขจะตรวจ input ก่อนส่งทุกครั้ง ถ้า Automation ไม่ส่งข้อความ จะขึ้นคำแนะนำบนเครื่องและไม่ยิง request ที่ทำให้เกิด `invalid_capture`.

> **สำคัญ (ธ.ค. 2026):** ไฟล์ `Money Tracker - Notification Inbox` รุ่นก่อนหน้าอ่าน input ผิดตัว (ได้เวลาปัจจุบันแทนข้อความแจ้งเตือน) จึงดูเหมือน "ไม่จับแจ้งเตือน" ทั้งที่ Automation ทำงาน. รุ่นใหม่อ่าน **Shortcut Input** โดยตรงเป็น action แรก และไม่เปิด Quick Look ระหว่างรันจาก Automation. ถ้าติดตั้งไฟล์ไว้ก่อนหน้านี้ให้ลบแล้วติดตั้งไฟล์ที่ build ใหม่ (ต้อง build และ sign บน Mac ด้วย `python3 scripts/build_ios_shortcuts.py`) หรือแก้เองใน Shortcut: ให้ `Get Text from Input` เป็น action แรกและตั้ง Input = `Shortcut Input`

## 1. สร้าง Shortcut เดียว

สร้าง Shortcut ชื่อ `Money Tracker Capture` แล้วใส่ action ตามลำดับนี้:

1. `Get Shortcut Input`
2. `If Shortcut Input has any value`
   - ในแขนง `If`: `Get Text from Input` → ตั้งชื่อตัวแปร `Raw Text`
   - ตั้งค่า Text เป็น `line_notification` → ตัวแปร `Capture Method`
   - ใน `Otherwise`: `Get What's On Screen` → `Get Text from Input` → `Raw Text`
   - ตั้งค่า Text เป็น `whats_on_screen` → `Capture Method`
3. `Dictionary` มี 2 key:

```text
raw_text       Raw Text
capture_method Capture Method
```

4. `Get Contents of URL`

```text
URL: https://bwtoyxxwwmsaoaitihqj.supabase.co/functions/v1/ingest-shortcut-capture
Method: POST
Request Body: JSON
JSON: Dictionary จากข้อ 3
Header: Content-Type = application/json
Header: Authorization = Bearer <device token>
```

แทน `<device token>` ด้วย Token ที่สร้างจาก **Money Tracker → เพิ่มเติม → ตั้งค่า → เชื่อมต่อ iOS Shortcut** โดยวางทั้งค่า เช่น `mtst_v1....` ต่อท้ายคำว่า `Bearer `

5. `Quick Look` เพื่อดูผลตอบกลับ — ใช้ระหว่างทดสอบเท่านั้น เมื่อใช้กับ Automation แบบ Run Immediately ให้ลบออก (มิฉะนั้นจะเด้งทับหน้าจอทุกครั้งที่มีแจ้งเตือน) แล้วดูผลที่หน้า **เชื่อมต่อ iOS Shortcut** แทน

อย่าใช้ Supabase anon key หรือ service-role key แทน device token

## 2. Automation เดียวสำหรับแจ้งเตือนการเงินทุกแอป

การติดตั้ง Shortcut อย่างเดียว **ยังไม่สร้าง Automation** ให้ ต้องสร้าง Personal Automation บน iPhone:

1. แอป Shortcuts → **Automation** → **+** → เลือก trigger **Notification**
2. ที่ **App** เลือกแอปการเงินทั้งหมดที่ใช้ในครั้งเดียว เช่น K PLUS, SCB EASY, MAKE by KBank, Krungthai NEXT, เป๋าตัง, ttb touch, KMA / UCHOOSE, KTC Mobile, Bualuang mBanking, MyMo, UOB TMRW, TrueMoney, ShopeePay, **Messages** (SMS ธนาคาร) และ **LINE** (LINE Official ของธนาคาร)
   - ถ้า iOS รุ่นของคุณให้เลือกได้ทีละแอป ให้สร้าง Automation แยกต่อแอป โดยทุกตัวเรียก Shortcut เดียวกัน
   - ไม่ต้องใส่ filter ข้อความสำหรับแอปธนาคาร: server จะคัดแจ้งเตือนที่ไม่ใช่รายการเงินทิ้งเอง
3. เลือก **Run Immediately** (ไม่ใช่ Run After Confirmation) และปิด **Notify When Run**
4. เพิ่ม action **Run Shortcut** → `Money Tracker - Notification Inbox` แล้วตั้ง Input เป็น Magic Variable **Notification** (หรือ action `Text` ที่รวม Title, Subtitle และ Body ไว้ก่อนหน้า — ใช้ได้ทั้งสองแบบกับไฟล์รุ่นใหม่)
5. ทดสอบ: ทำรายการเล็ก ๆ หรือรอแจ้งเตือนจริง แล้วเปิด **Money Tracker → เพิ่มเติม → ตั้งค่า → เชื่อมต่อ iOS Shortcut** ดูบรรทัด **ได้รับล่าสุด** ใต้ Token
   - ถ้าเวลาไม่ขยับเลย แปลว่า Automation ไม่ได้ถูกเรียก หรือ Token ใน Shortcut ไม่ถูกต้อง
   - ถ้าขยับแต่ขึ้น `ข้าม: …` แปลว่าส่งถึงแล้วแต่ข้อความไม่ใช่รายการเงิน (เช่น OTP หรือโปรโมชัน)

### สิ่งที่ server ทำกับแจ้งเตือนแต่ละอัน

| ข้อความ | ผลลัพธ์ | เก็บอะไร |
|---|---|---|
| รูปแบบที่ระบบรู้จัก (UOB, SCB Connect, LINE Pay, โปรไฟล์ที่สอนไว้) | เข้า Inbox พร้อมจำนวนเงิน/ร้านค้า | ข้อมูลรายการแบบเข้ารหัส |
| ดูเหมือนรายการเงิน (มีคำอย่าง เงินออก/ชำระ/โอน/spent และจำนวนเงิน) แต่ยังไม่รู้จักรูปแบบ | เข้า Inbox เป็น **แจ้งเตือนที่ยังอ่านไม่ได้** | ข้อความแบบเข้ารหัส เปิดดูได้ตอนตรวจเท่านั้น |
| OTP, โปรโมชัน, แชต, ข้อความว่าง | `ignored` ไม่เข้า Inbox | ไม่เก็บข้อความใด ๆ เก็บแค่รหัสผลลัพธ์ล่าสุดไว้แสดงในหน้า Token |

รายการ **แจ้งเตือนที่ยังอ่านไม่ได้** มีปุ่ม **สร้างรายการเอง** (เติมจำนวนเงินและรายจ่าย/รายรับที่เดาได้ไว้ให้ตรวจ), **สอนรูปแบบนี้** (เปิดหน้าสร้างโปรไฟล์พร้อมข้อความตัวอย่าง) และ **ทิ้งรายการ**

### LINE และ Messages (ความเป็นส่วนตัว)

LINE และ Messages มีแชตส่วนตัวปนอยู่ ระบบจะไม่เก็บข้อความที่ไม่มีทั้งคำธุรกรรมและจำนวนเงิน แต่แชตอย่าง "โอนเงิน 500 บาทแล้วนะ" อาจเข้า Inbox เป็นรายการต้องตรวจ. ถ้าไม่ต้องการส่งแชตออกจากเครื่องเลย ให้แยก LINE/Messages ไปเป็น Automation ของตัวเองและใส่ filter ข้อความ/ผู้ส่ง เช่นชื่อ LINE Official ของธนาคาร หรือคำว่า `บาท` (filter หลายตัวใน automation เดียวอาจถูกตีความเป็น AND จึงควรแยก automation ต่อเงื่อนไข)

Rate limit คือ 30 ครั้งต่อนาทีต่อ Token ซึ่งเกินพอสำหรับแจ้งเตือนธนาคาร แต่กลุ่มแชตที่คุยรัว ๆ ใน LINE อาจชนได้ — เป็นอีกเหตุผลที่ควรใส่ filter ให้ LINE

ถ้าส่ง `Notification` object ตรง ๆ แล้ว iOS บางรุ่นให้เฉพาะชื่อแอปหรือข้อความว่าง ให้เปลี่ยนเป็น action `Text` ที่รวม Title, Subtitle และ Body. การรัน Shortcut จากแอป Shortcuts โดยไม่ส่ง input ไม่ใช่การทดสอบ Notification path

## 3. ใช้จับจากหน้าจอ

เปิดหน้า UOB, SCB Connect หรือ LINE Wallet แล้วรัน Shortcut ชื่อเดียวกับที่ตั้งไว้จากแอป Shortcuts, Action Button หรือ Back Tap

เมื่อไม่มี Shortcut Input ระบบจะใช้ `Get What's On Screen` เอง แล้วส่งข้อความหน้าจอทั้งก้อนให้ server แยกธุรกรรมที่รองรับทุกรายการตามลำดับบนจอ. UOB Thai/English ที่เป็นธุรกรรมเดียวกันจะถูกรวมเป็นรายการเดียว และแต่ละธุรกรรมจะเข้า Inbox แยกกัน

## 4. ผลลัพธ์และความปลอดภัย

- `queued` = จำนวนรายการใหม่ที่เข้า Shortcut Inbox
- `duplicate` = จำนวนรายการที่เคยรับแล้ว ระบบไม่สร้างซ้ำ
- `failed` = กลุ่มข้อความที่มีจุดเริ่มต้นธุรกรรมแต่ server อ่านไม่ได้ ให้กรอกเองหรือจับภาพใหม่; รายการที่อ่านได้ยังเข้า Inbox ตามปกติ (จากการจับหน้าจอ)
- `needs_review: true` = แจ้งเตือนเข้า Inbox แล้วแต่ต้องตรวจเอง
- `ignored` พร้อม `reason` (`otp`, `promotion`, `not_financial`, `empty`, `profile_rule`) = ไม่ใช่รายการเงิน ไม่มีอะไรถูกเก็บ
- ครั้งแรกของรายการใหม่ตอบ `202`; ถ้าทุกรายการเป็นของเดิมตอบ `200 duplicate`
- ส่งข้อความเดิมซ้ำตอบ `200 duplicate` และไม่สร้างรายการซ้ำ
- ถ้าตอบ `ingest_failed` ให้รัน Shortcut เดิมซ้ำได้อย่างปลอดภัย ระบบจะ dedupe แถวที่เข้าแล้วและเติมเฉพาะรายการที่ยังไม่เข้า
- รายการจะเข้า **Transactions → รายการจาก Shortcut** เท่านั้น
- ต้องเปิดดู แก้ไข และกด Save เองจึงจะสร้าง Transaction จริง
- ถ้า Token รั่ว ให้ revoke จากหน้าเชื่อมต่อ iOS Shortcut แล้วสร้างใหม่

## 5. วันที่รายการและการส่งซ้ำ

Native Shortcut จะบันทึก `captured_at` ด้วย `Current Date` เพียงครั้งเดียวตอนเริ่ม workflow แล้วแปลงเป็น ISO 8601 ที่มี offset (`yyyy-MM-dd'T'HH:mm:ssXXX`, เวลา Asia/Bangkok) ก่อนส่งทุกครั้ง จึงไม่ใช้วันที่ของรายการก่อนหน้าเป็นวันที่รายการถัดไป

ใน Inbox วันที่ร่างรายการเลือกตามลำดับนี้: `transaction_date` จากข้อความธนาคาร → วันที่ของ `transaction_datetime` → วันที่ของ `captured_at`. ถ้าไม่มีวันที่ในข้อความ ระบบจะแสดงคำเตือนว่าใช้วันที่รับแจ้งเตือน โปรดตรวจสอบก่อนกด **บันทึก**. รายการจากหน้าจอเดียวกันแต่ละกลุ่มจะเก็บวันของตัวเอง

กดส่งซ้ำทันทีหลัง network error ได้อย่างปลอดภัย: รายการเดิมภายในหน้าต่างประมาณ 5 นาทีจะเป็น `duplicate` และไม่สร้างแถวใหม่. หากเป็นการซื้อรายการเดิมที่ส่งช้ากว่านั้นและไม่มีเลขอ้างอิง/เวลาในข้อความ อาจเข้า Inbox เป็นรายการใหม่ ให้ตรวจสอบก่อนบันทึกเสมอ

## 6. เพิ่มแอปธนาคารเอง เช่น UCHOOSE

ไปที่ **เพิ่มเติม → ตั้งค่า → รูปแบบแจ้งเตือนธนาคาร → เพิ่มแอปธนาคาร** แล้ววางตัวอย่างแจ้งเตือนที่คัดจากเครื่อง 2 รายการ (เช่น ซื้อสินค้า 1 รายการและคืนเงิน 1 รายการถ้ามี). ตัวอย่างอยู่ในหน่วยความจำของหน้านี้เท่านั้น ไม่ถูกส่งไปสร้างโปรไฟล์

กรอกคำที่ต้องมี เช่น ชื่อแอปหรือธนาคาร (คั่นด้วย comma/ขึ้นบรรทัดใหม่) และคำที่ต้องไม่พบ เช่น `OTP, รหัสผ่าน` ถ้ามี. เลือกจำนวน THB และทิศทางให้ตรงในตัวอย่าง จากนั้นกด **ทดสอบในเครื่อง** ให้ได้ผลลัพธ์ complete หนึ่งรายการก่อนกดบันทึก. ระบบรับเฉพาะ anchor แบบข้อความธรรมดาและช่องดึงค่าที่จำกัด ไม่รับ regex หรือโค้ด. หลังบันทึกให้สร้าง Personal Automation ของ LINE โดยเพิ่ม Text `MT-PROFILE:<รหัส 6 ตัว>` ต่อด้วย Title, Subtitle และ Message/Body ของ Notification แล้วส่งเข้า `Money Tracker - Notification Inbox`

ถ้ารูปแบบไม่ตรง รายการจะเข้า Inbox เป็น `ต้องตรวจเอง` โดยไม่เติมจำนวนเงิน/ร้านค้าให้เดาเอง: เลือก **สร้างรายการเอง**, **ปรับรูปแบบ** หรือ **ทิ้งรายการ**. ข้อความ OTP/การตลาดที่ตรง `mustNotContain` จะตอบ `ignored` และไม่สร้าง Inbox row. ถ้าโปรไฟล์ถูกปิดหรือลบไปแล้ว แจ้งเตือนที่มี `MT-PROFILE` เดิมจะไม่หาย แต่ถูกส่งต่อให้ parser ปกติและถังต้องตรวจแทน

คู่มือเดิมแบบ parser/action map บน iPhone ยังเป็น legacy และเลือกเฉพาะ block ล่าสุด; อย่าใช้เมื่อต้องการเก็บหลายธุรกรรมจากหน้าจอเดียว. เก็บไว้เป็นเอกสารขั้นสูง: `money-tracker-shortcut-setup-th.md`
