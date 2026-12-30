import { parseSlipText } from './shortcut_slip_parser.ts'

function equal(actual: unknown, expected: unknown, message = '') {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message} ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`)
}

// Synthetic OCR text shaped like SCB EASY / TrueMoney slips. Names and numbers are made up.
const scbTransfer = [
  'SCB',
  'โอนเงินสำเร็จ',
  '03 ธ.ค. 2568 - 14:05',
  'รหัสอ้างอิง: 202512031405ABC1234',
  'จาก',
  'นาย ทดสอบ ตัวอย่าง',
  'xxx-xxx123-4',
  'ไปยัง',
  'นางสาว ผู้รับ ทดลอง',
  'xxx-xxx567-8',
  'จำนวนเงิน',
  '1,250.00',
  'ค่าธรรมเนียม',
  '0.00',
].join('\n')

const scbQrPayment = [
  'จ่ายบิลสำเร็จ',
  '3 ธ.ค. 68 09:41',
  'เลขที่รายการ 01234567890123',
  'ไปยัง ร้านกาแฟทดสอบ',
  'จำนวนเงิน 65.00 บาท',
  'scb easy',
].join('\n')

const trueMoney = [
  'TrueMoney',
  'ชำระเงินสำเร็จ',
  '฿ 89.00',
  'ผู้รับ',
  'TEST MART สาขา 1',
  'วันที่ทำรายการ',
  '03 ธ.ค. 68',
  '21:15',
  'เลขที่รายการ',
  '50012345678901',
].join('\n')

Deno.test('SCB EASY transfer slip yields amount, payee, account, reference and Bangkok time', () => {
  equal(parseSlipText(scbTransfer), {
    source: 'scb_easy_slip', bank: 'SCB', amount: '1250.00', direction: 'debit', merchant: 'นางสาว ผู้รับ ทดลอง', accountLast4: '1234',
    transactionReference: '202512031405ABC1234', transactionDate: '2025-12-03', transactionDateTime: '2025-12-03T14:05:00+07:00', complete: true,
  })
})

Deno.test('two-digit Buddhist year and inline labels are read', () => {
  const slip = parseSlipText(scbQrPayment)
  equal([slip?.source, slip?.amount, slip?.merchant, slip?.transactionReference, slip?.transactionDateTime], ['scb_easy_slip', '65.00', 'ร้านกาแฟทดสอบ', '01234567890123', '2025-12-03T09:41:00+07:00'])
})

Deno.test('TrueMoney slip with currency mark and time on its own line', () => {
  const slip = parseSlipText(trueMoney)
  equal([slip?.source, slip?.bank, slip?.amount, slip?.merchant, slip?.transactionReference, slip?.transactionDateTime, slip?.complete], ['truemoney_slip', 'TrueMoney', '89.00', 'TEST MART สาขา 1', '50012345678901', '2025-12-03T21:15:00+07:00', true])
})

Deno.test('English slip and generic bank fallback', () => {
  const slip = parseSlipText('Transfer Successful\n03 Dec 2025 18:20\nAmount 300.50 THB\nTo JOHN TEST\nRef No. TXN99887766')
  equal([slip?.source, slip?.amount, slip?.merchant, slip?.transactionReference, slip?.transactionDateTime], ['bank_slip', '300.50', 'JOHN TEST', 'TXN99887766', '2025-12-03T18:20:00+07:00'])
})

Deno.test('fee is never mistaken for the amount', () => {
  const slip = parseSlipText('โอนเงินสำเร็จ\nค่าธรรมเนียม 10.00 บาท\nจำนวนเงิน 500.00 บาท\nรหัสอ้างอิง ABC123456')
  equal(slip?.amount, '500.00')
})

Deno.test('a slip without reference or time is readable but incomplete', () => {
  const slip = parseSlipText('โอนเงินสำเร็จ\nจำนวนเงิน 40.00 บาท')
  equal([slip?.amount, slip?.complete], ['40.00', false])
})

Deno.test('photos that are not completed slips return null', () => {
  for (const text of ['เมนูวันนี้ ข้าวผัด 50.00 บาท', 'Screenshot of a chat', 'โอนเงินสำเร็จ', '']) equal(parseSlipText(text), null, text)
})

Deno.test('OCR that splits Thai SARA AM still matches labels', () => {
  const decomposed = 'โอนเงินสำเร็จ\nจำนวนเงิน 12.00 บาท\nรหัสอ้างอิง REF0001'.normalize('NFKC')
  equal(parseSlipText(decomposed)?.amount, '12.00')
})

Deno.test('a failed transfer screen is not a slip', () => {
  for (const text of ['โอนเงินไม่สำเร็จ\nจำนวนเงิน 500.00 บาท\nรหัสอ้างอิง ABC123456', 'Transfer unsuccessful\nAmount 300.50 THB\nRef No. TXN99887766']) equal(parseSlipText(text), null, text)
})

Deno.test('the slip belongs to the bank that paid, not the one that received', () => {
  const slip = (from: string, to: string) => parseSlipText(['โอนเงินสำเร็จ', '30 ธ.ค. 69 10:15', 'จาก', 'นาย ทดสอบ', from, 'xxx-x-x1234-x', 'ไปยัง', 'นางสาว ผู้รับ', to, 'xxx-x-x5678-x', 'จำนวนเงิน', '100.00 บาท', 'เลขที่รายการ 0123456789'].join('\n'))?.source
  equal(slip('ธ.กสิกรไทย', 'ธ.ไทยพาณิชย์'), 'bank_slip')
  equal(slip('ธ.กสิกรไทย', 'TrueMoney Wallet'), 'bank_slip')
  equal(slip('ธ.ไทยพาณิชย์', 'ธ.กสิกรไทย'), 'scb_easy_slip')
  equal(slip('TrueMoney', 'ธ.ไทยพาณิชย์'), 'truemoney_slip')
})
