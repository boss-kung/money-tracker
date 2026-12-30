// Sample data only. Same synthetic numbers as the "current" screenshots, so before/after compare like for like.
window.D = {
  today: 'พุธ 30 ธันวาคม',
  liquid: 325108, card: 41634, bills: 8491, usable: 274983, net: 394628, debt: 52880, income: 52000, expense: 35533.5, score: 78,
  cats: [
    { id: 'coffee', n: 'กาแฟ', i: 'coffee' }, { id: 'food', n: 'อาหาร', i: 'food' }, { id: 'transport', n: 'เดินทาง', i: 'car' }, { id: 'health', n: 'สุขภาพ', i: 'health' },
    { id: 'fun', n: 'บันเทิง', i: 'ticket' }, { id: 'shopping', n: 'ช้อปปิ้ง', i: 'shopping' }, { id: 'home', n: 'บ้าน', i: 'home' }, { id: 'bills', n: 'บิล', i: 'bolt' }
  ],
  wallets: [
    { id: 'kb', n: 'กสิกร หลัก', t: 'ธนาคาร', i: 'bank', c: '#138F2D', b: 83108, g: 'cash' }, { id: 'scb', n: 'SCB เงินเดือน', t: 'ธนาคาร', i: 'bank', c: '#4E2E7F', b: 106000, g: 'cash' },
    { id: 'save', n: 'ออมฉุกเฉิน Dime!', t: 'ออมทรัพย์', i: 'bank', c: '#2563EB', b: 136000, g: 'cash' }, { id: 'cash', n: 'เงินสด', t: 'เงินสด', i: 'cash', c: '#0F766E', b: -1837, g: 'cash' }, { id: 'tm', n: 'TrueMoney', t: 'E-Wallet', i: 'ewallet', c: '#F97316', b: -9409, g: 'cash' },
    { id: 'ktc', n: 'KTC Platinum', t: 'บัตรเครดิต', i: 'card', c: '#B91C1C', b: -25708, g: 'card', due: 9247, when: 'เลยกำหนด 20 วัน', lim: 80000 }, { id: 'uob', n: 'UOB One', t: 'บัตรเครดิต', i: 'card', c: '#1D4ED8', b: -15926, g: 'card', due: 12443, when: 'ค้าง 2 รอบ', lim: 120000 },
    { id: 'gold', n: 'ทองคำ', t: '2 บาททอง', i: 'gold', c: '#CA8A04', b: 122400, g: 'inv' }
  ],
  needs: [
    { id: 'uob', n: 'UOB One', i: 'card', tone: 'expense', tag: 'ค้าง 2 รอบ', sub: 'ตั้งแต่ 25 พ.ย.', a: 12443, act: 'ชำระ', kind: 'card' }, { id: 'ktc', n: 'KTC Platinum', i: 'card', tone: 'expense', tag: 'เลย 20 วัน', sub: 'ครบกำหนด 10 ธ.ค.', a: 9247, act: 'ชำระ', kind: 'card' },
    { id: 'net', n: 'อินเทอร์เน็ตบ้าน', i: 'bolt', tone: 'amber', tag: 'พรุ่งนี้', sub: 'บิล · กสิกร หลัก', a: 641, act: 'จ่ายแล้ว', kind: 'bill' }, { id: 'nf', n: 'Netflix', i: 'recurring', tone: 'expense', tag: 'เลย 2 วัน', sub: 'รายการประจำ · UOB', a: 419, act: 'บันทึก', kind: 'bill' }
  ],
  tx: [
    { id: 1, d: 'เมื่อวาน', n: 'Lazada', c: 'shopping', w: 'cash', a: -1920 }, { id: 2, d: '28 ธ.ค.', n: 'แม็คโคร', c: 'home', w: 'ktc', a: -1648 }, { id: 3, d: '28 ธ.ค.', n: 'SF Cinema', c: 'fun', w: 'kb', a: -149 }, { id: 4, d: '28 ธ.ค.', n: 'SF Cinema', c: 'fun', w: 'uob', a: -572 }, { id: 5, d: '28 ธ.ค.', n: 'การไฟฟ้า', c: 'bills', w: 'kb', a: -1284.5 },
    { id: 6, d: '27 ธ.ค.', n: 'Steam', c: 'fun', w: 'kb', a: -654 }, { id: 7, d: '26 ธ.ค.', n: 'SCB → กสิกร หลัก', c: 'transfer', w: 'kb', a: 15000, tr: 1 }, { id: 8, d: '25 ธ.ค.', n: 'บริษัท · เงินเดือน', c: 'salary', w: 'scb', a: 52000 }, { id: 9, d: '25 ธ.ค.', n: 'Grab Food', c: 'food', w: 'kb', a: -116 }
  ],
  repeat: [{ n: 'Café Amazon', c: 'coffee', a: 65, w: 'kb' }, { n: 'BTS', c: 'transport', a: 47, w: 'tm' }, { n: '7-Eleven', c: 'food', a: 89, w: 'cash' }],
  budgets: [{ c: 'shopping', s: 7285, l: 5000 }, { c: 'fun', s: 2934, l: 1500 }, { c: 'coffee', s: 1025, l: 1500 }, { c: 'transport', s: 1333, l: 4000 }, { c: 'food', s: 2798, l: 9000 }],
  spend: [['health', 10242], ['home', 8632], ['shopping', 7285], ['fun', 2934], ['food', 2798], ['transport', 1333], ['bills', 1284.5], ['coffee', 1025]],
  goals: [{ n: 'เงินสำรอง 6 เดือน', i: 'shield', s: 136000, t: 240000, by: 'ก.พ. 2571', m: 8000 }, { n: 'ทริปญี่ปุ่น', i: 'travel', s: 21500, t: 60000, by: 'ก.ค. 2570', m: 5500 }],
  next: [{ d: '31 ธ.ค.', n: 'อินเทอร์เน็ตบ้าน', i: 'bolt', a: -641 }, { d: '1 ม.ค.', n: 'ค่าเช่าห้อง', i: 'home', a: -9500 }, { d: '9 ม.ค.', n: 'KTC รอบ ธ.ค.', i: 'card', a: -13871 }, { d: '10 ม.ค.', n: 'ประกันรถ', i: 'car', a: -7850 }, { d: '25 ม.ค.', n: 'เงินเดือน', i: 'salary', a: 52000 }],
  days: [1920, 2100, 2080, 1900, 3650, 3500, 960, 120, 990, 610, 2150, 4600, 2460, 0]
}
