/* ناطق - حركة الصفحة الرئيسية: nav، ظهور مع السكرول، spotlight، أزرار مغناطيسية، عدّاد، والعرض المتحرك في الهيرو. */
(function () {
  'use strict';
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FINE = window.matchMedia('(pointer: fine)').matches;
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));

  // ---------------- nav + progress + active link ----------------
  const nav = $('#nav'), prog = $('#progress');
  const links = $$('nav .links a'), secs = links.map(a => document.querySelector(a.getAttribute('href')));
  function onScroll() {
    const y = window.scrollY, H = document.documentElement.scrollHeight - innerHeight;
    nav.classList.toggle('scrolled', y > 30);
    prog.style.setProperty('--p', H > 0 ? (y / H).toFixed(4) : 0);
    let cur = -1, best = -Infinity;                  // آخر قسم وصلنا له، مهما كان ترتيب اللينكات
    secs.forEach((s, i) => { if (!s) return; const top = s.getBoundingClientRect().top; if (top < innerHeight * .4 && top > best) { best = top; cur = i; } });
    links.forEach((a, i) => a.classList.toggle('active', i === cur));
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

  // ---------------- صوت «السلام عليكم»: ملف واحد للهيرو ولزرار «اسمعها»، فمفيش صوتين فوق بعض ----------------
  const salam = new Audio('assets/demo/salam.mp3?v=20261225m'); salam.preload = 'none';
  let owner = '';                                   // مين مشغّل الصوت: 'hero' أو 'hear'
  const hear = $('#hear');
  function drawHear() {
    if (!hear) return;
    const on = owner === 'hear' && !salam.paused;
    hear.closest('.say4').classList.toggle('on', on);
    hear.querySelector('span').textContent = on ? 'إيقاف' : 'اسمعها';
  }
  ['play', 'pause', 'ended'].forEach(ev => salam.addEventListener(ev, drawHear));
  function playSalam(who) { owner = who; salam.currentTime = 0; salam.play().catch(drawHear); drawHear(); }
  function stopHero() { if (owner === 'hero') salam.pause(); }
  if (hear) hear.addEventListener('click', () => { if (owner === 'hear' && !salam.paused) salam.pause(); else playSalam('hear'); });

  // ---------------- hero demo: real hand video + typing + voice ----------------
  const waveEl = $('#demoWave'); const BARS = 18;
  for (let i = 0; i < BARS; i++) { const b = document.createElement('i'); b.style.setProperty('--i', i); waveEl.appendChild(b); }
  const bars = Array.from(waveEl.children);
  const chEl = $('#demoCh'), confEl = $('#demoConf'), txtEl = $('#demoTxt'), sentEl = $('#demoSentence'), doneEl = $('#demoDone');
  const vid = $('#demoVid'), handEl = $('#demoHand');

  // فيديو إيد حقيقية من غير خلفية (WebM شفاف). Safari مبيعرضش شفافية WebM، فبياخد MP4 بخلفية من لون الصفحة وحواف بتختفي.
  const SAFARI = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
  const canWebm = !SAFARI && vid.canPlayType('video/webm; codecs="vp9"');
  const demoSrc = () => 'assets/demo/' + (canWebm ? 'hand.webm' : document.documentElement.dataset.theme === 'dark' ? 'hand-dark.mp4' : 'hand-light.mp4') + '?v=20261225u';
  vid.src = demoSrc();
  if (!canWebm) {
    handEl.classList.add('flat');
    // خلفية الـ MP4 لازم تمشي مع لون الصفحة، ونكمّل من نفس الثانية
    document.documentElement.addEventListener('themechange', () => {
      const src = demoSrc(); if (vid.getAttribute('src') === src) return;
      const t = vid.currentTime, playing = !vid.paused;
      vid.src = src; vid.currentTime = t; if (playing) vid.play().catch(() => {});
    });
  }

  // كل إشارة في الفيديو بتثبت إمتى (بالثانية)، من حركة الإيد في الفيديو نفسه. true = مسافة قبلها (كلمة جديدة)
  const TL = [[.62, 'ال'], [1.95, 'س'], [4.04, 'لا'], [5.7, 'م'], [8.12, 'ع', true], [9.41, 'ل'], [10.49, 'ي'], [10.7, 'ك'], [12.87, 'م']];
  const TYPE_AFTER = .3, DONE_T = 13.85, SPEAK_T = 14.3, SPEAK_END = 15.3;
  let shown = -1, typedN = 0, speaking = false, phase = 0;   // phase: 0 كتابة، 1 Done، 2 بيتكلم، 3 خلص

  // الصوت جاهز مسبقاً (salam.mp3). المتصفح مبيسمحش بصوت قبل ما الزائر يدوس، فالصوت بيشتغل بعد زرار السماعة
  const sndBtn = $('#demoSnd'); let soundOn = false;
  sndBtn.addEventListener('click', () => {
    soundOn = !soundOn; sndBtn.setAttribute('aria-pressed', soundOn);
    sndBtn.setAttribute('aria-label', soundOn ? 'اقفل صوت العرض' : 'شغّل صوت العرض'); sndBtn.title = soundOn ? 'اقفل الصوت' : 'شغّل الصوت';
    if (soundOn && salam.paused) { salam.preload = 'auto'; salam.load(); }
    if (!soundOn) stopHero();
  });
  function sayIt() { if (soundOn) playSalam('hero'); }

  function setCaret() { txtEl.innerHTML = '<span class="tx"></span><i class="caret"></i>'; }
  function typedText(n) { return TL.slice(0, n).map(x => (x[2] ? ' ' : '') + x[1]).join(''); }
  function setTyped(n) {
    typedN = n; let tx = txtEl.querySelector('.tx'); if (!tx) { setCaret(); tx = txtEl.querySelector('.tx'); }
    tx.textContent = typedText(n); tx.classList.remove('bump'); void tx.offsetWidth; tx.classList.add('bump');
  }
  function showLetter(i) {
    shown = i;
    if (i < 0) { chEl.innerHTML = '&nbsp;'; confEl.style.width = '0'; return; }
    chEl.textContent = TL[i][1]; chEl.classList.remove('pop'); void chEl.offsetWidth; chEl.classList.add('pop');
    confEl.style.width = (84 + ((i * 37) % 14)).toFixed(0) + '%';
  }
  function reset() { setCaret(); typedN = 0; phase = 0; speaking = false; showLetter(-1); sentEl.classList.remove('speaking'); doneEl.classList.remove('on'); }
  function sync() {
    const t = vid.currentTime;
    if (phase && t < DONE_T - .2) reset();            // الفيديو رجع لورا (لف من الأول)
    if (phase === 0) {
      let i = -1; for (let k = 0; k < TL.length; k++) if (t >= TL[k][0]) i = k;
      if (i < shown) reset();
      if (i !== shown) { if (i > shown + 1 || i < 0) showLetter(i); else { confEl.style.width = '18%'; showLetter(i); } }
      let n = 0; for (let k = 0; k < TL.length; k++) if (t >= TL[k][0] + TYPE_AFTER) n = k + 1;
      if (n !== typedN) setTyped(n);
      if (t >= DONE_T) { phase = 1; setTyped(TL.length); doneEl.classList.add('on'); showLetter(-1); const c = txtEl.querySelector('.caret'); if (c) c.remove(); }
    }
    if (phase === 1 && t >= SPEAK_T) { phase = 2; speaking = true; sentEl.classList.add('speaking'); sayIt(); }
    if (phase === 2 && t >= SPEAK_END) { phase = 3; speaking = false; sentEl.classList.remove('speaking'); doneEl.classList.remove('on'); }
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  vid.addEventListener('ended', async () => {          // آخر الفيديو: وقفة صغيرة وبعدين من الأول
    await wait(700); reset(); vid.currentTime = 0; vid.play().catch(() => {});
  });

  let wv = new Array(BARS).fill(0);
  function frame(now) {
    const t = now / 1000;
    sync();
    bars.forEach((b, i) => {
      const target = speaking ? 6 + Math.abs(Math.sin(t * 9 + i * .8) * Math.sin(t * 3.3 + i * .35)) * 28 : 6;
      wv[i] += (target - wv[i]) * .35; b.style.height = wv[i].toFixed(1) + 'px';
    });
    requestAnimationFrame(frame);
  }
  if (RM) {                                          // تقليل الحركة: أول صورة من الفيديو ثابتة
    chEl.textContent = 'ال'; confEl.style.width = '92%'; txtEl.textContent = typedText(TL.length); sndBtn.hidden = true;
  } else {
    reset(); requestAnimationFrame(frame);
    // الفيديو بيشتغل بس وهو باين على الشاشة
    new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) vid.play().catch(() => {}); else { vid.pause(); stopHero(); } }), { threshold: .15 }).observe(handEl);
  }
})();
