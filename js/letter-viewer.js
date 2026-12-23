/* ناطق - عارض شكل الحرف: دوس على حرف، تظهر إيد (21 نقطة من MediaPipe) وهي بتتحرك لحد ما تقفل على شكل الحرف.
   الأشكال من models/letter_poses.js (اتعملت بـ tools/make_letter_poses.py من صور الداتا). مفيش صور حقيقية بتتعرض. */
(function () {
  'use strict';
  const DATA = window.NATIQ_LETTER_POSES;
  if (!DATA || !DATA.letters) { window.NatiqLetters = { open() {}, available: false }; return; }
  const L = DATA.letters;
  const ORDER = ['Alef','Beh','Teh','Theh','Jeem','Hah','Khah','Dal','Thal','Reh','Zain','Seen','Sheen','Sad','Dad','Tah','Zah','Ain','Ghain','Feh','Qaf','Kaf','Lam','Meem','Noon','Heh','Waw','Yeh','Teh_Marbuta','Al','Laa'].filter(k => L[k]);
  const BY_AR = {}; ORDER.forEach(k => { BY_AR[L[k].ar] = k; });
  const FINGERS = [[1,2,3,4],[5,6,7,8],[9,10,11,12],[13,14,15,16],[17,18,19,20]];
  const PALM = [0,1,5,9,13,17];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // إيد مفتوحة نبدأ منها أول مرة (لو الحرف نفسه "ش" نبدأ من "س")
  const REST = L.Sheen ? L.Sheen.pose : L[ORDER[0]].pose;
  const REST2 = L.Seen ? L.Seen.pose : REST;

  // ---------------- DOM ----------------
  const root = document.createElement('div');
  root.className = 'lv'; root.hidden = true;
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'lvName');
  root.innerHTML = `
    <div class="lv-back" data-close></div>
    <div class="lv-card">
      <button class="lv-x" type="button" data-close aria-label="اقفل">
        <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="lv-stage">
        <canvas></canvas>
        <div class="lv-floor"></div>
        <span class="lv-hint">اسحب عشان تلف الإيد</span>
      </div>
      <div class="lv-side">
        <div class="lv-top">
          <div class="lv-ch" id="lvCh"></div>
          <div><h3 id="lvName"></h3><p class="lv-sub" id="lvSub"></p></div>
        </div>
        <div class="lv-actions">
          <button type="button" class="lv-btn" id="lvReplay"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg>اعرض الحركة تاني</button>
          <button type="button" class="lv-btn" id="lvSay"><svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6L8 10H4zM16.5 8.5a5 5 0 0 1 0 7"/></svg>اسمع الحرف</button>
          <button type="button" class="lv-btn" id="lvMirror" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M12 3v18M8 7l-4 5 4 5M16 7l4 5-4 5"/></svg>اعكس الإيد</button>
        </div>
        <div class="lv-nav">
          <button type="button" class="lv-arrow" id="lvPrev" aria-label="الحرف اللي قبله"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button>
          <div class="lv-strip" id="lvStrip"></div>
          <button type="button" class="lv-arrow" id="lvNext" aria-label="الحرف اللي بعده"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
        </div>
        <p class="lv-note">الشكل ده نقط إيد حقيقية من صورة واحدة من داتا ArSL (الصورة الأقرب لباقي صور نفس الحرف). الحرف نفسه إشارة ثابتة؛ الحركة بتوريك الإيد وهي بتقفل على الشكل.</p>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const cv = $('canvas'), ctx = cv.getContext('2d'), stage = $('.lv-stage');
  const strip = $('#lvStrip'); const chips = {};
  ORDER.forEach(k => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = L[k].ar; b.setAttribute('aria-label', L[k].name);
    b.addEventListener('click', () => show(k)); strip.appendChild(b); chips[k] = b;
  });
  function mount() { if (!root.isConnected) document.body.appendChild(root); }

  // ---------------- voice ----------------
  let arVoice = null;
  function pickVoice() { const v = (speechSynthesis.getVoices() || []).filter(v => /^ar/i.test(v.lang)); arVoice = v.find(x => /EG/i.test(x.lang)) || v[0] || null; }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.addEventListener && speechSynthesis.addEventListener('voiceschanged', pickVoice); }
  function say(text) {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text);
    u.lang = arVoice ? arVoice.lang : 'ar'; if (arVoice) u.voice = arVoice; u.rate = .9; speechSynthesis.speak(u);
  }

  // ---------------- state ----------------
  let cur = null, from = REST, to = REST, t0 = 0, mirror = false, open = false, raf = 0, lastFocus = null;
  let W = 0, H = 0, DPR = 1, drag = null, yaw = 0, pitch = 0, userYaw = 0, userPitch = 0, lastT = 0;
  const MORPH = reduce ? 0.001 : 1.05;          // seconds
  const ease = x => x < 0 ? 0 : x > 1 ? 1 : 1 - Math.pow(1 - x, 3.2);
  const easeBack = x => { if (x <= 0) return 0; if (x >= 1) return 1; const c = 1.4; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

  function resize() {
    const r = stage.getBoundingClientRect(); DPR = Math.min(2, devicePixelRatio || 1);
    W = r.width; H = r.height; cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  function lerpPose(a, b, tt) {
    // كل صباع بيتحرك بتأخير بسيط عن اللي قبله، والكف الأول
    const out = new Array(21);
    const k = i => { const f = FINGERS.findIndex(fs => fs.includes(i)); return f < 0 ? 0 : f + 1; };
    for (let i = 0; i < 21; i++) {
      const d = reduce ? 1 : easeBack((tt - k(i) * 0.075) / 0.62);
      out[i] = [a[i][0] + (b[i][0] - a[i][0]) * d, a[i][1] + (b[i][1] - a[i][1]) * d, a[i][2] + (b[i][2] - a[i][2]) * d];
    }
    return out;
  }

  function project(P) {
    // نوسّط الإيد ونكبرها على قد المساحة، وبعدين نلفها شوية (3D) ونعمل منظور
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 0;
    P.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); z0 += p[2]; });
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = z0 / 21;
    const span = Math.max(x1 - x0, y1 - y0, 2.1);   // الإيد المقفولة متتكبرش زيادة
    const S = Math.min(W, H) * 0.70 / span;
    const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const m = mirror ? -1 : 1;
    return P.map(p => {
      let x = (p[0] - cx) * m, y = p[1] - cy, z = (p[2] - cz) * 0.9;
      const xr = x * cyw + z * syw, zr = -x * syw + z * cyw;          // yaw
      const yr = y * cp - zr * sp, zr2 = y * sp + zr * cp;            // pitch
      const f = 3.2 / (3.2 + zr2);                                     // perspective
      return { x: W / 2 + xr * S * f, y: H * 0.47 + yr * S * f, z: zr2, f, s: S };
    });
  }

  function bone(a, b, w, light) {
    const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    const ca = shade(a.z, light), cb = shade(b.z, light);
    g.addColorStop(0, ca); g.addColorStop(1, cb);
    ctx.lineWidth = w * (a.f + b.f) / 2 + 3; ctx.strokeStyle = 'rgba(4,12,28,.85)';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.lineWidth = w * (a.f + b.f) / 2; ctx.strokeStyle = g;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  function shade(z, light) {
    // أقرب للكاميرا = أفتح
    const k = Math.max(0, Math.min(1, 0.55 - z * 0.9));
    const r = Math.round(40 + (234 - 40) * k * light), g = Math.round(150 + (230 - 150) * k * light), b = Math.round(160 + (215 - 160) * k * light);
    return `rgb(${r},${g},${b})`;
  }

  function draw(now) {
    raf = open ? requestAnimationFrame(draw) : 0;
    const dt = Math.min(0.05, (now - (lastT || now)) / 1000); lastT = now;
    const tt = (now - t0) / 1000 / MORPH;
    const t = now / 1000;
    // لفّة هادية لوحدها + اللي المستخدم بيسحبه
    if (!drag) { userYaw *= Math.pow(0.04, dt); userPitch *= Math.pow(0.04, dt); }
    const auto = reduce ? 0 : Math.sin(t * 0.7) * 0.42;
    yaw = auto + userYaw; pitch = (reduce ? 0 : Math.sin(t * 0.5) * 0.08) + userPitch;

    const P = project(lerpPose(from, to, tt));
    ctx.clearRect(0, 0, W, H);
    const S = P[0].s;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // ظل على الأرض
    const g0 = ctx.createRadialGradient(W / 2, H * 0.9, 4, W / 2, H * 0.9, W * 0.32);
    g0.addColorStop(0, 'rgba(65,199,188,.20)'); g0.addColorStop(1, 'rgba(65,199,188,0)');
    ctx.fillStyle = g0; ctx.beginPath(); ctx.ellipse(W / 2, H * 0.9, W * 0.32, H * 0.05, 0, 0, Math.PI * 2); ctx.fill();

    // الكف
    const pg = ctx.createLinearGradient(P[0].x, P[0].y, P[9].x, P[9].y);
    pg.addColorStop(0, 'rgba(65,199,188,.10)'); pg.addColorStop(1, 'rgba(234,223,203,.22)');
    ctx.fillStyle = pg; ctx.beginPath(); PALM.forEach((i, j) => j ? ctx.lineTo(P[i].x, P[i].y) : ctx.moveTo(P[i].x, P[i].y)); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(234,223,203,.18)'; ctx.lineWidth = 1.5; ctx.stroke();

    // الصوابع: البعيد الأول
    const wBase = Math.max(6, Math.min(S * 0.16, Math.min(W, H) * 0.05));
    const order = FINGERS.map((f, i) => ({ f, i, z: (P[f[0]].z + P[f[3]].z) / 2 })).sort((a, b) => b.z - a.z);
    // خطوط الكف (المفاصل)
    [[0, 1], [0, 5], [5, 9], [9, 13], [13, 17], [0, 17]].forEach(([a, b]) => bone(P[a], P[b], wBase * 0.55, 0.8));
    order.forEach(({ f, i }) => {
      const pts = f.map(j => P[j]);
      for (let j = 0; j < 3; j++) bone(pts[j], pts[j + 1], wBase * (1 - j * 0.16) * (i === 0 ? 1.08 : 1), 1);
      // المفاصل
      for (let j = 0; j < 4; j++) {
        const p = pts[j]; ctx.fillStyle = 'rgba(4,12,28,.55)'; ctx.beginPath(); ctx.arc(p.x, p.y, wBase * 0.18 * p.f, 0, Math.PI * 2); ctx.fill();
      }
      // طرف الصباع منوّر
      const tip = pts[3], r = wBase * 0.62 * tip.f;
      const tg = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, r * 2.4);
      tg.addColorStop(0, 'rgba(243,144,101,.55)'); tg.addColorStop(1, 'rgba(243,144,101,0)');
      ctx.fillStyle = tg; ctx.beginPath(); ctx.arc(tip.x, tip.y, r * 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#F7B08F'; ctx.beginPath(); ctx.arc(tip.x, tip.y, r * 0.42, 0, Math.PI * 2); ctx.fill();
    });
    // الرسغ
    ctx.fillStyle = 'rgba(65,199,188,.9)'; ctx.beginPath(); ctx.arc(P[0].x, P[0].y, wBase * 0.42 * P[0].f, 0, Math.PI * 2); ctx.fill();
  }

  function show(key, replay) {
    if (!L[key]) return;
    const shown = lerpPose(from, to, (performance.now() - t0) / 1000 / MORPH);
    from = replay ? (key === 'Sheen' ? REST2 : REST) : (cur ? shown : (key === 'Sheen' ? REST2 : REST));
    to = L[key].pose; t0 = performance.now(); cur = key;
    $('#lvCh').textContent = L[key].ar;
    $('#lvName').textContent = 'حرف ' + L[key].name;
    $('#lvSub').textContent = 'أوضح شكل من ' + L[key].n + ' صور للحرف ده';
    const ch = $('#lvCh'); ch.classList.remove('pop'); void ch.offsetWidth; ch.classList.add('pop');
    Object.entries(chips).forEach(([k, b]) => { b.classList.toggle('on', k === key); b.setAttribute('aria-current', k === key ? 'true' : 'false'); });
    if (chips[key] && chips[key].scrollIntoView) chips[key].scrollIntoView({ block: 'nearest', inline: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }
  function step(d) { const i = ORDER.indexOf(cur); show(ORDER[(i + d + ORDER.length) % ORDER.length]); }

  function openViewer(k, opts) {
    const key = L[k] ? k : BY_AR[k]; if (!key) return;
    mount();
    if (!open) {
      lastFocus = document.activeElement; root.hidden = false; open = true;
      document.documentElement.classList.add('lv-lock');
      requestAnimationFrame(() => { root.classList.add('in'); resize(); });
      cur = null; from = key === 'Sheen' ? REST2 : REST; to = from;
      lastT = 0; raf = raf || requestAnimationFrame(draw);
      setTimeout(() => $('.lv-x').focus({ preventScroll: true }), 30);
    }
    show(key);
    if (!opts || opts.speak !== false) say(L[key].name);
  }
  function close() {
    if (!open) return;
    root.classList.remove('in'); open = false;
    document.documentElement.classList.remove('lv-lock');
    setTimeout(() => { if (!open) root.hidden = true; }, reduce ? 0 : 320);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  // ---------------- events ----------------
  root.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
  $('#lvReplay').addEventListener('click', () => show(cur, true));
  $('#lvSay').addEventListener('click', () => cur && say(L[cur].name));
  $('#lvMirror').addEventListener('click', e => { mirror = !mirror; e.currentTarget.setAttribute('aria-pressed', String(mirror)); e.currentTarget.classList.toggle('on', mirror); });
  $('#lvPrev').addEventListener('click', () => step(-1));
  $('#lvNext').addEventListener('click', () => step(1));
  document.addEventListener('keydown', e => {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(1); }     // RTL: الشمال = اللي بعده
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(-1); }
    else if (e.key === 'Tab') {                                          // التركيز يفضل جوه النافذة
      const f = Array.from(root.querySelectorAll('button')).filter(b => b.offsetParent !== null);
      if (!f.length) return; const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  stage.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, yaw: userYaw, pitch: userPitch }; stage.setPointerCapture(e.pointerId); stage.classList.add('drag'); });
  stage.addEventListener('pointermove', e => {
    if (!drag) return;
    userYaw = drag.yaw + (e.clientX - drag.x) / Math.max(200, W) * 3.2;
    userPitch = Math.max(-0.7, Math.min(0.7, drag.pitch + (e.clientY - drag.y) / Math.max(200, H) * 2));
  });
  const endDrag = () => { drag = null; stage.classList.remove('drag'); };
  stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);
  addEventListener('resize', () => { if (open) resize(); });

  window.NatiqLetters = { open: openViewer, close, available: true, order: ORDER, letters: L };
})();
