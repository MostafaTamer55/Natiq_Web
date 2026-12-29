// node tools/test_words.js -> يقارن js/natiq-words.js بـ Keras، ويجرّب بث حي كامل (سكون -> كلمة -> سكون ...)
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const W = require('../js/natiq-words.js');
const at = p => path.join(__dirname, p);
const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(at('../models/words_model.js'), 'utf8'), ctx);
const json = ctx.window.NATIQ_WORDS_MODEL, model = new W.WordsModel(json);
const f32 = b => { const u = Buffer.from(b, 'base64'); return new Float32Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.length)); };
const { cases, gate } = JSON.parse(fs.readFileSync(at('words_parity_cases.json'), 'utf8'));

// 1) features + احتمالات = Keras
let dF = 0, dP = 0;
for (const c of cases) {
  const feats = W.liveWindow(c.t, c.raw.map(f32), c.now).map(W.features), want = f32(c.feats);
  feats.forEach((f, t) => f.forEach((v, i) => { dF = Math.max(dF, Math.abs(v - want[t * 136 + i])); }));
  model.proba(feats).forEach((v, i) => { dP = Math.max(dP, Math.abs(v - c.proba[i])); });
}
console.log(`parity: ${cases.length} cases | max feature diff ${dF.toExponential(1)} | max proba diff ${dP.toExponential(1)}`);
assert.ok(dF < 1e-4 && dP < 1e-4);

// 2) WordGate = بايثون
const g = new W.WordGate();
gate.forEach(([l, c, t, mv, want], i) => assert.strictEqual(g.step(l, c, t, mv), want, 'gate step ' + i));
console.log(`gate: ${gate.length} steps OK, ${gate.filter(x => x[4]).length} words`);

// 3) بث حي من المقاطع المسجلة، بنفس طريق الصفحة (WordsEngine + Merge)
function npy(file) { const b = fs.readFileSync(file), n = 10 + b.readUInt16LE(8), d = b.subarray(n); const a = new Float32Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.length)); return Array.from({ length: 30 }, (_, i) => a.subarray(i * 195, i * 195 + 195)); }
const files = {};                                            // i من 20 لـ 29 = آخر 10 مقاطع مسجلة للكلمة
const clip = (w, i) => {
  const all = files[w] ??= fs.readdirSync(at('data_keypoints/' + w)).filter(f => f.endsWith('.npy')).sort().slice(-10);
  return npy(at(`data_keypoints/${w}/${all[(i - 20) % all.length]}`));
};
const words = json.labels.filter(l => !W.SILENT.has(l));
let total = 0, right = 0, extra = 0;
for (let i = 20; i < 30; i++) {
  const e = new W.WordsEngine(json), m = new W.Merge(), got = []; let t = 0;
  const play = (frames, secs) => { const n = Math.round(secs * 20); for (let k = 0; k < n; k++) { t += 0.05; const r = e.step(frames[Math.min(29, Math.floor(k * 30 / n))], t); m.frame(e.raisedSince, '', t); if (r.word && m.addWord(r.word, t)) got.push(r.word); } };
  const order = words.slice(i % words.length).concat(words.slice(0, i % words.length));
  play(clip('idle', i), 2.5);
  for (const w of order) {
    const c = clip(w, i), before = got.length;
    play(c, 2); play(new Array(30).fill(c[29]), 5);          // بيعمل الإشارة ويفضل ماسكها 5 ثواني
    play(clip('idle', i), 2.5);
    const mine = got.slice(before); total++;
    if (mine[0] === json.arabic_map[w]) right++;
    extra += Math.max(0, mine.length - 1);
  }
}
console.log(`stream: ${right}/${total} words correct, ${extra} extra words`);
assert.ok(right >= total * 0.9 && extra === 0, 'stream test');

// 3ب) كلمة ورا كلمة من غير ما ينزل إيده (للمعلومية، من غير شرط)
let tr = 0, tn = 0;
for (let i = 20; i < 23; i++) for (const a of words) for (const b of words) if (a !== b) {
  const e = new W.WordsEngine(json), got = []; let t = 0;
  for (const c of [clip('idle', i), clip(a, i), clip(b, i)]) for (let k = 0; k < 44; k++) { t += 0.05; const r = e.step(c[Math.min(29, Math.floor(k * 30 / 44))], t); if (r.word) got.push(r.word); }
  tn++; if (got.join() === [a, b].map(w => json.arabic_map[w]).join()) tr++;
}
console.log(`back-to-back pairs without rest: ${tr}/${tn} exact`);

// 3ب+) كلمة متأخرة: الإيد مرفوعة من زمان -> تتقبل، واللي اتكتب قبل حركتها بكتير يفضل
{
  const m = new W.Merge();
  m.frame(1, '', 1); m.frame(1, 'ك', 2); m.frame(1, 'كت', 6); m.frame(1, 'كتس', 9);
  assert.strictEqual(m.addWord('أهلا', 10), 'كت أهلا ');          // 'س' اتكتبت وسط الحركة
  assert.strictEqual(m.addWord('بخير', 13), 'كت أهلا بخير ');     // كلمة تانية من غير ما ينزل إيده
}

