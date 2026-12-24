/*
 * app.js - التطبيق الحي: كاميرا -> MediaPipe HandLandmarker (في المتصفح) -> NatiqEngine -> نص -> صوت.
 * سكريبت عادي (مش module) عشان الصفحة تشتغل كمان لو اتفتحت بدبل كليك (file://).
 */
(function () {
  'use strict';
  const MP_VERSION = '0.10.21';
  const MP_CDNS = [`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`,
                   `https://unpkg.com/@mediapipe/tasks-vision@${MP_VERSION}`];
  const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  const HOLISTIC_MODEL = 'https://storage.googleapis.com/mediapipe-models/holistic_landmarker/holistic_landmarker/float16/latest/holistic_landmarker.task';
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

  // ---------------- models ----------------
  const sign = window.NATIQ_SIGN_MODEL, ctrl = window.NATIQ_CONTROL_MODEL;
  if (!sign) { chip('stModel', 'err', 'الموديل مش موجود'); }
  else chip('stModel', 'ok', ctrl ? 'الموديل جاهز' : 'مفيش موديل أوامر');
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
  const Voice = (() => {
    const synth = window.speechSynthesis;
    let voices = [], chosen = null;
    const cache = new Map(), pending = new Map();
    let audio = null;
    const source = () => $('ttsSource').value;

    function loadVoices() {
      if (!synth) { chip('stVoice', 'err', 'المتصفح مفيهوش صوت'); return; }
      voices = synth.getVoices().filter(v => /^ar\b|^ar[-_]/i.test(v.lang));
      const sel = $('voiceSelect'); sel.textContent = '';
      const rank = v => (/EG/i.test(v.lang) ? 0 : /SA/i.test(v.lang) ? 1 : 2) + (/natural|online|neural/i.test(v.name) ? -0.5 : 0);
      voices.sort((a, b) => rank(a) - rank(b));
      voices.forEach((v, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${v.name} (${v.lang})`; sel.append(o); });
      const saved = LS.get('voice', null);
      const idx = Math.max(0, voices.findIndex(v => v.name === saved));
      chosen = voices[idx] || null; if (chosen) sel.value = idx;
      if (source() === 'browser') {
        if (chosen) { chip('stVoice', 'ok', 'صوت: ' + shortName(chosen)); $('voiceNote').textContent = ''; $('voiceNote').className = 'note'; }
        else {
          chip('stVoice', 'busy', 'مفيش صوت عربي');
          $('voiceNote').className = 'note warn';
          $('voiceNote').textContent = 'المتصفح ده مفيهوش صوت عربي. افتح الصفحة في Microsoft Edge (فيه أصوات عربي مصري زي Salma و Shakir)، أو نزّل اللغة العربية في إعدادات الكلام في Windows، أو استخدم VoiceTut.';
        }
      }
    }
    const shortName = v => v.name.replace(/^Microsoft\s+/i, '').replace(/\s*-\s*Arabic.*$/i, '').replace(/\s*Online\s*\(Natural\)/i, '');
    if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }
    $('voiceSelect').onchange = e => { chosen = voices[+e.target.value]; if (chosen) { LS.set('voice', chosen.name); chip('stVoice', 'ok', 'صوت: ' + shortName(chosen)); } };
    $('rate').value = LS.get('rate', '0.9'); $('rate').oninput = e => LS.set('rate', e.target.value);

    $('ttsSource').value = LS.get('tts', 'browser');
    if (location.port === '5005') $('ttsUrl').value = location.origin + '/tts';   // الصفحة جاية من سيرفر VoiceTut نفسه
    else $('ttsUrl').value = LS.get('ttsUrl', $('ttsUrl').value);
    function applySource() {
      const local = source() === 'local';
      $('localVoiceBox').hidden = !local; $('browserVoiceBox').hidden = local;
      LS.set('tts', source());
      if (local) { chip('stVoice', 'busy', 'VoiceTut (محلي)'); loadSpeakers(); } else loadVoices();
    }
    $('ttsSource').onchange = applySource; $('ttsUrl').onchange = e => { LS.set('ttsUrl', e.target.value.trim()); loadSpeakers(); };
    applySource();

    function sayBrowser(text) {
      if (!synth) return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = chosen ? chosen.lang : 'ar-EG'; if (chosen) u.voice = chosen;
      u.rate = +$('rate').value;
      u.onstart = () => setTalking(true); u.onend = u.onerror = () => setTalking(false);
      synth.speak(u);
    }

    async function fetchLocal(text) {
      const key = ($('ttsSpeaker').value || 'Ahmed') + '|' + text;
      if (cache.has(key)) return cache.get(key);
      if (pending.has(key)) return pending.get(key);
      const p = (async () => {
        const t0 = performance.now();
        const speaker = $('ttsSpeaker').value || 'Ahmed';
        const r = await fetch($('ttsUrl').value.trim(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, speaker }) });
        if (!r.ok) { let m = 'HTTP ' + r.status; try { m += ': ' + (await r.json()).error; } catch (e) {} throw new Error(m); }
        const url = URL.createObjectURL(await r.blob());
        cache.set(key, url);
        localNote('ok', `اشتغل: صوت ${speaker} من VoiceTut.`);
        chip('stVoice', 'ok', `VoiceTut ${speaker} ${((performance.now() - t0) / 1000).toFixed(1)} ث`);
        return url;
      })().finally(() => pending.delete(key));
      pending.set(key, p);
      return p;
    }

    async function say(text) {
      text = (text || '').trim(); if (!text) return;
      if (source() === 'local') {
        try {
          const url = await fetchLocal(text);
          if (audio) audio.pause();
          audio = new Audio(url);
          audio.onplay = () => setTalking(true); audio.onended = audio.onpause = () => setTalking(false);
          await audio.play(); return;
        } catch (e) {
          console.warn('VoiceTut failed, using browser voice:', e);
          chip('stVoice', 'err', 'VoiceTut مش شغال - صوت المتصفح');
          localNote('warn', /HTTP \d/.test(e.message) ? 'السيرفر رد بخطأ: ' + e.message + ' (شوف شباك السيرفر)' : serverDownMsg());
        }
      }
      sayBrowser(text);
    }
    function prefetch(text) { if (source() === 'local' && text) fetchLocal(text).catch(() => {}); }

    // أسماء أصوات VoiceTut من السيرفر (GET /speakers)، والافتراضي Ahmed
    async function loadSpeakers() {
      const sel = $('ttsSpeaker'), want = LS.get('speaker', 'Ahmed');
      try {
        const r = await fetch($('ttsUrl').value.trim().replace(/\/tts\/?$/, '') + '/speakers');
        const j = await r.json();
        sel.textContent = '';
        (j.speakers || []).forEach(n => { const o = document.createElement('option'); o.value = o.textContent = n; sel.append(o); });
        const pick = (j.speakers || []).find(n => n.toLowerCase() === want.toLowerCase()) || (j.speakers || []).find(n => /ahmed/i.test(n)) || j.default;
        if (pick) sel.value = pick;
        localNote('ok', `متوصل بسيرفر VoiceTut (${(j.speakers || []).length} صوت).`);
      } catch (e) { localNote('warn', serverDownMsg()); }
    }
    const serverDownMsg = () => location.protocol === 'https:'
      ? `مش قادر أوصل لسيرفر VoiceTut على ${$('ttsUrl').value.trim()}. اتأكد إن شباك السيرفر مفتوح ومكتوب فيه "VoiceTut ready"، ولو المتصفح سألك "السماح بالوصول للأجهزة على الشبكة المحلية" دوس سماح (Allow)، وفي Brave اقفل Shields للموقع ده. وبعدين جرّب الصوت تاني. لحد ما يتوصل هيتكلم بصوت المتصفح.`
      : `مش قادر أوصل لسيرفر VoiceTut على ${$('ttsUrl').value.trim()}. اتأكد إن شباك السيرفر مفتوح ومكتوب فيه "VoiceTut ready" (تحميل الموديل بياخد حوالي دقيقة)، وبعدين افتح الموقع من اللينك اللي السيرفر بيطبعه: http://127.0.0.1:5005/app.html`;
    function localNote(kind, msg) { const n = $('localNote'); n.className = 'note' + (kind === 'warn' ? ' warn' : ''); n.textContent = msg; }
    $('ttsSpeaker').onchange = e => LS.set('speaker', e.target.value);
    function hush() { if (synth) synth.cancel(); if (audio) audio.pause(); setTalking(false); }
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
  // الكاميرا بتفضل مفتوحة في وضع «تحدث» بس التعرّف بيقف، فالرجوع بيبقى في لحظتها
  let view = 'sign';
  function setView(v) {
    view = v === 'speak' ? 'speak' : 'sign';
    $('viewSign').hidden = view !== 'sign'; $('viewSpeak').hidden = view !== 'speak';
    $('tabSign').setAttribute('aria-pressed', String(view === 'sign')); $('tabSpeak').setAttribute('aria-pressed', String(view === 'speak'));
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
  let landmarker = null, stream = null, running = false, lastVideoTime = -1;
  let fpsN = 0, fpsT = performance.now(), detMs = 0;

  let vision = null;
  async function loadVision() {
    if (vision) return vision;
    let mod = null, base = null, lastErr = null;
    for (const cdn of MP_CDNS) {            // لو CDN واحد مقفول جرّب التاني
      try { mod = await import(`${cdn}/vision_bundle.mjs`); base = cdn; break; } catch (e) { lastErr = e; console.warn('CDN failed:', cdn, e); }
    }
    if (!mod) throw lastErr;
    vision = { mod, files: await mod.FilesetResolver.forVisionTasks(`${base}/wasm`) };
    return vision;
  }

  async function loadLandmarker() {
    if (landmarker) return landmarker;
    chip('stModel', 'busy', 'بيحمّل MediaPipe...');
    const { mod: { HandLandmarker }, files } = await loadVision();
    const opts = d => ({ baseOptions: { modelAssetPath: HAND_MODEL, delegate: d }, runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try { landmarker = await HandLandmarker.createFromOptions(files, opts('GPU')); }
    catch (e) { console.warn('GPU delegate failed, CPU:', e); landmarker = await HandLandmarker.createFromOptions(files, opts('CPU')); }
    chip('stModel', 'ok', '31 حرف جاهزين');
    return landmarker;
  }

  // ---------------- الكلمات: Holistic (جسم + إيدين) -> NatiqWords -> كلمة، جنب الحروف في نفس الوقت ----------------
  let holistic = null, words = null, wordsOn = false, loadingWords = false;
  let body = null;                                   // آخر حاجة Holistic شافها: { t, low, seen }
  let holMs = 0, holN = 0, holNext = 0, wordShownAt = -1e9, handSince = null;
  const flip = document.createElement('canvas'), fctx = flip.getContext('2d');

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
    loadingWords = true; chip('stModel', 'busy', 'الحروف جاهزة، بيحمّل الكلمات...');
    try {
      if (!window.NATIQ_WORDS_MODEL) await loadScript('models/words_model.js?v=20261224g');
      if (!holistic) {
        const { mod: { HolisticLandmarker }, files } = await loadVision();
        const opts = d => ({ baseOptions: { modelAssetPath: HOLISTIC_MODEL, delegate: d }, runningMode: 'VIDEO',
          minFaceDetectionConfidence: 0.5, minPoseDetectionConfidence: 0.5, minHandLandmarksConfidence: 0.5 });
        try { holistic = await HolisticLandmarker.createFromOptions(files, opts('GPU')); }
        catch (e) { console.warn('GPU delegate failed, CPU:', e); holistic = await HolisticLandmarker.createFromOptions(files, opts('CPU')); }
      }
      initWords(); words.reset(); merge.reset(); holMs = holN = 0; wordsOn = true;
      chip('stModel', 'ok', `31 حرف + ${words.model.labels.length - 2} كلمات`);
    } catch (e) {
      console.error(e); chip('stModel', 'err', 'الحروف بس، الكلمات ماتحمّلتش');
      toast('الكلمات ماتحمّلتش، والحروف شغالة. اتأكد من النت وافتح الصفحة تاني.');
    }
    loadingWords = false;
  }
  $('optSpeakWords').checked = LS.get('speakWords', '0') === '1';
  $('optSpeakWords').onchange = e => LS.set('speakWords', e.target.checked ? '1' : '0');

  // Holistic تقيل، فبياخد أقل من ثلثين الوقت والباقي للحروف. الكلمات محتاجة 4 فريمات في الثانية على الأقل.
  const HOL_GAP_MS = 66, HOL_MAX_MS = 160;
  function runHolistic(t0, W, H) {
    if (!wordsOn || t0 < holNext) return;
    const k = Math.min(1, 720 / Math.max(W, H)); flip.width = Math.round(W * k); flip.height = Math.round(H * k);
    fctx.setTransform(-1, 0, 0, 1, flip.width, 0); fctx.drawImage(video, 0, 0, flip.width, flip.height);   // معكوسة زي التدريب
    const res = holistic.detectForVideo(flip, t0), end = performance.now();
    if (++holN > 5) holMs = holMs ? holMs * 0.9 + (end - t0) * 0.1 : end - t0;                             // أول كام مرة أبطأ من الطبيعي
    holNext = Math.max(t0 + HOL_GAP_MS, end + (end - t0) * 0.5);
    if (holN > 25 && holMs > HOL_MAX_MS) {
      wordsOn = false; body = null; merge.reset(); $('wordList').hidden = true;
      chip('stModel', 'busy', 'حروف بس (الجهاز بطيء على الكلمات)'); return;
    }
    const one = l => l && l[0] && l[0].length ? l[0] : null;
    feedBody(one(res.poseLandmarks), one(res.leftHandLandmarks), one(res.rightHandLandmarks), W, H, t0 / 1000);
  }
  /** نقط Holistic من الصورة المعكوسة. الكلمة بتستنى في pendingWord لحد handleFrame */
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
    chip('stCam', 'ok', `الكاميرا ${video.videoWidth}×${video.videoHeight}`);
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
    chip('stCam', 'err', 'الكاميرا');
  }

  async function start() {
    $('startBtn').disabled = true; $('startErr').hidden = true; $('startBox').classList.add('busy');
    Voice.unlock();
    try {
      chip('stCam', 'busy', 'بيفتح الكاميرا...');
      await Promise.all([openCamera(LS.get('cam', null)).catch(() => openCamera(null)), loadLandmarker()]);
      video.classList.add('on'); $('startBox').classList.add('leaving');
      setTimeout(() => { if (running) $('startBox').hidden = true; $('startBox').classList.remove('leaving'); }, 600);
      $('stopBtn').hidden = false; $('letterCard').hidden = false;
      engine.reset(performance.now() / 1000); shownText = null; renderText();
      running = true; requestAnimationFrame(loop); loadWords();
    } catch (e) { showErr(e); }
    $('startBtn').disabled = false; $('startBox').classList.remove('busy');
  }
  function stop() {
    running = false; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
    video.classList.remove('on'); $('stage').classList.remove('hand', 'two');
    $('startBox').hidden = false; $('stopBtn').hidden = true; $('letterCard').hidden = true;
    chip('stCam', '', 'الكاميرا'); chip('stFps', '', '-- fps'); ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  $('startBtn').onclick = start; $('stopBtn').onclick = stop;
  $('camSelect').addEventListener('change', e => LS.set('cam', e.target.value));

  function drawHands(hands) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!$('optLandmarks').checked) return;
    const W = canvas.width, H = canvas.height;
    ctx.lineWidth = Math.max(2, W / 400); ctx.strokeStyle = 'rgba(242,238,230,.85)';
    for (const pts of hands) {
      ctx.beginPath();
      for (const [a, b] of CONNECTIONS) { ctx.moveTo(pts[a][0] * W, pts[a][1] * H); ctx.lineTo(pts[b][0] * W, pts[b][1] * H); }
      ctx.stroke();
      for (let i = 0; i < pts.length; i++) {
        ctx.beginPath(); ctx.arc(pts[i][0] * W, pts[i][1] * H, i === 0 ? W / 160 : W / 240, 0, 7);
        ctx.fillStyle = i % 4 === 0 && i ? '#F08A5D' : '#3FB8AF'; ctx.fill();
      }
    }
  }

  // ---------------- one frame (also used by tests via window.natiq.feed) ----------------
  function handleFrame(hands, w, h, nowS) {
    const seen = wordsOn && body && nowS - body.t < 0.7 ? body : null;
    if (seen && seen.low !== null) hands = hands.filter(p => p[0][1] < seen.low);   // إيد نازلة جنب الجسم مش إشارة
    if (!hands.length) handSince = null; else if (handSince === null) handSince = nowS;

    const before = engine.text; let word = null, lettersOn = true;
    if (seen) {
      merge.frame(words.raisedSince, engine.text);
      // الإيد لسه طالعة و Holistic لسه ماشافهاش مرفوعة: نستنى لحظة عشان مايتكتبش حرف غلط قبل الكلمة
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
    const mode = ev.mode === 'hold' ? (merge.blocked ? ['busy', 'نزّل إيدك للي بعدها'] : ['ok', 'شايف إيدك'])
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
    if (ev.added && ev.added !== ' ') pulseLetter(ev.added);
    afterStep(ev, (engine.dbg || '-') + (wordsOn && words.label ? ` | ${words.label} ${words.conf.toFixed(2)} (${holMs.toFixed(0)} ms)` : ''), w, h);
    return ev;
  }

  function afterStep(ev, dbg, w, h) {
    $('doneRing').classList.toggle('on', engine.doneProgress > 0);
    $('doneArc').style.strokeDashoffset = String(264 * (1 - engine.doneProgress));
    if (ev.prefetch) Voice.prefetch(ev.prefetch);
    if (ev.say) { Voice.say(ev.say); showSpoken(ev.say); }
    renderText();
    if ($('optDebug').checked) { $('debugLine').hidden = false; $('debugLine').textContent = `${dbg} | MediaPipe ${detMs.toFixed(1)} ms | ${w}×${h}`; }
    else $('debugLine').hidden = true;
  }

  function loop() {
    if (!running) return;
    if (view === 'sign' && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      const t0 = performance.now(), W = video.videoWidth, H = video.videoHeight;
      const res = landmarker.detectForVideo(video, t0), t1 = performance.now();
      detMs = detMs ? detMs * 0.9 + (t1 - t0) * 0.1 : t1 - t0;
      const hands = (res.landmarks || []).map(l => l.map(p => [p.x, p.y]));
      drawHands(hands);
      try { runHolistic(t1, W, H); }
      catch (e) { console.error(e); wordsOn = false; body = null; chip('stModel', 'err', 'حروف بس، الكلمات وقفت'); }   // الحروف تكمل
      handleFrame(hands, W, H, t1 / 1000);
      fpsN++;
      if (t1 - fpsT >= 1000) {
        chip('stFps', 'ok', `${Math.round(fpsN * 1000 / (t1 - fpsT))} fps · ${detMs.toFixed(0)} ms`);
        fpsN = 0; fpsT = t1;
      }
    }
    requestAnimationFrame(loop);
  }

  if (location.hash === '#speak') setView('speak');
  addEventListener('hashchange', () => { if (location.hash === '#speak') setView('speak'); });

  // للاختبار من الـ console: natiq.feed([[ [x,y] x21 ]], 1280, 720, seconds)
  // ومعاها كلمات: natiq.testWords() مرة واحدة، وبعدين natiq.feedBody(pose, lh, rh, 1280, 720, seconds) قبل feed
  window.natiq = { engine, merge, Voice, setView, feedBody, get words() { return words; },
    testWords: async () => { if (!window.NATIQ_WORDS_MODEL) await loadScript('models/words_model.js?v=20261224g'); initWords(); wordsOn = true; },
    feed: (hands, w, h, t) => handleFrame(hands, w || 1280, h || 720, t) };
})();
