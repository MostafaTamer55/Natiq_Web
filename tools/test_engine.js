// node web/tools/test_engine.js -> يختبر منطق NatiqEngine (نفس نوت بوك 04) بموديلات وهمية
const assert = require('assert');
const LET = ['Alef', 'Beh', 'Lam'];
const CTRL = ['Done', 'delete', 'none', 'space'];
const src = require('fs').readFileSync(require('path').join(__dirname, '../js/natiq-core.js'), 'utf8');
const vm = require('vm'); const ctx = { module: { exports: {} } }; vm.createContext(ctx); vm.runInContext(src, ctx);
const C = ctx.module.exports;
// نحط موديلات بأوزان تخلّي الناتج ثابت: MLP بطبقة واحدة bias بس
function mlpFor(label, conf) {
  const K = LET.length, b = LET.map(l => l === label ? Math.log(conf) : Math.log((1 - conf) / (K - 1)));
  return { classes: LET, coefs: [Array.from({ length: 42 }, () => new Array(K).fill(0))], intercepts: [b] };
}
function rfFor(cmd, conf) {
  const cls = CTRL, v = cls.map(c => c === cmd ? conf : (1 - conf) / 3);
  return { classes: cls, trees: [{ l: [-1], r: [-1], f: [-2], t: [-2], v: [v] }] };
}
const hand = (x = 0.5) => Array.from({ length: 21 }, (_, i) => [x + (i % 5) * 0.01, 0.5 - Math.floor(i / 5) * 0.03]);
const e = new C.NatiqEngine(mlpFor('Alef', 0.95), rfFor('none', 0.9));
let t = 0; const dt = 1 / 30;
const run = (secs, hands, fn) => { const evs = []; for (let i = 0; i < Math.round(secs / dt); i++) { t += dt; if (fn) fn(i); evs.push(e.step({ hands: hands(), w: 1280, h: 720, now: t })); } return evs; };
// 1) إيد ثابتة على ا نص ثانية -> حرف واحد
run(0.5, () => [hand()]);
assert.strictEqual(e.text, 'ا', 'hold 0.5s = one letter, got ' + JSON.stringify(e.text));
// 2) فضل ماسك 1.1 ثانية كمان -> يتكرر مرة
run(1.05, () => [hand()]);
assert.strictEqual(e.text, 'اا', 'repeat after 1s');
// 3) ثقة ضعيفة -> مفيش حرف
e.sign = mlpFor('Beh', 0.4); run(1.0, () => [hand()]);
assert.strictEqual(e.text, 'اا', 'low conf ignored');
// 4) شيل الإيد 1.6 ثانية -> مفيش مسافة لوحدها
run(1.6, () => []);
assert.strictEqual(e.text, 'اا', 'no automatic space');
// 5) ب بثقة عالية
e.sign = mlpFor('Beh', 0.9); run(0.4, () => [hand()]);
assert.strictEqual(e.text, 'ااب');
// 6) هزة -> مابتمسحش ومابتكتبش حرف (المسح بإشارة delete بس)
let k = 0; run(0.5, () => [hand(0.3 + ((k++ % 2) ? 0.4 : 0))]);
assert.ok(e.text.startsWith('ااب') && e.text.length <= 'ااب'.length + 1, 'shake must not delete, got ' + JSON.stringify(e.text));
const afterShake = e.text;
// 7) Done بثقة 0.7 (أقل من 0.8) ثانيتين -> مفيش كلام
run(0.6, () => []); e.ctrl = rfFor('Done', 0.7);
let evs = run(2, () => [hand(0.3), hand(0.7)]);
assert.ok(!evs.some(v => v.say), 'Done below 0.8 must not speak');
// 8) Done بثقة 0.9: نص ثانية لأ، ثانية كاملة آه، ومرة واحدة بس
e.ctrl = rfFor('none', 0.9); run(0.3, () => [hand(0.3), hand(0.7)]);
e.ctrl = rfFor('Done', 0.9);
evs = run(0.6, () => [hand(0.3), hand(0.7)]);
assert.ok(!evs.some(v => v.say), 'not before 1s');
evs = run(1.5, () => [hand(0.3), hand(0.7)]);
const says = evs.filter(v => v.say);
assert.strictEqual(says.length, 1, 'Done fires exactly once');
assert.strictEqual(says[0].say, afterShake.trim());
assert.strictEqual(e.text, '', 'text cleared after Done');
// 9) delete بالإيدين
e.ctrl = rfFor('none', 0.9); run(1, () => []); e.sign = mlpFor('Lam', 0.95); run(0.4, () => [hand()]);
assert.strictEqual(e.text, 'ل'); run(0.6, () => []);
e.ctrl = rfFor('delete', 0.9); run(0.5, () => [hand(0.3), hand(0.7)]);
assert.strictEqual(e.text, '', 'two-hand delete');
// 10) مفيش auto-end: الجملة مش بتتقال لوحدها بعد وقت طويل من غير إيد
run(0.6, () => []); e.sign = mlpFor('Lam', 0.95); run(0.4, () => [hand()]); evs = run(10, () => []);
assert.ok(!evs.some(v => v.say), 'no auto end');
assert.ok(evs.some(v => v.prefetch === 'ل'), 'prefetch when hand down');
// 11) delete ماسكه 3 ثواني على 60 fps: مسحة أول ما يثبت وبعدين كل ثانية (مش كل 12 فريم)
run(1, () => []); e.ctrl = rfFor('none', 0.9);
e.text = 'ابتثجحخدذر'; const before = e.text.length;
e.ctrl = rfFor('delete', 0.9);
const dt60 = 1 / 60; let dels = 0;
for (let i = 0; i < 180; i++) { t += dt60; if (e.step({ hands: [hand(0.3), hand(0.7)], w: 1280, h: 720, now: t }).deleted) dels++; }
assert.ok(dels >= 3 && dels <= 4, 'delete held 3s at 60fps should delete 3-4 letters, got ' + dels);
assert.strictEqual(e.text.length, before - dels);
// 12) هز الإيد 3 ثواني على 60 fps: مفيش أي مسح
e.ctrl = rfFor('none', 0.9); run(1, () => []);
e.text = 'ابتثجحخدذر'; let sh = 0, kk = 0;
for (let i = 0; i < 180; i++) { t += dt60; if (e.step({ hands: [hand(0.3 + ((kk++ % 6) < 3 ? 0.4 : 0))], w: 1280, h: 720, now: t }).deleted) sh++; }
assert.strictEqual(sh, 0, 'shake must never delete');
assert.ok(e.text.startsWith('ابتثجحخدذر'), 'text kept after shake, got ' + e.text);
console.log('ENGINE TESTS OK (12 scenarios)');
