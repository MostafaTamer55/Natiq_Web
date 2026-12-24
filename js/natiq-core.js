/*
 * natiq-core.js - ناطق في المتصفح: نفس منطق Natiq/notebooks (natiq_common.py + نوت بوك 04).
 *
 *  - handFeats / twoHandFeats  = hand_feats / two_hand_feats في natiq_common.py بالظبط
 *  - mlpProba                  = MLPClassifier.predict_proba (relu + softmax)
 *  - rfProba                   = RandomForestClassifier.predict_proba (متوسط احتمالات الشجر، X بـ float32 زي sklearn)
 *  - NatiqEngine               = الـ live loop بتاع نوت بوك 04 (تصويت، تثبيت، هزة = مسح، Done ثانية بثقة 0.8، ...)
 *
 * الملف ده مالوش دعوة بالكاميرا ولا بالصوت، فبيشتغل في المتصفح وفي Node (للاختبار: web/tools/test_parity.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NatiqCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const AR = {Alef:'ا',Beh:'ب',Teh:'ت',Theh:'ث',Jeem:'ج',Hah:'ح',Khah:'خ',Dal:'د',Thal:'ذ',
    Reh:'ر',Zain:'ز',Seen:'س',Sheen:'ش',Sad:'ص',Dad:'ض',Tah:'ط',Zah:'ظ',Ain:'ع',
    Ghain:'غ',Feh:'ف',Qaf:'ق',Kaf:'ك',Lam:'ل',Meem:'م',Noon:'ن',Heh:'ه',Waw:'و',
    Yeh:'ي',Teh_Marbuta:'ة',Al:'ال',Laa:'لا'};

  // نفس أرقام نوت بوك 04 (الخلية الأخيرة)
  const DEFAULTS = {
    CONF: 0.6, VOTE_N: 5, VOTE_MIN: 4, HOLD_S: 0.15, REPEAT_S: 1.0, EMA_ALPHA: 0.55,
    SHAKE_S: 0.4, SHAKE_DX: 0.35, SHAKE_COOLDOWN_S: 1.0, SHAKE_BLOCK_S: 0.6,   // (بعد الهزة مفيش حروف 0.6 ث) هزة = مسح: بالثواني مش بالفريمات، ومسحة واحدة كل ثانية بالكتير
    CCONF: 0.5, CVOTE_N: 8, CVOTE_MIN: 5,
    CMD_HOLD_S: 0.15,                 // الأمر لازم يثبت 0.15 ث قبل ما يتنفذ
    DEL_REPEAT_S: 1.0,                // لو فضلت ماسك delete: يمسح حرف كل ثانية (كان كل 12 فريم = أسرع بكتير على جهاز سريع)
    DONE_CONF: 0.8, DONE_HOLD: 1.0, GRACE: 0.5, SPACE_T: 1.5,
    SAY_DEDUP_S: 3.0,
  };

  // ---------------- features ----------------
  // pts = [[x,y] x21] من MediaPipe (0..1). w,h = مقاس الفريم بالبكسل.
  function handFeats(pts, w, h) {
    const n = pts.length, x = new Array(n), y = new Array(n);
    const x0 = pts[0][0] * w, y0 = pts[0][1] * h;
    let s = 0;
    for (let i = 0; i < n; i++) {
      x[i] = pts[i][0] * w - x0; y[i] = pts[i][1] * h - y0;
      s = Math.max(s, Math.abs(x[i]), Math.abs(y[i]));
    }
    s += 1e-6;
    const out = new Array(2 * n);
    for (let i = 0; i < n; i++) { out[i] = x[i] / s; out[n + i] = y[i] / s; }
    return out;
  }

  // hands = [pts21, pts21]: الترتيب بمكان الرسغ (x)، بعدين نطرح المتوسط ونقسم على أكبر قيمة مطلقة
  function twoHandFeats(hands) {
    const hs = hands.slice().sort((a, b) => a[0][0] - b[0][0]);
    const pts = [].concat(hs[0], hs[1]);
    let mx = 0, my = 0;
    for (const p of pts) { mx += p[0]; my += p[1]; }
    mx /= pts.length; my /= pts.length;
    let m = 0;
    const c = pts.map(p => { const q = [p[0] - mx, p[1] - my]; m = Math.max(m, Math.abs(q[0]), Math.abs(q[1])); return q; });
    m += 1e-6;
    const out = [];
    for (const q of c) out.push(q[0] / m, q[1] / m);   // flatten صف صف: x0,y0,x1,y1,...
    return out;
  }

  // ---------------- models ----------------
  function mlpProba(model, x) {
    let a = x;
    const L = model.coefs.length;
    for (let l = 0; l < L; l++) {
      const W = model.coefs[l], b = model.intercepts[l], nOut = b.length, z = b.slice();
      for (let i = 0; i < a.length; i++) {
        const ai = a[i]; if (ai === 0) continue;
        const Wi = W[i];
        for (let j = 0; j < nOut; j++) z[j] += ai * Wi[j];
      }
      if (l < L - 1) for (let j = 0; j < nOut; j++) z[j] = z[j] > 0 ? z[j] : 0;   // relu
      a = z;
    }
    let mx = -Infinity; for (const v of a) mx = Math.max(mx, v);
    let sum = 0; const p = a.map(v => { const e = Math.exp(v - mx); sum += e; return e; });
    return p.map(v => v / sum);
  }

  function rfProba(model, x) {
    const xf = x.map(Math.fround);                 // sklearn بيحوّل X لـ float32 قبل الشجر
    const K = model.classes.length, p = new Array(K).fill(0);
    for (const t of model.trees) {
      let n = 0;
      while (t.l[n] !== -1) n = xf[t.f[n]] <= t.t[n] ? t.l[n] : t.r[n];
      const v = t.v[n];
      for (let k = 0; k < K; k++) p[k] += v[k];
    }
    return p.map(v => v / model.trees.length);
  }

  function top(model, p) {
    let k = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[k]) k = i;
    return { label: model.classes[k], conf: p[k] };
  }

  function majority(arr) {                           // Counter(...).most_common(1)[0]: أول واحد وصل للعدد الأكبر
    const c = new Map(); let best = null, bc = 0;
    for (const v of arr) c.set(v, (c.get(v) || 0) + 1);
    for (const [k, v] of c) if (v > bc) { best = k; bc = v; }
    return [best, bc];
  }

  // ---------------- live engine (نوت بوك 04) ----------------
  class NatiqEngine {
    constructor(signModel, ctrlModel, opts) {
      this.sign = signModel; this.ctrl = ctrlModel || null;
      this.o = Object.assign({}, DEFAULTS, opts || {});
      this.erase = t => t.slice(0, -1);              // الصفحة بتبدّلها عشان تمسح الكلمة كلها لو كانت آخر حاجة
      this.reset(0);
    }
    reset(now) {
      this.text = ''; this.lastSentence = ''; this.dbg = '';
      this.votes = []; this.cvotes = []; this.wrist = []; this.smooth = null;
      this.lastLbl = null; this.stableSince = 0; this.lastEmit = 0;
      this.clast = null; this.cmdSince = 0; this.cmdFired = 0; this.cmdLast = 0;
      this.doneSince = null; this.doneFired = false; this.doneProgress = 0;
      this.lastHand = now || 0; this.lastTwo = -1e9;
      this.prevText = ''; this.textChangedAt = now || 0;
      this.lastSay = { text: null, t: -1e9 };
      this.lastShake = -1e9;
    }
    /** إيد مرفوعة بس مش بنقرا حروف دلوقتي (لسه عاملة كلمة): مفيش حرف ولا مسافة */
    hold(now) {
      this.lastHand = now; this.dbg = '';
      this.votes = []; this.cvotes = []; this.wrist = []; this.smooth = null; this.lastLbl = null; this.clast = null;
      this.doneSince = null; this.doneFired = false; this.doneProgress = 0;
      return { mode: 'hold', letter: null, conf: 0, cmd: null, cconf: 0, say: null, prefetch: null, added: null, deleted: false };
    }
    _push(arr, v, n) { arr.push(v); if (arr.length > n) arr.shift(); }

    /**
     * frame: { hands: [pts21, ...], w, h, now (ثواني) }
     * بيرجع { mode, letter, conf, cmd, cconf, say, prefetch, deleted, added }
     */
    step(frame) {
      const o = this.o, now = frame.now, hands = frame.hands || [], n = hands.length;
      const ev = { mode: 'none', letter: null, conf: 0, cmd: null, cconf: 0, say: null, prefetch: null, added: null, deleted: false };

      if (n >= 2) {                                   // ---- أوامر بالإيدين ----
        ev.mode = 'two';
        this.lastHand = this.lastTwo = now;
        this.votes = []; this.wrist = []; this.lastLbl = null; this.smooth = null;
        let cmd = null, cp = 0;
        if (this.ctrl) {
          const r = top(this.ctrl, rfProba(this.ctrl, twoHandFeats(hands.slice(0, 2))));
          cmd = r.label; cp = r.conf; ev.cmd = cmd; ev.cconf = cp;
          this.dbg = `${cmd} ${cp.toFixed(2)}`;
          this._push(this.cvotes, cp >= o.CCONF ? cmd : 'none', o.CVOTE_N);
          const [t, cnt] = majority(this.cvotes);
          if (t !== 'none' && cnt >= o.CVOTE_MIN) {
            if (t !== this.clast) { this.clast = t; this.cmdSince = now; this.cmdFired = 0; this.cmdLast = 0; }
            const held = now - this.cmdSince >= o.CMD_HOLD_S;
            if (t === 'delete' && held && (this.cmdFired === 0 || now - this.cmdLast >= o.DEL_REPEAT_S)) {
              if (this.text) { this.text = this.erase(this.text); ev.deleted = true; }
              this.cmdFired++; this.cmdLast = now;
            }
            if (t === 'space' && held && this.cmdFired === 0) {
              if (this.text && !this.text.endsWith(' ')) { this.text += ' '; ev.added = ' '; }
              this.cmdFired = 1;
            }
          }
        }
        if (cmd === 'Done' && cp >= o.DONE_CONF) {   // Done ثانية كاملة، مرة واحدة لكل مسكة
          this.doneSince = this.doneSince == null ? now : this.doneSince;
          this.doneProgress = Math.min(1, (now - this.doneSince) / o.DONE_HOLD);
          if (now - this.doneSince >= o.DONE_HOLD && !this.doneFired && this.text.trim()) {
            this.lastSentence = this.text.trim(); ev.say = this._say(this.lastSentence, now);
            this.text = ''; this.doneFired = true;
          }
        } else { this.doneSince = null; this.doneFired = false; this.doneProgress = 0; }

      } else if (n === 1 && now - this.lastTwo < o.GRACE) {   // إيد وقعت لحظة بعد الإيدين
        ev.mode = 'grace'; this.dbg = ''; this.lastHand = now;

      } else if (n === 1) {                           // ---- حروف بإيد واحدة ----
        ev.mode = 'one';
        this.cvotes = []; this.clast = null; this.cmdSince = 0; this.cmdFired = 0; this.cmdLast = 0;
        this.doneSince = null; this.doneFired = false; this.doneProgress = 0;
        const pts = hands[0];
        this.lastHand = now;
        this.wrist.push([now, pts[0][0]]);
        while (this.wrist.length && now - this.wrist[0][0] > o.SHAKE_S) this.wrist.shift();
        const xs = this.wrist.map(w => w[1]);
        const full = this.wrist.length > 3 && now - this.wrist[0][0] >= o.SHAKE_S * 0.75;
        if (full && now - this.lastShake >= o.SHAKE_COOLDOWN_S && (Math.max(...xs) - Math.min(...xs)) > o.SHAKE_DX) {
          this.lastShake = now;
          if (this.text) { this.text = this.erase(this.text); ev.deleted = true; }   // هزة = مسح
          this.wrist = []; this.votes = []; this.lastLbl = null; this.smooth = null;
        } else {
          const a = o.EMA_ALPHA;
          this.smooth = this.smooth == null ? pts.map(p => [p[0], p[1]])
            : this.smooth.map((s, i) => [(1 - a) * s[0] + a * pts[i][0], (1 - a) * s[1] + a * pts[i][1]]);
          const r = top(this.sign, mlpProba(this.sign, handFeats(this.smooth, frame.w, frame.h)));
          ev.letter = r.label; ev.conf = r.conf;
          this.dbg = `${r.label} ${r.conf.toFixed(2)}`;
          this._push(this.votes, r.conf >= o.CONF ? r.label : 'none', o.VOTE_N);
          const [t, cnt] = majority(this.votes);
          if (t !== 'none' && cnt >= o.VOTE_MIN) {
            if (t !== this.lastLbl) { this.lastLbl = t; this.stableSince = now; this.lastEmit = 0; }
            if (now - this.stableSince >= o.HOLD_S && now - this.lastShake >= o.SHAKE_BLOCK_S && (this.lastEmit === 0 || now - this.lastEmit >= o.REPEAT_S)) {
              const ch = AR[t] || ''; this.text += ch; ev.added = ch; this.lastEmit = now;
            }
          } else this.lastLbl = null;
        }

      } else {                                        // ---- مفيش إيد ----
        this.dbg = '';
        this.votes = []; this.cvotes = []; this.wrist = []; this.smooth = null;
        this.lastLbl = null; this.clast = null; this.cmdSince = 0; this.cmdFired = 0; this.cmdLast = 0;
        this.doneSince = null; this.doneFired = false; this.doneProgress = 0;
        if (now - this.lastHand > o.SPACE_T && this.text && !this.text.endsWith(' ')) { this.text += ' '; ev.added = ' '; }
      }

      // تجهيز الصوت بدري: لما توقف حروف (إيدين مرفوعين أو مفيش إيد ثانية)
      const tt = this.text.trim();
      if (tt !== this.prevText) { this.prevText = tt; this.textChangedAt = now; }
      else if (this.prevText && now - this.textChangedAt > 0.5 && (n >= 2 || (n === 0 && now - this.lastHand > 1.0))) ev.prefetch = this.prevText;
      return ev;
    }

    _say(text, now) {
      if (text === this.lastSay.text && now - this.lastSay.t < this.o.SAY_DEDUP_S) return null;
      this.lastSay = { text, t: now };
      return text;
    }
  }

  return { AR, DEFAULTS, handFeats, twoHandFeats, mlpProba, rfProba, top, NatiqEngine };
});
