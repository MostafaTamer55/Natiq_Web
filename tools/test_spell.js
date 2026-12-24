// node tools/test_spell.js : اختبار تحويل النص لإشارات (js/natiq-spell.js)
const fs = require('fs'), path = require('path');
const { spell, KEY } = require('../js/natiq-spell.js');
const show = t => spell(t).map(x => x.type === 'sign' ? x.key : x.type === 'space' ? '_' : `"${x.src}"`).join(' ');
const CASES = [
  ['السلام عليكم', 'Al Seen Laa Meem _ Ain Lam Yeh Kaf Meem'],
  ['السَّلامُ', 'Al Seen Laa Meem'],
  ['لا', 'Laa'], ['لأ', 'Laa'], ['الآن', 'Al Alef Noon'], ['الأهلي', 'Al Alef Heh Lam Yeh'], ['اللاعب', 'Al Laa Ain Beh'],
  ['والبيت', 'Waw Al Beh Yeh Teh'], ['بالسلامة', 'Beh Al Seen Laa Meem Teh_Marbuta'],
  ['والدي', 'Waw Alef Lam Dal Yeh'], ['والدتي', 'Waw Alef Lam Dal Teh Yeh'], ['مالك', 'Meem Alef Lam Kaf'], ['قال', 'Qaf Alef Lam'],
  ['ألم', 'Alef Lam Meem'], ['سؤال', 'Seen Waw Alef Lam'], ['شيء', 'Sheen Yeh "ء"'], ['على', 'Ain Lam Yeh'], ['مسئول', 'Meem Seen Yeh Waw Lam'],
  ['الساعة 5:30', 'Al Seen Alef Ain Teh_Marbuta _ "5:30"'], ['٣ أيام', '"٣" _ Alef Yeh Alef Meem'], ['OK يا باشا', '"OK" _ Yeh Alef _ Beh Alef Sheen Alef'],
  ['إزيك؟', 'Alef Zain Yeh Kaf'], ['ﻻ', 'Laa'], ['شكـــراً', 'Sheen Kaf Reh Alef'], ['  أهلا \n بيك ', 'Alef Heh Laa _ Beh Yeh Kaf'], ['', ''], ['؟!', ''], ['👍', ''],
];
let bad = 0;
for (const [t, want] of CASES) { const got = show(t); if (got !== want) { bad++; console.log('FAIL', JSON.stringify(t), '\n  got ', got, '\n  want', want); } }
// النص المعروض لازم يفضل زي ما اتكتب
for (const t of ['السَّلامُ عليكم، إزيك؟', 'الساعة 5:30', '«أهلا»']) if (spell(t).map(x => x.src).join('') !== t) { bad++; console.log('FAIL src', t, spell(t).map(x => x.src).join('')); }
// كل إشارة لازم ليها صورة، وكل الصور مستخدمة
const have = new Set(fs.readdirSync(path.join(__dirname, '../assets/letters')).map(f => f.replace('.webp', '')));
const used = new Set([...Object.values(KEY), 'Al', 'Laa']);
for (const k of used) if (!have.has(k)) { bad++; console.log('FAIL no image', k); }
for (const k of have) if (!used.has(k)) { bad++; console.log('FAIL unused image', k); }
console.log(bad ? `${bad} FAILED` : `SPELL OK (${CASES.length} cases, ${used.size} signs)`); process.exit(bad ? 1 : 0);
