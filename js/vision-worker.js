/*
 * vision-worker.js - MediaPipe في workers بعيد عن الصفحة، عشان الصفحة ماتعلقش مهما كان الجهاز بطيء.
 *  - worker للإيدين: على كارت الشاشة (أسرع بكتير)، ولو طلع بطيء على الجهاز ده بيقارنه بالمعالج وياخد الأسرع.
 *  - worker للجسم (PoseLandmarker lite) على المعالج، 10 مرات في الثانية: الكلمات بيكفيها كده، ومابيأخرش الإيدين.
 * الكود بيتشغل من Blob، فالصفحة تفضل شغالة لو اتفتحت بدبل كليك (file://).
 */
(function () {
  'use strict';
  // رسايل: {load: 'hands'|'pose'} -> {loaded} أو {failed, error}   |   {frame: ImageBitmap, t} -> {points, ms, on, t}
  function code() {
    const V = '0.10.21', CDNS = [`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${V}`, `https://unpkg.com/@mediapipe/tasks-vision@${V}`];
    const STORE = 'https://storage.googleapis.com/mediapipe-models/';
    const SLOW_MS = 40;                               // أبطأ من كده على كارت الشاشة؟ نجرّب المعالج
    let lib = null, det = null, on = 'CPU', recent = [], compared = false, last = 0;
    const median = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
    async function vision() {
      let err = null;
      for (const c of CDNS) {                         // لو CDN واحد مقفول جرّب التاني
        try { const m = await import(c + '/vision_bundle.mjs'); return { m, files: await m.FilesetResolver.forVisionTasks(c + '/wasm') }; } catch (e) { err = e; }
      }
      throw err;
    }
    const hands = delegate => lib.m.HandLandmarker.createFromOptions(lib.files, { baseOptions: { modelAssetPath: STORE + 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', delegate },
      runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    const pose = () => lib.m.PoseLandmarker.createFromOptions(lib.files, { baseOptions: { modelAssetPath: STORE + 'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task', delegate: 'CPU' }, runningMode: 'VIDEO' });
    async function load(what) {
      if (det) return;
      lib = lib || await vision();
      if (what === 'pose') { det = await pose(); compared = true; return; }
      try { det = await hands('GPU'); on = 'GPU'; } catch (e) { det = await hands('CPU'); compared = true; }
    }
    function run(d, frame, t) { last = Math.max(last + 1, t); const t0 = performance.now(), r = d.detectForVideo(frame, last); return { r, ms: performance.now() - t0 }; }
    async function compare(frame, t) {                // مرة واحدة: كارت الشاشة ولا المعالج؟
      compared = true;
      const gpu = median(recent), cpu = await hands('CPU'), ts = [];
      for (let i = 0; i < 8; i++) ts.push(run(cpu, frame, t).ms);
      const win = median(ts.slice(2)) < gpu;
      (win ? det : cpu).close();
      if (win) { det = cpu; on = 'CPU'; }
    }
    let seen = 0;
    self.onmessage = async e => {
      const d = e.data;
      if (d.load) {
        try { await load(d.load); self.postMessage({ loaded: true }); }
        catch (x) { self.postMessage({ failed: true, error: String(x && x.message || x) }); }
        return;
      }
      const out = { points: [], ms: 0, on, t: d.t };
      try {
        const { r, ms } = run(det, d.frame, d.t);
        out.points = r.landmarks.map(l => l.map(p => [p.x, p.y])); out.ms = ms;
        if (++seen > 5 && !compared) {                // أول كام مرة أبطأ من الطبيعي
          recent.push(ms); if (recent.length > 12) recent.shift();
          const mid = median(recent);
          if (recent.length >= (mid > 3 * SLOW_MS ? 3 : 12) && mid > SLOW_MS) await compare(d.frame, d.t);
        }
      } catch (x) { out.error = String(x && x.message || x); }
      d.frame.close();
      self.postMessage(out);
    };
  }

  function Detector(what, onresult) {
    const w = new Worker(URL.createObjectURL(new Blob([`(${code})()`], { type: 'text/javascript' })));
    let ok, no, ready = null;
    const api = {
      busy: false,
      load() { if (!ready) { ready = new Promise((a, b) => { ok = a; no = b; }); ready.catch(() => { ready = null; }); w.postMessage({ load: what }); } return ready; },
      detect(frame, t) { api.busy = true; w.postMessage({ frame, t }, [frame]); },
    };
    w.onmessage = e => { const d = e.data; if (d.loaded) ok(); else if (d.failed) no(new Error(d.error)); else { api.busy = false; onresult(d); } };
    w.onerror = e => { if (no) no(new Error(e.message || 'worker')); };
    return api;
  }

  /**
   * بياخد من الفيديو أحدث صورة كل ما الـ worker يفضى (مفيش صور بتتراكم).
   * onHands({hands, ms, on, t}) مع كل صورة، onBody({pose, hands, t}) 10 مرات في الثانية بعد loadPose().
   * hands/pose = [[x,y]] من 0 لـ 1، من صورة مش معكوسة. t بالمللي ثانية (performance.now).
   */
  window.NatiqTracker = function (video, { onHands, onBody }) {
    const POSE_MS = 90, HAND_W = 960, POSE_W = 640;
    let running = false, poseOn = false, lastTime = -1, poseAt = 0, near = [];
    const hand = Detector('hands', r => {
      if (r.error) console.error('MediaPipe hands:', r.error);
      near.push({ t: r.t, hands: r.points }); if (near.length > 8) near.shift();
      if (running) onHands({ hands: r.points, ms: r.ms, on: r.on, t: r.t });
    });
    const body = Detector('pose', r => {
      if (r.error) console.error('MediaPipe pose:', r.error);
      if (!running || !poseOn) return;
      const h = near.reduce((a, b) => a && Math.abs(a.t - r.t) <= Math.abs(b.t - r.t) ? a : b, null);   // الإيدين في نفس اللحظة
      onBody({ pose: r.points[0] || null, hands: h && Math.abs(h.t - r.t) < 250 ? h.hands : [], t: r.t });
    });
    function send(d, width, t) {
      const k = Math.min(1, width / video.videoWidth); d.busy = true;
      createImageBitmap(video, { resizeWidth: Math.round(video.videoWidth * k), resizeHeight: Math.round(video.videoHeight * k) })
        .then(b => d.detect(b, t)).catch(e => { d.busy = false; console.warn('frame:', e); });
    }
    function tick() {
      if (!running) return;
      const t = performance.now();
      if (video.readyState >= 2 && !video.paused) {
        if (!hand.busy && video.currentTime !== lastTime) { lastTime = video.currentTime; send(hand, HAND_W, t); }
        if (poseOn && !body.busy && t - poseAt >= POSE_MS) { poseAt = t; send(body, POSE_W, t); }
      }
      requestAnimationFrame(tick);
    }
    return {
      loadHands: () => hand.load(), loadPose: () => body.load(),
      set poseOn(v) { poseOn = v; }, get poseOn() { return poseOn; },
      start() { if (!running) { running = true; near = []; requestAnimationFrame(tick); } },
      stop() { running = false; },
    };
  };
})();
