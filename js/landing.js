/* ناطق - حركة الصفحة الرئيسية: nav، ظهور مع السكرول، spotlight، أزرار مغناطيسية، عدّاد، والعرض المتحرك في الهيرو. */
(function () {
  'use strict';
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FINE = window.matchMedia('(pointer: fine)').matches;
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));

  // ---------------- nav + progress + active link ----------------
  const nav = $('#nav'), prog = $('#progress');
  const links = $$('nav .links a'), secs = links.map(a => document.querySelector(a.getAttribute('href')));
  const steps = $('#steps');
  function onScroll() {
    const y = window.scrollY, H = document.documentElement.scrollHeight - innerHeight;
    nav.classList.toggle('scrolled', y > 30);
    prog.style.setProperty('--p', H > 0 ? (y / H).toFixed(4) : 0);
    let cur = -1; secs.forEach((s, i) => { if (s && s.getBoundingClientRect().top < innerHeight * .4) cur = i; });
    links.forEach((a, i) => a.classList.toggle('active', i === cur));
    if (steps) {                                     // الخط بين الخطوات بيتملي مع السكرول
      const r = steps.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (innerHeight * .8 - r.top) / (r.height + innerHeight * .3)));
      steps.querySelector('.line i').style.setProperty('--lp', RM ? 1 : p.toFixed(3));
    }
  }
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // ---------------- reveal on scroll + count up ----------------
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in'); io.unobserve(e.target);
    e.target.querySelectorAll('[data-count]').forEach(countUp);
  }), { threshold: .14, rootMargin: '0px 0px -6% 0px' });
  $$('[data-reveal]').forEach(el => io.observe(el));
  function countUp(el) {
    const to = +el.dataset.count, dec = +(el.dataset.dec || 0), suf = el.dataset.suffix || '';
    if (RM) { el.textContent = to.toFixed(dec) + suf; return; }
    const t0 = performance.now(), D = 1400;
    (function f(t) {
      const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 4);
      el.textContent = (to * e).toFixed(dec) + suf;
      if (k < 1) requestAnimationFrame(f);
    })(t0);
  }

  // ---------------- spotlight + magnetic + tilt ----------------
  if (FINE && !RM) {
    $$('.spot').forEach(el => el.addEventListener('pointermove', e => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--x', (e.clientX - r.left) + 'px'); el.style.setProperty('--y', (e.clientY - r.top) + 'px');
    }));
    $$('.magnetic').forEach(el => {
      el.addEventListener('pointermove', e => {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--mx', ((e.clientX - r.left - r.width / 2) * .18).toFixed(1) + 'px');
        el.style.setProperty('--my', ((e.clientY - r.top - r.height / 2) * .25).toFixed(1) + 'px');
      });
      el.addEventListener('pointerleave', () => { el.style.setProperty('--mx', '0px'); el.style.setProperty('--my', '0px'); });
    });
    const fig = $('#archFig');
    if (fig) {
      fig.addEventListener('pointermove', e => {
        const r = fig.getBoundingClientRect();
        fig.style.setProperty('--ry', (((e.clientX - r.left) / r.width - .5) * 8).toFixed(2) + 'deg');
        fig.style.setProperty('--rx', ((.5 - (e.clientY - r.top) / r.height) * 6).toFixed(2) + 'deg');
      });
      fig.addEventListener('pointerleave', () => { fig.style.setProperty('--ry', '0deg'); fig.style.setProperty('--rx', '0deg'); });
    }
  }

  // ---------------- alphabet: click to see the hand shape + hear ----------------
  const AR = 'ا ب ت ث ج ح خ د ذ ر ز س ش ص ض ط ظ ع غ ف ق ك ل م ن ه و ي ة ال لا'.split(' ');
  const NAMES = {'ا':'ألف','ب':'باء','ت':'تاء','ث':'ثاء','ج':'جيم','ح':'حاء','خ':'خاء','د':'دال','ذ':'ذال','ر':'راء','ز':'زاي','س':'سين','ش':'شين','ص':'صاد','ض':'ضاد','ط':'طاء','ظ':'ظاء','ع':'عين','غ':'غين','ف':'فاء','ق':'قاف','ك':'كاف','ل':'لام','م':'ميم','ن':'نون','ه':'هاء','و':'واو','ي':'ياء','ة':'تاء مربوطة','ال':'ألف لام','لا':'لام ألف'};
  let arVoice = null;
  function pickVoice() { const v = (speechSynthesis.getVoices() || []).filter(v => /^ar/i.test(v.lang)); arVoice = v.find(x => /EG/i.test(x.lang)) || v[0] || null; }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  const alpha = $('#alpha');
  AR.forEach(ch => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = ch; b.setAttribute('aria-label', 'شوف إشارة حرف ' + NAMES[ch]);
    b.addEventListener('click', e => {
      const r = b.getBoundingClientRect(), s = document.createElement('i'); s.className = 'rip';
      s.style.left = (e.clientX - r.left - 5) + 'px'; s.style.top = (e.clientY - r.top - 5) + 'px'; b.appendChild(s); setTimeout(() => s.remove(), 650);
      b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 500);
      if (window.NatiqLetters && window.NatiqLetters.available) { setTimeout(() => window.NatiqLetters.open(ch), 140); return; }
      if ('speechSynthesis' in window) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(NAMES[ch]); u.lang = arVoice ? arVoice.lang : 'ar'; if (arVoice) u.voice = arVoice; u.rate = .9; speechSynthesis.speak(u); }
    });
    alpha.appendChild(b);
  });

  // ---------------- hero demo: animated hand + typing + voice ----------------
  const cv = $('#handCanvas'), ctx = cv.getContext('2d');
  const waveEl = $('#demoWave'); const BARS = 18;
  for (let i = 0; i < BARS; i++) waveEl.appendChild(document.createElement('i'));
  const bars = Array.from(waveEl.children);
  let W = 0, H = 0, DPR = 1;
  function resize() { const r = cv.getBoundingClientRect(); DPR = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; cv.width = W * DPR; cv.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); }
  addEventListener('resize', resize); resize();

  // إيد بـ 21 نقطة (نفس ترتيب MediaPipe). curl لكل صباع من 0 (مفرود) لـ 1 (مقفول).
  const BASE = { wrist: [.5, .80], thumb: [.405, .71], mcp: [[.425, .515], [.5, .495], [.572, .515], [.635, .555]] };
  const LEN = [[.105, .068, .052], [.118, .074, .056], [.108, .068, .052], [.084, .052, .042]];
  const ANG = [-1.70, -1.57, -1.44, -1.30];
  const POSES = [
    [0, 0, 0, 0, 0], [1, 0, 1, 1, 1], [1, 0, 0, 1, 1], [0, 0, 1, 1, 1], [1, 0, 0, 0, 1], [0, 1, 1, 1, 0], [.7, .55, .55, .55, .55], [1, 1, 1, 1, 0], [.2, .9, .9, .9, .9]
  ];
  function handPoints(curl, t) {
    const pts = new Array(21), sway = Math.sin(t * .9) * .012, rot = Math.sin(t * .6) * .06;
    const cx = .5, cy = .66;
    const R = ([x, y]) => { const dx = x - cx, dy = y - cy; return [cx + dx * Math.cos(rot) - dy * Math.sin(rot) + sway, cy + dx * Math.sin(rot) + dy * Math.cos(rot)]; };
    pts[0] = BASE.wrist;
    // thumb (1-4)
    const tc = curl[0], t1 = BASE.thumb;
    const ext = [[.355, .64], [.315, .575], [.285, .52]], fold = [[.43, .65], [.48, .62], [.53, .60]];
    pts[1] = t1; for (let j = 0; j < 3; j++) pts[2 + j] = [ext[j][0] + (fold[j][0] - ext[j][0]) * tc, ext[j][1] + (fold[j][1] - ext[j][1]) * tc];
    // fingers (5-20)
    for (let f = 0; f < 4; f++) {
      const c = curl[f + 1], m = BASE.mcp[f], a = ANG[f]; let x = m[0], y = m[1];
      pts[5 + f * 4] = m;
      const fx = [m[0] + Math.cos(a) * .05, m[0] + Math.cos(a) * .035, m[0] + .004], fy = [m[1] - .045, m[1] - .02, m[1] + .035];
      for (let j = 0; j < 3; j++) {
        x += Math.cos(a) * LEN[f][j]; y += Math.sin(a) * LEN[f][j];
        pts[6 + f * 4 + j] = [x + (fx[j] - x) * c, y + (fy[j] - y) * c];
      }
    }
    return pts.map(R);
  }
  const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
  const trails = [4, 8, 12, 16, 20].map(() => []);
  function draw(pts, alpha, t) {
    ctx.clearRect(0, 0, W, H);
    if (alpha <= .01) return;
    const S = Math.min(W, H) * .9, ox = (W - S) / 2, oy = H * .5 - S * .62;
    const P = pts.map(([x, y]) => [ox + x * S, oy + y * S]);
    ctx.globalAlpha = alpha;
    // palm glow
    const g = ctx.createRadialGradient(P[9][0], P[9][1] + S * .05, 0, P[9][0], P[9][1] + S * .05, S * .32);
    g.addColorStop(0, 'rgba(65,199,188,.16)'); g.addColorStop(1, 'rgba(65,199,188,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // trails
    [4, 8, 12, 16, 20].forEach((k, i) => {
      const tr = trails[i]; tr.push(P[k]); if (tr.length > 10) tr.shift();
      for (let j = 1; j < tr.length; j++) { ctx.strokeStyle = `rgba(243,144,101,${(j / tr.length) * .35 * alpha})`; ctx.lineWidth = j / tr.length * 3; ctx.beginPath(); ctx.moveTo(tr[j - 1][0], tr[j - 1][1]); ctx.lineTo(tr[j][0], tr[j][1]); ctx.stroke(); }
    });
    // bones
    ctx.lineCap = 'round'; ctx.lineWidth = Math.max(2, S / 150);
    ctx.shadowColor = 'rgba(65,199,188,.6)'; ctx.shadowBlur = 12;
    ctx.strokeStyle = 'rgba(234,223,203,.85)';
    ctx.beginPath(); for (const [a, b] of BONES) { ctx.moveTo(P[a][0], P[a][1]); ctx.lineTo(P[b][0], P[b][1]); } ctx.stroke();
    // joints
    for (let i = 0; i < 21; i++) {
      const tip = i > 0 && i % 4 === 0, r = (i === 0 ? S / 55 : tip ? S / 70 : S / 95) * (1 + (tip ? Math.sin(t * 4 + i) * .12 : 0));
      ctx.shadowColor = tip ? 'rgba(243,144,101,.9)' : 'rgba(65,199,188,.9)'; ctx.shadowBlur = tip ? 18 : 10;
      ctx.fillStyle = tip ? '#F39065' : '#41C7BC'; ctx.beginPath(); ctx.arc(P[i][0], P[i][1], r, 0, 7); ctx.fill();
    }
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }

  const PHRASES = ['السلام عليكم', 'أنا اسمي ناطق', 'شكرًا ليكم'];
  const chEl = $('#demoCh'), confEl = $('#demoConf'), txtEl = $('#demoTxt'), sentEl = $('#demoSentence'), doneEl = $('#demoDone');
  const ease = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  let cur = POSES[0].slice(), from = cur.slice(), to = cur.slice(), mT0 = 0, mDur = 1, handA = 0, handTarget = 1, speaking = false;

  // نص واحد مش span لكل حرف، عشان الحروف العربي تفضل متوصلة
  let typed = '';
  function setCaret() { typed = ''; txtEl.innerHTML = '<span class="tx"></span><i class="caret"></i>'; }
  function addChar(ch) {
    typed += ch; const tx = txtEl.querySelector('.tx'); tx.textContent = typed;
    tx.classList.remove('bump'); void tx.offsetWidth; tx.classList.add('bump');
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  function morph(pose, ms) { from = cur.slice(); to = pose; mT0 = performance.now(); mDur = ms; }

  async function story() {
    let pi = 0, last = 0;
    while (true) {
      const phrase = PHRASES[pi++ % PHRASES.length];
      txtEl.textContent = ''; setCaret(); sentEl.classList.remove('speaking'); doneEl.classList.remove('on');
      handTarget = 1;
      for (const ch of phrase) {
        if (ch === ' ') { handTarget = 0; chEl.innerHTML = '&nbsp;'; confEl.style.width = '0'; await wait(700); addChar(' '); handTarget = 1; await wait(350); continue; }
        let k; do { k = 1 + Math.floor(Math.random() * (POSES.length - 1)); } while (k === last); last = k;
        morph(POSES[k], 420); confEl.style.width = '18%'; await wait(430);
        chEl.textContent = ch; chEl.classList.remove('pop'); void chEl.offsetWidth; chEl.classList.add('pop');
        confEl.style.width = (82 + Math.random() * 16).toFixed(0) + '%';
        await wait(260); addChar(ch); await wait(260);
      }
      morph(POSES[0], 500); await wait(600);
      doneEl.classList.add('on'); chEl.innerHTML = '&nbsp;'; confEl.style.width = '0'; await wait(1000);
      const c = txtEl.querySelector('.caret'); if (c) c.remove();
      sentEl.classList.add('speaking'); speaking = true; await wait(2300); speaking = false;
      doneEl.classList.remove('on'); sentEl.classList.remove('speaking'); handTarget = 0; await wait(900);
    }
  }

  let wv = new Array(BARS).fill(0);
  function frame(now) {
    const t = now / 1000;
    const k = Math.min(1, (now - mT0) / mDur), e = ease(k);
    cur = from.map((v, i) => v + (to[i] - v) * e);
    handA += (handTarget - handA) * .08;
    draw(handPoints(cur, t), handA, t);
    bars.forEach((b, i) => {
      const target = speaking ? 6 + Math.abs(Math.sin(t * 9 + i * .8) * Math.sin(t * 3.3 + i * .35)) * 28 : 6;
      wv[i] += (target - wv[i]) * .35; b.style.height = wv[i].toFixed(1) + 'px';
    });
    requestAnimationFrame(frame);
  }
  if (RM) {                                          // تقليل الحركة: صورة ثابتة
    draw(handPoints(POSES[2], 0), 1, 0); chEl.textContent = 'ن'; confEl.style.width = '92%'; txtEl.textContent = PHRASES[0];
  } else { requestAnimationFrame(frame); story(); }
})();
