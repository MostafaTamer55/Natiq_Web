/* record.js - تسجيل مقاطع الكلمات بنفس التتبع اللي الموقع بيستخدمه (vision-worker + fromCamera + liveWindow)، فالتدريب يشبه التشغيل.
 * كل مقطع = 30 فريم × 195 رقم (نفس شكل tools/data_keypoints). الملف بيتقري بـ tools/train_words.py */
(function () {
  'use strict';
  const W = window.NatiqWords, $ = id => document.getElementById(id), KEY = 'natiq.recordings';
  const READY_S = 1.6, CLIP_S = W.WINDOW_S;
  const MOVE = ['مكانك عادي', 'قرّب شوية', 'ابعد شوية', 'ميّل يمين شوية', 'ميّل شمال شوية', 'أسرع شوية', 'أبطأ شوية', 'اتحرك وانت بتعملها'];
  const STEPS = [
    { id: 'ahlan', ar: 'أهلا', want: 30, hint: MOVE, sub: 'اعمل إشارة أهلا' },
    { id: 'esmi', ar: 'اسمي', want: 30, hint: MOVE, sub: 'اعمل إشارة اسمي' },
    { id: 'b5er', ar: 'بخير', want: 30, hint: MOVE, sub: 'اعمل إشارة بخير' },
    { id: 'idle', ar: 'من غير إشارة', want: 15, sub: 'واقف أو بتتحرك عادي', hint: ['إيدك نازلة', 'بص يمين وشمال', 'اتحرك مكانك وإيدك نازلة', 'ميّل لقدام ولورا'] },
    { id: 'unknown', ar: 'أي حاجة تانية', want: 25, sub: 'عشان يعرف يسكت', hint: ['اعمل حرف', 'شاور بإيدك', 'عدّل شعرك أو نضارتك', 'هز إيدك', 'ارفع إيدك ونزّلها', 'اعمل حرف تاني', 'امسك دقنك', 'حرّك إيدك بأي شكل'] },
  ];
  let clips = [], cur = 0, phase = 'off', since = 0, times = [], frames = [], stream = null, timer = 0;
  const count = id => clips.filter(c => c.label === id).length;

  // ---------------- الحفظ: بيفضل في المتصفح لو الصفحة اتقفلت ----------------
  const b64 = f => { const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); };
  try { clips = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { clips = []; }
  function store() { try { localStorage.setItem(KEY, JSON.stringify(clips)); } catch (e) { say('المتصفح مش قادر يحفظ مؤقتًا. نزّل الملف قبل ما تقفل الصفحة.', true); } }
  function say(t, err) { $('msg').textContent = t; $('msg').className = 'note' + (err ? ' err' : ''); }

  function list() {
    const ul = $('list'); ul.textContent = '';
    STEPS.forEach((s, i) => {
      const li = document.createElement('li'), b = document.createElement('button'), t = document.createElement('span'), sm = document.createElement('small'), n = document.createElement('span');
      b.type = 'button'; b.className = count(s.id) >= s.want ? 'full' : ''; b.setAttribute('aria-current', String(i === cur));
      t.textContent = s.ar; sm.textContent = s.sub; t.append(sm); n.className = 'n'; n.textContent = `${count(s.id)} / ${s.want}`;
      b.append(t, n); b.onclick = () => { pause(); cur = i; list(); idleText(); }; li.append(b); ul.append(li);
    });
    $('save').disabled = !clips.length; $('undo').disabled = !clips.length;
  }
  function idleText() {
    const s = STEPS[cur]; $('title').textContent = s.ar; $('bar').style.width = '0';
    $('hint').textContent = count(s.id) >= s.want ? 'خلصت دي. اختار اللي بعدها.' : stream ? 'دوس «سجّل» وكرر الإشارة كل ما الإطار يبقى أحمر' : 'دوس «افتح الكاميرا». خلّي راسك وكتافك وإيدك باينين.';
    $('go').textContent = !stream ? 'افتح الكاميرا' : phase === 'off' ? 'سجّل ' + s.ar : 'وقّف مؤقتًا';
  }
  function look(c) { $('stage').className = 'stage' + (c ? ' ' + c : ''); }

  // ---------------- الكاميرا ----------------
  const video = $('video'), canvas = $('overlay'), ctx = canvas.getContext('2d');
  const tracker = window.NatiqTracker(video, {
    onHands({ hands }) {
      ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = '#FFB547';
      for (const h of hands) for (const p of h) { ctx.beginPath(); ctx.arc(p[0] * canvas.width, p[1] * canvas.height, canvas.width / 200, 0, 7); ctx.fill(); }
    },
    onBody({ pose, hands, t }) {
      const a = video.videoWidth / video.videoHeight, f = W.fromCamera(pose, hands, a);
      times.push(t / 1000); frames.push(W.rawFrame(f.pose, f.lh, f.rh, a));
      while (times.length > 2 && times[times.length - 1] - times[1] >= CLIP_S + 0.5) { times.shift(); frames.shift(); }
    },
  });
  async function open() {
    $('go').disabled = true; say('بيفتح الكاميرا وبيحمّل التتبع...');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' }, audio: false });
      video.srcObject = stream; await video.play(); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      await Promise.all([tracker.loadHands(), tracker.loadPose()]); tracker.poseOn = true; tracker.start(); say('');
    } catch (e) {
      console.error(e); if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
      say(e.name === 'NotAllowedError' ? 'المتصفح مانع الكاميرا. اسمح بيها من شريط العنوان وجرّب تاني.' : e.name === 'NotReadableError' ? 'الكاميرا مفتوحة في برنامج أو تاب تاني. اقفله وجرّب تاني.' : 'حصلت مشكلة: ' + (e.message || e), true);
    }
    $('go').disabled = false; idleText();
  }

  // ---------------- استعد -> سجّل ثانيتين -> اللي بعدها ----------------
  function start() { phase = 'ready'; since = performance.now(); say(''); look(''); idleText(); prompt(); clearInterval(timer); timer = setInterval(step, 30); }
  function pause() { phase = 'off'; clearInterval(timer); look(''); idleText(); }
  function prompt() { const s = STEPS[cur]; $('hint').textContent = 'استعد: ' + s.hint[count(s.id) % s.hint.length]; }
  function step() {
    const now = performance.now(), dt = (now - since) / 1000, s = STEPS[cur];
    if (phase === 'ready') {
      if (dt > 0.6) look('');
      if (dt >= READY_S) { phase = 'rec'; since = now; look('rec'); $('hint').textContent = s.id === 'idle' || s.id === 'unknown' ? s.hint[count(s.id) % s.hint.length] : 'دلوقتي!'; }
    } else if (phase === 'rec') {
      $('bar').style.width = Math.min(100, dt / CLIP_S * 100) + '%';
      if (dt >= CLIP_S + 0.15) finish(since / 1000 + CLIP_S);        // 0.15 ث عشان آخر فريم يوصل
    }
  }
  /** المقطع كويس؟ بيرجع سبب الإعادة أو null */
  function problem(win, id) {
    if (!win) return 'التتبع بطيء دلوقتي';
    const body = win.filter(f => f.some(v => v !== 0)).length, hand = win.filter(f => f.subarray(69).some(v => v !== 0)).length;
    if (body < 24) return 'كتافك مش باينة';
    if (id !== 'idle' && hand < 8) return 'إيدك ماظهرتش كفاية';
    if (id !== 'idle' && id !== 'unknown' && !W.hasMotion(win, 0.25, 30)) return 'مفيش حركة: نزّل إيدك بين كل مرة والتانية';
    return null;
  }
  function finish(end) {
    const s = STEPS[cur], win = W.liveWindow(times, frames, end), bad = problem(win, s.id);
    $('bar').style.width = '0';
    if (bad) { look('redo'); say(bad + '. هنعيدها.', true); }
    else {
      const all = new Float32Array(30 * 195); win.forEach((f, i) => all.set(f, i * 195));
      clips.push({ label: s.id, raw: b64(all) }); store(); look('good'); say('');
    }
    list(); phase = 'ready'; since = performance.now();
    if (count(s.id) >= s.want) { cur = Math.max(0, STEPS.findIndex(x => count(x.id) < x.want)); const done = STEPS.every(x => count(x.id) >= x.want); list(); pause(); if (done) say('خلصت كله. نزّل ملف التسجيلات وابعته.'); return; }
    prompt();
  }

  $('go').onclick = () => !stream ? open() : phase === 'off' ? start() : pause();
  $('undo').onclick = () => { const c = clips.pop(); store(); cur = STEPS.findIndex(s => s.id === c.label); pause(); list(); };
  $('reset').onclick = () => {                       // دوستين، عشان ماتتمسحش بالغلط
    const b = $('reset'); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'متأكد؟ دوس تاني'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'ابدأ من الأول'; }, 3000); return; }
    clips = []; store(); cur = 0; pause(); list();
  };
  $('save').onclick = () => {
    const d = new Date(), session = `s${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ format: 'natiq-words-1', person: 'p2', session, clips })], { type: 'application/json' }));
    a.download = `natiq-words-${session}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  window.natiqRecord = { get clips() { return clips; }, STEPS };
  list(); idleText();
})();