// 3ب++) بعد الكلمة الحروف ترجع من غير ما ينزل إيده: لما شكل الإيد يتغير، أو بعد 6 ثواني
{
  const A = new Array(42).fill(0), B = new Array(42).fill(0.3), jit = A.map((v, i) => (i % 2 ? 0.03 : -0.03));
  const m = new W.Merge(), start = () => { m.frame(1, '', 1, A); m.addWord('أهلا', 2); };
  const play = (shape, from, to) => { for (let t = from; t < to; t += 0.1) m.frame(1, 'أهلا ', t, shape); };
  start(); play(A, 2.05, 3.5); play(jit, 3.5, 4); assert.ok(m.blocked, 'end pose stays blocked');
  play(B, 4, 4.3); assert.ok(!m.blocked, 'new shape frees letters');
  m.reset(); start(); play(A, 2.05, 7.9); assert.ok(m.blocked); play(A, 7.9, 8.3); assert.ok(!m.blocked, 'freed after 6 s');
}

// 3ج) حروف وكلمات مع بعض: Holistic بطيء (4 و 10 فريم/ث) وحرف غلط وسط الحركة لازم يتشال
for (const fps of [4, 10]) {
  let ok = 0, n = 0;
  for (let i = 20; i < 30; i++) {
    const e = new W.WordsEngine(json), m = new W.Merge(); let s = 'كتاب ', t = 0;
    const play = (c, secs, junk) => { const N = Math.round(secs * fps); for (let k = 0; k < N; k++) {
      t += 1 / fps; const r = e.step(c[Math.min(29, Math.floor(k * 30 / N))], t); m.frame(e.raisedSince, s, t);
      if (r.word) s = m.addWord(r.word, t) ?? s;
      if (junk && k === Math.floor(N * 0.6) && !m.blocked && e.raisedSince !== null) s += junk;
    } };
    play(clip('idle', i), 2.5);
    for (const w of words) { const want = s.trimEnd() + ' ' + json.arabic_map[w] + ' '; play(clip(w, i), 2, 'س'); play(clip('idle', i), 2.5); n++; if (s === want) ok++; }
    assert.strictEqual(m.erase(s).trimEnd(), s.trimEnd().split(' ').slice(0, -1).join(' '));     // المسح بيشيل الكلمة كلها
    assert.strictEqual(m.erase('كتاب'), 'كتا');
  }
  console.log(`letters + words at ${fps} fps: ${ok}/${n}`); assert.ok(ok >= n * 0.95);
}

// 4) مفيش حد قدام الكاميرا -> مفيش كلام
const e = new W.WordsEngine(json); let said = 0;
for (let k = 0; k < 200; k++) if (e.step(W.rawFrame(null, null, null, 16 / 9), k * 0.05).word) said++;
assert.strictEqual(said, 0);

// 5) نفس الشخص على كاميرا 16:9 و 4:3 -> نفس الأرقام
const P = Array.from({ length: 23 }, (_, i) => ({ x: 0.3 + 0.017 * i, y: 0.2 + 0.01 * ((i * 7) % 23), z: 0 }));
const wide = P.map(p => ({ x: 0.5 + (p.x - 0.5) * 0.75, y: p.y, z: 0 }));
W.rawFrame(P, null, null, 4 / 3).forEach((v, i) => assert.ok(Math.abs(v - W.rawFrame(wide, null, null, 16 / 9)[i]) < 1e-4));

// 6) نقط الكاميرا (مش معكوسة) -> fromCamera -> نفس الأرقام اللي اتدرّب عليها
const swap = i => i < 1 ? 0 : i < 4 ? i + 3 : i < 7 ? i - 3 : i % 2 ? i + 1 : i - 1;
for (const w of words) for (const f of clip(w, 22)) {
  const pts = (at0, n) => Array.from({ length: n }, (_, i) => [1 - (0.5 + f[(at0 + i) * 3] * 0.2), 0.4 + f[(at0 + i) * 3 + 1] * 0.2]);
  const seen = at0 => f.slice(at0 * 3, (at0 + 21) * 3).some(v => v !== 0), P0 = pts(0, 23);
  const c = W.fromCamera(P0.map((_, i) => P0[swap(i)]), [44, 23].filter(seen).map(k => pts(k, 21)), 4 / 3);
  const got = W.features(W.rawFrame(c.pose, c.lh, c.rh, 4 / 3));
  W.features(f).forEach((v, i) => assert.ok(Math.abs(v - got[i]) < 1e-3, 'fromCamera ' + w + ' ' + i));
}

const t0 = process.hrtime.bigint(); for (let i = 0; i < 50; i++) model.proba(cases[0].raw.map(f32).map(W.features));
console.log(`model ${(Number(process.hrtime.bigint() - t0) / 5e7).toFixed(1)} ms per window`);
console.log('WORDS TESTS OK');
