/* ناطق - صفحة الرد: اللي بيسمع يكتب، والكلام يظهر إشارات حرف حرف (js/natiq-spell.js بيحوّل النص). */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const DIR = 'assets/letters/';
  // صورتين «ال» و«ل» إيد شمال والباقي يمين: بنقلبهم عشان الإيد ماتتبدلش في نص الكلمة
  const FLIP = { Al: 1, Lam: 1 };
  // الإيد في بعض الصور أصغر من الباقي: تكبير عشان الحجم يبقى قريب من بعضه
  const SCALE = { Seen: 1.35, Sheen: 1.3, Meem: 1.3, Qaf: 1.3, Teh_Marbuta: 1.35, Feh: 1.2, Zah: 1.2, Noon: 1.15, Zain: 1.12, Yeh: 1.1, Ain: 1.15, Ghain: 1.05, Thal: 1.08 };
  const SPEED = { slow: 1700, normal: 1150, fast: 750 };

  let toks = [], at = -1, playing = false, timer = 0, speed = 'normal';
  try { const s = localStorage.getItem('natiq-reply-speed'); if (SPEED[s]) speed = s; } catch (e) { /* التخزين مقفول */ }

  // ---------------- الرسم ----------------
  const layers = Array.from($('hand').querySelectorAll('img')); let top = 0;
  function pic(img, key) { img.src = DIR + key + '.webp'; img.classList.toggle('flip', !!FLIP[key]); }
  function showHand(key) {
    layers[top].classList.remove('on');
    if (!key) return;
    top = 1 - top; const img = layers[top];
    pic(img, key); img.style.setProperty('--s', SCALE[key] || 1);
    void img.offsetWidth; img.classList.add('on');
  }
  function build() {                                 // الجملة + شريط الحروف
    const sent = $('sentence'), words = $('words'); sent.textContent = ''; words.textContent = '';
    let box = null;
    toks.forEach((t, i) => {
      const s = document.createElement('span'); s.textContent = t.src; sent.append(s); t.span = s;
      if (t.type === 'space') { box = null; return; }
      if (!box) { box = document.createElement('div'); box.className = 'word'; words.append(box); }
      const b = document.createElement('button'), p = document.createElement('span'), l = document.createElement('span');
      b.type = 'button'; b.className = 'tile'; p.className = 'pic'; l.textContent = t.src;
      if (t.type === 'sign') { const im = document.createElement('img'); im.alt = ''; pic(im, t.key); p.append(im); } else { p.textContent = '—'; }
      b.append(p, l); b.setAttribute('aria-label', 'اعرض ' + t.src); b.onclick = () => { pause(); go(i); };
      box.append(b); t.tile = b;
    });
    $('stripPanel').hidden = !toks.length; $('controls').hidden = !toks.length;
  }
  function go(i) {
    at = i; const t = toks[i];
    toks.forEach((x, k) => { x.span.className = k < i ? 'past' : k === i ? 'cur' : ''; if (x.tile) x.tile.classList.toggle('cur', k === i); });
    $('empty').hidden = true;
    showHand(t.type === 'sign' ? t.key : null);
    const text = $('cardText'); text.hidden = t.type !== 'text'; text.firstElementChild.textContent = t.type === 'text' ? t.src : '';
    $('now').hidden = t.type !== 'sign'; $('now').textContent = t.src;
    const signs = toks.filter(x => x.type !== 'space');
    $('count').hidden = false; $('count').textContent = (signs.indexOf(t) + 1 || signs.indexOf(toks[i - 1]) + 1) + ' / ' + signs.length;
    $('prev').disabled = i === 0; $('next').disabled = i === toks.length - 1;
  }
  // ---------------- التشغيل ----------------
  function ui() { $('play').innerHTML = playing ? '<svg class="i"><use href="#i-pause"/></svg>وقّف' : at >= toks.length - 1 ? '<svg class="i"><use href="#i-again"/></svg>من الأول' : '<svg class="i"><use href="#i-play"/></svg>كمّل'; }
  function pause() { playing = false; clearTimeout(timer); ui(); }
  function hold() { const t = toks[at]; return SPEED[speed] * (t.type === 'space' ? .65 : t.type === 'text' ? 1.5 : 1); }
  function tick() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (at < toks.length - 1) { go(at + 1); tick(); return; }
      pause(); toks.forEach(x => { x.span.className = 'past'; });     // الجملة كلها تنوّر في الآخر
    }, hold());
  }
  function play() { if (!toks.length) return; if (at < 0 || at >= toks.length - 1) go(0); playing = true; ui(); tick(); }
  function step(d) { pause(); let i = at + d; if (toks[i] && toks[i].type === 'space') i += d; if (toks[i]) go(i); ui(); }

  function loaded(key) { return new Promise(ok => { const im = new Image(); im.onload = im.onerror = ok; im.src = DIR + key + '.webp'; }); }
  let job = 0;
  async function send(text) {
    const next = window.NatiqSpell.spell(text), id = ++job;
    $('err').hidden = !!next.length; if (!next.length) { $('text').focus(); return; }
    pause(); toks = next; at = -1; build(); present(true);
    const keys = [...new Set(toks.filter(t => t.type === 'sign').map(t => t.key))];
    await Promise.race([Promise.all(keys.map(loaded)), new Promise(r => setTimeout(r, 4000))]);   // عشان مفيش حرف يظهر فاضي
    if (id === job) play();
  }

  // ---------------- وضع العرض ----------------
  const small = matchMedia('(max-width:900px)');
  function present(on, force) {
    if (on && !force && !small.matches) return;      // على الموبايل الرد بيفتح على الشاشة كلها لوحده
    document.body.classList.toggle('present', on);
    $('full').hidden = on; $('close').hidden = !on;
  }
  $('full').onclick = () => present(true, true);
  $('close').onclick = () => { pause(); present(false); };

  $('form').onsubmit = e => { e.preventDefault(); $('text').blur(); send($('text').value); };
  $('text').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form').requestSubmit(); } };
  $('quick').onclick = e => { const b = e.target.closest('button'); if (b) { $('text').value = b.textContent; send(b.textContent); } };
  $('play').onclick = () => playing ? pause() : play();
  $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
  function setSpeed(s) { speed = s; document.querySelectorAll('#speed button').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === s)); try { localStorage.setItem('natiq-reply-speed', s); } catch (e) { /* */ } if (playing) tick(); }
  $('speed').onclick = e => { const b = e.target.closest('button'); if (b) setSpeed(b.dataset.s); };
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { present(false); return; }
    if (e.target.closest('textarea,button,a') || !toks.length) return;
    if (e.key === ' ') { e.preventDefault(); $('play').click(); } else if (e.key === 'ArrowLeft') step(1); else if (e.key === 'ArrowRight') step(-1);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) pause(); });
  // اتفتحت من صفحة الكاميرا؟ الرجوع يقفل التاب ده بس، والكاميرا تفضل شغالة في التاب بتاعها
  $('back').onclick = e => { if (window.opener && !window.opener.closed) { e.preventDefault(); window.close(); } };
  setSpeed(speed);
})();
