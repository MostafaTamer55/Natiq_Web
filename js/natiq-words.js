/*
 * natiq-words.js - وضع الكلمات: نفس منطق tools/nateq_words.py بـ JS (features + الموديل + WordGate).
 * مالوش دعوة بالكاميرا، فبيشتغل في المتصفح وفي Node (الاختبار: node tools/test_words.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NatiqWords = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SEQ = 30, RAW = 195, FEAT = 136, WINDOW_S = 2.0, TRAIN_ASPECT = 4 / 3;
  const LH = 23, RH = 44;   // بداية الإيد الشمال واليمين (بالنقط)
  const SILENT = new Set(['idle', 'unknown']);

  /**
   * نقط MediaPipe Holistic لفريم واحد -> 195 رقم (نفس extract_normalized_keypoints في النوت بوك).
   * pose/lh/rh = [{x,y,z}] أو null، من صورة معكوسة (selfie) زي التدريب. aspect = عرض/طول الصورة:
   * التدريب كان على كاميرا 4:3، فبنظبط x عشان كاميرا 16:9 ماتغيّرش شكل الجسم.
   */
  function rawFrame(pose, lh, rh, aspect) {
    const out = new Float32Array(RAW), k = (aspect || TRAIN_ASPECT) / TRAIN_ASPECT;
    if (!pose || pose.length < 23) return out;          // من غير كتاف مفيش مقياس
    const a = pose[11], b = pose[12];
    const cx = (a.x + b.x) / 2 * k, cy = (a.y + b.y) / 2, cz = (a.z + b.z) / 2;
    const s = Math.hypot((a.x - b.x) * k, a.y - b.y);
    if (s < 1e-4) return out;
    const put = (pts, at, n) => {
      if (!pts || pts.length < n) return;
      for (let i = 0; i < n; i++) {
        const o = (at + i) * 3, p = pts[i];
        out[o] = (p.x * k - cx) / s; out[o + 1] = (p.y - cy) / s; out[o + 2] = ((p.z || 0) - cz) / s;
      }
    };
    put(pose, 0, 23); put(lh, LH, 21); put(rh, RH, 21);
    return out;
  }

  function handOn(f, at) { for (let i = at * 3; i < (at + 21) * 3; i++) if (f[i] !== 0) return true; return false; }

  // فريم بين فريمين. لو الإيد ظاهرة في واحد بس ناخد الأقرب بدل ما نخلطها بأصفار
  function lerp(a, b, f) {
    const out = new Float32Array(RAW), near = f < 0.5 ? a : b;
    for (let i = 0; i < RAW; i++) out[i] = a[i] * (1 - f) + b[i] * f;
    for (const at of [LH, RH]) if (!(handOn(a, at) && handOn(b, at)))
      for (let i = at * 3; i < (at + 21) * 3; i++) out[i] = near[i];
    return out;
  }

  function liveWindow(times, frames, now) {
    if (times.length < 8 || now - times[0] < WINDOW_S * 0.95) return null;
    const out = []; let j = 0;
    for (let i = 0; i < SEQ; i++) {
      const t = now - WINDOW_S + WINDOW_S * i / (SEQ - 1);
      while (j < times.length - 2 && times[j + 1] <= t) j++;
      const d = times[j + 1] - times[j];
      const f = Math.min(1, Math.max(0, d > 0 ? (t - times[j]) / d : 0));
      out.push(lerp(frames[j], frames[j + 1], f));
    }
    return out;
  }

  // هل أي رسغ اتحرك في آخر 1.6 ثانية؟ (بعرض الكتفين)
  function hasMotion(win, min = 0.25, last = 24) {
    for (const p of [15, 16]) for (const c of [0, 1]) {
      let lo = Infinity, hi = -Infinity;
      for (const f of win.slice(-last)) { const v = f[p * 3 + c]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi - lo >= min) return true;
    }
    return false;
  }

  function features(raw) {
    const o = new Float32Array(FEAT); let n = 0;
    for (let i = 0; i < 23; i++) { o[n++] = raw[i * 3]; o[n++] = raw[i * 3 + 1]; }
    for (const at of [LH, RH]) {
      if (!handOn(raw, at)) { n += 45; continue; }
      const wx = raw[at * 3], wy = raw[at * 3 + 1];
      for (let i = 0; i < 21; i++) { o[n++] = (raw[(at + i) * 3] - wx) * 3; o[n++] = (raw[(at + i) * 3 + 1] - wy) * 3; }
      o[n++] = wx; o[n++] = wy; o[n++] = 1;
    }
    return o;
  }

  // ---------------- الموديل: Conv1D + BatchNorm + BiLSTM + BiLSTM + Dense ----------------
  function unpack(b64) {
    const s = atob(b64), u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return new Float32Array(u.buffer);
  }
  // z += x · W   (W بترتيب صف-صف: [مدخل][خرج])
  function addMul(z, x, W, nOut) {
    for (let i = 0; i < x.length; i++) {
      const v = x[i]; if (v === 0) continue;
      const r = i * nOut; for (let j = 0; j < z.length; j++) z[j] += v * W[r + j];
    }
  }
  const sig = v => 1 / (1 + Math.exp(-v));
  function lstm(seq, w, units, back) {
    let h = new Float64Array(units), c = new Float64Array(units); const T = seq.length, out = new Array(T);
    for (let s = 0; s < T; s++) {
      const z = Float64Array.from(w.b);
      addMul(z, seq[back ? T - 1 - s : s], w.k, 4 * units); addMul(z, h, w.r, 4 * units);
      const h2 = new Float64Array(units), c2 = new Float64Array(units);
      for (let u = 0; u < units; u++) {                  // ترتيب Keras: i, f, c, o
        c2[u] = sig(z[units + u]) * c[u] + sig(z[u]) * Math.tanh(z[2 * units + u]);
        h2[u] = sig(z[3 * units + u]) * Math.tanh(c2[u]);
      }
      h = h2; c = c2; out[s] = h;
    }
    return out;
  }
  function bilstm(seq, L, all) {
    const f = lstm(seq, L.f, L.units, false), b = lstm(seq, L.b, L.units, true), T = seq.length;
    const cat = (p, q) => { const o = new Float64Array(2 * L.units); o.set(p); o.set(q, L.units); return o; };
    return all ? f.map((h, t) => cat(h, b[T - 1 - t])) : cat(f[T - 1], b[T - 1]);
  }

  class WordsModel {
    constructor(json) {
      this.labels = json.labels; this.arabic = json.arabic_map;
      const w = {}; for (const k in json.weights) w[k] = unpack(json.weights[k]);
      this.w = w;
      const bl = (n, units) => ({ units, f: { k: w[n + '_fk'], r: w[n + '_fr'], b: w[n + '_fb'] }, b: { k: w[n + '_bk'], r: w[n + '_br'], b: w[n + '_bb'] } });
      this.l1 = bl('lstm1', w.lstm1_fb.length / 4); this.l2 = bl('lstm2', w.lstm2_fb.length / 4);
    }
    /** feats: 30 × Float32Array(136) -> احتمال كل كلاس */
    proba(feats) {
      const w = this.w, C = w.conv_b.length, zero = new Float32Array(FEAT), seq = [];
      for (let t = 0; t < SEQ; t++) {
        const z = Float64Array.from(w.conv_b);
        for (let k = 0; k < 3; k++) addMul(z, feats[t + k - 1] || zero, w.conv_k.subarray(k * FEAT * C, (k + 1) * FEAT * C), C);
        for (let j = 0; j < C; j++) z[j] = (z[j] > 0 ? z[j] : 0) * w.bn_scale[j] + w.bn_shift[j];
        seq.push(z);
      }
      const h = bilstm(bilstm(seq, this.l1, true), this.l2, false);
      const d = Float64Array.from(w.d1_b); addMul(d, h, w.d1_k, d.length);
      for (let j = 0; j < d.length; j++) if (d[j] < 0) d[j] = 0;
      const o = Float64Array.from(w.d2_b); addMul(o, d, w.d2_k, o.length);
      const mx = Math.max(...o), e = Array.from(o, v => Math.exp(v - mx)), s = e.reduce((a, b) => a + b, 0);
      return e.map(v => v / s);
    }
  }

  // ---------------- امتى الكلمة تتكتب: مرة واحدة لكل إشارة (نفس WordGate في nateq_words.py) ----------------
  class WordGate {
    constructor(conf = 0.85, hold = 0.3, rearm = 0.6) { this.conf = conf; this.hold = hold; this.rearm = rearm; this.reset(); }
    reset() { this.cand = null; this.since = 0; this.spoken = null; this.away = null; this.stale = null; }
    step(label, conf, now, moved = true) {
      const ok = conf >= this.conf && !SILENT.has(label);
      if (ok && label === this.spoken) { this.away = null; this.cand = null; return null; }
      if (this.spoken !== null) {
        if (this.away === null) this.away = now;
        if (now - this.away >= this.rearm) this.spoken = null;
      }
      if (!ok || label !== this.stale) this.stale = null;
      if (ok && !moved) this.stale = label;                  // ظهرت والإيد ثابتة: متجاهَلة لحد ما تختفي
      if (!ok || this.stale !== null) { this.cand = null; return null; }
      if (label !== this.cand) { this.cand = label; this.since = now; }
      if (now - this.since >= this.hold) { this.spoken = label; this.away = null; this.cand = null; return label; }
      return null;
    }
  }

  class WordsEngine {
    constructor(json, every = 0.1) { this.model = new WordsModel(json); this.gate = new WordGate(); this.every = every; this.reset(); }
    reset() { this.t = []; this.f = []; this.last = -1e9; this.label = null; this.conf = 0; this.gate.reset(); }
    /** raw = rawFrame(...)، now بالثواني. بيرجع { label, conf, word } و word = الكلمة العربي لحظة ما تتأكد */
    step(raw, now) {
      if (this.t.length && now - this.t[this.t.length - 1] > 0.7) this.reset();   // الصفحة وقفت: نبدأ نافذة جديدة
      this.t.push(now); this.f.push(raw);
      while (this.t.length > 2 && now - this.t[1] >= WINDOW_S) { this.t.shift(); this.f.shift(); }
      let word = null;
      if (now - this.last >= this.every) {
        const win = liveWindow(this.t, this.f, now);
        if (win) {
          this.last = now;
          const p = this.model.proba(win.map(features)); let k = 0;
          for (let i = 1; i < p.length; i++) if (p[i] > p[k]) k = i;
          this.label = this.model.labels[k]; this.conf = p[k];
          const hit = this.gate.step(this.label, this.conf, now, hasMotion(win));
          if (hit) word = this.model.arabic[hit] || hit;
        }
      }
      return { label: this.label, conf: this.conf, word };
    }
  }
  return { SEQ, WINDOW_S, SILENT, rawFrame, liveWindow, hasMotion, features, WordsModel, WordGate, WordsEngine };
});
