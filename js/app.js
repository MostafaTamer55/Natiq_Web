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
  else chip('stModel', 'ok', ctrl ? 'الموديل جاهز (31 حرف + تحكم)' : 'الحروف بس (مفيش تحكم)');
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
    if (!engine.text) { box.innerHTML = '<span class="ph">الحروف اللي بتعملها هتظهر هنا...</span>'; return; }
    box.append(document.createTextNode(engine.text));
    const c = document.createElement('span'); c.className = 'caret'; box.append(c);
  }

  const history = [];
  function showSpoken(text) {
    const s = $('spoken'); s.classList.remove('empty', 'new'); void s.offsetWidth; s.classList.add('new');
    s.querySelector('.t').textContent = text;
    toast(text);
    history.unshift(text); if (history.length > 8) history.pop();
    const ul = $('hist'); ul.textContent = '';
    history.slice(1).forEach(t => {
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
    return { say, prefetch, unlock: () => { if (synth) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } } };
  })();
  $('testVoice').onclick = () => Voice.say('أهلاً، أنا ناطق');

  // ---------------- manual controls (keyboard + buttons) ----------------
  function doneNow() {
    const t = engine.text.trim(); if (!t) return;
    engine.lastSentence = t; engine.text = ''; Voice.say(t); showSpoken(t); renderText();
  }
  $('sayBtn').onclick = doneNow;
  $('spaceBtn').onclick = () => { if (engine.text && !engine.text.endsWith(' ')) engine.text += ' '; renderText(); };
  $('delBtn').onclick = () => { engine.text = engine.text.slice(0, -1); renderText(); };
  $('clearBtn').onclick = () => { engine.text = ''; renderText(); };
  document.addEventListener('keydown', e => {
    if (e.target.closest('input,select,textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter') { e.preventDefault(); doneNow(); }
    else if (e.key === 'Backspace') { e.preventDefault(); engine.text = engine.text.slice(0, -1); renderText(); }
    else if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); if (engine.text && !engine.text.endsWith(' ')) engine.text += ' '; renderText(); }
    else if (/^[\u0621-\u064A]$/.test(e.key)) { engine.text += e.key; pulseLetter(e.key); renderText(); }
  });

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
    if (!wordsMode) chip('stModel', 'ok', 'الموديل جاهز (31 حرف + تحكم)');
    else chip('stModel', 'ok', `الموديل جاهز (${words.model.labels.length - 2} كلمات)`);
    return landmarker;
  }

  // ---------------- وضع الكلمات: Holistic (جسم + إيدين) -> NatiqWords -> كلمة ----------------
  let wordsMode = false, holistic = null, words = null, wordShownAt = -1e9;
  const flip = document.createElement('canvas'), fctx = flip.getContext('2d');

  function loadScript(src) {
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('مش قادر أحمّل ' + src)); document.head.append(s); });
  }
  async function loadWords() {                       // بيتحمّل أول مرة بس لما تختار "كلمات"
    if (!words) {
      if (!window.NATIQ_WORDS_MODEL) await loadScript('models/words_model.js?v=20261224e');
      words = new window.NatiqWords.WordsEngine(window.NATIQ_WORDS_MODEL);
      const box = $('wordList'); box.textContent = 'الكلمات المتاحة (نزّل إيدك بين الكلمة والتانية): ';
      words.model.labels.filter(l => !window.NatiqWords.SILENT.has(l)).forEach(l => { const b = document.createElement('b'); b.textContent = words.model.arabic[l]; box.append(b); });
    }
    if (!holistic) {
      const { mod: { HolisticLandmarker }, files } = await loadVision();
      const opts = d => ({ baseOptions: { modelAssetPath: HOLISTIC_MODEL, delegate: d }, runningMode: 'VIDEO',
        minFaceDetectionConfidence: 0.5, minPoseDetectionConfidence: 0.5, minHandLandmarksConfidence: 0.5 });
      try { holistic = await HolisticLandmarker.createFromOptions(files, opts('GPU')); }
      catch (e) { console.warn('GPU delegate failed, CPU:', e); holistic = await HolisticLandmarker.createFromOptions(files, opts('CPU')); }
    }
  }
  function showMode() {
    $('modeLetters').setAttribute('aria-pressed', String(!wordsMode)); $('modeWords').setAttribute('aria-pressed', String(wordsMode));
    $('wordList').hidden = $('speakWordsBox').hidden = !wordsMode;
    $('letterCard').classList.toggle('word', wordsMode);
    $('letterCh').innerHTML = $('letterNm').innerHTML = '&nbsp;'; $('confBar').firstElementChild.style.width = '0';
  }
  async function setMode(w) {
    if (w === wordsMode) return;
    if (w) {
      $('modeWords').disabled = true; chip('stModel', 'busy', 'بيحمّل موديل الكلمات...');
      try { await loadWords(); }
      catch (e) { console.error(e); chip('stModel', 'err', 'موديل الكلمات ماتحمّلش'); toast('موديل الكلمات ماتحمّلش. اتأكد من النت وجرّب تاني.'); return; }
      finally { $('modeWords').disabled = false; }
      words.reset();
    }
    const text = engine.text; engine.reset(performance.now() / 1000); engine.text = text;   // الجملة بتفضل زي ما هي
    detMs = 0; wordsMode = w; showMode();
    chip('stModel', 'ok', w ? `الموديل جاهز (${words.model.labels.length - 2} كلمات)` : 'الموديل جاهز (31 حرف + تحكم)');
  }
  $('modeLetters').onclick = () => setMode(false); $('modeWords').onclick = () => setMode(true);
  $('optSpeakWords').checked = LS.get('speakWords', '0') === '1';
  $('optSpeakWords').onchange = e => LS.set('speakWords', e.target.checked ? '1' : '0');

  /** نقط Holistic من الصورة المعكوسة -> كلمة + أوامر Done/space/delete بالإيدين */
  function handleWordsFrame(pose, lh, rh, w, h, nowS) {
    const r = words.step(window.NatiqWords.rawFrame(pose, lh, rh, w / h), nowS);
    // الأوامر: بس لو الإيدين مرفوعين قدام الجسم (مش نازلين جنبه)
    const up = p => p && pose && p[0].y < (pose[11].y + pose[12].y) / 2 + 0.9 * Math.abs(pose[11].x - pose[12].x) * w / h;
    const both = up(lh) && up(rh), before = engine.text;
    const hands = both ? [lh, rh].map(p => p.map(q => [1 - q.x, q.y])) : [];
    const ev = engine.step({ hands, w, h, now: nowS });
    if (ev.deleted) engine.text = before.trimEnd().replace(/\S+$/, '');      // في وضع الكلمات المسح بيشيل كلمة
    if (r.word) {
      engine.text += (engine.text && !engine.text.endsWith(' ') ? ' ' : '') + r.word + ' ';
      const ch = $('letterCh'); ch.textContent = r.word; ch.classList.remove('pop'); void ch.offsetWidth; ch.classList.add('pop');
      wordShownAt = nowS;
      if ($('optSpeakWords').checked) Voice.say(r.word);
    }
    const isWord = r.label && !window.NatiqWords.SILENT.has(r.label), sure = isWord && r.conf >= words.gate.conf;
    if (!r.word && nowS - wordShownAt > 2) $('letterCh').innerHTML = '&nbsp;';
    $('letterNm').textContent = !pose ? 'مش شايف كتافك' : !r.label ? 'لحظة...' : sure ? 'متأكد' : r.label === 'idle' ? 'مستني إشارة' : 'مش متأكد';
    $('confBar').firstElementChild.style.width = (isWord ? r.conf * 100 : 0).toFixed(0) + '%';
    $('confBar').classList.toggle('low', !sure); $('letterCard').classList.toggle('ok', !!sure);
    chip('modeChip', both ? 'busy' : pose ? 'ok' : '', both ? 'أوامر (إيدين)' : pose ? 'كلمات' : 'خلّي كتافك باينة في الكاميرا');
    const cc = $('cmdChip'); cc.hidden = !(both && ev.cmd);
    if (!cc.hidden) chip('cmdChip', ev.cmd === 'none' ? '' : 'ok', `${ev.cmd} ${(ev.cconf * 100).toFixed(0)}%`);
    $('stage').classList.toggle('hand', !both && !!(lh || rh)); $('stage').classList.toggle('two', !!both);
    afterStep(ev, r.label ? `${r.label} ${r.conf.toFixed(2)}` : '-', w, h);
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
      setTimeout(() => { $('startBox').hidden = true; $('startBox').classList.remove('leaving'); }, 600);
      $('stopBtn').hidden = false; $('letterCard').hidden = false;
      engine.reset(performance.now() / 1000); shownText = null; renderText();
      running = true; requestAnimationFrame(loop);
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
    const ev = engine.step({ hands, w, h, now: nowS });
    // HUD
    const mode = { one: ['ok', 'حروف (إيد واحدة)'], two: ['busy', 'أوامر (إيدين)'], grace: ['busy', 'أوامر (إيدين)'], none: ['', 'مستني إيد'] }[ev.mode];
    chip('modeChip', mode[0], mode[1]);
    const cc = $('cmdChip');
    if (ev.mode === 'two' && ev.cmd) { cc.hidden = false; chip('cmdChip', ev.cmd === 'none' ? '' : 'ok', `${ev.cmd} ${(ev.cconf * 100).toFixed(0)}%`); }
    else cc.hidden = true;
    $('stage').classList.toggle('hand', ev.mode === 'one');
    $('stage').classList.toggle('two', ev.mode === 'two' || ev.mode === 'grace');
    $('letterCard').classList.toggle('ok', ev.mode === 'one' && ev.conf >= engine.o.CONF);
    if (ev.mode === 'one' && ev.letter) {
      const chEl = $('letterCh'), ch = Core.AR[ev.letter] || '?';
      if (chEl.textContent !== ch) { chEl.textContent = ch; chEl.classList.remove('pop'); void chEl.offsetWidth; chEl.classList.add('pop'); }
      $('letterNm').textContent = ev.letter;
      $('confBar').firstElementChild.style.width = (ev.conf * 100).toFixed(0) + '%';
      $('confBar').classList.toggle('low', ev.conf < engine.o.CONF);
    } else if (ev.mode === 'none') {
      $('letterCh').innerHTML = '&nbsp;'; $('letterNm').innerHTML = '&nbsp;'; $('confBar').firstElementChild.style.width = '0';
    }
    if (ev.added && ev.added !== ' ') pulseLetter(ev.added);
    afterStep(ev, engine.dbg || '-', w, h);
    return ev;
  }

  function afterStep(ev, dbg, w, h) {                // مشترك بين وضع الحروف ووضع الكلمات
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
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      const t0 = performance.now();
      const W = video.videoWidth, H = video.videoHeight, useWords = wordsMode;
      let res;
      if (useWords) {                                // التدريب كان على صورة معكوسة (selfie)، فبنعكسها قبل Holistic
        const k = Math.min(1, 720 / Math.max(W, H)); flip.width = Math.round(W * k); flip.height = Math.round(H * k);
        fctx.setTransform(-1, 0, 0, 1, flip.width, 0); fctx.drawImage(video, 0, 0, flip.width, flip.height);
        res = holistic.detectForVideo(flip, t0);
      } else res = landmarker.detectForVideo(video, t0);
      const t1 = performance.now();
      detMs = detMs ? detMs * 0.9 + (t1 - t0) * 0.1 : t1 - t0;
      if (useWords) {
        const one = l => l && l[0] && l[0].length ? l[0] : null;
        const lh = one(res.leftHandLandmarks), rh = one(res.rightHandLandmarks);
        drawHands([lh, rh].filter(Boolean).map(l => l.map(p => [1 - p.x, p.y])));
        handleWordsFrame(one(res.poseLandmarks), lh, rh, W, H, t0 / 1000);
      } else {
        const hands = (res.landmarks || []).map(l => l.map(p => [p.x, p.y]));
        drawHands(hands);
        handleFrame(hands, W, H, t1 / 1000);
      }
      fpsN++;
      if (t1 - fpsT >= 1000) {
        chip('stFps', 'ok', `${Math.round(fpsN * 1000 / (t1 - fpsT))} fps · ${detMs.toFixed(0)} ms`);
        fpsN = 0; fpsT = t1;
      }
    }
    requestAnimationFrame(loop);
  }

  // للاختبار من الـ console: natiq.feed([[ [x,y] x21 ]], 1280, 720, seconds)
  window.natiq = { engine, Voice, setMode, feedWords: handleWordsFrame, get words() { return words; }, feed: (hands, w, h, t) => handleFrame(hands, w || 1280, h || 720, t) };
})();
