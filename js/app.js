/*
 * app.js - التطبيق الحي: كاميرا -> MediaPipe في worker (js/vision-worker.js) -> NatiqEngine -> نص -> صوت.
 * سكريبت عادي (مش module) عشان الصفحة تشتغل كمان لو اتفتحت بدبل كليك (file://).
 */
(function () {
  'use strict';
  const CONNECTIONS = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
    [9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
  const Core = window.NatiqCore;
  const $ = id => document.getElementById(id);
  const LS = { get: (k, d) => { try { return localStorage.getItem('natiq.' + k) ?? d; } catch (e) { return d; } },
               set: (k, v) => { try { localStorage.setItem('natiq.' + k, v); } catch (e) {} } };

  // ---------------- status chips ----------------
  function chip(id, state, text) {
    const el = $(id); el.className = 'chip' + (state ? ' ' + state : '');
    el.lastElementChild.textContent = text;
  }

  // حالة الموديل والكاميرا والصوت: بتظهر في سطر التفاصيل (debug) بس
  const info = {};
  function status(key, text) { info[key] = text; }

  // ---------------- models ----------------
  const sign = window.NATIQ_SIGN_MODEL, ctrl = window.NATIQ_CONTROL_MODEL;
  if (!sign) { status('model', 'الموديل مش موجود'); }
  else status('model', ctrl ? 'الموديل جاهز' : 'مفيش موديل أوامر');
  const engine = new Core.NatiqEngine(sign, ctrl);

  // ---------------- alphabet strip ----------------
  const letterEls = {};
  for (const [name, ch] of Object.entries(Core.AR)) {
    const s = document.createElement('button'); s.type = 'button'; s.textContent = ch; s.title = 'شوف شكل الإيد';
    s.addEventListener('click', () => window.NatiqLetters && window.NatiqLetters.open(name));
    $('letters').appendChild(s); letterEls[ch] = s;
  }
  function pulseLetter(ch) {
    const el = letterEls[ch]; if (!el) return;
    el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 450);
  }

  // ---------------- text rendering ----------------
  let shownText = null;
  function renderText() {
    if (engine.text === shownText) return;
    const grew = shownText !== null && engine.text.length > shownText.length, shrank = shownText !== null && engine.text.length < shownText.length;
    shownText = engine.text;
    $('fsText').textContent = engine.text;
    const box = $('textbox');
    if (grew || shrank) { box.classList.remove('bump', 'del'); void box.offsetWidth; box.classList.add(grew ? 'bump' : 'del'); }
    box.textContent = '';
    if (!engine.text) { box.innerHTML = '<span class="ph">الحروف والكلمات اللي بتعملها هتظهر هنا...</span>'; return; }
    box.append(document.createTextNode(engine.text));
    const c = document.createElement('span'); c.className = 'caret'; box.append(c);
  }

  const spokenLog = [];
  function showSpoken(text) {
    const s = $('spoken'); s.classList.remove('empty', 'new'); void s.offsetWidth; s.classList.add('new');
    s.querySelector('.t').textContent = text;
    toast(text);
    spokenLog.unshift(text); if (spokenLog.length > 8) spokenLog.pop();
    const ul = $('hist'); ul.textContent = '';
    spokenLog.slice(1).forEach(t => {
      const li = document.createElement('li');
      const b = document.createElement('button'); b.innerHTML = '<svg class="i"><use href="#i-play"/></svg>'; b.title = 'انطقها تاني'; b.setAttribute('aria-label', 'انطقها تاني'); b.onclick = () => Voice.say(t);
      li.append(b, document.createTextNode(t)); ul.append(li);
    });
    const f = $('flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
  }

  // ---------------- toast + wave while speaking ----------------
  let toastT = 0;
  function toast(text) {
    $('toastTxt').textContent = text; const t = $('toast'); t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600);
  }
  const waveBars = [];
  for (let i = 0; i < 14; i++) { const b = document.createElement('i'); $('spokenWave').appendChild(b); waveBars.push(b); }
  let talking = false, waveRaf = 0;
  function setTalking(on) {
    talking = on; $('spoken').classList.toggle('talking', on);
    if (on && !waveRaf) waveRaf = requestAnimationFrame(waveLoop);
  }
  function waveLoop(now) {
    const t = now / 1000;
    waveBars.forEach((b, i) => { b.style.height = (talking ? 5 + Math.abs(Math.sin(t * 10 + i * .9) * Math.sin(t * 3.1 + i * .4)) * 22 : 5).toFixed(1) + 'px'; });
    waveRaf = talking ? requestAnimationFrame(waveLoop) : 0;
    if (!talking) waveBars.forEach(b => b.style.height = '5px');
  }

  // ---------------- voice ----------------
  // Cloud = صوت المتصفح العربي (بنفضّل أصوات الأونلاين)، Local = سيرفر VoiceTut على اللابتوب
  const Voice = (() => {
    const synth = window.speechSynthesis;
    const SPEAKER = 'Ahmed', RATE = 0.9;
    const SAME = location.port === '5005', LOCAL = SAME ? location.origin : 'http://127.0.0.1:5005';   // 5005 = الصفحة جاية من السيرفر نفسه
    const RETRY_MS = 4000;
    // الصفحة المنشورة (https) بتكلم اللابتوب: Chrome و Edge بيطلبوا إذن loopback، و Brave بيمنع من غير ما يسأل
    const ask = (path, opts) => fetch(LOCAL + path, SAME ? opts : { ...opts, targetAddressSpace: 'loopback' });
    let retry = 0, perm = null;
    async function permission() {                      // granted | prompt | denied | '' (المتصفح مايعرفش الإذن ده)
      if (SAME || !navigator.permissions) return '';
      try {
        if (!perm) { perm = await navigator.permissions.query({ name: 'loopback-network' }); perm.onchange = () => { if (source === 'local') checkLocal(true); }; }
        return perm.state;
      } catch (e) { return ''; }
    }
    const cache = new Map(), pending = new Map();
    const buttons = [...document.querySelectorAll('[data-tts]')];
    let chosen = null, audio = null, source = LS.get('tts', 'cloud') === 'local' ? 'local' : 'cloud';

    function note(msg, file, link) {                  // اسم الملف في سطر لوحده، عشان الإنجليزي مايلخبطش قراية العربي
      const n = $('voiceNote'); n.textContent = msg || ''; n.hidden = !msg; n.className = 'note warn';
      if (file) { const k = document.createElement('kbd'); k.dir = 'ltr'; k.textContent = file; n.append(k); }
      if (link) {
        const a = document.createElement('a'); a.href = LOCAL + '/app.html'; a.textContent = 'أو افتح ناطق من اللابتوب نفسه'; a.style.display = 'block';
        n.append(a);
      }
    }
    function loadVoices() {
      const rank = v => (/EG/i.test(v.lang) ? 0 : /SA/i.test(v.lang) ? 1 : 2) + (!v.localService || /natural|online|neural/i.test(v.name) ? -0.5 : 0);
      chosen = synth ? synth.getVoices().filter(v => /^ar\b|^ar[-_]/i.test(v.lang)).sort((a, b) => rank(a) - rank(b))[0] || null : null;
      if (source !== 'cloud') return;
      status('voice', chosen ? 'Cloud: ' + chosen.name : 'Cloud: مفيش صوت عربي');
      note(chosen ? '' : 'المتصفح ده مفيهوش صوت عربي. جرّب تفتح الصفحة في متصفح Edge.');
    }
    /** user = المستخدم داس بنفسه: ساعتها بس نخلي المتصفح يسأله عن الإذن */
    async function checkLocal(user) {
      clearTimeout(retry);
      const p = await permission();
      if (source !== 'local') return;
      if (p === 'prompt') {
        status('voice', 'Local: مستني إذن');
        note(user ? 'المتصفح هيسألك عن الوصول للأجهزة أو التطبيقات على جهازك. اختار Allow.' : 'دوس Local تاني، ولما المتصفح يسألك اختار Allow.');
        if (!user) return;
      } else if (user) status('voice', 'Local: بيتوصل...');
      try {
        const r = await ask('/speakers'); if (!r.ok) throw new Error('HTTP ' + r.status);
        if (source === 'local') { status('voice', 'Local: متوصل'); note(''); }
      } catch (e) { if (source === 'local') await localDown(e); }
    }
    async function localDown(e) {
      const p = await permission();
      if (source !== 'local') return;
      clearTimeout(retry);
      if (/^HTTP \d/.test(e.message)) {
        status('voice', 'Local: ' + e.message);
        note('سيرفر الصوت على اللابتوب رد بخطأ، فبنستخدم صوت المتصفح دلوقتي. بص على شباك السيرفر.'); return;
      }
      if (p === 'prompt') {                           // السيرفر مقفول، أو المستخدم قفل سؤال الإذن
        status('voice', 'Local: مش متوصل');
        note('شغّل الملف ده واستنى VoiceTut ready، وبعدين دوس Local تاني. ولو المتصفح سألك، اختار Allow:', 'start-voicetut-windows.bat', true); return;
      }
      if (p === 'denied') {
        status('voice', 'Local: المتصفح مانعه');
        note('المتصفح مانع الصفحة توصل لصوت اللابتوب. دوس على العلامة اللي جنب عنوان الموقع، واسمح بالوصول للشبكة المحلية، وبعدين دوس Local تاني.', '', true); return;
      }
      status('voice', 'Local: مش متوصل');
      if (navigator.brave && !SAME) note('لو شباك السيرفر مكتوب فيه VoiceTut ready، يبقى Brave هو اللي مانع الاتصال. ضيف الموقع في الصفحة دي:', 'brave://settings/content/localhostAccess', true);
      else note('صوت اللابتوب مش شغال، فبنستخدم صوت المتصفح دلوقتي. افتح الملف ده، والصفحة هتتوصل لوحدها أول ما يجهز:', 'start-voicetut-windows.bat', !SAME);
      retry = setTimeout(() => { if (source === 'local') checkLocal(); }, RETRY_MS);
    }
    function setSource(v, user) {
      clearTimeout(retry); source = v; LS.set('tts', v); note(''); hush();
      buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tts === v)));
      if (v === 'local') checkLocal(user); else loadVoices();
    }

    function sayCloud(text) {
      if (!synth) return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = chosen ? chosen.lang : 'ar-EG'; if (chosen) u.voice = chosen;
      u.rate = RATE;
      u.onstart = () => setTalking(true); u.onend = u.onerror = () => setTalking(false);
      synth.speak(u);
    }

    async function fetchLocal(text) {
      if (cache.has(text)) return cache.get(text);
      if (pending.has(text)) return pending.get(text);
      const p = (async () => {
        const t0 = performance.now();
        const r = await ask('/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, speaker: SPEAKER }) });
        if (!r.ok) { let m = 'HTTP ' + r.status; try { m += ': ' + (await r.json()).error; } catch (e) {} throw new Error(m); }
        const url = URL.createObjectURL(await r.blob());
        cache.set(text, url);
        status('voice', `Local: ${((performance.now() - t0) / 1000).toFixed(1)} ث`);
        return url;
      })().finally(() => pending.delete(text));
      pending.set(text, p);
      return p;
    }

    async function say(text) {
      text = (text || '').trim(); if (!text) return;
      if (source === 'local') {
        try {
          const url = await fetchLocal(text);
          note('');
          if (audio) audio.pause();
          audio = new Audio(url);
          audio.onplay = () => setTalking(true); audio.onended = audio.onpause = () => setTalking(false);
          await audio.play(); return;
        } catch (e) { console.warn('Local voice failed, using cloud voice:', e); await localDown(e); }
      }
      sayCloud(text);
    }
    function prefetch(text) { if (source === 'local' && text) fetchLocal(text).catch(() => {}); }
    function hush() { if (synth) synth.cancel(); if (audio) audio.pause(); setTalking(false); }

    if (synth) synth.onvoiceschanged = loadVoices;
    buttons.forEach(b => { b.onclick = () => setSource(b.dataset.tts, true); });
    setSource(source);
    return { say, prefetch, hush, unlock: () => { if (synth) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } } };
  })();
  $('testVoice').onclick = () => Voice.say('أهلاً، أنا ناطق');

  // ---------------- manual controls (keyboard + buttons) ----------------
  const merge = new window.NatiqWords.Merge();
  engine.erase = t => merge.erase(t);                // آخر حاجة كلمة؟ تتمسح كلها. حرف؟ يتمسح لوحده
  function edit(text) { engine.text = text; merge.sync(text); renderText(); }
  const addSpace = () => { if (engine.text && !engine.text.endsWith(' ')) edit(engine.text + ' '); };
  function doneNow() {
    const t = engine.text.trim(); if (!t) return;
    engine.lastSentence = t; edit(''); Voice.say(t); showSpoken(t);
  }
  $('sayBtn').onclick = doneNow;
  $('spaceBtn').onclick = addSpace;
  $('delBtn').onclick = () => edit(engine.erase(engine.text));
  $('clearBtn').onclick = () => edit('');
  document.addEventListener('keydown', e => {
    if (view !== 'sign' || e.target.closest('input,select,textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter' && !e.target.closest('button,a,summary')) { e.preventDefault(); doneNow(); }
    else if (e.key === 'Backspace') { e.preventDefault(); edit(engine.erase(engine.text)); }
    else if (e.key === ' ' && !e.target.closest('button,a,summary')) { e.preventDefault(); addSpace(); }
    else if (/^[\u0621-\u064A]$/.test(e.key)) { edit(engine.text + e.key); pulseLetter(e.key); }
  });

  // ---------------- إشارة / تحدث ----------------
  // في وضع «تحدث» التعرّف والصورة بيقفوا (عشان الجهاز يفضى للميكروفون)، بس الكاميرا مش بتتقفل فالرجوع في لحظتها
  function pauseCamera(off) {
    if (!running) return;
    if (off) tracker.stop(); else tracker.start();
    stream.getTracks().forEach(t => { t.enabled = !off; });
    if (off) video.pause(); else video.play().catch(e => console.warn('video:', e));
  }
  let view = 'sign';
  function setView(v) {
    view = v === 'speak' ? 'speak' : 'sign';
    if (view !== 'sign') setFullscreen(false);
    $('viewSign').hidden = view !== 'sign'; $('viewSpeak').hidden = view !== 'speak';
    $('tabSign').setAttribute('aria-pressed', String(view === 'sign')); $('tabSpeak').setAttribute('aria-pressed', String(view === 'speak'));
    pauseCamera(view === 'speak');
    if (view === 'sign') {
      window.natiqReply.leave();
      const text = engine.text; engine.reset(performance.now() / 1000); engine.text = text;   // الجملة بتفضل زي ما هي
      merge.reset(); if (words) words.reset(); body = null;
    }
    try { history.replaceState(null, '', view === 'speak' ? '#speak' : location.pathname + location.search); } catch (e) { /* file:// */ }
    scrollTo(0, 0);
  }
  $('tabSign').onclick = $('toSign').onclick = () => setView('sign');
  $('tabSpeak').onclick = $('toSpeak').onclick = () => setView('speak');

  // ---------------- camera + MediaPipe ----------------
  const video = $('video'), canvas = $('overlay'), ctx = canvas.getContext('2d');
  let stream = null, running = false;
  let fpsN = 0, fpsT = performance.now(), detMs = 0;

  const tracker = window.NatiqTracker(video, { onHands, onBody });
  function loadHands() {
    status('model', 'بيحمّل MediaPipe...');
    return tracker.loadHands().then(() => status('model', '31 حرف جاهزين'));
  }

  // ---------------- الكلمات: جسم + إيدين -> NatiqWords -> كلمة، جنب الحروف في نفس الوقت ----------------
  let words = null, wordsOn = false, loadingWords = false;
  let body = null;                                   // آخر مرة شفنا الجسم: { t, low }
  let poseGap = 0, poseN = 0, poseT = 0, wordShownAt = -1e9, handSince = null;

  function loadScript(src) {
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('مش قادر أحمّل ' + src)); document.head.append(s); });
  }
  function initWords() {
    if (words) return;
    words = new window.NatiqWords.WordsEngine(window.NATIQ_WORDS_MODEL);
    const box = $('wordList'); box.textContent = 'كلمات كاملة بإشارة واحدة: ';
    words.model.labels.filter(l => !window.NatiqWords.SILENT.has(l)).forEach(l => { const b = document.createElement('b'); b.textContent = words.model.arabic[l]; box.append(b); });
    box.hidden = false;
  }
  async function loadWords() {                       // بعد ما الكاميرا تفتح: الحروف بتشتغل على طول والكلمات تلحقها
    if (wordsOn || loadingWords) return;
    loadingWords = true; status('model', 'الحروف جاهزة، بيحمّل الكلمات...');
    try {
      if (!window.NATIQ_WORDS_MODEL) await loadScript('models/words_model.js?v=20261225r');
      await tracker.loadPose();
      initWords(); words.reset(); merge.reset(); poseGap = poseN = 0; wordsOn = tracker.poseOn = true;
      status('model', `31 حرف + ${words.model.labels.length - 2} كلمات`);
    } catch (e) {
      console.error(e); status('model', 'الحروف بس، الكلمات ماتحمّلتش');
      toast('الكلمات ماتحمّلتش، والحروف شغالة. اتأكد من النت وافتح الصفحة تاني.');
    }
    loadingWords = false;
  }
  $('optSpeakWords').checked = LS.get('speakWords', '0') === '1';
  $('optSpeakWords').onchange = e => LS.set('speakWords', e.target.checked ? '1' : '0');

  // الكلمات محتاجة 4 فريمات في الثانية على الأقل. لو الجهاز أبطأ من كده نكمل حروف بس.
  const POSE_MAX_GAP_MS = 230;
  function onBody({ pose, hands, t }) {
    if (!wordsOn) return;
    const W = video.videoWidth, H = video.videoHeight;
    const gap = t - poseT; poseT = t;
    if (gap < 1000 && ++poseN > 5) poseGap = poseGap ? poseGap * 0.9 + gap * 0.1 : gap;                    // أول كام مرة أبطأ من الطبيعي
    if (poseN > 25 && poseGap > POSE_MAX_GAP_MS) {
      wordsOn = tracker.poseOn = false; body = null; merge.reset(); $('wordList').hidden = true;
      status('model', 'حروف بس (الجهاز بطيء على الكلمات)'); toast('الجهاز بطيء على الكلمات، فناطق مكمّل بالحروف بس.'); return;
    }
    const f = window.NatiqWords.fromCamera(pose, hands, W / H);
    feedBody(f.pose, f.lh, f.rh, W, H, t / 1000);
  }
  /** نقط الجسم والإيدين زي الصورة المعكوسة (NatiqWords.fromCamera). الكلمة بتستنى في pendingWord لحد handleFrame */
  let pendingWord = null;
  function feedBody(pose, lh, rh, w, h, nowS) {
    const r = words.step(window.NatiqWords.rawFrame(pose, lh, rh, w / h), nowS);
    body = { t: nowS, low: window.NatiqWords.restLine(pose, w / h) };
    if (r.word) pendingWord = r.word;
    return r;
  }

  async function openCamera(deviceId) {
    if (stream) stream.getTracks().forEach(t => t.stop());
    const v = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    if (deviceId) v.deviceId = { exact: deviceId }; else v.facingMode = 'user';
    stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: false });
    video.srcObject = stream; await video.play();
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    status('cam', 'الكاميرا شغالة');
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    const sel = $('camSelect'); sel.textContent = '';
    cams.forEach((c, i) => { const o = document.createElement('option'); o.value = c.deviceId; o.textContent = c.label || `كاميرا ${i + 1}`; sel.append(o); });
    sel.value = stream.getVideoTracks()[0].getSettings().deviceId || ''; sel.hidden = cams.length < 2;
  }
  $('camSelect').onchange = e => openCamera(e.target.value).catch(err => showErr(err));

  function showErr(err) {
    console.error(err);
    const msg = err && err.name === 'NotAllowedError' ? 'المتصفح مامسحش بالكاميرا. اضغط على أيقونة الكاميرا في شريط العنوان واسمح، وبعدين جرّب تاني.'
      : err && err.name === 'NotFoundError' ? 'مفيش كاميرا متوصلة.'
      : err && err.name === 'NotReadableError' ? 'الكاميرا مفتوحة في برنامج تاني (زي Jupyter أو Zoom). اقفله وجرّب تاني.'
      : !navigator.mediaDevices ? 'المتصفح مش سامح بالكاميرا هنا. افتح الصفحة من start-windows.bat (localhost) أو من Chrome/Edge.'
      : 'حصلت مشكلة: ' + (err && err.message || err) + ' — اتأكد إن النت شغال (MediaPipe بيتحمّل من النت أول مرة).';
    $('startErr').textContent = msg; $('startErr').hidden = false; $('startBox').hidden = false; $('startBox').classList.remove('leaving', 'busy');
    status('cam', 'الكاميرا');
  }

  async function start() {
    $('startBtn').disabled = true; $('startErr').hidden = true; $('startBox').classList.add('busy');
    Voice.unlock();
    try {
      status('cam', 'بيفتح الكاميرا...');
      await Promise.all([openCamera(LS.get('cam', null)).catch(() => openCamera(null)), loadHands()]);
      video.classList.add('on'); $('startBox').classList.add('leaving');
      setTimeout(() => { if (running) $('startBox').hidden = true; $('startBox').classList.remove('leaving'); }, 600);
      $('stopBtn').hidden = false; $('letterCard').hidden = false;
      engine.reset(performance.now() / 1000); shownText = null; renderText();
      running = true; document.body.classList.add('live'); tracker.start(); loadWords();
    } catch (e) { showErr(e); }
    $('startBtn').disabled = false; $('startBox').classList.remove('busy');
  }
  function stop() {
    setFullscreen(false);
    running = false; tracker.stop(); document.body.classList.remove('live'); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
    video.classList.remove('on'); $('stage').classList.remove('hand', 'two');
    $('startBox').hidden = false; $('stopBtn').hidden = true; $('letterCard').hidden = true;
    status('cam', 'الكاميرا'); status('fps', ''); ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  $('startBtn').onclick = start; $('stopBtn').onclick = stop;

  // ---------------- ملء الشاشة ----------------
  // الكلاس fs هو اللي بيفرد الكاميرا على الصفحة كلها، وrequestFullscreen بيخفي شريط المتصفح لو متاح (مش متاح على iPhone)
  function setFullscreen(on) {
    if (on === document.body.classList.contains('fs')) return;
    if (on) document.querySelectorAll('.enter').forEach(el => el.classList.remove('enter'));   // أنيميشن الدخول بيمنع position:fixed
    document.body.classList.toggle('fs', on);
    $('fsBtn').setAttribute('aria-pressed', String(on)); $('fsBtn').querySelector('span').textContent = on ? 'خروج' : 'ملء الشاشة';
    const root = document.documentElement;
    if (on && root.requestFullscreen) root.requestFullscreen().catch(() => {});
    else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (on) $('stage').style.setProperty('--fsbar', document.querySelector('.fs-bar').offsetHeight + 'px');
  }
  $('fsBtn').onclick = () => { setFullscreen(!document.body.classList.contains('fs')); $('fsBtn').blur(); };   // عشان Space و Enter من الكيبورد يفضلوا للجملة
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setFullscreen(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setFullscreen(false); });
  addEventListener('resize', () => { if (document.body.classList.contains('fs')) $('stage').style.setProperty('--fsbar', document.querySelector('.fs-bar').offsetHeight + 'px'); });
  document.querySelectorAll('[data-press]').forEach(b => { b.onclick = () => $(b.dataset.press).click(); });
  $('camSelect').addEventListener('change', e => LS.set('cam', e.target.value));

  function drawHands(hands) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!$('optLandmarks').checked) return;
    const W = canvas.width, H = canvas.height;
    ctx.lineWidth = Math.max(2, W / 400); ctx.strokeStyle = 'rgba(255,243,230,.9)';
    for (const pts of hands) {
      ctx.beginPath();
      for (const [a, b] of CONNECTIONS) { ctx.moveTo(pts[a][0] * W, pts[a][1] * H); ctx.lineTo(pts[b][0] * W, pts[b][1] * H); }
      ctx.stroke();
      for (let i = 0; i < pts.length; i++) {
        ctx.beginPath(); ctx.arc(pts[i][0] * W, pts[i][1] * H, i === 0 ? W / 160 : W / 240, 0, 7);
        ctx.fillStyle = i % 4 === 0 && i ? '#F4C95D' : '#FFF8F0'; ctx.fill();
      }
    }
  }

  // الحرف المتوقع في دايرة فوق الإيد وبيتحرك معاها، على طول من غير استنى تأكيد
  function drawLetterBubble(pts, text, sure) {
    const W = canvas.width, H = canvas.height, cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw || !ch) return;
    const fit = document.body.classList.contains('fs') ? Math.min : Math.max;   // cover في الصفحة، contain في ملء الشاشة
    const s = fit(cw / W, ch / H);
    const r = Math.min(46, Math.max(26, cw * .055)) / s, m = 8 / s;
    const vw = cw / s, vh = ch / s, x0 = (W - vw) / 2, y0 = (H - vh) / 2;   // الجزء الباين من الصورة
    const xs = pts.map(p => p[0] * W), top = Math.min(...pts.map(p => p[1] * H));
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const x = clamp((Math.min(...xs) + Math.max(...xs)) / 2, Math.max(x0, 0) + r + m, Math.min(x0 + vw, W) - r - m);
    const y = clamp(top - r - 14 / s, Math.max(y0, 0) + r + m, Math.min(y0 + vh, H) - r - m);
    ctx.save();
    ctx.translate(x, y); ctx.scale(-1, 1);               // الكانفاس معكوس زي المراية، فنعكس الحرف تاني
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(74,20,38,.85)'; ctx.fill();
    ctx.lineWidth = 3 / s; ctx.strokeStyle = sure ? '#F4C95D' : 'rgba(244,201,93,.45)'; ctx.stroke();
    ctx.fillStyle = sure ? '#FFF3E6' : 'rgba(255,243,230,.65)';
    ctx.font = `800 ${r * (text.length > 1 ? 1.1 : 1.35)}px Cairo, "IBM Plex Sans Arabic", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.direction = 'rtl';
    const t = ctx.measureText(text);                     // توسيط الحرف على شكله الفعلي
    ctx.fillText(text, 0, (t.actualBoundingBoxAscent - t.actualBoundingBoxDescent) / 2);
    ctx.restore();
  }

  // ---------------- one frame (also used by tests via window.natiq.feed) ----------------
  function handleFrame(hands, w, h, nowS) {
    const seen = wordsOn && body && nowS - body.t < 0.7 ? body : null;
    if (seen && seen.low !== null) hands = hands.filter(p => p[0][1] < seen.low);   // إيد نازلة جنب الجسم مش إشارة
    if (!hands.length) handSince = null; else if (handSince === null) handSince = nowS;

    const before = engine.text; let word = null, lettersOn = true;
    if (seen) {
      merge.frame(words.raisedSince, engine.text, nowS, hands.length === 1 ? Core.handFeats(hands[0], w, h) : null);
      // الإيد لسه طالعة ونقط الجسم لسه ماشافتهاش مرفوعة: نستنى لحظة عشان مايتكتبش حرف غلط قبل الكلمة
      lettersOn = !merge.blocked && !(words.body && words.raisedSince === null && nowS - (handSince ?? nowS) < 0.6);
    } else if (wordsOn) merge.reset();
    if (pendingWord && hands.length < 2) {
      const text = merge.addWord(pendingWord, nowS);
      if (text !== null) { word = pendingWord; engine.text = text; lettersOn = false; }
    }
    pendingWord = null;

    const ev = hands.length === 1 && !lettersOn ? engine.hold(nowS) : engine.step({ hands, w, h, now: nowS });
    if (ev.mode === 'two' && engine.text !== before) merge.sync(engine.text);       // أمر بالإيدين غيّر الجملة
    if (word) { wordShownAt = nowS; if ($('optSpeakWords').checked) Voice.say(word); }

    // HUD
    const mode = ev.mode === 'hold' ? (merge.blocked ? ['busy', 'اعمل الحرف اللي بعده'] : ['ok', 'شايف إيدك'])
      : ev.mode === 'none' && seen && !words.body ? ['', 'خلّي كتافك باينة عشان الكلمات']
      : { one: ['ok', 'شايف إيدك'], two: ['busy', 'أوامر (إيدين)'], grace: ['busy', 'أوامر (إيدين)'], none: ['', 'مستني إيد'] }[ev.mode];
    chip('modeChip', mode[0], mode[1]);
    const cc = $('cmdChip');
    if (ev.mode === 'two' && ev.cmd) { cc.hidden = false; chip('cmdChip', ev.cmd === 'none' ? '' : 'ok', `${ev.cmd} ${(ev.cconf * 100).toFixed(0)}%`); }
    else cc.hidden = true;
    $('stage').classList.toggle('hand', ev.mode === 'one' || ev.mode === 'hold');
    $('stage').classList.toggle('two', ev.mode === 'two' || ev.mode === 'grace');
    const showWord = nowS - wordShownAt < 1.6, show = (ch, nm, conf, ok) => {
      const el = $('letterCh');
      if (el.textContent !== ch) { el.textContent = ch; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
      $('letterNm').textContent = nm; $('confBar').firstElementChild.style.width = (conf * 100).toFixed(0) + '%';
      $('confBar').classList.toggle('low', !ok); $('letterCard').classList.toggle('ok', ok);
    };
    $('letterCard').classList.toggle('word', showWord);
    if (word) show(word, 'كلمة', words.conf, true);
    else if (!showWord) {
      if (ev.mode === 'one' && ev.letter) show(Core.AR[ev.letter] || '?', ev.letter, ev.conf, ev.conf >= engine.o.CONF);
      else if (ev.mode === 'none' || ev.mode === 'hold') show('\u00a0', '\u00a0', 0, false);
    }
    if (ev.mode === 'one' && ev.letter && hands.length === 1) drawLetterBubble(hands[0], Core.AR[ev.letter] || '?', ev.conf >= engine.o.CONF);
    if (ev.added && ev.added !== ' ') pulseLetter(ev.added);
    afterStep(ev, (engine.dbg || '-') + (wordsOn && words.label ? ` | ${words.label} ${words.conf.toFixed(2)} (${poseGap.toFixed(0)} ms)` : ''), w, h);
    return ev;
  }

  function afterStep(ev, dbg, w, h) {
    $('doneRing').classList.toggle('on', engine.doneProgress > 0);
    $('doneArc').style.strokeDashoffset = String(264 * (1 - engine.doneProgress));
    if (ev.prefetch) Voice.prefetch(ev.prefetch);
    if (ev.say) { Voice.say(ev.say); showSpoken(ev.say); }
    renderText();
    if ($('optDebug').checked) { $('debugLine').hidden = false; $('debugLine').textContent = `${dbg} | MediaPipe ${detOn} ${detMs.toFixed(1)} ms | ${w}×${h} | ${Object.values(info).filter(Boolean).join(' | ')}`; }
    else $('debugLine').hidden = true;
  }

  let detOn = '';
  function onHands({ hands, ms, on, t }) {
    const W = video.videoWidth, H = video.videoHeight, now = performance.now();
    detMs = detMs ? detMs * 0.9 + ms * 0.1 : ms; detOn = on;
    drawHands(hands);
    handleFrame(hands, W, H, t / 1000);
    fpsN++;
    if (now - fpsT >= 1000) {
      status('fps', `${Math.round(fpsN * 1000 / (now - fpsT))} fps`);
      fpsN = 0; fpsT = now;
    }
  }

  if (location.hash === '#speak') setView('speak');
  addEventListener('hashchange', () => { if (location.hash === '#speak') setView('speak'); });

  // للاختبار من الـ console: natiq.feed([[ [x,y] x21 ]], 1280, 720, seconds)
  // ومعاها كلمات: natiq.testWords() مرة واحدة، وبعدين natiq.feedBody(pose, lh, rh, 1280, 720, seconds) قبل feed
  window.natiq = { engine, merge, Voice, setView, feedBody, get words() { return words; },
    testWords: async () => { if (!window.NATIQ_WORDS_MODEL) await loadScript('models/words_model.js?v=20261225r'); initWords(); wordsOn = true; },
    feed: (hands, w, h, t) => handleFrame(hands, w || 1280, h || 720, t) };
})();
