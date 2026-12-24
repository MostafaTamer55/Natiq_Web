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

  // ---------------- hero demo: real hand per letter + typing + voice ----------------
  const waveEl = $('#demoWave'); const BARS = 18;
  for (let i = 0; i < BARS; i++) waveEl.appendChild(document.createElement('i'));
  const bars = Array.from(waveEl.children);

  // صورة الإيد الحقيقية لكل حرف (نفس صور نافذة الحروف في assets/letters/)
  const IMG_DIR = window.NATIQ_LETTER_IMG_DIR || 'assets/letters/';
  const KEY = {'ا':'Alef','أ':'Alef','إ':'Alef','آ':'Alef','ب':'Beh','ت':'Teh','ث':'Theh','ج':'Jeem','ح':'Hah','خ':'Khah','د':'Dal','ذ':'Thal','ر':'Reh','ز':'Zain','س':'Seen','ش':'Sheen','ص':'Sad','ض':'Dad','ط':'Tah','ظ':'Zah','ع':'Ain','غ':'Ghain','ف':'Feh','ق':'Qaf','ك':'Kaf','ل':'Lam','م':'Meem','ن':'Noon','ه':'Heh','و':'Waw','ي':'Yeh','ى':'Yeh','ة':'Teh_Marbuta'};
  const handEl = $('#demoHand'), imgs = Array.from(handEl.querySelectorAll('img'));
  let front = 0, showSeq = 0;
  const cache = {};
  function preload(key) { if (!cache[key]) { const im = new Image(); im.decoding = 'async'; im.src = IMG_DIR + key + '.webp'; cache[key] = im; } return cache[key]; }
  function showHand(key) {
    const seq = ++showSeq, back = imgs[1 - front], im = preload(key);
    const go = () => {
      if (seq !== showSeq) return;
      back.src = im.src;
      imgs[front].classList.remove('on'); imgs[front].classList.add('out');
      back.classList.remove('out'); void back.offsetWidth; back.classList.add('on');
      front = 1 - front;
      handEl.classList.add('vis');
      const sc = handEl.querySelector('.scan'); sc.classList.remove('go'); void sc.offsetWidth; sc.classList.add('go');
    };
    if (im.complete && im.naturalWidth) go(); else { im.onload = go; im.onerror = () => {}; }
  }
  function hideHand() { showSeq++; handEl.classList.remove('vis'); }

  const PHRASES = ['السلام عليكم', 'أنا اسمي ناطق', 'شكرًا ليكم'];
  const chEl = $('#demoCh'), confEl = $('#demoConf'), txtEl = $('#demoTxt'), sentEl = $('#demoSentence'), doneEl = $('#demoDone');
  let speaking = false;
  PHRASES.join('').split('').forEach(c => { if (KEY[c]) preload(KEY[c]); });

  // نص واحد مش span لكل حرف، عشان الحروف العربي تفضل متوصلة
  let typed = '';
  function setCaret() { typed = ''; txtEl.innerHTML = '<span class="tx"></span><i class="caret"></i>'; }
  function addChar(ch) {
    typed += ch; const tx = txtEl.querySelector('.tx'); tx.textContent = typed;
    tx.classList.remove('bump'); void tx.offsetWidth; tx.classList.add('bump');
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));

  async function story() {
    let pi = 0;
    while (true) {
      const phrase = PHRASES[pi++ % PHRASES.length];
      txtEl.textContent = ''; setCaret(); sentEl.classList.remove('speaking'); doneEl.classList.remove('on');
      for (const ch of phrase) {
        if (ch === ' ') { hideHand(); chEl.innerHTML = '&nbsp;'; confEl.style.width = '0'; await wait(700); addChar(' '); await wait(350); continue; }
        if (!KEY[ch]) { addChar(ch); continue; }          // تشكيل زي التنوين: بيتكتب من غير إشارة
        showHand(KEY[ch]); confEl.style.width = '18%'; await wait(560);
        chEl.textContent = ch; chEl.classList.remove('pop'); void chEl.offsetWidth; chEl.classList.add('pop');
        confEl.style.width = (82 + Math.random() * 16).toFixed(0) + '%';
        await wait(300); addChar(ch); await wait(340);
      }
      hideHand(); await wait(600);
      doneEl.classList.add('on'); chEl.innerHTML = '&nbsp;'; confEl.style.width = '0'; await wait(1000);
      const c = txtEl.querySelector('.caret'); if (c) c.remove();
      sentEl.classList.add('speaking'); speaking = true; await wait(2300); speaking = false;
      doneEl.classList.remove('on'); sentEl.classList.remove('speaking'); await wait(900);
    }
  }

  let wv = new Array(BARS).fill(0);
  function frame(now) {
    const t = now / 1000;
    bars.forEach((b, i) => {
      const target = speaking ? 6 + Math.abs(Math.sin(t * 9 + i * .8) * Math.sin(t * 3.3 + i * .35)) * 28 : 6;
      wv[i] += (target - wv[i]) * .35; b.style.height = wv[i].toFixed(1) + 'px';
    });
    requestAnimationFrame(frame);
  }
  if (RM) {                                          // تقليل الحركة: صورة ثابتة
    showHand('Noon'); chEl.textContent = 'ن'; confEl.style.width = '92%'; txtEl.textContent = PHRASES[0];
  } else { requestAnimationFrame(frame); story(); }
})();
