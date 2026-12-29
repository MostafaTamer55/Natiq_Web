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
        <div class="lv-photo"><img alt="" decoding="async"></div>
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
        <p class="lv-note">الصورة متعمولة على صورة حقيقية من داتا ArSL للحرف ده (الأقرب لباقي صور نفس الحرف). الحرف نفسه إشارة ثابتة بإيد واحدة.</p>
      </div>
    </div>`;
  const $ = s => root.querySelector(s);
  const cv = $('canvas'), ctx = cv.getContext('2d'), stage = $('.lv-stage');
  // لو فيه صورة جاهزة للحرف (assets/letters/<الحرف>.webp) نعرضها، ولو مفيش نرجع للإيد المرسومة
  const IMG_DIR = window.NATIQ_LETTER_IMG_DIR || 'assets/letters/';
  const photo = $('.lv-photo'), img = photo.querySelector('img');
  let useImg = false, imgFor = null;
  function setImage(key, replay) {
    if (imgFor === key && useImg) { if (replay) bump(); return; }
    imgFor = key;
    const src = IMG_DIR + key + '.webp';
    const probe = new Image();
    probe.onload = () => { if (imgFor !== key) return; img.src = src; img.alt = 'إشارة حرف ' + L[key].name; useImg = true; stage.classList.add('has-img'); bump(); };
    probe.onerror = () => { if (imgFor !== key) return; useImg = false; stage.classList.remove('has-img'); if (open && !raf) { lastT = 0; raf = requestAnimationFrame(draw); } };
    probe.src = src;
    [-1, 1].forEach(d => { const i = ORDER.indexOf(key); const n = ORDER[(i + d + ORDER.length) % ORDER.length]; const pre = new Image(); pre.src = IMG_DIR + n + '.webp'; });
  }
  function bump() { photo.classList.remove('in'); void photo.offsetWidth; photo.classList.add('in'); }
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
  // صوت جاهز لاسم كل حرف (assets/letters-audio/<الحرف>.mp3)، ولو الملف مش موجود نرجع لصوت المتصفح
  const SND_DIR = 'assets/letters-audio/', SND_V = '?v=20261229c';
  const player = new Audio();
  function sayLetter(key) {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    player.onerror = () => say(L[key].name);
    player.src = SND_DIR + key + '.mp3' + SND_V;
    player.play().catch(e => { if (e && e.name === 'NotSupportedError') say(L[key].name); });
  }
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
    const r = stage.getBoundingClientRect();
    photo.style.setProperty('--sz', Math.max(120, Math.min(r.width, r.height) - 44) + 'px'); DPR = Math.min(2, devicePixelRatio || 1);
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

  // ---------------- رسم الإيد (كرتون: لون جلد + حدود غامقة) ----------------
  const SKIN = [247, 201, 160], SKIN_D = [226, 166, 122], LINE = '#6B3A25';
  const FW = [0.3, 0.245, 0.25, 0.235, 0.2];                 // عرض كل صباع (نسبة من طول الكف)
  const rgb = c => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  const skinAt = z => { const k = Math.max(0, Math.min(1, 0.45 + z * 0.8)) * 0.75; return rgb(SKIN.map((v, i) => v + (SKIN_D[i] - v) * k)); };
  function polyPath(pts) { ctx.beginPath(); pts.forEach((p, j) => j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); }
  function finger(pts, w, ol, color) {
    // الحدود الأول، وبعدين اللون فوقها، عشان المفاصل متبانش خطوط
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? color : LINE;
      for (let j = 0; j < pts.length - 1; j++) {
        const a = pts[j], b = pts[j + 1], ww = w * (1 - j * 0.075) * (a.f + b.f) / 2;
        ctx.lineWidth = pass ? ww : ww + ol * 2;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    // خطوط المفاصل الصغيرة
    ctx.strokeStyle = 'rgba(107,58,37,.38)'; ctx.lineWidth = Math.max(1, ol * 0.6);
    for (const j of [1, 2]) {
      const a = pts[j - 1], c = pts[j], b = pts[j + 1];
      let dx = b.x - a.x, dy = b.y - a.y; const L2 = Math.hypot(dx, dy) || 1; dx /= L2; dy /= L2;
      const r = w * 0.22 * c.f; if (Math.hypot(b.x - c.x, b.y - c.y) < r * 1.2) continue;
      ctx.beginPath(); ctx.moveTo(c.x - dy * r, c.y + dx * r); ctx.lineTo(c.x + dy * r, c.y - dx * r); ctx.stroke();
    }
  }

  function draw(now) {
    if (useImg) { raf = 0; return; }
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
    const g0 = ctx.createRadialGradient(W / 2, H * 0.92, 4, W / 2, H * 0.92, W * 0.32);
    g0.addColorStop(0, 'rgba(129,178,154,.18)'); g0.addColorStop(1, 'rgba(129,178,154,0)');
    ctx.fillStyle = g0; ctx.beginPath(); ctx.ellipse(W / 2, H * 0.92, W * 0.32, H * 0.05, 0, 0, Math.PI * 2); ctx.fill();

    const unit = Math.min(S, Math.min(W, H) * 0.26);              // طول الكف على الشاشة تقريبًا
    const ol = Math.max(2, unit * 0.028);
    const palmPts = PALM.map(i => P[i]);
    const palmZ = palmPts.reduce((s, p) => s + p.z, 0) / palmPts.length;
    const pw = unit * 0.24;

    // الدراع (من الرسغ لبعيد عكس اتجاه الكف)
    {
      let dx = P[0].x - P[9].x, dy = P[0].y - P[9].y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
      const nx = -dy, ny = dx;
      const half = Math.max(unit * 0.3, Math.hypot(P[1].x - P[17].x, P[1].y - P[17].y) * 0.42);
      const len = unit * 1.25, w0 = { x: P[0].x - dx * unit * 0.05, y: P[0].y - dy * unit * 0.05 };
      const q = [{ x: w0.x + nx * half, y: w0.y + ny * half }, { x: w0.x + dx * len + nx * half * 1.1, y: w0.y + dy * len + ny * half * 1.1 },
                 { x: w0.x + dx * len - nx * half * 1.1, y: w0.y + dy * len - ny * half * 1.1 }, { x: w0.x - nx * half, y: w0.y - ny * half }];
      const fg = ctx.createLinearGradient(w0.x, w0.y, w0.x + dx * len, w0.y + dy * len);
      fg.addColorStop(0, rgb(SKIN_D)); fg.addColorStop(1, 'rgba(226,166,122,0)');
      polyPath(q); ctx.fillStyle = fg; ctx.fill();
      const lg = ctx.createLinearGradient(w0.x, w0.y, w0.x + dx * len, w0.y + dy * len);
      lg.addColorStop(0, LINE); lg.addColorStop(1, 'rgba(107,58,37,0)');
      ctx.strokeStyle = lg; ctx.lineWidth = ol;
      ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); ctx.lineTo(q[1].x, q[1].y); ctx.moveTo(q[3].x, q[3].y); ctx.lineTo(q[2].x, q[2].y); ctx.stroke();
    }

    // الأجزاء من البعيد للقريب: الكف + 5 صوابع
    const parts = [{ palm: true, z: palmZ }];
    FINGERS.forEach((f, i) => parts.push({ i, f: i === 0 ? [1, 2, 3, 4] : [f[0], f[1], f[2], f[3]], z: (P[f[1]].z + P[f[2]].z + P[f[3]].z) / 3 }));
    parts.sort((a, b) => b.z - a.z);
    let palmDrawn = false;
    // باطن الإيد ولا ضهرها (الإيد كلها متوحدة على نفس الاتجاه في الداتا)
    const cr = ((P[5].x - P[0].x) * (P[17].y - P[0].y) - (P[5].y - P[0].y) * (P[17].x - P[0].x)) * (mirror ? -1 : 1);
    for (const part of parts) {
      if (part.palm) {
        polyPath(palmPts);
        ctx.strokeStyle = LINE; ctx.lineWidth = pw + ol * 2; ctx.stroke();
        ctx.fillStyle = skinAt(palmZ); ctx.fill(); ctx.strokeStyle = skinAt(palmZ); ctx.lineWidth = pw; ctx.stroke();
        if (cr < 0) {                                              // خطوط الكف لما الباطن باين
          const at = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
          ctx.strokeStyle = 'rgba(107,58,37,.45)'; ctx.lineWidth = Math.max(1, ol * 0.7);
          const h0 = at(P[17], P[0], 0.28), h1 = at(P[9], P[0], 0.3), h2 = at(P[5], P[0], 0.22);
          ctx.beginPath(); ctx.moveTo(h0.x, h0.y); ctx.quadraticCurveTo(h1.x, h1.y, h2.x, h2.y); ctx.stroke();
          const l0 = at(P[5], P[1], 0.45), l1 = at(at(P[5], P[0], 0.55), P[1], 0.2), l2 = at(P[0], P[1], 0.2);
          ctx.beginPath(); ctx.moveTo(l0.x, l0.y); ctx.quadraticCurveTo(l1.x, l1.y, l2.x, l2.y); ctx.stroke();
        }
        palmDrawn = true; continue;
      }
      const pts = part.f.map(j => P[j]);
      const w = unit * FW[part.i] * (part.i === 0 ? 1 : 1);
      const color = skinAt(part.z);
      finger(pts, w, ol, color);
      if (palmDrawn) {
        // نمسح دايرة الحدود اللي عند قاعدة الصباع جوه الكف عشان يبان طالع منه
        ctx.save(); polyPath(palmPts); ctx.clip();
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, (w * pts[0].f) / 2 + ol, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      // ضافر صغير
      const a = pts[2], b = pts[3]; let dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy);
      if (cr > 0 && d > w * 0.5 && part.i) {
        dx /= d; dy /= d; const r = w * 0.27 * b.f;
        ctx.fillStyle = 'rgba(255,232,214,.9)'; ctx.strokeStyle = 'rgba(107,58,37,.35)'; ctx.lineWidth = Math.max(1, ol * 0.5);
        ctx.beginPath(); ctx.ellipse(b.x - dx * r * 0.7, b.y - dy * r * 0.7, r * 0.85, r * 0.62, Math.atan2(dy, dx), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
  }

  function show(key, replay) {
    if (!L[key]) return;
    const shown = lerpPose(from, to, (performance.now() - t0) / 1000 / MORPH);
    from = replay ? (key === 'Sheen' ? REST2 : REST) : (cur ? shown : (key === 'Sheen' ? REST2 : REST));
    to = L[key].pose; t0 = performance.now(); cur = key;
    $('#lvCh').textContent = L[key].ar;
    $('#lvName').textContent = 'حرف ' + L[key].name;
    $('#lvSub').textContent = 'أوضح شكل من ' + L[key].n + ' صور للحرف ده';
    setImage(key, replay);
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
    if (!opts || opts.speak !== false) sayLetter(key);
  }
  function close() {
    if (!open) return;
    player.pause();
    root.classList.remove('in'); open = false;
    document.documentElement.classList.remove('lv-lock');
    setTimeout(() => { if (!open) root.hidden = true; }, reduce ? 0 : 320);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  // ---------------- events ----------------
  root.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
  $('#lvReplay').addEventListener('click', () => show(cur, true));
  $('#lvSay').addEventListener('click', () => cur && sayLetter(cur));
  $('#lvMirror').addEventListener('click', e => { mirror = !mirror; e.currentTarget.setAttribute('aria-pressed', String(mirror)); e.currentTarget.classList.toggle('on', mirror); photo.classList.toggle('mirror', mirror); });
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
